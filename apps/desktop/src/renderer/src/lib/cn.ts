/** Combine des classes Tailwind ; en cas de conflit (w-full / w-44), la dernière gagne. */
import clsx, { type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
