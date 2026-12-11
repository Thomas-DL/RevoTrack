/**
 * Structure de l'app : barre d'icônes à gauche, écran courant, panneau de
 * transaction, dépôt de fichier n'importe où et raccourcis clavier (SPEC § 9.5).
 */
import * as Tooltip from '@radix-ui/react-tooltip';
import { FileUp, LayoutDashboard, List, Settings as SettingsIcon, Upload, Wallet, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TransactionPanel } from './components/TransactionPanel';
import { api } from './lib/api';
import { DataProvider, useRefresh } from './lib/data';
import { NavContext, type NavState, type Screen } from './lib/nav';
import { ToastProvider, useToast } from './lib/toast';
import { Account } from './screens/Account';
import { Dashboard } from './screens/Dashboard';
import { ImportScreen } from './screens/Import';
import { Settings } from './screens/Settings';
import { Transactions, type TransactionsHandle } from './screens/Transactions';
import { cn } from './lib/cn';

const NAV: { screen: Screen; label: string; icon: LucideIcon; shortcut: string }[] = [
  { screen: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, shortcut: '⌘1' },
  { screen: 'account', label: 'Comptes', icon: Wallet, shortcut: '⌘2' },
  { screen: 'transactions', label: 'Transactions', icon: List, shortcut: '⌘3' },
  { screen: 'import', label: 'Importer', icon: Upload, shortcut: '⌘4' },
];

export function App() {
  return (
    <DataProvider>
      <ToastProvider>
        <Tooltip.Provider delayDuration={300}>
          <Shell />
        </Tooltip.Provider>
      </ToastProvider>
    </DataProvider>
  );
}

type PanelMode = { kind: 'view'; id: number } | { kind: 'new' } | null;

function Shell() {
  const [nav, setNav] = useState<NavState>({ screen: 'dashboard' });
  const [panel, setPanel] = useState<PanelMode>(null);
  const [dragging, setDragging] = useState(false);
  const transactionsRef = useRef<TransactionsHandle>(null);
  const refresh = useRefresh();
  const toast = useToast();

  const navigate = useCallback((screen: Screen, extra: Omit<NavState, 'screen'> = {}) => setNav({ screen, ...extra }), []);
  const newTransaction = useCallback(() => setPanel({ kind: 'new' }), []);
  const openTransaction = useCallback((id: number) => setPanel({ kind: 'view', id }), []);

  const undo = useCallback(async () => {
    const result = await api.undoLast();
    refresh();
    toast(result ? 'Dernière action annulée' : 'Rien à annuler');
  }, [refresh, toast]);

  // Raccourcis clavier.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.metaKey) return;
      const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable]');
      const index = ['1', '2', '3', '4'].indexOf(e.key);
      if (index >= 0) {
        e.preventDefault();
        navigate(NAV[index]!.screen);
      } else if (e.key === ',') {
        e.preventDefault();
        navigate('settings');
      } else if (e.key === 'i') {
        e.preventDefault();
        navigate('import');
      } else if (e.key === 'n') {
        e.preventDefault();
        newTransaction();
      } else if (e.key === 'f') {
        e.preventDefault();
        navigate('transactions');
        setTimeout(() => transactionsRef.current?.focusSearch(), 50);
      } else if (e.key === 'z' && !e.shiftKey && !typing && !panel) {
        e.preventDefault();
        undo();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, newTransaction, undo, panel]);

  // Dépôt d'un CSV n'importe où dans la fenêtre.
  useEffect(() => {
    let depth = 0;
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFile(e)) return;
      depth++;
      setDragging(true);
    };
    const onLeave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => hasFile(e) && e.preventDefault();
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith('.csv')) {
        toast('Seuls les relevés CSV sont acceptés', { tone: 'error' });
        return;
      }
      navigate('import', { file: { name: file.name, text: await file.text() } });
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [navigate, toast]);

  return (
    <NavContext.Provider value={{ state: nav, navigate, newTransaction, openTransaction }}>
      <div className="flex h-full">
        <aside className="drag flex w-[72px] shrink-0 flex-col items-center gap-2 bg-rail pt-14 pb-5">
          {NAV.map((item) => (
            <RailButton key={item.screen} {...item} active={nav.screen === item.screen} onClick={() => navigate(item.screen)} />
          ))}
          <div className="flex-1" />
          <RailButton screen="settings" label="Réglages" icon={SettingsIcon} shortcut="⌘," active={nav.screen === 'settings'} onClick={() => navigate('settings')} />
        </aside>
        <main className="relative min-w-0 flex-1 overflow-y-auto">
          <div className="drag sticky top-0 z-20 h-10" />
          <div className={cn('px-8 pb-10', nav.screen === 'transactions' && 'h-[calc(100%-40px)]')}>
            {nav.screen === 'dashboard' && <Dashboard />}
            {nav.screen === 'account' && <Account />}
            {nav.screen === 'transactions' && <Transactions ref={transactionsRef} />}
            {nav.screen === 'import' && <ImportScreen />}
            {nav.screen === 'settings' && <Settings />}
          </div>
        </main>
      </div>

      <TransactionPanel mode={panel} onClose={() => setPanel(null)} />

      {dragging && (
        <div className="animate-fade pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-accent bg-card px-16 py-12">
            <FileUp size={36} className="text-accent" />
            <span className="text-base font-medium">Dépose ton relevé CSV</span>
          </div>
        </div>
      )}
    </NavContext.Provider>
  );
}

function RailButton({ label, icon: Icon, shortcut, active, onClick }: { screen: Screen; label: string; icon: LucideIcon; shortcut: string; active: boolean; onClick: () => void }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          onClick={onClick}
          aria-label={label}
          className={cn(
            'no-drag flex size-11 items-center justify-center rounded-2xl transition-colors',
            active ? 'bg-card text-fg' : 'text-muted hover:bg-card/60 hover:text-fg',
          )}
        >
          <Icon size={21} strokeWidth={active ? 2.2 : 1.8} />
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="right" sideOffset={10} className="animate-fade z-50 rounded-lg bg-fg px-2.5 py-1.5 text-xs text-canvas">
          {label} <span className="opacity-60">{shortcut}</span>
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
