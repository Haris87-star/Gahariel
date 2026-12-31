import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, SurfaceCard, useToast } from '@gahariel/ui';
import {
  confirmOutboxMutation,
  discardOutboxMutation,
  listAllOutboxMutations,
  syncOutboxBatch,
  type OutboxMutationRecord,
} from '../lib/offlineOutbox';
import { useAuth } from '../state/AuthContext';
import { usePreferences } from '../state/PreferencesContext';

interface OfflineOutboxPanelProps {
  onSynced?: () => void;
  refreshTrigger?: number;
}

const STATUS_LABELS: Record<
  OutboxMutationRecord['status'],
  { en: string; kn: string; toneClass: string }
> = {
  draft: {
    en: 'Local Draft',
    kn: 'ಸ್ಥಳೀಯ ಕರಡು',
    toneClass: 'border-[#929395]/50 text-[var(--gh-ink)]',
  },
  awaiting_confirmation: {
    en: 'Awaiting Confirmation',
    kn: 'ದೃಢೀಕರಣಕ್ಕೆ ಕಾಯುತ್ತಿದೆ',
    toneClass: 'border-[var(--gh-accent)]/70 text-[var(--gh-accent)]',
  },
  queued: {
    en: 'Pending Sync',
    kn: 'ಸಿಂಕ್‌ಗೆ ಬಾಕಿ ಇದೆ',
    toneClass: 'border-[var(--gh-accent)] text-[var(--gh-accent)]',
  },
  syncing: {
    en: 'Syncing...',
    kn: 'ಸಿಂಕ್ ಆಗುತ್ತಿದೆ...',
    toneClass: 'border-[var(--gh-accent)] text-[var(--gh-ink)]',
  },
  retry: {
    en: 'Pending Retry',
    kn: 'ಮರುಪ್ರಯತ್ನಕ್ಕೆ ಬಾಕಿ ಇದೆ',
    toneClass: 'border-[var(--gh-accent)]/80 text-[var(--gh-accent)]',
  },
  synced: {
    en: 'Synced to Server',
    kn: 'ಸರ್ವರ್‌ಗೆ ಸಿಂಕ್ ಆಗಿದೆ',
    toneClass: 'border-emerald-500/60 text-emerald-300',
  },
  conflict: {
    en: 'Conflict Detected',
    kn: 'ಸಂಘರ್ಷ ಕಂಡುಬಂದಿದೆ',
    toneClass: 'border-amber-500/70 text-amber-300',
  },
  permanent_rejection: {
    en: 'Rejected by Server',
    kn: 'ಸರ್ವರ್ ನಿರಾಕರಿಸಿದೆ',
    toneClass: 'border-rose-500/70 text-rose-300',
  },
  auth_required: {
    en: 'Sign-In Required',
    kn: 'ಮರು-ಲಾಗಿನ್ ಅಗತ್ಯವಿದೆ',
    toneClass: 'border-rose-500/70 text-rose-300',
  },
  revoked_or_expired: {
    en: 'Subscription Restricted',
    kn: 'ಚಂದಾದಾರಿಕೆ ನಿರ್ಬಂಧಿತ',
    toneClass: 'border-rose-500/70 text-rose-300',
  },
  cancelled: {
    en: 'Discarded',
    kn: 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
    toneClass: 'border-[#929395]/40 text-[var(--gh-ink-muted)]',
  },
};

export function OfflineOutboxPanel({ onSynced, refreshTrigger = 0 }: OfflineOutboxPanelProps) {
  const { user, activeMembership, csrfToken } = useAuth();
  const { pushToast } = useToast();
  const { locale } = usePreferences();
  const [items, setItems] = useState<OutboxMutationRecord[]>([]);
  const [syncing, setSyncing] = useState(false);

  const loadItems = useCallback(async () => {
    if (!user?.id || !activeMembership?.tenantId) return;
    const rows = await listAllOutboxMutations(user.id, activeMembership.tenantId);
    setItems(rows.filter((r) => r.status !== 'cancelled'));
  }, [user, activeMembership]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadItems();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadItems, refreshTrigger]);

  useEffect(() => {
    const onOnline = () => {
      void loadItems();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOnline);
    };
  }, [loadItems]);

  const handleSyncNow = async () => {
    if (!user?.id || !activeMembership?.tenantId || !csrfToken) return;
    setSyncing(true);
    try {
      const res = await syncOutboxBatch({
        userId: user.id,
        tenantId: activeMembership.tenantId,
        csrfToken,
      });
      await loadItems();
      if (res.synced > 0) {
        onSynced?.();
      }
      pushToast({
        title:
          locale === 'kn'
            ? `ಸಿಂಕ್ ಪೂರ್ಣ: ${res.synced} ದೃಢೀಕೃತ, ${res.conflicts} ಸಂಘರ್ಷ, ${res.failed} ವಿಫಲ`
            : `Sync complete: ${res.synced} synced, ${res.conflicts} conflicts, ${res.failed} failed`,
        tone: res.conflicts > 0 || res.failed > 0 ? 'critical' : 'verified',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleConfirm = async (localId: number) => {
    if (!user?.id) return;
    await confirmOutboxMutation(user.id, localId);
    await loadItems();
  };

  const handleDiscard = async (localId: number) => {
    if (!user?.id) return;
    await discardOutboxMutation(user.id, localId);
    await loadItems();
  };

  if (!user?.id || !activeMembership?.tenantId) return null;

  const counts = {
    drafts: items.filter((i) => i.status === 'draft').length,
    awaiting: items.filter((i) => i.status === 'awaiting_confirmation').length,
    pending: items.filter(
      (i) => i.status === 'queued' || i.status === 'syncing' || i.status === 'retry',
    ).length,
    synced: items.filter((i) => i.status === 'synced').length,
    conflicts: items.filter((i) => i.status === 'conflict').length,
    rejected: items.filter((i) => i.status === 'permanent_rejection').length,
    authRequired: items.filter((i) => i.status === 'auth_required').length,
    restricted: items.filter((i) => i.status === 'revoked_or_expired').length,
  };

  return (
    <div data-testid="offline-outbox-panel">
      <SurfaceCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[var(--gh-ink)]">
              {locale === 'kn'
                ? 'ಆಫ್‌ಲೈನ್ ಡ್ರಾಫ್ಟ್‌ಗಳು ಮತ್ತು ಸಿಂಕ್ ಸ್ಥಿತಿ'
                : 'Offline Drafts & Synchronization Status'}
            </h3>
            <p className="text-xs text-[var(--gh-ink-muted)]">
              {locale === 'kn'
                ? 'ಬಾಕಿ ಇರುವ ಆಫ್‌ಲೈನ್ ದಾಖಲೆಗಳು ಸರ್ವರ್‌ಗೆ ಸಿಂಕ್ ಆಗುವವರೆಗೆ ಅಧಿಕೃತ ಲೆಕ್ಕದಲ್ಲಿ ಸೇರಿಸುವುದಿಲ್ಲ.'
                : 'Pending offline entries remain separate from authoritative server totals until synchronized.'}
            </p>
          </div>
          <Button
            size="md"
            className="min-h-[48px]"
            onClick={() => void handleSyncNow()}
            disabled={syncing || counts.pending === 0}
          >
            {syncing
              ? locale === 'kn'
                ? 'ಸಿಂಕ್ ಆಗುತ್ತಿದೆ...'
                : 'Syncing...'
              : locale === 'kn'
                ? `ಈಗ ಸಿಂಕ್ ಮಾಡಿ (${counts.pending})`
                : `Sync Now (${counts.pending})`}
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-lg border border-[#34363C] bg-[var(--gh-surface)] px-3 py-2">
            <div className="text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಸ್ಥಳೀಯ ಕರಡು' : 'Local Drafts'}</div>
            <div className="font-semibold text-[var(--gh-ink)]">{counts.drafts}</div>
          </div>
          <div className="rounded-lg border border-[#34363C] bg-[var(--gh-surface)] px-3 py-2">
            <div className="text-[var(--gh-ink-muted)]">
              {locale === 'kn' ? 'ದೃಢೀಕರಣ ಬಾಕಿ' : 'Awaiting Confirm'}
            </div>
            <div className="font-semibold text-[var(--gh-accent)]">{counts.awaiting}</div>
          </div>
          <div className="rounded-lg border border-[#34363C] bg-[var(--gh-surface)] px-3 py-2">
            <div className="text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಸಿಂಕ್ ಬಾಕಿ' : 'Pending Sync'}</div>
            <div className="font-semibold text-[var(--gh-accent)]">{counts.pending}</div>
          </div>
          <div className="rounded-lg border border-[#34363C] bg-[var(--gh-surface)] px-3 py-2">
            <div className="text-[var(--gh-ink-muted)]">{locale === 'kn' ? 'ಸಿಂಕ್ ಪೂರ್ಣ' : 'Synced'}</div>
            <div className="font-semibold text-emerald-300">{counts.synced}</div>
          </div>
        </div>

        {counts.authRequired > 0 && (
          <div className="mt-3 rounded-lg border border-rose-500/50 bg-rose-950/30 p-3 text-xs text-rose-200">
            {locale === 'kn'
              ? 'ಕೆಲವು ಆಫ್‌ಲೈನ್ ದಾಖಲೆಗಳಿಗೆ ಮರು-ಲಾಗಿನ್ ಅಗತ್ಯವಿದೆ.'
              : 'Some offline items require re-authentication before syncing.'}{' '}
            <Link to="/auth/login" className="underline">
              {locale === 'kn' ? 'ಸೈನ್ ಇನ್ ಮಾಡಿ' : 'Sign In'}
            </Link>
          </div>
        )}

        {counts.restricted > 0 && (
          <div className="mt-3 rounded-lg border border-rose-500/50 bg-rose-950/30 p-3 text-xs text-rose-200">
            {locale === 'kn'
              ? 'ಚಂದಾದಾರಿಕೆ ಅವಧಿ ಮುಗಿದಿರುವುದರಿಂದ ಸಿಂಕ್ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ.'
              : 'Offline sync is restricted due to subscription status.'}{' '}
            <Link to="/app/commercial" className="underline">
              {locale === 'kn' ? 'ಚಂದಾದಾರಿಕೆ ನೋಡಿ' : 'Manage Subscription'}
            </Link>
          </div>
        )}

        {items.length > 0 && (
          <ul className="mt-4 space-y-2">
            {items.slice(0, 15).map((item) => {
              const meta = STATUS_LABELS[item.status];
              return (
                <li
                  key={item.clientMutationId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#34363C] bg-[var(--gh-surface)] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--gh-ink)]">{item.operation}</span>
                      <span className={`rounded border px-2 py-0.5 ${meta.toneClass}`}>
                        {locale === 'kn' ? meta.kn : meta.en}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[var(--gh-ink-muted)]">
                      {item.businessDate} · {item.clientMutationId}
                      {item.serverId ? ` → ${item.serverId}` : ''}
                    </div>
                    {item.lastError && <div className="mt-0.5 text-rose-300">{item.lastError}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    {(item.status === 'draft' || item.status === 'awaiting_confirmation') &&
                      item.localId !== undefined && (
                        <Button
                          size="md"
                          className="min-h-[44px]"
                          onClick={() => void handleConfirm(item.localId!)}
                        >
                          {locale === 'kn' ? 'ದೃಢೀಕರಿಸಿ' : 'Confirm & Queue'}
                        </Button>
                      )}
                    {item.status !== 'synced' && item.localId !== undefined && (
                      <Button
                        size="md"
                        variant="secondary"
                        className="min-h-[44px]"
                        onClick={() => void handleDiscard(item.localId!)}
                      >
                        {locale === 'kn' ? 'ತ್ಯಜಿಸಿ' : 'Discard'}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SurfaceCard>
    </div>
  );
}
