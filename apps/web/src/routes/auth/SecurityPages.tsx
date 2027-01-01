import { Link } from 'react-router';
import { Clock, ShieldAlert } from 'lucide-react';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthPageShell } from './AuthPageShell.js';

export function AccessDeniedPage() {
  const { t } = usePreferences();

  return (
    <AuthPageShell
      title={t.auth.accessDeniedTitle}
      subtitle={`HTTP 403 · ${t.auth.accessDeniedSubtitle}`}
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-[6px] border border-[#B54B4B] bg-[rgba(181,75,75,0.16)] p-4">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gh-danger)]" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-[var(--gh-ink)]">{t.auth.accessDeniedBody}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/app"
            className="inline-flex min-h-[48px] items-center justify-center rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--gh-ink)]"
          >
            {t.auth.openWorkspace}
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center justify-center rounded-[6px] border border-[rgba(241,237,230,0.24)] bg-[var(--gh-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--gh-ink)]"
          >
            {t.meta.brandName}
          </Link>
        </div>
      </div>
    </AuthPageShell>
  );
}

export function SessionExpiredPage() {
  const { t } = usePreferences();

  return (
    <AuthPageShell
      title={t.auth.sessionExpiredTitle}
      subtitle={`HTTP 401 · ${t.auth.sessionExpiredSubtitle}`}
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-[6px] border border-[#8C5610] bg-[rgba(198,139,60,0.16)] p-4">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#8C5610]" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-[var(--gh-ink)]">{t.auth.sessionExpiredBody}</p>
        </div>
        <Link
          to="/login"
          className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[6px] border border-[var(--gh-accent)] bg-[var(--gh-accent)] px-5 py-2.5 text-base font-semibold text-[var(--gh-ink)]"
        >
          {t.auth.signIn}
        </Link>
      </div>
    </AuthPageShell>
  );
}
