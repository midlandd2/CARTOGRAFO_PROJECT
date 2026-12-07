/** Kernel de sombreamento direcional de relevo (hillshading) para o compositor de terreno. */
import { ridged2D } from './noise.js';

export function computeHillshadeRgba(signedDist, paintRgba, dw, dh, { strength = 0.32, angleDeg = 315, seed = 101 } = {}) {
  const n = dw * dh;
  const out = new Uint8ClampedArray(n * 4);
  if (!signedDist || strength <= 0.01 || dw < 3 || dh < 3) return out;

  const heights = new Float32Array(n);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const idx = y * dw + x;
      const sd = signedDist[idx];
      if (sd >= 0) {
        heights[idx] = 0;
        continue;
      }
      const interior = Math.min(1, -sd / 22);
      let reliefAmp = 0.38;
      if (paintRgba) {
        const p = idx * 4;
        const lum = (paintRgba[p] * 0.299 + paintRgba[p + 1] * 0.587 + paintRgba[p + 2] * 0.114) / 255;
        const satApprox = (Math.max(paintRgba[p], paintRgba[p + 1], paintRgba[p + 2]) - Math.min(paintRgba[p], paintRgba[p + 1], paintRgba[p + 2])) / 255;
        if (lum < 0.48 || (lum > 0.82 && satApprox < 0.12)) {
          reliefAmp = 0.65;
        }
      }
      const ridge = ridged2D(x * 0.032, y * 0.032, 3, seed);
      heights[idx] = interior * 0.45 + ridge * reliefAmp * (0.35 + interior * 0.65);
    }
  }

  const rad = (angleDeg * Math.PI) / 180;
  let lx = Math.cos(rad);
  let ly = Math.sin(rad);
  let lz = 0.65;
  const lLen = Math.hypot(lx, ly, lz) || 1;
  lx /= lLen;
  ly /= lLen;
  lz /= lLen;
  const flatDot = lz;

  for (let y = 1; y < dh - 1; y++) {
    for (let x = 1; x < dw - 1; x++) {
      const idx = y * dw + x;
      if (signedDist[idx] >= 0) continue;

      const hL = signedDist[idx - 1] < 0 ? heights[idx - 1] : 0;
      const hR = signedDist[idx + 1] < 0 ? heights[idx + 1] : 0;
      const hU = signedDist[idx - dw] < 0 ? heights[idx - dw] : 0;
      const hD = signedDist[idx + dw] < 0 ? heights[idx + dw] : 0;

      const dzdx = (hR - hL) * 0.5;
      const dzdy = (hD - hU) * 0.5;
      const nx = -dzdx * 2.4;
      const ny = -dzdy * 2.4;
      const nz = 1.0;
      const nLen = Math.hypot(nx, ny, nz) || 1;

      const dot = (nx * lx + ny * ly + nz * lz) / nLen;
      const shade = Math.max(-1, Math.min(1, (dot - flatDot) * 2.2));
      const mag = Math.abs(shade);
      if (mag < 0.015) continue;

      const p = idx * 4;
      if (shade >= 0) {
        out[p] = 255;
        out[p + 1] = 248;
        out[p + 2] = 226;
      } else {
        out[p] = 42;
        out[p + 1] = 34;
        out[p + 2] = 28;
      }
      out[p + 3] = Math.min(255, Math.round(mag * strength * 220));
    }
  }
  return out;
}
