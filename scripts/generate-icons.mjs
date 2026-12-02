import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve('apps/web/public/icons');
fs.mkdirSync(outDir, { recursive: true });

// Official Imperial Noir colors
const BG = [0x10, 0x11, 0x13, 0xff];
const BRONZE = [0xc6, 0xa4, 0x77, 0xff];
const IVORY = [0xf1, 0xed, 0xe6, 0xff];

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function drawThickSegment(pixels, size, x0, y0, x1, y1, thickness, color) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
  const r = thickness / 2;
  for (let s = 0; s <= steps; s += 1) {
    const t = steps === 0 ? 0 : s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(size - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(size - 1, Math.ceil(cy + r));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
          const idx = (y * size + x) * 4;
          pixels[idx] = color[0];
          pixels[idx + 1] = color[1];
          pixels[idx + 2] = color[2];
          pixels[idx + 3] = color[3];
        }
      }
    }
  }
}

function renderMonogramPng(size) {
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    pixels[i * 4] = BG[0];
    pixels[i * 4 + 1] = BG[1];
    pixels[i * 4 + 2] = BG[2];
    pixels[i * 4 + 3] = BG[3];
  }

  const s = (v) => (v / 64) * size;
  const border = Math.max(2, size * 0.032);
  const stroke = Math.max(3, size * 0.05);

  // Outer architectural frame
  drawThickSegment(pixels, size, s(6), s(6), s(58), s(6), border, BRONZE);
  drawThickSegment(pixels, size, s(58), s(6), s(58), s(58), border, BRONZE);
  drawThickSegment(pixels, size, s(58), s(58), s(6), s(58), border, BRONZE);
  drawThickSegment(pixels, size, s(6), s(58), s(6), s(6), border, BRONZE);

  // Top datum line
  drawThickSegment(pixels, size, s(15), s(12), s(49), s(12), Math.max(2, size * 0.022), BRONZE);

  // Left N (Brushed Bronze)
  drawThickSegment(pixels, size, s(15), s(48), s(15), s(16), stroke, BRONZE);
  drawThickSegment(pixels, size, s(15), s(16), s(31), s(44), stroke, BRONZE);
  drawThickSegment(pixels, size, s(31), s(44), s(31), s(16), stroke, BRONZE);

  // Right N (Pearl Ivory)
  drawThickSegment(pixels, size, s(33), s(48), s(33), s(20), stroke, IVORY);
  drawThickSegment(pixels, size, s(33), s(20), s(49), s(48), stroke, IVORY);
  drawThickSegment(pixels, size, s(49), s(48), s(49), s(16), stroke, IVORY);

  const stride = 1 + size * 4;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * stride] = 0; // filter None
    raw.set(pixels.subarray(y * size * 4, (y + 1) * size * 4), y * stride + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(outDir, 'icon-192.png'), renderMonogramPng(192));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), renderMonogramPng(512));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderMonogramPng(180));
console.log('Generated PNG icons in apps/web/public/icons');
