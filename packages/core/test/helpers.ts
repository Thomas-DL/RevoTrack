import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src';

export const FIXTURE_NAME = 'revolut-2026-11.csv';
export const fixture = readFileSync(
  fileURLToPath(new URL(`../../../fixtures/${FIXTURE_NAME}`, import.meta.url)),
  'utf8',
);

/** Base neuve en mémoire, avec les données par défaut. */
export function freshDb() {
  return openDatabase({ path: ':memory:' });
}
