/**
 * Schéma de la base SQLite (SPEC § 5).
 *
 * Rappels :
 * - Tous les montants sont en CENTIMES (entiers). 12,34 € est stocké 1234.
 * - Les dates sont du texte "AAAA-MM-JJ HH:MM:SS" (heure de Paris).
 * - Les champs JSON (listes, objets) sont stockés en texte.
 *
 * Après toute modification de ce fichier : `npm run db:generate` crée la
 * migration SQL correspondante dans `packages/core/drizzle/`.
 */
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Horodatage courant au format utilisé partout dans la base. */
const now = sql`(strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime'))`;

export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ['courant', 'epargne', 'investissement', 'pro'] }).notNull(),
  institution: text('institution').notNull().default('Revolut'),
  currency: text('currency').notNull().default('EUR'),
  /** Valeur de la colonne « Produit » du CSV associée à ce compte. */
  importProduct: text('import_product').unique(),
  color: text('color'),
  icon: text('icon'),
  /** Rendement annuel (APY) en points de base : 2,40 % = 240. Null si aucun. */
  apyBp: integer('apy_bp'),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(now),
});

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  parentId: integer('parent_id'),
  kind: text('kind', { enum: ['depense', 'revenu', 'transfert'] }).notNull(),
  icon: text('icon'),
  color: text('color'),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const imports = sqliteTable('imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  filename: text('filename').notNull(),
  fileHash: text('file_hash').notNull(),
  importedAt: text('imported_at').notNull().default(now),
  periodStart: text('period_start'),
  periodEnd: text('period_end'),
  rowsTotal: integer('rows_total').notNull().default(0),
  rowsAdded: integer('rows_added').notNull().default(0),
  rowsDuplicate: integer('rows_duplicate').notNull().default(0),
  rowsIgnored: integer('rows_ignored').notNull().default(0),
  balanceErrors: integer('balance_errors').notNull().default(0),
  status: text('status', { enum: ['active', 'reverted'] }).notNull().default('active'),
});

export const transactions = sqliteTable(
  'transactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id').notNull().references(() => accounts.id),
    importId: integer('import_id').references(() => imports.id),
    /** Empreinte anti-doublon (null pour les saisies manuelles et les miroirs). */
    fingerprint: text('fingerprint').unique(),
    typeRaw: text('type_raw'),
    descriptionRaw: text('description_raw').notNull(),
    merchant: text('merchant').notNull(),
    startedAt: text('started_at').notNull(),
    completedAt: text('completed_at').notNull(),
    amount: integer('amount').notNull(),
    fee: integer('fee').notNull().default(0),
    /** Impact réel sur le solde : amount − fee. */
    netAmount: integer('net_amount').notNull(),
    currency: text('currency').notNull().default('EUR'),
    state: text('state').notNull().default('TERMINÉ'),
    balanceAfter: integer('balance_after'),
    kind: text('kind', { enum: ['depense', 'revenu', 'transfert_interne'] }).notNull(),
    transferAccountId: integer('transfer_account_id').references(() => accounts.id),
    mirrorOfId: integer('mirror_of_id'),
    categoryId: integer('category_id').references(() => categories.id),
    categorySource: text('category_source', {
      enum: ['manual', 'rule', 'learned', 'claude', 'none'],
    })
      .notNull()
      .default('none'),
    /** Liste JSON des champs modifiés à la main (protégés). */
    lockedFields: text('locked_fields').notNull().default('[]'),
    recurrenceId: integer('recurrence_id'),
    notes: text('notes'),
    /** `system` : ligne calculée par l'app (intérêts estimés), recalculée automatiquement. */
    createdBy: text('created_by', { enum: ['import', 'user', 'claude', 'system'] }).notNull(),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
    /** Rempli quand la transaction est dans la corbeille. */
    deletedAt: text('deleted_at'),
  },
  (t) => [
    index('tx_account_completed').on(t.accountId, t.completedAt),
    index('tx_started').on(t.startedAt),
    index('tx_merchant').on(t.merchant),
    index('tx_category').on(t.categoryId),
  ],
);

export const rules = sqliteTable('rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  field: text('field', { enum: ['merchant', 'description', 'type'] }).notNull(),
  match: text('match', { enum: ['contains', 'equals', 'starts_with', 'regex'] }).notNull(),
  pattern: text('pattern').notNull(),
  /** Bornes facultatives sur le montant net, en centimes. */
  amountMin: integer('amount_min'),
  amountMax: integer('amount_max'),
  categoryId: integer('category_id').references(() => categories.id),
  kindOverride: text('kind_override', { enum: ['depense', 'revenu', 'transfert_interne'] }),
  /** Pour un transfert interne : le compte lié (crée une écriture miroir). */
  transferAccountId: integer('transfer_account_id').references(() => accounts.id),
  priority: integer('priority').notNull().default(10),
  source: text('source', { enum: ['default', 'user', 'learned'] }).notNull(),
  hits: integer('hits').notNull().default(0),
  createdAt: text('created_at').notNull().default(now),
});

export const recurrences = sqliteTable('recurrences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  merchant: text('merchant').notNull(),
  kind: text('kind', { enum: ['depense', 'revenu'] }).notNull(),
  categoryId: integer('category_id').references(() => categories.id),
  frequency: text('frequency', {
    enum: ['weekly', 'four_weekly', 'monthly', 'quarterly', 'yearly'],
  }).notNull(),
  expectedAmount: integer('expected_amount').notNull(),
  amountTolerance: integer('amount_tolerance').notNull().default(10),
  nextExpectedAt: text('next_expected_at'),
  lastSeenAt: text('last_seen_at'),
  status: text('status', { enum: ['suggested', 'active', 'paused', 'ended'] }).notNull(),
  createdAt: text('created_at').notNull().default(now),
});

export const budgets = sqliteTable(
  'budgets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    month: text('month').notNull(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    amount: integer('amount').notNull(),
    source: text('source', { enum: ['suggested', 'manual'] }).notNull(),
  },
  (t) => [uniqueIndex('budget_month_category').on(t.month, t.categoryId)],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const snapshots = sqliteTable('snapshots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  accountId: integer('account_id')
    .notNull()
    .references(() => accounts.id),
  date: text('date').notNull(),
  value: integer('value').notNull(),
  source: text('source', { enum: ['import', 'manual', 'claude'] }).notNull(),
});

export const goals = sqliteTable('goals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  targetAmount: integer('target_amount').notNull(),
  targetDate: text('target_date'),
  accountId: integer('account_id').references(() => accounts.id),
  monthlyContribution: integer('monthly_contribution'),
  status: text('status', { enum: ['active', 'reached', 'abandoned'] })
    .notNull()
    .default('active'),
  createdAt: text('created_at').notNull().default(now),
});

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull().default(now),
    /** Regroupe les lignes d'une même action (annulées ensemble). */
    batchId: text('batch_id').notNull(),
    actor: text('actor', { enum: ['user', 'claude', 'import', 'system'] }).notNull(),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: integer('entity_id'),
    beforeJson: text('before_json'),
    afterJson: text('after_json'),
    revertedAt: text('reverted_at'),
  },
  (t) => [index('audit_batch').on(t.batchId)],
);

export type Account = typeof accounts.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
export type Rule = typeof rules.$inferSelect;
export type NewRule = typeof rules.$inferInsert;
export type Import = typeof imports.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
