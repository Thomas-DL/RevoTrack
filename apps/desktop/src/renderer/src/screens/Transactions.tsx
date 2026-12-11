/** Toutes les transactions : recherche, filtres, édition directe, multi-sélection, corbeille (SPEC § 6.4). */
import { ArchiveRestore, Inbox, Plus, Search, Trash2, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { CategorySelect, TransactionAvatar } from '@/components/transactions';
import { Amount, Button, EmptyState, ErrorNote, Input, PageHeader, Select } from '@/components/ui';
import { api, type TransactionView } from '@/lib/api';
import { useQuery, useRefresh } from '@/lib/data';
import { euros, monthBounds, monthLabel, shortDate } from '@/lib/format';
import { useLearningToast } from '@/lib/learning';
import { useNav } from '@/lib/nav';
import { useToast } from '@/lib/toast';
import { cn } from '@/lib/cn';

type KindFilter = '' | 'depense' | 'revenu' | 'transfert_interne';

export interface TransactionsHandle {
  focusSearch: () => void;
}

export const Transactions = forwardRef<TransactionsHandle>(function Transactions(_props, ref) {
  const { state, openTransaction, newTransaction } = useNav();
  const refresh = useRefresh();
  const toast = useToast();
  const showLearning = useLearningToast();
  const searchRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focusSearch: () => searchRef.current?.focus() }));

  const preset = state.preset ?? {};
  const [search, setSearch] = useState(preset.search ?? '');
  const [month, setMonth] = useState(preset.month ?? '');
  const [categoryId, setCategoryId] = useState<number | null>(preset.categoryId ?? null);
  const [accountId, setAccountId] = useState<number | ''>('');
  const [kind, setKind] = useState<KindFilter>('');
  const [uncategorized, setUncategorized] = useState(preset.uncategorized ?? false);
  const [trash, setTrash] = useState(false);
  const [selection, setSelection] = useState<Set<number>>(new Set());

  // Un nouveau préréglage (venu d'un autre écran) remplace les filtres.
  useEffect(() => {
    setSearch(preset.search ?? '');
    setMonth(preset.month ?? '');
    setCategoryId(preset.categoryId ?? null);
    setUncategorized(preset.uncategorized ?? false);
    setKind('');
    setAccountId('');
    setTrash(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.preset]);

  const { data: categories = [] } = useQuery(() => api.listCategories());
  const { data: accounts = [] } = useQuery(() => api.listAccounts());
  const { data: months = [] } = useQuery(() => api.monthsWithData());

  const bounds = month ? monthBounds(month) : undefined;
  const { data: items = [], error } = useQuery(
    () =>
      api.listTransactions({
        search: search || undefined,
        from: bounds?.from,
        to: bounds?.to,
        categoryId: categoryId ?? undefined,
        accountId: accountId || undefined,
        kind: kind || undefined,
        uncategorized: uncategorized || undefined,
        deleted: trash || undefined,
        // Les écritures miroir et les intérêts estimés de l’épargne ne s’affichent que sur leur propre compte.
        hideMirrors: !accountId || undefined,
        hideGenerated: !accountId || undefined,
        limit: 2000,
      }),
    [search, month, categoryId, accountId, kind, uncategorized, trash],
  );

  useEffect(() => setSelection(new Set()), [search, month, categoryId, accountId, kind, uncategorized, trash]);

  const total = useMemo(() => items.reduce((s, t) => s + (t.kind === 'transfert_interne' ? 0 : t.netAmount), 0), [items]);
  const filtersActive = Boolean(search || month || categoryId || accountId || kind || uncategorized || trash);
  const allSelected = items.length > 0 && selection.size === items.length;

  function toggle(id: number) {
    setSelection((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function categorize(ids: number[], category: number | null) {
    try {
      const { updated, suggestion } = await api.categorizeTransactions(ids, category);
      refresh();
      if (suggestion) showLearning(suggestion);
      else if (ids.length > 1) toast(`${updated} transactions recatégorisées`);
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    }
  }

  async function removeSelection() {
    const ids = [...selection];
    if (trash) {
      await api.restoreTransactions(ids);
      toast(`${ids.length} transaction${ids.length > 1 ? 's' : ''} restaurée${ids.length > 1 ? 's' : ''}`);
    } else {
      await api.deleteTransactions(ids);
      toast(`${ids.length} transaction${ids.length > 1 ? 's' : ''} à la corbeille`, {
        action: { label: 'Annuler', onClick: async () => { await api.undoLast(); refresh(); } },
      });
    }
    setSelection(new Set());
    refresh();
  }

  function resetFilters() {
    setSearch('');
    setMonth('');
    setCategoryId(null);
    setAccountId('');
    setKind('');
    setUncategorized(false);
    setTrash(false);
  }

  return (
    <div className="mx-auto flex h-full max-w-[1180px] flex-col">
      <PageHeader title={trash ? 'Corbeille' : 'Transactions'}>
        <Button variant={trash ? 'primary' : 'secondary'} icon={Trash2} onClick={() => setTrash((t) => !t)}>
          Corbeille
        </Button>
        <Button variant="primary" icon={Plus} onClick={newTransaction}>Nouvelle transaction</Button>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-64">
          <Search size={16} className="pointer-events-none absolute top-3 left-3 text-muted" />
          <Input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher" className="pl-9" />
        </div>
        <Select value={month} onChange={(e) => setMonth(e.target.value)} className="w-44">
          <option value="">Toutes les dates</option>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </Select>
        <CategorySelect categories={categories} value={categoryId} onChange={setCategoryId} emptyLabel="Toutes les catégories" className="w-52" />
        <Select value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')} className="w-44">
          <option value="">Tous les comptes</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
        <Select value={kind} onChange={(e) => setKind(e.target.value as KindFilter)} className="w-40">
          <option value="">Tous les types</option>
          <option value="depense">Dépenses</option>
          <option value="revenu">Revenus</option>
          <option value="transfert_interne">Transferts internes</option>
        </Select>
        <Button variant={uncategorized ? 'primary' : 'secondary'} onClick={() => setUncategorized((u) => !u)}>
          À catégoriser
        </Button>
        {filtersActive && <Button variant="ghost" icon={X} onClick={resetFilters}>Réinitialiser</Button>}
      </div>

      {selection.size > 0 && (
        <div className="mb-3 flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-2 text-sm">
          <span className="font-medium text-accent">{selection.size} sélectionnée{selection.size > 1 ? 's' : ''}</span>
          {!trash && (
            <CategorySelect
              categories={categories}
              value={null}
              onChange={(c) => c != null && categorize([...selection], c)}
              emptyLabel="Catégoriser en…"
              className="h-8 w-56 bg-card"
            />
          )}
          <Button size="sm" variant={trash ? 'secondary' : 'danger'} icon={trash ? ArchiveRestore : Trash2} onClick={removeSelection}>
            {trash ? 'Restaurer' : 'Supprimer'}
          </Button>
          <div className="flex-1" />
          <Button size="sm" variant="ghost" onClick={() => setSelection(new Set())}>Désélectionner</Button>
        </div>
      )}

      {error && <ErrorNote message={error} />}

      <div className="min-h-0 flex-1 overflow-hidden rounded-card bg-card">
        {items.length === 0 ? (
          <EmptyState icon={Inbox} title={trash ? 'La corbeille est vide' : 'Aucune transaction'}>
            {filtersActive && !trash ? 'Aucun résultat avec ces filtres.' : undefined}
          </EmptyState>
        ) : (
          <div className="h-full overflow-y-auto">
            <table className="w-full table-fixed text-sm">
              <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted">
                <tr>
                  <th className="w-12 py-3 pl-5">
                    <input
                      type="checkbox"
                      aria-label="Tout sélectionner"
                      checked={allSelected}
                      onChange={() => setSelection(allSelected ? new Set() : new Set(items.map((t) => t.id)))}
                      className="accent-[var(--accent)]"
                    />
                  </th>
                  <th className="w-24 font-normal">Date</th>
                  <th className="font-normal">Description</th>
                  <th className="w-60 font-normal">Catégorie</th>
                  <th className="w-36 font-normal">Compte</th>
                  <th className="w-32 pr-5 text-right font-normal">Montant</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tx) => (
                  <Row
                    key={tx.id}
                    tx={tx}
                    selected={selection.has(tx.id)}
                    onToggle={() => toggle(tx.id)}
                    onOpen={() => openTransaction(tx.id)}
                    categories={categories}
                    onCategorize={(c) => categorize([tx.id], c)}
                    readOnly={trash}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="flex justify-between px-2 pt-3 text-xs text-muted">
        <span>{items.length} transaction{items.length > 1 ? 's' : ''}{items.length >= 2000 && ' (2 000 premières)'}</span>
        <span className="num">Total hors transferts : {euros(total, { sign: true })}</span>
      </div>
    </div>
  );
});

function Row({
  tx,
  selected,
  onToggle,
  onOpen,
  categories,
  onCategorize,
  readOnly,
}: {
  tx: TransactionView;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
  categories: Parameters<typeof CategorySelect>[0]['categories'];
  onCategorize: (id: number | null) => void;
  readOnly: boolean;
}) {
  return (
    <tr onClick={onOpen} className={cn('cursor-pointer border-t border-line/60 hover:bg-raised/60', selected && 'bg-accent-soft/40')}>
      <td className="py-2 pl-5" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" aria-label="Sélectionner" checked={selected} onChange={onToggle} className="accent-[var(--accent)]" />
      </td>
      <td className="num text-muted">{shortDate(tx.startedAt)}</td>
      <td className="py-2">
        <div className="flex min-w-0 items-center gap-3">
          <TransactionAvatar tx={tx} size={32} />
          <div className="min-w-0">
            <div className="truncate">{tx.merchant}</div>
            {tx.notes && <div className="truncate text-xs text-muted">{tx.notes}</div>}
          </div>
        </div>
      </td>
      <td onClick={(e) => e.stopPropagation()} className="pr-3">
        {tx.kind === 'transfert_interne' || readOnly ? (
          <span className="text-[13px] text-muted">{tx.kind === 'transfert_interne' ? 'Transfert interne' : (tx.categoryName ?? '—')}</span>
        ) : (
          <CategorySelect
            categories={categories}
            value={tx.categoryId}
            onChange={onCategorize}
            className={cn('h-8 bg-transparent text-[13px] hover:bg-raised', tx.categoryId == null && 'text-warning')}
          />
        )}
      </td>
      <td className="truncate text-[13px] text-muted">{tx.accountName}</td>
      <td className="pr-5 text-right">
        <Amount cents={tx.netAmount} muted={tx.kind === 'transfert_interne'} />
      </td>
    </tr>
  );
}
