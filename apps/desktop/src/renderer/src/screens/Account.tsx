/**
 * Comptes : un onglet par compte suivi (SPEC § 6.2 et § 6.3).
 * - Compte courant : courbe du solde, flux mensuels, catégories, transactions.
 * - Épargne et investissement : valeur saisie à la main, versements et retraits.
 */
import { ChevronLeft, ChevronRight, PencilLine, Percent, Trash2, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BalanceChart, CashflowBars, CategoryBars } from '@/components/charts';
import { Avatar, TransactionList } from '@/components/transactions';
import { BigAmount, Button, Card, EmptyState, ErrorNote, IconButton, Input, Segmented } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useQuery, useRefresh } from '@/lib/data';
import { euros, localDay, monthBounds, monthLabel, parseAmountInput, shortDate } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { useToast } from '@/lib/toast';

type Range = '1M' | '3M' | '6M' | '1A' | 'Tout';
type AccountBalance = ApiResult<'accountBalances'>[number];

export function Account() {
  const { state, navigate, openTransaction } = useNav();
  const [range, setRange] = useState<Range>('3M');
  const [month, setMonth] = useState<string | undefined>();
  const [chosen, setChosen] = useState<number | undefined>(state.accountId);

  // Arrivée depuis le tableau de bord sur un compte précis.
  useEffect(() => {
    if (state.accountId) setChosen(state.accountId);
  }, [state.accountId]);

  const { data: accounts = [] } = useQuery(() => api.accountBalances());
  const account = accounts.find((a) => a.id === chosen) ?? accounts.find((a) => a.type === 'courant');
  const accountId = account?.id;
  const isBank = account?.type === 'courant';

  const { data: months = [] } = useQuery(() => api.monthsWithData());
  const selected = month ?? months[0];

  const { data: history = [] } = useQuery(async () => (accountId ? api.balanceHistory(accountId, range) : []), [accountId, range]);
  const { data: flows = [] } = useQuery(
    async () => (accountId && months[0] ? api.monthlyCashflow({ months: 12, endMonth: months[0], accountId, transfers: !isBank }) : []),
    [accountId, months[0], isBank],
  );
  const bounds = selected ? monthBounds(selected) : null;
  const { data: categories = [] } = useQuery(
    async () => (bounds && accountId && isBank ? api.spendingByCategory(bounds.from, bounds.to, accountId) : []),
    [selected, accountId, isBank],
  );
  const { data: items = [], error } = useQuery(
    async () => (bounds && accountId ? api.listTransactions({ accountId, from: bounds.from, to: bounds.to }) : []),
    [selected, accountId],
  );

  if (error) return <ErrorNote message={error} />;
  if (!account) return null;
  if (!selected) return <EmptyState icon={Wallet} title="Pas encore de données">Importe un relevé pour voir l’évolution du solde.</EmptyState>;

  const index = months.indexOf(selected);
  const flow = flows.find((f) => f.month === selected);
  const pick = (id: number) => {
    setChosen(id);
    navigate('account', { accountId: id });
  };

  return (
    <div className="mx-auto flex max-w-[1080px] flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        {accounts.map((a) => (
          <button
            key={a.id}
            onClick={() => pick(a.id)}
            className={cn(
              'flex items-center gap-2 rounded-full py-1.5 pr-4 pl-1.5 text-[13px] transition-colors',
              a.id === account.id ? 'bg-fg text-canvas' : 'bg-card text-muted hover:text-fg',
            )}
          >
            <Avatar name={a.name} color={a.color} icon={a.icon} size={26} />
            {a.name}
          </button>
        ))}
      </div>

      <Card>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[13px] text-muted">{account.name} · EUR</div>
            {account.exact ? (
              <BigAmount cents={account.balance} className="text-[36px]" />
            ) : (
              <div className="py-1.5 text-[28px] font-medium text-muted">Valeur à renseigner</div>
            )}
            {!isBank && <ValueLine account={account} />}
            {!isBank && <YieldLine account={account} />}
          </div>
          {account.exact && (
            <Segmented value={range} onChange={setRange} options={(['1M', '3M', '6M', '1A', 'Tout'] as Range[]).map((r) => ({ value: r, label: r }))} />
          )}
        </div>
        {account.exact ? (
          <div className="mt-4">
            <BalanceChart data={history} />
          </div>
        ) : (
          <p className="mt-3 max-w-xl text-sm text-muted">
            Le relevé du compte courant montre seulement les virements vers ce compte, pas sa valeur (intérêts, plus-values). Saisis la valeur affichée
            dans Revolut : RevoTrack y ajoutera ensuite les virements suivants.
          </p>
        )}
      </Card>

      <div className="grid grid-cols-[1.2fr_1fr] gap-5">
        <Card
          title={isBank ? 'Entrées et sorties par mois' : 'Versements et retraits par mois'}
          action={
            <span className="flex items-center gap-3 text-[11px] text-muted">
              <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-income" /> {isBank ? 'Entrées' : 'Versements'}</span>
              <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-accent" /> {isBank ? 'Sorties' : 'Retraits'}</span>
            </span>
          }
        >
          <CashflowBars data={flows} selected={selected} onSelect={(m) => months.includes(m) && setMonth(m)} />
        </Card>
        <Card
          title={
            <span className="flex items-center gap-1">
              <IconButton icon={ChevronLeft} label="Mois précédent" disabled={!months[index + 1]} onClick={() => setMonth(months[index + 1])} className="disabled:opacity-30" />
              <span className="text-fg">{monthLabel(selected)}</span>
              <IconButton icon={ChevronRight} label="Mois suivant" disabled={index <= 0} onClick={() => setMonth(months[index - 1])} className="disabled:opacity-30" />
            </span>
          }
        >
          <div className="mb-3 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-raised px-3 py-2">
              <div className="text-[11px] text-muted">{isBank ? 'Entrées' : 'Versements'}</div>
              <div className="num text-income">{euros(flow?.income ?? 0, { sign: true })}</div>
            </div>
            <div className="rounded-2xl bg-raised px-3 py-2">
              <div className="text-[11px] text-muted">{isBank ? 'Sorties' : 'Retraits'}</div>
              <div className="num">{euros(flow?.spending ? -flow.spending : 0)}</div>
            </div>
          </div>
          {isBank ? (
            <CategoryBars
              data={categories}
              onSelect={(c) =>
                navigate('transactions', { preset: c.categoryId ? { categoryId: c.categoryId, month: selected } : { uncategorized: true, month: selected } })
              }
            />
          ) : (
            <ValueHistory accountId={account.id} />
          )}
        </Card>
      </div>

      <Card title={`Mouvements de ${monthLabel(selected).toLowerCase()}`}>
        {items.length ? <TransactionList items={items} onOpen={openTransaction} /> : <p className="text-sm text-muted">Aucun mouvement ce mois-ci.</p>}
      </Card>
    </div>
  );
}

/** Date de la dernière valeur et formulaire pour la mettre à jour. */
function ValueLine({ account }: { account: AccountBalance }) {
  const refresh = useRefresh();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localDay(new Date()));

  async function save() {
    const value = parseAmountInput(amount);
    if (value == null) {
      toast('Montant invalide', { tone: 'error' });
      return;
    }
    await api.setAccountValue({ accountId: account.id, value, date });
    setOpen(false);
    setAmount('');
    refresh();
    toast(`Valeur de ${account.name} enregistrée`, {
      action: { label: 'Annuler', onClick: async () => { await api.undoLast(); refresh(); } },
    });
  }

  if (!open) {
    return (
      <div className="mt-1 flex items-center gap-3 text-xs text-muted">
        {account.valuedAt && <span>Valeur saisie le {shortDate(account.valuedAt)}, virements suivants inclus</span>}
        <Button size="sm" variant={account.exact ? 'ghost' : 'primary'} icon={PencilLine} onClick={() => setOpen(true)}>
          {account.exact ? 'Mettre à jour la valeur' : 'Saisir la valeur'}
        </Button>
      </div>
    );
  }
  return (
    <form
      className="mt-2 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Input autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Valeur en €" className="h-9 w-36" inputMode="decimal" />
      <Input type="date" value={date} max={localDay(new Date())} onChange={(e) => setDate(e.target.value)} className="h-9 w-40" />
      <Button size="sm" variant="primary" type="submit">Enregistrer</Button>
      <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>Annuler</Button>
    </form>
  );
}

/** Valeurs saisies pour un compte d'épargne. */
function ValueHistory({ accountId }: { accountId: number }) {
  const refresh = useRefresh();
  const { data: snapshots = [] } = useQuery(() => api.listSnapshots(accountId), [accountId]);
  if (snapshots.length === 0) return <p className="text-sm text-muted">Aucune valeur saisie pour l’instant.</p>;
  return (
    <div className="flex flex-col">
      <div className="mb-1 text-[11px] text-muted">Valeurs saisies</div>
      {snapshots.slice(0, 6).map((s) => (
        <div key={s.id} className="flex items-center justify-between border-t border-line/60 py-1.5 text-[13px]">
          <span className="text-muted">{shortDate(s.date)}</span>
          <span className="flex items-center gap-2">
            <span className="num">{euros(s.value)}</span>
            <IconButton icon={Trash2} label="Supprimer cette valeur" onClick={async () => { await api.deleteSnapshot(s.id); refresh(); }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Rendement annuel (APY) : intérêts estimés depuis la dernière valeur saisie. */
function YieldLine({ account }: { account: AccountBalance }) {
  const refresh = useRefresh();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [rate, setRate] = useState('');

  async function save() {
    const trimmed = rate.trim().replace(',', '.').replace('%', '');
    const value = trimmed === '' ? null : Number(trimmed);
    if (value != null && (!Number.isFinite(value) || value < 0 || value > 100)) {
      toast('Taux invalide', { tone: 'error' });
      return;
    }
    await api.updateAccount(account.id, { apyBp: value == null ? null : Math.round(value * 100) });
    setEditing(false);
    refresh();
    toast(value == null ? 'Rendement retiré' : `Rendement de ${account.name} : ${percent(Math.round(value * 100))}`);
  }

  if (editing) {
    return (
      <form
        className="mt-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Input autoFocus value={rate} onChange={(e) => setRate(e.target.value)} placeholder="2,40" className="h-9 w-24" inputMode="decimal" />
        <span className="text-sm text-muted">% par an (APY)</span>
        <Button size="sm" variant="primary" type="submit">Enregistrer</Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>Annuler</Button>
      </form>
    );
  }

  const start = () => {
    setRate(account.apyBp != null ? (account.apyBp / 100).toString().replace('.', ',') : '');
    setEditing(true);
  };
  if (account.apyBp == null) {
    return (
      <div className="mt-1">
        <Button size="sm" variant="ghost" icon={Percent} onClick={start}>Ajouter un rendement annuel</Button>
      </div>
    );
  }
  const yearly = account.exact ? Math.round(Math.max(0, account.balance) * (account.apyBp / 10000)) : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      <span className="rounded-full bg-income/15 px-2 py-0.5 font-medium text-income">{percent(account.apyBp)} par an</span>
      {account.valuedAt ? (
        <span>
          {euros(account.interest, { sign: true })} d’intérêts ajoutés jour par jour depuis le {shortDate(account.valuedAt)}
          {yearly != null && <> · environ {euros(yearly)} par an au taux actuel</>}
        </span>
      ) : (
        <span>Saisis la valeur du compte pour calculer les intérêts.</span>
      )}
      <Button size="sm" variant="ghost" icon={PencilLine} onClick={start}>Modifier</Button>
    </div>
  );
}

function percent(bp: number): string {
  return `${(bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
}
