/**
 * Panneau latéral de détail, d'édition et de création d'une transaction
 * (SPEC § 6.4). Glisse depuis la droite comme sur Revolut web.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { ArchiveRestore, Lock, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type TransactionView } from '@/lib/api';
import { useQuery, useRefresh } from '@/lib/data';
import { euros, localDay, parseAmountInput, shortDate } from '@/lib/format';
import { useLearningToast } from '@/lib/learning';
import { useToast } from '@/lib/toast';
import { CategorySelect, TransactionAvatar } from './transactions';
import { Button, ErrorNote, Field, Input, Pill, Segmented, Select } from './ui';

type Mode = { kind: 'view'; id: number } | { kind: 'new' };

export function TransactionPanel({ mode, onClose }: { mode: Mode | null; onClose: () => void }) {
  return (
    <Dialog.Root open={mode != null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="animate-sheet fixed top-0 right-0 bottom-0 z-50 flex w-[440px] flex-col bg-card shadow-2xl outline-none">
          {mode?.kind === 'view' && <ExistingTransaction id={mode.id} onClose={onClose} />}
          {mode?.kind === 'new' && <TransactionForm onClose={onClose} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PanelHeader({ title }: { title: string }) {
  return (
    <div className="drag flex items-center justify-between px-6 pt-5 pb-2">
      <Dialog.Title className="text-base font-medium">{title}</Dialog.Title>
      <Dialog.Close className="no-drag rounded-full p-1.5 text-muted hover:bg-raised hover:text-fg" aria-label="Fermer">
        <X size={18} />
      </Dialog.Close>
    </div>
  );
}

function ExistingTransaction({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: tx, error } = useQuery(async () => (await api.listTransactions({ id }))[0] ?? null, [id]);

  if (error) return <div className="p-6"><ErrorNote message={error} /></div>;
  if (tx === undefined) return <PanelHeader title="Transaction" />;
  if (tx === null) return <div className="p-6 text-muted">Cette transaction n’existe plus.</div>;
  return <TransactionForm existing={tx} onClose={onClose} />;
}

function TransactionForm({ existing, onClose }: { existing?: TransactionView; onClose: () => void }) {
  const refresh = useRefresh();
  const toast = useToast();
  const showLearning = useLearningToast();
  const { data: categories = [] } = useQuery(() => api.listCategories());
  const { data: accounts = [] } = useQuery(() => api.listAccounts());

  const [date, setDate] = useState(existing ? existing.startedAt.slice(0, 10) : localDay(new Date()));
  const [description, setDescription] = useState(existing?.descriptionRaw ?? '');
  const [direction, setDirection] = useState<'out' | 'in'>(existing && existing.amount > 0 ? 'in' : 'out');
  const [amount, setAmount] = useState(existing ? (Math.abs(existing.amount) / 100).toFixed(2).replace('.', ',') : '');
  const [categoryId, setCategoryId] = useState<number | null>(existing?.categoryId ?? null);
  const [accountId, setAccountId] = useState<number>(existing?.accountId ?? 1);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => setFormError(null), [date, description, amount]);

  const locked: string[] = existing ? JSON.parse(existing.lockedFields) : [];
  const isImported = existing?.importId != null;
  const isMirror = existing?.mirrorOfId != null;
  /** Intérêts estimés : recalculés par l'app, donc en lecture seule. */
  const isGenerated = existing?.createdBy === 'system';

  async function save() {
    const cents = parseAmountInput(amount);
    if (!description.trim()) return setFormError('Ajoute une description.');
    if (cents == null || cents === 0) return setFormError('Montant invalide. Exemple : 12,50');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setFormError('Date invalide.');
    const signed = direction === 'out' ? -Math.abs(cents) : Math.abs(cents);
    setSaving(true);
    try {
      if (!existing) {
        await api.createTransaction({ accountId, date, description: description.trim(), amount: signed, categoryId, notes: notes || null });
        toast('Transaction ajoutée');
      } else {
        const patch: Parameters<typeof api.updateTransaction>[1] = {};
        if (date !== existing.startedAt.slice(0, 10)) patch.date = date;
        if (description.trim() !== existing.descriptionRaw) patch.description = description.trim();
        if (signed !== existing.amount) patch.amount = signed;
        if (accountId !== existing.accountId) patch.accountId = accountId;
        if ((notes || null) !== existing.notes) patch.notes = notes || null;
        const categoryChanged = categoryId !== existing.categoryId;
        if (Object.keys(patch).length) await api.updateTransaction(existing.id, patch);
        if (categoryChanged) {
          const { suggestion } = await api.categorizeTransactions([existing.id], categoryId);
          if (suggestion) showLearning(suggestion);
        }
        if (Object.keys(patch).length || categoryChanged) toast('Modifications enregistrées');
      }
      refresh();
      onClose();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleDelete() {
    if (!existing) return;
    if (existing.deletedAt) {
      await api.restoreTransactions([existing.id]);
      toast('Transaction restaurée');
    } else {
      await api.deleteTransactions([existing.id]);
      toast('Transaction mise à la corbeille', {
        action: { label: 'Annuler', onClick: async () => { await api.undoLast(); refresh(); } },
      });
    }
    refresh();
    onClose();
  }

  return (
    <>
      <PanelHeader title={existing ? 'Transaction' : 'Nouvelle transaction'} />
      <div className="flex-1 overflow-y-auto px-6 pb-6">
        {existing && (
          <div className="mb-6 flex flex-col items-center gap-2 pt-2 text-center">
            <TransactionAvatar tx={existing} size={56} />
            <div className="text-lg">{existing.merchant}</div>
            <div className={`num text-3xl font-medium ${existing.netAmount > 0 ? 'text-income' : ''}`}>
              {euros(existing.netAmount, { sign: true })}
            </div>
            <div className="text-xs text-muted">
              {shortDate(existing.startedAt)} · {existing.accountName}
              {existing.fee > 0 && ` · dont ${euros(existing.fee)} de frais`}
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {existing.deletedAt && <Pill tone="danger">Dans la corbeille</Pill>}
              {existing.kind === 'transfert_interne' && <Pill>Transfert interne</Pill>}
              {isGenerated ? <Pill tone="accent">Estimation</Pill> : isImported ? <Pill>Importée</Pill> : <Pill tone="accent">Saisie manuelle</Pill>}
              {existing.categorySource === 'learned' && <Pill>Catégorie apprise</Pill>}
              {existing.categorySource === 'rule' && !isGenerated && <Pill>Catégorie par règle</Pill>}
              {locked.length > 0 && (
                <Pill tone="warning">
                  <Lock size={11} /> Modifiée à la main
                </Pill>
              )}
            </div>
          </div>
        )}

        {isGenerated ? (
          <div className="flex flex-col gap-3 text-sm">
            <p className="rounded-2xl bg-raised px-4 py-3 text-xs leading-relaxed text-muted">
              Intérêts du jour calculés par RevoTrack à partir du rendement annuel du compte et de son solde de la veille.
              Cette ligne est recalculée automatiquement : pour la corriger, change le rendement ou mets à jour la valeur du compte.
            </p>
            {existing?.notes && <p className="text-xs text-muted">{existing.notes}</p>}
          </div>
        ) : (
        <div className="flex flex-col gap-4">
          {isMirror && (
            <p className="rounded-2xl bg-raised px-4 py-3 text-xs text-muted">
              Écriture créée automatiquement pour suivre ce transfert interne sur le compte lié.
            </p>
          )}
          <Field label="Description">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Boulangerie" autoFocus={!existing} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Montant (€)">
              <Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="12,50" inputMode="decimal" className="num" />
            </Field>
          </div>
          <Segmented
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'out', label: 'Sortie' },
              { value: 'in', label: 'Entrée' },
            ]}
          />
          <Field label="Catégorie">
            <CategorySelect categories={categories} value={categoryId} onChange={setCategoryId} />
          </Field>
          <Field label="Compte">
            <Select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
              {accounts.filter((a) => !a.archived).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Notes">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Remboursé par Paul"
              className="w-full resize-none rounded-xl border border-transparent bg-raised px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-accent"
            />
          </Field>
          {existing && existing.descriptionRaw !== existing.merchant && (
            <p className="selectable text-xs text-muted">Libellé bancaire : {existing.descriptionRaw}</p>
          )}
          {formError && <ErrorNote message={formError} />}
        </div>
        )}
      </div>
      {isGenerated ? (
        <div className="flex justify-end border-t border-line px-6 py-4">
          <Button variant="secondary" onClick={onClose}>Fermer</Button>
        </div>
      ) : (
      <div className="flex items-center gap-2 border-t border-line px-6 py-4">
        {existing && (
          <Button variant={existing.deletedAt ? 'secondary' : 'danger'} icon={existing.deletedAt ? ArchiveRestore : Trash2} onClick={toggleDelete}>
            {existing.deletedAt ? 'Restaurer' : 'Supprimer'}
          </Button>
        )}
        <div className="flex-1" />
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button variant="primary" onClick={save} disabled={saving}>
          {existing ? 'Enregistrer' : 'Ajouter'}
        </Button>
      </div>
      )}
    </>
  );
}
