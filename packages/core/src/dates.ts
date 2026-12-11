/** Dates au format de la base : "AAAA-MM-JJ HH:MM:SS", heure locale. */

const pad = (n: number) => String(n).padStart(2, '0');

export function formatLocal(date: Date): string {
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export function nowLocal(): string {
  return formatLocal(new Date());
}

/** "AAAA-MM-JJ" du jour, en heure locale. */
export function todayLocal(): string {
  return nowLocal().slice(0, 10);
}

/** Ajoute n jours à "AAAA-MM-JJ" (calcul en UTC pour éviter les changements d'heure). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Ajoute n mois à "AAAA-MM". */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}
