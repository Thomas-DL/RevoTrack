/**
 * Processus principal d'Electron : fenêtre, base de données, sauvegardes,
 * et pont IPC vers l'interface.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron';
import { createBackup, lastBackupTime, openDatabase, syncInterest, todayLocal, type Db } from '@revotrack/core';
import { createHandlers, type Handlers } from './handlers';

app.setName('RevoTrack');

// En développement uniquement : port de débogage pour piloter l'app depuis un script de test.
if (!app.isPackaged && process.env['REVOTRACK_DEBUG_PORT']) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['REVOTRACK_DEBUG_PORT']);
}

// Données : ~/Library/Application Support/RevoTrack/ (SPEC § 10.3).
// En développement, REVOTRACK_DATA_DIR permet de travailler sur une base de test.
const devDataDir = !app.isPackaged ? process.env['REVOTRACK_DATA_DIR'] : undefined;
const dataDir = devDataDir ?? join(app.getPath('appData'), 'RevoTrack');
const backupsDir = join(dataDir, 'backups');
mkdirSync(dataDir, { recursive: true });

let db: Db;
let mainWindow: BrowserWindow | null = null;
let watcher: NodeJS.Timeout | undefined;
let quitting = false;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 20 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0E0F13' : '#F4F5F7',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // Aucune navigation ni fenêtre externe depuis l'app (contrainte C1).
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault();
  });

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

/** Expose chaque fonction de `handlers` sur le canal IPC `api:<nom>`. */
function registerHandlers(handlers: Handlers): void {
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(`api:${name}`, async (_event, args: unknown[]) => {
      // Pendant la fermeture, la base est déjà close : on ignore les derniers appels.
      if (quitting || !db.$client.open) return { ok: false, error: 'Fermeture en cours' };
      try {
        const changesBefore = totalChanges();
        const data = await (fn as (...a: unknown[]) => unknown)(...args);
        // Une modification (valeur, taux, virement…) peut changer les intérêts estimés.
        if (totalChanges() !== changesBefore) refreshInterest();
        return { ok: true, data };
      } catch (error) {
        console.error(`[api:${name}]`, error);
        return { ok: false, error: (error as Error).message };
      }
    });
  }
}

function totalChanges(): number {
  return db.$client.prepare('SELECT total_changes()').pluck().get() as number;
}

/** Recalcule les lignes d'intérêts estimés (SPEC § 7.6). Renvoie vrai si quelque chose a changé. */
let interestDay = '';
function refreshInterest(): boolean {
  try {
    interestDay = todayLocal();
    const { added, removed } = syncInterest(db);
    return added + removed > 0;
  } catch (error) {
    console.error('Calcul des intérêts impossible', error);
    return false;
  }
}

/**
 * Prévient l'interface quand un autre processus (le serveur MCP, plus tard)
 * modifie la base : `data_version` change uniquement dans ce cas.
 */
function watchExternalChanges(): void {
  let version = db.$client.pragma('data_version', { simple: true });
  watcher = setInterval(() => {
    if (!db.$client.open) return;
    const current = db.$client.pragma('data_version', { simple: true });
    const external = current !== version;
    version = current;
    // Changement de jour, ou modification par un autre processus : intérêts à jour.
    const updated = (external || todayLocal() !== interestDay) && refreshInterest();
    if (external || updated) mainWindow?.webContents.send('db:changed');
  }, 2000);
}

/** Une sauvegarde par jour au démarrage (SPEC § 10.3). */
async function dailyBackup(): Promise<void> {
  const last = lastBackupTime(backupsDir);
  if (!last || Date.now() - last.getTime() > 24 * 3600 * 1000) {
    await createBackup(db, backupsDir, 'quotidienne');
  }
}

app.whenReady().then(async () => {
  db = openDatabase({ path: join(dataDir, 'revotrack.db') });
  refreshInterest();
  registerHandlers(createHandlers({ db, dataDir, backupsDir }));
  watchExternalChanges();
  dailyBackup().catch((e) => console.error('Sauvegarde quotidienne impossible', e));

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Fermeture propre : on arrête la surveillance avant de fermer la base,
// sinon le minuteur interroge une connexion déjà close (erreur au Cmd+Q).
app.on('before-quit', () => {
  quitting = true;
  clearInterval(watcher);
});

app.on('will-quit', () => {
  if (db?.$client.open) db.$client.close();
});

