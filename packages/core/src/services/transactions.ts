/**
 * Lecture et modification des transactions (SPEC § 6.4).
 *
 * Toutes les écritures passent par ce module pour garantir :
 * - le journal d'activité (annulation possible) ;
 * - la protection des modifications manuelles (contrainte C4) ;
 * - la suggestion d'apprentissage après une recatégorisation (SPEC § 7.4).
 */
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client';
import { accounts, categories, rules, transactions, type Transaction } from '../db/schema';
import { nowLocal } from '../dates';
import { findMatchingRule, sortRules } from '../import/rules-engine';
import { merchantFromDescription, normalizeText } from '../text';
import { logAudit, newBatchId, type Actor } from './audit';

export type TxKind = Transaction['kind'];

export interface TransactionFilter {
  /** Une transaction précise (corbeille comprise) ; les autres filtres sont ignorés. */
  id?: number;
  accountId?: number;
  /** "AAAA-MM-JJ" inclus, sur la date de début. */
  from?: string;
  to?: string;
  categoryId?: number;
  kind?: TxKind;
  uncategorized?: boolean;
  /** Recherche dans la description, le marchand et les notes. */
  search?: string;
  /** true = corbeille uniquement. */
  deleted?: boolean;
  /** Masque les écritures miroirs générées automatiquement. */
  hideMirrors?: boolean;
  /** Masque les lignes calculées par l'app (intérêts estimés quotidiens). */
  hideGenerated?: boolean;
  limit?: number;
  offset?: number;
}

export interface TransactionView extends Transaction {
  accountName: string;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
}

export function listTransactions(db: Db, filter: TransactionFilter = {}): TransactionView[] {
  const conditions: SQL[] =
    filter.id != null
      ? [eq(transactions.id, filter.id)]
      : [filter.deleted ? isNotNull(transactions.deletedAt) : isNull(transactions.deletedAt)];
  if (filter.id != null) filter = { id: filter.id };
  if (filter.accountId) conditions.push(eq(transactions.accountId, filter.accountId));
  if (filter.from) conditions.push(sql`${transactions.startedAt} >= ${filter.from}`);
  if (filter.to) conditions.push(sql`${transactions.startedAt} < date(${filter.to}, '+1 day')`);
  if (filter.categoryId) {
    // Une catégorie parente inclut ses sous-catégories.
    conditions.push(
      or(
        eq(transactions.categoryId, filter.categoryId),
        inArray(
          transactions.categoryId,
          db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, filter.categoryId)),
        ),
      )!,
    );
  }
  if (filter.kind) conditions.push(eq(transactions.kind, filter.kind));
  if (filter.uncategorized) conditions.push(isNull(transactions.categoryId));
  if (filter.hideMirrors) conditions.push(isNull(transactions.mirrorOfId));
  if (filter.hideGenerated) conditions.push(ne(transactions.createdBy, 'system'));
  if (filter.search?.trim()) {
    // Recherche sans casse ni accents : « intermarche » trouve « Intermarché ».
    const term = `%${normalizeText(filter.search)}%`;
    conditions.push(
      or(
        sql`norm(${transactions.descriptionRaw}) LIKE ${term}`,
        sql`norm(${transactions.merchant}) LIKE ${term}`,
        sql`norm(${transactions.notes}) LIKE ${term}`,
      )!,
    );
  }

  return db
    .select({
      ...getTableColumns(transactions),
      accountName: accounts.name,
      categoryName: categories.name,
      categoryIcon: categories.icon,
      categoryColor: categories.color,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(...conditions))
    .orderBy(desc(transactions.startedAt), desc(transactions.id))
    .limit(filter.limit ?? 1000)
    .offset(filter.offset ?? 0)
    .all();
}

export function getTransaction(db: Db, id: number): Transaction | undefined {
  return db.select().from(transactions).where(eq(transactions.id, id)).get();
}

/** Type de transaction déduit de la catégorie choisie. */
function kindForCategory(db: Db, categoryId: number | null, fallback: TxKind): TxKind {
  if (categoryId == null) return fallback;
  const category = db.select({ kind: categories.kind }).from(categories).where(eq(categories.id, categoryId)).get();
  if (!category) return fallback;
  return category.kind === 'transfert' ? 'transfert_interne' : category.kind;
}

function addLocked(current: string, fields: string[]): string {
  const set = new Set<string>(JSON.parse(current) as string[]);
  fields.forEach((f) => set.add(f));
  return JSON.stringify([...set]);
}

export interface NewTransactionInput {
  accountId: number;
  /** "AAAA-MM-JJ" */
  date: string;
  description: string;
  /** Centimes, négatif pour une dépense. */
  amount: number;
  categoryId?: number | null;
  kind?: TxKind;
  notes?: string | null;
}

export function createTransaction(db: Db, input: NewTransactionInput, actor: Actor = 'user'): Transaction {
  const merchant = merchantFromDescription(input.description);
  const datetime = `${input.date} 12:00:00`;

  // Sans catégorie choisie, les règles s'appliquent comme à l'import.
  let categoryId = input.categoryId ?? null;
  let categorySource: Transaction['categorySource'] = categoryId ? 'manual' : 'none';
  if (categoryId == null) {
    const rule = findMatchingRule(sortRules(db.select().from(rules).all()), {
      descriptionRaw: input.description,
      merchant,
      typeRaw: null,
      netAmount: input.amount,
    });
    if (rule?.categoryId) {
      categoryId = rule.categoryId;
      categorySource = rule.source === 'learned' ? 'learned' : 'rule';
    }
  }
  const kind = input.kind ?? kindForCategory(db, categoryId, input.amount > 0 ? 'revenu' : 'depense');

  return db.transaction((tx) => {
    const created = tx
      .insert(transactions)
      .values({
        accountId: input.accountId,
        typeRaw: 'Saisie manuelle',
        descriptionRaw: input.description,
        merchant,
        startedAt: datetime,
        completedAt: datetime,
        amount: input.amount,
        fee: 0,
        netAmount: input.amount,
        kind,
        categoryId,
        categorySource,
        notes: input.notes ?? null,
        createdBy: actor === 'claude' ? 'claude' : 'user',
      })
      .returning()
      .get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'create', entity: 'transaction', entityId: created.id, after: created });
    return created;
  });
}

export interface TransactionPatch {
  date?: string;
  description?: string;
  merchant?: string;
  /** Centimes (montant hors frais). */
  amount?: number;
  kind?: TxKind;
  categoryId?: number | null;
  notes?: string | null;
  accountId?: number;
}

/** Proposition faite après une recatégorisation (SPEC § 7.4, apprentissage). */
export interface LearningSuggestion {
  merchant: string;
  categoryId: number;
  categoryName: string;
  /** Autres transactions de ce marchand qui changeraient de catégorie. */
  otherCount: number;
}

export interface UpdateResult {
  updated: number;
  suggestion: LearningSuggestion | null;
}

const SYSTEM_LOCKED = 'Ligne calculée automatiquement : change plutôt le rendement ou la valeur du compte.';

export function updateTransaction(db: Db, id: number, patch: TransactionPatch, actor: Actor = 'user'): UpdateResult {
  const before = getTransaction(db, id);
  if (!before) throw new Error(`Transaction ${id} introuvable`);
  if (before.createdBy === 'system') throw new Error(SYSTEM_LOCKED);

  const changes: Partial<Transaction> = {};
  const locked: string[] = [];
  if (patch.date !== undefined) {
    const time = before.startedAt.slice(11) || '12:00:00';
    changes.startedAt = `${patch.date} ${time}`;
    changes.completedAt = `${patch.date} ${before.completedAt.slice(11) || time}`;
    locked.push('date');
  }
  if (patch.description !== undefined) {
    changes.descriptionRaw = patch.description;
    changes.merchant = patch.merchant ?? merchantFromDescription(patch.description);
    locked.push('description');
  } else if (patch.merchant !== undefined) {
    changes.merchant = patch.merchant;
    locked.push('merchant');
  }
  if (patch.amount !== undefined) {
    changes.amount = patch.amount;
    changes.netAmount = patch.amount - before.fee;
    locked.push('amount');
  }
  if (patch.accountId !== undefined) {
    changes.accountId = patch.accountId;
    locked.push('account');
  }
  if (patch.notes !== undefined) changes.notes = patch.notes;
  if (patch.categoryId !== undefined) {
    changes.categoryId = patch.categoryId;
    changes.categorySource = patch.categoryId == null ? 'none' : actor === 'claude' ? 'claude' : 'manual';
    if (patch.kind === undefined) changes.kind = kindForCategory(db, patch.categoryId, before.kind);
  }
  if (patch.kind !== undefined) {
    changes.kind = patch.kind;
    locked.push('kind');
  }
  if (locked.length) changes.lockedFields = addLocked(before.lockedFields, locked);
  changes.updatedAt = nowLocal();

  db.transaction((tx) => {
    tx.update(transactions).set(changes).where(eq(transactions.id, id)).run();
    const after = tx.select().from(transactions).where(eq(transactions.id, id)).get();
    logAudit(tx, { batchId: newBatchId(), actor, action: 'update', entity: 'transaction', entityId: id, before, after });
  });

  const suggestion =
    patch.categoryId != null ? learningSuggestion(db, [id], before.merchant, patch.categoryId) : null;
  return { updated: 1, suggestion };
}

/** Catégorise plusieurs transactions d'un coup. */
export function categorizeTransactions(
  db: Db,
  ids: number[],
  categoryId: number | null,
  actor: Actor = 'user',
): UpdateResult {
  if (ids.length === 0) return { updated: 0, suggestion: null };
  const befores = db.select().from(transactions).where(inArray(transactions.id, ids)).all().filter((t) => t.createdBy !== 'system');
  const batchId = newBatchId();
  const source: Transaction['categorySource'] = categoryId == null ? 'none' : actor === 'claude' ? 'claude' : 'manual';

  db.transaction((tx) => {
    for (const before of befores) {
      tx.update(transactions)
        .set({
          categoryId,
          categorySource: source,
          kind: kindForCategory(db, categoryId, before.kind),
          updatedAt: nowLocal(),
        })
        .where(eq(transactions.id, before.id))
        .run();
      const after = tx.select().from(transactions).where(eq(transactions.id, before.id)).get();
      logAudit(tx, { batchId, actor, action: 'categorize', entity: 'transaction', entityId: before.id, before, after });
    }
  });

  const merchants = new Set(befores.map((b) => b.merchant));
  const suggestion =
    categoryId != null && merchants.size === 1
      ? learningSuggestion(db, ids, [...merchants][0]!, categoryId)
      : null;
  return { updated: befores.length, suggestion };
}

function learningSuggestion(db: Db, ids: number[], merchant: string, categoryId: number): LearningSuggestion | null {
  const category = db.select().from(categories).where(eq(categories.id, categoryId)).get();
  if (!category) return null;

  const others = db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.merchant, merchant),
        isNull(transactions.deletedAt),
        isNull(transactions.mirrorOfId),
        ne(transactions.categorySource, 'manual'),
        or(isNull(transactions.categoryId), ne(transactions.categoryId, categoryId)),
        sql`${transactions.id} NOT IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`,
      ),
    )
    .all();

  // Une règle existe déjà pour ce marchand avec cette catégorie : rien à proposer.
  const existingRule = db
    .select()
    .from(rules)
    .where(and(eq(rules.field, 'merchant'), eq(rules.match, 'equals'), eq(rules.categoryId, categoryId)))
    .all()
    .find((r) => normalizeText(r.pattern) === normalizeText(merchant));
  if (existingRule && others.length === 0) return null;

  return { merchant, categoryId, categoryName: category.name, otherCount: others.length };
}

/**
 * Accepte la suggestion d'apprentissage : crée (ou met à jour) une règle
 * « marchand = X → catégorie » et l'applique aux autres transactions de ce
 * marchand qui n'ont pas été catégorisées à la main.
 */
export function applyCategoryToMerchant(
  db: Db,
  merchant: string,
  categoryId: number,
  actor: Actor = 'user',
): { ruleId: number; updated: number } {
  const batchId = newBatchId();
  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(rules)
      .where(and(eq(rules.field, 'merchant'), eq(rules.match, 'equals'), eq(rules.source, 'learned')))
      .all()
      .find((r) => normalizeText(r.pattern) === normalizeText(merchant));

    let ruleId: number;
    if (existing) {
      tx.update(rules).set({ categoryId }).where(eq(rules.id, existing.id)).run();
      const after = tx.select().from(rules).where(eq(rules.id, existing.id)).get();
      logAudit(tx, { batchId, actor, action: 'learn', entity: 'rule', entityId: existing.id, before: existing, after });
      ruleId = existing.id;
    } else {
      const created = tx
        .insert(rules)
        .values({ field: 'merchant', match: 'equals', pattern: merchant, categoryId, priority: 90, source: 'learned' })
        .returning()
        .get();
      logAudit(tx, { batchId, actor, action: 'learn', entity: 'rule', entityId: created.id, after: created });
      ruleId = created.id;
    }

    const targets = tx
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.merchant, merchant),
          isNull(transactions.deletedAt),
          isNull(transactions.mirrorOfId),
          ne(transactions.categorySource, 'manual'),
        ),
      )
      .all()
      .filter((t) => t.categoryId !== categoryId);

    const kind = kindForCategory(db, categoryId, 'depense');
    for (const before of targets) {
      tx.update(transactions)
        .set({ categoryId, categorySource: 'learned', kind: before.kind === 'transfert_interne' ? before.kind : kind, updatedAt: nowLocal() })
        .where(eq(transactions.id, before.id))
        .run();
      const after = tx.select().from(transactions).where(eq(transactions.id, before.id)).get();
      logAudit(tx, { batchId, actor, action: 'learn', entity: 'transaction', entityId: before.id, before, after });
    }
    return { ruleId, updated: targets.length };
  });
}

/** Met des transactions à la corbeille (suppression douce, contrainte C7). */
export function deleteTransactions(db: Db, ids: number[], actor: Actor = 'user'): number {
  return setDeleted(db, ids, nowLocal(), 'delete', actor);
}

export function restoreTransactions(db: Db, ids: number[], actor: Actor = 'user'): number {
  return setDeleted(db, ids, null, 'restore', actor);
}

function setDeleted(db: Db, ids: number[], value: string | null, action: string, actor: Actor): number {
  if (ids.length === 0) return 0;
  // Les lignes calculées (intérêts estimés) ne passent pas par la corbeille.
  const befores = db.select().from(transactions).where(inArray(transactions.id, ids)).all().filter((t) => t.createdBy !== 'system');
  const batchId = newBatchId();
  db.transaction((tx) => {
    for (const before of befores) {
      tx.update(transactions).set({ deletedAt: value, updatedAt: nowLocal() }).where(eq(transactions.id, before.id)).run();
      const after = tx.select().from(transactions).where(eq(transactions.id, before.id)).get();
      logAudit(tx, { batchId, actor, action, entity: 'transaction', entityId: before.id, before, after });
    }
  });
  return befores.length;
}

/**
 * Réapplique les règles aux transactions non catégorisées à la main
 * (après la création ou la modification d'une règle). Une règle de transfert
 * interne change aussi la nature de la transaction et crée son écriture miroir.
 */
export function reapplyRules(db: Db, actor: Actor = 'user'): number {
  const sorted = sortRules(db.select().from(rules).all());
  const accountNames = new Map(db.select().from(accounts).all().map((a) => [a.id, a.name]));
  const candidates = db
    .select()
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        isNull(transactions.mirrorOfId),
        inArray(transactions.categorySource, ['none', 'rule', 'learned']),
        ne(transactions.kind, 'transfert_interne'),
      ),
    )
    .orderBy(asc(transactions.id))
    .all();

  const batchId = newBatchId();
  let changed = 0;
  db.transaction((tx) => {
    for (const before of candidates) {
      const rule = findMatchingRule(sorted, before);
      if (!rule) continue;

      // Devient un transfert interne : catégorie de transfert + écriture miroir sur le compte lié.
      if (rule.kindOverride === 'transfert_interne') {
        if (JSON.parse(before.lockedFields ?? '[]').includes('kind')) continue;
        tx.update(transactions)
          .set({
            kind: 'transfert_interne',
            transferAccountId: rule.transferAccountId,
            categoryId: rule.categoryId,
            categorySource: 'rule',
            updatedAt: nowLocal(),
          })
          .where(eq(transactions.id, before.id))
          .run();
        const after = tx.select().from(transactions).where(eq(transactions.id, before.id)).get();
        logAudit(tx, { batchId, actor, action: 'reapply_rules', entity: 'transaction', entityId: before.id, before, after });
        if (rule.transferAccountId != null) {
          const sourceName = accountNames.get(before.accountId) ?? 'compte';
          const mirror = tx
            .insert(transactions)
            .values({
              accountId: rule.transferAccountId,
              importId: before.importId,
              typeRaw: before.typeRaw,
              descriptionRaw: (before.netAmount < 0 ? 'Depuis ' : 'Vers ') + sourceName,
              merchant: sourceName,
              startedAt: before.startedAt,
              completedAt: before.completedAt,
              amount: -before.netAmount,
              fee: 0,
              netAmount: -before.netAmount,
              currency: before.currency,
              kind: 'transfert_interne',
              transferAccountId: before.accountId,
              mirrorOfId: before.id,
              categoryId: rule.categoryId,
              categorySource: 'rule',
              createdBy: before.createdBy,
            })
            .returning()
            .get();
          logAudit(tx, { batchId, actor, action: 'reapply_rules', entity: 'transaction', entityId: mirror.id, before: null, after: mirror });
        }
        changed++;
        continue;
      }

      const categoryId = rule.categoryId;
      if (categoryId == null || categoryId === before.categoryId) continue;
      tx.update(transactions)
        .set({
          categoryId,
          categorySource: rule.source === 'learned' ? 'learned' : 'rule',
          kind: rule.kindOverride ?? kindForCategory(db, categoryId, before.kind),
          updatedAt: nowLocal(),
        })
        .where(eq(transactions.id, before.id))
        .run();
      const after = tx.select().from(transactions).where(eq(transactions.id, before.id)).get();
      logAudit(tx, { batchId, actor, action: 'reapply_rules', entity: 'transaction', entityId: before.id, before, after });
      changed++;
    }
  });
  return changed;
}
