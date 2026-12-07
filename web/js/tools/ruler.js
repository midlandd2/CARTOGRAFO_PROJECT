/** Régua de Viagem RPG: converte distância em pixels para distância real e tempos de viagem. */

export function parseScaleLabel(scaleLabel = '50 km') {
  const m = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(String(scaleLabel || '50 km').trim());
  const value = m ? Math.max(0.1, parseFloat(m[1].replace(',', '.'))) : 50;
  const unit = m && m[2] ? m[2].trim() : 'km';
  return { value, unit };
}

function unitToKmFactor(unit) {
  const u = unit.toLowerCase();
  if (u.startsWith('mi')) return 1.60934;
  if (u.startsWith('légua') || u.startsWith('legua')) return 4.828;
  if (u === 'm' || u.startsWith('metro')) return 0.001;
  if (u.startsWith('ft') || u.startsWith('pé')) return 0.0003048;
  return 1;
}

export function formatTravelDuration(hours) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 12) return `${hours.toFixed(1)} h`;
  const days = hours / 8; // 8h de marcha/dia padrão RPG
  return `${days.toFixed(1)} dias (${Math.round(hours)}h)`;
}

export function computeTravelMetrics(points, grid = {}) {
  const segments = [];
  let totalPx = 0;
  const cellPx = Math.max(16, grid?.cellPx || 80);
  const { value, unit } = parseScaleLabel(grid?.scaleLabel || '50 km');

  for (let i = 0; i < (points?.length || 0) - 1; i++) {
    const px = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    totalPx += px;
    const segDist = (px / cellPx) * value;
    segments.push({ index: i, px, distance: segDist, unit });
  }

  const totalDistance = (totalPx / cellPx) * value;
  const km = totalDistance * unitToKmFactor(unit);

  return {
    totalPx,
    totalDistance,
    unit,
    totalKm: km,
    segments,
    travel: {
      foot: formatTravelDuration(km / 4.0),       // 32 km/dia (4 km/h)
      forced: formatTravelDuration(km / 5.5),     // 44 km/dia
      mounted: formatTravelDuration(km / 8.0),    // 64 km/dia
      wagon: formatTravelDuration(km / 3.0),      // 24 km/dia
      ship: formatTravelDuration(km / 14.0),      // 112 km/dia (~8h) ou navegação contínua
    },
  };
}
