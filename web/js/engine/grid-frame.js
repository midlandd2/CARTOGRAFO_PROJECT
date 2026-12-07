/** Desenho e snap de grade (quadrada / hexagonal), moldura cartográfica, cartucho de título, rosa dos ventos e barra de escala. */

export function snapPoint(x, y, grid) {
  if (!grid || grid.type === 'none' || grid.snap === 'off') return { x, y };
  const cell = Math.max(16, grid.cellPx || 70);
  const ox = grid.offsetX || 0;
  const oy = grid.offsetY || 0;
  const step = grid.snap === 'half' ? cell / 2 : cell;
  return {
    x: Math.round((x - ox) / step) * step + ox,
    y: Math.round((y - oy) / step) * step + oy,
  };
}

export function drawGrid(ctx, width, height, grid) {
  if (!grid || grid.type === 'none' || grid.opacity <= 0) return;
  const cell = Math.max(16, grid.cellPx || 70);
  const ox = ((grid.offsetX || 0) % cell + cell) % cell;
  const oy = ((grid.offsetY || 0) % cell + cell) % cell;

  ctx.save();
  ctx.strokeStyle = grid.color || '#43452c';
  ctx.globalAlpha = Math.max(0, Math.min(1, grid.opacity ?? 0.22));
  ctx.lineWidth = 1;

  if (grid.type === 'square') {
    ctx.beginPath();
    for (let x = ox; x <= width; x += cell) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = oy; y <= height; y += cell) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (grid.type === 'hex-pointy' || grid.type === 'hex-flat') {
    const r = cell / 2;
    const sqrt3 = Math.sqrt(3);
    ctx.beginPath();
    if (grid.type === 'hex-pointy') {
      const w = sqrt3 * r;
      const h = 1.5 * r;
      for (let row = -1; row * h < height + r; row++) {
        for (let col = -1; col * w < width + w; col++) {
          const cx = ox + col * w + (row & 1 ? w / 2 : 0);
          const cy = oy + row * h;
          for (let k = 0; k < 6; k++) {
            const ang = (Math.PI / 180) * (60 * k - 30);
            const vx = cx + r * Math.cos(ang);
            const vy = cy + r * Math.sin(ang);
            if (k === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
        }
      }
    } else {
      const w = 1.5 * r;
      const h = sqrt3 * r;
      for (let col = -1; col * w < width + r; col++) {
        for (let row = -1; row * h < height + h; row++) {
          const cx = ox + col * w;
          const cy = oy + row * h + (col & 1 ? h / 2 : 0);
          for (let k = 0; k < 6; k++) {
            const ang = (Math.PI / 180) * (60 * k);
            const vx = cx + r * Math.cos(ang);
            const vy = cy + r * Math.sin(ang);
            if (k === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
        }
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawCornerOrnament(ctx, x, y, sx, sy, scale, ink) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx * scale, sy * scale);
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#d7c496';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(38, 0);
  ctx.quadraticCurveTo(18, 8, 8, 18);
  ctx.quadraticCurveTo(0, 38, 0, 38);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#5c462b';
  ctx.beginPath();
  ctx.moveTo(10, 4);
  ctx.lineTo(15, 10);
  ctx.lineTo(10, 16);
  ctx.lineTo(4, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCompassRose(ctx, cx, cy, size, style = 'classic') {
  const r = (size || 72) * 0.5;
  ctx.save();
  ctx.translate(cx, cy);

  if (style === 'minimal') {
    ctx.strokeStyle = 'rgba(65, 50, 32, 0.85)';
    ctx.fillStyle = '#5c462b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.95);
    ctx.lineTo(r * 0.24, r * 0.35);
    ctx.lineTo(0, r * 0.14);
    ctx.lineTo(-r * 0.24, r * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.font = `700 ${Math.max(11, Math.round(r * 0.36))}px 'Cinzel', Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N', 0, -r * 1.08);
    ctx.restore();
    return;
  }

  // Halo claro de fundo para leitura sobre qualquer bioma/oceano
  ctx.fillStyle = 'rgba(237, 226, 198, 0.78)';
  ctx.strokeStyle = '#4e3b25';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
  ctx.stroke();

  if (style === 'nautical') {
    ctx.strokeStyle = 'rgba(78, 59, 37, 0.55)';
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const len = i % 4 === 0 ? r * 0.92 : r * 0.82;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.74, Math.sin(a) * r * 0.74);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
  }

  const points = style === 'nautical' ? 16 : 8;
  for (let i = 0; i < points; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / points);
    const isCard = i % (points / 4) === 0;
    const isInter = points === 8 ? i % 2 === 1 : i % 2 === 0 && !isCard;
    const tip = isCard ? r * 1.12 : isInter ? r * 0.78 : r * 0.54;
    const halfW = isCard ? r * 0.19 : r * 0.12;

    // Metade direita clara, metade esquerda escura (efeito gravura)
    ctx.fillStyle = i === 0 ? '#9c3627' : '#e6d8b4';
    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(halfW, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = i === 0 ? '#5c1f16' : '#4a3822';
    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(-halfW, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#362717';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(halfW, 0);
    ctx.lineTo(0, 0);
    ctx.lineTo(-halfW, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = '#c9a653';
  ctx.strokeStyle = '#362717';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 ${Math.max(11, Math.round(r * 0.34))}px 'Cinzel', Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(240, 230, 204, 0.85)';
  ctx.lineWidth = 3;
  const labels = [
    ['N', 0, -r * 1.28],
    ['S', 0, r * 1.28],
    ['L', r * 1.28, 0],
    ['O', -r * 1.28, 0],
  ];
  for (const [ch, lx, ly] of labels) {
    ctx.strokeText(ch, lx, ly);
    ctx.fillStyle = ch === 'N' ? '#7a2c1f' : '#43321e';
    ctx.fillText(ch, lx, ly);
  }
  ctx.restore();
}

function drawScaleBar(ctx, doc, s) {
  const sb = doc.frame?.scaleBar;
  if (!sb?.visible) return;
  const x = sb.x ?? 80 * s;
  const y = sb.y ?? doc.height - 58 * s;
  const segW = 42 * s;
  const segH = 8 * s;
  const totalW = segW * 4;
  const unitLabel = doc.grid?.scaleLabel || '50 km';
  const match = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(unitLabel.trim());
  const numVal = match ? parseFloat(match[1].replace(',', '.')) : 50;
  const unitTxt = match?.[2] || 'km';

  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(239, 228, 198, 0.82)';
  ctx.strokeStyle = '#473621';
  ctx.lineWidth = 1.4;
  ctx.fillRect(-10 * s, -22 * s, totalW + 34 * s, 38 * s);
  ctx.strokeRect(-10 * s, -22 * s, totalW + 34 * s, 38 * s);

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#43321e' : '#efe3c2';
    ctx.fillRect(i * segW, 0, segW, segH);
    ctx.strokeRect(i * segW, 0, segW, segH);
  }

  ctx.font = `600 ${Math.max(10, Math.round(11 * s))}px 'Cinzel', Georgia, serif`;
  ctx.fillStyle = '#3b2b19';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'center';
  ctx.fillText('0', 0, -4 * s);
  ctx.fillText(`${Math.round(numVal * 2)}`, segW * 2, -4 * s);
  ctx.fillText(`${Math.round(numVal * 4)} ${unitTxt}`, totalW, -4 * s);
  ctx.restore();
}

export function drawFrameAndCompass(ctx, doc) {
  const { frame, width: w, height: h, name } = doc;
  if (!frame || frame.style === 'none') return;

  ctx.save();
  const s = Math.max(0.7, w / 1600);
  const ink = '#4e3b24';

  if (frame.style === 'ornate') {
    // Passpartout sutil nas bordas
    ctx.strokeStyle = 'rgba(235, 223, 194, 0.18)';
    ctx.lineWidth = 18 * s;
    ctx.strokeRect(9 * s, 9 * s, w - 18 * s, h - 18 * s);

    ctx.strokeStyle = 'rgba(72, 54, 32, 0.82)';
    ctx.lineWidth = 3.2 * s;
    ctx.strokeRect(18 * s, 18 * s, w - 36 * s, h - 36 * s);

    ctx.strokeStyle = 'rgba(72, 54, 32, 0.56)';
    ctx.lineWidth = 1.3 * s;
    ctx.strokeRect(27 * s, 27 * s, w - 54 * s, h - 54 * s);

    drawCornerOrnament(ctx, 18 * s, 18 * s, 1, 1, s, ink);
    drawCornerOrnament(ctx, w - 18 * s, 18 * s, -1, 1, s, ink);
    drawCornerOrnament(ctx, 18 * s, h - 18 * s, 1, -1, s, ink);
    drawCornerOrnament(ctx, w - 18 * s, h - 18 * s, -1, -1, s, ink);
  } else if (frame.style === 'parchment') {
    ctx.strokeStyle = 'rgba(86, 68, 41, 0.72)';
    ctx.lineWidth = 3 * s;
    ctx.strokeRect(18 * s, 18 * s, w - 36 * s, h - 36 * s);
    ctx.lineWidth = 1.2 * s;
    ctx.strokeRect(26 * s, 26 * s, w - 52 * s, h - 52 * s);
  } else if (frame.style === 'minimal') {
    ctx.strokeStyle = 'rgba(46, 48, 52, 0.55)';
    ctx.lineWidth = 2 * s;
    ctx.strokeRect(14 * s, 14 * s, w - 28 * s, h - 28 * s);
  }

  if (frame.showTitle && name) {
    const title = name.toLocaleUpperCase('pt-BR');
    const sub = frame.subtitle ? String(frame.subtitle).trim() : '';
    ctx.font = `700 ${Math.round(28 * s)}px 'Cinzel', Georgia, serif`;
    const tw = ctx.measureText(title).width;
    const boxW = Math.max(240 * s, tw + 80 * s);
    const boxH = (sub ? 66 : 48) * s;
    const bx = w / 2 - boxW / 2;
    const by = 24 * s;

    if (frame.style === 'ornate' || frame.style === 'parchment') {
      ctx.fillStyle = 'rgba(241, 231, 204, 0.9)';
      ctx.strokeStyle = '#4e3b24';
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.roundRect?.(bx, by, boxW, boxH, 6 * s) ?? ctx.rect(bx, by, boxW, boxH);
      ctx.fill();
      ctx.stroke();

      ctx.lineWidth = 1 * s;
      ctx.strokeRect(bx + 5 * s, by + 5 * s, boxW - 10 * s, boxH - 10 * s);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3b2b18';
    ctx.strokeStyle = 'rgba(242, 232, 205, 0.85)';
    ctx.lineWidth = 3.5 * s;
    const ty = sub ? by + 23 * s : by + boxH / 2;
    if (frame.style === 'minimal') ctx.strokeText(title, w / 2, ty);
    ctx.fillText(title, w / 2, ty);

    if (sub) {
      ctx.font = `italic 500 ${Math.round(14 * s)}px 'Cormorant Garamond', Georgia, serif`;
      ctx.fillStyle = '#624b30';
      ctx.fillText(sub, w / 2, by + 48 * s);
    }
  }

  if (frame.compass?.visible) {
    drawCompassRose(
      ctx,
      frame.compass.x ?? w - 100,
      frame.compass.y ?? h - 100,
      frame.compass.size || 72,
      frame.compass.style || 'classic'
    );
  }

  drawScaleBar(ctx, doc, s);
  ctx.restore();
}
