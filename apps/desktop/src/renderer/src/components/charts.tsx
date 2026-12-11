/**
 * Graphiques (SPEC § 9.4) : barres arrondies, élément sélectionné en couleur
 * d'accent, le reste en gris. Courbe de solde avec Recharts.
 */
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { euros, monthLabel, shortDate } from '@/lib/format';
import { iconFor, tint } from '@/lib/icons';
import { cn } from '@/lib/cn';

export interface MonthValue {
  month: string;
  value: number;
}

/** Barres verticales par mois ; cliquer sur une barre sélectionne le mois. */
export function MonthlyBars({
  data,
  selected,
  onSelect,
  height = 96,
}: {
  data: MonthValue[];
  selected?: string | null;
  onSelect?: (month: string) => void;
  height?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div>
      <div className="flex items-end gap-2" style={{ height }}>
        {data.map((d) => (
          <button
            key={d.month}
            title={`${monthLabel(d.month)} : ${euros(d.value)}`}
            onClick={() => onSelect?.(d.month)}
            className="group flex h-full flex-1 items-end"
          >
            <span
              className={cn(
                'block w-full rounded-lg transition-colors',
                d.month === selected ? 'bg-accent' : 'bg-[var(--bar)] group-hover:bg-hover',
              )}
              style={{ height: `${Math.max(4, (d.value / max) * 100)}%` }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        {data.map((d) => (
          <span key={d.month} className={cn('flex-1 text-center text-[11px]', d.month === selected ? 'text-fg' : 'text-muted')}>
            {monthLabel(d.month, true)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Entrées (vert) et sorties (gris) côte à côte, mois par mois. */
export function CashflowBars({
  data,
  selected,
  onSelect,
  height = 140,
}: {
  data: { month: string; income: number; spending: number }[];
  selected?: string | null;
  onSelect?: (month: string) => void;
  height?: number;
}) {
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.spending]));
  return (
    <div>
      <div className="flex items-end gap-3" style={{ height }}>
        {data.map((d) => (
          <button
            key={d.month}
            onClick={() => onSelect?.(d.month)}
            title={`${monthLabel(d.month)}\nEntrées : ${euros(d.income)}\nSorties : ${euros(d.spending)}`}
            className={cn('flex h-full flex-1 items-end justify-center gap-1 rounded-lg', d.month === selected && 'bg-raised/60')}
          >
            <span className="block w-[38%] rounded-md bg-income/80" style={{ height: `${Math.max(3, (d.income / max) * 100)}%` }} />
            <span
              className={cn('block w-[38%] rounded-md', d.month === selected ? 'bg-accent' : 'bg-[var(--bar)]')}
              style={{ height: `${Math.max(3, (d.spending / max) * 100)}%` }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-3">
        {data.map((d) => (
          <span key={d.month} className={cn('flex-1 text-center text-[11px]', d.month === selected ? 'text-fg' : 'text-muted')}>
            {monthLabel(d.month, true)}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface CategoryValue {
  categoryId: number | null;
  name: string;
  icon: string | null;
  color: string | null;
  total: number;
  count: number;
}

/** Barres horizontales par catégorie (plus lisibles qu'un camembert). */
export function CategoryBars({ data, onSelect, limit }: { data: CategoryValue[]; onSelect?: (c: CategoryValue) => void; limit?: number }) {
  const items = limit ? data.slice(0, limit) : data;
  const max = Math.max(1, ...items.map((d) => d.total));
  const sum = data.reduce((s, d) => s + d.total, 0);
  return (
    <div className="flex flex-col gap-1">
      {items.map((d) => {
        const Icon = iconFor(d.icon);
        return (
          <button
            key={d.categoryId ?? 'none'}
            onClick={() => onSelect?.(d)}
            className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-raised"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full" style={tint(d.categoryId ? d.color : 'yellow')}>
              {Icon ? <Icon size={15} /> : <span className="text-xs">?</span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13px]">{d.name}</span>
                <span className="num text-[13px]">{euros(d.total)}</span>
              </span>
              <span className="mt-1.5 flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                  <span className="block h-full rounded-full" style={{ width: `${(d.total / max) * 100}%`, background: tint(d.color).color }} />
                </span>
                <span className="num w-9 text-right text-[11px] text-muted">{sum ? Math.round((d.total / sum) * 100) : 0} %</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Courbe du solde jour par jour. */
export function BalanceChart({ data, height = 240 }: { data: { date: string; balance: number }[]; height?: number }) {
  const values = data.map((d) => d.balance / 100);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max(10, (max - min) * 0.15);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data.map((d) => ({ date: d.date, value: d.balance / 100 }))} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="date"
          tickFormatter={(d: string) => shortDate(d)}
          tick={{ fill: 'var(--text-2)', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          minTickGap={48}
        />
        <YAxis
          domain={[Math.floor(min - padding), Math.ceil(max + padding)]}
          tickFormatter={(v: number) => euros(v * 100, { round: true })}
          tick={{ fill: 'var(--text-2)', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={72}
          orientation="right"
        />
        <Tooltip
          cursor={{ stroke: 'var(--border)' }}
          contentStyle={{ background: 'var(--raised)', border: 'none', borderRadius: 12, color: 'var(--text)', fontSize: 12 }}
          labelFormatter={(d) => shortDate(String(d))}
          formatter={(v) => [euros(Math.round(Number(v) * 100)), 'Solde']}
        />
        <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2} fill="url(#balanceFill)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
