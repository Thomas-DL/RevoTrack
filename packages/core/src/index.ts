/**
 * Point d'entrée du cœur métier : tout ce que l'app (et plus tard le serveur
 * MCP) peut utiliser est exporté ici.
 */
export * from './db/client';
export * from './db/schema';
export { categoryIdByName, DEFAULTS_VERSION, seedDefaults } from './db/seed';
export * from './money';
export * from './dates';
export * from './text';
export * from './import/revolut-csv';
export * from './import/rules-engine';
export * from './import/import-service';
export * from './services/audit';
export * from './services/transactions';
export * from './services/catalog';
export * from './services/stats';
export * from './services/backup';
export * from './services/interest';
