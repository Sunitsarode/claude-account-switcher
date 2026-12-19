// Draws images/icon.png (128x128): two overlapping person shapes on a
// rounded square. No dependencies. Run: npm run icon
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 128, H = 128, SS = 4; // 4x4 supersampling for smooth edges
const BG = [37, 99, 235];       // blue
const BACK = [147, 197, 253];   // light blue (second account)
const FRONT = [255, 255, 255];  // white (active account)

const inRoundRect = (x, y, r) => {
  const cx = Math.min(Math.max(x, r), W - r), cy = Math.min(Math.max(y, r), H - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
// A person: head circle plus a half-ellipse for shoulders.
const inPerson = (x, y, ox, oy, s) => {
  const head = (x - ox) ** 2 + (y - oy) ** 2 <= (13 * s) ** 2;
  const by = oy + 46 * s;
  const body = y <= by && ((x - ox) / (26 * s)) ** 2 + ((y - by) / (26 * s)) ** 2 <= 1;
  return head || body;
};
const ring = (x, y, ox, oy, s, w) => // outline around the front person, to separate the two
  !inPerson(x, y, ox, oy, s) &&
  [[w, 0], [-w, 0], [0, w], [0, -w], [w, w], [-w, -w], [w, -w], [-w, w]].some(([dx, dy]) => inPerson(x + dx, y + dy, ox, oy, s));

function sample(x, y) {
  if (!inRoundRect(x, y, 24)) return null;
  if (inPerson(x, y, 76, 64, 1)) return FRONT;
  if (ring(x, y, 76, 64, 1, 5)) return BG;
  if (inPerson(x, y, 50, 46, 0.85)) return BACK;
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
