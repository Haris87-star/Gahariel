import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Check,
  Delete,
  Mic,
  MicOff,
  Pencil,
  RefreshCw,
  Square,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import type { VoiceAmbiguityFlag, VoiceLocale, VoiceParsedIntent } from '@gahariel/schemas';
import { Button } from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { apiRequest } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import {
  listOfflineVoiceDrafts,
  removeOfflineVoiceDraft,
  saveOfflineVoiceDraft,
  type OfflineVoiceDraftRecord,
} from '../../voice/offlineVoiceStore.js';
import {
  detectTtsCapability,
  getSpeechRecognitionCtor,
  speakStrictlyInLocale,
  stopSpeaking,
  type SpeechRecognitionLike,
} from '../../voice/speechAdapters.js';

const draftSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  projectId: z.string().nullable(),
  locale: z.enum(['kn-IN', 'en-IN']),
  transcriptText: z.string().nullable(),
  parsedIntent: z.record(z.string(), z.unknown()),
  ambiguityFlags: z.array(
    z.object({
      field: z.string(),
      reasonCode: z.string(),
      messageEn: z.string(),
      messageKn: z.string(),
      candidates: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            sublabel: z.string().optional(),
          }),
        )
        .default([]),
    }),
  ),
  confirmationSummary: z.object({
    intentType: z.string(),
    requiresExplicitConfirm: z.boolean(),
    headlineEn: z.string(),
    headlineKn: z.string(),
    spokenReadBackEn: z.string(),
    spokenReadBackKn: z.string(),
    facts: z.array(
      z.object({
        labelEn: z.string(),
        labelKn: z.string(),
        valueEn: z.string(),
        valueKn: z.string(),
      }),
    ),
  }),
  status: z.enum(['pending_confirmation', 'confirmed', 'discarded']),
  version: z.number(),
});

const interpretRespSchema = z.object({
  draft: draftSchema,
  replayed: z.boolean().optional(),
});

const confirmRespSchema = z.object({
  confirmed: z.boolean(),
  draftId: z.string(),
  intentType: z.string(),
  executedEntityType: z.string(),
  executedEntityId: z.string(),
});

const briefingRespSchema = z.object({
  date: z.string(),
  metrics: z.object({
    activeProjectsCount: z.number(),
    todayExpensePaise: z.number(),
    todayInflowPaise: z.number(),
    todayPresentCount: z.number(),
    pendingChangeRequestsCount: z.number(),
  }),
  spokenBriefingEn: z.string(),
  spokenBriefingKn: z.string(),
});

const projectListSchema = z.object({
  projects: z.array(z.object({ id: z.string(), name: z.string(), code: z.string() })),
});

type DraftData = z.infer<typeof draftSchema>;
type BriefingData = z.infer<typeof briefingRespSchema>;

export function VoiceOSPage() {
  const { csrfToken } = useAuth();
  const { locale: appLocale } = usePreferences();
  const navigate = useNavigate();

  const [voiceLocale, setVoiceLocale] = useState<VoiceLocale>(
    appLocale === 'kn' ? 'kn-IN' : 'en-IN',
  );
  const [projects, setProjects] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [transcript, setTranscript] = useState<string>('');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const [micConsentGiven, setMicConsentGiven] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [activeDraft, setActiveDraft] = useState<DraftData | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [keypadValue, setKeypadValue] = useState<string>('');
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineVoiceDraftRecord[]>([]);
  const [briefing, setBriefing] = useState<BriefingData | null>(null);

  const [asrAvailable] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [ttsCap, setTtsCap] = useState(() => detectTtsCapability());
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const isKn = voiceLocale === 'kn-IN';

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const onVoices = () => setTtsCap(detectTtsCapability());
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    void apiRequest('/api/v1/projects?limit=25', projectListSchema)
      .then((res) => {
        setProjects(res.data.projects);
        if (res.data.projects.length === 1 && !selectedProjectId) {
          setSelectedProjectId(res.data.projects[0]!.id);
        }
      })
      .catch(() => {
        // Offline or restricted; handled gracefully
      });
    void listOfflineVoiceDrafts()
      .then(setOfflineDrafts)
      .catch(() => {});
  }, [selectedProjectId]);

  const speakText = useCallback(
    (text: string) => {
      setTtsNotice(null);
      if (listening && recognitionRef.current) {
        recognitionRef.current.stop();
        setListening(false);
      }
      const res = speakStrictlyInLocale(text, voiceLocale, {
        onStart: () => setSpeaking(true),
        onEnd: () => setSpeaking(false),
      });
      if (!res.spoken) {
        if (res.reason === 'no_kannada_voice') {
          setTtsNotice(
            'ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ (TTS) ಲಭ್ಯವಿಲ್ಲ — ಪಠ್ಯ ಮಾತ್ರ ಪೂರ್ಣ ಸಾಕ್ಷರತಾ-ರಹಿತ ಪರ್ಯಾಯವಲ್ಲ; ಪೂರ್ವ-ರೆಕಾರ್ಡ್ ಮಾಡಿದ ಕನ್ನಡ ಆಡಿಯೋ ಮಾರ್ಗದರ್ಶನ ಪೈಲಟ್‌ಗೆ ಮುನ್ನ ಕಡ್ಡಾಯವಾಗಿದೆ.',
          );
        } else {
          setTtsNotice(
            isKn
              ? 'ಧ್ವನಿ ಓದುವಿಕೆ ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಲಭ್ಯವಿಲ್ಲ.'
              : 'Spoken read-back is not available in this browser; please review the summary visually.',
          );
        }
      }
    },
    [isKn, listening, voiceLocale],
  );

  const interpretUtterance = useCallback(
    async (text: string, mode: 'browser_asr' | 'keypad_assisted' | 'manual_text') => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setErrorMsg(null);
      setSuccessMsg(null);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offlineId = `ovd_${crypto.randomUUID()}`;
        await saveOfflineVoiceDraft({
          id: offlineId,
          locale: voiceLocale,
          ...(selectedProjectId ? { projectId: selectedProjectId } : {}),
          transcriptText: trimmed,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending_sync',
        });
        setOfflineDrafts(await listOfflineVoiceDrafts());
        setSuccessMsg(
          isKn
            ? 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ. ನೆಟ್‌ವರ್ಕ್ ಬಂದಾಗ ಸಿಂಕ್ ಮಾಡಿ.'
            : 'Saved offline as Pending Sync. Tap Sync Now when online.',
        );
        return;
      }

      setBusy(true);
      try {
        const res = await apiRequest('/api/v1/voice/interpret', interpretRespSchema, {
          method: 'POST',
          csrfToken,
          body: {
            locale: voiceLocale,
            inputMode: mode,
            transcriptText: trimmed,
            ...(selectedProjectId ? { projectId: selectedProjectId } : {}),
            clientMutationId: `vint_${crypto.randomUUID()}`,
          },
        });
        const draft = res.data.draft;
        setActiveDraft(draft);
        setEditMode(false);
        const parsed = draft.parsedIntent as unknown as VoiceParsedIntent;
        if (parsed.intentType === 'navigate_workspace' && parsed.navigationTarget) {
          const map: Record<string, string> = {
            home: '/app/contractor/simple',
            projects: '/app/contractor',
            workers: '/app/contractor/workforce',
            money: '/app/contractor/profitguard',
            customers: '/app/contractor/customers',
            materials: '/app/contractor/materials',
            voice: '/app/contractor/voice',
          };
          const dest = map[parsed.navigationTarget];
          if (dest) void navigate(dest);
        }
        const readBack = isKn
          ? draft.confirmationSummary.spokenReadBackKn
          : draft.confirmationSummary.spokenReadBackEn;
        speakText(readBack);
      } catch (err) {
        const msg = localizeApiErrorToast(
          err,
          appLocale,
          isKn ? 'ಧ್ವನಿ ವಿನಂತಿ ಪ್ರಕ್ರಿಯೆ ವಿಫಲವಾಗಿದೆ.' : 'Could not process voice request.',
        );
        setErrorMsg(isKn ? msg.titleKn : msg.title);
      } finally {
        setBusy(false);
      }
    },
    [appLocale, csrfToken, isKn, navigate, selectedProjectId, speakText, voiceLocale],
  );

  const toggleMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg(
        isKn
          ? 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ನೇರ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ಕೆಳಗಿನ ಕೀಪ್ಯಾಡ್ ಅಥವಾ ಪಠ್ಯ ಬಳಸಿ.'
          : 'Live browser speech recognition is unavailable here. Use the large keypad or text box below.',
      );
      return;
    }
    if (!micConsentGiven) {
      setMicConsentGiven(true);
    }
    setErrorMsg(null);
    const rec = new Ctor();
    rec.lang = voiceLocale;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (ev) => {
      let combined = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (!res) continue;
        combined += res[0].transcript;
        if (res.isFinal) {
          finalText = combined;
        }
      }
      setTranscript(combined);
    };
    rec.onerror = (ev) => {
      setListening(false);
      setErrorMsg(isKn ? `ಮೈಕ್ ದೋಷ: ${ev.error}` : `Microphone recognition error: ${ev.error}`);
    };
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) {
        void interpretUtterance(finalText, 'browser_asr');
      }
    };
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleConfirmDraft = async () => {
    if (!activeDraft) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest(
        `/api/v1/voice/drafts/${activeDraft.id}/confirm`,
        confirmRespSchema,
        {
          method: 'POST',
          csrfToken,
          body: {
            expectedVersion: activeDraft.version,
            confirmedByUser: true,
            clientMutationId: `vc_${crypto.randomUUID()}`,
          },
        },
      );
      setSuccessMsg(
        isKn
          ? `ದೃಢೀಕರಿಸಲಾಗಿದೆ (${res.data.executedEntityType}).`
          : `Confirmed and saved (${res.data.executedEntityType}).`,
      );
      setActiveDraft(null);
      setTranscript('');
      setKeypadValue('');
    } catch (err) {
      const msg = localizeApiErrorToast(
        err,
        appLocale,
        isKn ? 'ದೃಢೀಕರಣ ವಿಫಲವಾಗಿದೆ.' : 'Confirmation failed.',
      );
      setErrorMsg(isKn ? msg.titleKn : msg.title);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelDraft = async () => {
    if (!activeDraft) return;
    setBusy(true);
    try {
      await apiRequest(
        `/api/v1/voice/drafts/${activeDraft.id}`,
        z.object({ discarded: z.boolean(), draftId: z.string() }),
        { method: 'DELETE', csrfToken },
      );
      setActiveDraft(null);
      setEditMode(false);
    } catch {
      setActiveDraft(null);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCandidate = async (field: string, candidateId: string) => {
    if (!activeDraft) return;
    setBusy(true);
    setErrorMsg(null);
    const nextIntent = { ...activeDraft.parsedIntent };
    if (field === 'projectId') nextIntent.projectId = candidateId;
    if (field === 'workerId') nextIntent.workerId = candidateId;
    if (field === 'supplierId') nextIntent.supplierId = candidateId;
    try {
      const res = await apiRequest(`/api/v1/voice/drafts/${activeDraft.id}`, interpretRespSchema, {
        method: 'PATCH',
        csrfToken,
        body: {
          expectedVersion: activeDraft.version,
          ...(field === 'projectId' ? { projectId: candidateId } : {}),
          parsedIntent: nextIntent,
        },
      });
      setActiveDraft(res.data.draft);
    } catch (err) {
      const msg = localizeApiErrorToast(
        err,
        appLocale,
        isKn ? 'ನವೀಕರಣ ವಿಫಲವಾಗಿದೆ.' : 'Update failed.',
      );
      setErrorMsg(isKn ? msg.titleKn : msg.title);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyKeypadAmount = async () => {
    if (!keypadValue) return;
    const parts = keypadValue.split('.');
    const whole = Number.parseInt(parts[0] || '0', 10);
    const frac = Number.parseInt(((parts[1] ?? '') + '00').slice(0, 2), 10);
    const amountPaise = whole * 100 + frac;
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) return;

    if (activeDraft) {
      setBusy(true);
      try {
        const res = await apiRequest(
          `/api/v1/voice/drafts/${activeDraft.id}`,
          interpretRespSchema,
          {
            method: 'PATCH',
            csrfToken,
            body: {
              expectedVersion: activeDraft.version,
              parsedIntent: { ...activeDraft.parsedIntent, amountPaise },
            },
          },
        );
        setActiveDraft(res.data.draft);
        setEditMode(false);
      } catch (err) {
        const msg = localizeApiErrorToast(
          err,
          appLocale,
          isKn ? 'ಮೊತ್ತ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not update amount.',
        );
        setErrorMsg(isKn ? msg.titleKn : msg.title);
      } finally {
        setBusy(false);
      }
    } else {
      const nextText = isKn ? `ಖರ್ಚು ${keypadValue} ನಗದು` : `Expense ${keypadValue} cash`;
      setTranscript(nextText);
      await interpretUtterance(nextText, 'keypad_assisted');
    }
  };

  const handleLoadBriefing = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest('/api/v1/voice/briefing/evening', briefingRespSchema);
      setBriefing(res.data);
      speakText(isKn ? res.data.spokenBriefingKn : res.data.spokenBriefingEn);
    } catch (err) {
      const msg = localizeApiErrorToast(
        err,
        appLocale,
        isKn ? 'ಸಂಜೆ ವರದಿ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not load evening briefing.',
      );
      setErrorMsg(isKn ? msg.titleKn : msg.title);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncOffline = async (item: OfflineVoiceDraftRecord) => {
    setBusy(true);
    try {
      await removeOfflineVoiceDraft(item.id);
      setOfflineDrafts(await listOfflineVoiceDrafts());
      await interpretUtterance(item.transcriptText, 'manual_text');
    } finally {
      setBusy(false);
    }
  };

  const keypadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '.'];

  return (
    <div className="relative min-h-screen bg-[var(--gh-bg)] text-[var(--gh-ink)]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_75%_45%_at_80%_0%,rgba(198,164,119,0.12)_0%,transparent_60%),linear-gradient(180deg,var(--gh-bg)_0%,var(--gh-bg-soft)_50%,var(--gh-bg)_100%)]"
      />
      <div className="relative z-10 mx-auto max-w-2xl space-y-5 px-4 py-5 pb-28">
        <ContextualPageHeader
          eyebrow="Gahariel VoiceOS"
          title={isKn ? 'ಧ್ವನಿ ಮತ್ತು ಕೀಪ್ಯಾಡ್ ಸಹಾಯಕ' : 'Voice & Keypad Assistant'}
          subtitle={
            isKn
              ? 'ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಸೈಟ್ ಹಾಜರಾತಿ, ಖರ್ಚು ಮತ್ತು ಪ್ರಗತಿ ದಾಖಲಿಸಿ.'
              : 'Record site attendance, expenses, and progress updates in Kannada or English.'
          }
          imageSrc="/images/sunlit/crew-inspection.webp"
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVoiceLocale('kn-IN')}
                aria-pressed={voiceLocale === 'kn-IN'}
                className={`min-h-[44px] rounded-md border px-3.5 text-sm font-semibold ${
                  voiceLocale === 'kn-IN'
                    ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2] hover:bg-[#9A3C23]'
                    : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] text-[var(--gh-ink)]'
                }`}
              >
                ಕನ್ನಡ
              </button>
              <button
                type="button"
                onClick={() => setVoiceLocale('en-IN')}
                aria-pressed={voiceLocale === 'en-IN'}
                className={`min-h-[44px] rounded-md border px-3.5 text-sm font-semibold ${
                  voiceLocale === 'en-IN'
                    ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2] hover:bg-[#9A3C23]'
                    : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] text-[var(--gh-ink)]'
                }`}
              >
                English
              </button>
            </div>
          }
        />

        {/* Honest Device Capability Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-3 text-xs text-[var(--gh-ink)]">
          <span>
            {asrAvailable
              ? isKn
                ? 'ಬ್ರೌಸರ್ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಸಿದ್ಧವಾಗಿದೆ (ಕನ್ನಡ / English).'
                : 'Browser speech recognition available (Kannada / English).'
              : isKn
                ? 'ಬ್ರೌಸರ್ ಮೈಕ್ ASR ಲಭ್ಯವಿಲ್ಲ — ದೊಡ್ಡ ಕೀಪ್ಯಾಡ್ ಅಥವಾ ಪಠ್ಯ ಬಳಸಿ.'
                : 'Browser speech recognition unavailable — use the large keypad or text box.'}
          </span>
          {!ttsCap.hasKannadaVoice && isKn ? (
            <span className="rounded bg-[#B3482C] px-2.5 py-1 text-xs font-semibold text-[#FAF7F2]">
              TTS: ಪಠ್ಯ ಸಾರಾಂಶ
            </span>
          ) : (
            <span className="rounded border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--gh-ink)]">
              {isKn ? 'kn-IN / en-IN ಮಾತ್ರ' : 'kn-IN / en-IN Only'}
            </span>
          )}
        </div>

        {/* Project Selector */}
        <div className="rounded-lg border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-4">
          <label
            htmlFor="voice-project-select"
            className="block text-sm font-semibold text-[var(--gh-ink)]"
          >
            {isKn ? 'ಪ್ರಾಜೆಕ್ಟ್ ಆಯ್ಕೆಮಾಡಿ' : 'Select Project'}
          </label>
          <select
            id="voice-project-select"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="mt-2 min-h-[48px] w-full rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-base text-[var(--gh-ink)]"
          >
            <option value="">{isKn ? '-- ಸ್ವಯಂ ಗುರುತಿಸಿ --' : '-- Auto-detect from voice --'}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Prominent Centered Microphone Control (>= 72x72px) */}
        <section className="flex flex-col items-center rounded-xl border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-6 text-center">
          <button
            type="button"
            onClick={toggleMic}
            aria-label={isKn ? 'ಮಾತನಾಡಲು ಒತ್ತಿರಿ' : 'Tap to Speak'}
            aria-pressed={listening}
            className={`flex h-20 w-20 items-center justify-center rounded-full border-2 transition ${
              listening
                ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2] hover:bg-[#9A3C23]'
                : 'border-[var(--gh-accent)] bg-[var(--gh-bg)] text-[var(--gh-accent)] hover:bg-[var(--gh-bg-soft)]'
            }`}
          >
            {listening ? <MicOff className="h-9 w-9" /> : <Mic className="h-9 w-9" />}
          </button>
          <p className="mt-3 text-lg font-bold text-[var(--gh-ink)]">
            {listening
              ? isKn
                ? 'ಕೇಳುತ್ತಿದೆ... ನಿಲ್ಲಿಸಲು ಒತ್ತಿರಿ'
                : 'Listening... Tap to stop'
              : isKn
                ? 'ಮಾತನಾಡಲು ಮೈಕ್ ಒತ್ತಿರಿ'
                : 'Tap Mic & Speak'}
          </p>

          {/* Manual / Fallback Text + Submit */}
          <div className="mt-4 flex w-full flex-col gap-2 sm:flex-row">
            <input
              type="text"
              aria-label={isKn ? 'ಧ್ವನಿ ಅಥವಾ ಪಠ್ಯ ವಾಕ್ಯ' : 'Voice or text command'}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={isKn ? 'ಉದಾ: ಸಿಮೆಂಟ್ ಖರ್ಚು 500 ನಗದು' : 'e.g., Spent 500 on cement cash'}
              className="min-h-[48px] flex-1 rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-base text-[var(--gh-ink)]"
            />
            <Button
              size="accessible"
              disabled={busy || !transcript.trim()}
              onClick={() => void interpretUtterance(transcript, 'manual_text')}
            >
              {isKn ? 'ಪರಿಶೀಲಿಸಿ' : 'Interpret'}
            </Button>
          </div>

          {/* Quick Examples */}
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {[
              'ಸಿಮೆಂಟ್ ಖರ್ಚು 500 ನಗದು',
              'Customer paid 25000 by upi',
              'Worker advance 1000 cash',
              'Evening briefing',
            ].map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setTranscript(ex);
                  void interpretUtterance(ex, 'manual_text');
                }}
                className="min-h-[48px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] px-3 text-xs font-medium text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
              >
                {ex}
              </button>
            ))}
          </div>
        </section>

        {ttsNotice && (
          <div
            role="status"
            className="rounded-lg border border-[var(--gh-accent)] bg-[var(--gh-surface)] p-3 text-sm text-[var(--gh-ink)]"
          >
            {ttsNotice}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--gh-danger)] bg-[var(--gh-surface)] p-3 text-sm font-medium text-[var(--gh-danger)]"
          >
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div
            role="status"
            className="rounded-lg border border-[var(--gh-success,#2D5E44)] bg-[var(--gh-surface)] p-3 text-sm font-medium text-[var(--gh-success,#2D5E44)]"
          >
            {successMsg}
          </div>
        )}

        {/* Pending Confirmation Screen (Explicit Touch Confirmation Required) */}
        {activeDraft && (
          <section
            aria-label={isKn ? 'ಖಚಿತಪಡಿಸುವ ಪರದೆ' : 'Confirmation Review'}
            className="space-y-4 rounded-xl border-2 border-[var(--gh-accent)] bg-[var(--gh-surface)] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--gh-ink)]">
                  {isKn ? 'ದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ' : 'Review Before Saving'}
                </p>
                <h2 className="text-xl font-bold text-[var(--gh-ink)]">
                  {isKn
                    ? activeDraft.confirmationSummary.headlineKn
                    : activeDraft.confirmationSummary.headlineEn}
                </h2>
              </div>
              <div className="flex gap-2">
                <Button
                  size="accessible"
                  variant="secondary"
                  onClick={() =>
                    speakText(
                      isKn
                        ? activeDraft.confirmationSummary.spokenReadBackKn
                        : activeDraft.confirmationSummary.spokenReadBackEn,
                    )
                  }
                >
                  <Volume2 className="mr-1 h-4 w-4" />
                  {isKn ? 'ಮತ್ತೆ ಕೇಳಿ' : 'Replay'}
                </Button>
                {speaking && (
                  <Button
                    size="accessible"
                    variant="secondary"
                    onClick={() => {
                      stopSpeaking();
                      setSpeaking(false);
                    }}
                  >
                    <Square className="mr-1 h-4 w-4" />
                    {isKn ? 'ನಿಲ್ಲಿಸಿ' : 'Stop'}
                  </Button>
                )}
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeDraft.confirmationSummary.facts.map((fact) => (
                <div
                  key={fact.labelEn}
                  className="rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3"
                >
                  <dt className="text-xs text-[var(--gh-ink-muted)]">{isKn ? fact.labelKn : fact.labelEn}</dt>
                  <dd className="text-lg font-bold text-[var(--gh-ink)]">
                    {isKn ? fact.valueKn : fact.valueEn}
                  </dd>
                </div>
              ))}
            </dl>

            {/* Candidate Disambiguation */}
            {(activeDraft.ambiguityFlags as VoiceAmbiguityFlag[]).map((flag) => (
              <div
                key={flag.field}
                className="space-y-2 rounded-md border border-[var(--gh-accent)] bg-[var(--gh-bg)] p-3"
              >
                <p className="text-sm font-semibold text-[var(--gh-ink)]">
                  {isKn ? flag.messageKn : flag.messageEn}
                </p>
                {flag.candidates.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {flag.candidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => void handleApplyCandidate(flag.field, cand.id)}
                        className="min-h-[48px] rounded-md border border-[var(--gh-accent)] bg-[var(--gh-surface)] px-3 text-sm font-semibold text-[var(--gh-ink)]"
                      >
                        {cand.label}
                        {cand.sublabel ? ` (${cand.sublabel})` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {/* Explicit Yes / Fix / Cancel Controls */}
            <div className="flex flex-wrap gap-3 pt-2">
              {activeDraft.confirmationSummary.requiresExplicitConfirm && (
                <Button
                  size="accessible"
                  disabled={busy}
                  onClick={() => void handleConfirmDraft()}
                  className="flex-1 bg-[#B3482C] text-[#FAF7F2] hover:bg-[#9A3C23]"
                >
                  <Check className="mr-2 h-5 w-5" />
                  {isKn ? 'ಹೌದು — ಖಚಿತಪಡಿಸಿ' : 'Confirm & Save'}
                </Button>
              )}
              <Button
                size="accessible"
                variant="secondary"
                disabled={busy}
                onClick={() => setEditMode((v) => !v)}
              >
                <Pencil className="mr-2 h-4 w-4" />
                {isKn ? 'ಸರಿಪಡಿಸಿ' : 'Fix Amount'}
              </Button>
              <Button
                size="accessible"
                variant="secondary"
                disabled={busy}
                onClick={() => void handleCancelDraft()}
              >
                <X className="mr-2 h-4 w-4" />
                {isKn ? 'ರದ್ದು' : 'Cancel'}
              </Button>
            </div>
          </section>
        )}

        {/* Large Accessible Numeric Keypad (for noisy sites / low-literacy entry / Fix mode) */}
        <section className="rounded-xl border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--gh-ink)]">
              {editMode
                ? isKn
                  ? 'ಸರಿಯಾದ ಮೊತ್ತ ನಮೂದಿಸಿ (₹)'
                  : 'Enter Corrected Amount (₹)'
                : isKn
                  ? 'ದೊಡ್ಡ ಸಂಖ್ಯೆ ಕೀಪ್ಯಾಡ್ (₹)'
                  : 'Large Numeric Keypad (₹)'}
            </h2>
            <span className="font-mono text-xl font-bold tabular-nums text-[var(--gh-ink)]">
              ₹ {keypadValue || '0'}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {keypadKeys.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  setKeypadValue((prev) =>
                    k === '.' && prev.includes('.') ? prev : (prev + k).slice(0, 10),
                  )
                }
                className="min-h-[52px] rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] text-lg font-bold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
              >
                {k}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Button
              size="accessible"
              variant="secondary"
              onClick={() => setKeypadValue((prev) => prev.slice(0, -1))}
              className="flex-1"
            >
              <Delete className="mr-1 h-5 w-5" />
              {isKn ? 'ಅಳಿಸಿ' : 'Backspace'}
            </Button>
            <Button
              size="accessible"
              disabled={!keypadValue || busy}
              onClick={() => void handleApplyKeypadAmount()}
              className="flex-1 bg-[#B3482C] text-[#FAF7F2] hover:bg-[#9A3C23]"
            >
              {activeDraft
                ? isKn
                  ? 'ಮೊತ್ತ ಬದಲಾಯಿಸಿ'
                  : 'Update Draft Amount'
                : isKn
                  ? 'ಖರ್ಚು ದಾಖಲಿಸಿ'
                  : 'Use Amount'}
            </Button>
          </div>
        </section>

        {/* Offline Pending Sync Queue */}
        {offlineDrafts.length > 0 && (
          <section className="space-y-2 rounded-xl border border-[var(--gh-accent)] bg-[var(--gh-surface)] p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--gh-ink)]">
              <WifiOff className="h-4 w-4 text-[var(--gh-accent)]" />
              {isKn ? 'ಆಫ್‌ಲೈನ್ ಬಾಕಿ ಡ್ರಾಫ್ಟ್‌ಗಳು' : 'Offline Pending Sync Drafts'}
            </div>
            {offlineDrafts.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3"
              >
                <div>
                  <p className="text-sm font-medium text-[var(--gh-ink)]">{item.transcriptText}</p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">{item.syncStatus}</p>
                </div>
                <Button size="accessible" onClick={() => void handleSyncOffline(item)}>
                  <RefreshCw className="mr-1 h-4 w-4" />
                  {isKn ? 'ಸಿಂಕ್ ಮಾಡಿ' : 'Sync Now'}
                </Button>
              </div>
            ))}
          </section>
        )}

        {/* Multi-Site Evening Business Briefing */}
        <section className="space-y-3 rounded-xl border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--gh-ink)]">
              {isKn ? 'ಸಂಜೆ ವ್ಯಾಪಾರ ವರದಿ' : 'Evening Business Briefing'}
            </h2>
            <Button
              size="accessible"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleLoadBriefing()}
            >
              <Volume2 className="mr-2 h-4 w-4" />
              {isKn ? 'ಇಂದಿನ ವರದಿ ಕೇಳಿ' : 'Read Today’s Briefing'}
            </Button>
          </div>
          {briefing && (
            <p className="rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-bg)] p-3 text-sm leading-relaxed text-[var(--gh-ink)]">
              {isKn ? briefing.spokenBriefingKn : briefing.spokenBriefingEn}
            </p>
          )}
        </section>

        <div className="pt-2">
          <Link
            to="/app/contractor/simple"
            className="inline-flex min-h-[48px] items-center rounded-md border border-[var(--gh-line,var(--gh-hairline))] bg-[var(--gh-surface)] px-4 text-sm font-semibold text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            {isKn ? '← ಸುಲಭ ಮೋಡ್‌ಗೆ ಹಿಂತಿರುಗಿ' : '← Back to Simple Mode'}
          </Link>
        </div>
      </div>
    </div>
  );
}
