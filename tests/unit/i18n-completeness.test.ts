import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../../apps/web/src/i18n/en.js';
import { kn } from '../../apps/web/src/i18n/kn.js';
import { localizeApiError } from '../../apps/web/src/i18n/errorMessages.js';
import { humanizeRole, humanizeStatus } from '../../apps/web/src/i18n/statusLabels.js';
import { ClientApiError } from '../../apps/web/src/lib/apiClient.js';

function collectLeafStrings(obj: unknown, prefix = ''): Map<string, string> {
  const result = new Map<string, string>();
  if (typeof obj === 'string') {
    result.set(prefix, obj);
    return result;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => {
      for (const [k, v] of collectLeafStrings(item, `${prefix}[${idx}]`)) {
        result.set(k, v);
      }
    });
    return result;
  }
  if (obj && typeof obj === 'object') {
    for (const [key, value] of Object.entries(obj)) {
      const next = prefix ? `${prefix}.${key}` : key;
      for (const [k, v] of collectLeafStrings(value, next)) {
        result.set(k, v);
      }
    }
  }
  return result;
}

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Priority Zero: Complete Kannada Localization Completeness', () => {
  it('ensures en and kn dictionaries have identical keys and non-empty strings', () => {
    const enLeaves = collectLeafStrings(en);
    const knLeaves = collectLeafStrings(kn);

    expect([...knLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());

    for (const [key, value] of knLeaves.entries()) {
      expect(value.trim().length, `Missing Kannada translation for ${key}`).toBeGreaterThan(0);
    }
  });

  it('localizes API error codes and message_kn into natural Kannada', () => {
    const serverLocalized = new ClientApiError(
      409,
      'VERSION_CONFLICT',
      'Version mismatch',
      'req_1',
      'ಈ ದಾಖಲೆ ಬೇರೆಯವರಿಂದ ನವೀಕರಿಸಲಾಗಿದೆ.',
    );
    expect(localizeApiError(serverLocalized, 'kn', 'Fallback EN', 'Fallback KN')).toBe(
      'ಈ ದಾಖಲೆ ಬೇರೆಯವರಿಂದ ನವೀಕರಿಸಲಾಗಿದೆ.',
    );
    expect(localizeApiError(serverLocalized, 'en', 'Fallback EN', 'Fallback KN')).toBe(
      'This record was updated elsewhere. Refresh and try again.',
    );

    const codeOnly = new ClientApiError(403, 'FORBIDDEN', 'Forbidden');
    expect(localizeApiError(codeOnly, 'kn', 'Fallback EN', 'Fallback KN')).toBe(
      'ಈ ಕ್ರಿಯೆಗೆ ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.',
    );

    const unknown = new Error('network error');
    expect(localizeApiError(unknown, 'kn', 'Fallback EN', 'Fallback KN')).toBe('Fallback KN');
    expect(localizeApiError(unknown, 'en', 'Fallback EN', 'Fallback KN')).toBe('Fallback EN');
  });

  it('provides human-friendly localized status & role labels in EN and KN without raw enums', () => {
    const statuses = [
      'planning',
      'active',
      'paused',
      'handover',
      'completed',
      'terminated',
      'draft',
      'submitted',
      'under_review',
      'clarification_requested',
      'contractor_approved',
      'customer_approved',
      'implemented',
      'rejected',
      'withdrawn',
      'disputed',
      'superseded',
      'pending',
      'accepted',
      'revoked',
      'suspended',
      'ok',
      'degraded',
      'deferred',
      'scopelock_credit',
      'customer_payment',
      'customer_refund',
    ];
    for (const s of statuses) {
      const enVal = humanizeStatus(s, 'en');
      const knVal = humanizeStatus(s, 'kn');
      expect(enVal.label).not.toBe(s);
      expect(knVal.label).not.toBe(s);
      expect(knVal.label).not.toMatch(/^[a-z_]+$/);
    }

    const roles = [
      'platform_admin',
      'contractor_owner',
      'contractor_manager',
      'supervisor_engineer',
      'worker_subcontractor',
      'customer',
      'supplier',
      'accountant',
    ];
    for (const r of roles) {
      expect(humanizeRole(r, 'kn')).not.toBe(r);
      expect(humanizeRole(r, 'en')).not.toBe(r);
    }
  });

  it('guards against hardcoded English UI prop literals and raw ClientApiError fallbacks in TSX routes', () => {
    const routesDir = path.resolve('apps/web/src/routes');
    const files = collectTsxFiles(routesDir);
    expect(files.length).toBeGreaterThan(10);

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      {
        name: 'Hardcoded ClientApiError fallback message in TSX',
        regex: /err instanceof ClientApiError \? err\.message :/g,
      },
      {
        name: 'Hardcoded emptyLabel="..." string literal',
        regex: /emptyLabel="[A-Za-z][^"]*"/g,
      },
      {
        name: 'Hardcoded caption="..." string literal',
        regex: /caption="[A-Za-z][^"]*"/g,
      },
      {
        name: 'Hardcoded closeLabel="Close"',
        regex: /closeLabel="Close"/g,
      },
      {
        name: 'Hardcoded aria-label="Backspace"',
        regex: /aria-label="Backspace"/g,
      },
    ];

    const violations: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const rule of forbiddenPatterns) {
        if (rule.regex.test(content)) {
          violations.push(`${path.relative(process.cwd(), file)}: ${rule.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
