import { describe, expect, it } from 'vitest';
import { resolvePublicRegistrationNote } from '../../apps/web/src/routes/publicRegistrationCopy.js';

describe('resolvePublicRegistrationNote', () => {
  it('uses natural, concise onboarding copy without auto-activating trials when open', () => {
    const en = resolvePublicRegistrationNote('open', 'en');
    const kn = resolvePublicRegistrationNote('open', 'kn');
    expect(en).toContain('Create your Gahariel account');
    expect(en).not.toContain('30-day card-free trial');
    expect(kn).toContain('ಗಹಾರಿಯೆಲ್ ಖಾತೆ ತೆರೆಯಿರಿ');
  });

  it('shows restricted-access messaging without claiming open signup when restricted', () => {
    const en = resolvePublicRegistrationNote('restricted', 'en');
    const kn = resolvePublicRegistrationNote('restricted', 'kn');
    expect(en).toContain('Restricted access');
    expect(en).not.toContain('30-day card-free trial');
    expect(kn).toContain('ಸೀಮಿತ ಪ್ರವೇಶ');
  });

  it('shows paused messaging when registration is disabled', () => {
    const en = resolvePublicRegistrationNote('disabled', 'en');
    const kn = resolvePublicRegistrationNote('disabled', 'kn');
    expect(en).toContain('currently paused');
    expect(kn).toContain('ವಿರಾಮದಲ್ಲಿದೆ');
  });
});
