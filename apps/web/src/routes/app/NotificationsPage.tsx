import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Bell, CheckCheck, ExternalLink, WifiOff } from 'lucide-react';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { ContextualPageHeader } from '../../components/ReferenceBDossier.js';
import { apiRequest } from '../../lib/apiClient.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';
import { useCustomerNavItems } from './CustomerWorkspacePages.js';

const notificationItemSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  eventKey: z.string().nullable(),
  title: z.string(),
  titleKn: z.string().nullable(),
  body: z.string(),
  bodyKn: z.string().nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

const notificationsResponseSchema = z.object({
  notifications: z.array(notificationItemSchema),
  unreadCount: z.number(),
});

function resolveTargetLink(
  item: z.infer<typeof notificationItemSchema>,
  roleCode: string | undefined,
): string | null {
  const isCustomer = roleCode === 'customer';
  if (isCustomer) {
    if (item.entityType === 'invoice') return '/app/customer/payments';
    if (item.projectId) return `/app/customer/projects/${item.projectId}`;
    return '/app/customer';
  }
  switch (item.entityType) {
    case 'quotation':
      return item.entityId ? `/app/contractor/quotes/${item.entityId}` : '/app/contractor/quotes';
    case 'change_request':
      return item.entityId
        ? `/app/contractor/scopelock/${item.entityId}`
        : '/app/contractor/scopelock';
    case 'invoice':
      return item.projectId
        ? `/app/contractor/projects/${item.projectId}`
        : '/app/contractor/payments';
    case 'payment_transaction':
      return '/app/contractor/payments';
    case 'lead':
      return '/app/contractor/leads';
    case 'project_update':
      return item.projectId ? `/app/contractor/projects/${item.projectId}` : '/app/contractor';
    default:
      return item.projectId ? `/app/contractor/projects/${item.projectId}` : null;
  }
}

export default function NotificationsPage() {
  const { activeMembership, csrfToken } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const contractorNav = useContractorNavItems(locale);
  const customerNav = useCustomerNavItems(locale);
  const navItems = activeMembership?.roleCode === 'customer' ? customerNav : contractorNav;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<z.infer<typeof notificationItemSchema>[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  async function refreshNotifications() {
    try {
      const res = await apiRequest('/api/v1/notifications', notificationsResponseSchema);
      setItems(res.data.notifications);
      setUnreadCount(res.data.unreadCount);
      setError(null);
    } catch (err) {
      setError(
        localizeApiError(
          err,
          locale,
          'Unable to load notifications.',
          'ಸೂಚನೆಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => refreshNotifications());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleMarkRead(id: string) {
    setMarkingId(id);
    try {
      await apiRequest(`/api/v1/notifications/${id}/read`, z.object({ read: z.boolean() }), {
        method: 'POST',
        body: {},
        csrfToken,
      });
      await refreshNotifications();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update notification.',
          'ಸೂಚನೆ ಸ್ಥಿತಿ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setMarkingId(null);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      await apiRequest('/api/v1/notifications/read-all', z.object({ allRead: z.boolean() }), {
        method: 'POST',
        body: {},
        csrfToken,
      });
      pushToast({
        title: 'All notifications marked read',
        titleKn: 'ಎಲ್ಲಾ ಸೂಚನೆಗಳನ್ನು ಓದಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await refreshNotifications();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to mark notifications read.',
          'ಎಲ್ಲಾ ಸೂಚನೆಗಳನ್ನು ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setMarkingAll(false);
    }
  }

  const visibleItems =
    filterMode === 'unread' ? items.filter((item) => item.readAt === null) : items;

  const roleLabel =
    activeMembership?.roleCode === 'customer' ? t.shells.roles.customer : t.shells.roles.contractor;

  return (
    <AuthenticatedShell roleLabel={roleLabel} navItems={navItems}>
      <div className="space-y-6">
        <ContextualPageHeader
          eyebrow={activeMembership?.tenantName ?? 'Gahariel'}
          title={locale === 'kn' ? 'ಸೂಚನೆಗಳು ಮತ್ತು ನವೀಕರಣಗಳು' : 'Notification Centre'}
          subtitle={
            locale === 'kn'
              ? 'ಸೈಟ್ ಅನುಮೋದನೆಗಳು, ಪಾವತಿ ನವೀಕರಣಗಳು ಮತ್ತು ತಂಡದ ಸೂಚನೆಗಳು.'
              : 'Site approvals, payment acknowledgements, and operational alerts.'
          }
          variant="restrained"
          actions={
            unreadCount > 0 ? (
              <Button
                type="button"
                variant="secondary"
                className="min-h-[48px]"
                loading={markingAll}
                disabled={!isOnline}
                onClick={() => void handleMarkAllRead()}
                leftIcon={<CheckCheck className="h-4 w-4" aria-hidden="true" />}
              >
                {locale === 'kn' ? 'ಎಲ್ಲಾ ಓದಿದೆ ಎಂದು ಗುರುತಿಸಿ' : 'Mark All Read'} ({unreadCount})
              </Button>
            ) : undefined
          }
        />

        {!isOnline ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#8C5610] bg-[rgba(198,139,60,0.14)] p-3.5 text-sm text-[var(--gh-ink)]"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8C5610]" aria-hidden="true" />
            <span>
              {locale === 'kn'
                ? 'ನೀವು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿದ್ದೀರಿ. ಹೊಸ ಸೂಚನೆಗಳನ್ನು ತರಲು ಮತ್ತು ಓದಿದೆ ಎಂದು ಗುರುತಿಸಲು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಅಗತ್ಯವಿದೆ.'
                : 'You are offline. Refreshing notifications and marking items as read require an internet connection.'}
            </span>
          </div>
        ) : null}

        {!loading && !error && items.length > 0 ? (
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={locale === 'kn' ? 'ಸೂಚನೆ ಫಿಲ್ಟರ್' : 'Notification filter'}
          >
            <Button
              type="button"
              size="md"
              variant={filterMode === 'all' ? 'secondary' : 'ghost'}
              className="min-h-[48px]"
              onClick={() => setFilterMode('all')}
            >
              {locale === 'kn' ? `ಎಲ್ಲಾ (${items.length})` : `All (${items.length})`}
            </Button>
            <Button
              type="button"
              size="md"
              variant={filterMode === 'unread' ? 'secondary' : 'ghost'}
              className="min-h-[48px]"
              onClick={() => setFilterMode('unread')}
            >
              {locale === 'kn' ? `ಹೊಸದು (${unreadCount})` : `Unread (${unreadCount})`}
            </Button>
          </div>
        ) : null}

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <ErrorState
            title={locale === 'kn' ? 'ಸೂಚನೆಗಳು ಲೋಡ್ ಆಗಲಿಲ್ಲ' : 'Unable to load notifications'}
            description={error}
            retryLabel={locale === 'kn' ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}
            onRetry={() => {
              setLoading(true);
              void refreshNotifications();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಹೊಸ ಸೂಚನೆಗಳಿಲ್ಲ' : 'No notifications yet'}
            description={
              locale === 'kn'
                ? 'ಕೊಟೇಷನ್, ಕೆಲಸ ಬದಲಾವಣೆ, ಸೈಟ್ ವರದಿ ಮತ್ತು ಪಾವತಿ ಸೂಚನೆಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Quotation approvals, ScopeLock updates, site progress posts, and payment alerts appear here.'
            }
          />
        ) : visibleItems.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಬಾಕಿ ಇರುವ ಹೊಸ ಸೂಚನೆಗಳಿಲ್ಲ' : 'All caught up'}
            description={
              locale === 'kn'
                ? 'ಎಲ್ಲಾ ಸೂಚನೆಗಳನ್ನು ಓದಲಾಗಿದೆ. ಹಿಂದಿನ ಸೂಚನೆಗಳನ್ನು ನೋಡಲು "ಎಲ್ಲಾ" ಆಯ್ಕೆಮಾಡಿ.'
                : 'You have no unread notifications. Switch to All to review earlier updates.'
            }
            actionLabel={locale === 'kn' ? 'ಎಲ್ಲಾ ಸೂಚನೆಗಳನ್ನು ತೋರಿಸಿ' : 'Show All Notifications'}
            onAction={() => setFilterMode('all')}
          />
        ) : (
          <div className="space-y-3">
            {visibleItems.map((item) => {
              const titleText = locale === 'kn' && item.titleKn ? item.titleKn : item.title;
              const bodyText = locale === 'kn' && item.bodyKn ? item.bodyKn : item.body;
              const target = resolveTargetLink(item, activeMembership?.roleCode);
              const isUnread = item.readAt === null;
              const formattedDate = new Date(item.createdAt).toLocaleString(
                locale === 'kn' ? 'kn-IN' : 'en-IN',
                { dateStyle: 'medium', timeStyle: 'short' },
              );

              return (
                <SurfaceCard key={item.id} elevated={isUnread}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Bell
                          className={`h-4 w-4 shrink-0 ${isUnread ? 'text-[var(--gh-accent)]' : 'text-[var(--gh-ink-muted)]'}`}
                          aria-hidden="true"
                        />
                        <p className="text-base font-semibold text-[var(--gh-ink)]">{titleText}</p>
                        {isUnread ? (
                          <StatusIndicator
                            tone="bronze"
                            label={locale === 'kn' ? 'ಹೊಸದು' : 'Unread'}
                          />
                        ) : null}
                      </div>
                      <p className="text-sm text-[var(--gh-ink-soft)]">{bodyText}</p>
                      <p className="text-xs text-[var(--gh-ink-muted)]">{formattedDate}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {target ? (
                        <Link
                          to={target}
                          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline-strong)] px-3.5 py-2 text-sm font-semibold text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
                        >
                          <span>{locale === 'kn' ? 'ತೆರೆಯಿರಿ' : 'Open'}</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      ) : null}
                      {isUnread ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="md"
                          className="min-h-[48px]"
                          loading={markingId === item.id}
                          disabled={!isOnline}
                          onClick={() => void handleMarkRead(item.id)}
                        >
                          {locale === 'kn' ? 'ಓದಿದೆ' : 'Mark read'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </SurfaceCard>
              );
            })}
          </div>
        )}
      </div>
    </AuthenticatedShell>
  );
}
