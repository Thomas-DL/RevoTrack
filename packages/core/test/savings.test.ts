import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  accountBalances,
  accounts,
  balanceSeries,
  commitImport,
  dailyRate,
  deleteSnapshot,
  deleteTransactions,
  listTransactions,
  overview,
  setAccountValue,
  syncInterest,
  undoLast,
  updateAccount,
  updateTransaction,
} from '../src';
import { fixture, FIXTURE_NAME, freshDb } from './helpers';

function setup() {
  const db = freshDb();
  commitImport(db, fixture, FIXTURE_NAME);
  const fonds = db.select().from(accounts).where(eq(accounts.name, 'Fonds monétaire')).get()!;
  const balance = () => accountBalances(db).find((a) => a.id === fonds.id)!;
  return { db, fonds, balance };
}

describe("valeur des comptes d'épargne", () => {
  it("sans valeur saisie, le compte n'entre pas dans le patrimoine", () => {
    const { db, balance } = setup();
    expect(balance().exact).toBe(false);
    const o = overview(db);
    expect(o.netWorth).toBe(o.currentAccount!.balance);
    expect(o.netWorthPartial).toBe(true);
  });

  it('valeur saisie après le dernier virement : le solde est cette valeur', () => {
    const { db, fonds, balance } = setup();
    setAccountValue(db, { accountId: fonds.id, value: 250000, date: '2026-12-01' });
    expect(balance()).toMatchObject({ balance: 250000, exact: true, valuedAt: '2026-12-01' });
    expect(balanceSeries(db, fonds.id).points.at(-1)).toEqual({ date: '2026-12-01', balance: 250000 });
    expect(overview(db).netWorth).toBe(overview(db).currentAccount!.balance + 250000);
  });

  it('valeur saisie en cours de mois : les virements suivants s’y ajoutent', () => {
    const { db, fonds, balance } = setup();
    const after = balanceSeries(db, fonds.id).points;
    const movementsAfter = after.filter((p) => p.date > '2026-11-15');
    expect(movementsAfter.length).toBeGreaterThan(0);
    setAccountValue(db, { accountId: fonds.id, value: 100000, date: '2026-11-15' });
    const series = balanceSeries(db, fonds.id).points;
    const atSnapshot = series.filter((p) => p.date <= '2026-11-15').at(-1)!;
    expect(atSnapshot.balance).toBe(100000);
    const netAfter = series.at(-1)!.balance - atSnapshot.balance;
    expect(balance().balance).toBe(100000 + netAfter);
  });

  it('la dernière valeur gagne, et la saisie s’annule', () => {
    const { db, fonds, balance } = setup();
    setAccountValue(db, { accountId: fonds.id, value: 100000, date: '2026-12-01' });
    const second = setAccountValue(db, { accountId: fonds.id, value: 120000, date: '2026-12-05' });
    expect(balance().balance).toBe(120000);
    undoLast(db);
    expect(balance().balance).toBe(100000);
    const third = setAccountValue(db, { accountId: fonds.id, value: 90000, date: '2026-12-06' });
    deleteSnapshot(db, third.id);
    expect(balance().balance).toBe(100000);
    expect(second.source).toBe('manual');
  });
});

describe('intérêts estimés (APY)', () => {
  const lines = (db: ReturnType<typeof setup>['db'], accountId: number) =>
    listTransactions(db, { accountId }).filter((t) => t.createdBy === 'system');

  it('une ligne de revenu par jour, de la valeur saisie jusqu’à hier', () => {
    const { db, fonds, balance } = setup();
    updateAccount(db, fonds.id, { apyBp: 240 });
    setAccountValue(db, { accountId: fonds.id, value: 1_000_000, date: '2026-12-01' });
    expect(syncInterest(db, { today: '2027-12-02' }).added).toBe(365);
    const rows = lines(db, fonds.id);
    expect(rows).toHaveLength(365);
    expect(rows.every((t) => t.kind === 'revenu' && t.categoryName === 'Intérêts')).toBe(true);
    const dates = rows.map((t) => t.completedAt.slice(0, 10)).sort();
    expect(dates[0]).toBe('2026-12-02');
    expect(dates.at(-1)).toBe('2027-12-01');
    // 10 000 € à 2,40 % pendant un an ≈ 240 € (rendement annuel composé, au centime près chaque jour).
    const total = rows.reduce((s, t) => s + t.netAmount, 0);
    expect(Math.abs(total - 24_000)).toBeLessThan(150);
    expect(balance()).toMatchObject({ balance: 1_000_000 + total, interest: total });
    // Rien ne change si l'on resynchronise le même jour.
    expect(syncInterest(db, { today: '2027-12-02' })).toEqual({ added: 0, removed: 0 });
  });

  it('se recalcule quand la valeur, le taux ou les virements changent', () => {
    const { db, fonds } = setup();
    updateAccount(db, fonds.id, { apyBp: 240 });
    setAccountValue(db, { accountId: fonds.id, value: 500_000, date: '2026-11-01' });
    syncInterest(db, { today: '2026-12-01' });
    const before = lines(db, fonds.id).reduce((s, t) => s + t.netAmount, 0);
    expect(lines(db, fonds.id)).toHaveLength(29); // du 2 au 30 novembre

    updateAccount(db, fonds.id, { apyBp: 300 });
    syncInterest(db, { today: '2026-12-01' });
    expect(lines(db, fonds.id).reduce((s, t) => s + t.netAmount, 0)).toBeGreaterThan(before);

    // Nouvelle valeur saisie : les lignes antérieures restent, les suivantes repartent de là.
    setAccountValue(db, { accountId: fonds.id, value: 600_000, date: '2026-11-20' });
    syncInterest(db, { today: '2026-12-01' });
    const rows = lines(db, fonds.id);
    expect(rows).toHaveLength(29);
    const last = rows.find((t) => t.completedAt.startsWith('2026-11-21'))!;
    expect(Math.abs(last.netAmount - 600_000 * dailyRate(300))).toBeLessThanOrEqual(1);

    updateAccount(db, fonds.id, { apyBp: null });
    syncInterest(db, { today: '2026-12-01' });
    expect(lines(db, fonds.id)).toHaveLength(19); // seules celles d'avant le 20 novembre restent
  });

  it('petit solde : les fractions de centime se cumulent jusqu’à un centime', () => {
    const { db, fonds, balance } = setup();
    updateAccount(db, fonds.id, { apyBp: 240 });
    // 18,93 € ≈ 0,12 centime d'intérêts par jour : arrondir chaque jour donnerait 0.
    setAccountValue(db, { accountId: fonds.id, value: 1_893, date: '2026-12-11' });
    syncInterest(db, { today: '2027-12-12' });
    const rows = lines(db, fonds.id);
    expect(rows.every((t) => t.netAmount === 1)).toBe(true);
    // ≈ 0,45 € sur un an, versés par centimes tous les 8 jours environ.
    expect(rows.length).toBeGreaterThanOrEqual(44);
    expect(rows.length).toBeLessThanOrEqual(46);
    expect(balance().interest).toBe(rows.length);
  });

  it('les lignes calculées ne se modifient pas à la main', () => {
    const { db, fonds } = setup();
    updateAccount(db, fonds.id, { apyBp: 240 });
    setAccountValue(db, { accountId: fonds.id, value: 500_000, date: '2026-11-01' });
    syncInterest(db, { today: '2026-11-05' });
    const [first] = lines(db, fonds.id);
    expect(() => updateTransaction(db, first!.id, { amount: 1 })).toThrow(/calculée/);
    expect(deleteTransactions(db, [first!.id])).toBe(0);
  });

  it('sans valeur saisie, pas d’intérêts (aucune base de calcul)', () => {
    const { db, fonds, balance } = setup();
    updateAccount(db, fonds.id, { apyBp: 240 });
    expect(syncInterest(db, { today: '2026-12-01' }).added).toBe(0);
    expect(balance()).toMatchObject({ exact: false, interest: 0, apyBp: 240 });
  });
});
