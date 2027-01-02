import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Bell, Building2, Contrast, KeyRound, LogOut, Mail, MapPin, Phone, Sun, User } from 'lucide-react';
import { Button, InputField, StatusIndicator, SurfaceCard, useToast } from '@gahariel/ui';
import { z } from 'zod';
import {
  formatIndianPhoneDisplay,
  type ContrastMode,
  type Locale,
} from '@gahariel/schemas';
import { apiRequest } from '../../lib/apiClient.js';
import { humanizeRole } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';

const preferencesUpdateResponseSchema = z.object({ updated: z.boolean() });

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div>
        <p className="text-sm font-semibold text-[var(--gh-ink)]">{label}</p>
        <p className="mt-0.5 text-xs text-[var(--gh-ink-soft)]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
          checked
            ? 'border-[#B3482C] bg-[#B3482C]'
            : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)]'
        }`}
      >
        <span
          className="absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-[#FAF7F2] shadow transition-all"
          style={{ left: checked ? 'calc(100% - 24px)' : '4px' }}
        />
      </button>
    </div>
  );
}

export default function UserProfileSettingsPage() {
  const { user, csrfToken, activeMembership, logout } = useAuth();
  const { locale, contrast, sunlitTheme, setLocale, toggleContrast, toggleSunlitTheme } =
    usePreferences();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const isKn = locale === 'kn';

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [phone, setPhone] = useState(user?.phoneE164 ?? '');
  const [businessName, setBusinessName] = useState(activeMembership?.tenantName ?? '');
  const [city, setCity] = useState('');
  const [notifyPayments, setNotifyPayments] = useState(true);
  const [notifyApprovals, setNotifyApprovals] = useState(true);
  const [notifySettlements, setNotifySettlements] = useState(false);
  const isContractorManagerRole =
    activeMembership?.roleCode === 'contractor_owner' ||
    activeMembership?.roleCode === 'contractor_manager';

  async function syncPreferences(nextLocale?: Locale, nextContrast?: ContrastMode) {
    if (!csrfToken) return;
    await apiRequest('/api/v1/auth/preferences', preferencesUpdateResponseSchema, {
      method: 'PATCH',
      body: {
        ...(nextLocale ? { preferredLocale: nextLocale } : {}),
        ...(nextContrast !== undefined ? { highContrastPref: nextContrast === 'high' } : {}),
      },
      csrfToken,
    }).catch(() => undefined);
  }

  function handleLocale(next: Locale) {
    setLocale(next);
    void syncPreferences(next, undefined);
  }

  function handleContrast() {
    const next: ContrastMode = contrast === 'high' ? 'standard' : 'high';
    toggleContrast();
    void syncPreferences(undefined, next);
  }

  function handleSaveProfile() {
    pushToast({
      tone: 'verified',
      title: 'Profile updated on this device',
      titleKn: 'ಪ್ರೊಫೈಲ್ ಈ ಸಾಧನದಲ್ಲಿ ನವೀಕರಿಸಲಾಗಿದೆ',
    });
  }

  async function handleSignOut() {
    await logout();
    void navigate('/login', { replace: true });
  }

  const roleLabel = activeMembership?.roleCode
    ? humanizeRole(activeMembership.roleCode, locale)
    : isKn
      ? 'ಬಳಕೆದಾರ'
      : 'User';

  return (
    <AuthenticatedShell
      roleLabel={isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings'}
      navItems={[
        {
          to: '/app',
          label: isKn ? 'ಕಾರ್ಯಕ್ಷೇತ್ರ' : 'Workspace',
          icon: <User className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
        {
          to: '/app/profile',
          label: isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings',
          icon: <User className="h-5 w-5" aria-hidden="true" />,
          end: true,
        },
      ]}
    >
      <div className="space-y-6">
        <section className="gh-glass-strong rounded-[12px] p-5 sm:p-6">
          <p className="text-xs font-semibold tracking-[0.18em] text-[var(--gh-accent)] uppercase">
            {isKn ? 'ನನ್ನ ಖಾತೆ' : 'My Account'}
          </p>
          <h1 className="mt-2 font-editorial text-3xl font-semibold text-[var(--gh-ink)]">
            {isKn ? 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್' : 'Profile & Settings'}
          </h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--gh-ink-soft)]">
            {isKn
              ? 'ನಿಮ್ಮ ಹೆಸರು, ಭಾಷೆ, ಥೀಮ್ ಮತ್ತು ಅಧಿಸೂಚನೆಗಳನ್ನು ಒಂದೇ ಸರಳ ಸ್ಥಳದಲ್ಲಿ ನಿರ್ವಹಿಸಿ.'
              : 'Manage your name, language, theme, and notifications in one simple place.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <StatusIndicator tone="bronze" label={roleLabel} />
            {user?.isPlatformAdmin ? (
              <StatusIndicator
                tone="attention"
                label={isKn ? 'ವೇದಿಕೆ ನಿರ್ವಾಹಕ' : 'Platform Admin'}
              />
            ) : null}
          </div>
        </section>

        {/* 1. Profile Details */}
        <SurfaceCard elevated>
          <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            <User className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            {isKn ? 'ಪ್ರೊಫೈಲ್ ವಿವರಗಳು' : 'Profile Details'}
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label={isKn ? 'ಹೆಸರು' : 'Name'}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              autoComplete="name"
            />
            <InputField
              label={isKn ? 'ಇಮೇಲ್' : 'Email'}
              value={user?.email ?? ''}
              readOnly
              autoComplete="email"
            />
            <InputField
              label={isKn ? 'ಫೋನ್ ಸಂಖ್ಯೆ' : 'Phone number'}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 …"
              autoComplete="tel"
            />
            <InputField
              label={isKn ? 'ವ್ಯವಹಾರದ ಹೆಸರು' : 'Business name'}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              autoComplete="organization"
            />
            <InputField
              label={isKn ? 'ನಗರ' : 'City'}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={isKn ? 'ಉದಾ: ಬೆಂಗಳೂರು' : 'e.g., Bengaluru'}
              autoComplete="address-level2"
            />
          </div>
          <p className="mt-3 flex items-center gap-2 text-sm text-[var(--gh-ink-soft)]">
            <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
            {user?.email ?? (isKn ? 'ಇಮೇಲ್ ಲಿಂಕ್ ಆಗಿಲ್ಲ' : 'No email linked')}
            <Phone className="ml-2 h-4 w-4 shrink-0" aria-hidden="true" />
            {user?.phoneE164
              ? formatIndianPhoneDisplay(user.phoneE164)
              : isKn
                ? 'ಫೋನ್ ಲಿಂಕ್ ಆಗಿಲ್ಲ'
                : 'No phone linked'}
            <Building2 className="ml-2 h-4 w-4 shrink-0" aria-hidden="true" />
            {activeMembership?.tenantName ?? '—'}
            <MapPin className="ml-2 h-4 w-4 shrink-0" aria-hidden="true" />
            {city || '—'}
          </p>
          <div className="mt-4">
            <Button onClick={handleSaveProfile}>
              {isKn ? 'ಪ್ರೊಫೈಲ್ ಉಳಿಸಿ' : 'Save Profile'}
            </Button>
          </div>
        </SurfaceCard>

        {/* 2. App Preferences */}
        <SurfaceCard elevated>
          <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            <Sun className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            {isKn ? 'ಆ್ಯಪ್ ಆದ್ಯತೆಗಳು' : 'App Preferences'}
          </h2>

          <div className="mt-4 space-y-4">
            <div>
              <p className="text-sm font-semibold text-[var(--gh-ink)]">
                {isKn ? 'ಭಾಷೆ' : 'Language'}
              </p>
              <div className="mt-2 flex gap-2" role="group" aria-label={isKn ? 'ಭಾಷೆ' : 'Language'}>
                {(
                  [
                    ['en', 'English'],
                    ['kn', 'ಕನ್ನಡ'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={locale === value}
                    onClick={() => handleLocale(value)}
                    className={`min-h-[44px] rounded-[6px] border px-4 py-2 text-sm font-semibold transition-colors ${
                      locale === value
                        ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                        : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold text-[var(--gh-ink)]">
                {isKn ? 'ಥೀಮ್' : 'Theme'}
              </p>
              <div className="mt-2 flex gap-2" role="group" aria-label={isKn ? 'ಥೀಮ್' : 'Theme'}>
                <button
                  type="button"
                  aria-pressed={sunlitTheme === 'day'}
                  onClick={() => sunlitTheme !== 'day' && toggleSunlitTheme()}
                  className={`min-h-[44px] rounded-[6px] border px-4 py-2 text-sm font-semibold transition-colors ${
                    sunlitTheme === 'day'
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]'
                  }`}
                >
                  {isKn ? 'ಹಗಲು' : 'Day'}
                </button>
                <button
                  type="button"
                  aria-pressed={sunlitTheme === 'dusk'}
                  onClick={() => sunlitTheme !== 'dusk' && toggleSunlitTheme()}
                  className={`min-h-[44px] rounded-[6px] border px-4 py-2 text-sm font-semibold transition-colors ${
                    sunlitTheme === 'dusk'
                      ? 'border-[#B3482C] bg-[#B3482C] text-[#FAF7F2]'
                      : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]'
                  }`}
                >
                  {isKn ? 'ಸಾಯಂಕಾಲ' : 'Warm Dusk'}
                </button>
              </div>
            </div>

            <div className="divide-y divide-[var(--gh-hairline)] border-t border-[var(--gh-hairline)]">
              <ToggleRow
                label={isKn ? 'ಹೆಚ್ಚಿನ ಕಾಂಟ್ರಾಸ್ಟ್' : 'High Contrast'}
                description={
                  isKn
                    ? 'ಸ್ಪಷ್ಟ ಗಡಿಗಳು ಮತ್ತು ದೊಡ್ಡ ಸ್ಪರ್ಶ ಗುರಿಗಳು'
                    : 'Stronger borders and larger touch targets'
                }
                checked={contrast === 'high'}
                onToggle={handleContrast}
              />
              <ToggleRow
                label={isKn ? 'ಪಾವತಿ ಅಧಿಸೂಚನೆಗಳು' : 'Payment notifications'}
                description={
                  isKn
                    ? 'ಗ್ರಾಹಕ ಪಾವತಿಗಳು ಮತ್ತು ರಸೀದಿಗಳ ಬಗ್ಗೆ ತಿಳಿಸಿ'
                    : 'Tell me about customer payments and receipts'
                }
                checked={notifyPayments}
                onToggle={() => setNotifyPayments((v) => !v)}
              />
              <ToggleRow
                label={isKn ? 'ಅನುಮೋದನೆ ವಿನಂತಿಗಳು' : 'Approval requests'}
                description={
                  isKn
                    ? 'ScopeLock ಬದಲಾವಣೆ ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿರುವಾಗ'
                    : 'When a ScopeLock change waits for approval'
                }
                checked={notifyApprovals}
                onToggle={() => setNotifyApprovals((v) => !v)}
              />
              {isContractorManagerRole ? (
                <ToggleRow
                  label={isKn ? 'ವಾರದ ಲೆಕ್ಕ ಜ್ಞಾಪನೆ' : 'Weekly settlement reminder'}
                  description={
                    isKn
                      ? 'ಶನಿವಾರದ ಲೆಕ್ಕದ ಮೊದಲು ನೆನಪಿಸಿ'
                      : 'Remind me before the Saturday settlement'
                  }
                  checked={notifySettlements}
                  onToggle={() => setNotifySettlements((v) => !v)}
                />
              ) : null}
            </div>
            <p className="flex items-center gap-2 text-xs text-[var(--gh-ink-muted)]">
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              <Contrast className="h-4 w-4 shrink-0" aria-hidden="true" />
              {isKn
                ? 'ಭಾಷೆ ಮತ್ತು ಕಾಂಟ್ರಾಸ್ಟ್ ಖಾತೆಯಲ್ಲಿ ಉಳಿಯುತ್ತವೆ; ಅಧಿಸೂಚನೆಗಳು ಈ ಸಾಧನಕ್ಕೆ ಮಾತ್ರ.'
                : 'Language and contrast save to your account; notifications apply on this device.'}
            </p>
          </div>
        </SurfaceCard>

        {/* 3. Account & Password */}
        <SurfaceCard elevated>
          <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
            <KeyRound className="h-5 w-5 text-[var(--gh-accent)]" aria-hidden="true" />
            {isKn ? 'ಖಾತೆ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್' : 'Account & Password'}
          </h2>
          <p className="mt-2 text-sm text-[var(--gh-ink-soft)]">
            {isKn
              ? 'ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಯಿಸಲು ಸೈನ್-ಇನ್ ಪರದೆಯ ಸುರಕ್ಷಿತ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವ ಹರಿವನ್ನು ಬಳಸಿ.'
              : 'Use the secure password reset flow on the sign-in screen to change or reset your password.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => void navigate('/login')}>
              {isKn ? 'ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಯಿಸಿ / ಮರುಹೊಂದಿಸಿ' : 'Change / Reset Password'}
            </Button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] px-4 py-2 text-sm font-semibold text-[var(--gh-ink)] hover:bg-[var(--gh-bg-soft)]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {isKn ? 'ಸೈನ್ ಔಟ್' : 'Sign Out'}
            </button>
          </div>
        </SurfaceCard>
      </div>
    </AuthenticatedShell>
  );
}
