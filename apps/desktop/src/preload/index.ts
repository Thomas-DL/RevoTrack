/**
 * Pont sécurisé entre l'interface et le processus principal.
 * Seules deux fonctions sont exposées : appeler un handler et être prévenu
 * des changements de la base.
 */
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('bridge', {
  invoke: (name: string, args: unknown[]) => ipcRenderer.invoke(`api:${name}`, args),
  onDbChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('db:changed', listener);
    return () => ipcRenderer.removeListener('db:changed', listener);
  },
});
