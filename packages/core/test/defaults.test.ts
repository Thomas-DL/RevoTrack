import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  accounts,
  createTransaction,
  DEFAULTS_VERSION,
  findMatchingRule,
  listTransactions,
  openDatabase,
  reapplyRules,
  rules,
  seedDefaults,
  settings,
  sortRules,
  transactions,
  undoLast,
} from '../src';
import { freshDb } from './helpers';

function accountId(db: ReturnType<typeof freshDb>, name: string) {
  return db.select().from(accounts).where(eq(accounts.name, name)).get()!.id;
}

function insertRaw(db: ReturnType<typeof freshDb>, description: string, net: number, type = 'Virement') {
  return db
    .insert(transactions)
    .values({
      accountId: accountId(db, 'Compte courant'),
      typeRaw: type,
      descriptionRaw: description,
      merchant: description,
      startedAt: '2026-10-05 10:00:00',
      completedAt: '2026-10-05 10:00:00',
      amount: net,
      fee: 0,
      netAmount: net,
      currency: 'EUR',
      kind: net < 0 ? 'depense' : 'revenu',
      createdBy: 'import',
    })
    .returning()
    .get();
}

describe('données par défaut', () => {
  it('reconnaît les mouvements internes à Revolut', () => {
    const db = freshDb();
    const sorted = sortRules(db.select().from(rules).all());
    const target = (descriptionRaw: string, typeRaw = 'Virement') => ({ descriptionRaw, merchant: descriptionRaw, typeRaw, netAmount: -100 });
    expect(findMatchingRule(sorted, target('Sur la Pocket EUR Voyage depuis EUR'))?.transferAccountId).toBe(accountId(db, 'Pockets'));
    expect(findMatchingRule(sorted, target('Savings Vault topup'))?.transferAccountId).toBe(accountId(db, 'Pockets'));
    expect(findMatchingRule(sorted, target('Transfer to Revolut Digital Assets Europe Ltd', 'Changes'))?.transferAccountId).toBe(accountId(db, 'Crypto'));
    expect(findMatchingRule(sorted, target('To Fonds monétaires flexibles'))?.transferAccountId).toBe(accountId(db, 'Fonds monétaire'));
    const migration = findMatchingRule(sorted, target('Balance migration to another region or legal entity'));
    expect(migration?.kindOverride).toBe('transfert_interne');
    expect(migration?.transferAccountId).toBeNull();
  });

  it('classe les grandes enseignes sans attraper des mots voisins', () => {
    const db = freshDb();
    const tx = (description: string) => createTransaction(db, { date: '2026-10-01', description, amount: -500, accountId: accountId(db, 'Compte courant') });
    const name = (t: { id: number }) => listTransactions(db, { id: t.id })[0]!.categoryName;
    expect(name(tx('E.Leclerc'))).toBe('Courses');
    expect(name(tx('Petro Est Leclerc'))).toBe('Carburant');
    expect(name(tx('Uber Eats'))).toBe('Restaurants');
    expect(name(tx('Uber'))).toBe('Transports en commun');
    expect(name(tx('Microsoft Store'))).toBe('Loisirs et jeux');
    expect(name(tx('Shops cashback for Zalando'))).toBe('Remboursements');
    expect(name(tx('Espresso Bar'))).toBeNull();
    expect(name(tx('Nettoyage Pro'))).toBeNull();
  });

  it('complète une base créée avec une version plus ancienne', () => {
    const db = freshDb();
    // Simule une base en version 1 : sans les nouveaux comptes ni les nouvelles règles.
    db.delete(rules).where(eq(rules.pattern, 'Sur la Pocket')).run();
    db.delete(rules).where(eq(rules.transferAccountId, accountId(db, 'Crypto'))).run();
    db.delete(accounts).where(eq(accounts.name, 'Crypto')).run();
    db.delete(settings).where(eq(settings.key, 'defaults_version')).run();
    const before = db.select().from(rules).all().length;

    // Réouverture : la mise à niveau rajoute ce qui manque, une seule fois.
    seedDefaults(db);
    seedDefaults(db);
    expect(db.select().from(rules).where(eq(rules.pattern, 'Sur la Pocket')).all()).toHaveLength(1);
    expect(db.select().from(accounts).where(eq(accounts.name, 'Crypto')).all()).toHaveLength(1);
    expect(db.select().from(rules).all().length).toBe(before + 2);
    expect(db.select().from(settings).where(eq(settings.key, 'defaults_version')).get()?.value).toBe(String(DEFAULTS_VERSION));
  });

  it("transforme l'historique en transferts internes, de façon annulable", () => {
    const db = freshDb();
    const pocket = insertRaw(db, 'Sur la Pocket EUR Voyage depuis EUR', -2500);
    insertRaw(db, 'Commerce inconnu', -900, 'Paiement par carte');

    expect(reapplyRules(db)).toBe(1);
    const updated = db.select().from(transactions).where(eq(transactions.id, pocket.id)).get()!;
    expect(updated.kind).toBe('transfert_interne');
    expect(updated.transferAccountId).toBe(accountId(db, 'Pockets'));
    const mirror = db.select().from(transactions).where(eq(transactions.mirrorOfId, pocket.id)).get()!;
    expect(mirror.accountId).toBe(accountId(db, 'Pockets'));
    expect(mirror.netAmount).toBe(2500);

    // Relancer ne refait rien ; annuler retire le miroir et restaure la dépense.
    expect(reapplyRules(db)).toBe(0);
    undoLast(db);
    expect(db.select().from(transactions).where(eq(transactions.mirrorOfId, pocket.id)).all()).toHaveLength(0);
    expect(db.select().from(transactions).where(eq(transactions.id, pocket.id)).get()!.kind).toBe('depense');
  });

  it('crée les six comptes suivis dans une base neuve', () => {
    const db = openDatabase({ path: ':memory:' });
    expect(db.select().from(accounts).all().map((a) => a.name)).toEqual([
      'Compte courant', 'Fonds monétaire', 'Robo portfolio', 'Pro', 'Pockets', 'Crypto',
    ]);
  });
});
