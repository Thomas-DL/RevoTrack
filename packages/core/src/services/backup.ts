/**
 * Sauvegardes et exports (SPEC § 10.3).
 * Les sauvegardes sont des copies complètes de la base, horodatées ; seules
 * les plus récentes sont conservées.
 */
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';
import { backupDatabase, type Db } from '../db/client';
import { accounts, auditLog, categories, imports, rules, settings, transactions } from '../db/schema';
import { listTransactions } from './transactions';

const PREFIX = 'revotrack-';

export async function createBackup(db: Db, dir: string, reason: string, keep = 30): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = join(dir, `${PREFIX}${stamp}-${reason}.db`);
  await backupDatabase(db, file);
  rotateBackups(dir, keep);
  return file;
}

export function rotateBackups(dir: string, keep: number): void {
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(keep)) rmSync(join(dir, f));
}

/** Date de la sauvegarde la plus récente, ou null. */
export function lastBackupTime(dir: string): Date | null {
  try {
    const times = readdirSync(dir)
      .filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
      .map((f) => statSync(join(dir, f)).mtimeMs);
    return times.length ? new Date(Math.max(...times)) : null;
  } catch {
    return null;
  }
}

/** Export de toutes les transactions actives, lisible dans un tableur. */
export function exportTransactionsCsv(db: Db): string {
  const rows = listTransactions(db, { limit: 1_000_000 }).map((t) => ({
    date: t.startedAt.slice(0, 10),
    compte: t.accountName,
    description: t.descriptionRaw,
    marchand: t.merchant,
    montant: (t.netAmount / 100).toFixed(2),
    type: t.kind,
    categorie: t.categoryName ?? '',
    notes: t.notes ?? '',
  }));
  return Papa.unparse(rows);
}

/** Export complet (toutes les tables utiles) au format JSON. */
export function exportJson(db: Db): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      accounts: db.select().from(accounts).all(),
      categories: db.select().from(categories).all(),
      rules: db.select().from(rules).all(),
      imports: db.select().from(imports).all(),
      transactions: db.select().from(transactions).all(),
      settings: db.select().from(settings).all(),
      auditLog: db.select().from(auditLog).all(),
    },
    null,
    2,
  );
}
