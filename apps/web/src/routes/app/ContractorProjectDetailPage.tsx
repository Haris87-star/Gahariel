import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
  FileSignature,
  FileSpreadsheet,
  GitBranch,
  HardHat,
  IndianRupee,
  Layers,
  Plus,
  ReceiptText,
  Share2,
  Trash2,
  UserPlus,
  UserX,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  FinancialFlowBar,
  InputField,
  LifecycleTimeline,
  LoadingState,
  MoneyAmount,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { formatIndiaDate } from '@gahariel/domain';
import { localizeApiError, localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { InviteMemberDrawer } from '../../components/InviteMemberDrawer.js';
import { ProgressRing, SiteBlueprintBackdrop } from '../../components/ReferenceBDossier.js';
import { SiteMaterialRequestsCard } from '../../components/SiteMaterialRequestsCard.js';
import {
  formatIstCaptureTimestamp,
  QuickSiteCameraModal,
  SiteCameraCapture,
  SiteGeoBadge,
  SitePhotoLightbox,
  type SiteLightboxPhoto,
  type UploadedSiteMediaItem,
} from '../../components/SiteCameraCapture.js';
import { Phase6MaterialPulsePanel } from './Phase6MaterialPulsePanel.js';
import { ProjectLifecyclePanel } from './ProjectLifecyclePanel.js';
import { apiRequest, clearApiCache } from '../../lib/apiClient.js';
import {
  CONSTRUCTION_CATEGORIES,
  createMutationId,
  labelFromCatalog,
  parseDecimalToMilli,
  parsePercentToBps,
  parseRupeesToPaise,
  todayIsoIst,
} from '../../lib/moneyInput.js';
import { buildManualWhatsAppShareUrl } from '../../lib/shareLinks.js';
import { humanizeStatus } from '../../i18n/statusLabels.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { ContractorSubNav, useContractorNavItems } from './ContractorNav.js';

const projectSummaryResponseSchema = z.object({
  project: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    status: z.string(),
    estimatedCostPaise: z.number(),
    agreedContractPaise: z.number().nullable(),
  }),
  progress: z.object({
    hasMilestones: z.boolean(),
    totalCount: z.number(),
    completedCount: z.number(),
    inProgressCount: z.number(),
    progressPercent: z.number(),
  }),
  summary: z.object({
    quotedAmountPaise: z.number(),
    agreedContractValuePaise: z.number(),
    paymentsReceivedPaise: z.number(),
    pendingPaymentsPaise: z.number(),
    outstandingCustomerBalancePaise: z.number(),
    customerOverpaymentCreditPaise: z.number(),
    expensesIncurredPaise: z.number(),
    expensesPaidPaise: z.number(),
    expensesUnpaidPaise: z.number(),
    wagesEarnedPaise: z.number(),
    wagesPaidPaise: z.number(),
    outstandingWagesPaise: z.number(),
    cashInflowPaise: z.number(),
    cashOutflowPaise: z.number(),
    netOperatingCashMovementPaise: z.number(),
  }),
});

const projectDetailSchema = z.object({
  project: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    nameKn: z.string().nullable(),
    customerId: z.string().nullable().optional(),
    customerName: z.string().nullable().optional(),
    siteAddress: z.string(),
    city: z.string(),
    constructionCategory: z.string().optional(),
    scopeSummary: z.string().nullable().optional(),
    status: z.string(),
    startDate: z.string().nullable().optional(),
    targetEndDate: z.string().nullable().optional(),
    estimatedCostPaise: z.number().optional(),
    agreedContractPaise: z.number().nullable().optional(),
    coverPhotoUrl: z.string().nullable().optional(),
    version: z.number().optional(),
  }),
});

const milestonesResponseSchema = z.object({
  progress: z.object({
    hasMilestones: z.boolean(),
    totalCount: z.number(),
    completedCount: z.number(),
    progressPercent: z.number(),
  }),
  milestones: z.array(
    z.object({
      id: z.string(),
      sortOrder: z.number(),
      title: z.string(),
      titleKn: z.string().nullable(),
      weightBps: z.number(),
      status: z.enum(['pending', 'in_progress', 'completed']),
      targetDate: z.string().nullable(),
      completedAt: z.string().nullable(),
    }),
  ),
});

const projectUpdatesListSchema = z.object({
  updates: z.array(
    z.object({
      id: z.string(),
      updateDate: z.string(),
      title: z.string(),
      workCompleted: z.string(),
      currentActivity: z.string(),
      upcomingWork: z.string().nullable(),
      internalPrivateNotes: z.string().nullable().optional(),
      plannedWorkQtyMilli: z.number().nullable().optional(),
      reportedCompletedQtyMilli: z.number().nullable().optional(),
      remainingWorkQtyMilli: z.number().nullable().optional(),
      qtyUnit: z.string().nullable().optional(),
      materialShortageNote: z.string().nullable().optional(),
      equipmentIssueNote: z.string().nullable().optional(),
      progressClaimKind: z.string().optional(),
      status: z.string(),
      version: z.number(),
    }),
  ),
});

const paymentRequestsListSchema = z.object({
  paymentRequests: z.array(
    z.object({
      id: z.string(),
      invoiceNumber: z.string(),
      title: z.string(),
      totalPaise: z.number(),
      allocatedPaidPaise: z.number(),
      remainingDuePaise: z.number(),
      dueDate: z.string().nullable(),
      status: z.string(),
      version: z.number(),
    }),
  ),
});

const projectMembersListSchema = z.object({
  members: z.array(
    z.object({
      id: z.string(),
      userId: z.string(),
      projectRole: z.string(),
      status: z.string(),
      displayName: z.string(),
      email: z.string().nullable(),
    }),
  ),
});

const milestoneMutationSchema = z.object({
  milestone: z.object({ id: z.string() }).optional(),
  status: z.string().optional(),
});

const projectUpdateResponseSchema = z.object({
  projectId: z.string(),
  version: z.number(),
  status: z.string(),
});

const deleteResponseSchema = z.object({
  deleted: z.boolean(),
});

const siteMediaListSchema = z.object({
  media: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      category: z.enum(['site_cover', 'daily_progress', 'delivery_challan', 'expense_bill']),
      entityId: z.string().nullable().optional(),
      caption: z.string().nullable().optional(),
      mimeType: z.string().optional(),
      sizeBytes: z.number(),
      width: z.number().nullable().optional(),
      height: z.number().nullable().optional(),
      uploadedByUserId: z.string(),
      uploadedByName: z.string().nullable().optional(),
      latitude: z.number().nullable().optional(),
      longitude: z.number().nullable().optional(),
      geoAccuracyM: z.number().nullable().optional(),
      geoLabel: z.string().nullable().optional(),
      capturedAt: z.string().nullable().optional(),
      voiceTranscriptLang: z.enum(['en-IN', 'kn-IN']).nullable().optional(),
      createdAt: z.string(),
    }),
  ),
});

export default function ContractorProjectDetailPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { csrfToken, activeMembership } = useAuth();
  const { locale, isOnline, t } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);
  const [inviteDrawerOpen, setInviteDrawerOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'materials' | 'closure'>('overview');
  const [project, setProject] = useState<z.infer<typeof projectDetailSchema>['project'] | null>(
    null,
  );
  const [summaryData, setSummaryData] = useState<z.infer<
    typeof projectSummaryResponseSchema
  > | null>(null);
  const [milestones, setMilestones] = useState<
    z.infer<typeof milestonesResponseSchema>['milestones']
  >([]);

  const [msTitle, setMsTitle] = useState('');
  const [msPercent, setMsPercent] = useState('25');
  const [msTargetDate, setMsTargetDate] = useState('');
  const [nextStatus, setNextStatus] = useState('active');
  const [saving, setSaving] = useState(false);

  // ClientConnect Progress Updates, Stage Payment Requests & Access Management
  const [updates, setUpdates] = useState<z.infer<typeof projectUpdatesListSchema>['updates']>([]);
  const [paymentRequests, setPaymentRequests] = useState<
    z.infer<typeof paymentRequestsListSchema>['paymentRequests']
  >([]);
  const [members, setMembers] = useState<z.infer<typeof projectMembersListSchema>['members']>([]);
  const [updDate, setUpdDate] = useState(todayIsoIst());
  const [updTitle, setUpdTitle] = useState('');
  const [updCompleted, setUpdCompleted] = useState('');
  const [updOngoing, setUpdOngoing] = useState('');
  const [updUpcoming, setUpdUpcoming] = useState('');
  const [updPrivateNote, setUpdPrivateNote] = useState('');
  const [updPlannedQty, setUpdPlannedQty] = useState('');
  const [updCompletedQty, setUpdCompletedQty] = useState('');
  const [updQtyUnit, setUpdQtyUnit] = useState('sqft');
  const [updShortageNote, setUpdShortageNote] = useState('');
  const [updEquipmentNote, setUpdEquipmentNote] = useState('');
  const [updClaimKind, setUpdClaimKind] = useState<'contractor_reported' | 'supervisor_verified'>(
    'contractor_reported',
  );
  const [prTitle, setPrTitle] = useState('');
  const [prAmountRupees, setPrAmountRupees] = useState('');
  const [prDueDate, setPrDueDate] = useState('');
  const [siteMedia, setSiteMedia] = useState<z.infer<typeof siteMediaListSchema>['media']>([]);
  const [coverCaptureOpen, setCoverCaptureOpen] = useState(false);
  const [progressCaptureOpen, setProgressCaptureOpen] = useState(false);
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<SiteLightboxPhoto | null>(null);

  async function loadProjectWorkspace(options?: { silent?: boolean }) {
    if (!projectId) return;
    try {
      const [projRes, sumRes, msRes, updRes, prRes, memRes, mediaRes] = await Promise.all([
        apiRequest(`/api/v1/projects/${projectId}`, projectDetailSchema),
        apiRequest(`/api/v1/projects/${projectId}/summary`, projectSummaryResponseSchema),
        apiRequest(`/api/v1/projects/${projectId}/milestones`, milestonesResponseSchema),
        apiRequest(`/api/v1/projects/${projectId}/updates`, projectUpdatesListSchema).catch(() => ({
          data: { updates: [] },
        })),
        apiRequest(
          `/api/v1/projects/${projectId}/payment-requests`,
          paymentRequestsListSchema,
        ).catch(() => ({ data: { paymentRequests: [] } })),
        apiRequest(`/api/v1/projects/${projectId}/members`, projectMembersListSchema).catch(() => ({
          data: { members: [] },
        })),
        apiRequest(`/api/v1/projects/${projectId}/media`, siteMediaListSchema).catch(() => ({
          data: { media: [] },
        })),
      ]);
      setError(null);
      setProject(projRes.data.project);
      setNextStatus(projRes.data.project.status);
      setSummaryData(sumRes.data);
      setMilestones(msRes.data.milestones);
      setUpdates(updRes.data.updates);
      setPaymentRequests(prRes.data.paymentRequests);
      setMembers(memRes.data.members);
      setSiteMedia(mediaRes.data.media);
    } catch (err) {
      if (!options?.silent) {
        setError(
          localizeApiError(
            err,
            locale,
            'Unable to load project workspace.',
            'ಸೈಟ್ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
          ),
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadProjectWorkspace());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleAddMilestone(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    const weightBps = parsePercentToBps(msPercent);
    if (weightBps === null) {
      pushToast({
        title: 'Enter milestone weight between 0 and 100%.',
        titleKn: '0 ರಿಂದ 100% ಒಳಗಿನ ಹಂತದ ತೂಕ ನಮೂದಿಸಿ.',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/projects/${projectId}/milestones`, milestoneMutationSchema, {
        method: 'POST',
        csrfToken,
        body: {
          title: msTitle.trim(),
          weightBps,
          ...(msTargetDate ? { targetDate: msTargetDate } : {}),
        },
      });
      setMsTitle('');
      setMsTargetDate('');
      pushToast({ title: 'Milestone added', titleKn: 'ಹಂತ ಸೇರಿಸಲಾಗಿದೆ', tone: 'verified' });
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to add milestone.', 'ಹಂತವನ್ನು ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveProjectUpdate(publishImmediately: boolean) {
    if (!projectId) return;
    setSaving(true);
    try {
      const plannedMilli = updPlannedQty.trim() ? parseDecimalToMilli(updPlannedQty) : null;
      const completedMilli = updCompletedQty.trim() ? parseDecimalToMilli(updCompletedQty) : null;
      if (
        (updPlannedQty.trim() && (plannedMilli === null || plannedMilli < 0)) ||
        (updCompletedQty.trim() && (completedMilli === null || completedMilli < 0))
      ) {
        pushToast({
          title: 'Enter valid non-negative planned or completed work quantities',
          titleKn: 'ಸರಿಯಾದ ಯೋಜಿತ ಅಥವಾ ಪೂರ್ಣಗೊಂಡ ಕೆಲಸದ ಪ್ರಮಾಣ ನಮೂದಿಸಿ',
          tone: 'critical',
        });
        setSaving(false);
        return;
      }

      await apiRequest(
        `/api/v1/projects/${projectId}/updates`,
        z.object({ update: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            updateDate: updDate,
            title: updTitle.trim(),
            workCompleted: updCompleted.trim(),
            currentActivity: updOngoing.trim(),
            ...(updUpcoming.trim() ? { upcomingWork: updUpcoming.trim() } : {}),
            ...(updPrivateNote.trim() ? { internalPrivateNotes: updPrivateNote.trim() } : {}),
            ...(plannedMilli !== null ? { plannedWorkQtyMilli: plannedMilli } : {}),
            ...(completedMilli !== null ? { reportedCompletedQtyMilli: completedMilli } : {}),
            ...(updQtyUnit.trim() ? { qtyUnit: updQtyUnit.trim() } : {}),
            ...(updShortageNote.trim() ? { materialShortageNote: updShortageNote.trim() } : {}),
            ...(updEquipmentNote.trim() ? { equipmentIssueNote: updEquipmentNote.trim() } : {}),
            progressClaimKind: updClaimKind,
            publishImmediately,
            clientMutationId: createMutationId(),
          },
        },
      );
      setUpdTitle('');
      setUpdCompleted('');
      setUpdOngoing('');
      setUpdUpcoming('');
      setUpdPrivateNote('');
      setUpdPlannedQty('');
      setUpdCompletedQty('');
      setUpdShortageNote('');
      setUpdEquipmentNote('');
      pushToast({
        title: publishImmediately ? 'Progress update published to homeowner' : 'Update draft saved',
        titleKn: publishImmediately
          ? 'ಸೈಟ್ ಪ್ರಗತಿ ವರದಿಯನ್ನು ಗ್ರಾಹಕರಿಗೆ ಪ್ರಕಟಿಸಲಾಗಿದೆ'
          : 'ಪ್ರಗತಿ ವರದಿಯ ಕರಡು ಉಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to save progress update.',
          'ಪ್ರಗತಿ ವರದಿಯನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateAction(
    updateId: string,
    version: number,
    action: 'publish' | 'withdraw',
  ) {
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/project-updates/${updateId}/action`,
        z.object({ updateId: z.string(), status: z.string() }),
        {
          method: 'POST',
          csrfToken,
          body: { action, expectedVersion: version },
        },
      );
      pushToast({
        title: action === 'publish' ? 'Progress update published' : 'Progress update withdrawn',
        titleKn: action === 'publish' ? 'ಪ್ರಗತಿ ವರದಿ ಪ್ರಕಟಿಸಲಾಗಿದೆ' : 'ಪ್ರಗತಿ ವರದಿ ಹಿಂಪಡೆಯಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to update post.', 'ವರದಿ ಸ್ಥಿತಿ ಬದಲಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateStagePaymentRequest(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    const paise = parseRupeesToPaise(prAmountRupees);
    if (!paise || paise <= 0) {
      pushToast({
        title: 'Enter valid rupee amount',
        titleKn: 'ಸರಿಯಾದ ಪಾವತಿ ಮೊತ್ತ ನಮೂದಿಸಿ',
        tone: 'critical',
      });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/payment-requests`,
        z.object({ paymentRequest: z.object({ id: z.string() }) }),
        {
          method: 'POST',
          csrfToken,
          body: {
            title: prTitle.trim(),
            amountPaise: paise,
            ...(prDueDate ? { dueDate: prDueDate } : {}),
            issueImmediately: true,
            clientMutationId: createMutationId(),
          },
        },
      );
      setPrTitle('');
      setPrAmountRupees('');
      setPrDueDate('');
      pushToast({
        title: 'Stage payment request issued to homeowner',
        titleKn: 'ಹಂತದ ಪಾವತಿ ವಿನಂತಿಯನ್ನು ಗ್ರಾಹಕರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to issue stage payment request.',
          'ಹಂತದ ಪಾವತಿ ವಿನಂತಿ ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRevokeMember(membershipId: string) {
    if (!projectId) return;
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/members/${membershipId}/revoke`,
        z.object({ revoked: z.boolean() }),
        { method: 'POST', csrfToken, body: {} },
      );
      pushToast({
        title: 'Customer/member project access revoked',
        titleKn: 'ಯೋಜನೆ ಪ್ರವೇಶವನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
        tone: 'attention',
      });
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to revoke access.', 'ಪ್ರವೇಶ ರದ್ದುಗೊಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    }
  }

  async function handleMilestoneStatus(
    milestoneId: string,
    status: 'pending' | 'in_progress' | 'completed',
  ) {
    if (!projectId) return;
    try {
      await apiRequest(
        `/api/v1/projects/${projectId}/milestones/${milestoneId}`,
        milestoneMutationSchema,
        {
          method: 'PATCH',
          csrfToken,
          body: { status },
        },
      );
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Unable to update milestone.',
          'ಹಂತವನ್ನು ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    }
  }

  async function handleStatusUpdate(archive?: boolean) {
    if (!projectId || !project?.version) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/projects/${projectId}`, projectUpdateResponseSchema, {
        method: 'PATCH',
        csrfToken,
        body: {
          expectedVersion: project.version,
          status: nextStatus,
          ...(archive !== undefined ? { archive } : {}),
        },
      });
      pushToast({
        title: 'Site updated',
        titleKn: 'ಸೈಟ್ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      await loadProjectWorkspace();
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(err, 'Unable to update site.', 'ಸೈಟ್ ಸ್ಥಿತಿ ಬದಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSafeDelete() {
    if (!projectId) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/projects/${projectId}`, deleteResponseSchema, {
        method: 'DELETE',
        csrfToken,
      });
      pushToast({
        title: 'Draft site deleted',
        titleKn: 'ಖಾಲಿ ಸೈಟ್ ಅಳಿಸಲಾಗಿದೆ',
        tone: 'verified',
      });
      void navigate('/app/contractor', { replace: true });
    } catch (err) {
      pushToast({
        ...localizeApiErrorToast(
          err,
          'Cannot delete active site.',
          'ಸಕ್ರಿಯ ಸೈಟ್ ಅಥವಾ ದಾಖಲೆಗಳಿರುವ ಸೈಟ್ ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.',
        ),
        tone: 'critical',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthenticatedShell roleLabel={t.shells.roles.contractor} navItems={navItems}>
      <div className="space-y-6">
        <ContractorSubNav locale={locale} />
        <Link
          to="/app/contractor"
          className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[var(--gh-accent)] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ' : 'All Sites & Operations'}</span>
        </Link>

        {loading ? (
          <LoadingState label={t.statusPage.loadingLabel} />
        ) : error || !project || !summaryData ? (
          <StatusIndicator
            tone="critical"
            label={error ?? (locale === 'kn' ? 'ಸೈಟ್ ಕಂಡುಬಂದಿಲ್ಲ' : 'Site not found')}
          />
        ) : (
          <>
            {/* Reference B Architectural Project Dossier Header */}
            <div className="relative overflow-hidden rounded-[10px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] p-5 sm:p-6">
              <SiteBlueprintBackdrop
                photoUrl={project.coverPhotoUrl}
                alt={project.name}
                placeholderLabel={
                  locale === 'kn' ? 'ಸೈಟ್ ನೀಲನಕ್ಷೆ ಕಾರ್ಡ್' : 'Architectural blueprint view'
                }
              />
              <div className="relative z-10 flex flex-wrap items-start justify-between gap-6">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-glass-bg-strong)] px-2.5 py-1 font-mono text-xs text-[var(--gh-accent)]">
                      <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {project.code}
                    </span>
                    <span className="text-xs text-[var(--gh-ink-soft)]">
                      {labelFromCatalog(
                        CONSTRUCTION_CATEGORIES,
                        project.constructionCategory ?? 'residential_new',
                        locale,
                      )}
                    </span>
                    <StatusIndicator
                      tone={humanizeStatus(project.status, locale).tone}
                      label={humanizeStatus(project.status, locale).label}
                    />
                  </div>
                  <h1 className="font-editorial text-3xl font-semibold text-[var(--gh-ink)] sm:text-4xl">
                    {project.name}
                  </h1>
                  <p className="text-sm text-[var(--gh-ink-soft)]">
                    {project.siteAddress}, {project.city}
                    {project.customerName ? ` · ${project.customerName}` : ''}
                  </p>
                  {project.startDate || project.targetEndDate ? (
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {project.startDate
                        ? `${locale === 'kn' ? 'ಪ್ರಾರಂಭ:' : 'Start:'} ${formatIndiaDate(project.startDate, locale)}`
                        : ''}
                      {project.startDate && project.targetEndDate ? ' · ' : ''}
                      {project.targetEndDate
                        ? `${locale === 'kn' ? 'ಗುರಿ ಮುಕ್ತಾಯ:' : 'Expected Completion:'} ${formatIndiaDate(project.targetEndDate, locale)}`
                        : ''}
                    </p>
                  ) : null}
                  {project.scopeSummary ? (
                    <p className="max-w-2xl pt-1 text-sm text-[var(--gh-ink-soft)]">{project.scopeSummary}</p>
                  ) : null}
                </div>

                <div
                  className={`rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-4 ${
                    project.coverPhotoUrl ? 'sm:mr-[40%]' : ''
                  }`}
                >
                  <ProgressRing
                    percent={summaryData.progress.progressPercent}
                    hasMilestones={summaryData.progress.hasMilestones}
                    locale={locale}
                    size={84}
                  />
                </div>
              </div>

              {/* Honest Milestone Progress Bar */}
              <div className="relative z-10 mt-5 h-2 w-full overflow-hidden rounded-full bg-[var(--gh-bg)]">
                <div
                  className="h-full bg-[var(--gh-accent)] transition-all"
                  style={{ width: `${summaryData.progress.progressPercent}%` }}
                />
              </div>

              {/* Primary Site Workflows */}
              <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2.5">
                <Link
                  to={`/app/contractor/quotes?projectId=${project.id}`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3.5 py-2 text-sm font-medium text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                >
                  <FileSpreadsheet className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಕೊಟೇಷನ್‌ಗಳು' : 'Quotations'}</span>
                </Link>
                <Link
                  to={`/app/contractor/contracts?projectId=${project.id}`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3.5 py-2 text-sm font-medium text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                >
                  <FileSignature className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಒಪ್ಪಂದಗಳು' : 'SmartContract'}</span>
                </Link>
                <Link
                  to={`/app/contractor/projects/${project.id}/scopelock`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3.5 py-2 text-sm font-medium text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                >
                  <GitBranch className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಕೆಲಸ ಬದಲಾವಣೆ' : 'ScopeLock'}</span>
                </Link>
                <Link
                  to={`/app/contractor/labour?projectId=${project.id}`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3.5 py-2 text-sm font-medium text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                >
                  <HardHat className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                  <span>{locale === 'kn' ? 'ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ' : 'Labour'}</span>
                </Link>
                <details className="relative">
                  <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 rounded-[6px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] px-3.5 py-2 text-sm font-medium text-[var(--gh-ink-soft)] hover:border-[var(--gh-accent)] hover:text-[var(--gh-ink)]">
                    <span>{locale === 'kn' ? 'ಹೆಚ್ಚಿನ ಸೈಟ್ ಉಪಕರಣಗಳು' : 'More Site Tools'}</span>
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link
                      to={`/app/contractor/projects/${project.id}/profitguard`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1.5 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                    >
                      <Layers className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                      <span>{locale === 'kn' ? 'ಲಾಭ-ವೆಚ್ಚ' : 'ProfitGuard'}</span>
                    </Link>
                    <Link
                      to={`/app/contractor/expenses?projectId=${project.id}`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1.5 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                    >
                      <ReceiptText className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                      <span>{locale === 'kn' ? 'ಸೈಟ್ ಖರ್ಚುಗಳು' : 'Site Expenses'}</span>
                    </Link>
                    <Link
                      to={`/app/contractor/payments?projectId=${project.id}`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1.5 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                    >
                      <IndianRupee className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                      <span>{locale === 'kn' ? 'ಗ್ರಾಹಕ ಪಾವತಿ' : 'Payments'}</span>
                    </Link>
                    <Link
                      to={`/app/contractor/projects/${project.id}/intelligence`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1.5 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                    >
                      <GitBranch className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                      <span>{locale === 'kn' ? 'ಅಡಗಿದ ಕೆಲಸ' : 'Site Intelligence'}</span>
                    </Link>
                    <Link
                      to={`/app/contractor/projects/${project.id}/passport`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[6px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-bg)] px-3 py-1.5 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
                    >
                      <CheckCircle2 className="h-4 w-4 text-[var(--gh-accent)]" aria-hidden="true" />
                      <span>{locale === 'kn' ? 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್' : 'BuildingLife Passport'}</span>
                    </Link>
                  </div>
                </details>
                <div className="flex flex-wrap items-center gap-2">
                  {project.coverPhotoUrl ? (
                    <Button
                      type="button"
                      size="md"
                      variant="ghost"
                      onClick={() =>
                        setLightboxPhoto({
                          url: project.coverPhotoUrl!,
                          caption: project.name,
                        })
                      }
                    >
                      {locale === 'kn' ? 'ಮುಖಪುಟ ಚಿತ್ರ ನೋಡಿ' : 'View Cover'}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="accessible"
                    variant="secondary"
                    disabled={!isOnline}
                    leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => setInviteDrawerOpen(true)}
                  >
                    {locale === 'kn' ? '+ ಸೈಟ್‌ಗೆ ಆಹ್ವಾನಿಸಿ' : '+ Invite to Site'}
                  </Button>
                  <Button
                    type="button"
                    size="accessible"
                    variant="primary"
                    leftIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => setCoverCaptureOpen(true)}
                  >
                    {locale === 'kn' ? 'ಫೋಟೋ ತೆಗೆಯಿರಿ' : 'Take Photo'}
                  </Button>
                </div>
              </div>
            </div>

            {/* Strictly Separated Financial Reconciliation Buckets */}
            <section
              aria-label={locale === 'kn' ? 'ಸೈಟ್ ಹಣಕಾಸು ವಿಂಗಡಣೆ' : 'Site financial separation'}
            >
              <h2 className="mb-3 font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                {locale === 'kn' ? 'ಸೈಟ್ ಹಣಕಾಸು ಸಾರಾಂಶ (ಪ್ರತ್ಯೇಕ ಲೆಕ್ಕ)' : 'Site Financial Separation'}
              </h2>
              <div className="grid grid-cols-2 divide-x divide-[rgba(198,164,119,0.18)] border-y border-[var(--gh-hairline)] lg:grid-cols-6">
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಕೊಟೇಷನ್ ಮೊತ್ತ' : 'Quoted'}
                  </p>
                  <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={summaryData.summary.quotedAmountPaise} />
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಒಪ್ಪಂದದ ಮೊತ್ತ' : 'Agreed Contract'}
                  </p>
                  <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={summaryData.summary.agreedContractValuePaise} />
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಬಂದ ಹಣ' : 'Received'}
                  </p>
                  <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={summaryData.summary.paymentsReceivedPaise} />
                  </p>
                  {summaryData.summary.pendingPaymentsPaise > 0 ? (
                    <p className="text-xs text-[#8C5610]">
                      +<MoneyAmount paise={summaryData.summary.pendingPaymentsPaise} />{' '}
                      {locale === 'kn' ? 'ಬಾಕಿ ಕ್ಲಿಯರೆನ್ಸ್' : 'pending'}
                    </p>
                  ) : null}
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಗ್ರಾಹಕ ಬಾಕಿ' : 'Cust. Balance'}
                  </p>
                  <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={summaryData.summary.outstandingCustomerBalancePaise} />
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಖರ್ಚು (ಸೈಟ್)' : 'Expenses (Incurred)'}
                  </p>
                  <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={summaryData.summary.expensesIncurredPaise} />
                  </p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಪಾವತಿಸಬೇಕಾದದ್ದು:' : 'Unpaid:'}{' '}
                    <MoneyAmount paise={summaryData.summary.expensesUnpaidPaise} />
                  </p>
                </div>
                <div className="px-3 py-3.5">
                  <p className="text-xs font-semibold text-[var(--gh-accent)] uppercase">
                    {locale === 'kn' ? 'ಕೂಲಿ (ಗಳಿಸಿದ)' : 'Wages (Earned)'}
                  </p>
                  <p className="mt-1 font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    <MoneyAmount paise={summaryData.summary.wagesEarnedPaise} />
                  </p>
                  <p className="text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn' ? 'ಬಾಕಿ ಕೂಲಿ:' : 'Due:'}{' '}
                    <MoneyAmount paise={summaryData.summary.outstandingWagesPaise} />
                  </p>
                </div>
              </div>
              <p className="mt-2 text-xs text-[var(--gh-ink-muted)]">
                {locale === 'kn'
                  ? 'ನಗದು ಹರಿವು ವ್ಯತ್ಯಾಸ (ಬಂದ ಹಣ − ನಗದು ಹೊರಹರಿವು): '
                  : 'Operating cash movement (Inflow − Cash Outflow): '}
                <strong className="text-[var(--gh-ink)]">
                  <MoneyAmount paise={summaryData.summary.netOperatingCashMovementPaise} showSign />
                </strong>{' '}
                {locale === 'kn'
                  ? '— ಇದರಲ್ಲಿ ಬಾಕಿ ಬಿಲ್‌ಗಳು ಸೇರಿಲ್ಲ ಮತ್ತು ಇದು ಅಂತಿಮ ಲಾಭವಲ್ಲ.'
                  : '— excludes unpaid liabilities and is not final project profit.'}
              </p>
              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <LifecycleTimeline
                  locale={locale}
                  projectStatus={project.status}
                  progressPercent={summaryData.progress.progressPercent}
                  hasMilestones={summaryData.progress.hasMilestones}
                />
                <FinancialFlowBar
                  locale={locale}
                  agreedContractPaise={summaryData.summary.agreedContractValuePaise}
                  paymentsReceivedPaise={summaryData.summary.paymentsReceivedPaise}
                  expensesIncurredPaise={summaryData.summary.expensesIncurredPaise}
                  wagesEarnedPaise={summaryData.summary.wagesEarnedPaise}
                />
              </div>
            </section>

            {/* Progressive-Disclosure Workspace Sub-Tabs */}
            <div
              role="tablist"
              aria-label={locale === 'kn' ? 'ಸೈಟ್ ವಿಭಾಗಗಳು' : 'Project workspace sections'}
              className="flex flex-wrap gap-2 border-b border-[var(--gh-hairline)] pb-3"
            >
              {(
                [
                  {
                    id: 'overview',
                    en: 'Milestones & Client Updates',
                    kn: 'ಹಂತಗಳು ಮತ್ತು ಪ್ರಗತಿ ವರದಿ',
                  },
                  {
                    id: 'materials',
                    en: 'Materials & Stock',
                    kn: 'ಸಾಮಗ್ರಿ ಮತ್ತು ದಾಸ್ತಾನು',
                  },
                  {
                    id: 'closure',
                    en: 'Handover & Closure',
                    kn: 'ಹಸ್ತಾಂತರ ಮತ್ತು ಮುಕ್ತಾಯ',
                  },
                ] as const
              ).map((tab) => {
                const active = detailTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDetailTab(tab.id)}
                    className={`min-h-[44px] cursor-pointer rounded-[6px] border px-4 py-2 text-sm font-semibold transition-colors ${
                      active
                        ? 'border-[var(--gh-accent)] bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                        : 'border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] text-[var(--gh-ink)] hover:border-[var(--gh-accent)]'
                    }`}
                  >
                    {locale === 'kn' ? tab.kn : tab.en}
                  </button>
                );
              })}
            </div>

            {detailTab === 'overview' ? (
              <>
                {/* Milestones */}
                <SurfaceCard>
                  <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ನಿರ್ಮಾಣ ಹಂತಗಳು' : 'Construction Milestones'}
                  </h2>
                  {milestones.length === 0 ? (
                    <div className="mt-3">
                      <EmptyState
                        title={locale === 'kn' ? 'ಇನ್ನೂ ಹಂತಗಳಿಲ್ಲ' : 'No milestones created'}
                        description={
                          locale === 'kn'
                            ? 'ಕೆಳಗೆ ಹಂತಗಳನ್ನು ಸೇರಿಸಿದಾಗ ನಿಜವಾದ ಪ್ರಗತಿ ಲೆಕ್ಕವಾಗುತ್ತದೆ.'
                            : 'Add foundation, plinth, slab, plastering, or finishing stages below.'
                        }
                      />
                    </div>
                  ) : (
                    <ul className="mt-4 divide-y divide-[var(--gh-hairline)]">
                      {milestones.map((ms) => {
                        const st = humanizeStatus(ms.status, locale);
                        return (
                          <li
                            key={ms.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                          >
                            <div>
                              <p className="font-medium text-[var(--gh-ink)]">
                                {ms.sortOrder}. {ms.title}
                              </p>
                              <p className="text-xs text-[var(--gh-ink-muted)]">
                                {locale === 'kn' ? 'ತೂಕ:' : 'Weight:'}{' '}
                                {(ms.weightBps / 100).toFixed(0)}%
                                {ms.targetDate
                                  ? ` · ${locale === 'kn' ? 'ಗುರಿ' : 'Target'} ${formatIndiaDate(ms.targetDate, locale)}`
                                  : ''}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusIndicator tone={st.tone} label={st.label} />
                              {ms.status !== 'completed' ? (
                                <Button
                                  size="md"
                                  variant="secondary"
                                  leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                                  onClick={() => void handleMilestoneStatus(ms.id, 'completed')}
                                >
                                  {locale === 'kn' ? 'ಪೂರ್ಣಗೊಳಿಸಿ' : 'Mark Complete'}
                                </Button>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <form
                    onSubmit={(e) => void handleAddMilestone(e)}
                    className="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--gh-hairline)] pt-4 sm:grid-cols-4"
                  >
                    <InputField
                      label={locale === 'kn' ? 'ಹಂತದ ಹೆಸರು' : 'Milestone stage'}
                      placeholder={locale === 'kn' ? 'ರೂಫ್ ಸ್ಲ್ಯಾಬ್ ಕಾಂಕ್ರೀಟ್' : 'Roof slab casting'}
                      value={msTitle}
                      onChange={(e) => setMsTitle(e.target.value)}
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ತೂಕ (%)' : 'Weight (%)'}
                      inputMode="numeric"
                      value={msPercent}
                      onChange={(e) => setMsPercent(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಗುರಿ ದಿನಾಂಕ' : 'Target date'}
                      type="date"
                      value={msTargetDate}
                      onChange={(e) => setMsTargetDate(e.target.value)}
                    />
                    <div className="flex items-end">
                      <Button
                        type="submit"
                        loading={saving}
                        className="w-full"
                        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      >
                        {locale === 'kn' ? 'ಹಂತ ಸೇರಿಸಿ' : 'Add Milestone'}
                      </Button>
                    </div>
                  </form>
                </SurfaceCard>

                {/* ClientConnect: Daily Progress Updates */}
                <details className="rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-5 text-[var(--gh-ink)]">
                  <summary className="cursor-pointer font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn'
                      ? `ಗ್ರಾಹಕರಿಗಾಗಿ ದೈನಂದಿನ ಪ್ರಗತಿ ವರದಿಗಳು (${updates.length})`
                      : `ClientConnect Daily Progress Updates (${updates.length})`}
                  </summary>
                  <div className="mt-4 space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <InputField
                        label={locale === 'kn' ? 'ವರದಿ ದಿನಾಂಕ' : 'Update Date'}
                        type="date"
                        value={updDate}
                        onChange={(e) => setUpdDate(e.target.value)}
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಶೀರ್ಷಿಕೆ' : 'Update Title'}
                        value={updTitle}
                        onChange={(e) => setUpdTitle(e.target.value)}
                      />
                    </div>
                    <InputField
                      label={locale === 'kn' ? 'ಮುಗಿದ ಕೆಲಸ' : 'Work Completed (Customer Visible)'}
                      value={updCompleted}
                      onChange={(e) => setUpdCompleted(e.target.value)}
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <InputField
                        label={
                          locale === 'kn' ? 'ಪ್ರಸ್ತುತ ನಡೆಯುತ್ತಿರುವ ಕೆಲಸ' : 'Current Construction Activity'
                        }
                        value={updOngoing}
                        onChange={(e) => setUpdOngoing(e.target.value)}
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಮುಂದಿನ ಯೋಜಿತ ಕೆಲಸ' : 'Upcoming Planned Work'}
                        value={updUpcoming}
                        onChange={(e) => setUpdUpcoming(e.target.value)}
                      />
                    </div>
                    <InputField
                      label={
                        locale === 'kn'
                          ? 'ಖಾಸಗಿ ಸೈಟ್ ಟಿಪ್ಪಣಿ (ಗ್ರಾಹಕರಿಗೆ ಕಾಣುವುದಿಲ್ಲ)'
                          : 'Private Internal Site Notes (Never Shown to Customer)'
                      }
                      value={updPrivateNote}
                      onChange={(e) => setUpdPrivateNote(e.target.value)}
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <InputField
                        label={locale === 'kn' ? 'ಯೋಜಿತ ಪ್ರಮಾಣ (ಐಚ್ಛಿಕ)' : 'Planned Work Qty'}
                        inputMode="decimal"
                        placeholder="100"
                        value={updPlannedQty}
                        onChange={(e) => setUpdPlannedQty(e.target.value)}
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಮುಗಿದ ಪ್ರಮಾಣ (ಐಚ್ಛಿಕ)' : 'Completed Work Qty'}
                        inputMode="decimal"
                        placeholder="65"
                        value={updCompletedQty}
                        onChange={(e) => setUpdCompletedQty(e.target.value)}
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಘಟಕ' : 'Unit'}
                        value={updQtyUnit}
                        onChange={(e) => setUpdQtyUnit(e.target.value)}
                      />
                      <SelectField
                        label={locale === 'kn' ? 'ಪ್ರಗತಿ ದೃಢೀಕರಣ' : 'Verification Type'}
                        value={updClaimKind}
                        onChange={(e) =>
                          setUpdClaimKind(
                            e.target.value === 'supervisor_verified'
                              ? 'supervisor_verified'
                              : 'contractor_reported',
                          )
                        }
                        options={[
                          {
                            value: 'contractor_reported',
                            label: locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರರ ವರದಿ' : 'Contractor-Reported',
                          },
                          {
                            value: 'supervisor_verified',
                            label: locale === 'kn' ? 'ಎಂಜಿನಿಯರ್ ದೃಢೀಕರಿಸಿದ್ದು' : 'Supervisor-Verified',
                          },
                        ]}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <InputField
                        label={
                          locale === 'kn'
                            ? 'ಸಾಮಗ್ರಿ ಕೊರತೆ (ಇದ್ದರೆ)'
                            : 'Material Shortage Alert (optional)'
                        }
                        value={updShortageNote}
                        onChange={(e) => setUpdShortageNote(e.target.value)}
                      />
                      <InputField
                        label={
                          locale === 'kn'
                            ? 'ಯಂತ್ರೋಪಕರಣ ಸಮಸ್ಯೆ (ಇದ್ದರೆ)'
                            : 'Equipment / Tool Issue (optional)'
                        }
                        value={updEquipmentNote}
                        onChange={(e) => setUpdEquipmentNote(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        loading={saving}
                        onClick={() => void handleSaveProjectUpdate(false)}
                      >
                        {locale === 'kn' ? 'ಕರಡು ಉಳಿಸಿ' : 'Save Draft'}
                      </Button>
                      <Button
                        type="button"
                        loading={saving}
                        onClick={() => void handleSaveProjectUpdate(true)}
                      >
                        {locale === 'kn' ? 'ಗ್ರಾಹಕರಿಗೆ ಪ್ರಕಟಿಸಿ' : 'Publish to Homeowner'}
                      </Button>
                    </div>
                    {updates.map((u) => (
                      <SurfaceCard key={u.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[var(--gh-ink)]">
                              {u.title} ({formatIndiaDate(u.updateDate, locale)})
                            </p>
                            <p className="text-sm text-[var(--gh-ink-soft)]">{u.workCompleted}</p>
                            {typeof u.plannedWorkQtyMilli === 'number' ||
                            typeof u.reportedCompletedQtyMilli === 'number' ? (
                              <p className="mt-1 text-xs text-[var(--gh-accent)] tabular-nums">
                                {locale === 'kn' ? 'ಪ್ರಮಾಣ:' : 'Work qty:'}{' '}
                                {typeof u.reportedCompletedQtyMilli === 'number'
                                  ? (u.reportedCompletedQtyMilli / 1000).toFixed(1)
                                  : '—'}{' '}
                                /{' '}
                                {typeof u.plannedWorkQtyMilli === 'number'
                                  ? (u.plannedWorkQtyMilli / 1000).toFixed(1)
                                  : '—'}{' '}
                                {u.qtyUnit ?? ''}
                                {typeof u.remainingWorkQtyMilli === 'number'
                                  ? ` · ${locale === 'kn' ? 'ಬಾಕಿ:' : 'Remaining:'} ${(u.remainingWorkQtyMilli / 1000).toFixed(1)} ${u.qtyUnit ?? ''}`
                                  : ''}
                              </p>
                            ) : null}
                            {u.materialShortageNote ? (
                              <p className="mt-1 text-xs text-[#8C5610]">
                                {locale === 'kn' ? 'ಸಾಮಗ್ರಿ ಕೊರತೆ:' : 'Material shortage:'}{' '}
                                {u.materialShortageNote}
                              </p>
                            ) : null}
                            {u.equipmentIssueNote ? (
                              <p className="mt-1 text-xs text-[#8C5610]">
                                {locale === 'kn' ? 'ಯಂತ್ರ ಸಮಸ್ಯೆ:' : 'Equipment issue:'}{' '}
                                {u.equipmentIssueNote}
                              </p>
                            ) : null}
                            {u.internalPrivateNotes ? (
                              <p className="mt-1 text-xs text-[#8C5610]">
                                Internal only: {u.internalPrivateNotes}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusIndicator
                              tone={humanizeStatus(u.status, locale).tone}
                              label={humanizeStatus(u.status, locale).label}
                            />
                            {u.status === 'draft' ? (
                              <Button
                                type="button"
                                size="md"
                                onClick={() => void handleUpdateAction(u.id, u.version, 'publish')}
                              >
                                {locale === 'kn' ? 'ಪ್ರಕಟಿಸಿ' : 'Publish'}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </SurfaceCard>
                    ))}
                  </div>
                </details>

                {/* Site Photo Log */}
                <SurfaceCard>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-editorial text-2xl font-semibold text-[var(--gh-ink)]">
                        {locale === 'kn'
                          ? `ಸೈಟ್ ಫೋಟೋ ಲಾಗ್ (${siteMedia.length})`
                          : `Site Photo Log (${siteMedia.length})`}
                      </h2>
                      <p className="text-xs text-[var(--gh-ink-muted)]">
                        {locale === 'kn'
                          ? 'ದೈನಂದಿನ ಪ್ರಗತಿ ಫೋಟೋಗಳು ಮನೆ ಮಾಲೀಕರಿಗೆ ಕಾಣಿಸುತ್ತವೆ.'
                          : 'Daily progress photos are visible in the homeowner portal; challan and bill photos remain internal.'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="md"
                      variant="primary"
                      leftIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => setProgressCaptureOpen((prev) => !prev)}
                    >
                      {locale === 'kn' ? '+ ಪ್ರಗತಿ ಫೋಟೋ ತೆಗೆಯಿರಿ' : '+ Snap Progress Photo'}
                    </Button>
                  </div>

                  {progressCaptureOpen ? (
                    <div className="mt-4">
                      <SiteCameraCapture
                        projectId={project.id}
                        category="daily_progress"
                        allowedCategories={[
                          'daily_progress',
                          'site_cover',
                          'expense_bill',
                          'delivery_challan',
                        ]}
                        csrfToken={csrfToken}
                        locale={locale}
                        onUploaded={() => {
                          clearApiCache();
                          setProgressCaptureOpen(false);
                          pushToast({
                            title: 'Site photo saved',
                            titleKn: 'ಸೈಟ್ ಫೋಟೋ ಉಳಿಸಲಾಗಿದೆ',
                            tone: 'verified',
                          });
                          void loadProjectWorkspace();
                        }}
                      />
                    </div>
                  ) : null}

                  {siteMedia.length === 0 ? (
                    <p className="mt-4 text-sm text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ಇನ್ನೂ ಯಾವುದೇ ಸೈಟ್ ಫೋಟೋಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿಲ್ಲ.'
                        : 'No site photos uploaded yet. Tap above to snap your first site photo.'}
                    </p>
                  ) : (
                    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {siteMedia.map((m) => (
                        <div
                          key={m.id}
                          className="overflow-hidden rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-bg)]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({
                                url: m.url,
                                caption: m.caption,
                                uploadedByName: m.uploadedByName,
                                createdAt: m.createdAt,
                                width: m.width,
                                height: m.height,
                                sizeBytes: m.sizeBytes,
                                latitude: m.latitude,
                                longitude: m.longitude,
                                geoAccuracyM: m.geoAccuracyM,
                                geoLabel: m.geoLabel,
                                capturedAt: m.capturedAt,
                                voiceTranscriptLang: m.voiceTranscriptLang,
                              })
                            }
                            aria-label={
                              m.caption ??
                              (locale === 'kn' ? 'ಪೂರ್ಣ ಗಾತ್ರದ ಫೋಟೋ ತೆರೆಯಿರಿ' : 'Open full HD photo')
                            }
                            className="block w-full cursor-zoom-in overflow-hidden bg-[var(--gh-surface)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gh-accent)]"
                          >
                            <img
                              src={m.url}
                              alt={m.caption ?? m.category}
                              loading="lazy"
                              decoding="async"
                              className="h-44 w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
                            />
                          </button>
                          <div className="space-y-2 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <StatusIndicator
                                tone={m.category === 'site_cover' ? 'verified' : 'neutral'}
                                label={
                                  m.category === 'site_cover'
                                    ? locale === 'kn'
                                      ? 'ಮುಖಪುಟ'
                                      : 'Site Cover'
                                    : m.category === 'daily_progress'
                                      ? locale === 'kn'
                                        ? 'ಪ್ರಗತಿ'
                                        : 'Daily Progress'
                                      : m.category === 'delivery_challan'
                                        ? locale === 'kn'
                                          ? 'ಚಲನ್'
                                          : 'Delivery Challan'
                                        : locale === 'kn'
                                          ? 'ವೆಚ್ಚ ಬಿಲ್'
                                          : 'Expense Bill'
                                }
                              />
                              <SiteGeoBadge
                                latitude={m.latitude}
                                longitude={m.longitude}
                                geoAccuracyM={m.geoAccuracyM}
                                locale={locale}
                              />
                              <span className="font-mono text-[11px] text-[var(--gh-ink-muted)]">
                                {Math.max(1, Math.round(m.sizeBytes / 1024))} KB
                              </span>
                            </div>
                            {m.caption ? (
                              <p className="text-sm font-medium text-[var(--gh-ink)]">{m.caption}</p>
                            ) : null}
                            <div className="flex items-center justify-between gap-2 border-t border-[var(--gh-hairline)] pt-2 text-xs text-[var(--gh-ink-muted)]">
                              <span>
                                {m.uploadedByName ? `${m.uploadedByName} · ` : ''}
                                {formatIstCaptureTimestamp(m.capturedAt ?? m.createdAt, locale)}
                              </span>
                              <button
                                type="button"
                                disabled={deletingMediaId === m.id}
                                onClick={async () => {
                                  setDeletingMediaId(m.id);
                                  try {
                                    await apiRequest(`/api/v1/media/${m.id}`, deleteResponseSchema, {
                                      method: 'DELETE',
                                      csrfToken,
                                    });
                                    clearApiCache();
                                    pushToast({
                                      title: 'Photo removed',
                                      titleKn: 'ಫೋಟೋ ಅಳಿಸಲಾಗಿದೆ',
                                      tone: 'info',
                                    });
                                    await loadProjectWorkspace();
                                  } catch (err) {
                                    pushToast({
                                      ...localizeApiErrorToast(
                                        err,
                                        'Could not remove photo.',
                                        'ಫೋಟೋ ಅಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
                                      ),
                                      tone: 'critical',
                                    });
                                  } finally {
                                    setDeletingMediaId(null);
                                  }
                                }}
                                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-[4px] px-2 text-xs font-medium text-[var(--gh-danger)] hover:bg-[var(--gh-surface)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{locale === 'kn' ? 'ಅಳಿಸಿ' : 'Delete'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </SurfaceCard>

                {/* Material Requests (Supervisor, Crew, Homeowner & Contractor) */}
                <SiteMaterialRequestsCard
                  projectId={project.id}
                  mode="contractor"
                  csrfToken={csrfToken}
                  locale={locale}
                  isOnline={isOnline}
                />

                {/* ClientConnect: Stage Payment Requests & Customer Access */}
                <details className="rounded-[8px] border border-[var(--gh-hairline)] bg-[var(--gh-surface)] p-5 text-[var(--gh-ink)]">
                  <summary className="cursor-pointer font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn'
                      ? `ಹಂತದ ಪಾವತಿ ವಿನಂತಿಗಳು (${paymentRequests.length}) ಮತ್ತು ಗ್ರಾಹಕರ ಪ್ರವೇಶ`
                      : `Stage Payment Requests (${paymentRequests.length}) & Customer Access`}
                  </summary>
                  <div className="mt-4 space-y-5">
                    <form
                      onSubmit={(e) => void handleCreateStagePaymentRequest(e)}
                      className="grid grid-cols-1 gap-3 sm:grid-cols-4"
                    >
                      <InputField
                        label={locale === 'kn' ? 'ಹಂತದ ಶೀರ್ಷಿಕೆ' : 'Stage Title'}
                        value={prTitle}
                        onChange={(e) => setPrTitle(e.target.value)}
                        required
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಮೊತ್ತ (₹)' : 'Amount (₹)'}
                        value={prAmountRupees}
                        onChange={(e) => setPrAmountRupees(e.target.value)}
                        required
                      />
                      <InputField
                        label={locale === 'kn' ? 'ಕೊನೆಯ ದಿನಾಂಕ' : 'Due Date'}
                        type="date"
                        value={prDueDate}
                        onChange={(e) => setPrDueDate(e.target.value)}
                      />
                      <div className="flex items-end">
                        <Button type="submit" loading={saving} className="w-full">
                          {locale === 'kn' ? 'ವಿನಂತಿ ಕಳುಹಿಸಿ' : 'Issue Request'}
                        </Button>
                      </div>
                    </form>

                    {paymentRequests.map((pr) => (
                      <SurfaceCard key={pr.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs text-[var(--gh-accent)]">{pr.invoiceNumber}</p>
                            <p className="font-semibold text-[var(--gh-ink)]">{pr.title}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-editorial text-lg font-bold text-[var(--gh-ink)]">
                              <MoneyAmount paise={pr.totalPaise} />
                            </p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {locale === 'kn' ? 'ಬಾಕಿ:' : 'Remaining:'}{' '}
                              <MoneyAmount paise={pr.remainingDuePaise} />
                            </p>
                          </div>
                        </div>
                      </SurfaceCard>
                    ))}

                    <div className="border-t border-[var(--gh-hairline)] pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[var(--gh-ink)]">
                          {locale === 'kn' ? 'ಯೋಜನೆಯ ಗ್ರಾಹಕರು ಮತ್ತು ತಂಡ' : 'Project Access & Sharing'}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="md"
                            variant="secondary"
                            disabled={!isOnline}
                            leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => setInviteDrawerOpen(true)}
                          >
                            {locale === 'kn' ? '+ ಸೈಟ್‌ಗೆ ಆಹ್ವಾನಿಸಿ' : '+ Invite to Site'}
                          </Button>
                          <a
                            href={buildManualWhatsAppShareUrl(
                              `${project.name} — ClientConnect Portal`,
                              `/app/customer/projects/${project.id}`,
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] border border-[var(--gh-accent)] px-3 py-1.5 text-sm font-semibold text-[var(--gh-accent)] hover:bg-[var(--gh-surface)]"
                          >
                            <Share2 className="h-4 w-4" aria-hidden="true" />
                            <span>{locale === 'kn' ? 'WhatsApp ಲಿಂಕ್ ಹಂಚಿ' : 'Share Portal Link'}</span>
                          </a>
                        </div>
                      </div>
                      {members.map((m) => (
                        <div
                          key={m.id}
                          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--gh-hairline)] px-3 py-2 text-sm"
                        >
                          <span>
                            {m.displayName} ({m.projectRole}) · {m.status}
                          </span>
                          {m.status === 'active' ? (
                            <Button
                              type="button"
                              variant="danger"
                              size="md"
                              leftIcon={<UserX className="h-4 w-4" aria-hidden="true" />}
                              onClick={() => void handleRevokeMember(m.id)}
                            >
                              {locale === 'kn' ? 'ಪ್ರವೇಶ ರದ್ದು' : 'Revoke Access'}
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              </>
            ) : null}

            {detailTab === 'materials' ? (
              /* MaterialPulse Site Stock, Requests, POs & Inter-Site Transfers */
              <div className="space-y-6">
                <SiteMaterialRequestsCard
                  projectId={project.id}
                  mode="contractor"
                  csrfToken={csrfToken}
                  locale={locale}
                  isOnline={isOnline}
                />
                <Phase6MaterialPulsePanel
                  projectId={project.id}
                  locale={locale}
                  csrfToken={csrfToken}
                />
              </div>
            ) : null}

            {detailTab === 'closure' ? (
              <>
                {/* Phase 11 BuildingLife, Completion, Handover & Warranty/Defect Panel */}
                <ProjectLifecyclePanel
                  projectId={project.id}
                  projectName={project.name}
                  siteAddress={project.siteAddress}
                  city={project.city}
                  locale={locale}
                  csrfToken={csrfToken}
                  onLifecycleChanged={loadProjectWorkspace}
                />

                {/* Lifecycle & Safe Archive / Delete Controls */}
                <SurfaceCard>
                  <h2 className="font-editorial text-xl font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಸೈಟ್ ಸ್ಥಿತಿ ಮತ್ತು ನಿರ್ವಹಣೆ' : 'Site Status & Archive Controls'}
                  </h2>
                  <div className="mt-4 flex flex-wrap items-end gap-3">
                    <div className="min-w-[220px]">
                      <SelectField
                        label={locale === 'kn' ? 'ಹೊಸ ಸ್ಥಿತಿ' : 'Project stage'}
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value)}
                        disabled={project.status === 'completed'}
                        options={[
                          { value: 'planning', label: humanizeStatus('planning', locale).label },
                          { value: 'active', label: humanizeStatus('active', locale).label },
                          { value: 'paused', label: humanizeStatus('paused', locale).label },
                          {
                            value: 'terminated',
                            label: humanizeStatus('terminated', locale).label,
                          },
                        ]}
                      />
                    </div>
                    <Button
                      type="button"
                      loading={saving}
                      onClick={() => void handleStatusUpdate()}
                    >
                      {locale === 'kn' ? 'ಸ್ಥಿತಿ ನವೀಕರಿಸಿ' : 'Update Status'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={saving}
                      onClick={() => void handleStatusUpdate(true)}
                    >
                      {locale === 'kn' ? 'ಸೈಟ್ ಸಂಗ್ರಹಿಸಿ' : 'Archive Site'}
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      loading={saving}
                      leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => void handleSafeDelete()}
                    >
                      {locale === 'kn' ? 'ಖಾಲಿ ಸೈಟ್ ಅಳಿಸಿ' : 'Delete Empty Draft'}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-[var(--gh-ink-muted)]">
                    {locale === 'kn'
                      ? 'ನೀಡಲಾದ ಒಪ್ಪಂದಗಳು ಅಥವಾ ಹಣಕಾಸು ದಾಖಲೆಗಳಿರುವ ಸೈಟ್‌ಗಳನ್ನು ಮೌನವಾಗಿ ಅಳಿಸಲು ಅಥವಾ ಮುಕ್ತಾಯಗೊಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.'
                      : 'Sites with issued agreements or financial history cannot be silently deleted or terminated without formal settlement.'}
                  </p>
                </SurfaceCard>
              </>
            ) : null}
          </>
        )}
      </div>
      <QuickSiteCameraModal
        open={coverCaptureOpen}
        onClose={() => setCoverCaptureOpen(false)}
        projects={project ? [{ id: project.id, code: project.code, name: project.name }] : []}
        initialProjectId={project?.id}
        defaultCategory="site_cover"
        allowedCategories={['daily_progress', 'site_cover', 'expense_bill', 'delivery_challan']}
        csrfToken={csrfToken}
        locale={locale}
        onUploaded={(item: UploadedSiteMediaItem) => {
          clearApiCache();
          if (item.category === 'site_cover') {
            setProject((prev) => (prev ? { ...prev, coverPhotoUrl: item.url } : prev));
          }
          pushToast({
            title: 'Site photo saved',
            titleKn: 'ಸೈಟ್ ಫೋಟೋ ಉಳಿಸಲಾಗಿದೆ',
            tone: 'verified',
          });
          void loadProjectWorkspace();
        }}
      />
      <SitePhotoLightbox
        photo={lightboxPhoto}
        locale={locale}
        onClose={() => setLightboxPhoto(null)}
      />
      <InviteMemberDrawer
        open={inviteDrawerOpen}
        onClose={() => setInviteDrawerOpen(false)}
        projects={project ? [{ id: project.id, code: project.code, name: project.name }] : []}
        defaultProjectId={project?.id ?? ''}
        lockProject
        tenantId={activeMembership?.tenantId}
        businessName={activeMembership?.tenantName ?? 'Gahariel'}
        csrfToken={csrfToken}
        locale={locale}
        isOnline={isOnline}
        onInvited={() => void loadProjectWorkspace({ silent: true })}
      />
    </AuthenticatedShell>
  );
}
