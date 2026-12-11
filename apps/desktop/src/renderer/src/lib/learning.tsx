/**
 * Après une recatégorisation, propose d'appliquer la catégorie aux autres
 * transactions du même marchand et aux prochains imports (SPEC § 7.4).
 */
import { useCallback } from 'react';
import { api, type ApiResult } from './api';
import { useRefresh } from './data';
import { useToast } from './toast';

type Suggestion = NonNullable<ApiResult<'categorizeTransactions'>['suggestion']>;

export function useLearningToast() {
  const toast = useToast();
  const refresh = useRefresh();
  return useCallback(
    (s: Suggestion) => {
      const others = s.otherCount > 0 ? ` et aux ${s.otherCount} autre${s.otherCount > 1 ? 's' : ''}` : '';
      toast(`Toujours classer « ${s.merchant} » en ${s.categoryName}${others} ?`, {
        action: {
          label: 'Appliquer',
          onClick: async () => {
            const { updated } = await api.applyCategoryToMerchant(s.merchant, s.categoryId);
            refresh();
            toast(updated > 0 ? `Règle créée, ${updated} transaction${updated > 1 ? 's' : ''} mise${updated > 1 ? 's' : ''} à jour` : 'Règle créée pour les prochains imports');
          },
        },
      });
    },
    [toast, refresh],
  );
}
