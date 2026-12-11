/**
 * Moteur de règles (SPEC § 7.4) : trouve la règle qui s'applique à une
 * transaction. La règle de plus haute priorité gagne ; à priorité égale, la
 * plus précise (motif le plus long).
 */
import type { Rule } from '../db/schema';
import { normalizeText } from '../text';

/** Ce dont une règle a besoin pour décider. */
export interface RuleTarget {
  descriptionRaw: string;
  merchant: string;
  typeRaw: string | null;
  netAmount: number;
}

export function ruleMatches(rule: Rule, target: RuleTarget): boolean {
  const raw =
    rule.field === 'merchant'
      ? target.merchant
      : rule.field === 'type'
        ? (target.typeRaw ?? '')
        : target.descriptionRaw;

  if (rule.amountMin != null && target.netAmount < rule.amountMin) return false;
  if (rule.amountMax != null && target.netAmount > rule.amountMax) return false;

  if (rule.match === 'regex') {
    try {
      return new RegExp(rule.pattern, 'i').test(raw);
    } catch {
      return false; // Expression invalide : la règle est ignorée.
    }
  }

  const value = normalizeText(raw);
  const pattern = normalizeText(rule.pattern);
  switch (rule.match) {
    case 'equals':
      return value === pattern;
    case 'starts_with':
      return value.startsWith(pattern);
    case 'contains':
      return value.includes(pattern);
  }
}

/** Trie les règles par ordre d'application (à faire une fois, puis réutiliser). */
export function sortRules(rules: Rule[]): Rule[] {
  return [...rules].sort(
    (a, b) => b.priority - a.priority || b.pattern.length - a.pattern.length || a.id - b.id,
  );
}

export function findMatchingRule(sortedRules: Rule[], target: RuleTarget): Rule | undefined {
  return sortedRules.find((rule) => ruleMatches(rule, target));
}
