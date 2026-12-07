/** Desenho e snap de grade (quadrada / hexagonal) e molduras / rosa dos ventos. */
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
  ctx.globalAlpha = Math.max(0, Math.min(1, grid.opacity ?? 0.25));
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

export function drawFrameAndCompass(ctx, doc) {
  const { frame, width: w, height: h, name } = doc;
  if (!frame || frame.style === 'none') return;

  ctx.save();
  const s = Math.max(0.7, w / 1600);
  if (frame.style === 'parchment' || frame.style === 'ornate') {
    ctx.strokeStyle = 'rgba(86, 68, 41, 0.68)';
    ctx.lineWidth = 3 * s;
    ctx.strokeRect(18 * s, 18 * s, w - 36 * s, h - 36 * s);
    ctx.lineWidth = 1.2 * s;
    ctx.strokeRect(26 * s, 26 * s, w - 52 * s, h - 52 * s);
  } else if (frame.style === 'minimal') {
    ctx.strokeStyle = 'rgba(200, 195, 180, 0.45)';
    ctx.lineWidth = 2 * s;
    ctx.strokeRect(14 * s, 14 * s, w - 28 * s, h - 28 * s);
  }

  if (frame.showTitle && name) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(32 * s)}px Georgia, serif`;
    ctx.lineWidth = 4 * s;
    ctx.strokeStyle = 'rgba(232, 222, 194, 0.8)';
    ctx.strokeText(name.toLocaleUpperCase('pt-BR'), w / 2, 68 * s);
    ctx.fillStyle = '#4e3c24';
    ctx.fillText(name.toLocaleUpperCase('pt-BR'), w / 2, 68 * s);
  }

  if (frame.compass?.visible) {
    const cx = frame.compass.x ?? w - 100;
    const cy = frame.compass.y ?? h - 100;
    const r = (frame.compass.size || 72) * 0.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#5a462c';
    ctx.fillStyle = 'rgba(235, 224, 196, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ponteiro Norte
    ctx.fillStyle = '#7a3527';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.88);
    ctx.lineTo(r * 0.22, 0);
    ctx.lineTo(-r * 0.22, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#4e3c24';
    ctx.beginPath();
    ctx.moveTo(0, r * 0.88);
    ctx.lineTo(r * 0.22, 0);
    ctx.lineTo(-r * 0.22, 0);
    ctx.closePath();
    ctx.fill();

    ctx.font = `700 ${Math.max(11, Math.round(r * 0.34))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N', 0, -r * 1.12);
    ctx.restore();
  }
  ctx.restore();
}
