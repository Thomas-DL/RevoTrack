/**
 * `api.nomDeFonction(...)` appelle le handler du même nom dans le processus
 * principal. Une erreur côté principal est relancée ici sous forme d'Error.
 */
import type { Api } from '../../../shared/api';

export const api = new Proxy({} as Api, {
  get: (_target, name: string) => async (...args: unknown[]) => {
    const result = await window.bridge.invoke(name, args);
    if (!result.ok) throw new Error(result.error);
    return result.data;
  },
});

/** Raccourcis de types pour les données renvoyées par l'API. */
export type ApiResult<K extends keyof Api> = Awaited<ReturnType<Api[K]>>;
export type TransactionView = ApiResult<'listTransactions'>[number];
export type CategoryView = ApiResult<'listCategories'>[number];
export type Account = ApiResult<'listAccounts'>[number];
export type ImportPreview = ApiResult<'previewImport'>;
