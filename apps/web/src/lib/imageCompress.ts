export type SiteMediaCategory =
  | 'site_cover'
  | 'daily_progress'
  | 'delivery_challan'
  | 'expense_bill';

export interface CompressedSitePhoto {
  dataBase64: string;
  mimeType: 'image/webp' | 'image/jpeg';
  sizeBytes: number;
  width: number;
  height: number;
  previewUrl: string;
}

interface CompressionPreset {
  maxEdgePx: number;
  fallbackEdges: readonly number[];
  qualitySteps: readonly number[];
  qualityFloor: number;
  targetMaxBytes: number;
  hardCapBytes: number;
}

const HARD_CAP_BYTES = 480 * 1024;

function presetForCategory(category: SiteMediaCategory): CompressionPreset {
  if (category === 'delivery_challan' || category === 'expense_bill') {
    return {
      maxEdgePx: 2048,
      fallbackEdges: [1600, 1440],
      qualitySteps: [0.86, 0.8, 0.74],
      qualityFloor: 0.72,
      targetMaxBytes: 420 * 1024,
      hardCapBytes: HARD_CAP_BYTES,
    };
  }
  return {
    maxEdgePx: 1920,
    fallbackEdges: [1600, 1280],
    qualitySteps: [0.84, 0.78, 0.72],
    qualityFloor: 0.7,
    targetMaxBytes: 350 * 1024,
    hardCapBytes: HARD_CAP_BYTES,
  };
}

async function decodeImageSource(
  file: File,
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to load selected image file.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function encodeCanvasAt(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<{ blob: Blob; mimeType: 'image/webp' | 'image/jpeg' } | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        // Browsers without WebP encoder support fall back silently to image/png.
        if (blob.type !== mimeType && blob.type !== 'image/jpeg' && blob.type !== 'image/webp') {
          resolve(null);
          return;
        }
        const resolvedMime: 'image/webp' | 'image/jpeg' =
          blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
        resolve({ blob, mimeType: resolvedMime });
      },
      mimeType,
      quality,
    );
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('Failed to encode compressed image.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Downscales selected site/document photos using Full HD clarity presets:
 * - Site photos (`site_cover` / `daily_progress`): up to 1920px, WebP 0.84 -> 0.72 (floor 0.70), <= 350 KB target, 480 KB hard cap.
 * - Bills & challans (`delivery_challan` / `expense_bill`): up to 2048px, WebP 0.86 -> 0.74 (floor 0.72), <= 420 KB target, 480 KB hard cap.
 */
export async function compressSitePhoto(
  file: File,
  category: SiteMediaCategory = 'daily_progress',
): Promise<CompressedSitePhoto> {
  const preset = presetForCategory(category);
  const source = await decodeImageSource(file);
  try {
    const longest = Math.max(source.width, source.height, 1);
    const edgeCandidates = Array.from(
      new Set([
        Math.min(preset.maxEdgePx, longest),
        ...preset.fallbackEdges.map((edge) => Math.min(edge, longest)),
      ]),
    );
    const qualities = Array.from(new Set([...preset.qualitySteps, preset.qualityFloor]));

    let best: {
      blob: Blob;
      mimeType: 'image/webp' | 'image/jpeg';
      width: number;
      height: number;
    } | null = null;
    let bestUnderHardCap: {
      blob: Blob;
      mimeType: 'image/webp' | 'image/jpeg';
      width: number;
      height: number;
    } | null = null;

    outer: for (let edgeIdx = 0; edgeIdx < edgeCandidates.length; edgeIdx += 1) {
      const targetEdge = edgeCandidates[edgeIdx]!;
      const ratio = targetEdge / longest;
      const width = Math.max(1, Math.round(source.width * ratio));
      const height = Math.max(1, Math.round(source.height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context is unavailable.');
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      source.draw(ctx, width, height);

      for (const mime of ['image/webp', 'image/jpeg'] as const) {
        for (const quality of qualities) {
          const encoded = await encodeCanvasAt(canvas, mime, quality);
          if (!encoded) break;

          const candidate = { blob: encoded.blob, mimeType: encoded.mimeType, width, height };
          if (!best || candidate.blob.size < best.blob.size) {
            best = candidate;
          }
          if (candidate.blob.size <= preset.hardCapBytes) {
            if (!bestUnderHardCap || candidate.blob.size > bestUnderHardCap.blob.size) {
              bestUnderHardCap = candidate;
            }
          }
          if (candidate.blob.size <= preset.targetMaxBytes) {
            bestUnderHardCap = candidate;
            break outer;
          }
        }
      }

      // Preserve Full HD resolution whenever an image already fits within the 480 KB hard cap.
      if (bestUnderHardCap && edgeIdx === 0) {
        break;
      }
    }

    const chosen = bestUnderHardCap ?? best;
    if (!chosen) {
      throw new Error('Could not compress selected image.');
    }

    const dataBase64 = await blobToBase64(chosen.blob);
    const previewUrl = `data:${chosen.mimeType};base64,${dataBase64}`;

    return {
      dataBase64,
      mimeType: chosen.mimeType,
      sizeBytes: chosen.blob.size,
      width: chosen.width,
      height: chosen.height,
      previewUrl,
    };
  } finally {
    source.cleanup();
  }
}
