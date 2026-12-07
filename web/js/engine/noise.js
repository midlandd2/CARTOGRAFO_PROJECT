/** Ruído determinístico 2D (padrão e periódico sem costuras) para texturas, costas e geração procedural. */

function hash2i(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function posMod(n, p) {
  const m = n % p;
  return m < 0 ? m + p : m;
}

export function valueNoise2D(x, y, seed = 1337) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);

  const v00 = hash2i(x0, y0, seed);
  const v10 = hash2i(x0 + 1, y0, seed);
  const v01 = hash2i(x0, y0 + 1, seed);
  const v11 = hash2i(x0 + 1, y0 + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

export function periodicNoise2D(x, y, px, py, seed = 1337) {
  const ix0 = Math.floor(x);
  const iy0 = Math.floor(y);
  const fx = fade(x - ix0);
  const fy = fade(y - iy0);

  const ax0 = posMod(ix0, px);
  const ax1 = posMod(ix0 + 1, px);
  const ay0 = posMod(iy0, py);
  const ay1 = posMod(iy0 + 1, py);

  const v00 = hash2i(ax0, ay0, seed);
  const v10 = hash2i(ax1, ay0, seed);
  const v01 = hash2i(ax0, ay1, seed);
  const v11 = hash2i(ax1, ay1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

export function fbm2D(x, y, octaves = 4, seed = 1337, lacunarity = 2.0, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

export function ridged2D(x, y, octaves = 4, seed = 4211) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(valueNoise2D(x * freq, y * freq, seed + i * 131) * 2 - 1);
    n = n * n * weight;
    weight = Math.max(0.15, Math.min(1, n * 1.8));
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return norm > 0 ? sum / norm : 0;
}

export function warpedFbm2D(x, y, octaves = 5, seed = 7001, warpStrength = 0.65) {
  const qx = fbm2D(x + 1.7, y + 9.2, 3, seed + 17) - 0.5;
  const qy = fbm2D(x + 8.3, y + 2.8, 3, seed + 53) - 0.5;
  return fbm2D(x + qx * warpStrength, y + qy * warpStrength, octaves, seed + 101);
}

export function fbmPeriodic(u, v, freqX = 8, freqY = 8, octaves = 4, seed = 1337) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let mul = 1;
  for (let i = 0; i < octaves; i++) {
    const px = Math.max(2, Math.round(freqX * mul));
    const py = Math.max(2, Math.round(freqY * mul));
    sum += periodicNoise2D(u * px, v * py, px, py, seed + i * 89) * amp;
    norm += amp;
    amp *= 0.5;
    mul *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

export function ridgedPeriodic(u, v, freqX = 6, freqY = 6, octaves = 4, seed = 2029) {
  let sum = 0;
  let amp = 0.5;
  let mul = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const px = Math.max(2, Math.round(freqX * mul));
    const py = Math.max(2, Math.round(freqY * mul));
    const n = 1 - Math.abs(periodicNoise2D(u * px, v * py, px, py, seed + i * 109) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    mul *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

export function warpedFbmPeriodic(u, v, freq = 6, octaves = 4, seed = 5501, warp = 0.08) {
  const wu = fbmPeriodic(u + 0.13, v + 0.41, freq, freq, 2, seed + 11) - 0.5;
  const wv = fbmPeriodic(u + 0.67, v + 0.19, freq, freq, 2, seed + 29) - 0.5;
  return fbmPeriodic(u + wu * warp, v + wv * warp, freq, freq, octaves, seed + 71);
}
