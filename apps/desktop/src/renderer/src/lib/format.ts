/** Formats français (SPEC § 9.3). Les montants arrivent en centimes. */

const euroFormatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const euroRound = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

/** 123456 → "1 234,56 €" ; `sign` ajoute « + » aux montants positifs. */
export function euros(cents: number, options: { sign?: boolean; round?: boolean } = {}): string {
  // `|| 0` évite l’affichage de « -0,00 € ».
  const text = (options.round ? euroRound : euroFormatter).format(cents / 100 || 0);
  return options.sign && cents > 0 ? `+${text}` : text;
}

/** Sépare entiers et centimes pour l'affichage en grand du solde. */
export function eurosParts(cents: number): { whole: string; decimals: string } {
  const text = euroFormatter.format(cents / 100);
  const match = text.match(/^(.*?)(,\d{2}\s?€)$/);
  return match ? { whole: match[1]!, decimals: match[2]! } : { whole: text, decimals: '' };
}

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** "2026-11-30" → "30 nov." (avec l'année si elle diffère de l'année en cours). */
export function shortDate(day: string): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number) as [number, number, number];
  const year = y !== new Date().getFullYear() ? ` ${y}` : '';
  return `${d} ${MONTHS[m - 1]}${year}`;
}

/** Titre de groupe : « Aujourd'hui », « Hier » ou « 30 nov. ». */
export function dayLabel(day: string): string {
  const today = localDay(new Date());
  const yesterday = localDay(new Date(Date.now() - 86_400_000));
  if (day === today) return "Aujourd'hui";
  if (day === yesterday) return 'Hier';
  return shortDate(day);
}

/** "2026-11" → "Novembre 2026" ; `short` → "nov." */
export function monthLabel(month: string, short = false): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  if (short) return MONTHS[m - 1]!.replace(/^./, (c) => c.toUpperCase());
  const name = MONTHS_LONG[m - 1]!;
  return `${name[0]!.toUpperCase()}${name.slice(1)} ${y}`;
}

export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Initiales d'un marchand pour son avatar : "Basic Fit France" → "BF". */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

/** "12,34" ou "-12.3" saisi par l'utilisateur → centimes, ou null si invalide. */
export function parseAmountInput(input: string): number | null {
  const cleaned = input.replace(/[\s€]/g, '').replace(',', '.').replace('−', '-');
  if (!/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** Premier et dernier jour d'un mois "AAAA-MM" (le 31 n'existe pas toujours). */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}
