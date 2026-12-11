# RevoTrack

App Mac 100 % locale pour suivre ses dépenses et son patrimoine à partir des relevés CSV Revolut. La référence est [SPEC.md](SPEC.md).

## Lancer l'app

```bash
npm install
npm run dev
```

Les données sont dans `~/Library/Application Support/RevoTrack/` (base SQLite et sauvegardes). Rien n'est envoyé sur Internet.

Pour essayer sans toucher à ses vraies données, pointer l'app vers un autre dossier :

```bash
REVOTRACK_DATA_DIR=/chemin/vers/un/dossier/de/test npm run dev
```

## Développement

| Commande | Rôle |
|---|---|
| `npm test` | Tests de la logique métier (`packages/core`) |
| `npm run typecheck` | Vérification des types de tout le dépôt |
| `npm run build` | Build de l'app Electron |
| `npm run db:generate` | Génère une migration après modification de `packages/core/src/db/schema.ts` |

- `packages/core` : import CSV, règles, statistiques, base de données. Testé, sans interface.
- `apps/desktop` : l'app Electron (React, Tailwind, Recharts).
