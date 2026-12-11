/**
 * Journal d'activité et annulation (SPEC § 5 audit_log, contrainte C7).
 *
 * Chaque modification enregistre l'état « avant » et « après » de la ligne.
 * Annuler revient à remettre l'état « avant » :
 * - avant vide  → la ligne avait été créée : on la supprime ;
 * - après vide  → la ligne avait été supprimée : on la recrée ;
 * - sinon       → on réécrit les valeurs d'avant.
 * Les lignes d'une même action partagent un `batchId` et s'annulent ensemble.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { nowLocal } from '../dates';
import { accounts, auditLog, categories, imports, rules, snapshots, transactions } from '../db/schema';

export type Actor = 'user' | 'claude' | 'import' | 'system';

const TABLES = { transaction: transactions, rule: rules, category: categories, account: accounts, import: imports, snapshot: snapshots };
export type AuditEntity = keyof typeof TABLES;

export function newBatchId(): string {
  return randomUUID();
}

export interface AuditInput {
  batchId: string;
  actor: Actor;
  action: string;
  entity: AuditEntity;
  entityId: number | null;
  before?: object | null;
  after?: object | null;
}

/** `db` peut être la base ou une transaction drizzle en cours. */
export function logAudit(db: Pick<Db, 'insert'>, entry: AuditInput): void {
  db.insert(auditLog)
    .values({
      batchId: entry.batchId,
      actor: entry.actor,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      beforeJson: entry.before ? JSON.stringify(entry.before) : null,
      afterJson: entry.after ? JSON.stringify(entry.after) : null,
    })
    .run();
}

export interface UndoResult {
  batchId: string;
  action: string;
  count: number;
}

/** Annule la dernière action non annulée de cet acteur (⌘Z pour l'utilisateur). */
export function undoLast(db: Db, actor: Actor = 'user'): UndoResult | null {
  const last = db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.actor, actor), isNull(auditLog.revertedAt)))
    .orderBy(desc(auditLog.id))
    .limit(1)
    .get();
  if (!last) return null;
  return undoBatch(db, last.batchId);
}

export function undoBatch(db: Db, batchId: string): UndoResult | null {
  const entries = db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.batchId, batchId), isNull(auditLog.revertedAt)))
    .orderBy(desc(auditLog.id))
    .all();
  if (entries.length === 0) return null;

  db.transaction((tx) => {
    for (const entry of entries) {
      const table = TABLES[entry.entity as AuditEntity];
      if (!table || entry.entityId == null) continue;
      const before = entry.beforeJson ? JSON.parse(entry.beforeJson) : null;
      if (!before) {
        tx.delete(table).where(eq(table.id, entry.entityId)).run();
      } else if (!entry.afterJson) {
        tx.insert(table).values(before).run();
      } else {
        const { id: _id, ...values } = before;
        tx.update(table).set(values).where(eq(table.id, entry.entityId)).run();
      }
    }
    tx.update(auditLog)
      .set({ revertedAt: nowLocal() })
      .where(eq(auditLog.batchId, batchId))
      .run();
  });

  return { batchId, action: entries[0]!.action, count: entries.length };
}

export function listAudit(db: Db, options: { actor?: Actor; limit?: number } = {}) {
  const query = db.select().from(auditLog);
  const filtered = options.actor ? query.where(eq(auditLog.actor, options.actor)) : query;
  return filtered.orderBy(desc(auditLog.id)).limit(options.limit ?? 200).all();
}
