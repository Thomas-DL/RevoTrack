/**
 * Conversion des montants. Toute la logique travaille en centimes (entiers)
 * pour éviter les erreurs d'arrondi des nombres à virgule (0,1 + 0,2 ≠ 0,3).
 */

/** "−16.50", "16,50" ou "1 234.56" → centimes (-1650, 1650, 123456). */
export function parseEurosToCents(input: string): number {
  const cleaned = input.trim().replace(/[\s  €]/g, '').replace(',', '.').replace('−', '-');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Montant illisible : "${input}"`);
  }
  const negative = cleaned.startsWith('-');
  const [whole = '0', decimals = ''] = cleaned.replace('-', '').split('.');
  const cents = Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
  return negative ? -cents : cents;
}

/** Centimes → euros (nombre), pour l'affichage ou l'export uniquement. */
export function centsToEuros(cents: number): number {
  return cents / 100;
}
