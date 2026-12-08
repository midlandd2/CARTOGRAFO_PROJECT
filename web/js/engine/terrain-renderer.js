import { CHUNK_SIZE } from './terrain-chunks.js';
import { getTextureCanvas } from './textures.js';
import { computeHillshadeRgba } from './hillshade.js';
import { getRiverSignature, carveRiversIntoMask, paintRiverBanksOnLand, paintRiverWaterDetails } from './river-renderer.js';

function makeOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

function hexToRgb(hex) {
  const clean = String(hex || '#433422').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Calcula campo de distância aproximado (Chamfer 3x3 em 2 passagens) em grade reduzida. */
function computeSignedCoastDistance(alphaBytes, w, h, maxDistPx) {
  const n = w * h;
  const distOut = new Float32Array(n);
  const distIn = new Float32Array(n);
  const INF = maxDistPx + 8;

  for (let i = 0; i < n; i++) {
    const land = alphaBytes[i * 4 + 3] > 96;
    distOut[i] = land ? 0 : INF;
    distIn[i] = land ? INF : 0;
  }

  const sweep = (arr) => {
    const diag = 1.414;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        let v = arr[i];
        if (v === 0) continue;
        v = Math.min(v, arr[i - 1] + 1, arr[i - w] + 1, arr[i - w - 1] + diag, arr[i - w + 1] + diag);
        arr[i] = v;
      }
    }
    for (let y = h - 2; y >= 1; y--) {
      const row = y * w;
      for (let x = w - 2; x >= 1; x--) {
        const i = row + x;
        let v = arr[i];
        if (v === 0) continue;
        v = Math.min(v, arr[i + 1] + 1, arr[i + w] + 1, arr[i + w + 1] + diag, arr[i + w - 1] + diag);
        arr[i] = v;
      }
    }
  };

  sweep(distOut);
  sweep(distIn);

  const signed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    signed[i] = distOut[i] > 0 ? distOut[i] : -distIn[i];
  }
  return signed;
}

function drawRhumbLines(ctx, w, h) {
  ctx.save();
  ctx.strokeStyle = 'rgba(72, 54, 34, 0.14)';
  ctx.lineWidth = 1;
  const hubs = [
    { x: w * 0.16, y: h * 0.24 },
    { x: w * 0.84, y: h * 0.72 },
  ];
  const radius = Math.hypot(w, h);
  for (const hub of hubs) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(hub.x + Math.cos(a) * 14, hub.y + Math.sin(a) * 14);
      ctx.lineTo(hub.x + Math.cos(a) * radius, hub.y + Math.sin(a) * radius);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 12, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export class TerrainCompositor {
  constructor() {
    this.cache = new Map();
    this.sampleCache = new Map();
    this._dfCanvas = null;
    this._maskWork = null;
    this._landWork = null;
    this._outlineWork = null;
    this._hsWork = null;
    this._hsPaintWork = null;
  }

  clear() {
    this.cache.clear();
    this.sampleCache.clear();
  }

  /** Amostra a cor média composta do terreno em (x, y) usando um buffer leve 0.2x em cache. */
  sampleTerrainColor(layerId, x, y, width, height) {
    const entry = this.cache.get(layerId);
    if (!entry?.canvas) return null;
    let sc = this.sampleCache.get(layerId);
    if (!sc || sc.key !== entry.key) {
      const sw = Math.max(32, Math.round(width * 0.2));
      const sh = Math.max(20, Math.round(height * 0.2));
      const c = sc?.canvas || makeOffscreen(sw, sh);
      c.width = sw;
      c.height = sh;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(entry.canvas, 0, 0, sw, sh);
      const data = g.getImageData(0, 0, sw, sh).data;
      sc = { key: entry.key, canvas: c, sw, sh, data };
      this.sampleCache.set(layerId, sc);
    }
    const sx = Math.max(0, Math.min(sc.sw - 1, Math.floor((x / Math.max(1, width)) * sc.sw)));
    const sy = Math.max(0, Math.min(sc.sh - 1, Math.floor((y / Math.max(1, height)) * sc.sh)));
    const idx = (sy * sc.sw + sx) * 4;
    return [sc.data[idx], sc.data[idx + 1], sc.data[idx + 2]];
  }

  _ensureSize(c, w, h) {
    if (!c) return makeOffscreen(w, h);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  }

  getComposite(doc, layer, chunkStore) {
    const tc = layer.terrainConfig || {};
    const bg = doc.background || {};
    const key = [
      doc.width,
      doc.height,
      layer.id,
      chunkStore.version,
      tc.coastStyle || 'watercolor',
      tc.coastWidth ?? 2.6,
      tc.coastColor || '#433422',
      tc.rippleCount ?? 3,
      tc.innerBevel ?? 0.45,
      tc.shoreGlow ?? 0.6,
      tc.hatchStrength ?? 0.15,
      tc.rhumbLines ? 1 : 0,
      tc.landBaseTexture || 'parchment',
      tc.oceanTexture || 'ocean_classic',
      tc.hillshadeStrength ?? 0.32,
      tc.hillshadeAngle ?? 315,
      getRiverSignature(doc),
      bg.kind || '',
      bg.preset || '',
      bg.color || '',
    ].join('|');

    const prev = this.cache.get(layer.id);
    if (prev && prev.key === key) return prev.canvas;

    const canvas = this._ensureSize(prev?.canvas, doc.width, doc.height);
    this._buildComposite(canvas, doc, layer, chunkStore);
    this.cache.set(layer.id, { key, canvas });
    return canvas;
  }

  _buildComposite(out, doc, layer, chunkStore) {
    const w = doc.width;
    const h = doc.height;
    const ctx = out.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const tc = {
      coastStyle: 'watercolor',
      coastWidth: 2.6,
      coastColor: '#433422',
      rippleCount: 3,
      innerBevel: 0.45,
      shoreGlow: 0.6,
      hatchStrength: 0.15,
      rhumbLines: false,
      landBaseTexture: 'parchment',
      oceanTexture: 'ocean_classic',
      hillshadeStrength: 0.32,
      hillshadeAngle: 315,
      ...(layer.terrainConfig || {}),
    };

    // 1. Oceano base com textura procedural sem costuras (Battlemap usa fundo neutro caso preset = void)
    const bg = doc.background || {};
    if (bg.kind === 'color' && bg.color && bg.preset === 'void') {
      ctx.fillStyle = bg.color;
      ctx.fillRect(0, 0, w, h);
    } else {
      const oceanId = tc.oceanTexture || (bg.preset === 'parchment' ? 'ocean_parchment' : bg.preset === 'blue' ? 'ocean_turquoise' : 'ocean_classic');
      const oceanCanvas = getTextureCanvas(oceanId);
      if (oceanCanvas) {
        const pat = ctx.createPattern(oceanCanvas, 'repeat');
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.fillStyle = bg.color || '#7fa1a8';
        ctx.fillRect(0, 0, w, h);
      }
      // Gradiente sutil de profundidade nas bordas do mar
      const seaVig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      seaVig.addColorStop(0, 'rgba(255,255,245,0.04)');
      seaVig.addColorStop(1, 'rgba(12,24,34,0.22)');
      ctx.fillStyle = seaVig;
      ctx.fillRect(0, 0, w, h);
    }

    const chunkMap = chunkStore.layers.get(layer.id);
    if (tc.rhumbLines) drawRhumbLines(ctx, w, h);

    // Desenha pintura de água personalizada (recifes / mares profundos) sobre o oceano base
    if (chunkMap?.size) {
      for (const ch of chunkMap.values()) {
        if (ch.water) ctx.drawImage(ch.water, ch.cx * CHUNK_SIZE, ch.cy * CHUNK_SIZE);
      }
    }

    if (!chunkMap?.size) return;

    // 2. Composição da máscara e da pintura de terra (+ rios esculpidos não-destrutivos)
    const carvedRivers = (doc.objects || []).filter(
      (o) => !o.hidden && o.type === 'path' && o.preset === 'river' && (o.points?.length || 0) >= 2 && (o.riverStyle || 'carved') !== 'flat',
    );
    this._maskWork = this._ensureSize(this._maskWork, w, h);
    const mctx = this._maskWork.getContext('2d');
    mctx.clearRect(0, 0, w, h);
    let hasLand = false;
    for (const ch of chunkMap.values()) {
      if (ch.mask) {
        mctx.drawImage(ch.mask, ch.cx * CHUNK_SIZE, ch.cy * CHUNK_SIZE);
        hasLand = true;
      }
    }
    if (!hasLand) return;
    if (carvedRivers.length) {
      carveRiversIntoMask(mctx, carvedRivers);
    }

    // 3. Campo de distância reduzido para batimetria, ondas concêntricas, hachuras e chanfro interno
    const dfScale = Math.min(0.42, 680 / Math.max(w, h));
    const dw = Math.max(64, Math.round(w * dfScale));
    const dh = Math.max(64, Math.round(h * dfScale));
    this._dfCanvas = this._ensureSize(this._dfCanvas, dw, dh);
    const dctx = this._dfCanvas.getContext('2d', { willReadFrequently: true });
    dctx.clearRect(0, 0, dw, dh);
    dctx.drawImage(this._maskWork, 0, 0, dw, dh);

    const img = dctx.getImageData(0, 0, dw, dh);
    const maxDf = 44;
    const signedDist = computeSignedCoastDistance(img.data, dw, dh, maxDf);
    const coastRgb = hexToRgb(tc.coastColor || '#433422');
    const pxToDf = dfScale;

    const rippleCount = Math.max(0, Math.min(5, Number(tc.rippleCount ?? 3)));
    const glowPx = (tc.shoreGlow ?? 0.6) * 48 * pxToDf;
    const bevelPx = (tc.innerBevel ?? 0.45) * 26 * pxToDf;
    const hatchStr = Math.max(0, Math.min(1, tc.hatchStrength ?? 0));
    const isDarkOcean = tc.oceanTexture === 'ocean_abyssal' || tc.oceanTexture === 'ocean_lava';
    const shallowRgb = isDarkOcean ? [84, 118, 134] : [224, 240, 224];
    const rippleRgb = isDarkOcean ? [142, 184, 198] : coastRgb;

    // 3a. Efeitos costeiros no mar (batimetria + ondas + hachuras) desenhados no buffer reduzido
    const d = img.data;
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const idx = y * dw + x;
        const sd = signedDist[idx];
        const p = idx * 4;
        if (sd <= 0) {
          d[p + 3] = 0;
          continue;
        }

        let r = 0, g = 0, b = 0, a = 0;
        // Batimetria (água rasa próxima da costa)
        if (glowPx > 1 && sd < glowPx) {
          const t = 1 - sd / glowPx;
          const ga = t * t * 0.46 * (tc.shoreGlow ?? 0.6);
          r = shallowRgb[0]; g = shallowRgb[1]; b = shallowRgb[2];
          a = ga;
        }

        // Ondas concêntricas cartográficas
        if (tc.coastStyle !== 'none' && rippleCount > 0) {
          const stepPx = 7.5 * pxToDf + 2.2;
          for (let k = 1; k <= rippleCount; k++) {
            const target = k * stepPx + 1.4;
            const delta = Math.abs(sd - target);
            if (delta < 1.15) {
              const fade = (1 - (k - 1) / (rippleCount + 0.6)) * (1 - delta / 1.15);
              const ra = (tc.coastStyle === 'ripples' ? 0.52 : tc.coastStyle === 'vintage' ? 0.42 : 0.34) * fade;
              if (ra > 0.01) {
                r = (r * a + rippleRgb[0] * ra) / Math.max(0.001, a + ra);
                g = (g * a + rippleRgb[1] * ra) / Math.max(0.001, a + ra);
                b = (b * a + rippleRgb[2] * ra) / Math.max(0.001, a + ra);
                a = Math.min(1, a + ra * (1 - a));
              }
            }
          }
        }

        // Hachura náutica horizontal junto às praias
        if (hatchStr > 0.02 && sd > 1.5 && sd < 18 * pxToDf + 6) {
          if ((y % 3) === 0 && ((x + (y * 7)) % 5 !== 0)) {
            const hf = (1 - sd / (18 * pxToDf + 6)) * hatchStr * 0.48;
            r = (r * a + coastRgb[0] * hf) / Math.max(0.001, a + hf);
            g = (g * a + coastRgb[1] * hf) / Math.max(0.001, a + hf);
            b = (b * a + coastRgb[2] * hf) / Math.max(0.001, a + hf);
            a = Math.min(1, a + hf * (1 - a));
          }
        }

        d[p] = r | 0;
        d[p + 1] = g | 0;
        d[p + 2] = b | 0;
        d[p + 3] = Math.min(255, Math.round(a * 255));
      }
    }
    dctx.putImageData(img, 0, 0);

    // Sombra direcional de penhasco opcional
    if (tc.coastStyle === 'cliff') {
      ctx.save();
      ctx.shadowColor = 'rgba(18, 14, 12, 0.55)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 4;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(this._maskWork, 0, 0);
      ctx.restore();
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._dfCanvas, 0, 0, w, h);
    ctx.restore();

    // 4. Contorno nítido de tinta em 1.0x usando estampagem direcional de 8 raios
    if (tc.coastStyle !== 'none' && (tc.coastWidth ?? 2.5) > 0.2) {
      const cw = Math.max(0.8, Math.min(8, Number(tc.coastWidth ?? 2.6)));
      this._outlineWork = this._ensureSize(this._outlineWork, w, h);
      const octx = this._outlineWork.getContext('2d');
      octx.clearRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        octx.drawImage(this._maskWork, Math.cos(ang) * cw, Math.sin(ang) * cw);
      }
      octx.globalCompositeOperation = 'source-in';
      octx.fillStyle = tc.coastColor || '#433422';
      octx.fillRect(0, 0, w, h);
      octx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.globalAlpha = tc.coastStyle === 'soft' ? 0.55 : 0.88;
      ctx.drawImage(this._outlineWork, 0, 0);
      ctx.restore();
    }

    // 4b. Detalhes de correnteza e profundidade dentro das calhas de rios esculpidos
    if (carvedRivers.length) {
      paintRiverWaterDetails(ctx, carvedRivers);
    }

    // 5. Continente: textura base de pergaminho/solo + pintura de bioma recortada dentro da máscara
    this._landWork = this._ensureSize(this._landWork, w, h);
    const lctx = this._landWork.getContext('2d');
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, w, h);

    const landTexCanvas = getTextureCanvas(tc.landBaseTexture || 'parchment');
    if (landTexCanvas) {
      lctx.fillStyle = lctx.createPattern(landTexCanvas, 'repeat');
    } else {
      lctx.fillStyle = '#dfd0a5';
    }
    lctx.fillRect(0, 0, w, h);

    // Pinturas de bioma aplicadas sobre o pergaminho base
    for (const ch of chunkMap.values()) {
      if (ch.paint) lctx.drawImage(ch.paint, ch.cx * CHUNK_SIZE, ch.cy * CHUNK_SIZE);
    }

    // Sombreamento direcional de relevo (hillshading)
    const hsStr = Math.max(0, Math.min(1, tc.hillshadeStrength ?? 0.32));
    if (hsStr > 0.02) {
      this._hsPaintWork = this._ensureSize(this._hsPaintWork, dw, dh);
      const hpCtx = this._hsPaintWork.getContext('2d', { willReadFrequently: true });
      hpCtx.clearRect(0, 0, dw, dh);
      hpCtx.drawImage(this._landWork, 0, 0, dw, dh);
      const paintSmall = hpCtx.getImageData(0, 0, dw, dh).data;

      let layerSeed = 101;
      for (let i = 0; i < (layer.id || '').length; i++) {
        layerSeed = ((layerSeed * 31) + layer.id.charCodeAt(i)) | 0;
      }
      const hsRgba = computeHillshadeRgba(signedDist, paintSmall, dw, dh, {
        strength: hsStr,
        angleDeg: tc.hillshadeAngle ?? 315,
        seed: layerSeed,
      });

      this._hsWork = this._ensureSize(this._hsWork, dw, dh);
      const hctx = this._hsWork.getContext('2d');
      const hImg = hctx.createImageData(dw, dh);
      hImg.data.set(hsRgba);
      hctx.putImageData(hImg, 0, 0);

      lctx.save();
      lctx.globalCompositeOperation = 'overlay';
      lctx.imageSmoothingEnabled = true;
      lctx.drawImage(this._hsWork, 0, 0, w, h);
      lctx.restore();
    }

    // Chanfro interno sutil para dar relevo tátil às bordas do continente
    if (bevelPx > 1) {
      const bImg = dctx.createImageData(dw, dh);
      const bd = bImg.data;
      for (let i = 0; i < dw * dh; i++) {
        const sd = signedDist[i];
        const p = i * 4;
        if (sd < 0 && -sd < bevelPx) {
          const t = 1 - (-sd) / bevelPx;
          bd[p] = 74;
          bd[p + 1] = 52;
          bd[p + 2] = 28;
          bd[p + 3] = Math.min(255, Math.round(t * t * 115 * (tc.innerBevel ?? 0.45)));
        }
      }
      dctx.putImageData(bImg, 0, 0);
      lctx.save();
      lctx.globalCompositeOperation = 'multiply';
      lctx.drawImage(this._dfCanvas, 0, 0, w, h);
      lctx.restore();
    }

    // Margens úmidas / barrancos naturais dos rios esculpidos
    if (carvedRivers.length) {
      paintRiverBanksOnLand(lctx, carvedRivers, tc.coastColor);
    }

    // Recorta tudo exatamente na silhueta da terra
    lctx.globalCompositeOperation = 'destination-in';
    lctx.drawImage(this._maskWork, 0, 0);
    lctx.globalCompositeOperation = 'source-over';

    ctx.drawImage(this._landWork, 0, 0);
  }
}
