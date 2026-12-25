import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function roundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function ringSDF(px, py, cx, cy, r, t) {
  return Math.abs(Math.hypot(px - cx, py - cy) - r) - t;
}

// Crisp geometric "9" SDF made of a top loop + right vertical stem + curved tail
function inNine(px, py, cx, cy, s) {
  const x = (px - cx) / s;
  const y = (py - cy) / s;
  const loop = ringSDF(x, y, 0, -0.22, 0.24, 0.11);
  // Right curved tail descending down
  const stem = Math.abs(x - 0.22) - 0.105;
  const inStemY = y > -0.22 && y < 0.34;
  const tailArc = ringSDF(x, y, -0.02, 0.26, 0.245, 0.105);
  const inTail = x > -0.28 && x < 0.32 && y > 0.20 && y < 0.58;
  return (loop < 0) || (stem < 0 && inStemY) || (tailArc < 0 && inTail);
}

function rot(px, py, cx, cy, deg) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const x = px - cx, y = py - cy;
  return [cx + x * c - y * s, cy + x * s + y * c];
}

function renderPNG(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const bg = [0x34, 0x57, 0x47];       // Deep pine felt
  const bgDark = [0x21, 0x39, 0x2f];
  const ivory = [0xfb, 0xf9, 0xf4];
  const backCard = [0xe8, 0xe2, 0xd4];
  const border = [0xc9, 0xc0, 0xae];
  const gold = [0xd8, 0xa4, 0x48];
  const crimson = [0xb8, 0x32, 0x27];
  const ink = [0x24, 0x22, 0x1e];

  const ss = 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const rad = Math.hypot(u - 0.5, v - 0.5);
          const t = Math.min(1, rad / 0.72);
          let col = [
            bg[0] + (bgDark[0] - bg[0]) * t * 0.6,
            bg[1] + (bgDark[1] - bg[1]) * t * 0.6,
            bg[2] + (bgDark[2] - bg[2]) * t * 0.6
          ];

          // Subtle gauge ring around edge representing 0 -> 99 dial
          const outerRing = ringSDF(u, v, 0.5, 0.5, 0.43, 0.015);
          if (outerRing < 0) col = gold;

          // Back tilted card (representing K = 99 killer card)
          const [bx, by] = rot(u, v, 0.40, 0.53, -15);
          const dBack = roundedRect(bx, by, 0.40, 0.53, 0.19, 0.27, 0.038);
          if (dBack < 0) {
            col = dBack > -0.012 ? border : backCard;
            const inner = roundedRect(bx, by, 0.40, 0.53, 0.15, 0.225, 0.02);
            if (inner > -0.008 && inner < 0) col = crimson;
          }

          // Front upright ivory card with bold "99"
          const [fx, fy] = rot(u, v, 0.55, 0.49, 6);
          const dShadow = roundedRect(fx - 0.016, fy - 0.02, 0.55, 0.49, 0.23, 0.295, 0.042);
          if (dShadow < 0 && roundedRect(fx, fy, 0.55, 0.49, 0.23, 0.295, 0.042) >= 0) {
            col = [col[0] * 0.58, col[1] * 0.58, col[2] * 0.58];
          }
          const dFront = roundedRect(fx, fy, 0.55, 0.49, 0.23, 0.295, 0.042);
          if (dFront < 0) {
            col = dFront > -0.013 ? border : ivory;
            // Subtle inner danger bar along top
            if (fy > 0.225 && fy < 0.265 && fx > 0.36 && fx < 0.74) col = crimson;
            // Bold "99"
            if (inNine(fx, fy, 0.46, 0.52, 0.20)) col = ink;
            if (inNine(fx, fy, 0.64, 0.52, 0.20)) col = crimson;
          }

          rAcc += col[0]; gAcc += col[1]; bAcc += col[2];
        }
      }
      const off = y * (size * 3 + 1) + 1 + x * 3;
      raw[off] = Math.round(rAcc / (ss * ss));
      raw[off + 1] = Math.round(gAcc / (ss * ss));
      raw[off + 2] = Math.round(bAcc / (ss * ss));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`icons/app-${n}.png`, renderPNG(n));
}
console.log('Generated ninety-nine icons: 180, 192, 512');
