import { fbmPeriodic, ridgedPeriodic, warpedFbmPeriodic } from './noise.js';

export const TEX_SIZE = 256;

function hexToRgb(hex) {
  const clean = String(hex || '#d8cca8').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function clampByte(n) {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

export const ATLAS_STYLES = [
  {
    id: 'fantasy_classic',
    name: 'Fantasia Clássica',
    desc: 'Pergaminho vivo, costas em aquarela e tinta sépia quente.',
    previewColors: ['#88a9a6', '#e0ce9f', '#7e995b', '#433422'],
    oceanTexture: 'ocean_classic',
    landBaseTexture: 'parchment',
    coastStyle: 'watercolor',
    coastWidth: 2.6,
    coastColor: '#433422',
    rippleCount: 3,
    innerBevel: 0.48,
    shoreGlow: 0.62,
    hatchStrength: 0.15,
    rhumbLines: false,
    frameStyle: 'ornate',
    compassStyle: 'classic',
    hillshadeStrength: 0.32,
    hillshadeAngle: 315,
    filters: { paperGrain: 0.28, vignette: 0.24, warmth: 0.14, saturation: 1.04, contrast: 1.04, clouds: 0.10 },
  },
  {
    id: 'vintage_parchment',
    name: 'Pergaminho Antigo',
    desc: 'Cartografia histórica sépia com linhas de rumo náuticas.',
    previewColors: ['#b7a683', '#d9c498', '#99825a', '#352618'],
    oceanTexture: 'ocean_parchment',
    landBaseTexture: 'parchment_aged',
    coastStyle: 'vintage',
    coastWidth: 2.8,
    coastColor: '#352618',
    rippleCount: 4,
    innerBevel: 0.56,
    shoreGlow: 0.35,
    hatchStrength: 0.52,
    rhumbLines: true,
    frameStyle: 'ornate',
    compassStyle: 'nautical',
    hillshadeStrength: 0.24,
    hillshadeAngle: 315,
    filters: { paperGrain: 0.45, vignette: 0.38, warmth: 0.48, saturation: 0.72, contrast: 1.08, clouds: 0.04 },
  },
  {
    id: 'vibrant_watercolor',
    name: 'Aquarela Viva',
    desc: 'Mares turquesa luminosos e biomas ricos estilo atlas ilustrado.',
    previewColors: ['#4d99a4', '#ebe2c4', '#729b4d', '#2b3d42'],
    oceanTexture: 'ocean_turquoise',
    landBaseTexture: 'paper_ivory',
    coastStyle: 'watercolor',
    coastWidth: 2.2,
    coastColor: '#2d3f44',
    rippleCount: 3,
    innerBevel: 0.36,
    shoreGlow: 0.78,
    hatchStrength: 0.08,
    rhumbLines: false,
    frameStyle: 'parchment',
    compassStyle: 'classic',
    hillshadeStrength: 0.28,
    hillshadeAngle: 315,
    filters: { paperGrain: 0.18, vignette: 0.14, warmth: 0.04, saturation: 1.22, contrast: 1.05, clouds: 0.14 },
  },
  {
    id: 'dark_fantasy',
    name: 'Reino Sombrio',
    desc: 'Águas abissais, terras cinzentas e contraste dramático.',
    previewColors: ['#1b2333', '#49474e', '#4c5448', '#151218'],
    oceanTexture: 'ocean_abyssal',
    landBaseTexture: 'parchment_dark',
    coastStyle: 'cliff',
    coastWidth: 3.2,
    coastColor: '#141118',
    rippleCount: 2,
    innerBevel: 0.62,
    shoreGlow: 0.25,
    hatchStrength: 0.36,
    rhumbLines: false,
    frameStyle: 'ornate',
    compassStyle: 'minimal',
    hillshadeStrength: 0.48,
    hillshadeAngle: 300,
    filters: { paperGrain: 0.34, vignette: 0.46, warmth: -0.05, saturation: 0.85, contrast: 1.15, clouds: 0.18 },
  },
  {
    id: 'tropical_archipelago',
    name: 'Arquipélago Náutico',
    desc: 'Atóis turquesa, recifes claros e rotas marítimas.',
    previewColors: ['#348999', '#edd9ae', '#709c51', '#28454f'],
    oceanTexture: 'ocean_turquoise',
    landBaseTexture: 'beach_sand',
    coastStyle: 'ripples',
    coastWidth: 2.4,
    coastColor: '#28454f',
    rippleCount: 4,
    innerBevel: 0.32,
    shoreGlow: 0.88,
    hatchStrength: 0.12,
    rhumbLines: true,
    frameStyle: 'parchment',
    compassStyle: 'nautical',
    hillshadeStrength: 0.22,
    hillshadeAngle: 315,
    filters: { paperGrain: 0.16, vignette: 0.15, warmth: 0.08, saturation: 1.16, contrast: 1.03, clouds: 0.12 },
  },
  {
    id: 'clean_cartography',
    name: 'Atlas Limpo',
    desc: 'Traço editorial nítido com alta legibilidade de rótulos e fronteiras.',
    previewColors: ['#8faec2', '#f1ead7', '#9bb078', '#2c3138'],
    oceanTexture: 'ocean_classic',
    landBaseTexture: 'paper_ivory',
    coastStyle: 'ink',
    coastWidth: 2.4,
    coastColor: '#2c3138',
    rippleCount: 1,
    innerBevel: 0.25,
    shoreGlow: 0.3,
    hatchStrength: 0.0,
    rhumbLines: false,
    frameStyle: 'minimal',
    compassStyle: 'minimal',
    hillshadeStrength: 0.15,
    hillshadeAngle: 315,
    filters: { paperGrain: 0.10, vignette: 0.08, warmth: 0.0, saturation: 1.0, contrast: 1.02, clouds: 0.0 },
  },
];

export function getAtlasStyle(styleId) {
  return ATLAS_STYLES.find((s) => s.id === styleId) || ATLAS_STYLES[0];
}

const STYLE_GRADING_PRESETS = {
  fantasy_classic: { satMul: 0.96, briMul: 1.0, conMul: 1.02, washRgb: [198, 174, 128], washStrength: 0.14 },
  vintage_parchment: { satMul: 0.68, briMul: 0.97, conMul: 1.05, washRgb: [188, 152, 98], washStrength: 0.34 },
  vibrant_watercolor: { satMul: 1.14, briMul: 1.04, conMul: 1.04, washRgb: [228, 224, 198], washStrength: 0.08 },
  dark_fantasy: { satMul: 0.72, briMul: 0.84, conMul: 1.14, washRgb: [58, 62, 82], washStrength: 0.36 },
  tropical_archipelago: { satMul: 1.12, briMul: 1.03, conMul: 1.02, washRgb: [215, 206, 165], washStrength: 0.10 },
  clean_cartography: { satMul: 0.88, briMul: 1.03, conMul: 1.0, washRgb: [232, 226, 208], washStrength: 0.12 },
};

export function getAtlasStyleGrading(styleId) {
  return STYLE_GRADING_PRESETS[styleId] || STYLE_GRADING_PRESETS.fantasy_classic;
}

export const ATLAS_TEXTURES = [
  // Pergaminhos e bases de terra (4)
  { id: 'parchment', name: 'Pergaminho Clássico', category: 'parchment', kind: 'parchment', base: '#dfd0a5', alt: '#ccb680', accent: '#efe3be', scale: 4, seed: 101 },
  { id: 'parchment_aged', name: 'Pergaminho Envelhecido', category: 'parchment', kind: 'parchment', base: '#cfb583', alt: '#b08f5c', accent: '#e0cb9d', scale: 5, seed: 107 },
  { id: 'parchment_dark', name: 'Ardósia Sombria', category: 'parchment', kind: 'parchment', base: '#504e54', alt: '#3b3940', accent: '#68656e', scale: 5, seed: 113 },
  { id: 'paper_ivory', name: 'Marfim Limpo', category: 'parchment', kind: 'parchment', base: '#efe8d4', alt: '#dfd3b5', accent: '#f7f2e3', scale: 4, seed: 127 },

  // Biomas terrestres (14)
  { id: 'grass_lush', name: 'Planície Verdejante', category: 'biome', kind: 'foliage', base: '#8aa563', alt: '#6f8b4a', accent: '#a8be7a', scale: 6, seed: 201 },
  { id: 'grass_golden', name: 'Estepe Dourada', category: 'biome', kind: 'foliage', base: '#b7a967', alt: '#998749', accent: '#cfc17e', scale: 6, seed: 211 },
  { id: 'forest_floor', name: 'Solo de Floresta', category: 'biome', kind: 'foliage', base: '#567444', alt: '#3f5a30', accent: '#718f58', scale: 7, seed: 223 },
  { id: 'autumn_woods', name: 'Bosque Outonal', category: 'biome', kind: 'foliage', base: '#b07846', alt: '#8c552c', accent: '#cc9559', scale: 6, seed: 233 },
  { id: 'desert_dunes', name: 'Dunas do Deserto', category: 'biome', kind: 'dunes', base: '#d9b574', alt: '#bd9250', accent: '#ebd094', scale: 5, seed: 241 },
  { id: 'savanna', name: 'Savana Seca', category: 'biome', kind: 'foliage', base: '#c4ab67', alt: '#9c8347', accent: '#dac27e', scale: 5, seed: 251 },
  { id: 'badlands', name: 'Terras Áridas', category: 'biome', kind: 'strata', base: '#a96c4d', alt: '#804a32', accent: '#c48664', scale: 6, seed: 263 },
  { id: 'alpine_rock', name: 'Rocha Alpina', category: 'biome', kind: 'rock', base: '#8c8376', alt: '#655d52', accent: '#aba294', scale: 7, seed: 271 },
  { id: 'snow_glacier', name: 'Neve e Geleira', category: 'biome', kind: 'ice', base: '#e9eef0', alt: '#c5d8e0', accent: '#ffffff', scale: 5, seed: 281 },
  { id: 'tundra', name: 'Tundra Fria', category: 'biome', kind: 'foliage', base: '#9ea894', alt: '#788270', accent: '#bec7b4', scale: 6, seed: 293 },
  { id: 'swamp_mire', name: 'Pântano e Turfa', category: 'biome', kind: 'mire', base: '#627358', alt: '#42513d', accent: '#7b8d69', scale: 6, seed: 307 },
  { id: 'volcanic_ash', name: 'Cinza Vulcânica', category: 'biome', kind: 'rock', base: '#464142', alt: '#292426', accent: '#645956', scale: 7, seed: 317 },
  { id: 'farmland', name: 'Campos Cultivados', category: 'biome', kind: 'farmland', base: '#b8a962', alt: '#8f8446', accent: '#cbbd78', scale: 6, seed: 331 },
  { id: 'beach_sand', name: 'Areia Costeira', category: 'biome', kind: 'sand', base: '#e2cf9f', alt: '#c9b27d', accent: '#f0e1b8', scale: 6, seed: 347 },

  // Oceanos e Águas (6)
  { id: 'ocean_classic', name: 'Oceano Cartográfico', category: 'ocean', kind: 'ocean', base: '#7fa1a8', alt: '#5f828a', accent: '#9bbac0', scale: 4, seed: 401 },
  { id: 'ocean_turquoise', name: 'Mar Turquesa', category: 'ocean', kind: 'ocean', base: '#4d98a5', alt: '#317684', accent: '#75bac4', scale: 4, seed: 409 },
  { id: 'ocean_parchment', name: 'Mar em Pergaminho', category: 'ocean', kind: 'ocean', base: '#bfb08d', alt: '#a4926d', accent: '#d2c5a6', scale: 4, seed: 419 },
  { id: 'ocean_abyssal', name: 'Mar Abissal', category: 'ocean', kind: 'ocean', base: '#1e283b', alt: '#111724', accent: '#2f3d54', scale: 4, seed: 431 },
  { id: 'ocean_frozen', name: 'Mar Glacial', category: 'ocean', kind: 'ice', base: '#81a4b5', alt: '#5d8194', accent: '#b7d4e2', scale: 5, seed: 439 },
  { id: 'ocean_lava', name: 'Mar de Magma', category: 'ocean', kind: 'mire', base: '#6e2316', alt: '#33110c', accent: '#cf5b24', scale: 5, seed: 449 },

  // Pisos táticos compatíveis com Battlemap (3)
  { id: 'stonefloor', name: 'Pedra Tática', category: 'tactical', kind: 'stone_tiles', base: '#6b6f76', alt: '#4e5259', accent: '#83878f', scale: 4, seed: 501 },
  { id: 'woodfloor', name: 'Madeira Tática', category: 'tactical', kind: 'wood_planks', base: '#835935', alt: '#5e3d21', accent: '#9b6d45', scale: 6, seed: 509 },
  { id: 'dirtfloor', name: 'Terra Batida', category: 'tactical', kind: 'foliage', base: '#7b6246', alt: '#5c4630', accent: '#947858', scale: 6, seed: 521 },

  // Estradas & Trilhas sem emendas (4)
  { id: 'road_dirt', name: 'Terra Batida de Estrada', category: 'road', kind: 'road_dirt', base: '#9e825a', alt: '#79603e', accent: '#baa074', scale: 6, seed: 601 },
  { id: 'road_cobble', name: 'Paralelepípedo Imperial', category: 'road', kind: 'road_cobble', base: '#9c9485', alt: '#6d6558', accent: '#c4bcab', scale: 6, seed: 613 },
  { id: 'road_flagstone', name: 'Calçamento Antigo', category: 'road', kind: 'road_flagstone', base: '#8f887d', alt: '#5e584f', accent: '#b5aea0', scale: 5, seed: 631 },
  { id: 'road_sand', name: 'Trilha Arenosa', category: 'road', kind: 'road_sand', base: '#d7be8a', alt: '#b89c68', accent: '#ead5a8', scale: 6, seed: 647 },
];

const LEGACY_MAP = {
  grass: 'grass_lush',
  sand: 'desert_dunes',
  snow: 'snow_glacier',
  rock: 'alpine_rock',
  marsh: 'swamp_mire',
  autumn: 'autumn_woods',
};

export function resolveTextureId(id) {
  if (!id) return 'parchment';
  if (LEGACY_MAP[id]) return LEGACY_MAP[id];
  return id;
}

export function getTextureDef(id) {
  const realId = resolveTextureId(id);
  return ATLAS_TEXTURES.find((t) => t.id === realId) || customTextures.get(realId)?.def || ATLAS_TEXTURES[0];
}

const texCanvasCache = new Map();
const texSwatchCache = new Map();
const customTextures = new Map();

export function registerCustomTexture(id, name, imgOrCanvas) {
  const def = { id, name, category: 'custom', kind: 'custom', base: '#b8a98a', alt: '#8a7a5c', accent: '#d8ccb0', seed: 999 };
  let canvas = null;
  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = TEX_SIZE;
    canvas.height = TEX_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imgOrCanvas, 0, 0, TEX_SIZE, TEX_SIZE);
    texCanvasCache.set(id, canvas);
    texSwatchCache.set(id, canvas.toDataURL('image/png'));
  }
  customTextures.set(id, { def, canvas });
  return def;
}

export function listAllTextures() {
  return [...ATLAS_TEXTURES, ...[...customTextures.values()].map((v) => v.def)];
}

export function computeTexturePixel(def, u, v) {
  const base = hexToRgb(def.base);
  const alt = hexToRgb(def.alt);
  const acc = hexToRgb(def.accent);
  const s = def.seed || 101;
  const k = def.kind || 'parchment';

  // Grão fino de papel prensa a frio (cold-press watercolor paper tooth) comum aos biomas
  const paperTooth = (fbmPeriodic(u, v, 32, 32, 2, s + 991) - 0.5) * 14;
  const microSpeck = (fbmPeriodic(u + 0.37, v + 0.19, 48, 48, 2, s + 557) - 0.5) * 9;

  if (k === 'parchment') {
    const cloud = warpedFbmPeriodic(u, v, 4, 4, s, 0.09);
    const fine = fbmPeriodic(u, v, 18, 18, 3, s + 31);
    const fiber = Math.abs(fbmPeriodic(u * 2, v, 28, 8, 2, s + 73) - 0.5) * 2;
    let rgb = mixRgb(alt, base, 0.32 + cloud * 0.68);
    rgb = mixRgb(rgb, acc, Math.max(0, fine - 0.5) * 0.72);
    const dark = (fiber - 0.45) * 14 - paperTooth * 0.65;
    return [clampByte(rgb[0] - dark), clampByte(rgb[1] - dark), clampByte(rgb[2] - dark), 255];
  }

  if (k === 'foliage' || k === 'mire') {
    const macro = warpedFbmPeriodic(u, v, 5, 5, s, 0.12);
    const bloom = fbmPeriodic(u + 0.13, v + 0.27, 10, 10, 3, s + 17);
    const micro = fbmPeriodic(u, v, 28, 28, 3, s + 43);
    const tuft = ridgedPeriodic(u, v, 14, 14, 2, s + 97);
    let rgb = mixRgb(alt, base, 0.2 + macro * 0.8);
    rgb = mixRgb(rgb, alt, Math.max(0, Math.abs(bloom - 0.5) * 2 - 0.55) * 0.35);
    rgb = mixRgb(rgb, acc, Math.max(0, micro * 0.65 + tuft * 0.35 - 0.46) * 1.18);
    if (k === 'mire' && macro < 0.38) {
      rgb = mixRgb(rgb, [38, 58, 52], (0.38 - macro) * 1.65);
    }
    const g = paperTooth + microSpeck;
    return [clampByte(rgb[0] + g), clampByte(rgb[1] + g), clampByte(rgb[2] + g * 0.85), 255];
  }

  if (k === 'dunes') {
    const warp = (fbmPeriodic(u, v, 4, 4, 3, s + 19) - 0.5) * 0.28;
    const wave = Math.sin((u * 4 + v * 2 + warp * 4) * Math.PI * 2) * 0.5 + 0.5;
    const crest = Math.pow(wave, 2.1);
    const grain = fbmPeriodic(u, v, 32, 32, 2, s + 67);
    let rgb = mixRgb(alt, base, 0.28 + wave * 0.72);
    rgb = mixRgb(rgb, acc, crest * 0.58 + (grain - 0.5) * 0.28);
    const g = paperTooth * 0.7 + microSpeck * 1.1;
    return [clampByte(rgb[0] + g), clampByte(rgb[1] + g), clampByte(rgb[2] + g * 0.8), 255];
  }

  if (k === 'rock' || k === 'strata') {
    const ridge = ridgedPeriodic(u, v, 6, 6, 4, s);
    const crack = ridgedPeriodic(u + 0.2, v + 0.1, 14, 14, 3, s + 59);
    const fineCrack = ridgedPeriodic(u + 0.41, v + 0.33, 24, 24, 2, s + 131);
    const grain = fbmPeriodic(u, v, 22, 22, 2, s + 83);
    let t = ridge * 0.62 + grain * 0.38;
    if (k === 'strata') {
      const band = Math.sin((v * 5 + ridge * 1.5) * Math.PI * 2) * 0.5 + 0.5;
      t = t * 0.52 + band * 0.48;
    }
    let rgb = mixRgb(alt, base, t);
    rgb = mixRgb(rgb, acc, Math.max(0, crack - 0.64) * 1.45);
    if (fineCrack > 0.78) rgb = mixRgb(rgb, alt, (fineCrack - 0.78) * 1.8);
    const g = paperTooth * 0.85 + microSpeck;
    return [clampByte(rgb[0] + g), clampByte(rgb[1] + g), clampByte(rgb[2] + g), 255];
  }

  if (k === 'ice') {
    const sheet = warpedFbmPeriodic(u, v, 5, 4, s, 0.11);
    const facet = ridgedPeriodic(u, v, 10, 10, 3, s + 37);
    let rgb = mixRgb(alt, base, 0.35 + sheet * 0.65);
    rgb = mixRgb(rgb, acc, Math.max(0, facet - 0.54) * 1.25);
    const g = paperTooth * 0.55;
    return [clampByte(rgb[0] + g), clampByte(rgb[1] + g), clampByte(rgb[2] + g), 255];
  }

  if (k === 'sand') {
    const drift = warpedFbmPeriodic(u, v, 6, 6, s, 0.08);
    const grit = fbmPeriodic(u, v, 36, 36, 2, s + 71);
    let rgb = mixRgb(alt, base, 0.36 + drift * 0.64);
    rgb = mixRgb(rgb, acc, Math.max(0, grit - 0.46) * 0.92);
    const g = paperTooth * 0.65 + microSpeck * 1.15;
    return [clampByte(rgb[0] + g), clampByte(rgb[1] + g), clampByte(rgb[2] + g * 0.8), 255];
  }

  if (k === 'ocean') {
    const swell = warpedFbmPeriodic(u, v, 4, 4, s, 0.13);
    const ripple = Math.sin((v * 14 + swell * 2.6) * Math.PI * 2) * 0.5 + 0.5;
    const fine = fbmPeriodic(u, v, 18, 18, 2, s + 41);
    let rgb = mixRgb(alt, base, 0.28 + swell * 0.72);
    rgb = mixRgb(rgb, acc, Math.max(0, ripple * 0.45 + fine * 0.35 - 0.46) * 0.88);
    const g = paperTooth * 0.55;
    return [clampByte(rgb[0] + g), clampByte(rgb[1] + g), clampByte(rgb[2] + g), 255];
  }

  if (k === 'farmland') {
    const patchX = ((Math.floor(u * 4) % 4) + 4) % 4;
    const patchY = ((Math.floor(v * 4) % 4) + 4) % 4;
    const dir = (patchX + patchY) % 2 === 0;
    const coord = dir ? u : v;
    const furrow = Math.sin(coord * 36 * Math.PI * 2) * 0.5 + 0.5;
    const soil = fbmPeriodic(u, v, 8, 8, 3, s);
    const toneShift = ((patchX * 7 + patchY * 13) % 5) / 4;
    let rgb = mixRgb(alt, base, 0.3 + toneShift * 0.6);
    rgb = mixRgb(rgb, acc, furrow * 0.35 + (soil - 0.5) * 0.25);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  if (k === 'stone_tiles') {
    const gx = u * 4;
    const gy = v * 4;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
    const wobble = (fbmPeriodic(u, v, 16, 16, 2, s) - 0.5) * 0.05;
    const isGrout = edge + wobble < 0.055;
    const tone = fbmPeriodic(u, v, 12, 12, 3, s + 23);
    if (isGrout) return mixRgb(alt, [28, 30, 34], 0.55).concat(255);
    let rgb = mixRgb(alt, base, 0.45 + tone * 0.55);
    if (edge < 0.1) rgb = mixRgb(rgb, acc, 0.35);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  if (k === 'wood_planks') {
    const plank = ((Math.floor(v * 8) % 8) + 8) % 8;
    const fv = (v * 8) - Math.floor(v * 8);
    const offsetU = (u + (plank % 3) * 0.33) % 1;
    const grain = fbmPeriodic(u, v, 3, 24, 3, s + plank * 17);
    const isSeam = fv < 0.06 || fv > 0.94 || offsetU < 0.015;
    if (isSeam) return [46, 30, 16, 255];
    let rgb = mixRgb(alt, base, 0.35 + grain * 0.65);
    rgb = mixRgb(rgb, acc, Math.max(0, grain - 0.6) * 0.7);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  if (k === 'road_dirt') {
    const mottle = warpedFbmPeriodic(u, v, 6, 6, s, 0.14);
    const grit = fbmPeriodic(u, v, 32, 32, 3, s + 41);
    const pebble = ridgedPeriodic(u, v, 20, 20, 2, s + 83);
    let rgb = mixRgb(alt, base, 0.3 + mottle * 0.7);
    rgb = mixRgb(rgb, acc, Math.max(0, pebble * 0.45 + grit * 0.55 - 0.55) * 1.15);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  if (k === 'road_cobble') {
    const rows = 8;
    const cols = 6;
    const gy = v * rows;
    const row = Math.floor(gy);
    const stagger = (row & 1) ? 0.5 : 0;
    const gx = (u * cols + stagger) % cols;
    const fx = gx - Math.floor(gx) - 0.5;
    const fy = gy - Math.floor(gy) - 0.5;
    const warp = (fbmPeriodic(u, v, 14, 14, 2, s + 17) - 0.5) * 0.14;
    const rad = Math.hypot(fx * 1.05, fy * 1.2) + warp;
    const shade = fbmPeriodic(u, v, 10, 10, 2, s + 53);
    if (rad > 0.44) {
      return [...mixRgb(alt, [38, 32, 26], 0.55), 255];
    }
    const dome = Math.max(0, 1 - rad / 0.44);
    let rgb = mixRgb(alt, base, 0.42 + shade * 0.52);
    rgb = mixRgb(rgb, acc, Math.pow(dome, 1.4) * 0.55);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  if (k === 'road_flagstone') {
    const rows = 5;
    const cols = 4;
    const gy = v * rows;
    const row = Math.floor(gy);
    const gx = (u * cols + (row & 1) * 0.42) % cols;
    const fx = Math.min(gx - Math.floor(gx), 1 - (gx - Math.floor(gx)));
    const fy = Math.min(gy - Math.floor(gy), 1 - (gy - Math.floor(gy)));
    const edge = Math.min(fx, fy) + (fbmPeriodic(u, v, 12, 12, 2, s) - 0.5) * 0.08;
    const tone = fbmPeriodic(u, v, 8, 8, 3, s + 29);
    if (edge < 0.075) return [...mixRgb(alt, [46, 54, 40], 0.5), 255];
    let rgb = mixRgb(alt, base, 0.35 + tone * 0.65);
    if (edge < 0.13) rgb = mixRgb(rgb, acc, 0.35);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  if (k === 'road_sand') {
    const sweep = fbmPeriodic(u, v, 8, 8, 3, s);
    const grain = fbmPeriodic(u, v, 34, 34, 2, s + 79);
    let rgb = mixRgb(alt, base, 0.35 + sweep * 0.65);
    rgb = mixRgb(rgb, acc, Math.max(0, grain - 0.48) * 0.9);
    return [rgb[0], rgb[1], rgb[2], 255];
  }

  const n = fbmPeriodic(u, v, 8, 8, 3, s);
  return [...mixRgb(alt, base, n), 255];
}

export function getTextureCanvas(id) {
  if (typeof document === 'undefined') return null;
  const realId = resolveTextureId(id);
  if (texCanvasCache.has(realId)) return texCanvasCache.get(realId);
  const custom = customTextures.get(realId);
  if (custom?.canvas) return custom.canvas;

  const def = getTextureDef(realId);
  const c = document.createElement('canvas');
  c.width = TEX_SIZE;
  c.height = TEX_SIZE;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const d = img.data;
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const [r, g, b, a] = computeTexturePixel(def, u, v);
      const idx = (y * TEX_SIZE + x) * 4;
      d[idx] = r;
      d[idx + 1] = g;
      d[idx + 2] = b;
      d[idx + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  texCanvasCache.set(realId, c);
  return c;
}

export function getTextureSwatchUrl(id) {
  if (typeof document === 'undefined') return '';
  const realId = resolveTextureId(id);
  if (texSwatchCache.has(realId)) return texSwatchCache.get(realId);
  const src = getTextureCanvas(realId);
  if (!src) return '';
  const sw = document.createElement('canvas');
  sw.width = 48;
  sw.height = 48;
  sw.getContext('2d').drawImage(src, 0, 0, 48, 48);
  const url = sw.toDataURL('image/png');
  texSwatchCache.set(realId, url);
  return url;
}

const hatchCache = new Map();

export function getHatchPattern(ctx, kind = 'hatch-diag', color = '#3b2c1a') {
  if (typeof document === 'undefined' || !kind || kind === 'none') return null;
  const key = `${kind}|${color}`;
  let patCanvas = hatchCache.get(key);
  if (!patCanvas) {
    patCanvas = document.createElement('canvas');
    patCanvas.width = 24;
    patCanvas.height = 24;
    const g = patCanvas.getContext('2d');
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = 1.4;
    if (kind === 'hatch-diag') {
      g.beginPath();
      g.moveTo(-4, 16); g.lineTo(16, -4);
      g.moveTo(0, 24); g.lineTo(24, 0);
      g.moveTo(12, 28); g.lineTo(28, 12);
      g.stroke();
    } else if (kind === 'hatch-cross') {
      g.beginPath();
      g.moveTo(0, 24); g.lineTo(24, 0);
      g.moveTo(0, 0); g.lineTo(24, 24);
      g.stroke();
    } else if (kind === 'dots') {
      g.beginPath();
      g.arc(6, 6, 1.5, 0, Math.PI * 2);
      g.arc(18, 18, 1.5, 0, Math.PI * 2);
      g.fill();
    } else if (kind === 'waves') {
      g.beginPath();
      g.moveTo(0, 8); g.quadraticCurveTo(6, 3, 12, 8); g.quadraticCurveTo(18, 13, 24, 8);
      g.moveTo(0, 20); g.quadraticCurveTo(6, 15, 12, 20); g.quadraticCurveTo(18, 25, 24, 20);
      g.stroke();
    }
    hatchCache.set(key, patCanvas);
  }
  return ctx.createPattern(patCanvas, 'repeat');
}
