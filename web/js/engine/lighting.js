/** Raycast 2D simples de iluminação recortada por segmentos de parede. */
function raySegmentIntersect(ox, oy, dx, dy, x1, y1, x2, y2) {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((x1 - ox) * sy - (y1 - oy) * sx) / denom;
  const u = ((x1 - ox) * dy - (y1 - oy) * dx) / denom;
  if (t >= 0 && u >= 0 && u <= 1) return t;
  return null;
}

export function computeLightPolygon(light, walls, rayCount = 96) {
  const blockers = (walls || []).filter((w) => w.light !== 'none' && w.ds !== 'open');
  const pts = [];
  const coneRad = ((light.cone ?? 360) * Math.PI) / 180;
  const startAng = ((light.angle ?? 0) * Math.PI) / 180 - coneRad / 2;
  const steps = Math.max(12, Math.round((rayCount * (light.cone ?? 360)) / 360));
  const fullCircle = (light.cone ?? 360) >= 359;

  if (!fullCircle) pts.push({ x: light.x, y: light.y });
  for (let i = 0; i <= steps; i++) {
    const ang = startAng + (coneRad * i) / steps;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let minT = light.radius;
    if (light.castShadows) {
      for (const w of blockers) {
        const t = raySegmentIntersect(light.x, light.y, dx, dy, w.x1, w.y1, w.x2, w.y2);
        if (t !== null && t < minT) minT = t;
      }
    }
    pts.push({ x: light.x + dx * minT, y: light.y + dy * minT });
  }
  return pts;
}

export function drawLightingLayer(ctx, doc, layer) {
  const amb = layer.ambientLight || { color: '#0b0e1e', darkness: 0.35 };
  const lights = (doc.lights || []).filter((l) => l.layerId === layer.id);
  if (!lights.length && (amb.darkness ?? 0) <= 0.01) return;

  const off = document.createElement('canvas');
  off.width = doc.width;
  off.height = doc.height;
  const lctx = off.getContext('2d');
  lctx.fillStyle = amb.color || '#0b0e1e';
  lctx.globalAlpha = Math.max(0, Math.min(0.92, amb.darkness ?? 0.35));
  lctx.fillRect(0, 0, doc.width, doc.height);

  lctx.globalCompositeOperation = 'destination-out';
  for (const lt of lights) {
    const poly = computeLightPolygon(lt, doc.walls);
    if (poly.length < 3) continue;
    lctx.save();
    lctx.beginPath();
    poly.forEach((p, idx) => (idx === 0 ? lctx.moveTo(p.x, p.y) : lctx.lineTo(p.x, p.y)));
    lctx.closePath();
    lctx.clip();

    const g = lctx.createRadialGradient(lt.x, lt.y, 4, lt.x, lt.y, lt.radius);
    g.addColorStop(0, `rgba(0,0,0,${Math.max(0.1, Math.min(1, lt.intensity ?? 0.85))})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = g;
    lctx.fillRect(lt.x - lt.radius, lt.y - lt.radius, lt.radius * 2, lt.radius * 2);
    lctx.restore();
  }

  ctx.save();
  ctx.drawImage(off, 0, 0);
  // Brilho colorido aditivo suave
  ctx.globalCompositeOperation = 'screen';
  for (const lt of lights) {
    const g = ctx.createRadialGradient(lt.x, lt.y, 2, lt.x, lt.y, lt.radius * 0.85);
    g.addColorStop(0, lt.color || '#ffb454');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = (lt.intensity ?? 0.85) * 0.28;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lt.x, lt.y, lt.radius * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
