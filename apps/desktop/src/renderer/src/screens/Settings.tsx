/** Réglages : apparence, comptes, catégories, règles, données, journal (SPEC § 6.8). */
import { Download, FolderOpen, Plus, RefreshCw, Save, Trash2, Undo2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CategorySelect } from '@/components/transactions';
import { Button, Card, Field, IconButton, Input, PageHeader, Pill, Segmented, Select } from '@/components/ui';
import { api, type ApiResult, type CategoryView } from '@/lib/api';
import { useQuery, useRefresh } from '@/lib/data';
import { shortDate } from '@/lib/format';
import { IconPicker } from '@/components/IconPicker';
import { SortableList } from '@/components/SortableList';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { useToast } from '@/lib/toast';
import { cn } from '@/lib/cn';

type Section = 'general' | 'accounts' | 'categories' | 'rules' | 'data' | 'journal';

const SECTIONS: [Section, string][] = [
  ['general', 'Apparence'],
  ['accounts', 'Comptes'],
  ['categories', 'Catégories'],
  ['rules', 'Règles'],
  ['data', 'Données'],
  ['journal', 'Journal'],
];

export function Settings() {
  const [section, setSection] = useState<Section>('general');
  return (
    <div className="mx-auto flex max-w-[1080px] flex-col">
      <PageHeader title="Réglages" />
      <div className="grid grid-cols-[200px_1fr] gap-6">
        <nav className="flex flex-col gap-1">
          {SECTIONS.map(([value, label]) => (
            <button
              key={value}
              onClick={() => setSection(value)}
              className={cn('rounded-xl px-3 py-2 text-left text-sm', section === value ? 'bg-card text-fg' : 'text-muted hover:text-fg')}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-5">
          {section === 'general' && <Appearance />}
          {section === 'accounts' && <Accounts />}
          {section === 'categories' && <Categories />}
          {section === 'rules' && <Rules />}
          {section === 'data' && <Data />}
          {section === 'journal' && <Journal />}
        </div>
      </div>
    </div>
  );
}

function useAction() {
  const refresh = useRefresh();
  const toast = useToast();
  return async (fn: () => Promise<unknown>, success?: string) => {
    try {
      await fn();
      refresh();
      if (success) toast(success);
      return true;
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
      return false;
    }
  };
}

function Appearance() {
  const [theme, setTheme] = useTheme();
  return (
    <Card title="Thème">
      <Segmented<ThemeChoice>
        value={theme}
        onChange={setTheme}
        options={[
          { value: 'system', label: 'Système' },
          { value: 'dark', label: 'Sombre' },
          { value: 'light', label: 'Clair' },
        ]}
      />
    </Card>
  );
}

const ACCOUNT_TYPES = { courant: 'Compte courant', epargne: 'Épargne', investissement: 'Investissement', pro: 'Pro' } as const;

function Accounts() {
  const run = useAction();
  const { data: accounts = [] } = useQuery(() => api.listAccounts());
  const [name, setName] = useState('');
  const [type, setType] = useState<keyof typeof ACCOUNT_TYPES>('epargne');

  return (
    <>
      <Card title="Comptes suivis">
        <div className="flex flex-col gap-2">
          {accounts.map((a) => (
            <div key={a.id} className="flex items-center gap-3">
              <IconPicker name={a.name} icon={a.icon} color={a.color} size={34} onChange={(change) => run(() => api.updateAccount(a.id, change))} />
              <Input
                defaultValue={a.name}
                className="h-9 flex-1"
                onBlur={(e) => e.target.value.trim() && e.target.value !== a.name && run(() => api.updateAccount(a.id, { name: e.target.value.trim() }), 'Compte renommé')}
              />
              <Pill>{ACCOUNT_TYPES[a.type]}</Pill>
              {a.importProduct && <Pill tone="accent">CSV « {a.importProduct} »</Pill>}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => run(() => api.updateAccount(a.id, { archived: !a.archived }), a.archived ? 'Compte réactivé' : 'Compte archivé')}
              >
                {a.archived ? 'Réactiver' : 'Archiver'}
              </Button>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Ajouter un compte">
        <div className="flex items-end gap-3">
          <Field label="Nom"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Livret A" /></Field>
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as keyof typeof ACCOUNT_TYPES)}>
              {Object.entries(ACCOUNT_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Button
            variant="primary"
            icon={Plus}
            disabled={!name.trim()}
            onClick={async () => (await run(() => api.createAccount({ name: name.trim(), type, icon: type === 'courant' ? 'wallet' : 'piggy-bank', color: 'blue' }), 'Compte ajouté')) && setName('')}
          >
            Ajouter
          </Button>
        </div>
      </Card>
    </>
  );
}

function Categories() {
  const run = useAction();
  const { data: categories = [] } = useQuery(() => api.listCategories());
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'depense' | 'revenu'>('depense');
  const [parentId, setParentId] = useState<number | ''>('');
  const [look, setLook] = useState<{ icon: string; color: string }>({ icon: 'circle', color: 'blue' });

  const groups: [string, 'depense' | 'revenu' | 'transfert'][] = [['Dépenses', 'depense'], ['Revenus', 'revenu'], ['Transferts', 'transfert']];
  const reorder = (ids: number[]) => run(() => api.reorderCategories(ids));

  return (
    <>
      {groups.map(([label, k]) => (
        <Card key={k} title={label} action={k === 'depense' ? <span className="text-xs text-muted">Glisse la poignée pour réordonner</span> : undefined}>
          <div className="flex flex-col gap-1">
            <SortableList
              items={categories.filter((c) => c.kind === k && !c.parentId)}
              onReorder={reorder}
              renderItem={(c, handle) => (
                <>
                  <CategoryRow category={c} handle={handle} />
                  {categories.some((child) => child.parentId === c.id) && (
                    <div className="mt-1 flex flex-col gap-1 pl-8">
                      <SortableList
                        items={categories.filter((child) => child.parentId === c.id)}
                        onReorder={reorder}
                        renderItem={(child, childHandle) => <CategoryRow category={child} handle={childHandle} />}
                      />
                    </div>
                  )}
                </>
              )}
            />
          </div>
        </Card>
      ))}
      <Card title="Nouvelle catégorie">
        <div className="flex items-end gap-3">
          <div className="pb-1">
            <IconPicker name={name || '?'} icon={look.icon} color={look.color} size={34} onChange={(change) => setLook((l) => ({ ...l, ...change }))} />
          </div>
          <Field label="Nom"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Entretien véhicule" /></Field>
          <Field label="Type">
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'depense' | 'revenu')}>
              <option value="depense">Dépense</option>
              <option value="revenu">Revenu</option>
            </Select>
          </Field>
          <Field label="Sous-catégorie de">
            <Select value={parentId} onChange={(e) => setParentId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Aucune</option>
              {categories.filter((c) => c.kind === kind && !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Button
            variant="primary"
            icon={Plus}
            disabled={!name.trim()}
            onClick={async () => (await run(() => api.createCategory({ name: name.trim(), kind, parentId: parentId || null, ...look }), 'Catégorie ajoutée')) && setName('')}
          >
            Ajouter
          </Button>
        </div>
      </Card>
    </>
  );
}

function CategoryRow({ category: c, handle }: { category: CategoryView; handle: ReactNode }) {
  const run = useAction();
  return (
    <div className="flex items-center gap-2 py-0.5">
      {handle}
      <IconPicker name={c.name} icon={c.icon} color={c.color} size={30} onChange={(change) => run(() => api.updateCategory(c.id, change))} />
      <Input
        defaultValue={c.name}
        className="ml-1 h-8 flex-1 text-[13px]"
        onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && run(() => api.updateCategory(c.id, { name: e.target.value.trim() }), 'Catégorie renommée')}
      />
      <span className="num w-12 text-right text-xs text-muted">{c.transactionCount}</span>
      <IconButton icon={Trash2} label="Supprimer" onClick={() => run(() => api.deleteCategory(c.id), 'Catégorie supprimée')} />
    </div>
  );
}

const FIELD_LABELS = { merchant: 'Marchand', description: 'Libellé', type: 'Type' } as const;
const MATCH_LABELS = { contains: 'contient', equals: 'est', starts_with: 'commence par', regex: 'expression' } as const;
const SOURCE_LABELS = { default: 'Par défaut', user: 'Perso', learned: 'Apprise' } as const;

function Rules() {
  const run = useAction();
  const toast = useToast();
  const refresh = useRefresh();
  const { data: rules = [] } = useQuery(() => api.listRules());
  const { data: categories = [] } = useQuery(() => api.listCategories());
  const [field, setField] = useState<keyof typeof FIELD_LABELS>('merchant');
  const [match, setMatch] = useState<keyof typeof MATCH_LABELS>('contains');
  const [pattern, setPattern] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);

  async function add() {
    const ok = await run(() => api.createRule({ field, match, pattern: pattern.trim(), categoryId }));
    if (!ok) return;
    setPattern('');
    const changed = await api.reapplyRules();
    refresh();
    toast(changed ? `Règle ajoutée, ${changed} transaction${changed > 1 ? 's' : ''} recatégorisée${changed > 1 ? 's' : ''}` : 'Règle ajoutée');
  }

  return (
    <>
      <Card title="Nouvelle règle">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Si le">
            <Select value={field} onChange={(e) => setField(e.target.value as keyof typeof FIELD_LABELS)} className="w-32">
              {Object.entries(FIELD_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="">
            <Select value={match} onChange={(e) => setMatch(e.target.value as keyof typeof MATCH_LABELS)} className="w-36">
              {Object.entries(MATCH_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Motif"><Input value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="Boulangerie" className="w-48" /></Field>
          <Field label="Alors classer en">
            <CategorySelect categories={categories} value={categoryId} onChange={setCategoryId} allowEmpty={false} className="w-52" />
          </Field>
          <Button variant="primary" icon={Plus} disabled={!pattern.trim() || categoryId == null} onClick={add}>Ajouter</Button>
        </div>
        <p className="mt-3 text-xs text-muted">Sans casse ni accents. Une catégorie choisie à la main n’est jamais modifiée par une règle.</p>
      </Card>
      <Card
        title={`${rules.length} règles, de la plus prioritaire à la moins prioritaire`}
        action={<Button size="sm" variant="ghost" icon={RefreshCw} onClick={async () => { const n = await api.reapplyRules(); refresh(); toast(`${n} transaction${n > 1 ? 's' : ''} recatégorisée${n > 1 ? 's' : ''}`); }}>Réappliquer</Button>}
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="pb-2 font-normal">Condition</th>
              <th className="w-56 pb-2 font-normal">Résultat</th>
              <th className="w-20 pb-2 font-normal">Priorité</th>
              <th className="w-24 pb-2 font-normal">Source</th>
              <th className="w-20 pb-2 text-right font-normal">Utilisée</th>
              <th className="w-10 pb-2" />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className="border-t border-line/60">
                <td className="truncate py-2">
                  <span className="text-muted">{FIELD_LABELS[r.field]} {MATCH_LABELS[r.match]}</span> « {r.pattern} »
                </td>
                <td className="truncate">{r.kindOverride === 'transfert_interne' ? `Transfert vers ${r.transferAccountName}` : (r.categoryName ?? '—')}</td>
                <td>
                  <Input
                    type="number"
                    defaultValue={r.priority}
                    className="num h-7 w-16 px-2 text-[13px]"
                    onBlur={(e) => Number(e.target.value) !== r.priority && run(() => api.updateRule(r.id, { priority: Number(e.target.value) }))}
                  />
                </td>
                <td><Pill tone={r.source === 'learned' ? 'accent' : 'neutral'}>{SOURCE_LABELS[r.source]}</Pill></td>
                <td className="num text-right text-muted">{r.hits}</td>
                <td className="text-right">
                  <IconButton icon={Trash2} label="Supprimer la règle" onClick={() => run(() => api.deleteRule(r.id), 'Règle supprimée')} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function Data() {
  const run = useAction();
  const toast = useToast();
  const { data: info } = useQuery(() => api.backupInfo());

  async function exportAs(format: 'csv' | 'json') {
    const path = await api.exportData(format);
    if (path) toast('Export enregistré');
  }

  return (
    <>
      <Card title="Sauvegardes">
        <p className="mb-4 text-sm text-muted">
          Une copie de la base est faite chaque jour, avant chaque import et avant chaque annulation d’import. Les 30 dernières sont conservées.
          {info?.last && <> Dernière sauvegarde : {new Date(info.last).toLocaleString('fr-FR')}.</>}
        </p>
        <div className="flex gap-2">
          <Button icon={Save} onClick={() => run(() => api.backupNow(), 'Sauvegarde créée')}>Sauvegarder maintenant</Button>
          <Button variant="ghost" icon={FolderOpen} onClick={() => api.openBackupsFolder()}>Ouvrir le dossier</Button>
        </div>
      </Card>
      <Card title="Exporter">
        <div className="flex gap-2">
          <Button icon={Download} onClick={() => exportAs('csv')}>Transactions (CSV)</Button>
          <Button icon={Download} onClick={() => exportAs('json')}>Tout (JSON)</Button>
        </div>
      </Card>
      <Card title="Emplacement des données">
        <p className="selectable text-sm text-muted">{info?.dataDir}</p>
        <p className="mt-2 text-xs text-muted">Tout reste sur ce Mac. Aucune donnée n’est envoyée sur Internet.</p>
      </Card>
    </>
  );
}

const ACTION_LABELS: Record<string, string> = {
  create: 'Création',
  update: 'Modification',
  categorize: 'Catégorisation',
  learn: 'Règle apprise',
  delete: 'Suppression',
  restore: 'Restauration',
  import: 'Import',
  revert_import: 'Annulation d’import',
  reapply_rules: 'Règles réappliquées',
  set_value: 'Valeur saisie',
  reorder: 'Réorganisation',
};
const ENTITY_LABELS: Record<string, string> = { transaction: 'transaction', rule: 'règle', category: 'catégorie', account: 'compte', import: 'import', snapshot: 'valeur de compte' };
const ACTOR_LABELS: Record<string, string> = { user: 'Toi', claude: 'Claude', import: 'Import', system: 'Système' };

type AuditEntry = ApiResult<'listAudit'>[number];

function Journal() {
  const run = useAction();
  const { data: entries = [] } = useQuery(() => api.listAudit(300));

  // Une ligne par action (les lignes d'un même lot sont regroupées).
  const batches: { batchId: string; first: AuditEntry; count: number }[] = [];
  for (const e of entries) {
    const last = batches.at(-1);
    if (last?.batchId === e.batchId) last.count++;
    else batches.push({ batchId: e.batchId, first: e, count: 1 });
  }

  return (
    <Card title="Dernières actions">
      {batches.length === 0 && <p className="text-sm text-muted">Rien pour l’instant.</p>}
      <div className="flex flex-col">
        {batches.slice(0, 100).map(({ batchId, first, count }) => (
          <JournalRow key={batchId} entry={first} count={count}>
            {!first.revertedAt && first.actor !== 'import' && (
              <Button size="sm" variant="ghost" icon={Undo2} onClick={() => run(() => api.undoBatch(batchId), 'Action annulée')}>Annuler</Button>
            )}
          </JournalRow>
        ))}
      </div>
    </Card>
  );
}

function JournalRow({ entry, count, children }: { entry: AuditEntry; count: number; children: ReactNode }) {
  const label = ACTION_LABELS[entry.action] ?? entry.action;
  const entity = ENTITY_LABELS[entry.entity] ?? entry.entity;
  return (
    <div className={cn('flex items-center gap-3 border-t border-line/60 py-2 text-[13px]', entry.revertedAt && 'text-muted line-through')}>
      <span className="w-28 text-muted">{shortDate(entry.at)} {entry.at.slice(11, 16)}</span>
      <Pill tone={entry.actor === 'claude' ? 'accent' : 'neutral'}>{ACTOR_LABELS[entry.actor]}</Pill>
      <span className="flex-1">{label} · {count > 1 ? `${count} ${entity}s` : entity}</span>
      {children}
    </div>
  );
}
