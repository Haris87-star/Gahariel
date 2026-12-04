/**
 * Minimal standards-compliant QR Code generator (Byte mode, ECC Level M, Versions 1..7)
 * with zero third-party dependencies, producing deterministic SVG rects for business profile sharing.
 */

interface VersionSpec {
  version: number;
  size: number;
  ecCodewordsPerBlock: number;
  blocks: number[];
  alignment: number[];
}

const VERSION_SPECS: VersionSpec[] = [
  { version: 1, size: 21, ecCodewordsPerBlock: 10, blocks: [16], alignment: [] },
  { version: 2, size: 25, ecCodewordsPerBlock: 16, blocks: [28], alignment: [6, 18] },
  { version: 3, size: 29, ecCodewordsPerBlock: 26, blocks: [44], alignment: [6, 22] },
  { version: 4, size: 33, ecCodewordsPerBlock: 18, blocks: [32, 32], alignment: [6, 26] },
  { version: 5, size: 37, ecCodewordsPerBlock: 24, blocks: [43, 43], alignment: [6, 30] },
  { version: 6, size: 41, ecCodewordsPerBlock: 16, blocks: [27, 27, 27, 27], alignment: [6, 34] },
  {
    version: 7,
    size: 45,
    ecCodewordsPerBlock: 18,
    blocks: [31, 31, 31, 31],
    alignment: [6, 22, 38],
  },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  const logA = GF_LOG[a] ?? 0;
  const logB = GF_LOG[b] ?? 0;
  return GF_EXP[logA + logB] ?? 0;
}

function buildGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const root = GF_EXP[i] ?? 1;
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      const coeff = poly[j] ?? 0;
      next[j] = (next[j] ?? 0) ^ coeff;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(coeff, root);
    }
    poly = next;
  }
  return poly;
}

function computeEcc(data: number[], ecLen: number): number[] {
  const gen = buildGeneratorPoly(ecLen);
  const work = [...data, ...new Array<number>(ecLen).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const factor = work[i] ?? 0;
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      work[i + j] = (work[i + j] ?? 0) ^ gfMul(gen[j] ?? 0, factor);
    }
  }
  return work.slice(data.length);
}

function computeFormatBits(mask: number): number {
  // Error correction M = 00 -> 5-bit payload = (0b00 << 3) | mask
  const data = mask & 0b111;
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >> bit) & 1) {
      rem ^= 0x537 << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let bit = 17; bit >= 12; bit -= 1) {
    if ((rem >> bit) & 1) {
      rem ^= 0x1f25 << (bit - 12);
    }
  }
  return (version << 12) | rem;
}

function applyMaskPattern(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

export interface QrMatrix {
  size: number;
  version: number;
  modules: boolean[][];
}

/**
 * Generates a deterministic QR matrix for ASCII/UTF-8 payloads (up to 122 UTF-8 bytes at ECC M).
 */
export function buildQrMatrix(text: string): QrMatrix {
  const bytes = Array.from(new TextEncoder().encode(text)).slice(0, 122);
  const totalDataCapacity = (spec: VersionSpec) => spec.blocks.reduce((acc, b) => acc + b, 0);
  const spec =
    VERSION_SPECS.find((s) => totalDataCapacity(s) >= bytes.length + 2) ??
    VERSION_SPECS[VERSION_SPECS.length - 1]!;

  const capacity = totalDataCapacity(spec);
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8); // Char count (versions 1..9 use 8 bits)
  for (const b of bytes) pushBits(b, 8);
  const maxBits = capacity * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) {
      val = (val << 1) | (bits[i + j] ?? 0);
    }
    dataCodewords.push(val);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < capacity) {
    dataCodewords.push(padBytes[padIdx % 2] ?? 0xec);
    padIdx += 1;
  }

  // Split blocks & compute ECC
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (const blockLen of spec.blocks) {
    const slice = dataCodewords.slice(offset, offset + blockLen);
    offset += blockLen;
    dataBlocks.push(slice);
    eccBlocks.push(computeEcc(slice, spec.ecCodewordsPerBlock));
  }

  const finalCodewords: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalCodewords.push(blk[i]!);
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const blk of eccBlocks) {
      if (i < blk.length) finalCodewords.push(blk[i]!);
    }
  }

  const bitStream: number[] = [];
  for (const cw of finalCodewords) {
    for (let i = 7; i >= 0; i -= 1) {
      bitStream.push((cw >> i) & 1);
    }
  }

  const n = spec.size;
  const modules: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const reserved: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  const setModule = (r: number, c: number, dark: boolean, lock = true) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r]![c] = dark;
    if (lock) reserved[r]![c] = true;
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter =
          dr >= 0 &&
          dr <= 6 &&
          dc >= 0 &&
          dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6);
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setModule(r, c, inOuter || inInner);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Dark module
  setModule(n - 8, 8, true);

  // Alignment patterns
  for (const rCenter of spec.alignment) {
    for (const cCenter of spec.alignment) {
      if (reserved[rCenter]?.[cCenter]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(rCenter + dr, cCenter + dc, dark);
        }
      }
    }
  }

  // Reserve format info slots & version info slots
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      reserved[8]![i] = true;
      reserved[i]![8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8]![n - 1 - i] = true;
    reserved[n - 1 - i]![8] = true;
  }
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = Boolean((vBits >> i) & 1);
      const a = Math.floor(i / 3);
      const b = n - 11 + (i % 3);
      setModule(a, b, bit);
      setModule(b, a, bit);
    }
  }

  // Place data bits in standard zigzag upward/downward columns
  let bitIdx = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = right + dc;
        if (reserved[r]![c]) continue;
        const bit = bitIdx < bitStream.length ? Boolean(bitStream[bitIdx]) : false;
        bitIdx += 1;
        modules[r]![c] = bit;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and apply best mask
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const trial = modules.map((row, r) =>
      row.map((val, c) => (reserved[r]![c] ? val : val !== applyMaskPattern(mask, r, c))),
    );
    let penalty = 0;
    let darkCount = 0;
    for (let r = 0; r < n; r += 1) {
      let run = 1;
      for (let c = 0; c < n; c += 1) {
        if (trial[r]![c]) darkCount += 1;
        if (c > 0 && trial[r]![c] === trial[r]![c - 1]) {
          run += 1;
        } else {
          if (run >= 5) penalty += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) penalty += 3 + (run - 5);
    }
    const ratioPenalty = Math.abs(Math.round((darkCount * 100) / (n * n)) - 50) * 2;
    penalty += ratioPenalty;
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
  }

  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (!reserved[r]![c] && applyMaskPattern(bestMask, r, c)) {
        modules[r]![c] = !modules[r]![c];
      }
    }
  }

  // Write final format info bits (MSB first = bit 14 down to 0)
  const fmt = computeFormatBits(bestMask);
  for (let i = 0; i <= 5; i += 1) setModule(8, i, Boolean((fmt >> (14 - i)) & 1));
  setModule(8, 7, Boolean((fmt >> 8) & 1));
  setModule(8, 8, Boolean((fmt >> 7) & 1));
  setModule(7, 8, Boolean((fmt >> 6) & 1));
  for (let i = 9; i <= 14; i += 1) setModule(14 - i, 8, Boolean((fmt >> (14 - i)) & 1));
  for (let i = 0; i <= 6; i += 1) setModule(n - 1 - i, 8, Boolean((fmt >> (14 - i)) & 1));
  for (let i = 7; i <= 14; i += 1) setModule(8, n - 15 + i, Boolean((fmt >> (14 - i)) & 1));

  return { size: n, version: spec.version, modules };
}
