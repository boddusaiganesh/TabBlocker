// Renders the shield icon to PNG with 4x supersampling, no dependencies.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
const inside = (poly, x, y) => { let hit = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [c, d] = poly[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit; } return hit; };
const shield = [[.5,.14],[.82,.27],[.82,.5],[.78,.64],[.68,.76],[.5,.87],[.32,.76],[.22,.64],[.18,.5],[.18,.27]];
function pixel(x, y) {
  const r = .23, dx = Math.max(r - x, x - (1 - r), 0), dy = Math.max(r - y, y - (1 - r), 0);
  if (Math.hypot(dx, dy) > r) return [0, 0, 0, 0];
  const bg = [Math.round(139 - 60 * y), Math.round(124 - 70 * y), Math.round(255 - 40 * y), 255];
  if (!inside(shield, x, y)) return bg;
  const body = x > .37 && x < .63 && y > .47 && y < .66;
  const d = Math.hypot(x - .5, y - .44);
  const shackle = (y <= .44 && d < .11 && d > .055) || (y > .44 && y < .48 && Math.abs(Math.abs(x - .5) - .0825) < .0275);
  return body || shackle ? bg : [255, 255, 255, 255];
}
mkdirSync('extension/icons', { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0, 0];
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const p = pixel((x + (sx + .5) / 4) / size, (y + (sy + .5) / 4) / size);
      for (let i = 0; i < 3; i++) sum[i] += p[i] * p[3]; sum[3] += p[3];
    }
    const o = y * (size * 4 + 1) + 1 + x * 4;
    for (let i = 0; i < 3; i++) raw[o + i] = sum[3] ? Math.round(sum[i] / sum[3]) : 0;
    raw[o + 3] = Math.round(sum[3] / 16);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  writeFileSync(`extension/icons/${size}.png`, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
