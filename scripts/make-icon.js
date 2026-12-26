// Draws images/icon.png (256x256): three accounts, one behind the other, each a
// person whose head is a starburst, with a small "s" for Shreem on the front one.
// The starburst is our own shape (8 even rays), not Anthropic's logo.
// No dependencies. Run: npm run icon
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 256, H = 256, SS = 4; // 4x4 supersampling for smooth edges
const BG = [38, 34, 32];        // warm near-black
const BACK = [158, 88, 64];     // the other accounts
const FRONT = [226, 125, 88];   // active account, clay orange
const LETTER = [255, 247, 240]; // the "s"

// Distance from a point to a line segment.
const segDist = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

const RAYS = 8;
// Signed distance to a person at (ox, oy = centre of the head), scale s: below 0 is inside.
const person = (x, y, ox, oy, s) => {
  const px = (x - ox) / s, py = (y - oy) / s;
  // Head: fold all rays onto one, a rounded bar from the centre.
  const step = (2 * Math.PI) / RAYS;
  const a = Math.atan2(py, px), f = a - Math.round(a / step) * step, r = Math.hypot(px, py);
  const head = segDist(r * Math.cos(f), r * Math.sin(f), [0, 0], [33, 0]) - 6.5;
  // Shoulders: a half disc with rounded corners.
  const R = 54, c = 8, by = 108;
  const body = Math.hypot(Math.max(Math.hypot(px, Math.min(py - (by - c), 0)) - (R - c), 0), Math.max(py - (by - c), 0)) - c;
  return Math.min(head, body) * s;
};

// The "s": two arcs, as a chain of points.
const S = [];
const SX = 128, SY = 183, SR = 9.5;
for (let d = -25; d >= -270; d -= 12) S.push([SX + SR * 1.15 * Math.cos((d * Math.PI) / 180), SY - SR + SR * Math.sin((d * Math.PI) / 180)]);
for (let d = -90; d <= 155; d += 12) S.push([SX + SR * 1.15 * Math.cos((d * Math.PI) / 180), SY + SR + SR * Math.sin((d * Math.PI) / 180)]);
const inS = (x, y) => S.some((p, i) => i && segDist(x, y, S[i - 1], p) <= 3.6);

const inRoundRect = (x, y, r) => {
  const cx = Math.min(Math.max(x, r), W - r), cy = Math.min(Math.max(y, r), H - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

function sample(x, y) {
  if (!inRoundRect(x, y, 52)) return null;
  const front = person(x, y, 128, 92, 1.08);
  if (front <= 0) return inS(x, y) ? LETTER : FRONT;
  if (front <= 7) return BG; // gap that separates the front person
  if (person(x, y, 51, 100, 0.68) <= 0) return BACK;
  if (person(x, y, 205, 100, 0.68) <= 0) return BACK;
  return BG;
}

const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0; // filter: none
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const o = y * (W * 4 + 1) + 1 + x * 4;
    raw[o] = a ? Math.round(r / a) : 0;
    raw[o + 1] = a ? Math.round(g / a) : 0;
    raw[o + 2] = a ? Math.round(b / a) : 0;
    raw[o + 3] = Math.round((255 * a) / (SS * SS));
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'images', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');
