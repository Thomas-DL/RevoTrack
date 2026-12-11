/**
 * Fonctions appelables depuis l'interface (IPC).
 *
 * Chaque entrée de `createHandlers` devient une méthode de `window.api` côté
 * interface, avec les mêmes paramètres et une promesse du même résultat.
 * L'interface n'a jamais accès directement à la base ni au système.
 */
import { writeFileSync } from 'node:fs';
import { dialog, shell } from 'electron';
import * as core from '@revotrack/core';
import type { Db, ProductMapping, Range, TransactionFilter } from '@revotrack/core';

export interface HandlerContext {
  db: Db;
  dataDir: string;
  backupsDir: string;
}

export function createHandlers({ db, dataDir, backupsDir }: HandlerContext) {
  const backup = (reason: string) => core.createBackup(db, backupsDir, reason);

  return {
    // ---- Tableau de bord et graphiques ----
    overview: (month?: string) => core.overview(db, month),
    balanceHistory: (accountId: number, range: Range) => core.balanceHistory(db, accountId, range),
    monthlyCashflow: (options: { months?: number; endMonth?: string; accountId?: number; transfers?: boolean }) =>
      core.monthlyCashflow(db, options),
    spendingByCategory: (from: string, to: string, accountId?: number) =>
      core.spendingByCategory(db, from, to, accountId),
    monthsWithData: () => core.monthsWithData(db),
    accountBalances: () => core.accountBalances(db),

    // ---- Transactions ----
    listTransactions: (filter: TransactionFilter) => core.listTransactions(db, filter),
    getTransaction: (id: number) => core.getTransaction(db, id) ?? null,
    createTransaction: (input: core.NewTransactionInput) => core.createTransaction(db, input),
    updateTransaction: (id: number, patch: core.TransactionPatch) => core.updateTransaction(db, id, patch),
    categorizeTransactions: (ids: number[], categoryId: number | null) =>
      core.categorizeTransactions(db, ids, categoryId),
    applyCategoryToMerchant: (merchant: string, categoryId: number) =>
      core.applyCategoryToMerchant(db, merchant, categoryId),
    deleteTransactions: (ids: number[]) => core.deleteTransactions(db, ids),
    restoreTransactions: (ids: number[]) => core.restoreTransactions(db, ids),

    // ---- Journal et annulation ----
    undoLast: () => core.undoLast(db, 'user'),
    undoBatch: (batchId: string) => core.undoBatch(db, batchId),
    listAudit: (limit?: number) => core.listAudit(db, { limit }),

    // ---- Référentiels ----
    listAccounts: () => core.listAccounts(db),
    createAccount: (input: core.AccountInput) => core.createAccount(db, input),
    updateAccount: (id: number, patch: Partial<core.AccountInput>) => core.updateAccount(db, id, patch),
    listSnapshots: (accountId: number) => core.listSnapshots(db, accountId),
    setAccountValue: (input: { accountId: number; value: number; date?: string }) => core.setAccountValue(db, input),
    deleteSnapshot: (id: number) => core.deleteSnapshot(db, id),
    listCategories: () => core.listCategories(db),
    createCategory: (input: core.CategoryInput) => core.createCategory(db, input),
    updateCategory: (id: number, patch: Partial<core.CategoryInput>) => core.updateCategory(db, id, patch),
    deleteCategory: (id: number) => core.deleteCategory(db, id),
    reorderCategories: (orderedIds: number[]) => core.reorderCategories(db, orderedIds),
    listRules: () => core.listRules(db),
    createRule: (input: core.RuleInput) => core.createRule(db, input),
    updateRule: (id: number, patch: Partial<core.RuleInput>) => core.updateRule(db, id, patch),
    deleteRule: (id: number) => core.deleteRule(db, id),
    reapplyRules: () => core.reapplyRules(db),

    // ---- Import ----
    previewImport: (text: string, filename: string, mapping?: ProductMapping) =>
      core.analyzeImport(db, text, filename, mapping),
    commitImport: async (text: string, filename: string, mapping?: ProductMapping) => {
      await backup('avant-import');
      return core.commitImport(db, text, filename, mapping);
    },
    listImports: () => core.listImports(db),
    revertImport: async (importId: number) => {
      await backup('avant-annulation');
      return core.revertImport(db, importId);
    },

    // ---- Sauvegardes et export ----
    backupInfo: () => ({ dataDir, backupsDir, last: core.lastBackupTime(backupsDir)?.toISOString() ?? null }),
    backupNow: async () => {
      await backup('manuelle');
      return core.lastBackupTime(backupsDir)?.toISOString() ?? null;
    },
    openBackupsFolder: () => shell.openPath(backupsDir),
    exportData: async (format: 'csv' | 'json') => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Exporter les données',
        defaultPath: `revotrack-export-${core.todayLocal()}.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });
      if (canceled || !filePath) return null;
      writeFileSync(filePath, format === 'csv' ? core.exportTransactionsCsv(db) : core.exportJson(db), 'utf8');
      return filePath;
    },
  };
}

export type Handlers = ReturnType<typeof createHandlers>;
