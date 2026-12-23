import { clamp, hexToRgb, mixHex } from './core.ts';

/**
 * Master palette. Every ramp has five tones (1 = deepest shade, 5 = highlight) plus tone 0, an "ink"
 * tone derived from tone 1 and used for outlines of that material. Shipped pixels only ever use these
 * colors; verify.ts rejects anything else.
 *
 * Anchors to the existing look: warm dark outline (#241c15 family), gold #f2c14e, grass #6fa653/#669c4c,
 * water #2c6f8e, stone #a89c88, wood #6e472b, teal tech #4db38b/#66e0d4, red #d9564e.
 */
const BASE = {
  grass: ['#2e5a2c', '#3e7a32', '#5b9f40', '#7cc04f', '#a6dd6c'],
  grassLocked: ['#243528', '#324a38', '#455f4a', '#587a5e', '#6f9374'],
  foliage: ['#1f4228', '#2c5e30', '#3f8038', '#5aa346', '#84c85a'],
  pine: ['#14332c', '#1e4d40', '#2b6b55', '#40906f', '#66b88e'],
  leafWarm: ['#7a2e1c', '#a8461f', '#d4682a', '#ec9238', '#f7c05a'],
  blossom: ['#8a3a5a', '#bf5a7c', '#e07f9c', '#f2a8bd', '#fbd3de'],
  dirt: ['#3b2a1c', '#59402a', '#7d5a3a', '#a07a4e', '#c29c6a'],
  sand: ['#a68a58', '#c4a76f', '#dcc38b', '#ecd9a8', '#f7eccb'],
  stone: ['#5a5348', '#7a7264', '#a09684', '#c4baa6', '#e2dac8'],
  cobble: ['#4a443c', '#6a6256', '#8b8272', '#ada18c', '#cdc2ab'],
  water: ['#1b4a68', '#28698a', '#3b8cae', '#5fb2d0', '#98d9ea'],
  foam: ['#8fb7c4', '#b8d8e0', '#d8eef2', '#eaf8fa', '#ffffff'],
  wood: ['#3b2514', '#59371c', '#7a5030', '#9d6e44', '#c28f5c'],
  bark: ['#4a4038', '#6e6258', '#968a7e', '#c0b8aa', '#e6e0d4'],
  plaster: ['#8c7d68', '#b3a386', '#d9ccb2', '#ece3cf', '#faf5e6'],
  brick: ['#5a2a24', '#7e3a2e', '#a54c3a', '#c76650', '#e08868'],
  roofTerra: ['#6b2c22', '#923a2b', '#b84d36', '#d9684a', '#ee8a68'],
  roofSlate: ['#2a3a4c', '#3b5268', '#52708a', '#7195ae', '#9bbbd0'],
  roofGreen: ['#2d4a3e', '#3e6655', '#528a70', '#6fae8e', '#98d0b0'],
  roofGold: ['#7a5a1e', '#a67c2c', '#d09f3c', '#e8c05a', '#f6dc8e'],
  glass: ['#15323f', '#1f5568', '#2e83a0', '#5cc5d8', '#a8ecf0'],
  glow: ['#8a5a1c', '#c48a2a', '#f2c14e', '#ffd978', '#ffe49e'],
  metal: ['#2a3139', '#3f4a55', '#5e6c7a', '#8497a8', '#b6c6d4'],
  concrete: ['#6c7a86', '#8d9ba6', '#b2bec6', '#d4dde2', '#eef3f5'],
  solar: ['#122a52', '#1c3f7a', '#2a5aa6', '#4a82cf', '#86b4ec'],
  gold: ['#6e4a12', '#a77a1e', '#d9a22c', '#f2c14e', '#ffe49e'],
  neon: ['#1c5a56', '#2f8f84', '#4db38b', '#66e0d4', '#c4fff4'],
  red: ['#6b2420', '#963630', '#c04440', '#d9564e', '#ee8a82'],
  purple: ['#4a3470', '#6a4a9a', '#8e6bbf', '#b094d8', '#d6c4ee'],
  /** Translucent contact/cast shadow. All tones identical; alpha is applied at export. */
  shadow: ['#16202e', '#16202e', '#16202e', '#16202e', '#16202e'],
} as const;

export type RampName = keyof typeof BASE;
export const RAMP_NAMES = Object.keys(BASE) as RampName[];
export const SHADOW_ALPHA = 84;

const RAMP_ID = Object.fromEntries(RAMP_NAMES.map((n, i) => [n, i])) as Record<RampName, number>;

export const RAMP_TONES: string[][] = RAMP_NAMES.map((n) => {
  const base = BASE[n];
  return [mixHex(base[0], '#1a120d', 0.6), ...base];
});

/** A cell is a palette index: 0 is transparent, otherwise rampId * 8 + tone + 1. */
export type Cell = number;

export function cell(r: RampName, tone: number): Cell {
  return RAMP_ID[r] * 8 + clamp(Math.round(tone), 0, 5) + 1;
}
export const cellRamp = (c: Cell): RampName => RAMP_NAMES[(c - 1) >> 3]!;
export const cellTone = (c: Cell): number => (c - 1) & 7;
export const shift = (c: Cell, d: number): Cell => (c === 0 ? 0 : cell(cellRamp(c), cellTone(c) + d));
export const inkOf = (c: Cell): Cell => cell(cellRamp(c), 0);

export function cellRgba(c: Cell): [number, number, number, number] {
  if (c === 0) return [0, 0, 0, 0];
  const r = cellRamp(c);
  const [R, G, B] = hexToRgb(RAMP_TONES[RAMP_ID[r]]![cellTone(c)]!);
  return [R, G, B, r === 'shadow' ? SHADOW_ALPHA : 255];
}

export const paletteHexSet = (): Set<string> => new Set(RAMP_TONES.flat());
