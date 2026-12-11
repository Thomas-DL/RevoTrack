/**
 * Tests d'acceptation de la V1 : les repères de vérification de novembre 2026
 * (SPEC § 7.7) doivent tous être respectés.
 */
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  accountBalances,
  analyzeImport,
  commitImport,
  listTransactions,
  monthBounds,
  overview,
  revertImport,
  spendingByCategory,
  transactions,
  undoLast,
  updateTransaction,
  type Db,
} from '../src';
import { fixture, FIXTURE_NAME, freshDb } from './helpers';

let db: Db;
beforeEach(() => {
  db = freshDb();
});

describe('aperçu de l’import (§ 7.7)', () => {
  it('reproduit les repères de novembre', () => {
    const preview = analyzeImport(db, fixture, FIXTURE_NAME);

    expect(preview.counts).toMatchObject({ total: 51, new: 51, duplicate: 0, ignored: 0, unmapped: 0, parseErrors: 0 });
    expect(preview.balanceBreaks).toEqual([]);
    expect(preview.balances).toEqual([{ product: 'Valeur actuelle', opening: 35176, closing: 73018 }]);
    expect(preview.summary).toEqual({ transfers: 20, uncategorized: 3, income: 127230, spending: 102147 });
    expect(preview.periodStart).toBe('2026-10-31');
    expect(preview.periodEnd).toBe('2026-11-30');
    expect(preview.alreadyImported).toBe(false);
  });

  it('compte 28 dépenses et 3 revenus', () => {
    const rows = analyzeImport(db, fixture, FIXTURE_NAME).rows;
    expect(rows.filter((r) => r.kind === 'depense')).toHaveLength(28);
    expect(rows.filter((r) => r.kind === 'revenu')).toHaveLength(3);
  });

  it('détecte une rupture de solde', () => {
    const altered = fixture.replace('SNCF,-12.00', 'SNCF,-13.00');
    const preview = analyzeImport(db, altered, 'altere.csv');
    expect(preview.balanceBreaks).toEqual([{ line: 4, expected: 32126, actual: 32226 }]);
  });

  it('ignore les opérations qui ne sont pas terminées', () => {
    const pending = fixture.replace('Steam,-5.99,0.00,EUR,TERMINÉ', 'Steam,-5.99,0.00,EUR,EN ATTENTE');
    const preview = analyzeImport(db, pending, 'attente.csv');
    expect(preview.counts.ignored).toBe(1);
    expect(preview.rows.find((r) => r.merchant === 'Steam')?.reason).toBe('État « EN ATTENTE »');
  });

  it('demande quoi faire d’un produit inconnu', () => {
    const other = fixture.replace('Paiement par carte,Valeur actuelle,2026-10-31', 'Paiement par carte,Épargne X,2026-10-31');
    const preview = analyzeImport(db, other, 'autre.csv');
    expect(preview.counts.unmapped).toBe(1);
    expect(preview.products.find((p) => p.product === 'Épargne X')).toMatchObject({ accountId: null, rows: 1 });
  });
});

describe('enregistrement de l’import', () => {
  it('écrit 51 transactions et 20 écritures miroirs', () => {
    const result = commitImport(db, fixture, FIXTURE_NAME);
    expect(result).toMatchObject({ added: 51, mirrors: 20, duplicate: 0 });
    expect(db.select().from(transactions).all()).toHaveLength(71);
  });

  it('ne rajoute rien si on réimporte le même fichier', () => {
    commitImport(db, fixture, FIXTURE_NAME);
    const preview = analyzeImport(db, fixture, FIXTURE_NAME);
    expect(preview.alreadyImported).toBe(true);
    expect(preview.counts).toMatchObject({ new: 0, duplicate: 51 });
    expect(commitImport(db, fixture, FIXTURE_NAME).added).toBe(0);
  });

  it('catégorise automatiquement au moins 90 % des transactions réelles', () => {
    commitImport(db, fixture, FIXTURE_NAME);
    const real = db
      .select()
      .from(transactions)
      .where(and(isNull(transactions.mirrorOfId), eq(transactions.accountId, 1)))
      .all()
      .filter((t) => t.kind !== 'transfert_interne');
    const categorized = real.filter((t) => t.categoryId != null);
    expect(real).toHaveLength(31);
    expect(categorized.length / real.length).toBeGreaterThanOrEqual(0.9);
    // Les 3 non catégorisées sont les virements vers des personnes.
    expect(real.filter((t) => t.categoryId == null).map((t) => t.merchant).sort()).toEqual([
      'Jean Dupont',
      'PAUL MARTIN',
      'PAUL MARTIN',
    ]);
  });

  it('classe correctement des cas ambigus', () => {
    commitImport(db, fixture, FIXTURE_NAME);
    const all = listTransactions(db, { hideMirrors: true });
    const categoryOf = (merchant: string) => all.find((t) => t.merchant === merchant)?.categoryName;
    expect(categoryOf('Station-service Intermarché')).toBe('Carburant');
    expect(categoryOf('Intermarché')).toBe('Courses');
    expect(categoryOf('STE EURO SYNERGIE')).toBe('Salaire');
    expect(categoryOf('MANGOPAY')).toBe('Ventes');
    expect(categoryOf("Frais d'abonnement Premium")).toBe('Frais bancaires');
  });

  it('calcule les soldes des comptes', () => {
    commitImport(db, fixture, FIXTURE_NAME);
    const balances = Object.fromEntries(accountBalances(db).map((a) => [a.name, a]));
    expect(balances['Compte courant']).toMatchObject({ balance: 73018, exact: true });
    // Apports nets connus : 10,41 € d'arrondis − 250 € retirés.
    expect(balances['Fonds monétaire']).toMatchObject({ balance: 1041 - 25000, exact: false });
    expect(balances['Robo portfolio']?.balance).toBe(10000);
    expect(balances['Pro']?.balance).toBe(1200);
  });

  it('donne les vrais revenus et dépenses du mois, hors transferts internes', () => {
    commitImport(db, fixture, FIXTURE_NAME);
    const o = overview(db);
    expect(o.month).toBe('2026-11');
    expect(o.monthIncome).toBe(127230);
    // Le mois se calcule sur la date de début : o2switch (31 oct.) compte en octobre.
    expect(o.monthSpending).toBe(102147 - 1650);
    expect(o.uncategorizedCount).toBe(3);

    const { from, to } = monthBounds('2026-11');
    const byCategory = spendingByCategory(db, from, to);
    // o2switch du 31 octobre compte en octobre (date de début).
    expect(byCategory.reduce((s, c) => s + c.total, 0)).toBe(102147 - 1650);
  });
});

describe('annulation d’un import', () => {
  it('supprime transactions et miroirs, puis ⌘Z les remet', () => {
    const { importId } = commitImport(db, fixture, FIXTURE_NAME);
    expect(revertImport(db, importId)).toEqual({ removed: 71, kept: 0 });
    expect(db.select().from(transactions).all()).toHaveLength(0);

    // L'import peut être refait après annulation.
    expect(analyzeImport(db, fixture, FIXTURE_NAME).counts.new).toBe(51);

    const undone = undoLast(db);
    expect(undone?.action).toBe('revert_import');
    expect(db.select().from(transactions).all()).toHaveLength(71);
  });

  it('conserve une transaction modifiée à la main (C4)', () => {
    const { importId } = commitImport(db, fixture, FIXTURE_NAME);
    const steam = db.select().from(transactions).where(eq(transactions.merchant, 'Steam')).get()!;
    updateTransaction(db, steam.id, { notes: 'Jeu offert', amount: -600 });

    expect(revertImport(db, importId)).toEqual({ removed: 70, kept: 1 });
    const left = db.select().from(transactions).where(isNotNull(transactions.id)).all();
    expect(left.map((t) => t.merchant)).toEqual(['Steam']);
  });
});
