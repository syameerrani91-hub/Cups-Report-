// Colour helpers shared by the report model and the exporters.
// tint(hex, f): f > 0 lightens towards white, f < 0 darkens towards black.
export function tint(hex, f) {
  const m = String(hex || '').replace('#', '').match(/^([0-9a-f]{6})$/i);
  if (!m) return '#555555';
  const n = parseInt(m[1], 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const out = c.map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
  return '#' + out.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

// Strong accent colour with the same hue: pale fills (e.g. #FFF2CC) become a
// readable saturated tone (amber), strong fills are kept as they are.
export function accent(hex) {
  const n = parseInt(String(hex || '').replace('#', ''), 16);
  if (!Number.isFinite(n)) return '#555555';
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum < 0.75) return '#' + String(hex).replace('#', '').toUpperCase();
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (!d) return '#555555';
  const s = 0.7, l = 0.42;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
