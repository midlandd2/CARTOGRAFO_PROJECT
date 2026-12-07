/** Exportação pura em JS para pacotes ZIP por camadas (STORE + CRC32) e PDF 1.4 para impressão. */

export const PAPER_PRESETS = [
  { id: 'a4', name: 'A4 (210 × 297 mm)', wMm: 210, hMm: 297, cols: 1, rows: 1, overlapMm: 0 },
  { id: 'a3', name: 'A3 (297 × 420 mm)', wMm: 297, hMm: 420, cols: 1, rows: 1, overlapMm: 0 },
  { id: 'letter', name: 'Carta / Letter (216 × 279 mm)', wMm: 215.9, hMm: 279.4, cols: 1, rows: 1, overlapMm: 0 },
  { id: 'poster_2x2_a4', name: 'Pôster 2×2 A4 (4 folhas com marcas de corte)', wMm: 210, hMm: 297, cols: 2, rows: 2, overlapMm: 10 },
];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBytes(entries = []) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(String(entry.name || 'file.bin'));
    const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data || []);
    const crc = crc32(data);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    localParts.push(lh, data);
    centralParts.push(ch);
    offset += lh.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of localParts) { out.set(p, pos); pos += p.length; }
  for (const p of centralParts) { out.set(p, pos); pos += p.length; }
  out.set(eocd, pos);
  return out;
}

export function buildZipBlob(entries) {
  return new Blob([buildZipBytes(entries)], { type: 'application/zip' });
}

export function encodePdfWinAnsi(str) {
  const bytes = [];
  for (const ch of String(str || '')) {
    const code = ch.charCodeAt(0);
    if (code > 255) {
      bytes.push(32);
      continue;
    }
    if (code === 40 || code === 41 || code === 92) {
      bytes.push(92, code);
    } else {
      bytes.push(code >= 32 ? code : 32);
    }
  }
  return new Uint8Array(bytes);
}

function asciiBytes(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function concatBytes(chunks) {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function mmToPt(mm) {
  return (mm * 72) / 25.4;
}

function cropMarksOps(x, y, w, h, m = 10) {
  const g = 3;
  const lines = [
    `${(x - g - m).toFixed(2)} ${y.toFixed(2)} m ${(x - g).toFixed(2)} ${y.toFixed(2)} l`,
    `${x.toFixed(2)} ${(y - g - m).toFixed(2)} m ${x.toFixed(2)} ${(y - g).toFixed(2)} l`,
    `${(x + w + g).toFixed(2)} ${y.toFixed(2)} m ${(x + w + g + m).toFixed(2)} ${y.toFixed(2)} l`,
    `${(x + w).toFixed(2)} ${(y - g - m).toFixed(2)} m ${(x + w).toFixed(2)} ${(y - g).toFixed(2)} l`,
    `${(x - g - m).toFixed(2)} ${(y + h).toFixed(2)} m ${(x - g).toFixed(2)} ${(y + h).toFixed(2)} l`,
    `${x.toFixed(2)} ${(y + h + g).toFixed(2)} m ${x.toFixed(2)} ${(y + h + g + m).toFixed(2)} l`,
    `${(x + w + g).toFixed(2)} ${(y + h).toFixed(2)} m ${(x + w + g + m).toFixed(2)} ${(y + h).toFixed(2)} l`,
    `${(x + w).toFixed(2)} ${(y + h + g).toFixed(2)} m ${(x + w).toFixed(2)} ${(y + h + g + m).toFixed(2)} l`,
  ];
  return `q 0.45 w 0.35 0.35 0.35 RG ${lines.join(' ')} S Q\n`;
}

export function buildPrintPdfBytes({
  jpegBytes,
  imgWidth = 1600,
  imgHeight = 1000,
  title = 'Atlas',
  subtitle = '',
  scaleLabel = '',
  paperId = 'a4',
  cropMarks = true,
  includeFooter = true,
  tileJpegs = null,
} = {}) {
  const preset = PAPER_PRESETS.find((p) => p.id === paperId) || PAPER_PRESETS[0];
  const landscape = imgWidth >= imgHeight;
  const pageW = mmToPt(landscape ? Math.max(preset.wMm, preset.hMm) : Math.min(preset.wMm, preset.hMm));
  const pageH = mmToPt(landscape ? Math.min(preset.wMm, preset.hMm) : Math.max(preset.wMm, preset.hMm));
  const margin = mmToPt(12);
  const boxW = pageW - margin * 2;
  const boxH = pageH - margin * 2 - (includeFooter ? 14 : 0);

  const objects = [];
  const addObj = (bodyBytes) => {
    objects.push(bodyBytes);
    return objects.length;
  };

  // Obj 1: Catalog (placeholder), Obj 2: Pages (placeholder), Obj 3: Helvetica Font
  const catalogId = addObj(new Uint8Array(0));
  const pagesId = addObj(new Uint8Array(0));
  const fontId = addObj(asciiBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));

  const addJpegXObject = (bytes, w, h) => {
    const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const head = asciiBytes(`<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.round(w))} /Height ${Math.max(1, Math.round(h))} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${raw.length} >>\nstream\n`);
    const tail = asciiBytes('\nendstream');
    return addObj(concatBytes([head, raw, tail]));
  };

  const makeFooterChunk = (pageText) => {
    if (!includeFooter) return new Uint8Array(0);
    const literal = encodePdfWinAnsi(pageText);
    return concatBytes([
      asciiBytes(`q 0.25 0.25 0.25 rg BT /F1 8 Tf ${margin.toFixed(2)} ${(margin * 0.55).toFixed(2)} Td (`),
      literal,
      asciiBytes(') Tj ET Q\n'),
    ]);
  };

  const pageIds = [];
  const baseFooter = [
    title || 'Atlas',
    subtitle ? ` - ${subtitle}` : '',
    scaleLabel ? ` | Escala: ${scaleLabel}` : '',
    ' | Gerado por Cartografo',
  ].join('');

  if (preset.cols > 1 || preset.rows > 1) {
    const totalPages = preset.cols * preset.rows;
    const sharedImgId = !tileJpegs?.length ? addJpegXObject(jpegBytes, imgWidth, imgHeight) : null;

    for (let r = 0; r < preset.rows; r++) {
      for (let c = 0; c < preset.cols; c++) {
        const tile = tileJpegs?.find((t) => t.col === c && t.row === r);
        const imgId = tile ? addJpegXObject(tile.jpegBytes, tile.width, tile.height) : sharedImgId;
        const tw = tile ? tile.width : imgWidth;
        const th = tile ? tile.height : imgHeight;

        const scale = Math.min(boxW / tw, boxH / th);
        const drawW = tile ? tw * scale : boxW * preset.cols;
        const drawH = tile ? th * scale : boxH * preset.rows;
        const drawX = tile
          ? margin + (boxW - drawW) / 2
          : margin - c * boxW;
        const drawY = tile
          ? margin + (includeFooter ? 14 : 0) + (boxH - drawH) / 2
          : margin + (includeFooter ? 14 : 0) - (preset.rows - 1 - r) * boxH;

        const clipBoxY = margin + (includeFooter ? 14 : 0);
        const opsList = [
          asciiBytes(`q ${margin.toFixed(2)} ${clipBoxY.toFixed(2)} ${boxW.toFixed(2)} ${boxH.toFixed(2)} re W n `),
          asciiBytes(`${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im0 Do Q\n`),
        ];
        if (cropMarks) {
          opsList.push(asciiBytes(cropMarksOps(margin, clipBoxY, boxW, boxH)));
        }
        opsList.push(makeFooterChunk(`${baseFooter} | Folha ${r * preset.cols + c + 1}/${totalPages} [L${r + 1}-C${c + 1}]`));

        const streamBytes = concatBytes(opsList);
        const contentId = addObj(concatBytes([
          asciiBytes(`<< /Length ${streamBytes.length} >>\nstream\n`),
          streamBytes,
          asciiBytes('\nendstream'),
        ]));
        const pId = addObj(asciiBytes(
          `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] `
          + `/Resources << /Font << /F1 ${fontId} 0 R >> /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`,
        ));
        pageIds.push(pId);
      }
    }
  } else {
    const imgId = addJpegXObject(jpegBytes, imgWidth, imgHeight);
    const scale = Math.min(boxW / Math.max(1, imgWidth), boxH / Math.max(1, imgHeight));
    const drawW = imgWidth * scale;
    const drawH = imgHeight * scale;
    const drawX = margin + (boxW - drawW) / 2;
    const drawY = margin + (includeFooter ? 14 : 0) + (boxH - drawH) / 2;

    const opsList = [
      asciiBytes(`q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im0 Do Q\n`),
    ];
    if (cropMarks) {
      opsList.push(asciiBytes(cropMarksOps(drawX, drawY, drawW, drawH)));
    }
    opsList.push(makeFooterChunk(`${baseFooter} (${preset.id.toUpperCase()})`));

    const streamBytes = concatBytes(opsList);
    const contentId = addObj(concatBytes([
      asciiBytes(`<< /Length ${streamBytes.length} >>\nstream\n`),
      streamBytes,
      asciiBytes('\nendstream'),
    ]));
    const pId = addObj(asciiBytes(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] `
      + `/Resources << /Font << /F1 ${fontId} 0 R >> /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    ));
    pageIds.push(pId);
  }

  objects[catalogId - 1] = asciiBytes(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  objects[pagesId - 1] = asciiBytes(`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`);

  const chunks = [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let cursor = chunks[0].length;
  const offsets = [0];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(cursor);
    const pre = asciiBytes(`${i + 1} 0 obj\n`);
    const post = asciiBytes('\nendobj\n');
    chunks.push(pre, objects[i], post);
    cursor += pre.length + objects[i].length + post.length;
  }

  const xrefPos = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  chunks.push(asciiBytes(xrefLines.join('')));

  return concatBytes(chunks);
}

export function buildPrintPdfBlob(opts) {
  return new Blob([buildPrintPdfBytes(opts)], { type: 'application/pdf' });
}
