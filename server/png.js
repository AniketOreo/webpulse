// A tiny PNG encoder that draws procedural "field photos", so the app has real images
// in three quality levels (and three very different file sizes) without shipping assets.
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

export const SIZES = { hd: [960, 540], md: [480, 270], ld: [240, 135] };

export function renderPhoto(id, quality) {
  const [w, h] = SIZES[quality] || SIZES.md;
  const hue = (id * 47) % 360;
  const sky = hslToRgb(hue, 0.45, 0.72);
  const ground = hslToRgb((hue + 90) % 360, 0.35, 0.38);
  const structure = hslToRgb((hue + 200) % 360, 0.25, 0.3);
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let seed = id * 9973;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const bx0 = Math.floor(w * (0.2 + ((id * 13) % 40) / 100));
  const bw = Math.floor(w * 0.18);
  const by0 = Math.floor(h * 0.38);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const horizon = h * (0.62 + 0.06 * Math.sin((x / w) * Math.PI * 3 + id));
      let c;
      if (x >= bx0 && x < bx0 + bw && y >= by0 && y < horizon + 4) c = structure;
      else if (y < horizon) {
        const k = y / horizon;
        c = [sky[0] * (1 - k * 0.25), sky[1] * (1 - k * 0.2), sky[2] * (1 - k * 0.1)];
      } else c = ground;
      const n = (rand() - 0.5) * 10; // sensor grain keeps the file size realistic
      const o = row + 1 + x * 3;
      raw[o] = Math.max(0, Math.min(255, c[0] + n));
      raw[o + 1] = Math.max(0, Math.min(255, c[1] + n));
      raw[o + 2] = Math.max(0, Math.min(255, c[2] + n));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
