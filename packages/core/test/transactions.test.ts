import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  accountBalances,
  applyCategoryToMerchant,
  categorizeTransactions,
  categoryIdByName,
  commitImport,
  createRule,
  createTransaction,
  deleteTransactions,
  getTransaction,
  listTransactions,
  reapplyRules,
  restoreTransactions,
  rules,
  transactions,
  undoLast,
  updateTransaction,
  type Db,
} from '../src';
import { fixture, FIXTURE_NAME, freshDb } from './helpers';

let db: Db;
const idsOf = (merchant: string) =>
  db.select().from(transactions).where(eq(transactions.merchant, merchant)).all().map((t) => t.id);

beforeEach(() => {
  db = freshDb();
  commitImport(db, fixture, FIXTURE_NAME);
});

describe('catégorisation manuelle et apprentissage', () => {
  it('propose d’étendre la catégorie aux autres transactions du marchand', () => {
    const [first] = idsOf('PAUL MARTIN');
    const voyages = categoryIdByName(db, 'Voyages')!;

    const { suggestion } = categorizeTransactions(db, [first!], voyages);
    expect(suggestion).toEqual({ merchant: 'PAUL MARTIN', categoryId: voyages, categoryName: 'Voyages', otherCount: 1 });

    const { updated } = applyCategoryToMerchant(db, 'PAUL MARTIN', voyages);
    expect(updated).toBe(1);
    expect(listTransactions(db, { uncategorized: true, hideMirrors: true }).map((t) => t.merchant)).toEqual(['Jean Dupont']);
    expect(db.select().from(rules).where(eq(rules.source, 'learned')).all()).toHaveLength(1);
  });

  it('propose une règle pour les prochains imports même sans autre transaction', () => {
    const proches = categoryIdByName(db, 'Proches')!;
    const { suggestion } = categorizeTransactions(db, idsOf('Jean Dupont'), proches);
    expect(suggestion?.otherCount).toBe(0);
  });

  it('⌘Z annule l’apprentissage : règle retirée et catégorie d’origine', () => {
    const voyages = categoryIdByName(db, 'Voyages')!;
    applyCategoryToMerchant(db, 'PAUL MARTIN', voyages);
    undoLast(db);
    expect(db.select().from(rules).where(eq(rules.source, 'learned')).all()).toHaveLength(0);
    expect(idsOf('PAUL MARTIN').map((id) => getTransaction(db, id)!.categoryId)).toEqual([null, null]);
  });

  it('ne touche jamais une catégorie choisie à la main (C4)', () => {
    const [manual, other] = idsOf('PAUL MARTIN');
    categorizeTransactions(db, [manual!], categoryIdByName(db, 'Cadeaux')!);
    applyCategoryToMerchant(db, 'PAUL MARTIN', categoryIdByName(db, 'Voyages')!);
    expect(getTransaction(db, manual!)?.categoryId).toBe(categoryIdByName(db, 'Cadeaux'));
    expect(getTransaction(db, other!)?.categoryId).toBe(categoryIdByName(db, 'Voyages'));
  });

  it('change le type selon la catégorie choisie', () => {
    const [id] = idsOf('MANGOPAY');
    categorizeTransactions(db, [id!], categoryIdByName(db, 'Remboursements')!);
    expect(getTransaction(db, id!)?.kind).toBe('revenu');
  });
});

describe('saisie, modification, corbeille', () => {
  it('crée une transaction manuelle catégorisée par les règles et met à jour le solde', () => {
    const tx = createTransaction(db, { accountId: 1, date: '2026-12-02', description: 'Spotify', amount: -1214 });
    expect(tx.categoryId).toBe(categoryIdByName(db, 'Streaming'));
    expect(tx.categorySource).toBe('rule');
    expect(accountBalances(db).find((a) => a.id === 1)?.balance).toBe(73018 - 1214);
  });

  it('verrouille les champs modifiés à la main', () => {
    const [id] = idsOf('Steam');
    updateTransaction(db, id!, { amount: -799, date: '2026-11-17' });
    const tx = getTransaction(db, id!)!;
    expect(JSON.parse(tx.lockedFields)).toEqual(['date', 'amount']);
    expect(tx.netAmount).toBe(-799);
    expect(tx.startedAt).toBe('2026-11-17 19:49:15');
  });

  it('met à la corbeille, restaure, et ⌘Z annule', () => {
    const [id] = idsOf('Steam');
    deleteTransactions(db, [id!]);
    expect(listTransactions(db, { deleted: true }).map((t) => t.id)).toEqual([id]);
    expect(accountBalances(db).find((a) => a.id === 1)?.balance).toBe(73018 + 599);

    restoreTransactions(db, [id!]);
    expect(getTransaction(db, id!)?.deletedAt).toBeNull();

    undoLast(db); // annule la restauration
    expect(getTransaction(db, id!)?.deletedAt).not.toBeNull();
  });

  it('applique une nouvelle règle aux transactions non catégorisées', () => {
    createRule(db, { field: 'merchant', match: 'equals', pattern: 'Jean Dupont', categoryId: categoryIdByName(db, 'Proches')! });
    expect(reapplyRules(db)).toBe(1);
    expect(getTransaction(db, idsOf('Jean Dupont')[0]!)?.categoryId).toBe(categoryIdByName(db, 'Proches'));
  });

  it('recherche dans la description et le marchand', () => {
    expect(listTransactions(db, { search: 'sncf' })).toHaveLength(2);
    expect(listTransactions(db, { search: 'INTERMARCHE', from: '2026-11-18', to: '2026-11-30' })).toHaveLength(2);
    expect(listTransactions(db, { search: 'ile-de-france' })).toHaveLength(1);
  });
});

describe('ordre des catégories', () => {
  it('réordonne des catégories sœurs sans toucher aux autres, de façon annulable', async () => {
    const { listCategories, reorderCategories } = await import('../src');
    const db = freshDb();
    const top = () => listCategories(db).filter((c) => c.kind === 'depense' && !c.parentId).map((c) => c.name);
    const before = top();
    const ids = listCategories(db).filter((c) => c.kind === 'depense' && !c.parentId).map((c) => c.id);
    const reversed = [...ids].reverse();
    reorderCategories(db, reversed);
    expect(top()).toEqual([...before].reverse());
    // Les sous-catégories restent attachées à leur parent.
    expect(listCategories(db).find((c) => c.name === 'Streaming')?.parentName).toBe('Abonnements');
    undoLast(db);
    expect(top()).toEqual(before);
  });

  it('refuse de mélanger des niveaux différents', async () => {
    const { listCategories, reorderCategories } = await import('../src');
    const db = freshDb();
    const all = listCategories(db);
    const parent = all.find((c) => c.name === 'Abonnements')!;
    const child = all.find((c) => c.name === 'Streaming')!;
    expect(() => reorderCategories(db, [child.id, parent.id])).toThrow();
  });
});
