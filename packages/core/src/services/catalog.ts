/**
 * Référentiels modifiables dans les réglages : comptes, catégories, règles
 * (SPEC § 6.8). Chaque modification est journalisée et annulable.
 */
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { accounts, categories, rules, snapshots, transactions, type Account, type Category, type Rule } from '../db/schema';
import { todayLocal } from '../dates';
import { logAudit, newBatchId, type Actor } from './audit';

// ---------- Comptes ----------

export function listAccounts(db: Db): Account[] {
  return db.select().from(accounts).orderBy(asc(accounts.id)).all();
}

export type AccountInput = Pick<Account, 'name' | 'type'> &
  Partial<Pick<Account, 'institution' | 'importProduct' | 'color' | 'icon' | 'archived' | 'apyBp'>>;

export function createAccount(db: Db, input: AccountInput, actor: Actor = 'user'): Account {
  return db.transaction((tx) => {
    const created = tx.insert(accounts).values(input).returning().get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'create', entity: 'account', entityId: created.id, after: created });
    return created;
  });
}

export function updateAccount(db: Db, id: number, patch: Partial<AccountInput>, actor: Actor = 'user'): Account {
  return db.transaction((tx) => {
    const before = tx.select().from(accounts).where(eq(accounts.id, id)).get();
    if (!before) throw new Error(`Compte ${id} introuvable`);
    const after = tx.update(accounts).set(patch).where(eq(accounts.id, id)).returning().get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'update', entity: 'account', entityId: id, before, after });
    return after;
  });
}

// ---------- Valeur des comptes d'épargne ----------

export type Snapshot = typeof snapshots.$inferSelect;

/** Valeurs saisies d'un compte, de la plus récente à la plus ancienne. */
export function listSnapshots(db: Db, accountId: number): Snapshot[] {
  return db.select().from(snapshots).where(eq(snapshots.accountId, accountId)).orderBy(desc(snapshots.date), desc(snapshots.id)).all();
}

/**
 * Enregistre la valeur d'un compte à une date (par défaut aujourd'hui).
 * Le solde affiché devient cette valeur, plus les virements suivants.
 */
export function setAccountValue(
  db: Db,
  input: { accountId: number; value: number; date?: string },
  actor: Actor = 'user',
): Snapshot {
  const date = input.date ?? todayLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date invalide');
  if (!Number.isInteger(input.value)) throw new Error('Montant invalide');
  return db.transaction((tx) => {
    const created = tx
      .insert(snapshots)
      .values({ accountId: input.accountId, date, value: input.value, source: actor === 'claude' ? 'claude' : 'manual' })
      .returning()
      .get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'set_value', entity: 'snapshot', entityId: created.id, before: null, after: created });
    return created;
  });
}

export function deleteSnapshot(db: Db, id: number, actor: Actor = 'user'): void {
  db.transaction((tx) => {
    const before = tx.select().from(snapshots).where(eq(snapshots.id, id)).get();
    if (!before) return;
    tx.delete(snapshots).where(eq(snapshots.id, id)).run();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'delete', entity: 'snapshot', entityId: id, before, after: null });
  });
}

// ---------- Catégories ----------

export interface CategoryView extends Category {
  parentName: string | null;
  transactionCount: number;
}

export function listCategories(db: Db): CategoryView[] {
  const all = db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.id)).all();
  const counts = new Map(
    db
      .select({ id: transactions.categoryId, n: sql<number>`count(*)` })
      .from(transactions)
      .groupBy(transactions.categoryId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  const names = new Map(all.map((c) => [c.id, c.name]));
  return all.map((c) => ({
    ...c,
    parentName: c.parentId ? (names.get(c.parentId) ?? null) : null,
    transactionCount: counts.get(c.id) ?? 0,
  }));
}

export type CategoryInput = Pick<Category, 'name' | 'kind'> & Partial<Pick<Category, 'parentId' | 'icon' | 'color'>>;

export function createCategory(db: Db, input: CategoryInput, actor: Actor = 'user'): Category {
  return db.transaction((tx) => {
    const max = tx.select({ m: sql<number>`coalesce(max(${categories.sortOrder}), 0)` }).from(categories).get()!.m;
    const created = tx
      .insert(categories)
      .values({ icon: 'circle', color: 'gray', ...input, sortOrder: max + 1 })
      .returning()
      .get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'create', entity: 'category', entityId: created.id, after: created });
    return created;
  });
}

export function updateCategory(db: Db, id: number, patch: Partial<CategoryInput>, actor: Actor = 'user'): Category {
  return db.transaction((tx) => {
    const before = tx.select().from(categories).where(eq(categories.id, id)).get();
    if (!before) throw new Error(`Catégorie ${id} introuvable`);
    const after = tx.update(categories).set(patch).where(eq(categories.id, id)).returning().get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'update', entity: 'category', entityId: id, before, after });
    return after;
  });
}

/** Une catégorie utilisée par des transactions ou des règles ne peut pas être supprimée. */
/**
 * Nouvel ordre d'un groupe de catégories sœurs (glisser-déposer).
 * Les positions déjà occupées par ce groupe sont redistribuées dans le
 * nouvel ordre : les autres catégories ne bougent pas.
 */
export function reorderCategories(db: Db, orderedIds: number[], actor: Actor = 'user'): void {
  if (orderedIds.length < 2) return;
  db.transaction((tx) => {
    const rows = tx.select().from(categories).where(inArray(categories.id, orderedIds)).all();
    if (rows.length !== orderedIds.length) throw new Error('Catégorie introuvable');
    if (new Set(rows.map((r) => r.parentId ?? 0)).size > 1) throw new Error('Seules des catégories de même niveau peuvent être réordonnées ensemble');
    const slots = rows.map((r) => r.sortOrder).sort((a, b) => a - b);
    // Positions en double (anciennes données) : on les rend distinctes.
    for (let i = 1; i < slots.length; i++) if (slots[i]! <= slots[i - 1]!) slots[i] = slots[i - 1]! + 1;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const batchId = newBatchId();
    orderedIds.forEach((id, index) => {
      const before = byId.get(id)!;
      if (before.sortOrder === slots[index]) return;
      tx.update(categories).set({ sortOrder: slots[index]! }).where(eq(categories.id, id)).run();
      const after = tx.select().from(categories).where(eq(categories.id, id)).get();
      logAudit(tx, { batchId, actor, action: 'reorder', entity: 'category', entityId: id, before, after });
    });
  });
}

export function deleteCategory(db: Db, id: number, actor: Actor = 'user'): void {
  const used =
    db.select({ n: sql<number>`count(*)` }).from(transactions).where(eq(transactions.categoryId, id)).get()!.n +
    db.select({ n: sql<number>`count(*)` }).from(rules).where(eq(rules.categoryId, id)).get()!.n +
    db.select({ n: sql<number>`count(*)` }).from(categories).where(eq(categories.parentId, id)).get()!.n;
  if (used > 0) throw new Error('Cette catégorie est utilisée : réaffecte d’abord ses transactions, règles et sous-catégories.');
  db.transaction((tx) => {
    const before = tx.select().from(categories).where(eq(categories.id, id)).get();
    tx.delete(categories).where(eq(categories.id, id)).run();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'delete', entity: 'category', entityId: id, before });
  });
}

// ---------- Règles ----------

export interface RuleView extends Rule {
  categoryName: string | null;
  transferAccountName: string | null;
}

export function listRules(db: Db): RuleView[] {
  const cats = new Map(db.select().from(categories).all().map((c) => [c.id, c.name]));
  const accs = new Map(db.select().from(accounts).all().map((a) => [a.id, a.name]));
  return db
    .select()
    .from(rules)
    .orderBy(desc(rules.priority), asc(rules.id))
    .all()
    .map((r) => ({
      ...r,
      categoryName: r.categoryId ? (cats.get(r.categoryId) ?? null) : null,
      transferAccountName: r.transferAccountId ? (accs.get(r.transferAccountId) ?? null) : null,
    }));
}

export type RuleInput = Pick<Rule, 'field' | 'match' | 'pattern'> &
  Partial<Pick<Rule, 'categoryId' | 'kindOverride' | 'transferAccountId' | 'priority' | 'amountMin' | 'amountMax'>>;

function validateRule(input: Partial<RuleInput>) {
  if (input.pattern !== undefined && input.pattern.trim() === '') throw new Error('Le motif ne peut pas être vide.');
  if (input.match === 'regex' && input.pattern) {
    try {
      new RegExp(input.pattern);
    } catch {
      throw new Error('Expression régulière invalide.');
    }
  }
}

export function createRule(db: Db, input: RuleInput, actor: Actor = 'user'): Rule {
  validateRule(input);
  return db.transaction((tx) => {
    const created = tx
      .insert(rules)
      .values({ priority: 100, ...input, source: 'user' })
      .returning()
      .get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'create', entity: 'rule', entityId: created.id, after: created });
    return created;
  });
}

export function updateRule(db: Db, id: number, patch: Partial<RuleInput>, actor: Actor = 'user'): Rule {
  validateRule(patch);
  return db.transaction((tx) => {
    const before = tx.select().from(rules).where(eq(rules.id, id)).get();
    if (!before) throw new Error(`Règle ${id} introuvable`);
    const after = tx.update(rules).set(patch).where(eq(rules.id, id)).returning().get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'update', entity: 'rule', entityId: id, before, after });
    return after;
  });
}

export function deleteRule(db: Db, id: number, actor: Actor = 'user'): void {
  db.transaction((tx) => {
    const before = tx.select().from(rules).where(eq(rules.id, id)).get();
    if (!before) return;
    tx.delete(rules).where(eq(rules.id, id)).run();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'delete', entity: 'rule', entityId: id, before });
  });
}
