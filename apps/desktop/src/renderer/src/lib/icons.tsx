/**
 * Icônes des catégories et des comptes, choisies par leur nom (stocké en base).
 * Seules les icônes listées ici sont incluses dans l'app. Pour en ajouter une :
 * l'importer depuis lucide-react et la placer dans le bon groupe.
 */
import {
  Activity, Apple, ArrowLeftRight, Baby, Banknote, Bath, BedDouble, Beer, Bell, Bike, Bitcoin, Book, BookOpen, Bone, Brain,
  Briefcase, Building, Building2, Bus, CakeSlice, Calendar, Camera, Car, CarFront, CarTaxiFront, Caravan, Cat, ChartLine,
  Church, Cigarette, Circle, CircleDashed, CircleParking, Clapperboard, Cloud, Code, Coffee, Cog, Coins, Cookie, CreditCard,
  Croissant, Cross, Dices, Dog, Droplet, Drill, Dumbbell, FileText, Film, Fish, Flame, Flower2, Footprints, Fuel, Gamepad2,
  Gauge, Gem, Gift, Glasses, GraduationCap, Hammer, HandCoins, HandHeart, Handshake, Headphones, Heart, HeartPulse, Hospital,
  Hotel, House, IceCreamCone, KeyRound, Lamp, Landmark, Laptop, Leaf, Library, Luggage, Mail, Map, MapPin, Martini, Monitor, Motorbike,
  Mountain, Music, Newspaper, Package, PaintRoller, Palette, Palmtree, PawPrint, Percent, Phone, PiggyBank, Pill, Pizza, Plane,
  PlaneTakeoff, Plug, Plus, Popcorn, Printer, Puzzle, Receipt, Recycle, Repeat, RotateCcw, Router, Sailboat, Salad, Sandwich,
  Scale, School, Scissors, Server, Shield, ShieldCheck, Ship, Shirt, ShoppingBag, ShoppingBasket, ShoppingCart, Smartphone,
  Smile, Sofa, Soup, Sparkles, Sprout, Stethoscope, Store, Syringe, Tag, Tent, Theater, Ticket, TrainFront, TramFront,
  TreePine, TrendingUp, Trophy, Truck, Tv, Umbrella, User, Users, Utensils, UtensilsCrossed, Volleyball, Vote, Wallet, Watch,
  Waves, Wifi, Wine, Wrench, Zap, type LucideIcon,
} from 'lucide-react';

export interface IconGroup {
  label: string;
  icons: [name: string, icon: LucideIcon][];
}

export const ICON_GROUPS: IconGroup[] = [
  {
    label: 'Véhicule et transports',
    icons: [
      ['car', Car], ['car-front', CarFront], ['wrench', Wrench], ['cog', Cog], ['gauge', Gauge], ['fuel', Fuel],
      ['circle-parking', CircleParking], ['key-round', KeyRound], ['motorbike', Motorbike], ['bike', Bike], ['truck', Truck],
      ['caravan', Caravan], ['car-taxi-front', CarTaxiFront], ['bus', Bus], ['train-front', TrainFront], ['tram-front', TramFront],
    ],
  },
  {
    label: 'Logement et énergie',
    icons: [
      ['house', House], ['building', Building], ['building-2', Building2], ['sofa', Sofa], ['lamp', Lamp], ['bed-double', BedDouble],
      ['hammer', Hammer], ['drill', Drill], ['paint-roller', PaintRoller], ['plug', Plug], ['zap', Zap], ['flame', Flame],
      ['droplet', Droplet], ['wifi', Wifi], ['router', Router], ['recycle', Recycle],
    ],
  },
  {
    label: 'Courses et repas',
    icons: [
      ['shopping-cart', ShoppingCart], ['shopping-basket', ShoppingBasket], ['store', Store], ['apple', Apple], ['utensils', Utensils],
      ['utensils-crossed', UtensilsCrossed], ['pizza', Pizza], ['sandwich', Sandwich], ['salad', Salad], ['soup', Soup],
      ['croissant', Croissant], ['cake-slice', CakeSlice], ['cookie', Cookie], ['ice-cream-cone', IceCreamCone], ['coffee', Coffee],
      ['beer', Beer], ['wine', Wine], ['martini', Martini],
    ],
  },
  {
    label: 'Achats',
    icons: [
      ['shopping-bag', ShoppingBag], ['shirt', Shirt], ['footprints', Footprints], ['gem', Gem], ['watch', Watch], ['glasses', Glasses],
      ['package', Package], ['gift', Gift], ['tag', Tag], ['laptop', Laptop], ['monitor', Monitor], ['smartphone', Smartphone],
      ['headphones', Headphones], ['camera', Camera], ['printer', Printer],
    ],
  },
  {
    label: 'Abonnements et services',
    icons: [
      ['repeat', Repeat], ['tv', Tv], ['music', Music], ['code', Code], ['cloud', Cloud], ['server', Server], ['phone', Phone],
      ['newspaper', Newspaper], ['mail', Mail], ['calendar', Calendar], ['bell', Bell],
    ],
  },
  {
    label: 'Santé et bien-être',
    icons: [
      ['heart-pulse', HeartPulse], ['pill', Pill], ['stethoscope', Stethoscope], ['syringe', Syringe], ['hospital', Hospital],
      ['cross', Cross], ['activity', Activity], ['brain', Brain], ['smile', Smile], ['scissors', Scissors], ['sparkles', Sparkles],
      ['bath', Bath], ['cigarette', Cigarette],
    ],
  },
  {
    label: 'Sport et loisirs',
    icons: [
      ['dumbbell', Dumbbell], ['trophy', Trophy], ['volleyball', Volleyball], ['waves', Waves], ['mountain', Mountain],
      ['gamepad-2', Gamepad2], ['dices', Dices], ['puzzle', Puzzle], ['film', Film], ['clapperboard', Clapperboard],
      ['popcorn', Popcorn], ['ticket', Ticket], ['theater', Theater], ['palette', Palette],
    ],
  },
  {
    label: 'Voyages',
    icons: [
      ['plane', Plane], ['plane-takeoff', PlaneTakeoff], ['luggage', Luggage], ['hotel', Hotel], ['map', Map], ['map-pin', MapPin],
      ['tent', Tent], ['palmtree', Palmtree], ['ship', Ship], ['sailboat', Sailboat],
    ],
  },
  {
    label: 'Famille, études, animaux',
    icons: [
      ['users', Users], ['user', User], ['baby', Baby], ['heart', Heart], ['hand-heart', HandHeart], ['graduation-cap', GraduationCap],
      ['school', School], ['book', Book], ['book-open', BookOpen], ['library', Library], ['dog', Dog], ['cat', Cat],
      ['paw-print', PawPrint], ['bone', Bone], ['fish', Fish], ['leaf', Leaf], ['flower-2', Flower2], ['sprout', Sprout],
      ['tree-pine', TreePine], ['church', Church], ['vote', Vote],
    ],
  },
  {
    label: 'Argent et administratif',
    icons: [
      ['wallet', Wallet], ['piggy-bank', PiggyBank], ['landmark', Landmark], ['credit-card', CreditCard], ['banknote', Banknote],
      ['coins', Coins], ['hand-coins', HandCoins], ['handshake', Handshake], ['briefcase', Briefcase], ['receipt', Receipt],
      ['file-text', FileText], ['scale', Scale], ['shield', Shield], ['shield-check', ShieldCheck], ['umbrella', Umbrella],
      ['chart-line', ChartLine], ['trending-up', TrendingUp], ['bitcoin', Bitcoin], ['percent', Percent],
    ],
  },
  {
    label: 'Autres',
    icons: [
      ['arrow-left-right', ArrowLeftRight], ['rotate-ccw', RotateCcw], ['plus', Plus], ['circle', Circle], ['circle-dashed', CircleDashed],
    ],
  },
];

export const ICONS: Record<string, LucideIcon> = Object.fromEntries(ICON_GROUPS.flatMap((g) => g.icons));

export const TINTS = ['blue', 'green', 'orange', 'pink', 'violet', 'teal', 'yellow', 'red', 'gray'] as const;

export function iconFor(name: string | null | undefined): LucideIcon | null {
  return name ? (ICONS[name] ?? null) : null;
}

/** Couleurs de fond et d'icône d'une teinte, adaptées au thème. */
export function tint(color: string | null | undefined): { background: string; color: string } {
  const c = color && (TINTS as readonly string[]).includes(color) ? color : 'gray';
  return { background: `var(--tint-${c}-bg)`, color: `var(--tint-${c}-fg)` };
}
