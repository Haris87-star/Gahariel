import { describe, expect, it } from 'vitest';
import {
  decimalStringToScaledInt,
  extractNumbersFromText,
  normalizeVoiceTranscript,
  parseVoiceUtterance,
} from '@gahariel/domain';

describe('Phase 7 VoiceOS Domain Parser (Kannada & English Only)', () => {
  it('normalizes Kannada digits ೦-೯ and deduplicates repeated ASR fragments', () => {
    expect(normalizeVoiceTranscript('ಸಿಮೆಂಟ್ ೫೦೦ ಸಿಮೆಂಟ್ ೫೦೦')).toBe('ಸಿಮೆಂಟ್ 500');
    expect(normalizeVoiceTranscript('cement 600 600 bags')).toBe('cement 600 bags');
  });

  it('converts decimal strings to exact integer paise/milli without float precision drift', () => {
    expect(decimalStringToScaledInt('1250.50', 100)).toBe(125_050);
    expect(decimalStringToScaledInt('19.99', 100)).toBe(1_999);
    expect(decimalStringToScaledInt('2.375', 1000)).toBe(2_375);
    expect(decimalStringToScaledInt('invalid', 100)).toBeNull();
  });

  it('parses English and Kannada number words and detects mid-sentence corrections', () => {
    const enWords = extractNumbersFromText('paid twenty five thousand for steel');
    expect(enWords.numbers[0]?.valueScaled).toBe(25_000_000);

    const knWords = extractNumbersFromText('ಐದು ನೂರು ರೂಪಾಯಿ ಸಿಮೆಂಟ್ ಖರ್ಚು');
    expect(knWords.numbers[0]?.valueScaled).toBe(500_000);

    const corrected = extractNumbersFromText('cement expense 500 no 600 cash');
    expect(corrected.correctionDetected).toBe(true);
    expect(corrected.numbers[corrected.numbers.length - 1]?.valueScaled).toBe(600_000);
  });

  it('strictly rejects unsupported languages (Hindi, Tamil, Telugu, Malayalam) per ADR-033', () => {
    for (const sample of [
      'सीमेंट का खर्चा 500 रुपये',
      'சிமெண்ட் செலவு 500 ரூபாய்',
      'సిమెంట్ ఖర్చు 500 రూపాయలు',
      'സിമന്റ് ചെലവ് 500 രൂപ',
    ]) {
      const res = parseVoiceUtterance({
        transcriptText: sample,
        locale: 'kn-IN',
        referenceDate: '2026-12-04',
      });
      expect(res.parsedIntent.detectedLocale).toBe('unsupported');
      expect(res.parsedIntent.intentType).toBe('unknown_or_clarify');
      expect(res.ambiguityFlags.some((f) => f.reasonCode === 'unsupported_language')).toBe(true);
    }
  });

  it('parses expense in English & Kannada with exact paise and requiresExplicitConfirm=true', () => {
    const enRes = parseVoiceUtterance({
      transcriptText: 'Spent 4500 on cement by upi',
      locale: 'en-IN',
      projectId: 'prj_1',
      referenceDate: '2026-12-04',
    });
    expect(enRes.parsedIntent.intentType).toBe('record_expense');
    expect(enRes.parsedIntent.category).toBe('material');
    expect(enRes.parsedIntent.paymentMethod).toBe('upi');
    expect(enRes.parsedIntent.amountPaise).toBe(450_000);
    expect(enRes.confirmationSummary.requiresExplicitConfirm).toBe(true);

    const knRes = parseVoiceUtterance({
      transcriptText: 'ಸಿಮೆಂಟ್ ಖರ್ಚು ೧೨೦೦ ನಗದು',
      locale: 'kn-IN',
      projectId: 'prj_1',
      referenceDate: '2026-12-04',
    });
    expect(knRes.parsedIntent.intentType).toBe('record_expense');
    expect(knRes.parsedIntent.amountPaise).toBe(120_000);
    expect(knRes.parsedIntent.paymentMethod).toBe('cash');
  });

  it('parses workforce, material, ScopeLock, payment, quotation, navigation & briefing intents', () => {
    const att = parseVoiceUtterance({
      transcriptText: 'Mark morning attendance present for Ramesh',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(att.parsedIntent.intentType).toBe('mark_attendance');
    expect(att.parsedIntent.shiftSlot).toBe('morning');
    expect(att.parsedIntent.attendanceStatus).toBe('present');

    const adv = parseVoiceUtterance({
      transcriptText: 'Worker advance 2000 cash',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(adv.parsedIntent.intentType).toBe('record_worker_advance');
    expect(adv.parsedIntent.amountPaise).toBe(200_000);

    const mat = parseVoiceUtterance({
      transcriptText: 'Received 50 bags cement stock',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(mat.parsedIntent.intentType).toBe('material_stock_action');
    expect(mat.parsedIntent.quantityMilli).toBe(50_000);
    expect(mat.parsedIntent.unit).toBe('bags');

    const scope = parseVoiceUtterance({
      transcriptText: 'Add work scope lock 15000 extra tile work',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(scope.parsedIntent.intentType).toBe('create_scopelock_draft');
    expect(scope.parsedIntent.scopeRequestType).toBe('add_work');
    expect(scope.parsedIntent.amountPaise).toBe(1_500_000);

    const pay = parseVoiceUtterance({
      transcriptText: 'Customer paid 50000 by bank transfer',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(pay.parsedIntent.intentType).toBe('record_customer_payment');
    expect(pay.parsedIntent.paymentMethod).toBe('bank_transfer');
    expect(pay.parsedIntent.amountPaise).toBe(5_000_000);

    const brief = parseVoiceUtterance({
      transcriptText: 'Give me evening briefing',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(brief.parsedIntent.intentType).toBe('evening_briefing');
    expect(brief.confirmationSummary.requiresExplicitConfirm).toBe(false);

    const nav = parseVoiceUtterance({
      transcriptText: 'Open workers',
      locale: 'en-IN',
      referenceDate: '2026-12-04',
    });
    expect(nav.parsedIntent.intentType).toBe('navigate_workspace');
    expect(nav.parsedIntent.navigationTarget).toBe('workers');
    expect(nav.confirmationSummary.requiresExplicitConfirm).toBe(false);
  });

  it('routes EN/KN expense questions to query_financial_summary and supports Kannada navigation & absent attendance', () => {
    const qEn = parseVoiceUtterance({
      transcriptText: "How much is today's expense?",
      locale: 'en-IN',
      referenceDate: '2026-12-25',
    });
    expect(qEn.parsedIntent.intentType).toBe('query_financial_summary');

    const qEn2 = parseVoiceUtterance({
      transcriptText: "Read today's expenses",
      locale: 'en-IN',
      referenceDate: '2026-12-25',
    });
    expect(qEn2.parsedIntent.intentType).toBe('query_financial_summary');

    const qKn = parseVoiceUtterance({
      transcriptText: 'ಇವತ್ತಿನ ಖರ್ಚು ಎಷ್ಟು?',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(qKn.parsedIntent.intentType).toBe('query_financial_summary');

    const navKn = parseVoiceUtterance({
      transcriptText: 'ಕೆಲಸಗಾರರು ತೆರೆ',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(navKn.parsedIntent.intentType).toBe('navigate_workspace');
    expect(navKn.parsedIntent.navigationTarget).toBe('workers');

    const satKn = parseVoiceUtterance({
      transcriptText: 'ಶನಿವಾರ ಲೆಕ್ಕ ತೋರಿಸು',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(satKn.parsedIntent.intentType).toBe('query_saturday_accounts');

    const absKn = parseVoiceUtterance({
      transcriptText: 'ಕಮಲೇಶ್ ಇವತ್ತು ಕೆಲಸಕ್ಕೆ ಬಂದಿಲ್ಲ',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(absKn.parsedIntent.intentType).toBe('mark_attendance');
    expect(absKn.parsedIntent.attendanceStatus).toBe('absent');
  });

  it('guards Saturday accounts, EN/KN navigation aliases, absent/half-day attendance & shorthand aliases against regressions', () => {
    // 1. Kannada expense read-back phrase
    const qKnRead = parseVoiceUtterance({
      transcriptText: 'ಖರ್ಚು ಓದು',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(qKnRead.parsedIntent.intentType).toBe('query_financial_summary');
    expect(qKnRead.parsedIntent.confidenceBps).toBeGreaterThanOrEqual(9100);

    // 2. Saturday Accounts in EN & KN
    for (const phrase of [
      { text: 'Saturday accounts', locale: 'en-IN' as const },
      { text: 'Open Saturday accounts', locale: 'en-IN' as const },
      { text: 'ಶನಿವಾರ ಲೆಕ್ಕ', locale: 'kn-IN' as const },
      { text: 'ಶನಿವಾರ ಲೆಕ್ಕ ತೋರಿಸು', locale: 'kn-IN' as const },
    ]) {
      const res = parseVoiceUtterance({
        transcriptText: phrase.text,
        locale: phrase.locale,
        referenceDate: '2026-12-25',
      });
      expect(res.parsedIntent.intentType).toBe('query_saturday_accounts');
    }

    // 3. EN & KN navigation aliases (including sites, labour, finance, clients)
    const navCases: Array<{ text: string; locale: 'en-IN' | 'kn-IN'; target: string }> = [
      { text: 'Open sites', locale: 'en-IN', target: 'projects' },
      { text: 'Go to labour', locale: 'en-IN', target: 'workers' },
      { text: 'Show finance', locale: 'en-IN', target: 'money' },
      { text: 'Open clients', locale: 'en-IN', target: 'customers' },
      { text: 'ಸೈಟ್ ತೆರೆ', locale: 'kn-IN', target: 'projects' },
      { text: 'ಹಣ ತೋರಿಸು', locale: 'kn-IN', target: 'money' },
      { text: 'ಗ್ರಾಹಕರು ತೋರಿಸು', locale: 'kn-IN', target: 'customers' },
      { text: 'ಕೆಲಸಗಾರರು ತೆರೆ', locale: 'kn-IN', target: 'workers' },
    ];
    for (const nc of navCases) {
      const res = parseVoiceUtterance({
        transcriptText: nc.text,
        locale: nc.locale,
        referenceDate: '2026-12-25',
      });
      expect(res.parsedIntent.intentType).toBe('navigate_workspace');
      expect(res.parsedIntent.navigationTarget).toBe(nc.target);
      expect(res.confirmationSummary.requiresExplicitConfirm).toBe(false);
    }

    // 4. Kannada absent (ಗೈರು) & half-day (ಅರ್ಧ ದಿನ) attendance
    const gairu = parseVoiceUtterance({
      transcriptText: 'ರಮೇಶ್ ಇವತ್ತು ಗೈರು',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(gairu.parsedIntent.intentType).toBe('mark_attendance');
    expect(gairu.parsedIntent.attendanceStatus).toBe('absent');

    const halfKn = parseVoiceUtterance({
      transcriptText: 'ರಮೇಶ್ ಇವತ್ತು ಅರ್ಧ ದಿನ ಕೆಲಸ ಮಾಡಿದ್ದಾರೆ',
      locale: 'kn-IN',
      referenceDate: '2026-12-25',
    });
    expect(halfKn.parsedIntent.intentType).toBe('mark_attendance');
    expect(halfKn.parsedIntent.attendanceStatus).toBe('half_day');

    // 5. Shorthand aliases (expense & customer payment)
    const cement = parseVoiceUtterance({
      transcriptText: 'cement 5000',
      locale: 'en-IN',
      referenceDate: '2026-12-25',
    });
    expect(cement.parsedIntent.intentType).toBe('record_expense');
    expect(cement.parsedIntent.amountPaise).toBe(500000);

    const glass = parseVoiceUtterance({
      transcriptText: 'glass 8000',
      locale: 'en-IN',
      referenceDate: '2026-12-25',
    });
    expect(glass.parsedIntent.intentType).toBe('record_expense');
    expect(glass.parsedIntent.amountPaise).toBe(800000);

    const recv = parseVoiceUtterance({
      transcriptText: 'received 50000',
      locale: 'en-IN',
      referenceDate: '2026-12-25',
    });
    expect(recv.parsedIntent.intentType).toBe('record_customer_payment');
    expect(recv.parsedIntent.amountPaise).toBe(5000000);
  });
});
