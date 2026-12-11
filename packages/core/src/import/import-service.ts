/**
 * Pipeline d'import (SPEC § 7.1) :
 * lecture → impact réel → empreinte → dédoublonnage → contrôle de solde →
 * marchand → transferts internes → catégorisation → aperçu → enregistrement.
 *
 * `analyzeImport` ne modifie rien : il produit l'aperçu montré à l'utilisateur.
 * `commitImport` refait la même analyse puis écrit tout en une seule
 * transaction SQL (tout ou rien).
 */
import { createHash } from 'node:crypto';
import { desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { accounts, categories, imports, rules, transactions, type NewTransaction, type Rule } from '../db/schema';
import { logAudit, newBatchId } from '../services/audit';
import { merchantFromDescription } from '../text';
import { findMatchingRule, sortRules } from './rules-engine';
import { parseRevolutCsv, type RevolutRow } from './revolut-csv';

/** Association « Produit du CSV » → compte de l'app (null = lignes ignorées). */
export type ProductMapping = Record<string, number | null>;

export type PreviewRowStatus = 'new' | 'duplicate' | 'ignored' | 'unmapped';

export interface PreviewRow {
  line: number;
  status: PreviewRowStatus;
  /** Raison de l'état « ignored » (ex. opération en attente). */
  reason?: string;
  startedAt: string;
  completedAt: string;
  description: string;
  merchant: string;
  product: string;
  netAmount: number;
  balanceAfter: number | null;
  kind: 'depense' | 'revenu' | 'transfert_interne';
  categoryId: number | null;
  categoryName: string | null;
  transferAccountName: string | null;
}

export interface BalanceBreak {
  line: number;
  expected: number;
  actual: number;
}

export interface ImportPreview {
  filename: string;
  fileHash: string;
  /** Un import actif avec exactement le même fichier existe déjà. */
  alreadyImported: boolean;
  periodStart: string | null;
  periodEnd: string | null;
  products: { product: string; rows: number; accountId: number | null; accountName: string | null }[];
  counts: { total: number; new: number; duplicate: number; ignored: number; unmapped: number; parseErrors: number };
  parseErrors: { line: number; message: string }[];
  balanceBreaks: BalanceBreak[];
  /** Soldes d'ouverture et de clôture par produit (calculés depuis le CSV). */
  balances: { product: string; opening: number | null; closing: number | null }[];
  /** Sur les nouvelles lignes uniquement. */
  summary: { transfers: number; uncategorized: number; income: number; spending: number };
  rows: PreviewRow[];
}

interface PreparedRow {
  row: RevolutRow;
  preview: PreviewRow;
  fingerprint: string;
  accountId: number | null;
  rule: Rule | undefined;
}

export function fingerprintOf(row: RevolutRow): string {
  const parts = [
    row.product,
    row.startedAt,
    row.completedAt,
    row.description,
    row.amount,
    row.fee,
    row.balanceAfter ?? '',
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function prepare(db: Db, text: string, filename: string, mapping: ProductMapping = {}) {
  const { rows, errors } = parseRevolutCsv(text);
  const fileHash = createHash('sha256').update(text).digest('hex');

  const allAccounts = db.select().from(accounts).all();
  const accountName = new Map(allAccounts.map((a) => [a.id, a.name]));
  const categoryName = new Map(
    db.select({ id: categories.id, name: categories.name }).from(categories).all().map((c) => [c.id, c.name]),
  );
  const sortedRules = sortRules(db.select().from(rules).all());

  // Produit → compte : choix de l'utilisateur, sinon compte déjà associé.
  const productToAccount = new Map<string, number | null>();
  for (const product of new Set(rows.map((r) => r.product))) {
    if (product in mapping) productToAccount.set(product, mapping[product] ?? null);
    else productToAccount.set(product, allAccounts.find((a) => a.importProduct === product)?.id ?? null);
  }

  // Empreintes déjà présentes en base.
  const fingerprints = rows.map(fingerprintOf);
  const existing = new Set<string>();
  for (let i = 0; i < fingerprints.length; i += 500) {
    const chunk = fingerprints.slice(i, i + 500);
    db.select({ fp: transactions.fingerprint })
      .from(transactions)
      .where(inArray(transactions.fingerprint, chunk))
      .all()
      .forEach((r) => r.fp && existing.add(r.fp));
  }

  const seenInFile = new Set<string>();
  const prepared: PreparedRow[] = rows.map((row, i) => {
    const fingerprint = fingerprints[i]!;
    const accountId = productToAccount.get(row.product) ?? null;
    const merchant = merchantFromDescription(row.description);
    const rule = findMatchingRule(sortedRules, {
      descriptionRaw: row.description,
      merchant,
      typeRaw: row.type,
      netAmount: row.netAmount,
    });

    let status: PreviewRowStatus = 'new';
    let reason: string | undefined;
    if (row.state !== 'TERMINÉ') {
      status = 'ignored';
      reason = `État « ${row.state} »`;
    } else if (accountId == null) {
      status = 'unmapped';
    } else if (existing.has(fingerprint) || seenInFile.has(fingerprint)) {
      status = 'duplicate';
    }
    seenInFile.add(fingerprint);

    const kind = rule?.kindOverride ?? (row.netAmount > 0 ? 'revenu' : 'depense');
    const transferAccountId = kind === 'transfert_interne' ? (rule?.transferAccountId ?? null) : null;
    const categoryId = rule?.categoryId ?? null;

    return {
      row,
      fingerprint,
      accountId,
      rule,
      preview: {
        line: row.line,
        status,
        reason,
        startedAt: row.startedAt,
        completedAt: row.completedAt,
        description: row.description,
        merchant,
        product: row.product,
        netAmount: row.netAmount,
        balanceAfter: row.balanceAfter,
        kind,
        categoryId,
        categoryName: categoryId ? (categoryName.get(categoryId) ?? null) : null,
        transferAccountName: transferAccountId ? (accountName.get(transferAccountId) ?? null) : null,
      },
    };
  });

  // Contrôle de solde ligne à ligne, produit par produit (SPEC § 4.3, règle 2).
  const balanceBreaks: BalanceBreak[] = [];
  const balances: ImportPreview['balances'] = [];
  for (const product of productToAccount.keys()) {
    const productRows = prepared.filter((p) => p.row.product === product && p.row.state === 'TERMINÉ');
    let previous: number | null = null;
    for (const { row } of productRows) {
      if (row.balanceAfter == null) {
        previous = null;
        continue;
      }
      if (previous != null) {
        const expected = previous + row.netAmount;
        if (Math.abs(expected - row.balanceAfter) > 1) {
          balanceBreaks.push({ line: row.line, expected, actual: row.balanceAfter });
        }
      }
      previous = row.balanceAfter;
    }
    const first = productRows.find((p) => p.row.balanceAfter != null)?.row;
    const last = [...productRows].reverse().find((p) => p.row.balanceAfter != null)?.row;
    balances.push({
      product,
      opening: first ? first.balanceAfter! - first.netAmount : null,
      closing: last ? last.balanceAfter : null,
    });
  }

  const newRows = prepared.filter((p) => p.preview.status === 'new');
  const count = (s: PreviewRowStatus) => prepared.filter((p) => p.preview.status === s).length;
  const dates = rows.map((r) => r.startedAt).sort();

  const alreadyImported =
    db
      .select({ id: imports.id })
      .from(imports)
      .where(sql`${imports.fileHash} = ${fileHash} AND ${imports.status} = 'active'`)
      .get() != null;

  const preview: ImportPreview = {
    filename,
    fileHash,
    alreadyImported,
    periodStart: dates[0]?.slice(0, 10) ?? null,
    periodEnd: dates.at(-1)?.slice(0, 10) ?? null,
    products: [...productToAccount.entries()].map(([product, accountId]) => ({
      product,
      rows: rows.filter((r) => r.product === product).length,
      accountId,
      accountName: accountId ? (accountName.get(accountId) ?? null) : null,
    })),
    counts: {
      total: rows.length,
      new: newRows.length,
      duplicate: count('duplicate'),
      ignored: count('ignored'),
      unmapped: count('unmapped'),
      parseErrors: errors.length,
    },
    parseErrors: errors,
    balanceBreaks,
    balances,
    summary: {
      transfers: newRows.filter((p) => p.preview.kind === 'transfert_interne').length,
      uncategorized: newRows.filter((p) => p.preview.categoryId == null).length,
      income: newRows.filter((p) => p.preview.kind === 'revenu').reduce((s, p) => s + p.row.netAmount, 0),
      spending: -newRows.filter((p) => p.preview.kind === 'depense').reduce((s, p) => s + p.row.netAmount, 0),
    },
    rows: prepared.map((p) => p.preview),
  };

  return { preview, prepared, accountName };
}

export function analyzeImport(db: Db, text: string, filename: string, mapping?: ProductMapping): ImportPreview {
  return prepare(db, text, filename, mapping).preview;
}

export interface CommitResult {
  importId: number;
  added: number;
  mirrors: number;
  duplicate: number;
  ignored: number;
}

export function commitImport(db: Db, text: string, filename: string, mapping?: ProductMapping): CommitResult {
  const { preview, prepared, accountName } = prepare(db, text, filename, mapping);
  const toInsert = prepared.filter((p) => p.preview.status === 'new');

  return db.transaction((tx) => {
    const importRow = tx
      .insert(imports)
      .values({
        filename,
        fileHash: preview.fileHash,
        periodStart: preview.periodStart,
        periodEnd: preview.periodEnd,
        rowsTotal: preview.counts.total,
        rowsAdded: toInsert.length,
        rowsDuplicate: preview.counts.duplicate,
        rowsIgnored: preview.counts.ignored + preview.counts.unmapped + preview.counts.parseErrors,
        balanceErrors: preview.balanceBreaks.length,
      })
      .returning()
      .get();

    let mirrors = 0;
    const ruleHits = new Map<number, number>();

    for (const { row, preview: p, fingerprint, accountId, rule } of toInsert) {
      const transferAccountId =
        p.kind === 'transfert_interne' && rule?.transferAccountId !== accountId ? (rule?.transferAccountId ?? null) : null;

      const values: NewTransaction = {
        accountId: accountId!,
        importId: importRow.id,
        fingerprint,
        typeRaw: row.type,
        descriptionRaw: row.description,
        merchant: p.merchant,
        startedAt: row.startedAt,
        completedAt: row.completedAt,
        amount: row.amount,
        fee: row.fee,
        netAmount: row.netAmount,
        currency: row.currency,
        state: row.state,
        balanceAfter: row.balanceAfter,
        kind: p.kind,
        transferAccountId,
        categoryId: p.categoryId,
        categorySource: p.categoryId == null ? 'none' : rule?.source === 'learned' ? 'learned' : 'rule',
        createdBy: 'import',
      };
      const inserted = tx.insert(transactions).values(values).returning({ id: transactions.id }).get();
      if (rule) ruleHits.set(rule.id, (ruleHits.get(rule.id) ?? 0) + 1);

      // Écriture miroir sur le compte lié (SPEC § 7.2).
      if (transferAccountId != null) {
        const sourceName = accountName.get(accountId!) ?? 'compte';
        tx.insert(transactions)
          .values({
            accountId: transferAccountId,
            importId: importRow.id,
            typeRaw: row.type,
            descriptionRaw: (row.netAmount < 0 ? 'Depuis ' : 'Vers ') + sourceName,
            merchant: sourceName,
            startedAt: row.startedAt,
            completedAt: row.completedAt,
            amount: -row.netAmount,
            fee: 0,
            netAmount: -row.netAmount,
            currency: row.currency,
            kind: 'transfert_interne',
            transferAccountId: accountId!,
            mirrorOfId: inserted.id,
            categoryId: p.categoryId,
            categorySource: p.categoryId == null ? 'none' : 'rule',
            createdBy: 'import',
          })
          .run();
        mirrors++;
      }
    }

    for (const [ruleId, hits] of ruleHits) {
      tx.update(rules).set({ hits: sql`${rules.hits} + ${hits}` }).where(eq(rules.id, ruleId)).run();
    }

    logAudit(tx, {
      batchId: newBatchId(),
      actor: 'import',
      action: 'import',
      entity: 'import',
      entityId: importRow.id,
      after: { filename, added: toInsert.length, mirrors },
    });

    return {
      importId: importRow.id,
      added: toInsert.length,
      mirrors,
      duplicate: preview.counts.duplicate,
      ignored: preview.counts.ignored + preview.counts.unmapped,
    };
  });
}

export interface RevertResult {
  removed: number;
  /** Transactions conservées car modifiées à la main depuis l'import. */
  kept: number;
}

/**
 * Annule un import : supprime ses transactions et leurs miroirs, sauf celles
 * modifiées à la main (contrainte C4). Chaque suppression est journalisée,
 * donc l'annulation elle-même peut être annulée (⌘Z).
 */
export function revertImport(db: Db, importId: number, actor: 'user' | 'claude' = 'user'): RevertResult {
  const rows = db.select().from(transactions).where(eq(transactions.importId, importId)).all();
  const isModified = (t: (typeof rows)[number]) => t.categorySource === 'manual' || t.lockedFields !== '[]';

  const originals = rows.filter((t) => t.mirrorOfId == null);
  const keptIds = new Set(originals.filter(isModified).map((t) => t.id));
  const toDelete = rows.filter((t) =>
    t.mirrorOfId == null ? !keptIds.has(t.id) : !keptIds.has(t.mirrorOfId) && !isModified(t),
  );

  const batchId = newBatchId();
  db.transaction((tx) => {
    // Les miroirs d'abord (ils pointent vers les originaux).
    const ordered = [...toDelete].sort((a, b) => Number(b.mirrorOfId != null) - Number(a.mirrorOfId != null));
    for (const t of ordered) {
      tx.delete(transactions).where(eq(transactions.id, t.id)).run();
      logAudit(tx, { batchId, actor, action: 'revert_import', entity: 'transaction', entityId: t.id, before: t });
    }
    const before = tx.select().from(imports).where(eq(imports.id, importId)).get();
    tx.update(imports).set({ status: 'reverted' }).where(eq(imports.id, importId)).run();
    const after = tx.select().from(imports).where(eq(imports.id, importId)).get();
    logAudit(tx, { batchId, actor, action: 'revert_import', entity: 'import', entityId: importId, before, after });
  });

  return { removed: toDelete.length, kept: keptIds.size };
}

export function listImports(db: Db) {
  return db.select().from(imports).orderBy(desc(imports.id)).all();
}

/** Nombre de ruptures de solde du dernier import actif (pour les alertes). */
export function lastImport(db: Db) {
  return db.select().from(imports).where(isNotNull(imports.id)).orderBy(desc(imports.id)).limit(1).get() ?? null;
}
