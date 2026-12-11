/** Navigation entre les écrans (pas de routeur : un simple état partagé). */
import { createContext, useContext } from 'react';

export type Screen = 'dashboard' | 'account' | 'transactions' | 'import' | 'settings';

export interface TransactionPreset {
  uncategorized?: boolean;
  categoryId?: number;
  month?: string;
  search?: string;
}

export interface NavState {
  screen: Screen;
  /** Filtre à appliquer en arrivant sur l'écran Transactions. */
  preset?: TransactionPreset;
  /** Compte à afficher en arrivant sur l'écran Comptes. */
  accountId?: number;
  /** Fichier déposé, à analyser en arrivant sur l'écran Import. */
  file?: { name: string; text: string };
}

export interface NavContextValue {
  state: NavState;
  navigate: (screen: Screen, extra?: Omit<NavState, 'screen'>) => void;
  /** Ouvre le panneau de création d'une transaction. */
  newTransaction: () => void;
  /** Ouvre le panneau de détail d'une transaction. */
  openTransaction: (id: number) => void;
}

export const NavContext = createContext<NavContextValue | null>(null);

export function useNav(): NavContextValue {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('useNav hors de NavContext');
  return ctx;
}
