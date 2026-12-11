/** Tableau de bord (SPEC § 6.1). */
import { ChevronLeft, ChevronRight, CircleCheck, FileUp, List, Plus, Settings, TriangleAlert, Upload, Wallet } from 'lucide-react';
import { useState } from 'react';
import { CategoryBars, MonthlyBars } from '@/components/charts';
import { Avatar, TransactionList } from '@/components/transactions';
import { BigAmount, Button, Card, EmptyState, ErrorNote, IconButton, Pill, RoundAction } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';
import { useQuery } from '@/lib/data';
import { euros, monthLabel, shortDate } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { cn } from '@/lib/cn';

export function Dashboard() {
  const { navigate, newTransaction, openTransaction } = useNav();
  const [month, setMonth] = useState<string | undefined>();
  const { data, error } = useQuery(() => api.overview(month), [month]);

  if (error) return <ErrorNote message={error} />;
  if (!data) return null;

  if (!data.month) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState
          icon={FileUp}
          title="Importe ton premier relevé"
          action={<Button variant="primary" icon={Upload} onClick={() => navigate('import')}>Importer un CSV</Button>}
        >
          Exporte un relevé CSV depuis Revolut (idéalement 12 mois d’historique), puis glisse-le dans la fenêtre.
        </EmptyState>
      </div>
    );
  }

  const index = data.months.indexOf(data.month);
  const older = data.months[index + 1];
  const newer = index > 0 ? data.months[index - 1] : undefined;
  const delta = data.averageSpending != null ? data.monthSpending - data.averageSpending : null;
  const alerts = buildAlerts(data, navigate);

  return (
    <div className="mx-auto flex max-w-[1080px] flex-col gap-5">
      <div className="flex items-center justify-end gap-1">
        <IconButton icon={ChevronLeft} label="Mois précédent" disabled={!older} onClick={() => setMonth(older)} className="disabled:opacity-30" />
        <span className="w-36 text-center text-sm">{monthLabel(data.month)}</span>
        <IconButton icon={ChevronRight} label="Mois suivant" disabled={!newer} onClick={() => setMonth(newer)} className="disabled:opacity-30" />
      </div>

      <section className="flex flex-col items-center gap-1 text-center">
        <span className="text-[13px] text-muted">{data.currentAccount?.name ?? 'Compte courant'} · EUR</span>
        <BigAmount cents={data.currentAccount?.balance ?? 0} className="text-[44px] leading-tight" />
        <Pill className="mt-1">
          Patrimoine net {euros(data.netWorth)}
          {data.netWorthPartial && ' · épargne à renseigner'}
        </Pill>
      </section>

      <div className="flex justify-center gap-4 py-1">
        <RoundAction icon={Upload} label="Importer" onClick={() => navigate('import')} />
        <RoundAction icon={Plus} label="Ajouter" onClick={newTransaction} />
        <RoundAction icon={List} label="Transactions" onClick={() => navigate('transactions')} />
        <RoundAction icon={Settings} label="Réglages" onClick={() => navigate('settings')} />
      </div>

      <div className="grid grid-cols-[1.25fr_1fr] gap-5">
        <Card title={`Dépensé en ${monthLabel(data.month).toLowerCase()}`}>
          <div className="num text-[26px] font-medium">{euros(data.monthSpending)}</div>
          <div className="mb-4 text-xs text-muted">
            {delta == null
              ? 'Hors virements internes'
              : `${delta > 0 ? '+' : ''}${euros(delta)} par rapport à la moyenne (${euros(data.averageSpending!)})`}
          </div>
          <MonthlyBars
            data={data.cashflow.map((m) => ({ month: m.month, value: m.spending }))}
            selected={data.month}
            onSelect={(m) => data.months.includes(m) && setMonth(m)}
          />
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4">
            <div>
              <div className="text-xs text-muted">Revenus</div>
              <div className="num mt-0.5 text-base text-income">{euros(data.monthIncome, { sign: true })}</div>
            </div>
            <div>
              <div className="text-xs text-muted">Solde du mois</div>
              <div className={cn('num mt-0.5 text-base', data.monthIncome - data.monthSpending >= 0 ? 'text-income' : 'text-danger')}>
                {euros(data.monthIncome - data.monthSpending, { sign: true })}
              </div>
            </div>
          </div>
        </Card>

        <Card title="Où part ton argent">
          {data.topCategories.length === 0 ? (
            <p className="text-sm text-muted">Aucune dépense ce mois-ci.</p>
          ) : (
            <CategoryBars
              data={data.topCategories}
              limit={6}
              onSelect={(c) =>
                navigate('transactions', {
                  preset: c.categoryId ? { categoryId: c.categoryId, month: data.month! } : { uncategorized: true, month: data.month! },
                })
              }
            />
          )}
        </Card>
      </div>

      <div className="grid grid-cols-[1fr_1.25fr] gap-5">
        <Card title="Comptes">
          <div className="flex flex-col gap-1">
            {data.accounts.map((a) => (
              <button
                key={a.id}
                onClick={() => navigate('account', { accountId: a.id })}
                className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-raised"
              >
                <Avatar name={a.name} color={a.color} icon={a.icon} size={34} />
                <span className="flex-1">
                  <span className="block text-[13px]">{a.name}</span>
                  {a.valuedAt && (
                    <span className="block text-[11px] text-muted">
                      Valeur au {shortDate(a.valuedAt)}, virements{a.apyBp ? ' et intérêts estimés' : ''} inclus
                    </span>
                  )}
                </span>
                {a.exact ? (
                  <span className="num text-[13px]">{euros(a.balance)}</span>
                ) : (
                  <span className="text-[12px] text-accent">Saisir la valeur</span>
                )}
                <ChevronRight size={16} className="text-muted" />
              </button>
            ))}
          </div>
        </Card>

        <Card title="À surveiller">
          {alerts.length === 0 ? (
            <div className="flex items-center gap-3 py-2 text-sm text-muted">
              <CircleCheck size={18} className="text-income" /> Tout est à jour.
            </div>
          ) : (
            <div className="flex flex-col gap-2">{alerts}</div>
          )}
        </Card>
      </div>

      <Card
        title="Dernières transactions"
        action={<Button size="sm" variant="ghost" onClick={() => navigate('transactions')}>Tout voir</Button>}
      >
        {data.recent.length ? (
          <TransactionList items={data.recent} onOpen={openTransaction} />
        ) : (
          <EmptyState icon={Wallet} title="Aucune transaction" />
        )}
      </Card>
    </div>
  );
}

function buildAlerts(data: ApiResult<'overview'>, navigate: ReturnType<typeof useNav>['navigate']) {
  const alerts = [];
  if (data.uncategorizedCount > 0) {
    alerts.push(
      <AlertRow
        key="uncat"
        tone="warning"
        text={`${data.uncategorizedCount} transaction${data.uncategorizedCount > 1 ? 's' : ''} à catégoriser`}
        action="Catégoriser"
        onClick={() => navigate('transactions', { preset: { uncategorized: true } })}
      />,
    );
  }
  if (data.lastImport && data.lastImport.balanceErrors > 0) {
    alerts.push(
      <AlertRow
        key="breaks"
        tone="danger"
        text={`${data.lastImport.balanceErrors} rupture${data.lastImport.balanceErrors > 1 ? 's' : ''} de solde au dernier import`}
        action="Voir"
        onClick={() => navigate('import')}
      />,
    );
  }
  if (data.lastImport?.periodEnd) {
    const days = Math.floor((Date.now() - new Date(`${data.lastImport.periodEnd}T00:00:00`).getTime()) / 86_400_000);
    if (days > 35) {
      alerts.push(
        <AlertRow
          key="stale"
          tone="warning"
          text={`Dernier relevé jusqu’au ${shortDate(data.lastImport.periodEnd)} : pense à importer le mois suivant`}
          action="Importer"
          onClick={() => navigate('import')}
        />,
      );
    }
  }
  return alerts;
}

function AlertRow({ text, action, onClick, tone }: { text: string; action: string; onClick: () => void; tone: 'warning' | 'danger' }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-raised px-3 py-2.5">
      <TriangleAlert size={17} className={tone === 'danger' ? 'text-danger' : 'text-warning'} />
      <span className="flex-1 text-[13px]">{text}</span>
      <Button size="sm" variant="ghost" onClick={onClick}>{action}</Button>
    </div>
  );
}
