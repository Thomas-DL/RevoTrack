/**
 * Données par défaut insérées au premier lancement (SPEC § 7.2 et § 7.4) :
 * comptes Revolut, catégories et règles tirées de l'historique.
 * Les bases existantes reçoivent les comptes et règles ajoutés depuis (DEFAULTS_VERSION).
 */
import { eq, sql } from 'drizzle-orm';
import type { Db } from './client';
import { accounts, categories, rules, settings, type NewRule } from './schema';

type Kind = 'depense' | 'revenu' | 'transfert';

interface CategorySeed {
  name: string;
  kind: Kind;
  icon: string;
  color: string;
  children?: Omit<CategorySeed, 'kind' | 'children'>[];
}

/** `icon` = nom d'icône Lucide ; `color` = teinte de l'avatar dans l'interface. */
export const DEFAULT_CATEGORIES: CategorySeed[] = [
  { name: 'Logement', kind: 'depense', icon: 'house', color: 'orange' },
  { name: 'Courses', kind: 'depense', icon: 'shopping-cart', color: 'green' },
  { name: 'Restaurants', kind: 'depense', icon: 'utensils', color: 'pink' },
  { name: 'Carburant', kind: 'depense', icon: 'fuel', color: 'blue' },
  { name: 'Train', kind: 'depense', icon: 'train-front', color: 'blue' },
  { name: 'Transports en commun', kind: 'depense', icon: 'bus', color: 'blue' },
  {
    name: 'Abonnements',
    kind: 'depense',
    icon: 'repeat',
    color: 'violet',
    children: [
      { name: 'Streaming', icon: 'tv', color: 'violet' },
      { name: 'Logiciels', icon: 'code', color: 'violet' },
      { name: 'Téléphone et Internet', icon: 'smartphone', color: 'violet' },
    ],
  },
  { name: 'Sport', kind: 'depense', icon: 'dumbbell', color: 'teal' },
  { name: 'Soins et beauté', kind: 'depense', icon: 'scissors', color: 'pink' },
  { name: 'Santé', kind: 'depense', icon: 'heart-pulse', color: 'red' },
  { name: 'Loisirs et jeux', kind: 'depense', icon: 'gamepad-2', color: 'violet' },
  { name: 'Voyages', kind: 'depense', icon: 'plane', color: 'teal' },
  { name: 'Assurances', kind: 'depense', icon: 'shield', color: 'gray' },
  { name: 'Frais bancaires', kind: 'depense', icon: 'landmark', color: 'gray' },
  { name: 'Proches', kind: 'depense', icon: 'users', color: 'orange' },
  { name: 'Achats', kind: 'depense', icon: 'shopping-bag', color: 'yellow' },
  { name: 'Cadeaux', kind: 'depense', icon: 'gift', color: 'pink' },
  { name: 'Divers', kind: 'depense', icon: 'circle-dashed', color: 'gray' },
  { name: 'Salaire', kind: 'revenu', icon: 'briefcase', color: 'green' },
  { name: 'Allocations', kind: 'revenu', icon: 'hand-coins', color: 'green' },
  { name: 'Ventes', kind: 'revenu', icon: 'tag', color: 'green' },
  { name: 'Remboursements', kind: 'revenu', icon: 'rotate-ccw', color: 'green' },
  { name: 'Intérêts', kind: 'revenu', icon: 'percent', color: 'green' },
  { name: 'Autres revenus', kind: 'revenu', icon: 'plus', color: 'green' },
  { name: 'Transfert interne', kind: 'transfert', icon: 'arrow-left-right', color: 'gray' },
];

/**
 * Version des données par défaut. À incrémenter quand on ajoute des comptes ou
 * des règles : les bases existantes reçoivent alors ce qui leur manque.
 */
export const DEFAULTS_VERSION = 3;

const DEFAULT_ACCOUNTS = [
  { name: 'Compte courant', type: 'courant', importProduct: 'Valeur actuelle', color: 'blue', icon: 'wallet' },
  { name: 'Fonds monétaire', type: 'epargne', importProduct: null, color: 'blue', icon: 'piggy-bank' },
  { name: 'Robo portfolio', type: 'investissement', importProduct: null, color: 'green', icon: 'chart-line' },
  { name: 'Pro', type: 'pro', importProduct: null, color: 'orange', icon: 'briefcase' },
  { name: 'Pockets', type: 'epargne', importProduct: null, color: 'teal', icon: 'piggy-bank' },
  { name: 'Crypto', type: 'investissement', importProduct: null, color: 'yellow', icon: 'chart-line' },
] as const;

/**
 * Règles de transferts internes : [champ, correspondance, motif, compte lié].
 * Compte lié null : mouvement interne sans compte suivi (aucune écriture miroir).
 */
const TRANSFER_RULES: [NewRule['field'], NewRule['match'], string, string | null][] = [
  ['description', 'starts_with', 'À EUR Fonds monétaires flexibles', 'Fonds monétaire'],
  ['description', 'starts_with', 'À partir de EUR Fonds monétaires flexibles', 'Fonds monétaire'],
  ['description', 'starts_with', 'To Fonds monétaires flexibles', 'Fonds monétaire'],
  ['description', 'starts_with', 'From Fonds monétaires flexibles', 'Fonds monétaire'],
  ['description', 'starts_with', 'To EUR Pro', 'Pro'],
  ['description', 'starts_with', 'To Robo portfolio', 'Robo portfolio'],
  ['description', 'starts_with', 'Sur la Pocket', 'Pockets'],
  ['description', 'starts_with', 'Retrait depuis une Pocket', 'Pockets'],
  ['description', 'starts_with', 'Savings Vault', 'Pockets'],
  ['description', 'starts_with', 'Petite monnaie de RevPoints', 'Pockets'],
  ['description', 'contains', 'Revolut Digital Assets', 'Crypto'],
  ['description', 'starts_with', 'Balance migration', null],
  ['description', 'starts_with', 'To EUR Personal', null],
];

type CategoryRule = [NewRule['field'], NewRule['match'], string, string, number];

/** Règles de catégorisation : [champ, correspondance, motif, catégorie, priorité]. */
const CATEGORY_RULES: CategoryRule[] = [
  // Tirées de l'historique (SPEC § 7.4).
  ['description', 'contains', 'Station-service', 'Carburant', 20],
  ['merchant', 'contains', 'TotalEnergies', 'Carburant', 10],
  ['merchant', 'contains', 'Intermarché', 'Courses', 10],
  ['merchant', 'contains', 'o2switch', 'Logiciels', 10],
  ['merchant', 'equals', 'Claude', 'Logiciels', 10],
  ['merchant', 'contains', 'SNCF', 'Train', 10],
  ['merchant', 'contains', 'Île-de-France Mobilités', 'Transports en commun', 10],
  ['merchant', 'contains', 'Basic Fit', 'Sport', 10],
  ['merchant', 'contains', 'LOLIVIER ASSURANCE', 'Assurances', 10],
  ['merchant', 'contains', 'Agence Immobilière', 'Logement', 10],
  ['merchant', 'equals', 'Axel Hair', 'Soins et beauté', 10],
  ['merchant', 'equals', 'Sushi Zhang', 'Restaurants', 10],
  ['merchant', 'equals', 'Les Tontons Burg', 'Restaurants', 10],
  ['merchant', 'equals', 'Danstakuisine', 'Restaurants', 10],
  ['merchant', 'equals', 'Spotify', 'Streaming', 10],
  ['merchant', 'equals', 'Apple', 'Abonnements', 10],
  ['merchant', 'starts_with', 'Orange', 'Téléphone et Internet', 10],
  ['merchant', 'equals', 'Steam', 'Loisirs et jeux', 10],
  ['merchant', 'equals', 'Photomaton', 'Divers', 10],
  ['description', 'equals', "Frais d'abonnement Premium", 'Frais bancaires', 10],
  ['merchant', 'contains', 'FRANCE TRAVAIL', 'Allocations', 10],
  ['merchant', 'contains', 'EURO SYNERGIE', 'Salaire', 10],
  ['merchant', 'contains', 'MANGOPAY', 'Ventes', 10],
  // Grandes enseignes (version 2).
  ...brands('Courses', ['E.Leclerc', '^Leclerc', 'Carrefour', 'Lidl', '=Aldi', 'Auchan', 'Franprix', 'Monoprix', '^Picard', '^Casino', '=Netto', 'Leader Price', 'Grand Frais', 'Biocoop', '7-Eleven', 'Super U', 'Hyper U']),
  ...brands('Carburant', ['Petro-Est', 'Petro Est', '^Esso', '=Avia', '^Shell', '=BP'], 20),
  ...brands('Restaurants', ["McDonald's", 'Burger King', 'KFC', 'Uber Eats', 'Deliveroo', "Domino's", 'Subway', 'Starbucks', 'Five Guys', 'Pizza Hut', "O'Tacos", '=Quick', 'La Mie Câline', 'Brioche Dorée']),
  ...brands('Transports en commun', ['^Uber', '=Bolt', 'RATP', '=Lime']),
  ...brands('Train', ['Trainline', 'Ouigo', 'Eurostar']),
  ...brands('Achats', ['Amazon', 'AliExpress', 'Shein', 'Temu', 'Zalando', 'Decathlon', 'Uniqlo', 'Fnac', 'Darty', 'Boulanger', 'Ikea', '=Action', 'Centrakor', 'Leroy Merlin', 'Castorama', 'Mr. Bricolage', 'Cdiscount', 'Vinted', 'Primark', 'Kiabi', 'H&M', '^Zara']),
  ...brands('Streaming', ['Netflix', 'Crunchyroll', 'Disney Plus', 'Disney+', 'YouTube', 'Deezer', 'Prime Video', 'Canal+', 'Twitch', 'Patreon']),
  ...brands('Logiciels', ['Adobe', 'OpenAI', 'ChatGPT', 'Midjourney', 'Microsoft', 'Google', 'GitHub', 'Notion', 'Dropbox', 'Figma', 'Canva', 'Railway', 'Anthropic', 'BisectHosting']),
  ...brands('Téléphone et Internet', ['SFR', 'Bouygues', 'Sosh', 'Free Mobile', 'Free Telecom']),
  ...brands('Loisirs et jeux', ['Instant Gaming', 'instant-gaming', 'G2A', 'Microsoft Store', 'PlayStation', 'Nintendo', 'Epic Games', 'Ankama', 'Wakfu', 'Riot Games', 'Blizzard', 'Pathé', '^UGC', 'Gaumont', '^CGR', 'Europa-Park', 'Disneyland', 'Bowling', 'Karting']),
  ...brands('Voyages', ['Airbnb', 'Booking.com', 'GetYourGuide', 'Hotels.com', 'Expedia', 'Ryanair', 'easyJet', 'Air France', 'Vueling', 'Transavia', 'FlixBus']),
  ...brands('Sport', ['Fitness Park', 'Nutrimuscle', 'MyProtein', 'Futsal', 'UrbanSoccer']),
  ...brands('Soins et beauté', ['Yves Rocher', 'Sephora', 'Nocibé', 'Marionnaud']),
  ...brands('Santé', ['Pharmacie', 'Doctolib']),
  ...brands('Salaire', ['ADEQUAT', 'ADECCO', 'QAPA', 'STAFFING', 'Manpower', 'Randstad']),
  ...brands('Remboursements', ['cashback', '^Reward for'], 20),
  ['description', 'starts_with', "Frais de l'abonnement", 'Frais bancaires', 10],
  ['description', 'starts_with', "Frais d'abonnement", 'Frais bancaires', 10],
  ['type', 'equals', 'DAB', 'Divers', 5],
];

/** Motifs « contient » par défaut ; préfixe `=` : égal, `^` : commence par (évite « espresso » pour Esso). */
function brands(category: string, names: string[], priority = 10): CategoryRule[] {
  return names.map((name) => {
    if (name.startsWith('=')) return ['merchant', 'equals', name.slice(1), category, priority];
    if (name.startsWith('^')) return ['merchant', 'starts_with', name.slice(1), category, priority];
    return ['merchant', 'contains', name, category, priority];
  });
}

/** Insère les données par défaut au premier lancement, puis complète les bases plus anciennes. */
export function seedDefaults(db: Db): void {
  const stored = db.select().from(settings).where(eq(settings.key, 'defaults_version')).get();
  const isNew = db.select({ id: accounts.id }).from(accounts).limit(1).all().length === 0;
  // Bases créées avant le suivi de version : elles ont la version 1.
  const version = isNew ? 0 : Number(stored?.value ?? 1);
  if (version >= DEFAULTS_VERSION) return;

  db.transaction((tx) => {
    if (isNew) {
      let order = 0;
      for (const c of DEFAULT_CATEGORIES) {
        const row = tx
          .insert(categories)
          .values({ name: c.name, kind: c.kind, icon: c.icon, color: c.color, sortOrder: order++ })
          .returning({ id: categories.id })
          .get();
        for (const child of c.children ?? []) {
          tx.insert(categories).values({ ...child, kind: c.kind, parentId: row.id, sortOrder: order++ }).run();
        }
      }
      tx.insert(settings).values({ key: 'savings_target_percent', value: '10' }).run();
    } else if (version < 3) {
      // Version 3 : catégorie de revenu « Intérêts » (lignes d'intérêts estimés).
      const exists = tx.select({ id: categories.id }).from(categories).where(eq(categories.name, 'Intérêts')).get();
      if (!exists) {
        const maxOrder = tx.select({ m: sql<number>`coalesce(max(${categories.sortOrder}), 0)` }).from(categories).get()!.m;
        tx.insert(categories).values({ name: 'Intérêts', kind: 'revenu', icon: 'percent', color: 'green', sortOrder: maxOrder + 1 }).run();
      }
    }

    // Comptes et règles manquants (repérés par nom ou par motif).
    const accountIds = new Map(tx.select().from(accounts).all().map((a) => [a.name, a.id]));
    for (const a of DEFAULT_ACCOUNTS) {
      if (accountIds.has(a.name)) continue;
      const row = tx.insert(accounts).values({ ...a }).returning({ id: accounts.id }).get();
      accountIds.set(a.name, row.id);
    }
    const categoryIds = new Map(tx.select().from(categories).all().map((c) => [c.name, c.id]));
    const existing = new Set(tx.select().from(rules).all().map((r) => `${r.field}|${r.match}|${r.pattern.toLowerCase()}`));
    const missing = (field: string, match: string, pattern: string) => !existing.has(`${field}|${match}|${pattern.toLowerCase()}`);

    for (const [field, match, pattern, accountName] of TRANSFER_RULES) {
      const accountId = accountName ? accountIds.get(accountName) : null;
      if (!missing(field, match, pattern) || accountId === undefined) continue;
      tx.insert(rules)
        .values({
          field,
          match,
          pattern,
          kindOverride: 'transfert_interne',
          transferAccountId: accountId,
          categoryId: categoryIds.get('Transfert interne') ?? null,
          priority: 50,
          source: 'default',
        })
        .run();
    }
    for (const [field, match, pattern, categoryName, priority] of CATEGORY_RULES) {
      const categoryId = categoryIds.get(categoryName);
      if (!missing(field, match, pattern) || categoryId == null) continue;
      tx.insert(rules).values({ field, match, pattern, categoryId, priority, source: 'default' }).run();
    }

    tx.insert(settings)
      .values({ key: 'defaults_version', value: String(DEFAULTS_VERSION) })
      .onConflictDoUpdate({ target: settings.key, set: { value: String(DEFAULTS_VERSION) } })
      .run();
  });
}

/** Identifiant d'une catégorie par son nom (utile pour les tests). */
export function categoryIdByName(db: Db, name: string): number | undefined {
  return db.select({ id: categories.id }).from(categories).where(eq(categories.name, name)).get()?.id;
}
