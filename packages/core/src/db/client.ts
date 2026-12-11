/**
 * Ouverture de la base, réglages SQLite et migrations.
 *
 * Les fichiers SQL de `drizzle/` sont intégrés au code au moment du build
 * (`import.meta.glob`), ce qui évite d'avoir à copier un dossier à côté de
 * l'application. Chaque migration n'est appliquée qu'une fois : la table
 * `__migrations` garde la liste de celles déjà passées.
 */
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { seedDefaults } from './seed';
import { normalizeText } from '../text';

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

const migrationFiles = import.meta.glob('../../drizzle/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export interface OpenOptions {
  /** Chemin du fichier, ou ':memory:' pour les tests. */
  path: string;
  /** Insère comptes, catégories et règles par défaut si la base est vide. */
  seed?: boolean;
}

export function openDatabase({ path, seed = true }: OpenOptions): Db {
  const sqlite = new Database(path);
  // WAL : l'app et le serveur MCP peuvent lire et écrire en même temps.
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('foreign_keys = ON');
  // Fonction SQL `norm(texte)` : comparaison sans casse ni accents (recherche).
  sqlite.function('norm', { deterministic: true }, (value: unknown) =>
    typeof value === 'string' ? normalizeText(value) : value,
  );

  runMigrations(sqlite);
  const db = drizzle(sqlite, { schema }) as Db;
  if (seed) seedDefaults(db);
  return db;
}

function runMigrations(sqlite: Database.Database): void {
  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS __migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
  );
  const applied = new Set(
    sqlite
      .prepare('SELECT name FROM __migrations')
      .all()
      .map((r) => (r as { name: string }).name),
  );

  const files = Object.keys(migrationFiles).sort();
  for (const file of files) {
    const name = file.split('/').pop()!;
    if (applied.has(name)) continue;
    const statements = migrationFiles[file]!.split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    // Une migration s'applique entièrement ou pas du tout.
    sqlite.transaction(() => {
      for (const statement of statements) sqlite.exec(statement);
      sqlite
        .prepare("INSERT INTO __migrations (name, applied_at) VALUES (?, datetime('now'))")
        .run(name);
    })();
  }
}

/**
 * Copie cohérente de la base (fonctionne même pendant l'utilisation).
 * Renvoie le chemin du fichier créé.
 */
export async function backupDatabase(db: Db, destination: string): Promise<string> {
  await db.$client.backup(destination);
  return destination;
}
