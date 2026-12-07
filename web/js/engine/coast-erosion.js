/** Kernel fractal em tempo real para erosão orgânica de litorais (fiordes e penínsulas). */
import { warpedFbm2D } from './noise.js';

export function erodeMaskBuffer(
  rgba,
  width,
  height,
  localX,
  localY,
  { radius = 50, roughness = 0.55, bias = 0, seed = 42, worldOffsetX = 0, worldOffsetY = 0 } = {},
) {
  if (!rgba || width <= 0 || height <= 0 || radius <= 1) return 0;

  const rCeil = Math.ceil(radius);
  const x0 = Math.max(0, Math.floor(localX - rCeil));
  const y0 = Math.max(0, Math.floor(localY - rCeil));
  const x1 = Math.min(width - 1, Math.ceil(localX + rCeil));
  const y1 = Math.min(height - 1, Math.ceil(localY + rCeil));
  if (x1 < x0 || y1 < y0) return 0;

  // Snapshot dos alfas originais na região ampliada para amostragem isotrópica ±5px
  const pad = 5;
  const sx0 = Math.max(0, x0 - pad);
  const sy0 = Math.max(0, y0 - pad);
  const sx1 = Math.min(width - 1, x1 + pad);
  const sy1 = Math.min(height - 1, y1 + pad);
  const sw = sx1 - sx0 + 1;
  const sh = sy1 - sy0 + 1;
  const origAlpha = new Float32Array(sw * sh);

  for (let y = sy0; y <= sy1; y++) {
    const rowOff = (y - sy0) * sw;
    for (let x = sx0; x <= sx1; x++) {
      origAlpha[rowOff + (x - sx0)] = rgba[(y * width + x) * 4 + 3] / 255;
    }
  }

  const freq = 0.035 + Math.max(0, Math.min(1, roughness)) * 0.045;
  const rough = Math.max(0.05, Math.min(1, roughness));
  let modified = 0;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x - localX, y - localY);
      if (dist > radius) continue;

      let sum = 0;
      let cnt = 0;
      const ny0 = Math.max(sy0, y - pad);
      const ny1 = Math.min(sy1, y + pad);
      const nx0 = Math.max(sx0, x - pad);
      const nx1 = Math.min(sx1, x + pad);
      for (let ny = ny0; ny <= ny1; ny++) {
        const rOff = (ny - sy0) * sw - sx0;
        for (let nx = nx0; nx <= nx1; nx++) {
          sum += origAlpha[rOff + nx];
          cnt++;
        }
      }
      const avg = cnt > 0 ? sum / cnt : 0;
      // Preserva miolo profundo da terra e mar aberto longe da costa
      if (avg <= 0.01 || avg >= 0.99) continue;

      const tRad = 1 - dist / radius;
      const fall = tRad * tRad;
      const wx = worldOffsetX + x;
      const wy = worldOffsetY + y;
      const n = (warpedFbm2D(wx * freq, wy * freq, 3, seed, 0.7) - 0.5) * 2;
      const score = avg + n * rough * 0.58 * fall + bias * 0.24 * fall;
      const newAlpha = Math.max(0, Math.min(255, Math.round(((score - 0.44) / 0.12) * 255)));

      const p = (y * width + x) * 4;
      if (rgba[p + 3] !== newAlpha) {
        if (newAlpha > 0) {
          rgba[p] = 215;
          rgba[p + 1] = 206;
          rgba[p + 2] = 176;
        }
        rgba[p + 3] = newAlpha;
        modified++;
      }
    }
  }

  return modified;
}
