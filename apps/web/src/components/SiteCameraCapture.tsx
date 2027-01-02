import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ImagePlus, Upload, X } from 'lucide-react';
import { formatIndiaDate } from '@gahariel/domain';
import { Button, InputField } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../i18n/errorMessages.js';
import { apiRequest } from '../lib/apiClient.js';
import {
  compressSitePhoto,
  type CompressedSitePhoto,
  type SiteMediaCategory,
} from '../lib/imageCompress.js';

export type { SiteMediaCategory };

const MAX_CLIENT_UPLOAD_BYTES = 480 * 1024;

const uploadMediaResponseSchema = z.object({
  id: z.string(),
  url: z.string(),
  category: z.enum(['site_cover', 'daily_progress', 'delivery_challan', 'expense_bill']),
  entityId: z.string().nullable().optional(),
  caption: z.string().nullable().optional(),
  mimeType: z.string().optional(),
  sizeBytes: z.number(),
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
  uploadedByName: z.string().nullable().optional(),
  createdAt: z.string(),
});

export type UploadedSiteMediaItem = z.infer<typeof uploadMediaResponseSchema>;

export interface SiteLightboxPhoto {
  url: string;
  caption?: string | null | undefined;
  uploadedByName?: string | null | undefined;
  createdAt?: string | null | undefined;
  width?: number | null | undefined;
  height?: number | null | undefined;
  sizeBytes?: number | undefined;
}

export function SitePhotoLightbox({
  photo,
  locale,
  onClose,
}: {
  photo: SiteLightboxPhoto | null;
  locale: 'en' | 'kn';
  onClose: () => void;
}) {
  const isKn = locale === 'kn';

  useEffect(() => {
    if (!photo) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photo, onClose]);

  if (!photo || typeof document === 'undefined') return null;

  const formattedDate = photo.createdAt
    ? formatIndiaDate(photo.createdAt.slice(0, 10), locale)
    : null;
  const formattedTime =
    photo.createdAt && photo.createdAt.length >= 16 ? photo.createdAt.slice(11, 16) : null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={photo.caption ?? (isKn ? 'ಪೂರ್ಣ ಗಾತ್ರದ ಫೋಟೋ' : 'Full resolution site photo')}
      onClick={onClose}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#101113]/92 p-4 backdrop-blur-sm sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[10px] border border-[rgba(198,164,119,0.35)] bg-[#1A1B1E] text-[#F1EDE6] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[rgba(241,237,230,0.12)] px-4 py-3">
          <p className="truncate text-sm font-semibold text-[#F1EDE6]">
            {photo.caption ?? (isKn ? 'ಸೈಟ್ ಫೋಟೋ ವಿವರ' : 'Site Photo Preview')}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label={isKn ? 'ಫೋಟೋ ಮುಚ್ಚಿ' : 'Close photo viewer'}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border border-[rgba(198,164,119,0.38)] bg-[#242528] px-3 py-1.5 text-xs font-semibold text-[#F1EDE6] hover:bg-[#34363B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>{isKn ? 'ಮುಚ್ಚಿ' : 'Close'}</span>
          </button>
        </div>

        <div className="flex min-h-[240px] flex-1 items-center justify-center overflow-auto bg-[#101113] p-2 sm:p-4">
          <img
            src={photo.url}
            alt={photo.caption ?? (isKn ? 'ಪೂರ್ಣ ಗಾತ್ರದ ಸೈಟ್ ಫೋಟೋ' : 'Full HD site photo')}
            className="max-h-[72vh] max-w-full rounded-[6px] object-contain"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(241,237,230,0.12)] px-4 py-3 text-xs text-[#C6A477]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {photo.uploadedByName ? (
              <span className="font-medium text-[#F1EDE6]">
                {isKn ? 'ಅಪ್‌ಲೋಡ್ ಮಾಡಿದವರು:' : 'Uploaded by'} {photo.uploadedByName}
              </span>
            ) : null}
            {formattedDate ? (
              <span>
                {formattedDate}
                {formattedTime ? ` · ${formattedTime} UTC` : ''}
              </span>
            ) : null}
          </div>
          {photo.width && photo.height ? (
            <span className="font-mono text-[11px] text-[#929395]">
              {photo.width}×{photo.height}
              {photo.sizeBytes ? ` · ${Math.max(1, Math.round(photo.sizeBytes / 1024))} KB` : ''}
            </span>
          ) : photo.sizeBytes ? (
            <span className="font-mono text-[11px] text-[#929395]">
              {Math.max(1, Math.round(photo.sizeBytes / 1024))} KB
            </span>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function SiteCameraCapture({
  projectId,
  category,
  entityId,
  csrfToken,
  locale,
  compact = false,
  takePhotoLabel,
  galleryLabel,
  captionPlaceholder,
  onUploaded,
}: {
  projectId: string;
  category: SiteMediaCategory;
  entityId?: string | undefined;
  csrfToken: string | null;
  locale: 'en' | 'kn';
  compact?: boolean;
  takePhotoLabel?: string;
  galleryLabel?: string;
  captionPlaceholder?: string;
  onUploaded?: (item: UploadedSiteMediaItem) => void;
}) {
  const isKn = locale === 'kn';
  const cameraInputId = useId();
  const galleryInputId = useId();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [compressing, setCompressing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [compressed, setCompressed] = useState<CompressedSitePhoto | null>(null);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleFilePicked(file: File | null | undefined) {
    if (!file) return;
    setError(null);
    setCompressing(true);
    try {
      const next = await compressSitePhoto(file, category);
      if (next.sizeBytes > MAX_CLIENT_UPLOAD_BYTES) {
        setError(
          isKn
            ? 'ಫೋಟೋ ತುಂಬಾ ದೊಡ್ಡದಾಗಿದೆ (480 KB ಮಿತಿ). ದಯವಿಟ್ಟು ಬೇರೆ ಚಿತ್ರವನ್ನು ಆರಿಸಿ.'
            : 'Compressed photo still exceeds 480 KB. Please choose a smaller image.',
        );
        setCompressed(null);
        return;
      }
      setCompressed(next);
    } catch {
      setError(
        isKn
          ? 'ಆಯ್ಕೆ ಮಾಡಿದ ಚಿತ್ರವನ್ನು ಸಂಸ್ಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
          : 'Could not process the selected image file.',
      );
      setCompressed(null);
    } finally {
      setCompressing(false);
      if (cameraRef.current) cameraRef.current.value = '';
      if (galleryRef.current) galleryRef.current.value = '';
    }
  }

  async function handleUpload() {
    if (!compressed || !projectId) return;
    setError(null);
    setUploading(true);
    try {
      const res = await apiRequest(
        `/api/v1/projects/${encodeURIComponent(projectId)}/media`,
        uploadMediaResponseSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            category,
            ...(entityId ? { entityId } : {}),
            ...(caption.trim() ? { caption: caption.trim() } : {}),
            mimeType: compressed.mimeType,
            dataBase64: compressed.dataBase64,
            width: compressed.width,
            height: compressed.height,
          },
        },
      );
      setCompressed(null);
      setCaption('');
      onUploaded?.(res.data);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Could not upload photo. Please check your connection and try again.',
          'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        ),
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className={
        compact
          ? 'space-y-2.5'
          : 'space-y-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-4'
      }
    >
      <input
        id={cameraInputId}
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => void handleFilePicked(e.target.files?.[0])}
      />
      <input
        id={galleryInputId}
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => void handleFilePicked(e.target.files?.[0])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size={compact ? 'md' : 'accessible'}
          variant="secondary"
          disabled={compressing || uploading}
          leftIcon={<Camera className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />}
          onClick={() => cameraRef.current?.click()}
        >
          {takePhotoLabel ?? (isKn ? 'ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Photo')}
        </Button>
        <Button
          type="button"
          size={compact ? 'md' : 'accessible'}
          variant="ghost"
          disabled={compressing || uploading}
          leftIcon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
          onClick={() => galleryRef.current?.click()}
        >
          {galleryLabel ?? (isKn ? 'ಗ್ಯಾಲರಿ' : 'Gallery')}
        </Button>
        {compressing ? (
          <span className="text-xs text-[var(--gh-ink-muted)]">
            {isKn ? 'ಸಂಕುಚಿತಗೊಳ್ಳುತ್ತಿದೆ...' : 'Compressing HD photo...'}
          </span>
        ) : null}
      </div>

      {compressed ? (
        <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] p-3">
          <div className="flex items-start gap-3">
            <img
              src={compressed.previewUrl}
              alt={isKn ? 'ಪೂರ್ವವೀಕ್ಷಣೆ ಫೋಟೋ' : 'Compressed site preview'}
              className="h-20 w-24 shrink-0 rounded-[6px] border border-[var(--gh-hairline-strong)] object-cover"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-mono text-xs font-semibold text-[#1E6B47]">
                {Math.max(1, Math.round(compressed.sizeBytes / 1024))} KB · {compressed.width}×
                {compressed.height}
              </p>
              <InputField
                label={isKn ? 'ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)' : 'Caption (optional)'}
                placeholder={
                  captionPlaceholder ??
                  (isKn ? 'ಉದಾ: ಸ್ಲ್ಯಾಬ್ ಕಾಂಕ್ರೀಟ್ ಕೆಲಸ ಪೂರ್ಣ' : 'e.g., Slab curing completed')
                }
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="md"
              variant="primary"
              loading={uploading}
              leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleUpload()}
            >
              {isKn ? 'ಅಪ್‌ಲೋಡ್ ಮಾಡಿ' : 'Upload Photo'}
            </Button>
            <Button
              type="button"
              size="md"
              variant="ghost"
              disabled={uploading}
              leftIcon={<X className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setCompressed(null);
                setCaption('');
                setError(null);
              }}
            >
              {isKn ? 'ರದ್ದು' : 'Clear'}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs font-medium text-[var(--gh-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
