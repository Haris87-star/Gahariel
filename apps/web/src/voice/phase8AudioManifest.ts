export interface Phase8VoicePrompt {
  id: string;
  labelEn: string;
  labelKn: string;
  spokenTextEn: string;
  spokenTextKn: string;
}

export const PHASE8_VOICE_PROMPTS: readonly Phase8VoicePrompt[] = [
  {
    id: 'ready_work',
    labelEn: 'What work can start?',
    labelKn: 'ಯಾವ ಕೆಲಸ ಶುರು ಮಾಡಬಹುದು?',
    spokenTextEn: 'Checking tasks that are ready to start on this site.',
    spokenTextKn: 'ಈ ಸೈಟ್‌ನಲ್ಲಿ ಈಗ ಶುರು ಮಾಡಬಹುದಾದ ಕೆಲಸಗಳನ್ನು ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ.',
  },
  {
    id: 'blocked_work',
    labelEn: 'What work is blocked?',
    labelKn: 'ಯಾವ ಕೆಲಸ ತಡೆಯಾಗಿದೆ?',
    spokenTextEn: 'Listing blocked tasks and pending inspections.',
    spokenTextKn: 'ತಡೆಯಾದ ಕೆಲಸಗಳು ಮತ್ತು ಬಾಕಿ ಇರುವ ತಪಾಸಣೆಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ.',
  },
  {
    id: 'hidden_work',
    labelEn: 'Record concealed work',
    labelKn: 'ಅಡಗಿದ ಕೆಲಸ ದಾಖಲಿಸಿ',
    spokenTextEn: 'Record concealed plumbing, wiring, or waterproofing before closing.',
    spokenTextKn: 'ಪ್ಲಾಸ್ಟರಿಂಗ್ ಮೊದಲು ಪೈಪ್, ವೈರಿಂಗ್ ಅಥವಾ ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್ ದಾಖಲಿಸಿ.',
  },
] as const;

export function speakBilingualGuidance(text: string, locale: 'en' | 'kn'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale === 'kn' ? 'kn-IN' : 'en-IN';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Graceful no-op when TTS is unavailable on device
  }
}
