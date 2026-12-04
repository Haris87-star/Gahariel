import { DomainRuleError } from './phase3.js';

export const MEDIA_MAX_BYTES = {
  'image/jpeg': 5 * 1024 * 1024,
  'image/png': 5 * 1024 * 1024,
  'image/webp': 5 * 1024 * 1024,
  'application/pdf': 10 * 1024 * 1024,
  'audio/webm': 2 * 1024 * 1024,
  'audio/ogg': 2 * 1024 * 1024,
} as const;

export type SupportedMediaMime = keyof typeof MEDIA_MAX_BYTES;

/**
 * Validates actual file magic bytes against declared MIME type and rejects HTML/SVG/executables.
 */
export function validateMediaMagicBytes(bytes: Uint8Array, declaredMime: SupportedMediaMime): void {
  const maxBytes = MEDIA_MAX_BYTES[declaredMime];
  if (bytes.byteLength === 0) {
    throw new DomainRuleError('EMPTY_MEDIA_PAYLOAD', 'Uploaded media payload is empty.');
  }
  if (bytes.byteLength > maxBytes) {
    throw new DomainRuleError(
      'MEDIA_SIZE_EXCEEDED',
      `Media exceeds maximum allowed size (${String(maxBytes)} bytes) for ${declaredMime}.`,
    );
  }

  // Reject HTML / SVG / XML / script disguises regardless of declared MIME
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(256, bytes.byteLength)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<script')
  ) {
    throw new DomainRuleError(
      'UNSAFE_ACTIVE_CONTENT',
      'HTML, SVG, XML, and active script content are prohibited.',
    );
  }

  if (declaredMime === 'image/jpeg') {
    if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw new DomainRuleError('INVALID_JPEG_MAGIC', 'File content is not a valid JPEG image.');
    }
  } else if (declaredMime === 'image/png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.byteLength < 8 || sig.some((b, i) => bytes[i] !== b)) {
      throw new DomainRuleError('INVALID_PNG_MAGIC', 'File content is not a valid PNG image.');
    }
  } else if (declaredMime === 'image/webp') {
    if (
      bytes.byteLength < 12 ||
      bytes[0] !== 0x52 ||
      bytes[1] !== 0x49 ||
      bytes[2] !== 0x46 ||
      bytes[3] !== 0x46 ||
      bytes[8] !== 0x57 ||
      bytes[9] !== 0x45 ||
      bytes[10] !== 0x42 ||
      bytes[11] !== 0x50
    ) {
      throw new DomainRuleError('INVALID_WEBP_MAGIC', 'File content is not a valid WebP image.');
    }
  } else if (declaredMime === 'application/pdf') {
    if (
      bytes.byteLength < 5 ||
      bytes[0] !== 0x25 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x44 ||
      bytes[3] !== 0x46 ||
      bytes[4] !== 0x2d
    ) {
      throw new DomainRuleError('INVALID_PDF_MAGIC', 'File content is not a valid PDF document.');
    }
  } else if (declaredMime === 'audio/webm') {
    if (
      bytes.byteLength < 4 ||
      bytes[0] !== 0x1a ||
      bytes[1] !== 0x45 ||
      bytes[2] !== 0xdf ||
      bytes[3] !== 0xa3
    ) {
      throw new DomainRuleError(
        'INVALID_WEBM_MAGIC',
        'File content is not a valid WebM audio clip.',
      );
    }
  } else if (declaredMime === 'audio/ogg') {
    if (
      bytes.byteLength < 4 ||
      bytes[0] !== 0x4f ||
      bytes[1] !== 0x67 ||
      bytes[2] !== 0x67 ||
      bytes[3] !== 0x53
    ) {
      throw new DomainRuleError('INVALID_OGG_MAGIC', 'File content is not a valid Ogg audio clip.');
    }
  }
}

/**
 * Strips JPEG APP1 (EXIF / GPS / XMP) and COM segments in-memory cleanly without external libs.
 */
export function stripJpegExifMetadata(bytes: Uint8Array): {
  sanitized: Uint8Array;
  strippedSegments: number;
} {
  validateMediaMagicBytes(bytes, 'image/jpeg');
  const out: number[] = [0xff, 0xd8];
  let offset = 2;
  let strippedSegments = 0;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      throw new DomainRuleError('MALFORMED_JPEG', 'Unexpected byte alignment inside JPEG stream.');
    }
    const marker = bytes[offset + 1]!;
    if (marker === 0xda) {
      // Start of Scan (SOS) -> copy rest of entropy-coded stream verbatim
      for (let i = offset; i < bytes.length; i++) out.push(bytes[i]!);
      break;
    }
    if (marker === 0xd9) {
      out.push(0xff, 0xd9);
      break;
    }
    if (offset + 3 >= bytes.length) break;
    const segLen = ((bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
    if (segLen < 2 || offset + 2 + segLen > bytes.length) {
      throw new DomainRuleError('MALFORMED_JPEG', 'Invalid JPEG segment length.');
    }

    // Strip APP1..APP13 (EXIF, GPS, XMP, IPTC) and COM (0xFE) comments; keep APP0 (JFIF) & SOF/DHT/DQT
    const isMetadataMarker = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadataMarker) {
      strippedSegments += 1;
    } else {
      for (let i = offset; i < offset + 2 + segLen; i++) out.push(bytes[i]!);
    }
    offset += 2 + segLen;
  }

  return { sanitized: new Uint8Array(out), strippedSegments };
}

/**
 * Strips PNG ancillary metadata chunks (eXIf, tEXt, zTXt, iTXt) while preserving IHDR/IDAT/IEND.
 */
export function stripPngMetadataChunks(bytes: Uint8Array): {
  sanitized: Uint8Array;
  strippedChunks: number;
} {
  validateMediaMagicBytes(bytes, 'image/png');
  const out: number[] = Array.from(bytes.subarray(0, 8));
  let offset = 8;
  let strippedChunks = 0;

  while (offset + 8 <= bytes.length) {
    const length =
      ((bytes[offset]! << 24) |
        (bytes[offset + 1]! << 16) |
        (bytes[offset + 2]! << 8) |
        bytes[offset + 3]!) >>>
      0;
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    const totalChunkBytes = 12 + length;
    if (offset + totalChunkBytes > bytes.length) {
      throw new DomainRuleError('MALFORMED_PNG', 'Truncated PNG chunk.');
    }

    if (type === 'eXIf' || type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      strippedChunks += 1;
    } else {
      for (let i = offset; i < offset + totalChunkBytes; i++) out.push(bytes[i]!);
    }
    offset += totalChunkBytes;
    if (type === 'IEND') break;
  }

  return { sanitized: new Uint8Array(out), strippedChunks };
}

/**
 * Strips EXIF / XMP / ICCP RIFF chunks from WebP images while keeping VP8/VP8L/VP8X/ALPH/ANIM payloads.
 */
export function stripWebpMetadataChunks(bytes: Uint8Array): {
  sanitized: Uint8Array;
  strippedChunks: number;
} {
  validateMediaMagicBytes(bytes, 'image/webp');
  const out: number[] = [];
  // Keep 12-byte RIFF....WEBP header (size updated below)
  for (let i = 0; i < 12; i++) out.push(bytes[i]!);

  let offset = 12;
  let strippedChunks = 0;
  while (offset + 8 <= bytes.length) {
    const fourcc = String.fromCharCode(
      bytes[offset]!,
      bytes[offset + 1]!,
      bytes[offset + 2]!,
      bytes[offset + 3]!,
    );
    const chunkSize =
      bytes[offset + 4]! |
      (bytes[offset + 5]! << 8) |
      (bytes[offset + 6]! << 16) |
      (bytes[offset + 7]! << 24);
    const paddedSize = chunkSize + (chunkSize % 2);
    const total = 8 + paddedSize;
    if (chunkSize < 0 || offset + total > bytes.length) {
      throw new DomainRuleError('MALFORMED_WEBP', 'Truncated WebP RIFF chunk.');
    }
    if (fourcc === 'EXIF' || fourcc === 'XMP ' || fourcc === 'ICCP') {
      strippedChunks += 1;
    } else {
      for (let i = offset; i < offset + total; i++) out.push(bytes[i]!);
    }
    offset += total;
  }

  const riffSize = out.length - 8;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >> 8) & 0xff;
  out[6] = (riffSize >> 16) & 0xff;
  out[7] = (riffSize >> 24) & 0xff;

  return { sanitized: new Uint8Array(out), strippedChunks };
}

/**
 * Draft-Only Receipt OCR Adapter Contract (disabled/deferred while zero-cost policy active).
 */
export interface ReceiptOcrExtractionDraft {
  adapterStatus: 'disabled_deferred' | 'local_draft_only';
  confirmed: false;
  supplierName?: string;
  invoiceRef?: string;
  purchaseDate?: string;
  totalPaise?: number;
  warnings: string[];
}

export function runDisabledDeferredReceiptOcr(): ReceiptOcrExtractionDraft {
  return {
    adapterStatus: 'disabled_deferred',
    confirmed: false,
    warnings: [
      'Receipt OCR is deferred while cloud storage & OCR providers are disabled under the ₹0 infrastructure policy.',
    ],
  };
}
