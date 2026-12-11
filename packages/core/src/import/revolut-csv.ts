/**
 * Lecture du relevé CSV Revolut (SPEC § 4).
 * Ce module ne touche pas à la base : il transforme le texte en lignes typées
 * et signale les problèmes de format.
 */
import Papa from 'papaparse';
import { parseEurosToCents } from '../money';

export const REVOLUT_HEADER = [
  'Type',
  'Produit',
  'Date de début',
  'Date de fin',
  'Description',
  'Montant',
  'Frais',
  'Devise',
  'État',
  'Solde',
] as const;

export interface RevolutRow {
  /** Numéro de ligne dans le fichier (en-tête = 1). */
  line: number;
  type: string;
  product: string;
  startedAt: string;
  completedAt: string;
  description: string;
  amount: number;
  fee: number;
  /** Impact réel : amount − fee (SPEC § 4.3, règle 1). */
  netAmount: number;
  currency: string;
  state: string;
  /** Solde après opération, ou null si la colonne est vide. */
  balanceAfter: number | null;
}

export interface ParseResult {
  rows: RevolutRow[];
  errors: { line: number; message: string }[];
}

export class CsvFormatError extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export function parseRevolutCsv(text: string): ParseResult {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: true });
  const [header, ...records] = parsed.data;

  const expected = REVOLUT_HEADER.join(',');
  if (!header || header.map((h) => h.trim()).join(',') !== expected) {
    throw new CsvFormatError(
      "Ce fichier n'est pas un relevé CSV Revolut reconnu : l'en-tête attendu est « " + expected + ' ».',
    );
  }

  const rows: RevolutRow[] = [];
  const errors: ParseResult['errors'] = [];

  records.forEach((cells, index) => {
    const line = index + 2;
    try {
      if (cells.length !== REVOLUT_HEADER.length) {
        throw new Error(`${cells.length} colonnes au lieu de ${REVOLUT_HEADER.length}`);
      }
      const [type, product, startedAt, completedAt, description, amount, fee, currency, state, balance] =
        cells.map((c) => c.trim()) as [string, string, string, string, string, string, string, string, string, string];
      if (!DATE_RE.test(startedAt)) throw new Error(`date de début illisible « ${startedAt} »`);
      // Une opération en attente n'a pas encore de date de fin : on prend celle de début.
      const completed = completedAt === '' ? startedAt : completedAt;
      if (!DATE_RE.test(completed)) throw new Error(`date de fin illisible « ${completedAt} »`);

      const amountCents = parseEurosToCents(amount);
      const feeCents = fee === '' ? 0 : parseEurosToCents(fee);
      rows.push({
        line,
        type,
        product,
        startedAt,
        completedAt: completed,
        description,
        amount: amountCents,
        fee: feeCents,
        netAmount: amountCents - feeCents,
        currency,
        state,
        balanceAfter: balance === '' ? null : parseEurosToCents(balance),
      });
    } catch (error) {
      errors.push({ line, message: (error as Error).message });
    }
  });

  return { rows, errors };
}
