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

// WCAG contrast ratio between two hex colours.
function lumOf(hex) {
  const n = parseInt(String(hex || '').replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a, b) { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

// Darkens a text colour (same hue) until it reads on bg at `min` contrast, so it still reads when printed in black and white.
export function readable(fg, bg = '#FFFFFF', min = 4.5) {
  let c = fg;
  for (let f = 0.1; contrast(c, bg) < min && f <= 0.9; f += 0.1) c = tint(fg, -f);
  return c;
}
