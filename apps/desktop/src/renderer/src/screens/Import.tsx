/** Import d'un relevé CSV : aperçu, validation, historique et annulation (SPEC § 6.6). */
import { CircleCheck, FileText, FileUp, RotateCcw, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Card, ErrorNote, PageHeader, Pill, Select, Stat } from '@/components/ui';
import { api, type ImportPreview } from '@/lib/api';
import { useQuery, useRefresh } from '@/lib/data';
import { euros, shortDate } from '@/lib/format';
import { useNav } from '@/lib/nav';
import { useToast } from '@/lib/toast';
import { cn } from '@/lib/cn';

type Mapping = Record<string, number | null>;

const STATUS_LABEL = { new: 'Nouvelle', duplicate: 'Doublon', ignored: 'Ignorée', unmapped: 'Compte à choisir' } as const;
type RowFilter = 'all' | 'new' | 'duplicate' | 'ignored' | 'transfer' | 'uncategorized';

export function ImportScreen() {
  const { state, navigate } = useNav();
  const refresh = useRefresh();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ added: number; mirrors: number; duplicate: number } | null>(null);
  const [filter, setFilter] = useState<RowFilter>('all');

  const { data: accounts = [] } = useQuery(() => api.listAccounts());
  const { data: history = [] } = useQuery(() => api.listImports());

  // Fichier déposé ailleurs dans la fenêtre.
  useEffect(() => {
    if (state.file) load(state.file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.file]);

  async function load(f: { name: string; text: string }, m: Mapping = {}) {
    setFile(f);
    setMapping(m);
    setDone(null);
    setError(null);
    setFilter('all');
    try {
      setPreview(await api.previewImport(f.text, f.name, m));
    } catch (e) {
      setPreview(null);
      setError((e as Error).message);
    }
  }

  async function pick(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    await load({ name: f.name, text: await f.text() });
  }

  async function changeMapping(product: string, accountId: number | null) {
    if (!file) return;
    await load(file, { ...mapping, [product]: accountId });
  }

  async function commit() {
    if (!file) return;
    setBusy(true);
    try {
      const result = await api.commitImport(file.text, file.name, mapping);
      setDone(result);
      setPreview(null);
      refresh();
      toast(`${result.added} transaction${result.added > 1 ? 's' : ''} importée${result.added > 1 ? 's' : ''}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revert(id: number, filename: string) {
    if (!window.confirm(`Annuler l’import « ${filename} » ?\n\nSes transactions seront retirées, sauf celles que tu as modifiées à la main. Une sauvegarde est faite avant.`)) return;
    try {
      const { removed, kept } = await api.revertImport(id);
      refresh();
      toast(`${removed} transaction${removed > 1 ? 's' : ''} retirée${removed > 1 ? 's' : ''}${kept ? `, ${kept} conservée${kept > 1 ? 's' : ''}` : ''}`, {
        action: { label: 'Annuler', onClick: async () => { await api.undoLast(); refresh(); } },
      });
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setError(null);
    setDone(null);
  }

  const rows =
    preview?.rows.filter((r) => {
      if (filter === 'all') return true;
      if (filter === 'transfer') return r.kind === 'transfert_interne' && r.status === 'new';
      if (filter === 'uncategorized') return r.categoryId == null && r.status === 'new';
      if (filter === 'ignored') return r.status === 'ignored' || r.status === 'unmapped';
      return r.status === filter;
    }) ?? [];

  return (
    <div className="mx-auto flex max-w-[1080px] flex-col gap-5">
      <PageHeader title="Importer un relevé">
        {(preview || done || error) && <Button variant="ghost" onClick={reset}>Choisir un autre fichier</Button>}
      </PageHeader>

      <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />

      {!preview && !done && (
        <button
          onClick={() => inputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed border-line bg-card px-6 py-16 text-center hover:border-accent"
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-accent-soft text-accent">
            <FileUp size={26} />
          </span>
          <span className="text-base font-medium">Glisse ton relevé CSV Revolut ici</span>
          <span className="text-sm text-muted">ou clique pour le choisir. Rien n’est enregistré avant ta validation.</span>
        </button>
      )}

      {error && <ErrorNote message={error} />}

      {done && (
        <Card>
          <div className="flex items-center gap-4">
            <CircleCheck size={36} className="text-income" />
            <div className="flex-1">
              <div className="text-base font-medium">Import terminé</div>
              <div className="text-sm text-muted">
                {done.added} transaction{done.added > 1 ? 's' : ''} ajoutée{done.added > 1 ? 's' : ''}
                {done.mirrors > 0 && `, ${done.mirrors} écriture${done.mirrors > 1 ? 's' : ''} d’épargne`}
                {done.duplicate > 0 && `, ${done.duplicate} doublon${done.duplicate > 1 ? 's' : ''} ignoré${done.duplicate > 1 ? 's' : ''}`}.
              </div>
            </div>
            <Button onClick={() => navigate('transactions', { preset: { uncategorized: true } })}>Catégoriser</Button>
            <Button variant="primary" onClick={() => navigate('dashboard')}>Tableau de bord</Button>
          </div>
        </Card>
      )}

      {preview && file && (
        <>
          <Card>
            <div className="flex items-center gap-4">
              <span className="flex size-11 items-center justify-center rounded-full bg-raised text-muted"><FileText size={20} /></span>
              <div className="flex-1">
                <div className="font-medium">{file.name}</div>
                <div className="text-sm text-muted">
                  {preview.periodStart && preview.periodEnd ? `Du ${shortDate(preview.periodStart)} au ${shortDate(preview.periodEnd)}` : 'Fichier vide'}
                  {' · '}{preview.counts.total} ligne{preview.counts.total > 1 ? 's' : ''}
                </div>
              </div>
              <Button variant="primary" icon={Upload} disabled={busy || preview.counts.new === 0} onClick={commit}>
                {preview.counts.new === 0 ? 'Rien de nouveau' : `Importer ${preview.counts.new} transaction${preview.counts.new > 1 ? 's' : ''}`}
              </Button>
            </div>
            {preview.alreadyImported && (
              <p className="mt-4 flex items-center gap-2 rounded-2xl bg-warning/10 px-4 py-2.5 text-sm text-warning">
                <TriangleAlert size={16} /> Ce fichier a déjà été importé : seules les lignes absentes seront ajoutées.
              </p>
            )}
          </Card>

          <div className="grid grid-cols-5 gap-3">
            <Stat label="Nouvelles" value={preview.counts.new} tone="accent" />
            <Stat label="Doublons" value={preview.counts.duplicate} />
            <Stat label="Ignorées" value={preview.counts.ignored + preview.counts.unmapped + preview.counts.parseErrors} tone={preview.counts.parseErrors ? 'danger' : undefined} />
            <Stat label="Transferts internes" value={preview.summary.transfers} />
            <Stat label="À catégoriser" value={preview.summary.uncategorized} tone={preview.summary.uncategorized ? 'warning' : undefined} />
          </div>

          <div className="grid grid-cols-2 gap-5">
            <Card title="Contrôle du solde">
              {preview.balances.map((b) => (
                <div key={b.product} className="mb-2 flex items-center justify-between text-sm">
                  <span className="text-muted">{b.product}</span>
                  <span className="num">{b.opening != null ? euros(b.opening) : '—'} → {b.closing != null ? euros(b.closing) : '—'}</span>
                </div>
              ))}
              {preview.balanceBreaks.length === 0 ? (
                <p className="mt-2 flex items-center gap-2 text-sm text-income"><CircleCheck size={16} /> Chaque ligne retombe sur le solde indiqué par la banque.</p>
              ) : (
                <div className="mt-2 flex flex-col gap-1 text-sm text-danger">
                  {preview.balanceBreaks.map((b) => (
                    <span key={b.line} className="num">Ligne {b.line} : solde attendu {euros(b.expected)}, indiqué {euros(b.actual)}</span>
                  ))}
                </div>
              )}
              {preview.parseErrors.map((e) => (
                <p key={e.line} className="mt-1 text-sm text-danger">Ligne {e.line} illisible : {e.message}</p>
              ))}
            </Card>
            <Card title="Ce mois-ci, hors transferts internes">
              <div className="flex items-center justify-between py-1 text-sm">
                <span className="text-muted">Revenus</span>
                <span className="num text-income">{euros(preview.summary.income, { sign: true })}</span>
              </div>
              <div className="flex items-center justify-between py-1 text-sm">
                <span className="text-muted">Dépenses</span>
                <span className="num">{euros(-preview.summary.spending)}</span>
              </div>
              <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                {preview.products.map((p) => (
                  <div key={p.product} className="flex items-center gap-3 text-sm">
                    <span className="flex-1 text-muted">« {p.product} » ({p.rows} ligne{p.rows > 1 ? 's' : ''})</span>
                    <Select
                      className={cn('h-8 w-48 text-[13px]', p.accountId == null && 'text-warning')}
                      value={p.accountId ?? ''}
                      onChange={(e) => changeMapping(p.product, e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">Ignorer ces lignes</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </Select>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card
            title="Détail des lignes"
            action={
              <div className="flex flex-wrap gap-1">
                {([
                  ['all', 'Toutes'],
                  ['new', 'Nouvelles'],
                  ['uncategorized', 'À catégoriser'],
                  ['transfer', 'Transferts'],
                  ['duplicate', 'Doublons'],
                  ['ignored', 'Ignorées'],
                ] as [RowFilter, string][]).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => setFilter(value)}
                    className={cn('rounded-full px-3 py-1 text-xs', filter === value ? 'bg-fg text-canvas' : 'bg-raised text-muted hover:text-fg')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            <div className="max-h-[420px] overflow-y-auto">
              <table className="w-full table-fixed text-[13px]">
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line} className="border-t border-line/60">
                      <td className="num w-20 py-2 text-muted">{shortDate(r.startedAt)}</td>
                      <td className="truncate py-2">{r.merchant}</td>
                      <td className="w-56 truncate text-muted">
                        {r.kind === 'transfert_interne'
                          ? `Transfert · ${r.transferAccountName ?? '?'}`
                          : (r.categoryName ?? <span className="text-warning">À catégoriser</span>)}
                      </td>
                      <td className="w-36">
                        <Pill tone={r.status === 'new' ? 'accent' : r.status === 'unmapped' ? 'warning' : 'neutral'}>
                          {r.reason ?? STATUS_LABEL[r.status]}
                        </Pill>
                      </td>
                      <td className={cn('num w-28 text-right', r.netAmount > 0 && 'text-income')}>{euros(r.netAmount, { sign: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Card title="Historique des imports">
        {history.length === 0 ? (
          <p className="text-sm text-muted">Aucun import pour l’instant.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="pb-2 font-normal">Date</th>
                <th className="pb-2 font-normal">Fichier</th>
                <th className="pb-2 font-normal">Période</th>
                <th className="pb-2 text-right font-normal">Ajoutées</th>
                <th className="pb-2 text-right font-normal">Doublons</th>
                <th className="pb-2 text-right font-normal">Ruptures</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className={cn('border-t border-line/60', h.status === 'reverted' && 'text-muted line-through')}>
                  <td className="py-2">{shortDate(h.importedAt)}</td>
                  <td className="max-w-[220px] truncate">{h.filename}</td>
                  <td>{h.periodStart && h.periodEnd ? `${shortDate(h.periodStart)} → ${shortDate(h.periodEnd)}` : '—'}</td>
                  <td className="num text-right">{h.rowsAdded}</td>
                  <td className="num text-right">{h.rowsDuplicate}</td>
                  <td className={cn('num text-right', h.balanceErrors > 0 && 'text-danger')}>{h.balanceErrors}</td>
                  <td className="text-right">
                    {h.status === 'active' ? (
                      <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => revert(h.id, h.filename)}>Annuler</Button>
                    ) : (
                      <span className="text-xs no-underline">Annulé</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
