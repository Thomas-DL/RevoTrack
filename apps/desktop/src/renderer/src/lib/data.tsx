/**
 * Chargement des données et rafraîchissement.
 *
 * `useQuery` relance sa requête quand la « version des données » change :
 * après chaque modification faite dans l'app (`refresh()`), ou quand un
 * autre processus modifie la base (événement `db:changed`).
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

interface DataContextValue {
  version: number;
  refresh: () => void;
}

const DataContext = createContext<DataContextValue>({ version: 0, refresh: () => {} });

export function DataProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => window.bridge.onDbChanged(refresh), [refresh]);
  return <DataContext.Provider value={{ version, refresh }}>{children}</DataContext.Provider>;
}

export function useRefresh(): () => void {
  return useContext(DataContext).refresh;
}

export interface QueryState<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
}

/** Exécute `fetcher` au montage, quand `deps` change, et à chaque rafraîchissement. */
export function useQuery<T>(fetcher: () => Promise<T>, deps: unknown[] = []): QueryState<T> {
  const { version } = useContext(DataContext);
  const [state, setState] = useState<QueryState<T>>({ data: undefined, error: null, loading: true });
  const latest = useRef(0);

  useEffect(() => {
    const call = ++latest.current;
    setState((s) => ({ ...s, loading: true }));
    fetcher()
      .then((data) => call === latest.current && setState({ data, error: null, loading: false }))
      .catch((e: Error) => call === latest.current && setState((s) => ({ ...s, error: e.message, loading: false })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);

  return state;
}
