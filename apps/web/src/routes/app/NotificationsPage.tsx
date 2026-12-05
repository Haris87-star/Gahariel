import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import {
  Button,
  EmptyState,
  LoadingState,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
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
    }
  }

  async function handleMarkAllRead() {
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
    }
  }

  const roleLabel =
    activeMembership?.roleCode === 'customer' ? t.shells.roles.customer : t.shells.roles.contractor;

  return (
    <AuthenticatedShell roleLabel={roleLabel} navItems={navItems}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(198,164,119,0.22)] pb-4">
          <div>
            <p className="text-xs font-semibold tracking-widest text-[#C6A477] uppercase">
              {activeMembership?.tenantName ?? 'Nirmaan Nexus'}
            </p>
            <h1 className="mt-1 font-editorial text-3xl font-semibold text-[#F1EDE6]">
              {locale === 'kn' ? 'ಸೂಚನೆಗಳು ಮತ್ತು ನವೀಕರಣಗಳು' : 'Notification Centre'}
            </h1>
          </div>
          {unreadCount > 0 ? (
            <Button
              type="button"
              variant="secondary"
              disabled={!isOnline}
              onClick={() => void handleMarkAllRead()}
              leftIcon={<CheckCheck className="h-4 w-4" aria-hidden="true" />}
            >
              {locale === 'kn' ? 'ಎಲ್ಲಾ ಓದಿದೆ ಎಂದು ಗುರುತಿಸಿ' : 'Mark All Read'} ({unreadCount})
            </Button>
          ) : null}
        </div>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error ? (
          <StatusIndicator tone="critical" label={error} />
        ) : items.length === 0 ? (
          <EmptyState
            title={locale === 'kn' ? 'ಹೊಸ ಸೂಚನೆಗಳಿಲ್ಲ' : 'No notifications yet'}
            description={
              locale === 'kn'
                ? 'ಕೊಟೇಷನ್, ಕೆಲಸ ಬದಲಾವಣೆ, ಸೈಟ್ ವರದಿ ಮತ್ತು ಪಾವತಿ ಸೂಚನೆಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.'
                : 'Quotation approvals, ScopeLock updates, site progress posts, and payment alerts appear here.'
            }
          />
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const titleText = locale === 'kn' && item.titleKn ? item.titleKn : item.title;
              const bodyText = locale === 'kn' && item.bodyKn ? item.bodyKn : item.body;
              const target = resolveTargetLink(item, activeMembership?.roleCode);
              const isUnread = item.readAt === null;

              return (
                <SurfaceCard key={item.id} elevated={isUnread}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Bell
                          className={`h-4 w-4 ${isUnread ? 'text-[#C6A477]' : 'text-[#929395]'}`}
                          aria-hidden="true"
                        />
                        <p className="text-base font-semibold text-[#F1EDE6]">{titleText}</p>
                        {isUnread ? (
                          <StatusIndicator
                            tone="bronze"
                            label={locale === 'kn' ? 'ಹೊಸದು' : 'Unread'}
                          />
                        ) : null}
                      </div>
                      <p className="text-sm text-[#b9babd]">{bodyText}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {target ? (
                        <Link
                          to={target}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[rgba(198,164,119,0.4)] px-3 py-1.5 text-sm font-semibold text-[#C6A477] hover:bg-[#17181B]"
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
