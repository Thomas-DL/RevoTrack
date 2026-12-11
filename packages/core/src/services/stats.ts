/**
 * Chiffres du tableau de bord et des graphiques (SPEC § 6.1, § 6.2, § 7.6).
 *
 * Règle commune : les transferts internes ne comptent ni en dépenses ni en
 * revenus (contrainte C5), et la corbeille est toujours exclue.
 */
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { accounts, categories, imports, snapshots, transactions } from '../db/schema';
import { addDays, addMonths, todayLocal } from '../dates';
import { listTransactions } from './transactions';

export interface BalancePoint {
  /** "AAAA-MM-JJ" */
  date: string;
  /** Solde en fin de journée, en centimes. */
  balance: number;
}

/**
 * Solde d'un compte jour par jour.
 *
 * Point d'ancrage : la première ligne importée qui porte un solde (même si
 * elle est à la corbeille). Le solde de départ en est déduit, puis chaque
 * transaction active est ajoutée dans l'ordre de comptabilisation. Les
 * saisies manuelles et les suppressions sont donc prises en compte.
 *
 * Sans solde bancaire (épargne, investissement), l'ancrage est la dernière
 * valeur saisie : valeur au soir de sa date, puis les virements suivants.
 * `interest` : total des intérêts estimés depuis cette valeur (voir interest.ts).
 */
export function balanceSeries(db: Db, accountId: number): { opening: number; points: BalancePoint[]; interest: number } {
  const all = db
    .select({
      id: transactions.id,
      completedAt: transactions.completedAt,
      netAmount: transactions.netAmount,
      balanceAfter: transactions.balanceAfter,
      deletedAt: transactions.deletedAt,
      createdBy: transactions.createdBy,
      typeRaw: transactions.typeRaw,
    })
    .from(transactions)
    .where(eq(transactions.accountId, accountId))
    .orderBy(asc(transactions.completedAt), asc(transactions.id))
    .all();
  const active = all.filter((t) => t.deletedAt == null);

  // Solde avant la toute première transaction active.
  let opening = 0;
  const anchorIndex = all.findIndex((t) => t.balanceAfter != null);
  if (anchorIndex >= 0) {
    const anchor = all[anchorIndex]!;
    const activeBeforeAnchor = all
      .slice(0, anchorIndex)
      .filter((t) => t.deletedAt == null)
      .reduce((sum, t) => sum + t.netAmount, 0);
    opening = anchor.balanceAfter! - anchor.netAmount - activeBeforeAnchor;
  }

  const snapshot = anchorIndex >= 0 ? undefined : latestSnapshot(db, accountId);
  if (snapshot) {
    const upToSnapshot = active.filter((t) => t.completedAt.slice(0, 10) <= snapshot.date).reduce((s, t) => s + t.netAmount, 0);
    opening = snapshot.value - upToSnapshot;
  }

  const points: BalancePoint[] = [];
  let balance = opening;
  const push = (date: string, value = balance) => {
    if (points.at(-1)?.date === date) points.at(-1)!.balance = value;
    else points.push({ date, balance: value });
  };

  // Jusqu'à la valeur saisie (ou sur toute la période s'il n'y en a pas) : virements seuls.
  const limit = snapshot?.date;
  let i = 0;
  for (; i < active.length; i++) {
    const date = active[i]!.completedAt.slice(0, 10);
    if (limit && date > limit) break;
    balance += active[i]!.netAmount;
    push(date);
  }
  if (!snapshot) return { opening, points, interest: 0 };
  push(snapshot.date);

  // Après la valeur saisie : virements et lignes d'intérêts estimés (voir interest.ts).
  let interest = 0;
  for (const t of active.slice(i)) {
    balance += t.netAmount;
    if (t.createdBy === 'system' && t.typeRaw === 'Intérêts estimés') interest += t.netAmount;
    push(t.completedAt.slice(0, 10));
  }
  return { opening, points, interest };
}

export type Range = '1M' | '3M' | '6M' | '1A' | 'Tout';
const RANGE_DAYS: Record<Exclude<Range, 'Tout'>, number> = { '1M': 30, '3M': 91, '6M': 182, '1A': 365 };

/**
 * Série continue (un point par jour) pour la courbe du solde, jusqu'à
 * aujourd'hui. La courbe ne commence jamais avant la première donnée.
 */
export function balanceHistory(db: Db, accountId: number, range: Range = '3M'): BalancePoint[] {
  const { opening, points: series } = balanceSeries(db, accountId);
  if (series.length === 0) return [];
  const first = series[0]!.date;
  const last = series.at(-1)!.date;
  const today = todayLocal();
  const end = today > last ? today : last;
  const windowStart = range === 'Tout' ? first : addDays(end, -RANGE_DAYS[range]);
  const from = windowStart < first ? first : windowStart;

  let current = opening;
  let i = 0;
  while (i < series.length && series[i]!.date < from) current = series[i++]!.balance;

  const points: BalancePoint[] = [];
  for (let day = from; day <= end; day = addDays(day, 1)) {
    while (i < series.length && series[i]!.date <= day) current = series[i++]!.balance;
    points.push({ date: day, balance: current });
  }
  return points;
}

export interface AccountBalance {
  id: number;
  name: string;
  type: string;
  icon: string | null;
  color: string | null;
  balance: number;
  /** Faux si aucune valeur n'est connue : ni solde bancaire, ni valeur saisie. */
  exact: boolean;
  /** Date de la dernière valeur saisie (comptes sans solde bancaire). */
  valuedAt: string | null;
  /** Rendement annuel en points de base (240 = 2,40 %), null si aucun. */
  apyBp: number | null;
  /** Intérêts estimés depuis la dernière valeur saisie, en centimes. */
  interest: number;
}

/** Dernière valeur saisie d'un compte (la plus récente, puis la dernière enregistrée). */
export function latestSnapshot(db: Db, accountId: number) {
  return db
    .select()
    .from(snapshots)
    .where(eq(snapshots.accountId, accountId))
    .orderBy(desc(snapshots.date), desc(snapshots.id))
    .limit(1)
    .get();
}

export function accountBalances(db: Db): AccountBalance[] {
  const list = db.select().from(accounts).where(eq(accounts.archived, false)).orderBy(asc(accounts.id)).all();
  return list.map((a) => {
    const { points: series, interest } = balanceSeries(db, a.id);
    const hasBankBalance =
      db
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.accountId, a.id), isNotNull(transactions.balanceAfter)))
        .limit(1)
        .get() != null;
    const snapshot = hasBankBalance ? undefined : latestSnapshot(db, a.id);
    return {
      id: a.id,
      name: a.name,
      type: a.type,
      icon: a.icon,
      color: a.color,
      balance: series.at(-1)?.balance ?? 0,
      exact: hasBankBalance || snapshot != null,
      valuedAt: hasBankBalance ? null : (snapshot?.date ?? null),
      apyBp: a.apyBp,
      interest,
    };
  });
}

export interface MonthFlow {
  /** "AAAA-MM" */
  month: string;
  income: number;
  /** Positif. */
  spending: number;
}

/** Revenus et dépenses par mois (date de début), mois sans données inclus. */
/**
 * Entrées et sorties par mois. Avec `transfers`, compte uniquement les
 * transferts internes (versements et retraits d'un compte d'épargne).
 */
export function monthlyCashflow(
  db: Db,
  options: { months?: number; endMonth?: string; accountId?: number; transfers?: boolean } = {},
): MonthFlow[] {
  const months = options.months ?? 6;
  const end = options.endMonth ?? latestMonth(db) ?? todayLocal().slice(0, 7);
  const start = addMonths(end, -(months - 1));

  const rows = db
    .select({
      month: sql<string>`substr(${transactions.startedAt}, 1, 7)`,
      income: options.transfers
        ? sql<number>`coalesce(sum(case when ${transactions.kind} = 'transfert_interne' and ${transactions.netAmount} > 0 then ${transactions.netAmount} end), 0)`
        : sql<number>`coalesce(sum(case when ${transactions.kind} = 'revenu' then ${transactions.netAmount} end), 0)`,
      spending: options.transfers
        ? sql<number>`coalesce(-sum(case when ${transactions.kind} = 'transfert_interne' and ${transactions.netAmount} < 0 then ${transactions.netAmount} end), 0)`
        : sql<number>`coalesce(-sum(case when ${transactions.kind} = 'depense' then ${transactions.netAmount} end), 0)`,
    })
    .from(transactions)
    .where(
      and(
        isNull(transactions.deletedAt),
        sql`substr(${transactions.startedAt}, 1, 7) BETWEEN ${start} AND ${end}`,
        options.accountId ? eq(transactions.accountId, options.accountId) : undefined,
      ),
    )
    .groupBy(sql`1`)
    .all();

  const byMonth = new Map(rows.map((r) => [r.month, r]));
  const result: MonthFlow[] = [];
  for (let m = start; m <= end; m = addMonths(m, 1)) {
    const r = byMonth.get(m);
    result.push({ month: m, income: r?.income ?? 0, spending: r?.spending ?? 0 });
  }
  return result;
}

export interface CategorySpending {
  categoryId: number | null;
  name: string;
  icon: string | null;
  color: string | null;
  /** Positif, en centimes. */
  total: number;
  count: number;
}

/** Dépenses par catégorie sur une période ("AAAA-MM-JJ" inclus). */
export function spendingByCategory(db: Db, from: string, to: string, accountId?: number): CategorySpending[] {
  return db
    .select({
      categoryId: transactions.categoryId,
      name: sql<string>`coalesce(${categories.name}, 'À catégoriser')`,
      icon: categories.icon,
      color: categories.color,
      total: sql<number>`-sum(${transactions.netAmount})`,
      count: sql<number>`count(*)`,
    })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(
      and(
        isNull(transactions.deletedAt),
        eq(transactions.kind, 'depense'),
        sql`${transactions.startedAt} >= ${from}`,
        sql`${transactions.startedAt} < date(${to}, '+1 day')`,
        accountId ? eq(transactions.accountId, accountId) : undefined,
      ),
    )
    .groupBy(transactions.categoryId)
    .orderBy(sql`5 desc`)
    .all();
}

/** Mois contenant des transactions, du plus récent au plus ancien. */
export function monthsWithData(db: Db): string[] {
  return db
    .selectDistinct({ month: sql<string>`substr(${transactions.startedAt}, 1, 7)` })
    .from(transactions)
    // Les intérêts estimés ne suffisent pas à faire apparaître un mois.
    .where(and(isNull(transactions.deletedAt), sql`${transactions.createdBy} <> 'system'`))
    .orderBy(sql`1 desc`)
    .all()
    .map((r) => r.month);
}

export function latestMonth(db: Db): string | null {
  return monthsWithData(db)[0] ?? null;
}

/** Premier et dernier jour d'un mois "AAAA-MM". */
export function monthBounds(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) };
}

export interface Overview {
  month: string | null;
  months: string[];
  currentAccount: AccountBalance | null;
  accounts: AccountBalance[];
  /** Somme des soldes connus (relevés bancaires). L'épargne sans valeur saisie n'y entre pas. */
  netWorth: number;
  /** Vrai si au moins un compte a des mouvements mais pas encore de valeur connue (saisie en V2). */
  netWorthPartial: boolean;
  monthIncome: number;
  monthSpending: number;
  /** Moyenne des dépenses des 3 mois précédents (null sans historique). */
  averageSpending: number | null;
  cashflow: MonthFlow[];
  topCategories: CategorySpending[];
  uncategorizedCount: number;
  lastImport: { importedAt: string; periodEnd: string | null; balanceErrors: number } | null;
  recent: ReturnType<typeof listTransactions>;
}

export function overview(db: Db, month?: string): Overview {
  const months = monthsWithData(db);
  const selected = month ?? months[0] ?? null;
  const balances = accountBalances(db);
  const current = balances.find((a) => a.type === 'courant') ?? null;

  let monthIncome = 0;
  let monthSpending = 0;
  let averageSpending: number | null = null;
  let cashflow: MonthFlow[] = [];
  let topCategories: CategorySpending[] = [];
  if (selected) {
    cashflow = monthlyCashflow(db, { months: 6, endMonth: selected });
    const flow = cashflow.at(-1)!;
    monthIncome = flow.income;
    monthSpending = flow.spending;
    // Seuls les mois entièrement couverts par les relevés comptent dans la moyenne.
    const first = db
      .select({ d: sql<string | null>`min(substr(${transactions.startedAt}, 1, 10))` })
      .from(transactions)
      .where(isNull(transactions.deletedAt))
      .get()?.d;
    const previous = cashflow
      .slice(-4, -1)
      .filter((m) => months.includes(m.month) && first != null && `${m.month}-01` >= first);
    averageSpending = previous.length ? Math.round(previous.reduce((s, m) => s + m.spending, 0) / previous.length) : null;
    const { from, to } = monthBounds(selected);
    topCategories = spendingByCategory(db, from, to);
  }

  const uncategorizedCount = db
    .select({ n: sql<number>`count(*)` })
    .from(transactions)
    .where(
      and(isNull(transactions.deletedAt), isNull(transactions.categoryId), isNull(transactions.mirrorOfId)),
    )
    .get()!.n;

  const last = db.select().from(imports).where(eq(imports.status, 'active')).orderBy(desc(imports.id)).limit(1).get();

  return {
    month: selected,
    months,
    currentAccount: current,
    accounts: balances,
    netWorth: balances.filter((a) => a.exact).reduce((s, a) => s + a.balance, 0),
    netWorthPartial: balances.some((a) => !a.exact && a.balance !== 0),
    monthIncome,
    monthSpending,
    averageSpending,
    cashflow,
    topCategories,
    uncategorizedCount,
    lastImport: last ? { importedAt: last.importedAt, periodEnd: last.periodEnd, balanceErrors: last.balanceErrors } : null,
    recent: listTransactions(db, { limit: 6, hideMirrors: true, hideGenerated: true }),
  };
}
