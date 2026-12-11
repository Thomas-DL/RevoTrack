/** Thème sombre, clair ou système, mémorisé localement. */
import { useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'dark' | 'light';
const KEY = 'revotrack-theme';

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
}

export function initTheme(): void {
  const choice = (localStorage.getItem(KEY) as ThemeChoice | null) ?? 'dark';
  apply(choice);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    apply((localStorage.getItem(KEY) as ThemeChoice | null) ?? 'dark');
  });
}

export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(() => (localStorage.getItem(KEY) as ThemeChoice | null) ?? 'dark');
  useEffect(() => {
    localStorage.setItem(KEY, choice);
    apply(choice);
  }, [choice]);
  return [choice, setChoice];
}
