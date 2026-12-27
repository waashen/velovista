import type {
  ApparelCatalogItem,
  BikeCatalogItem,
  RiderLoadout,
  RiderPostureMode,
  RiderStyleProfile,
  WheelsetCatalogItem,
} from '../types/ride';
import { clamp } from '../utils/math';
import { DEFAULT_RIDER_STYLE_ID, resolveRiderStyle } from './riderStyles';

/**
 * Data-driven starter Garage catalog.
 * Append new entries here to release additional bikes, wheelsets, or kits later.
 */
export const BIKE_CATALOG: BikeCatalogItem[] = [
  {
    id: 'colnago-y1rs',
    name: 'Colnago Y1Rs WC',
    tagline: 'Pogačar pro spec · CC.Y1 gullwing bar, DEFY dual-Y seatpost & WC rainbow stripes.',
    badge: '6.8 kg · WorldTour',
    frameStyle: 'y1rs',
    primaryHex: 0xf8fafc,
    secondaryHex: 0x111827,
    accentHex: 0xef4444,
    metalness: 0.25,
    roughness: 0.18,
    rainbowStripes: true,
    weightKg: 6.8,
    cdaDelta: -0.025,
  },
  {
    id: 'velo-sl8',
    name: 'Velo S-Aero SL8',
    tagline: 'Dropped seatstays and sculpted Kamm-tail carbon aero tubes.',
    badge: '7.2 kg · Aero',
    frameStyle: 'aero',
    primaryHex: 0x1e293b,
    accentHex: 0x38bdf8,
    metalness: 0.65,
    roughness: 0.24,
    weightKg: 7.2,
    cdaDelta: -0.015,
  },
  {
    id: 'alpe-sl',
    name: 'Alpe Ultralight Climber',
    tagline: 'Classic high seatstays and featherweight slender round tubing.',
    badge: '6.5 kg · Climb',
    frameStyle: 'climber',
    primaryHex: 0xf1f5f9,
    accentHex: 0xef4444,
    metalness: 0.22,
    roughness: 0.26,
    weightKg: 6.5,
    cdaDelta: 0.005,
  },
  {
    id: 'cyber-z1',
    name: 'Concept Z1 Neon',
    tagline: 'Stealth obsidian monocoque with luminous electric-cyan frame rails.',
    badge: 'Concept · Glow',
    frameStyle: 'tron',
    primaryHex: 0x090d16,
    accentHex: 0x22d3ee,
    metalness: 0.8,
    roughness: 0.16,
    emissiveIntensity: 1.35,
    weightKg: 7.4,
    cdaDelta: -0.032,
  },
];

export const WHEELSET_CATALOG: WheelsetCatalogItem[] = [
  {
    id: 'enve-ses-45',
    name: 'ENVE SES 4.5 Pro',
    tagline: 'Staggered 50/56mm hookless aero carbon rims with crisp white pro decals.',
    badge: '50/56mm · SES',
    wheelStyle: 'ses45',
    rimHex: 0x141923,
    decalHex: 0xf8fafc,
    spokeHex: 0xcbd5e1,
    emissiveIntensity: 0.12,
    tireVariant: 'tan',
    weightKg: 1.45,
    cdaDelta: -0.012,
    crr: 0.0036,
  },
  {
    id: 'aero-60',
    name: 'Z-Aero 60mm Carbon',
    tagline: 'Deep-section all-rounder with bold dual 60° rim graphics.',
    badge: '60mm Deep',
    wheelStyle: 'deep60',
    rimHex: 0x111827,
    decalHex: 0x38bdf8,
    spokeHex: 0x94a3b8,
    emissiveIntensity: 0.35,
    tireVariant: 'black',
    weightKg: 1.58,
    cdaDelta: -0.016,
    crr: 0.0038,
  },
  {
    id: 'climb-32-tan',
    name: 'Alpe 32mm Tan-Wall',
    tagline: 'Shallow climbing rims wrapped in classic cotton tan-wall rubber.',
    badge: '32mm · Tan Wall',
    wheelStyle: 'shallow32',
    rimHex: 0x1e293b,
    decalHex: 0xfbbf24,
    spokeHex: 0xe2e8f0,
    emissiveIntensity: 0.15,
    tireVariant: 'tan',
    weightKg: 1.24,
    cdaDelta: 0.0,
    crr: 0.0035,
  },
  {
    id: 'pulse-trispoke',
    name: 'Pulse Tri-Spoke Neon',
    tagline: 'Three-blade carbon aero mag wheel with glowing rim accents.',
    badge: 'Tri-Spoke',
    wheelStyle: 'trispoke',
    rimHex: 0x0f172a,
    decalHex: 0x22d3ee,
    spokeHex: 0x1e293b,
    emissiveIntensity: 1.5,
    tireVariant: 'black',
    weightKg: 1.65,
    cdaDelta: -0.022,
    crr: 0.0039,
  },
];

export const APPAREL_CATALOG: ApparelCatalogItem[] = [
  {
    id: 'pro-raglan-navy',
    name: 'Aero Pro Navy & Orange',
    tagline: 'Navy raglan jersey with white gussets, orange shoulders, chevron shorts & matte helmet.',
    badge: 'Pro Raglan',
    jerseyHex: 0x1b3764,
    stripeHex: 0xe8772e,
    gussetHex: 0xeef2f6,
    bibHex: 0x183159,
    helmetHex: 0x232730,
    sockHex: 0xf8fafc,
    shoeHex: 0xf8fafc,
    visorHex: 0x18202a,
  },
  {
    id: 'alpecin-classics',
    name: 'Alpecin Classics Kit',
    tagline: 'Deep denim-navy classics jersey with crimson & white chest bands, black bibs & white aero helmet.',
    badge: 'Classics',
    jerseyHex: 0x1b3152,
    stripeHex: 0xd62839,
    gussetHex: 0xf4f6fa,
    bibHex: 0x11151e,
    helmetHex: 0xf7f9fc,
    sockHex: 0xf4f6fa,
    shoeHex: 0xf6f8fc,
    visorHex: 0xe05224,
  },
  {
    id: 'wc-rainbow',
    name: 'World Champion Rainbow',
    tagline: 'Crisp white pro jersey wrapped in the 5-color UCI World Champion chest bands.',
    badge: 'WC · Rainbow',
    jerseyHex: 0xf8fafc,
    stripeHex: 0x0066cc,
    bibHex: 0x0f172a,
    helmetHex: 0xf8fafc,
    sockHex: 0xf8fafc,
    shoeHex: 0xffffff,
    visorHex: 0xfacc15,
    rainbowBands: true,
  },
  {
    id: 'sunset-factory',
    name: 'Sunset Factory Kit',
    tagline: 'High-vis blaze orange pro jersey paired with crisp white aero accents.',
    badge: 'Pro Team',
    jerseyHex: 0xf97316,
    stripeHex: 0x1e293b,
    gussetHex: 0xf8fafc,
    bibHex: 0x111827,
    helmetHex: 0xf8fafc,
    sockHex: 0xf8fafc,
    shoeHex: 0xf1f5f9,
    visorHex: 0x090e1a,
  },
  {
    id: 'midnight-stealth',
    name: 'Midnight Stealth Kit',
    tagline: 'Matte dark navy-slate kit punched up with electric lime & emerald visor.',
    badge: 'Stealth',
    jerseyHex: 0x0f172a,
    stripeHex: 0xa3e635,
    gussetHex: 0x1e293b,
    bibHex: 0x090d16,
    helmetHex: 0x1e293b,
    sockHex: 0x111827,
    shoeHex: 0x1e293b,
    visorHex: 0x10b981,
  },
  {
    id: 'kyoto-blossom',
    name: 'Sakura Climb Kit',
    tagline: 'Crisp rose-pink climber jersey with pearl socks and deep plum bibs.',
    badge: 'Edition',
    jerseyHex: 0xf43f5e,
    stripeHex: 0xffe4e6,
    gussetHex: 0xffffff,
    bibHex: 0x3b0764,
    helmetHex: 0xf8fafc,
    sockHex: 0xffe4e6,
    shoeHex: 0xf8fafc,
    visorHex: 0x38bdf8,
  },
];

export const DEFAULT_LOADOUT: RiderLoadout = {
  bikeId: 'velo-sl8',
  wheelsetId: 'aero-60',
  apparelId: 'pro-raglan-navy',
  styleId: DEFAULT_RIDER_STYLE_ID,
};

export function resolveLoadout(loadout: RiderLoadout): {
  bike: BikeCatalogItem;
  wheelset: WheelsetCatalogItem;
  apparel: ApparelCatalogItem;
  style: RiderStyleProfile;
} {
  const bike = BIKE_CATALOG.find((b) => b.id === loadout.bikeId) ?? BIKE_CATALOG[0];
  const wheelset =
    WHEELSET_CATALOG.find((w) => w.id === loadout.wheelsetId) ?? WHEELSET_CATALOG[0];
  const apparel =
    APPAREL_CATALOG.find((a) => a.id === loadout.apparelId) ?? APPAREL_CATALOG[0];
  const style = resolveRiderStyle(loadout.styleId);
  return { bike, wheelset, apparel, style };
}

export function resolveLoadoutPhysics(loadout: RiderLoadout): {
  bikeWeightKg: number;
  baseCda: number;
  crr: number;
  postureCdaOverrides?: Partial<Record<RiderPostureMode, number>>;
} {
  const { bike, wheelset, style } = resolveLoadout(loadout);
  return {
    bikeWeightKg: Math.round((bike.weightKg + (wheelset.weightKg - 1.45)) * 100) / 100,
    baseCda: clamp((0.32 + bike.cdaDelta + wheelset.cdaDelta) * style.cdaModifier, 0.18, 0.42),
    crr: wheelset.crr,
    postureCdaOverrides: style.postureCdaOverrides,
  };
}
