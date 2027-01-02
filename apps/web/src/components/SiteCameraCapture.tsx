import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ExternalLink,
  ImagePlus,
  MapPin,
  Mic,
  MicOff,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { formatIndiaDate } from '@gahariel/domain';
import { Button, Drawer, SelectField } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError } from '../i18n/errorMessages.js';
import { apiRequest } from '../lib/apiClient.js';
import {
  compressSitePhoto,
  type CompressedSitePhoto,
  type SiteMediaCategory,
} from '../lib/imageCompress.js';
import { getSpeechRecognitionCtor, type SpeechRecognitionLike } from '../voice/speechAdapters.js';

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
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  geoAccuracyM: z.number().nullable().optional(),
  geoLabel: z.string().nullable().optional(),
  capturedAt: z.string().nullable().optional(),
  voiceTranscriptLang: z.enum(['en-IN', 'kn-IN']).nullable().optional(),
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
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  geoAccuracyM?: number | null | undefined;
  geoLabel?: string | null | undefined;
  capturedAt?: string | null | undefined;
  voiceTranscriptLang?: string | null | undefined;
}

export function formatGeoCoords(
  latitude: number,
  longitude: number,
  accuracyM?: number | null,
): string {
  const latStr = `${Math.abs(latitude).toFixed(4)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const lngStr = `${Math.abs(longitude).toFixed(4)}° ${longitude >= 0 ? 'E' : 'W'}`;
  const accSuffix =
    typeof accuracyM === 'number' && Number.isFinite(accuracyM) && accuracyM >= 0
      ? ` (±${Math.round(accuracyM)}m)`
      : '';
  return `${latStr}, ${lngStr}${accSuffix}`;
}

export function formatIstCaptureTimestamp(iso: string | null | undefined, locale: 'en' | 'kn'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return formatIndiaDate(iso.slice(0, 10), locale);
  }
  try {
    return `${new Intl.DateTimeFormat(locale === 'kn' ? 'kn-IN' : 'en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date)} IST`;
  } catch {
    return formatIndiaDate(iso.slice(0, 10), locale);
  }
}

export function SiteGeoBadge({
  latitude,
  longitude,
  geoAccuracyM,
  locale,
}: {
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  geoAccuracyM?: number | null | undefined;
  locale: 'en' | 'kn';
}) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  const isKn = locale === 'kn';
  return (
    <span
      title={formatGeoCoords(latitude, longitude, geoAccuracyM)}
      className="inline-flex items-center gap-1 rounded-[4px] border border-[#1E6B47]/30 bg-[#1E6B47]/10 px-2 py-0.5 text-[11px] font-semibold text-[#1E6B47]"
    >
      <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{isKn ? 'ಸ್ಥಳ ದೃಢೀಕೃತ' : 'Geo-Verified'}</span>
    </span>
  );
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

  const displayTimestamp = formatIstCaptureTimestamp(photo.capturedAt ?? photo.createdAt, locale);
  const hasGeo = typeof photo.latitude === 'number' && typeof photo.longitude === 'number';
  const mapsUrl = hasGeo
    ? `https://www.google.com/maps?q=${photo.latitude},${photo.longitude}`
    : null;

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
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-sm font-semibold text-[#F1EDE6]">
              {photo.caption ?? (isKn ? 'ಸೈಟ್ ಫೋಟೋ ವಿವರ' : 'Site Photo Preview')}
            </p>
            {hasGeo ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-emerald-400/35 bg-emerald-950/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                <span>{isKn ? 'ಸ್ಥಳ ದೃಢೀಕೃತ' : 'Geo-Verified'}</span>
              </span>
            ) : null}
          </div>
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
            className="max-h-[68vh] max-w-full rounded-[6px] object-contain"
          />
        </div>

        <div className="space-y-2 border-t border-[rgba(241,237,230,0.12)] px-4 py-3 text-xs">
          {photo.caption ? (
            <p className="text-sm font-medium text-[#F1EDE6]">{photo.caption}</p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[#C6A477]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {photo.uploadedByName ? (
                <span className="font-medium text-[#F1EDE6]">
                  {isKn ? 'ಅಪ್‌ಲೋಡ್ ಮಾಡಿದವರು:' : 'Uploaded by'} {photo.uploadedByName}
                </span>
              ) : null}
              {displayTimestamp ? <span>{displayTimestamp}</span> : null}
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
          {hasGeo && mapsUrl ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(241,237,230,0.08)] pt-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {formatGeoCoords(photo.latitude!, photo.longitude!, photo.geoAccuracyM)}
              </span>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#C6A477] underline-offset-4 hover:underline"
              >
                <span>{isKn ? 'Google ನಕ್ಷೆಯಲ್ಲಿ ತೆರೆಯಿರಿ' : 'Open in Google Maps'}</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface AcquiredGps {
  latitude: number;
  longitude: number;
  geoAccuracyM: number;
  geoLabel: string;
}

export function SiteCameraCapture({
  projectId,
  category,
  allowedCategories,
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
  allowedCategories?: readonly SiteMediaCategory[] | undefined;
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
  const detailsInputId = useId();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseCaptionBeforeMicRef = useRef('');

  const [activeCategory, setActiveCategory] = useState<SiteMediaCategory>(category);
  const [compressing, setCompressing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [compressed, setCompressed] = useState<CompressedSitePhoto | null>(null);
  const [capturedAtIso, setCapturedAtIso] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Live in-app getUserMedia camera state
  const [viewfinderOpen, setViewfinderOpen] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);

  // Auto GPS Geo-Tag state
  const [gpsStatus, setGpsStatus] = useState<'locating' | 'locked' | 'unavailable'>('locating');
  const [gpsCoords, setGpsCoords] = useState<AcquiredGps | null>(null);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);

  // Live Voice Mic state
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'kn-IN'>(isKn ? 'kn-IN' : 'en-IN');
  const [voiceUsedLang, setVoiceUsedLang] = useState<'en-IN' | 'kn-IN' | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);

  const mapGpsErrorMessage = useCallback(
    (code: number): string => {
      if (code === 1) {
        return isKn
          ? 'ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಸ್ಥಳ ಅನುಮತಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ — ಅನುಮತಿಸಲು ವಿಳಾಸ ಪಟ್ಟಿಯ ಲಾಕ್/ಟ್ಯೂನ್ ಐಕಾನ್ ಒತ್ತಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
          : 'Location permission blocked in browser — tap the lock/tune icon in the address bar to allow, then retry.';
      }
      if (code === 2) {
        return isKn
          ? 'ಇಲ್ಲಿ GPS ಸಿಗ್ನಲ್ ಲಭ್ಯವಿಲ್ಲ — ಕಿಟಕಿಯ ಹತ್ತಿರ ಬನ್ನಿ ಅಥವಾ ಸಾಧನದ Location ಆನ್ ಆಗಿದೆಯೇ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
          : 'GPS signal unavailable here — move near a window or check device Location is on, then retry.';
      }
      return isKn
        ? 'GPS ಪ್ರತಿಕ್ರಿಯಿಸಲು ಹೆಚ್ಚು ಸಮಯ ತೆಗೆದುಕೊಂಡಿತು — ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ.'
        : 'GPS took too long to respond — tap to retry.';
    },
    [isKn],
  );

  const acquireGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unavailable');
      setGpsErrorMsg(mapGpsErrorMessage(2));
      return;
    }
    setGpsStatus('locating');
    setGpsErrorMsg(null);

    const onSuccess = (pos: GeolocationPosition) => {
      const latitude = pos.coords.latitude;
      const longitude = pos.coords.longitude;
      const geoAccuracyM = pos.coords.accuracy;
      const geoLabel = formatGeoCoords(latitude, longitude);
      setGpsCoords({ latitude, longitude, geoAccuracyM, geoLabel });
      setGpsStatus('locked');
      setGpsErrorMsg(null);
    };

    const failWithCode = (err: GeolocationPositionError) => {
      setGpsStatus('unavailable');
      setGpsErrorMsg(mapGpsErrorMessage(err.code));
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err.code === 2 || err.code === 3) {
          navigator.geolocation.getCurrentPosition(onSuccess, failWithCode, {
            enableHighAccuracy: false,
            timeout: 15_000,
            maximumAge: 300_000,
          });
          return;
        }
        failWithCode(err);
      },
      {
        enableHighAccuracy: true,
        timeout: 8_000,
        maximumAge: 60_000,
      },
    );
  }, [mapGpsErrorMessage]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setViewfinderOpen(false);
    setStartingCamera(false);
  }, []);

  useEffect(() => {
    setActiveCategory(category);
  }, [category]);

  useEffect(() => {
    if (viewfinderOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => undefined);
    }
  }, [viewfinderOpen, facingMode]);

  useEffect(() => {
    let active = true;
    const permApi = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
    if (permApi && typeof permApi.query === 'function') {
      void permApi
        .query({ name: 'geolocation' })
        .then((status) => {
          if (!active) return;
          if (status.state === 'denied') {
            setGpsStatus('unavailable');
            setGpsErrorMsg(mapGpsErrorMessage(1));
            return;
          }
          acquireGps();
        })
        .catch(() => {
          if (active) acquireGps();
        });
    } else {
      acquireGps();
    }

    return () => {
      active = false;
      stopCameraStream();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, [acquireGps, mapGpsErrorMessage, stopCameraStream]);

  useEffect(() => {
    setVoiceLang(isKn ? 'kn-IN' : 'en-IN');
  }, [isKn]);

  function stopVoiceListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }

  function toggleVoiceMic() {
    if (isListening) {
      stopVoiceListening();
      return;
    }
    setVoiceHint(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceHint(
        isKn
          ? 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಟೈಪಿಂಗ್ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.'
          : 'Live voice dictation is unavailable in this browser. Type details below.',
      );
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = voiceLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      baseCaptionBeforeMicRef.current = caption.trim();

      recognition.onresult = (ev) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          const result = ev.results[i];
          const alt = result?.[0]?.transcript?.trim() ?? '';
          if (!alt) continue;
          if (result?.isFinal) {
            finalText = finalText ? `${finalText} ${alt}` : alt;
          } else {
            interimText = interimText ? `${interimText} ${alt}` : alt;
          }
        }
        const combined = [baseCaptionBeforeMicRef.current, finalText, interimText]
          .filter(Boolean)
          .join(' ')
          .trim();
        setCaption(combined);
        if (finalText || interimText) {
          setVoiceUsedLang(voiceLang);
        }
      };

      recognition.onerror = (ev) => {
        setIsListening(false);
        recognitionRef.current = null;
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setVoiceHint(
            isKn
              ? 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ.'
              : 'Microphone permission was denied. Check browser mic settings.',
          );
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      recognitionRef.current = null;
      setVoiceHint(
        isKn
          ? 'ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಪ್ರಾರಂಭಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
          : 'Unable to start voice recognition right now.',
      );
    }
  }

  async function openLiveCamera(targetFacing: 'environment' | 'user' = facingMode) {
    setError(null);
    setCameraNotice(null);
    const isTouch =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      if (isTouch) {
        cameraRef.current?.click();
      } else {
        setCameraNotice(
          isKn
            ? 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ ಅಥವಾ ವೆಬ್‌ಕ್ಯಾಮ್ ಕಂಡುಬಂದಿಲ್ಲ — ಫೈಲ್‌ನಿಂದ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.'
            : 'Camera permission blocked or no webcam detected — use Upload from Files instead.',
        );
      }
      return;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setStartingCamera(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setViewfinderOpen(true);
    } catch {
      stopCameraStream();
      if (isTouch) {
        setCameraNotice(
          isKn
            ? 'ಲೈವ್ ಕ್ಯಾಮೆರಾ ಲಭ್ಯವಿಲ್ಲ — ಫೋನ್‌ನ ಸ್ಥಳೀಯ ಕ್ಯಾಮೆರಾ ಅಥವಾ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಬಳಸಿ.'
            : 'Live camera unavailable — use native phone camera or Upload from Files.',
        );
        cameraRef.current?.click();
      } else {
        setCameraNotice(
          isKn
            ? 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ ಅಥವಾ ವೆಬ್‌ಕ್ಯಾಮ್ ಕಂಡುಬಂದಿಲ್ಲ — ಫೈಲ್‌ನಿಂದ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.'
            : 'Camera permission blocked or no webcam detected — use Upload from Files instead.',
        );
      }
    } finally {
      setStartingCamera(false);
    }
  }

  async function captureFrameFromVideo() {
    const video = videoRef.current;
    if (!video) return;
    const width = video.videoWidth || 1920;
    const height = video.videoHeight || 1080;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      stopCameraStream();
      return;
    }
    ctx.drawImage(video, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92),
    );
    stopCameraStream();
    if (!blob) {
      setError(
        isKn ? 'ಕ್ಯಾಮೆರಾ ಚಿತ್ರವನ್ನು ಸೆರೆಹಿಡಿಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not capture frame from camera.',
      );
      return;
    }
    const file = new File([blob], `site-${Date.now()}.jpg`, { type: 'image/jpeg' });
    await handleFilePicked(file);
  }

  async function handleFilePicked(file: File | null | undefined) {
    if (!file) return;
    setError(null);
    setCameraNotice(null);
    setCompressing(true);
    setCapturedAtIso(new Date().toISOString());
    if (gpsStatus !== 'locked') {
      acquireGps();
    }
    try {
      const next = await compressSitePhoto(file, activeCategory);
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
    stopVoiceListening();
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
            category: activeCategory,
            ...(entityId ? { entityId } : {}),
            ...(caption.trim() ? { caption: caption.trim() } : {}),
            mimeType: compressed.mimeType,
            dataBase64: compressed.dataBase64,
            width: compressed.width,
            height: compressed.height,
            ...(gpsCoords
              ? {
                  latitude: gpsCoords.latitude,
                  longitude: gpsCoords.longitude,
                  geoAccuracyM: gpsCoords.geoAccuracyM,
                  geoLabel: gpsCoords.geoLabel,
                }
              : {}),
            ...(capturedAtIso ? { capturedAt: capturedAtIso } : {}),
            ...(voiceUsedLang ? { voiceTranscriptLang: voiceUsedLang } : {}),
          },
        },
      );
      setCompressed(null);
      setCapturedAtIso(null);
      setCaption('');
      setVoiceUsedLang(null);
      setVoiceHint(null);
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
          ? 'space-y-3'
          : 'space-y-3.5 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-4'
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

      {/* Always-Visible Photo Category Selector */}
      {allowedCategories && allowedCategories.length > 1 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[var(--gh-ink-soft)]">
            {isKn ? 'ಫೋಟೋ ವಿಧ' : 'Photo Category'}
          </p>
          <div
            role="group"
            aria-label={isKn ? 'ಫೋಟೋ ವಿಧ ಆಯ್ಕೆ' : 'Select photo category'}
            className="grid grid-cols-2 gap-2"
          >
            {allowedCategories.map((cat) => {
              const selected = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveCategory(cat)}
                  className={`min-h-[42px] cursor-pointer rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)] ${
                    selected
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
                  }`}
                >
                  {categoryLabel(cat, locale)}
                </button>
              );
            })}
          </div>
        </div>
      ) : allowedCategories && allowedCategories.length === 1 ? (
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--gh-ink-soft)]">
            {isKn ? 'ಫೋಟೋ ವಿಧ:' : 'Category:'}
          </span>
          <span className="inline-flex items-center rounded-full border border-[#B3482C] bg-[#B3482C] px-3 py-0.5 text-xs font-semibold text-[#FAF7F2]">
            {categoryLabel(allowedCategories[0]!, locale)}
          </span>
        </div>
      ) : null}

      {/* Auto GPS Geo-Tag Status Pill */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {gpsStatus === 'locked' && gpsCoords ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E6B47]/35 bg-[#1E6B47]/10 px-3 py-1 text-xs font-semibold text-[#1E6B47]">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono">
                {isKn ? 'GPS ಲಗತ್ತಿಸಲಾಗಿದೆ' : 'GPS Tagged'} ·{' '}
                {formatGeoCoords(gpsCoords.latitude, gpsCoords.longitude, gpsCoords.geoAccuracyM)}
              </span>
            </span>
          ) : gpsStatus === 'locating' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1 text-xs font-medium text-[var(--gh-ink-soft)]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--gh-accent)]" aria-hidden="true" />
              <span>{isKn ? 'GPS ಸ್ಥಳ ಹುಡುಕುತ್ತಿದೆ...' : 'Locating GPS...'}</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={acquireGps}
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1 text-xs font-medium text-[var(--gh-ink-soft)] hover:border-[var(--gh-accent)] hover:text-[var(--gh-ink)]"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8C5610]" aria-hidden="true" />
              <span>
                {isKn ? 'ಸ್ಥಳ ಆಫ್ ಆಗಿದೆ — GPS ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Location off — Tap to retry GPS'}
              </span>
            </button>
          )}
        </div>
        {gpsStatus === 'unavailable' && gpsErrorMsg ? (
          <p className="text-xs leading-relaxed text-[var(--gh-ink-muted)]">{gpsErrorMsg}</p>
        ) : null}
      </div>

      {/* Live Viewfinder OR Camera + File Picker Buttons */}
      {viewfinderOpen ? (
        <div className="space-y-2.5 overflow-hidden rounded-[8px] border border-[var(--gh-accent)] bg-[#101113] p-2.5">
          <div className="relative overflow-hidden rounded-[6px] bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="max-h-[320px] w-full rounded-[6px] object-cover"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="accessible"
              variant="primary"
              leftIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void captureFrameFromVideo()}
            >
              {isKn ? 'ಫೋಟೋ ಸೆರೆಹಿಡಿಯಿರಿ' : 'Capture Photo'}
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  void openLiveCamera(next);
                }}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-[6px] border border-[rgba(198,164,119,0.45)] bg-[#242528] px-3 py-1.5 text-xs font-semibold text-[#F1EDE6] hover:bg-[#34363B]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#C6A477]" aria-hidden="true" />
                <span>{isKn ? 'ಕ್ಯಾಮೆರಾ ಬದಲಿಸಿ' : 'Flip Camera'}</span>
              </button>
              <button
                type="button"
                onClick={stopCameraStream}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-[6px] border border-[rgba(241,237,230,0.28)] bg-[#242528] px-3 py-1.5 text-xs font-semibold text-[#F1EDE6] hover:bg-[#34363B]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isKn ? 'ರದ್ದು' : 'Cancel'}</span>
              </button>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                cameraRef.current?.click();
              }}
              className="cursor-pointer text-xs text-[#C6A477] underline-offset-4 hover:underline"
            >
              {isKn ? 'ಫೋನ್‌ನ ಸ್ಥಳೀಯ ಕ್ಯಾಮೆರಾ ಬಳಸಿ' : 'Use native phone camera'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size={compact ? 'md' : 'accessible'}
              variant="primary"
              loading={startingCamera}
              disabled={compressing || uploading}
              leftIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void openLiveCamera(facingMode)}
            >
              {takePhotoLabel ?? (isKn ? 'ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Photo')}
            </Button>
            <Button
              type="button"
              size={compact ? 'md' : 'accessible'}
              variant="secondary"
              disabled={compressing || uploading || startingCamera}
              leftIcon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => galleryRef.current?.click()}
            >
              {galleryLabel ?? (isKn ? 'ಫೈಲ್ / ಗ್ಯಾಲರಿಯಿಂದ ಅಪ್‌ಲೋಡ್' : 'Upload from Files')}
            </Button>
            {compressing ? (
              <span className="text-xs text-[var(--gh-ink-muted)]">
                {isKn ? 'HD ಫೋಟೋ ಸಂಕುಚಿತಗೊಳ್ಳುತ್ತಿದೆ...' : 'Compressing HD photo...'}
              </span>
            ) : null}
          </div>
          {cameraNotice ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--gh-ink-muted)]">
              <span>{cameraNotice}</span>
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="cursor-pointer font-semibold text-[var(--gh-accent)] underline-offset-4 hover:underline"
              >
                {isKn ? 'ಸ್ಥಳೀಯ ಕ್ಯಾಮೆರಾ ತೆರೆಯಿರಿ' : 'Try native camera'}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Preview + Live Voice Mic + Details Box */}
      {compressed ? (
        <div className="space-y-3 rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <img
              src={compressed.previewUrl}
              alt={isKn ? 'ಪೂರ್ವವೀಕ್ಷಣೆ ಫೋಟೋ' : 'Compressed site preview'}
              className="h-28 w-full shrink-0 rounded-[6px] border border-[var(--gh-hairline-strong)] object-cover sm:h-24 sm:w-32"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs font-semibold text-[#1E6B47]">
                  {Math.max(1, Math.round(compressed.sizeBytes / 1024))} KB · {compressed.width}×
                  {compressed.height}
                </p>
                {/* Voice Recognition Language Switcher */}
                <div
                  role="group"
                  aria-label={isKn ? 'ಧ್ವನಿ ಭಾಷೆ ಆಯ್ಕೆ' : 'Voice dictation language'}
                  className="inline-flex rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-0.5"
                >
                  {(
                    [
                      { code: 'en-IN', label: 'EN' },
                      { code: 'kn-IN', label: 'ಕನ್ನಡ' },
                    ] as const
                  ).map((item) => {
                    const selected = voiceLang === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => {
                          if (isListening) stopVoiceListening();
                          setVoiceLang(item.code);
                        }}
                        className={`min-h-[30px] cursor-pointer rounded-[4px] px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                          selected
                            ? 'bg-[#B3482C] text-[#FAF7F2]'
                            : 'text-[var(--gh-ink-soft)] hover:text-[var(--gh-ink)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={detailsInputId}
                  className="block text-xs font-semibold text-[var(--gh-ink)]"
                >
                  {isKn ? 'ವಿವರಗಳು / ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)' : 'Update details / caption (optional)'}
                </label>
                <textarea
                  id={detailsInputId}
                  rows={2}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder={
                    captionPlaceholder ??
                    (isKn
                      ? 'ಉದಾ: ಸ್ಲ್ಯಾಬ್ ಕಾಂಕ್ರೀಟ್ ಕೆಲಸ ಪೂರ್ಣ, ಅಥವಾ ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ'
                      : 'e.g., First floor slab concrete pouring completed, or tap Mic to speak')
                  }
                  className="w-full rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-3 py-2 text-sm text-[var(--gh-ink)] placeholder:text-[var(--gh-ink-muted)] focus:border-[var(--gh-accent)] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="md"
                  variant={isListening ? 'danger' : 'secondary'}
                  disabled={uploading}
                  leftIcon={
                    isListening ? (
                      <MicOff className="h-4 w-4 motion-safe:animate-pulse" aria-hidden="true" />
                    ) : (
                      <Mic className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                    )
                  }
                  onClick={toggleVoiceMic}
                >
                  {isListening
                    ? isKn
                      ? 'ಕೇಳುತ್ತಿದ್ದೇನೆ... ನಿಲ್ಲಿಸಲು ಟ್ಯಾಪ್ ಮಾಡಿ'
                      : 'Listening... tap to stop'
                    : isKn
                      ? 'ವಿವರಗಳನ್ನು ಮಾತನಾಡಿ'
                      : 'Speak update details'}
                </Button>
                {voiceHint ? (
                  <span className="text-xs text-[var(--gh-ink-muted)]">{voiceHint}</span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--gh-hairline)] pt-2.5">
            <Button
              type="button"
              size="accessible"
              variant="primary"
              loading={uploading}
              leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleUpload()}
            >
              {isKn ? 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ' : 'Upload Photo'}
            </Button>
            <Button
              type="button"
              size="md"
              variant="ghost"
              disabled={uploading}
              leftIcon={<X className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                stopVoiceListening();
                setCompressed(null);
                setCapturedAtIso(null);
                setCaption('');
                setVoiceUsedLang(null);
                setVoiceHint(null);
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

const DEFAULT_MODAL_CATEGORIES: readonly SiteMediaCategory[] = [
  'daily_progress',
  'site_cover',
  'expense_bill',
  'delivery_challan',
];

function categoryLabel(cat: SiteMediaCategory, locale: 'en' | 'kn'): string {
  const isKn = locale === 'kn';
  switch (cat) {
    case 'daily_progress':
      return isKn ? 'ದೈನಂದಿನ ಪ್ರಗತಿ' : 'Daily Progress';
    case 'site_cover':
      return isKn ? 'ಸೈಟ್ ಮುಖಪುಟ' : 'Site Cover';
    case 'expense_bill':
      return isKn ? 'ವೆಚ್ಚ ಬಿಲ್' : 'Expense Bill';
    case 'delivery_challan':
      return isKn ? 'ವಿತರಣಾ ಚಲನ್' : 'Delivery Challan';
  }
}

export function QuickSiteCameraModal({
  open,
  onClose,
  projects,
  initialProjectId,
  defaultCategory = 'daily_progress',
  allowedCategories = DEFAULT_MODAL_CATEGORIES,
  entityId,
  csrfToken,
  locale,
  onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  projects: readonly { id: string; code: string; name: string }[];
  initialProjectId?: string | undefined;
  defaultCategory?: SiteMediaCategory;
  allowedCategories?: readonly SiteMediaCategory[];
  entityId?: string | undefined;
  csrfToken: string | null;
  locale: 'en' | 'kn';
  onUploaded?: (item: UploadedSiteMediaItem, projectId: string) => void;
}) {
  const isKn = locale === 'kn';
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialProjectId || projects[0]?.id || '',
  );

  useEffect(() => {
    if (open) {
      setSelectedProjectId(initialProjectId || projects[0]?.id || '');
    }
  }, [open, initialProjectId, projects]);

  const activeProjectId = selectedProjectId || projects[0]?.id || '';
  const activeProject = projects.find((p) => p.id === activeProjectId);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="lg"
      responsive
      title={isKn ? 'ಸೈಟ್ ಕ್ಯಾಮೆರಾ ಮತ್ತು ಧ್ವನಿ ವಿವರ' : 'Quick Site Camera'}
      subtitle={
        isKn
          ? 'ತಕ್ಷಣದ ಸೈಟ್ ಫೋಟೋ, ಸ್ವಯಂಚಾಲಿತ GPS ಸ್ಥಳ ಮತ್ತು ಕನ್ನಡ / English ಧ್ವನಿ ವಿವರ.'
          : 'Snap an HD photo with automatic GPS tag and spoken site details.'
      }
      closeLabel={isKn ? 'ಮುಚ್ಚಿ' : 'Close camera'}
    >
      <div className="max-h-[85dvh] space-y-4 overflow-y-auto pb-6">
        {projects.length > 1 ? (
          <SelectField
            label={isKn ? 'ಸೈಟ್ ಆಯ್ಕೆಮಾಡಿ' : 'Construction Site'}
            value={activeProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            options={projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
          />
        ) : activeProject ? (
          <div className="rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)] px-3.5 py-2.5 text-sm">
            <span className="font-mono text-xs text-[var(--gh-accent)]">{activeProject.code}</span>{' '}
            <span className="font-semibold text-[var(--gh-ink)]">· {activeProject.name}</span>
          </div>
        ) : null}

        {activeProjectId ? (
          <SiteCameraCapture
            projectId={activeProjectId}
            category={defaultCategory}
            allowedCategories={allowedCategories}
            entityId={entityId}
            csrfToken={csrfToken}
            locale={locale}
            onUploaded={(item) => {
              onUploaded?.(item, activeProjectId);
              onClose();
            }}
          />
        ) : null}
      </div>
    </Drawer>
  );
}
