/**
 * Type de `window.api` côté interface : mêmes fonctions que `createHandlers`
 * dans le processus principal, mais asynchrones (elles passent par l'IPC).
 */
import type { Handlers } from '../main/handlers';

export type Api = {
  [K in keyof Handlers]: (...args: Parameters<Handlers[K]>) => Promise<Awaited<ReturnType<Handlers[K]>>>;
};

export interface Bridge {
  invoke(name: string, args: unknown[]): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
  onDbChanged(callback: () => void): () => void;
}
