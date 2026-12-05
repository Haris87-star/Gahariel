import type { VoiceLocale } from '@gahariel/schemas';

export interface SpeechRecognitionLikeEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string; confidence: number };
  }>;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionLikeEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface TtsCapability {
  supported: boolean;
  hasKannadaVoice: boolean;
  hasEnglishVoice: boolean;
}

export function detectTtsCapability(): TtsCapability {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { supported: false, hasKannadaVoice: false, hasEnglishVoice: false };
  }
  const voices = window.speechSynthesis.getVoices();
  const hasKannadaVoice = voices.some((v) => v.lang.toLowerCase().startsWith('kn'));
  const hasEnglishVoice = voices.some((v) => v.lang.toLowerCase().startsWith('en'));
  return { supported: true, hasKannadaVoice, hasEnglishVoice };
}

/**
 * Speaks text strictly in the requested locale (kn-IN or en-IN).
 * Never silently substitutes English/Hindi audio when Kannada TTS is unavailable.
 */
export function speakStrictlyInLocale(
  text: string,
  locale: VoiceLocale,
  callbacks?: { onStart?: () => void; onEnd?: () => void },
): { spoken: boolean; reason?: 'tts_unsupported' | 'no_kannada_voice' | 'no_english_voice' } {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { spoken: false, reason: 'tts_unsupported' };
  }
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();

  let selectedVoice: SpeechSynthesisVoice | undefined;
  if (locale === 'kn-IN') {
    selectedVoice = voices.find((v) => v.lang.toLowerCase().startsWith('kn'));
    if (!selectedVoice) {
      return { spoken: false, reason: 'no_kannada_voice' };
    }
  } else {
    selectedVoice =
      voices.find((v) => v.lang.toLowerCase() === 'en-in') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (!selectedVoice && voices.length > 0) {
      return { spoken: false, reason: 'no_english_voice' };
    }
  }

  synth.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = locale;
  if (selectedVoice) utter.voice = selectedVoice;
  utter.rate = 0.95;
  utter.onstart = () => callbacks?.onStart?.();
  utter.onend = () => callbacks?.onEnd?.();
  utter.onerror = () => callbacks?.onEnd?.();
  synth.speak(utter);
  return { spoken: true };
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
