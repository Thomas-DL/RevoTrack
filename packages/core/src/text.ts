/** Outils de comparaison de texte insensibles à la casse et aux accents. */

/** "Île-de-France  Mobilités" → "ile-de-france mobilites". */
export function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const MERCHANT_PREFIXES = [/^virement (à|de)\s*:\s*/i, /^paiement envoyé par\s+/i, /^to\s+/i];

/**
 * Nom de marchand lisible tiré de la description (SPEC § 7.3) :
 * préfixes techniques retirés, espaces multiples réduits.
 * "Paiement envoyé par STE   EURO SYNERGIE" → "STE EURO SYNERGIE".
 */
export function merchantFromDescription(description: string): string {
  let merchant = description.replace(/\s+/g, ' ').trim();
  for (const prefix of MERCHANT_PREFIXES) merchant = merchant.replace(prefix, '');
  return merchant || description.trim();
}
