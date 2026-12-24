// Rasterises the icon (a shield with a pause mark) to the three PNG sizes Chrome wants.
import fs from 'node:fs';
import { encodePNG } from './png.js';

function colour(x, y) {   // design space 0..128
  const rr = (cx, cy, w, h, r) => { const dx = Math.max(Math.abs(x - cx) - w / 2 + r, 0), dy = Math.max(Math.abs(y - cy) - h / 2 + r, 0); return dx * dx + dy * dy <= r * r; };
  if (!rr(64, 64, 128, 128, 28)) return [79, 70, 229];   // RGB only, so fill the corners rather than leave them white
  // shield: a rounded top and a curved point at the bottom
  const inShield = y >= 22 && y <= 108 && Math.abs(x - 64) <= (y < 70 ? 38 : 38 * Math.sqrt(Math.max(0, (108 - y) / 38)));
  if (inShield) {
    if ((rr(52, 64, 10, 32, 3) || rr(76, 64, 10, 32, 3))) return [79, 70, 229];
    return [255, 255, 255];
  }
  return [79, 70, 229];
}

for (const size of [16, 48, 128]) {
  const rgb = new Uint8Array(size * size * 3), S = 4;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const c = colour(((px + (sx + 0.5) / S) / size) * 128, ((py + (sy + 0.5) / S) / size) * 128) ?? [255, 255, 255];
      r += c[0]; g += c[1]; b += c[2];
    }
    const i = (py * size + px) * 3;
    rgb[i] = r / S / S; rgb[i + 1] = g / S / S; rgb[i + 2] = b / S / S;
  }
  fs.writeFileSync(`icons/icon-${size}.png`, encodePNG(size, size, rgb));
}
console.log('icons written');
