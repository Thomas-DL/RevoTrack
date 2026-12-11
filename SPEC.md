# RevoTrack — Spécification

> Version 1.0 · 11 décembre 2026
> Document de référence du projet. Toute décision qui le contredit doit d'abord le mettre à jour.

---

## 1. Vision

RevoTrack est une application Mac **100 % locale** pour comprendre ses dépenses et suivre son patrimoine.
Elle est alimentée chaque mois par le relevé CSV exporté depuis Revolut, et Claude peut la consulter et agir dessus grâce à un serveur MCP local.

**En une phrase :** savoir en 10 secondes combien j'ai, combien j'ai dépensé, où, et si je tiens mon budget.

---

## 2. Objectifs et non-objectifs

### Objectifs

| # | Objectif | Mesure de réussite |
|---|---|---|
| O1 | Vue claire du compte courant et de l'épargne | Le tableau de bord répond à « combien j'ai / combien j'ai dépensé » sans clic |
| O2 | Import mensuel rapide et sans risque | Moins d'une minute, de l'ouverture du fichier à la validation ; réimporter un fichier n'ajoute rien |
| O3 | Catégorisation automatique | ≥ 90 % des transactions réelles catégorisées sans intervention |
| O4 | Contrôle total des données | Tout peut être ajouté, modifié, supprimé et annulé |
| O5 | Budget intelligent | Récurrences détectées et budget proposé à partir de l'historique |
| O6 | Assistant IA | Claude répond sur les finances et agit dans l'app via MCP |
| O7 | Patrimoine | Évolution du patrimoine net, compte par compte |

### Non-objectifs

- Pas de synchronisation bancaire automatique (pas d'API bancaire, pas d'agrégateur).
- Pas de cloud, pas de compte utilisateur, pas de synchronisation entre appareils.
- Pas d'application mobile.
- Un seul utilisateur.
- Pas de multi-devise en V1 : EUR uniquement, mais le modèle de données stocke la devise.
- Pas de conseil en investissement personnalisé.

---

## 3. Contraintes

| # | Contrainte | Conséquence |
|---|---|---|
| C1 | **100 % local** | Aucune requête réseau sortante de l'app : pas de télémétrie, pas de mise à jour auto, pas de logos récupérés en ligne. Seule exception : ce que Claude lit via MCP, à l'initiative de l'utilisateur |
| C2 | Les données bancaires ne vont jamais dans git | `.gitignore` sur `*.csv`, `*.pdf`, `*.db`, `data/`, sauf les fixtures anonymisées |
| C3 | Import idempotent | Empreinte unique par transaction ; chaque import est annulable |
| C4 | **Le manuel l'emporte toujours** | Une catégorie ou un champ modifié à la main n'est jamais écrasé par une règle, un import ou l'IA |
| C5 | Les virements internes ne sont ni des dépenses ni des revenus | Détection automatique, exclus des totaux de dépenses, revenus et budget |
| C6 | Montants exacts | Stockage en **centimes (entiers)**, jamais en nombres à virgule |
| C7 | Rien n'est perdu | Suppression douce (corbeille) + journal d'activité + sauvegardes automatiques |
| C8 | Développeur peu familier de TypeScript | Code lisible, commenté sur les parties métier, peu de « magie » |

---

## 4. Source de données : le CSV Revolut

### 4.1 Pourquoi le CSV plutôt que le PDF

Le CSV est structuré (une ligne = une transaction), facile à lire de façon fiable et ne contient presque aucune donnée sensible.
Le PDF apporte des références et la ville du marchand, mais sa lecture est fragile et il contient IBAN et adresse.
**Vérification faite sur novembre 2026 :** le CSV reconstitue exactement le solde d'ouverture (351,76 €) et de clôture (730,18 €) du PDF.

### 4.2 Format

```
Type,Produit,Date de début,Date de fin,Description,Montant,Frais,Devise,État,Solde
Paiement par carte,Valeur actuelle,2026-10-31 16:39:24,2026-11-01 10:41:35,o2switch,-16.50,0.00,EUR,TERMINÉ,335.26
```

- Encodage UTF-8, séparateur virgule, décimale point, dates `AAAA-MM-JJ HH:MM:SS` (heure de Paris).
- Lignes triées par **date de fin**.
- L'en-tête doit correspondre exactement ; sinon l'import est refusé avec un message clair.

| Colonne | Usage |
|---|---|
| `Type` | Conservé tel quel (`type_raw`). Valeurs vues : `Paiement par carte`, `Virement`, `Ajout de fonds`, `Valider le paiement`. Liste à compléter au fil des imports |
| `Produit` | Associé à un compte de l'app. `Valeur actuelle` = compte courant. Un produit inconnu → l'app demande à quel compte l'associer pendant l'import |
| `Date de début` | Date de l'opération → sert au **mois budgétaire** et aux statistiques |
| `Date de fin` | Date de comptabilisation → sert à l'**ordre** et à la **courbe de solde** |
| `Description` | Texte brut conservé ; un nom de marchand normalisé en est tiré |
| `Montant` | Signé (négatif = sortie) |
| `Frais` | Positif, à soustraire |
| `État` | Seul `TERMINÉ` est importé ; les autres états apparaissent dans l'aperçu comme « ignorés » |
| `Solde` | Solde après opération → contrôle de cohérence |

### 4.3 Règles de lecture

1. **Impact réel = Montant − Frais.** Exemple : `Frais d'abonnement Premium` a un montant de 0,00 et des frais de 10,99 → impact −10,99 €.
2. **Contrôle de solde :** pour chaque ligne, `solde précédent + impact = solde` (tolérance 0,01 €). Toute rupture est signalée dans l'aperçu, sans bloquer.
3. **Empreinte (dédoublonnage) :** `sha256(produit | date début | date fin | description | montant | frais | solde)`. Une ligne dont l'empreinte existe déjà est ignorée.
4. **Solde d'ouverture** de la période = solde de la première ligne − son impact.

### 4.4 Ce que le CSV ne contient pas

- Les soldes des produits d'épargne et d'investissement (Fonds monétaire, Robo portfolio, Pro) : seuls les virements depuis et vers le compte courant apparaissent.
- Les références des virements (ex. « Vinted ») et la ville du marchand.

→ L'épargne est suivie grâce aux **virements miroirs** (§ 7.2) et à des **relevés de valeur** saisis à la main ou par Claude (§ 7.6).

---

## 5. Modèle de données

SQLite, un seul fichier. Montants en centimes (`INTEGER`). Dates en texte ISO 8601.

### accounts — comptes
| Champ | Description |
|---|---|
| id, name | « Compte courant », « Fonds monétaire », « Robo portfolio », « Pro », « Pockets », « Crypto »… |
| type | `courant` · `epargne` · `investissement` · `pro` |
| institution | « Revolut » par défaut ; d'autres établissements sont possibles |
| currency | `EUR` |
| import_product | Valeur `Produit` du CSV associée (ex. `Valeur actuelle`), nullable |
| apy_bp | Rendement annuel (APY) en points de base : 2,40 % = 240 ; null si aucun |
| color, icon, archived | Affichage |

### transactions
| Champ | Description |
|---|---|
| id, account_id | |
| import_id | Import d'origine (null si saisie manuelle) |
| fingerprint | Empreinte unique (null si saisie manuelle) |
| type_raw, description_raw | Valeurs brutes du CSV |
| merchant | Nom normalisé (§ 7.3) |
| started_at, completed_at | Dates de début et de fin |
| amount, fee, net_amount | Centimes ; `net_amount = amount − fee` |
| currency, state | |
| balance_after | Solde après opération (null si manuel) |
| kind | `depense` · `revenu` · `transfert_interne` |
| transfer_account_id | Compte de destination ou d'origine si transfert interne |
| mirror_of_id | Si c'est une écriture miroir générée automatiquement |
| category_id | |
| category_source | `manual` · `rule` · `learned` · `claude` · `none` |
| locked_fields | Liste des champs modifiés à la main (protégés, contrainte C4) |
| recurrence_id | Récurrence associée |
| notes | Texte libre |
| created_by | `import` · `user` · `claude` · `system` (ligne calculée par l'app : intérêts estimés) |
| created_at, updated_at, deleted_at | `deleted_at` = corbeille |

### categories
`id, name, parent_id, kind (depense | revenu | transfert), icon, color, sort_order` — l'ordre se change par glisser-déposer dans les Réglages (entre catégories de même niveau).

### rules — règles de catégorisation
`id, field (merchant | description | type), match (contains | equals | starts_with | regex), pattern, amount_min, amount_max, category_id, kind_override, transfer_account_id (compte lié d'une règle de transfert interne), priority, source (default | user | learned), hits, created_at`

### recurrences
`id, merchant, kind, category_id, frequency (weekly | four_weekly | monthly | quarterly | yearly), expected_amount, amount_tolerance, next_expected_at, last_seen_at, status (suggested | active | paused | ended), created_at`

### budgets
`id, month (AAAA-MM), category_id, amount, source (suggested | manual)` + table `budget_settings` (objectif d'épargne en % ou en montant)

### snapshots — relevés de valeur
`id, account_id, date, value, source (import | manual | claude)`

### goals — objectifs
`id, name, target_amount, target_date, account_id (coffre associé), monthly_contribution, status (active | reached | abandoned), created_at`

### imports
`id, filename, file_hash, imported_at, period_start, period_end, rows_total, rows_added, rows_duplicate, rows_ignored, balance_errors, status (active | reverted)`

### audit_log — journal d'activité
`id, batch_id, at, actor (user | claude | import | system), action, entity, entity_id, before_json, after_json, reverted_at`

Les lignes d'une même action partagent un `batch_id` : annuler (⌘Z ou depuis le Journal) restaure tout le lot.

### settings — réglages
`key, value` : objectif d'épargne (`savings_target_percent`), version des données par défaut (`defaults_version`)…

---

## 6. Écrans

Navigation : barre d'icônes verticale à gauche (avec infobulles) + palette de commandes `⌘K`.

### 6.1 Tableau de bord
- **En-tête** : solde du compte courant en très grand et centré ; pastille « Patrimoine net ».
- **Actions rondes** : Importer · Ajouter · Déplacer · Plus.
- **Carte dépenses** : total du mois hors virements internes, comparé à la moyenne des 3 mois précédents ; barres des 6 derniers mois, mois sélectionné en couleur.
- **Carte coffres** : un rang par compte épargne ou investissement, avec la progression vers son objectif.
- **Prochains prélèvements** : récurrences attendues dans les 7 jours.
- **Alertes** : enveloppe dépassée, récurrence manquante, changement de prix, transactions à catégoriser.
- **Dernières transactions** (5).

### 6.2 Compte courant
- Courbe du solde avec sélecteur 1M · 3M · 6M · 1A · Tout.
- Entrées et sorties par mois (barres).
- Dépenses par catégorie (barres horizontales, clic = filtre).
- Liste des transactions groupées par jour (« Aujourd'hui », « Hier », « 30 nov. »).

### 6.3 Épargne
- **Fait en V1** : l'écran Comptes a un onglet par compte (accessible depuis la liste du tableau de bord). Pour l'épargne : valeur saisie à la main avec sa date, versements et retraits par mois, historique des valeurs saisies.
- Total épargné et investi.
- Un **coffre** par compte : valeur actuelle, total des apports, plus-value estimée (valeur − apports), objectif associé.
- Évolution du patrimoine (aires empilées par compte).
- Objectifs : progression, date prévue au rythme actuel, effort mensuel nécessaire.

### 6.4 Transactions
- Tableau complet : recherche, filtres (compte, période, catégorie, type, montant, source, « à catégoriser »).
- Modification directe dans le tableau (catégorie, note, type).
- Multi-sélection → recatégoriser, supprimer.
- Clic sur une ligne → **panneau latéral** de détail et d'édition (style Revolut web).
- Ajout manuel (`⌘N`).
- Corbeille avec restauration.

### 6.5 Budget
- Mois en cours : revenus prévus, charges fixes, épargne visée, **reste à vivre**.
- Enveloppes par catégorie avec barre de progression (neutre < 80 %, orange 80–100 %, rouge > 100 %).
- Récurrences : liste avec statut, prochaine date et montant attendu ; boutons Confirmer / Ignorer pour les suggestions.
- Bouton « Proposer un budget » (§ 7.5).

### 6.6 Import
1. Glisser-déposer un CSV n'importe où dans la fenêtre (ou `⌘I`).
2. **Aperçu** : nouvelles lignes, doublons, ignorées, ruptures de solde, transferts internes détectés, transactions à catégoriser, produits inconnus à associer.
3. Validation → sauvegarde automatique de la base, puis enregistrement.
4. Après l'import : proposition de mettre à jour la valeur des coffres.
5. **Historique des imports** avec bouton « Annuler cet import ».

### 6.7 Assistant
- État de la connexion Claude (serveur MCP détecté ou non) et guide d'installation pas à pas.
- **Journal des actions de Claude** avec annulation une par une.
- Exemples de demandes à copier (« Fais le bilan de novembre », « Catégorise mes transactions en attente »…).

### 6.8 Réglages
Comptes · Catégories · Règles · Objectif d'épargne · Sauvegardes et export (CSV/JSON) · Journal d'activité complet · Thème (sombre, clair, système).

---

## 7. Logique métier

Tout le code métier vit dans `packages/core`, sans dépendance à l'interface, et il est testé.

### 7.1 Pipeline d'import

```
fichier → validation de l'en-tête → lecture → impact réel → empreinte → dédoublonnage
→ contrôle de solde → normalisation du marchand → transferts internes → catégorisation
→ aperçu → (validation) → sauvegarde de la base → écriture en une transaction SQL → journal
```

Annuler un import supprime ses transactions et les écritures miroirs, sauf celles qui ont été modifiées à la main depuis (l'app le signale).

### 7.2 Transferts internes

Règles par défaut :

| Description (début) | Sens | Compte lié |
|---|---|---|
| `À EUR Fonds monétaires flexibles` | sortie | Fonds monétaire |
| `À partir de EUR Fonds monétaires flexibles` | entrée | Fonds monétaire |
| `To EUR Pro` | sortie | Pro |
| `To Robo portfolio` | sortie | Robo portfolio |
| `To Fonds monétaires flexibles`, `From Fonds monétaires flexibles` (ancien libellé) | sortie, entrée | Fonds monétaire |
| `Sur la Pocket`, `Retrait depuis une Pocket`, `Savings Vault`, `Petite monnaie de RevPoints` | sortie, entrée | Pockets |
| contient `Revolut Digital Assets` | sortie, entrée | Crypto |
| `Balance migration`, `To EUR Personal` | entrée et sortie | aucun (mouvement technique Revolut, sans miroir) |

- `kind = transfert_interne`, exclu des dépenses, des revenus et du budget.
- Une **écriture miroir** de sens inverse est créée sur le compte lié (`mirror_of_id`), ce qui permet de suivre les apports dans l'onglet Épargne.
- Réappliquer les règles (Réglages) transforme aussi l'historique déjà importé en transferts internes, avec leurs miroirs ; l'opération s'annule d'un bloc.
- Les virements vers des personnes **ne sont pas** des transferts internes : ce sont des dépenses à catégoriser (famille, remboursement, voyage…).

### 7.3 Normalisation du marchand

Minuscules, sans accents ; suppression des préfixes (`Virement à :`, `Virement de :`, `Paiement envoyé par`, `To `). La suppression des numéros de magasin et la table d'alias modifiable (ex. `station-service intermarche` et `intermarche` → « Intermarché ») sont reportées en V2.

### 7.4 Catégorisation

Ordre de priorité (le premier qui s'applique gagne) :

1. **Manuel** : jamais écrasé.
2. **Règles utilisateur et règles apprises** (par priorité, puis la plus précise).
3. **Règles par défaut** livrées avec l'app.
4. **Claude** via MCP, à la demande (« catégorise mes transactions en attente »).
5. Sinon : « À catégoriser ».

**Apprentissage :** quand l'utilisateur change la catégorie d'une transaction dont le marchand apparaît ailleurs, l'app propose « Appliquer aux N autres transactions et créer une règle ? ».

**Catégories par défaut**

- *Dépenses* : Logement · Courses · Restaurants · Carburant · Train · Transports en commun · Abonnements (Streaming, Logiciels, Téléphone et Internet) · Sport · Soins et beauté · Santé · Loisirs et jeux · Voyages · Assurances · Frais bancaires · Proches · Achats · Cadeaux · Divers
- *Revenus* : Salaire · Allocations · Ventes · Remboursements · Autres revenus
- *Transferts* : Transfert interne

**Règles par défaut tirées de l'historique**

| Marchand | Catégorie |
|---|---|
| o2switch, Claude | Logiciels |
| SNCF | Train |
| Île-de-France Mobilités | Transports en commun |
| Station-service Intermarché, TotalEnergies | Carburant |
| Intermarché | Courses |
| Basic Fit | Sport |
| LOLIVIER ASSURANCE | Assurances |
| Agence Immobilière | Logement |
| Axel Hair | Soins et beauté |
| Sushi Zhang, Les Tontons Burg, Danstakuisine | Restaurants |
| Spotify, Apple | Streaming / Abonnements |
| Orange SA | Téléphone et Internet |
| Steam | Loisirs et jeux |
| Photomaton | Divers |
| Frais d'abonnement Premium | Frais bancaires |
| FRANCE TRAVAIL | Allocations |
| EURO SYNERGIE | Salaire |
| MANGOPAY | Ventes |

**Grandes enseignes** : environ 140 règles couvrent les enseignes courantes (supermarchés, fast-food, streaming, logiciels, opérateurs, voyages, agences d'intérim…). Les motifs courts ou ambigus sont en « est » ou « commence par » pour éviter les faux positifs (« Esso » dans « espresso »). La liste est dans `packages/core/src/db/seed.ts`.

**Mise à niveau** : les données par défaut portent un numéro de version (`DEFAULTS_VERSION`). Quand il augmente, les bases existantes reçoivent les comptes et règles manquants, sans toucher aux catégories ni aux règles de l'utilisateur.

### 7.5 Récurrences et budget

**Détection des récurrences**

1. Regrouper par marchand normalisé et par sens (entrée ou sortie).
2. Au moins 2 occurrences pour une suggestion, 3 pour une confiance élevée.
3. Fréquence d'après l'intervalle médian :

   | Fréquence | Intervalle | Tolérance |
   |---|---|---|
   | hebdomadaire | 7 j | ± 1 j |
   | 4 semaines | 28 j | ± 2 j |
   | mensuelle | 30 j (26–35) | ± 5 j |
   | trimestrielle | 91 j | ± 10 j |
   | annuelle | 365 j | ± 15 j |

   *Exemple : Basic Fit est prélevé toutes les 4 semaines (2 et 30 novembre), soit 13 fois par an et non 12.*
4. Montant stable : écart ≤ 10 % autour de la médiane.
5. Résultat : une **suggestion** que l'utilisateur confirme ou ignore (rien n'est imposé).
6. Alertes : récurrence non vue 5 jours après la date attendue ; montant qui change de plus de 5 %.

**Proposition de budget (mois calendaire, d'après la date de début)**

1. **Revenus prévus** = revenus récurrents confirmés + médiane des revenus irréguliers sur 3 mois (signalée comme estimation).
2. **Charges fixes** = somme des récurrences actives ramenée au mois (4 semaines → × 13/12).
3. **Épargne visée** = objectif de l'utilisateur (10 % des revenus par défaut).
4. **Enveloppes variables** = médiane des 3 derniers mois par catégorie, sans les valeurs extrêmes, arrondie à 5 €.
5. Si fixes + épargne + enveloppes > revenus → réductions proposées en commençant par les plus grosses catégories variables.
6. **Reste à vivre** = revenus − charges fixes − épargne visée.

### 7.6 Patrimoine

- **Patrimoine net** = somme de la dernière valeur connue de chaque compte non archivé.
- Compte courant : solde issu du dernier import (ou recalculé avec les saisies manuelles).
- Épargne et investissement : dernière valeur saisie (table `snapshots`), plus les virements postérieurs à sa date. Si le compte a un rendement (APY), l'app crée une ligne de revenu « Intérêts » (catégorie Intérêts, `created_by = system`) par jour (au plus), du lendemain de cette date jusqu'à la veille : solde de la veille × ((1 + APY)^(1/365) − 1), capitalisé ; les fractions de centime sont cumulées et une ligne est créée dès que le cumul atteint un centime (tous les quelques jours pour un petit solde, comme Revolut). Ces lignes sont recalculées au démarrage, après chaque modification de la base et à chaque changement de jour ; elles ne se modifient pas à la main, ne passent pas par le journal d'annulation, n'apparaissent que sur leur compte (pas dans la liste globale ni les opérations récentes) et comptent dans les revenus du mois. Les comptes suivis par relevé bancaire n'en ont pas (leurs vrais intérêts sont dans le relevé). La courbe avant cette date est reconstituée à partir des virements (intérêts non connus). Sans valeur saisie, le compte n'entre pas dans le patrimoine (« épargne à renseigner »).
- Plus-value estimée = valeur − apports nets.

### 7.7 Repères de vérification (novembre 2026)

| Indicateur | Valeur attendue |
|---|---|
| Transactions importées | 51 |
| dont transferts internes | 20 (16 arrondis + Robo + Pro + 2 retraits du Fonds monétaire) |
| dont dépenses / revenus | 28 / 3 |
| Solde d'ouverture / clôture | 351,76 € / 730,18 € |
| Ruptures de solde | 0 |
| Revenus réels | 1 272,30 € (et non 1 522,30 €) |
| Dépenses réelles | 1 021,47 € (et non 1 143,88 €) |
| Réimport du même fichier | 0 ligne ajoutée |

---

## 8. Intégration Claude (MCP)

### 8.1 Principe

```
App Claude (Mac) ⇄ serveur MCP RevoTrack (local, stdio) ⇄ revotrack.db ⇄ app RevoTrack
```

- L'app Claude lance elle-même le serveur MCP. Il utilise **le même code métier** (`packages/core`) et **la même base** que l'app, donc il fonctionne aussi quand RevoTrack est fermée.
- Le serveur est livré dans l'app (`RevoTrack.app/Contents/Resources/mcp/`) et lancé avec le binaire d'Electron en mode Node (`ELECTRON_RUN_AS_NODE=1`) : pas besoin d'installer Node à part.
- L'app détecte les changements dans la base (`PRAGMA data_version`, vérifié toutes les 2 s) et rafraîchit l'écran en direct.
- Installation en développement : une entrée dans `claude_desktop_config.json`. Plus tard : extension installable en un clic.
- Aucune clé API : l'utilisateur discute avec son abonnement Claude habituel.

### 8.2 Outils

**Lecture** (`readOnlyHint`)

| Outil | Rôle |
|---|---|
| `get_overview` | Soldes, patrimoine net, dépenses du mois, état du budget, alertes |
| `list_accounts` | Comptes et dernières valeurs |
| `search_transactions` | Filtres : période, compte, catégorie, texte, montant, type ; 200 résultats maximum |
| `spending_by_category` | Totaux par catégorie sur une période |
| `cashflow_by_month` | Entrées, sorties et épargne par mois |
| `balance_history` | Solde ou valeur d'un compte dans le temps |
| `list_recurring` | Récurrences et prochaines échéances |
| `get_budget` | Budget d'un mois : enveloppes, consommé, reste à vivre |
| `list_goals` | Objectifs et progression |
| `list_categories`, `list_rules` | Référentiels |
| `list_uncategorized` | Transactions à catégoriser |

**Écriture**

| Outil | Rôle | Destructif |
|---|---|---|
| `categorize_transactions` | Catégoriser jusqu'à 200 transactions, option « créer une règle » | non |
| `create_rule` / `update_rule` | Gérer les règles | non |
| `add_transaction` / `update_transaction` | Saisie et modification | non |
| `delete_transaction` | Mise à la corbeille | **oui** |
| `set_budget` / `apply_suggested_budget` | Gérer le budget d'un mois | non |
| `confirm_recurring` / `ignore_recurring` | Valider les suggestions | non |
| `create_goal` / `update_goal` | Gérer les objectifs | non |
| `record_snapshot` | Enregistrer la valeur d'un coffre | non |
| `undo_action` | Annuler une action du journal | non |

**Raccourcis (prompts MCP)** : `bilan_mensuel(mois)` · `preparer_budget(mois)` · `plan_objectif(objectif)`.

L'import de fichiers reste réservé à l'app (pas d'outil MCP en V3).

### 8.3 Garde-fous

- Les entrées des outils sont validées (Zod) ; les montants sont échangés en euros avec 2 décimales et convertis en centimes par le serveur.
- Les outils destructifs sont annotés `destructiveHint` : l'app Claude demande confirmation.
- Aucune suppression définitive possible via MCP.
- Chaque écriture est enregistrée dans `audit_log` avec `actor = claude` et peut être annulée depuis l'app.
- Claude respecte la contrainte C4 : un champ verrouillé à la main n'est modifié que si la demande le vise explicitement.
- Les réponses privilégient les totaux ; les descriptions brutes ne sont renvoyées que par `search_transactions`.

### 8.4 Confidentialité

L'app et la base restent locales. Ce que Claude lit pendant une conversation est envoyé à Anthropic, comme tout message écrit dans Claude. Le CSV ne contient ni IBAN ni adresse, ce qui limite l'exposition.

### 8.5 Plus tard (hors périmètre)

Chat intégré dans RevoTrack via l'API Claude (facturé à l'usage, avec le même serveur MCP) ; interfaces interactives dans le chat Claude si l'extension MCP correspondante est disponible.

---

## 9. Design

### 9.1 Principes

Inspiré du **langage visuel de Revolut** (application et version web), sans reprendre ses éléments de marque (logo, nom, typographie propriétaire, illustrations).

- Sombre par défaut, clair disponible, suit le système.
- Gros chiffres, peu de texte, beaucoup d'air.
- Une seule couleur d'accent. Le vert est réservé aux entrées d'argent ; les dépenses restent en couleur de texte normale (pas de rouge partout).
- Formes rondes : pastilles, avatars circulaires, cartes très arrondies.

### 9.2 Couleurs

| Rôle | Sombre | Clair |
|---|---|---|
| Fond | `#0E0F13` | `#F4F5F7` |
| Carte | `#1A1B21` | `#FFFFFF` |
| Carte surélevée, pastilles | `#1E2027` | `#ECEDF1` |
| Bordure | `#2A2C35` | `#E2E4E9` |
| Texte | `#FFFFFF` | `#0E0F13` |
| Texte secondaire | `#8B8D98` | `#6B6E7A` |
| Accent | `#4F7CFF` | `#3D6BF5` |
| Entrée d'argent | `#3DD68C` | `#12A65C` |
| Alerte | `#F5A524` | `#C98100` |
| Danger | `#FF5A5F` | `#E5383E` |

Couleurs de catégorie : une teinte douce par grande catégorie, utilisée pour les avatars (fond foncé + icône claire en sombre).

### 9.3 Typographie et formats

- **Inter**, embarquée dans l'app (pas de Google Fonts : contrainte C1), chiffres tabulaires (`font-variant-numeric: tabular-nums`).
- Tailles : solde principal 40 px · titre 20 px · texte 14 px · légende 12 px. Deux graisses : 400 et 500.
- Formats français : `1 234,56 €`, `30 nov.`, `+253,56 €` pour les entrées.

### 9.4 Composants

| Élément | Spécification |
|---|---|
| Cartes | Rayon 20 px, sans ombre en sombre |
| Boutons | Pilules (rayon complet) ; actions principales en cercles de 44 px avec libellé dessous |
| Avatars | Cercle de 36 px, initiales ou logo choisi par l'utilisateur, couleur de catégorie |
| Listes | Groupées par jour, séparateurs discrets |
| Panneau latéral | Détail et édition d'une transaction, glisse depuis la droite |
| Graphiques | Barres arrondies, mois ou élément sélectionné en accent, autres en gris |
| Animations | 150–250 ms, sortie douce ; compteur animé sur le solde |
| Fenêtre | Barre de titre masquée avec les boutons macOS intégrés |

Icônes : Lucide. Composants de base : shadcn/ui (Radix) restylés.

### 9.5 Raccourcis

`⌘K` palette de commandes · `⌘I` importer · `⌘N` nouvelle transaction · `⌘F` rechercher · `⌘Z` annuler la dernière action · `⌘1…6` changer d'écran.

---

## 10. Architecture technique

### 10.1 Stack

| Rôle | Choix | Pourquoi |
|---|---|---|
| Langage | TypeScript | Un seul langage pour l'app, le cœur et le serveur MCP |
| App Mac | Electron + electron-vite | Node intégré, partage direct du code avec le serveur MCP |
| Interface | React + Tailwind CSS + shadcn/ui | Rapide à styliser à la Revolut |
| Graphiques | Recharts | Simple, personnalisable |
| Base de données | SQLite (better-sqlite3) + Drizzle ORM | Fichier unique, rapide, typé |
| Lecture CSV | Papa Parse | Robuste |
| Validation | Zod | Partagée entre l'app et le serveur MCP |
| Serveur MCP | SDK MCP officiel (TypeScript) | Le plus abouti |
| Tests | Vitest | Rapide, simple |
| Empaquetage | electron-builder | `.app` local, sans signature |
| Gestion des paquets | npm workspaces | Le plus simple |

### 10.2 Structure du dépôt

```
revotrack/
├── SPEC.md
├── packages/
│   └── core/            # schéma, migrations, import, règles, récurrences, budget, requêtes
├── apps/
│   ├── desktop/         # Electron : main, preload, renderer (React)
│   └── mcp/             # serveur MCP, qui expose core à Claude
├── fixtures/            # CSV anonymisés pour les tests
└── .gitignore
```

### 10.3 Stockage et sauvegardes

- Base : `~/Library/Application Support/RevoTrack/revotrack.db`, mode WAL, `busy_timeout` à 5 s (l'app et le serveur MCP y accèdent en même temps).
- Sauvegarde automatique avant chaque import et une fois par jour ; les 30 dernières sont conservées dans `…/RevoTrack/backups/`.
- Export complet en CSV et JSON depuis les réglages.
- Migrations de schéma versionnées (Drizzle), appliquées au démarrage après sauvegarde.

### 10.4 Sécurité de l'app

- Electron : `contextIsolation` activé, `nodeIntegration` désactivé dans l'interface, IPC typé et limité.
- Politique de contenu stricte (`default-src 'self'`) : aucune ressource externe.
- Pas de télémétrie, pas de mise à jour automatique.
- Le chiffrement du disque est confié à FileVault ; chiffrement de la base (SQLCipher) possible plus tard.

### 10.5 Qualité

- Tests unitaires du cœur : lecture du CSV, empreintes, contrôle de solde, transferts internes, catégorisation, détection des récurrences, calcul du budget.
- Fixture : CSV de novembre 2026 **anonymisé** (noms de personnes remplacés) ; les repères du § 7.7 servent de tests d'acceptation.
- Le code métier est commenté en français, avec des explications sur les points de TypeScript non évidents.

---

## 11. Étapes

### V1 — Les fondations
- Structure du dépôt, base de données, migrations, sauvegardes.
- Import CSV complet avec aperçu, dédoublonnage, contrôle de solde, transferts internes, annulation.
- Catégorisation par règles (par défaut + utilisateur) et apprentissage.
- Écran Transactions : ajout, modification, suppression, corbeille, filtres.
- Tableau de bord et Compte courant.
- Design system sombre et clair.

**Terminé quand :** les repères du § 7.7 passent en test, le réimport n'ajoute rien, et ≥ 90 % des transactions réelles de novembre sont catégorisées automatiquement.

### V2 — Épargne et budget
- Onglet Épargne complet (total, plus-value, aires empilées) ; les écritures miroirs, la saisie de valeur et le patrimoine net sont déjà faits en V1.
- Détection des récurrences, alertes.
- Budget : proposition, enveloppes, reste à vivre.
- Objectifs.

**Terminé quand :** avec 3 mois d'historique, les abonnements connus sont détectés avec la bonne fréquence (dont Basic Fit en 4 semaines) et un budget cohérent est proposé.

### V3 — Claude
- Serveur MCP (outils, raccourcis, garde-fous, journal).
- Rafraîchissement en direct de l'app.
- Écran Assistant (connexion, journal, annulation).
- Guide d'installation dans l'app Claude.

**Terminé quand :** depuis l'app Claude, on peut demander un bilan mensuel, catégoriser les transactions en attente et ajuster un budget, voir le résultat en direct dans RevoTrack et l'annuler.

---

## 12. Questions ouvertes

1. **Épargne :** quels produits suivre exactement ? Seulement Revolut (Fonds monétaire, Robo portfolio, Pro) ou aussi des comptes ailleurs (Livret A, PEA, assurance vie) ?
2. **Valeur des coffres :** Revolut permet-il d'exporter un CSV pour le Fonds monétaire et le Robo portfolio ? Sinon, saisie mensuelle manuelle ou par Claude.
3. **Virements vers des proches :** catégorie dédiée (« Proches ») ou classement au cas par cas (voyage, remboursement…) ?
4. **Mois budgétaire :** mois calendaire (proposé) ou mois calé sur la date de versement des revenus (vers le 5) ?
5. **Historique initial :** combien de mois exporter au premier lancement ? (12 recommandés)
6. **Objectif d'épargne par défaut :** 10 % des revenus, ou un montant fixe ?
7. **Dépôt distant :** le dépôt sera-t-il publié (GitHub) ? Cela confirme le besoin d'anonymiser les fixtures.
