/**
 * Intérêts estimés des comptes rémunérés (SPEC § 7.6).
 *
 * Pour un compte qui a un rendement (APY) et une valeur saisie, l'app crée une
 * ligne de revenu « Intérêts estimés » par jour, depuis le lendemain de cette
 * valeur jusqu'à hier (les intérêts d'un jour sont acquis en fin de journée) :
 *
 *   intérêts du jour = solde de la veille × ((1 + APY)^(1/365) − 1)
 *
 * Les fractions de centime sont cumulées : une ligne est créée dès que le
 * cumul atteint un centime (chaque jour pour un solde de quelques centaines
 * d'euros, tous les quelques jours pour un petit solde).
 *
 * Ces lignes sont des données calculées (`created_by = system`) : elles sont
 * recalculées dès que la valeur saisie, le taux ou les virements changent, et
 * ne figurent pas dans le journal d'annulation.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { accounts, categories, transactions, type NewTransaction } from '../db/schema';
import { addDays, todayLocal } from '../dates';
import { latestSnapshot } from './stats';

export const INTEREST_TYPE = 'Intérêts estimés';

/** Taux journalier équivalent à un rendement annuel composé. */
export function dailyRate(apyBp: number): number {
  return Math.pow(1 + apyBp / 10000, 1 / 365) - 1;
}

function percentLabel(apyBp: number): string {
  return `${(apyBp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
}

export interface InterestSyncResult {
  added: number;
  removed: number;
}

/** Met à jour les lignes d'intérêts de tous les comptes. Sans effet si rien n'a changé. */
export function syncInterest(db: Db, options: { today?: string } = {}): InterestSyncResult {
  const yesterday = addDays(options.today ?? todayLocal(), -1);
  const categoryId =
    db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.name, 'Intérêts'), eq(categories.kind, 'revenu')))
      .get()?.id ?? null;

  const result: InterestSyncResult = { added: 0, removed: 0 };
  for (const account of db.select().from(accounts).where(eq(accounts.archived, false)).all()) {
    const rows = db
      .select()
      .from(transactions)
      .where(and(eq(transactions.accountId, account.id), isNull(transactions.deletedAt)))
      .orderBy(asc(transactions.completedAt), asc(transactions.id))
      .all();
    // Les comptes suivis par relevé bancaire ont leurs vrais intérêts dans le relevé.
    if (rows.some((t) => t.balanceAfter != null)) continue;

    const isGenerated = (t: (typeof rows)[number]) => t.createdBy === 'system' && t.typeRaw === INTEREST_TYPE;
    const generated = rows.filter(isGenerated);
    const others = rows.filter((t) => !isGenerated(t));
    const snapshot = latestSnapshot(db, account.id);

    // Seules les lignes postérieures à la dernière valeur saisie sont recalculées.
    const from = snapshot?.date ?? '0000-00-00';
    const current = generated.filter((t) => t.completedAt.slice(0, 10) > from);

    const desired: { date: string; amount: number }[] = [];
    if (snapshot && account.apyBp) {
      const rate = dailyRate(account.apyBp);
      let balance = snapshot.value; // valeur au soir de sa date, virements du jour compris
      // Fractions de centime pas encore versées : comme Revolut, on les cumule et
      // on crée une ligne dès qu'elles atteignent un centime (petits soldes).
      let accrued = 0;
      let i = others.findIndex((t) => t.completedAt.slice(0, 10) > snapshot.date);
      if (i < 0) i = others.length;
      for (let day = addDays(snapshot.date, 1); day <= yesterday; day = addDays(day, 1)) {
        accrued += Math.max(0, balance) * rate;
        const amount = Math.floor(accrued + 1e-9);
        if (amount >= 1) {
          desired.push({ date: day, amount });
          balance += amount;
          accrued -= amount;
        }
        while (i < others.length && others[i]!.completedAt.slice(0, 10) <= day) balance += others[i++]!.netAmount;
      }
    }

    const same =
      current.length === desired.length &&
      current.every((t, k) => t.completedAt.slice(0, 10) === desired[k]!.date && t.netAmount === desired[k]!.amount);
    if (same) continue;

    db.transaction((tx) => {
      if (current.length) {
        tx.delete(transactions).where(inArray(transactions.id, current.map((t) => t.id))).run();
        result.removed += current.length;
      }
      const notes = account.apyBp ? `Estimation RevoTrack au taux de ${percentLabel(account.apyBp)} par an` : null;
      for (const { date, amount } of desired) {
        const values: NewTransaction = {
          accountId: account.id,
          typeRaw: INTEREST_TYPE,
          descriptionRaw: 'Intérêts estimés',
          merchant: 'Intérêts',
          startedAt: `${date} 23:59:00`,
          completedAt: `${date} 23:59:00`,
          amount,
          fee: 0,
          netAmount: amount,
          currency: account.currency,
          kind: 'revenu',
          categoryId,
          categorySource: categoryId ? 'rule' : 'none',
          notes,
          createdBy: 'system',
        };
        tx.insert(transactions).values(values).run();
        result.added++;
      }
    });
  }
  return result;
}
