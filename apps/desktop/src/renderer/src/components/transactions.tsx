/** Avatar, ligne et liste de transactions groupées par jour (style Revolut). */
import { ArrowLeftRight } from 'lucide-react';
import type { CategoryView, TransactionView } from '@/lib/api';
import { dayLabel, initials } from '@/lib/format';
import { iconFor, tint } from '@/lib/icons';
import { Amount, Select } from './ui';
import { cn } from '@/lib/cn';

export function Avatar({ name, color, icon, size = 36 }: { name: string; color?: string | null; icon?: string | null; size?: number }) {
  const Icon = iconFor(icon);
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full text-[12px] font-medium"
      style={{ ...tint(color), width: size, height: size }}
    >
      {Icon ? <Icon size={size * 0.45} strokeWidth={2} /> : initials(name)}
    </span>
  );
}

export function TransactionAvatar({ tx, size }: { tx: TransactionView; size?: number }) {
  if (tx.kind === 'transfert_interne') {
    return (
      <span className="flex shrink-0 items-center justify-center rounded-full" style={{ ...tint('gray'), width: size ?? 36, height: size ?? 36 }}>
        <ArrowLeftRight size={(size ?? 36) * 0.42} />
      </span>
    );
  }
  if (tx.createdBy === 'system') {
    // Intérêts estimés : icône de la catégorie plutôt que des initiales.
    const Icon = iconFor(tx.categoryIcon) ?? iconFor('percent')!;
    return (
      <span className="flex shrink-0 items-center justify-center rounded-full" style={{ ...tint(tx.categoryColor ?? 'green'), width: size ?? 36, height: size ?? 36 }}>
        <Icon size={(size ?? 36) * 0.42} />
      </span>
    );
  }
  return <Avatar name={tx.merchant} color={tx.categoryColor} size={size} />;
}

export function subtitle(tx: TransactionView): string {
  if (tx.kind === 'transfert_interne') return 'Transfert interne';
  if (tx.createdBy === 'system') return 'Estimation quotidienne';
  return tx.categoryName ?? 'À catégoriser';
}

export function TransactionRow({ tx, onClick }: { tx: TransactionView; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className="-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-raised"
    >
      <TransactionAvatar tx={tx} />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{tx.merchant}</span>
        <span className={cn('block truncate text-xs', tx.categoryName || tx.kind === 'transfert_interne' ? 'text-muted' : 'text-warning')}>
          {subtitle(tx)}
        </span>
      </span>
      <Amount cents={tx.netAmount} muted={tx.kind === 'transfert_interne'} />
    </button>
  );
}

/** Liste groupée par jour de l'opération. */
export function TransactionList({ items, onOpen }: { items: TransactionView[]; onOpen: (id: number) => void }) {
  const groups: { day: string; items: TransactionView[] }[] = [];
  for (const tx of items) {
    const day = tx.startedAt.slice(0, 10);
    if (groups.at(-1)?.day === day) groups.at(-1)!.items.push(tx);
    else groups.push({ day, items: [tx] });
  }
  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => (
        <div key={g.day}>
          <div className="mb-1 text-xs text-muted">{dayLabel(g.day)}</div>
          {g.items.map((tx) => (
            <TransactionRow key={tx.id} tx={tx} onClick={() => onOpen(tx.id)} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Liste déroulante des catégories, groupées par type. */
export function CategorySelect({
  categories,
  value,
  onChange,
  emptyLabel = 'À catégoriser',
  className,
  allowEmpty = true,
}: {
  categories: CategoryView[];
  value: number | null;
  onChange: (id: number | null) => void;
  emptyLabel?: string;
  className?: string;
  allowEmpty?: boolean;
}) {
  const groups: [string, CategoryView['kind']][] = [
    ['Dépenses', 'depense'],
    ['Revenus', 'revenu'],
    ['Transferts', 'transfert'],
  ];
  return (
    <Select
      className={className}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    >
      {allowEmpty && <option value="">{emptyLabel}</option>}
      {groups.map(([label, kind]) => (
        <optgroup key={kind} label={label}>
          {categories
            .filter((c) => c.kind === kind)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.parentName ? `${c.parentName} › ${c.name}` : c.name}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}
