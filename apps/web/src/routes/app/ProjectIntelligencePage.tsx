import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  GitBranch,
  Layers,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  InputField,
  LoadingState,
  SelectField,
  StatusIndicator,
  SurfaceCard,
  useToast,
} from '@gahariel/ui';
import { z } from 'zod';
import { localizeApiErrorToast } from '../../i18n/errorMessages.js';
import { apiRequest } from '../../lib/apiClient.js';
import { createMutationId } from '../../lib/moneyInput.js';
import { useAuth } from '../../state/AuthContext.js';
import { usePreferences } from '../../state/PreferencesContext.js';
import { speakBilingualGuidance } from '../../voice/phase8AudioManifest.js';
import { AuthenticatedShell } from './AppShellGuards.js';
import { useContractorNavItems } from './ContractorNav.js';

const workTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  title_kn: z.string().nullable(),
  trade_type: z.string().nullable(),
  status: z.enum([
    'pending',
    'in_progress',
    'awaiting_inspection',
    'blocked',
    'completed',
    'cancelled',
  ]),
  is_concealed_work: z.number(),
  inspection_required: z.number(),
  version: z.number(),
});

const tasksPayloadSchema = z.object({
  graph_version: z.number(),
  tasks: z.array(workTaskSchema),
  dependencies: z.array(
    z.object({
      id: z.string(),
      predecessor_task_id: z.string(),
      successor_task_id: z.string(),
      dependency_type: z.enum(['FS', 'SS', 'FF']),
      requires_inspection_pass: z.number(),
    }),
  ),
  readiness: z.array(
    z.object({
      taskId: z.string(),
      readiness: z.string(),
      canStart: z.boolean(),
      canComplete: z.boolean(),
      blockers: z.array(
        z.object({
          code: z.string(),
          messageEn: z.string(),
          messageKn: z.string(),
        }),
      ),
    }),
  ),
});

const inspectionsPayloadSchema = z.object({
  inspections: z.array(
    z.object({
      id: z.string(),
      task_id: z.string(),
      inspection_type: z.string(),
      outcome: z.enum(['passed', 'failed', 'conditional']),
      notes: z.string(),
      is_superseded: z.number(),
      created_at: z.string(),
    }),
  ),
});

const hiddenWorksPayloadSchema = z.object({
  hidden_works: z.array(
    z.object({
      id: z.string(),
      category: z.string(),
      zone_label: z.string(),
      notes: z.string().nullable(),
      provenance_status: z.string(),
      created_at: z.string(),
    }),
  ),
});

const genericOkSchema = z.unknown();

type WorkTaskItem = z.infer<typeof workTaskSchema>;
type DependencyItem = z.infer<typeof tasksPayloadSchema>['dependencies'][number];
type ReadinessItem = z.infer<typeof tasksPayloadSchema>['readiness'][number];
type InspectionItem = z.infer<typeof inspectionsPayloadSchema>['inspections'][number];
type HiddenWorkItem = z.infer<typeof hiddenWorksPayloadSchema>['hidden_works'][number];

type ActiveTab = 'tasks' | 'dependencies' | 'inspections' | 'hidden_works';

export default function ProjectIntelligencePage() {
  const { projectId = '' } = useParams();
  const { csrfToken } = useAuth();
  const { locale } = usePreferences();
  const { pushToast } = useToast();
  const navItems = useContractorNavItems(locale);

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('tasks');
  const [filterMode, setFilterMode] = useState<'all' | 'ready' | 'blocked'>('all');
  const [graphVersion, setGraphVersion] = useState(1);
  const [tasks, setTasks] = useState<WorkTaskItem[]>([]);
  const [dependencies, setDependencies] = useState<DependencyItem[]>([]);
  const [readiness, setReadiness] = useState<ReadinessItem[]>([]);
  const [inspections, setInspections] = useState<InspectionItem[]>([]);
  const [hiddenWorks, setHiddenWorks] = useState<HiddenWorkItem[]>([]);
  const [showVisualGraph, setShowVisualGraph] = useState(false);

  // Create Task form
  const [newTitle, setNewTitle] = useState('');
  const [newTrade, setNewTrade] = useState('masonry');
  const [isConcealed, setIsConcealed] = useState(false);
  const [requiresInsp, setRequiresInsp] = useState(false);

  // Dependency form
  const [predTaskId, setPredTaskId] = useState('');
  const [succTaskId, setSuccTaskId] = useState('');
  const [depType, setDepType] = useState<'FS' | 'SS' | 'FF'>('FS');

  // Inspection form
  const [inspTaskId, setInspTaskId] = useState('');
  const [inspType, setInspType] = useState('concealed_work');
  const [inspOutcome, setInspOutcome] = useState<'passed' | 'failed' | 'conditional'>('passed');
  const [inspNotes, setInspNotes] = useState('');
  const [supersedesId, setSupersedesId] = useState('');

  // Override form
  const [ovrTaskId, setOvrTaskId] = useState('');
  const [ovrReason, setOvrReason] = useState('');

  // HiddenWork form
  const [hwCategory, setHwCategory] = useState('concealed_electrical');
  const [hwZone, setHwZone] = useState('');
  const [hwNotes, setHwNotes] = useState('');

  const loadAll = useCallback(async () => {
    if (!projectId) return;
    try {
      const [tasksEnvelope, inspEnvelope, hwEnvelope] = await Promise.all([
        apiRequest(`/api/v1/projects/${projectId}/tasks`, tasksPayloadSchema),
        apiRequest(`/api/v1/projects/${projectId}/inspections`, inspectionsPayloadSchema),
        apiRequest(`/api/v1/projects/${projectId}/hidden-works`, hiddenWorksPayloadSchema),
      ]);
      const tasksRes = tasksEnvelope.data;
      setGraphVersion(tasksRes.graph_version);
      setTasks(tasksRes.tasks);
      setDependencies(tasksRes.dependencies);
      setReadiness(tasksRes.readiness);
      setInspections(inspEnvelope.data.inspections);
      setHiddenWorks(hwEnvelope.data.hidden_works);

      if (tasksRes.tasks.length > 0) {
        const firstId = tasksRes.tasks[0]!.id;
        const secondId = tasksRes.tasks[1]?.id ?? firstId;
        setPredTaskId((prev) => prev || firstId);
        setSuccTaskId((prev) => (!prev || prev === firstId ? secondId : prev));
        setInspTaskId((prev) => prev || firstId);
        setOvrTaskId((prev) => prev || firstId);
      }
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to load site intelligence.',
          'ಸೈಟ್ ಬುದ್ಧಿಮತ್ತೆ ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    } finally {
      setLoading(false);
    }
  }, [projectId, pushToast]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const readinessMap = new Map(readiness.map((r) => [r.taskId, r]));
  const filteredTasks = tasks.filter((t) => {
    const r = readinessMap.get(t.id);
    if (filterMode === 'ready') return r?.canStart || r?.readiness === 'ready_to_continue';
    if (filterMode === 'blocked') {
      return Boolean(
        r && !r.canStart && r.readiness !== 'completed' && r.readiness !== 'cancelled',
      );
    }
    return true;
  });

  const handleHearSiteStatus = () => {
    const readyCount = readiness.filter((r) => r.canStart).length;
    const blockedCount = readiness.filter(
      (r) => !r.canStart && r.readiness !== 'completed' && r.readiness !== 'cancelled',
    ).length;
    const msg =
      locale === 'kn'
        ? `ಈ ಸೈಟ್‌ನಲ್ಲಿ ${readyCount} ಕೆಲಸಗಳು ಶುರು ಮಾಡಲು ಸಿದ್ಧವಾಗಿವೆ ಮತ್ತು ${blockedCount} ಕೆಲಸಗಳು ತಡೆಯಾಗಿವೆ.`
        : `${readyCount} tasks are ready to start and ${blockedCount} tasks are currently blocked on this site.`;
    speakBilingualGuidance(msg, locale === 'kn' ? 'kn' : 'en');
    pushToast({ title: msg, tone: 'info' });
  };

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    try {
      await apiRequest(`/api/v1/projects/${projectId}/tasks`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          title: newTitle.trim(),
          tradeType: newTrade,
          isConcealedWork: isConcealed,
          inspectionRequired: requiresInsp,
          clientMutationId: createMutationId(),
        },
      });
      setNewTitle('');
      pushToast({
        title: locale === 'kn' ? 'ಕೆಲಸ ಸೇರಿಸಲಾಗಿದೆ' : 'Work task created',
        tone: 'verified',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Unable to create task.', 'ಕೆಲಸ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleTaskStatusChange = async (
    task: WorkTaskItem,
    nextStatus: 'in_progress' | 'completed',
  ) => {
    try {
      await apiRequest(`/api/v1/tasks/${task.id}`, genericOkSchema, {
        method: 'PATCH',
        csrfToken,
        body: {
          expectedVersion: task.version,
          expectedGraphVersion: graphVersion,
          status: nextStatus,
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title:
          nextStatus === 'completed'
            ? locale === 'kn'
              ? 'ಕೆಲಸ ಪೂರ್ಣಗೊಂಡಿದೆ'
              : 'Task marked completed'
            : locale === 'kn'
              ? 'ಕೆಲಸ ಶುರುವಾಗಿದೆ'
              : 'Task started',
        tone: 'verified',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Task update blocked.', 'ಕೆಲಸವನ್ನು ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleAddDependency = async (e: FormEvent) => {
    e.preventDefault();
    if (!predTaskId || !succTaskId) return;
    try {
      await apiRequest(`/api/v1/projects/${projectId}/dependencies`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          predecessorTaskId: predTaskId,
          successorTaskId: succTaskId,
          dependencyType: depType,
          requiresInspectionPass: false,
          expectedGraphVersion: graphVersion,
          clientMutationId: createMutationId(),
        },
      });
      pushToast({
        title: locale === 'kn' ? 'ಅವಲಂಬನೆ ಸೇರಿಸಲಾಗಿದೆ' : 'Dependency added',
        tone: 'verified',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Unable to add dependency.', 'ಅವಲಂಬನೆ ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleRemoveDependency = async (depId: string) => {
    try {
      await apiRequest(`/api/v1/dependencies/${depId}`, genericOkSchema, {
        method: 'DELETE',
        csrfToken,
      });
      pushToast({
        title: locale === 'kn' ? 'ಅವಲಂಬನೆ ತೆಗೆದುಹಾಕಲಾಗಿದೆ' : 'Dependency removed',
        tone: 'info',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to remove dependency.',
          'ಅವಲಂಬನೆ ತೆಗೆದುಹಾಕಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    }
  };

  const handleRecordInspection = async (e: FormEvent) => {
    e.preventDefault();
    if (!inspTaskId || inspNotes.trim().length < 3) return;
    try {
      await apiRequest(`/api/v1/projects/${projectId}/inspections`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          taskId: inspTaskId,
          inspectionType: inspType,
          outcome: inspOutcome,
          notes: inspNotes.trim(),
          ...(supersedesId ? { supersedesInspectionId: supersedesId } : {}),
          confirmedByUser: true,
          clientMutationId: createMutationId(),
        },
      });
      setInspNotes('');
      setSupersedesId('');
      pushToast({
        title: locale === 'kn' ? 'ತಪಾಸಣೆ ದಾಖಲಾಗಿದೆ' : 'Inspection recorded',
        tone: 'verified',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(err, 'Unable to record inspection.', 'ತಪಾಸಣೆ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'),
      });
    }
  };

  const handleCreateOverride = async (e: FormEvent) => {
    e.preventDefault();
    const target = tasks.find((t) => t.id === ovrTaskId);
    if (!target || ovrReason.trim().length < 15) return;
    try {
      await apiRequest(`/api/v1/projects/${projectId}/overrides`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          taskId: target.id,
          reason: ovrReason.trim(),
          expectedGraphVersion: graphVersion,
          expectedTaskVersion: target.version,
          confirmedByUser: true,
          clientMutationId: createMutationId(),
        },
      });
      setOvrReason('');
      pushToast({
        title: locale === 'kn' ? 'ವಿಶೇಷ ಅನುಮತಿ ದಾಖಲಾಗಿದೆ' : 'Authorized override recorded',
        tone: 'verified',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to create override.',
          'ವಿಶೇಷ ಅನುಮತಿ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    }
  };

  const handleCreateHiddenWork = async (e: FormEvent) => {
    e.preventDefault();
    if (!hwZone.trim()) return;
    try {
      await apiRequest(`/api/v1/projects/${projectId}/hidden-works`, genericOkSchema, {
        method: 'POST',
        csrfToken,
        body: {
          category: hwCategory,
          zoneLabel: hwZone.trim(),
          notes: hwNotes.trim() || undefined,
          clientMutationId: createMutationId(),
        },
      });
      setHwZone('');
      setHwNotes('');
      pushToast({
        title: locale === 'kn' ? 'ಅಡಗಿದ ಕೆಲಸ ದಾಖಲಾಗಿದೆ' : 'HiddenWork record saved',
        tone: 'verified',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'critical',
        ...localizeApiErrorToast(
          err,
          'Unable to save HiddenWork record.',
          'ಅಡಗಿದ ಕೆಲಸ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        ),
      });
    }
  };

  const taskOptions = tasks.map((t) => ({ value: t.id, label: t.title }));

  return (
    <AuthenticatedShell roleLabel={locale === 'kn' ? 'ಗುತ್ತಿಗೆದಾರ' : 'Contractor'} navItems={navItems}>
      <div className="space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={`/app/contractor/projects/${projectId}`}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]/60 px-4 py-2 text-sm text-[var(--gh-ink)] hover:border-[var(--gh-accent)]"
          >
            <ArrowLeft className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>{locale === 'kn' ? 'ಪ್ರಾಜೆಕ್ಟ್‌ಗೆ ಹಿಂತಿರುಗಿ' : 'Back to Project'}</span>
          </Link>

          <Link
            to={`/app/contractor/projects/${projectId}/passport`}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--gh-accent)]/50 bg-[var(--gh-accent)]/10 px-4 py-2 text-sm font-medium text-[var(--gh-ink)] hover:bg-[var(--gh-accent)]/20"
          >
            <Layers className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>{locale === 'kn' ? 'ಕಟ್ಟಡ ಪಾಸ್‌ಪೋರ್ಟ್' : 'Building Passport'}</span>
          </Link>
        </div>

        {/* Simplicity-First 5 Primary Action Buttons */}
        <SurfaceCard className="border-[var(--gh-accent)]/30 bg-[var(--gh-surface)]/70 p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Button
              variant={filterMode === 'ready' ? 'primary' : 'secondary'}
              className="min-h-[48px] justify-start gap-2"
              onClick={() => {
                setActiveTab('tasks');
                setFilterMode(filterMode === 'ready' ? 'all' : 'ready');
              }}
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{locale === 'kn' ? 'ಯಾವ ಕೆಲಸ ಶುರು ಮಾಡಬಹುದು?' : 'What work can start?'}</span>
            </Button>
            <Button
              variant={filterMode === 'blocked' ? 'primary' : 'secondary'}
              className="min-h-[48px] justify-start gap-2"
              onClick={() => {
                setActiveTab('tasks');
                setFilterMode(filterMode === 'blocked' ? 'all' : 'blocked');
              }}
            >
              <AlertTriangle className="h-4 w-4" />
              <span>{locale === 'kn' ? 'ಯಾವ ಕೆಲಸ ತಡೆಯಾಗಿದೆ?' : 'What work is blocked?'}</span>
            </Button>
            <Button
              variant="secondary"
              className="min-h-[48px] justify-start gap-2"
              onClick={() => {
                setActiveTab('tasks');
                setFilterMode('all');
              }}
            >
              <Layers className="h-4 w-4" />
              <span>{locale === 'kn' ? 'ಕೆಲಸ ಪೂರ್ಣ ದಾಖಲಿಸಿ' : 'Record work completed'}</span>
            </Button>
            <Button
              variant="secondary"
              className="min-h-[48px] justify-start gap-2"
              onClick={() => setActiveTab('inspections')}
            >
              <ClipboardCheck className="h-4 w-4" />
              <span>{locale === 'kn' ? 'ತಪಾಸಣೆ ದಾಖಲಿಸಿ' : 'Request inspection'}</span>
            </Button>
            <Button
              variant="secondary"
              className="min-h-[48px] justify-start gap-2"
              onClick={handleHearSiteStatus}
            >
              <Volume2 className="h-4 w-4 text-[var(--gh-accent)]" />
              <span>{locale === 'kn' ? 'ಸೈಟ್ ಸ್ಥಿತಿ ಕೇಳಿ' : 'Hear site status'}</span>
            </Button>
          </div>
        </SurfaceCard>

        {/* Progressive Disclosure Section Tabs */}
        <div className="flex flex-wrap gap-2" role="tablist">
          {(
            [
              { id: 'tasks', en: 'Tasks & Readiness', kn: 'ಕೆಲಸಗಳು ಮತ್ತು ಸಿದ್ಧತೆ' },
              { id: 'dependencies', en: 'Dependencies (DAG)', kn: 'ಅವಲಂಬನೆಗಳು' },
              { id: 'inspections', en: 'Inspections & Overrides', kn: 'ತಪಾಸಣೆ ಮತ್ತು ಅನುಮತಿ' },
              { id: 'hidden_works', en: 'HiddenWorks Vault', kn: 'ಅಡಗಿದ ಕೆಲಸದ ದಾಖಲೆ' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[48px] rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === tab.id
                  ? 'bg-[var(--gh-accent)] text-[var(--gh-bg)]'
                  : 'border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)]/50 text-[var(--gh-ink)] hover:border-[var(--gh-accent)]/60'
              }`}
            >
              {locale === 'kn' ? tab.kn : tab.en}
            </button>
          ))}
        </div>

        {loading ? (
          <LoadingState
            label={locale === 'kn' ? 'ಲೋಡ್ ಆಗುತ್ತಿದೆ...' : 'Loading site intelligence...'}
          />
        ) : (
          <>
            {activeTab === 'tasks' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <SurfaceCard className="p-5 lg:col-span-1">
                  <h2 className="mb-4 text-base font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಹೊಸ ಕೆಲಸ ಸೇರಿಸಿ' : 'Add Construction Task'}
                  </h2>
                  <form onSubmit={(e) => void handleCreateTask(e)} className="space-y-4">
                    <InputField
                      label={locale === 'kn' ? 'ಕೆಲಸದ ಹೆಸರು' : 'Task Title'}
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="e.g. Concealed Electrical Conduit"
                      required
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ಕೆಲಸದ ವಿಭಾಗ' : 'Trade'}
                      value={newTrade}
                      onChange={(e) => setNewTrade(e.target.value)}
                      options={[
                        { value: 'masonry', label: 'Masonry' },
                        { value: 'electrical', label: 'Electrical' },
                        { value: 'plumbing', label: 'Plumbing' },
                        { value: 'waterproofing', label: 'Waterproofing' },
                        { value: 'plastering', label: 'Plastering' },
                        { value: 'painting', label: 'Painting' },
                      ]}
                    />
                    <label className="flex min-h-[48px] items-center gap-3 text-sm text-[var(--gh-ink)]">
                      <input
                        type="checkbox"
                        checked={isConcealed}
                        onChange={(e) => setIsConcealed(e.target.checked)}
                        className="h-5 w-5 accent-[#C6A477]"
                      />
                      <span>{locale === 'kn' ? 'ಅಡಗಿದ ಕೆಲಸ (Concealed)' : 'Concealed Work'}</span>
                    </label>
                    <label className="flex min-h-[48px] items-center gap-3 text-sm text-[var(--gh-ink)]">
                      <input
                        type="checkbox"
                        checked={requiresInsp}
                        onChange={(e) => setRequiresInsp(e.target.checked)}
                        className="h-5 w-5 accent-[#C6A477]"
                      />
                      <span>
                        {locale === 'kn' ? 'ತಪಾಸಣೆ ಕಡ್ಡಾಯ' : 'Requires Inspection Before Completion'}
                      </span>
                    </label>
                    <Button type="submit" className="min-h-[48px] w-full">
                      {locale === 'kn' ? 'ಕೆಲಸ ಸೇರಿಸಿ' : 'Create Task'}
                    </Button>
                  </form>
                </SurfaceCard>

                <div className="space-y-3 lg:col-span-2">
                  {filteredTasks.length === 0 ? (
                    <EmptyState
                      title={locale === 'kn' ? 'ಕೆಲಸಗಳು ಕಂಡುಬಂದಿಲ್ಲ' : 'No matching tasks'}
                      description={
                        locale === 'kn'
                          ? 'ಹೊಸ ಕೆಲಸ ಸೇರಿಸಿ ಅಥವಾ ಫಿಲ್ಟರ್ ಬದಲಾಯಿಸಿ.'
                          : 'Create a work task or clear your readiness filter.'
                      }
                    />
                  ) : (
                    filteredTasks.map((t) => {
                      const r = readinessMap.get(t.id);
                      return (
                        <SurfaceCard key={t.id} className="p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h3 className="text-base font-semibold text-[var(--gh-ink)]">{t.title}</h3>
                              <p className="mt-1 text-xs text-[var(--gh-ink-muted)]">
                                {t.trade_type ?? 'general'} ·{' '}
                                {t.is_concealed_work === 1 ? 'Concealed · ' : ''}
                                {t.inspection_required === 1 ? 'Inspection Required · ' : ''}
                                Status: {t.status}
                              </p>
                              {r && r.blockers.length > 0 && (
                                <div className="mt-2 space-y-1 rounded-md border border-amber-500/30 bg-amber-950/20 p-2.5 text-xs text-amber-200">
                                  {r.blockers.map((b, idx) => (
                                    <p key={idx}>{locale === 'kn' ? b.messageKn : b.messageEn}</p>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusIndicator
                                label={r?.readiness ?? t.status}
                                tone={
                                  t.status === 'completed'
                                    ? 'verified'
                                    : r?.canStart || r?.readiness === 'ready_to_continue'
                                      ? 'neutral'
                                      : 'attention'
                                }
                              />
                              {t.status !== 'in_progress' && t.status !== 'completed' && (
                                <Button
                                  size="md"
                                  variant="secondary"
                                  className="min-h-[48px]"
                                  onClick={() => void handleTaskStatusChange(t, 'in_progress')}
                                >
                                  {locale === 'kn' ? 'ಶುರು ಮಾಡಿ' : 'Start'}
                                </Button>
                              )}
                              {t.status !== 'completed' && (
                                <Button
                                  size="md"
                                  className="min-h-[48px]"
                                  onClick={() => void handleTaskStatusChange(t, 'completed')}
                                >
                                  {locale === 'kn' ? 'ಪೂರ್ಣ' : 'Complete'}
                                </Button>
                              )}
                            </div>
                          </div>
                        </SurfaceCard>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {activeTab === 'dependencies' && (
              <div className="space-y-6">
                <SurfaceCard className="p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-[var(--gh-ink)]">
                      {locale === 'kn' ? 'ಕೆಲಸದ ಅವಲಂಬನೆ ಸೇರಿಸಿ' : 'Add Task Dependency'}
                    </h2>
                    <Button
                      variant="secondary"
                      size="md"
                      className="min-h-[48px]"
                      onClick={() => setShowVisualGraph(!showVisualGraph)}
                    >
                      <GitBranch className="mr-2 h-4 w-4" />
                      {showVisualGraph
                        ? locale === 'kn'
                          ? 'ಪಟ್ಟಿ ನೋಟ'
                          : 'List View'
                        : locale === 'kn'
                          ? 'ದೃಶ್ಯ ನೋಟ'
                          : 'Sequence Diagram'}
                    </Button>
                  </div>
                  <form
                    onSubmit={(e) => void handleAddDependency(e)}
                    className="grid grid-cols-1 gap-3 md:grid-cols-4"
                  >
                    <SelectField
                      label={locale === 'kn' ? 'ಮೊದಲಿನ ಕೆಲಸ' : 'Predecessor'}
                      value={predTaskId}
                      onChange={(e) => setPredTaskId(e.target.value)}
                      options={taskOptions}
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ನಂತರದ ಕೆಲಸ' : 'Successor'}
                      value={succTaskId}
                      onChange={(e) => setSuccTaskId(e.target.value)}
                      options={taskOptions}
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ವಿಧ' : 'Type'}
                      value={depType}
                      onChange={(e) => setDepType(e.target.value as 'FS' | 'SS' | 'FF')}
                      options={[
                        { value: 'FS', label: 'Finish-to-Start (FS)' },
                        { value: 'SS', label: 'Start-to-Start (SS)' },
                        { value: 'FF', label: 'Finish-to-Finish (FF)' },
                      ]}
                    />
                    <div className="flex items-end">
                      <Button type="submit" className="min-h-[48px] w-full">
                        {locale === 'kn' ? 'ಸೇರಿಸಿ' : 'Link Dependency'}
                      </Button>
                    </div>
                  </form>
                </SurfaceCard>

                {showVisualGraph ? (
                  <SurfaceCard className="overflow-x-auto p-5">
                    <svg
                      width={Math.max(480, tasks.length * 180)}
                      height={140}
                      role="img"
                      aria-label="Task Dependency Sequence"
                    >
                      {tasks.map((t, idx) => (
                        <g key={t.id} transform={`translate(${idx * 170 + 16}, 36)`}>
                          <rect
                            width="144"
                            height="64"
                            rx="8"
                            fill="#1C1917"
                            stroke="#C6A477"
                            strokeWidth="1.5"
                          />
                          <text x="10" y="28" fill="#F1EDE6" fontSize="12">
                            {t.title.slice(0, 18)}
                          </text>
                          <text x="10" y="48" fill="#929395" fontSize="10">
                            {t.status}
                          </text>
                        </g>
                      ))}
                    </svg>
                  </SurfaceCard>
                ) : (
                  <div className="space-y-2">
                    {dependencies.map((d) => {
                      const pred = tasks.find((t) => t.id === d.predecessor_task_id);
                      const succ = tasks.find((t) => t.id === d.successor_task_id);
                      return (
                        <SurfaceCard key={d.id} className="flex items-center justify-between p-4">
                          <div className="text-sm text-[var(--gh-ink)]">
                            <span className="font-medium">
                              {pred?.title ?? d.predecessor_task_id}
                            </span>
                            <span className="mx-2 text-[var(--gh-accent)]">→ ({d.dependency_type}) →</span>
                            <span className="font-medium">
                              {succ?.title ?? d.successor_task_id}
                            </span>
                          </div>
                          <Button
                            size="md"
                            variant="secondary"
                            className="min-h-[48px]"
                            onClick={() => void handleRemoveDependency(d.id)}
                          >
                            {locale === 'kn' ? 'ತೆಗೆಯಿರಿ' : 'Remove'}
                          </Button>
                        </SurfaceCard>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'inspections' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <SurfaceCard className="p-5">
                  <h2 className="mb-4 text-base font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ತಪಾಸಣೆ ದಾಖಲಿಸಿ' : 'Record Site Inspection'}
                  </h2>
                  <form onSubmit={(e) => void handleRecordInspection(e)} className="space-y-3">
                    <SelectField
                      label={locale === 'kn' ? 'ಕೆಲಸ' : 'Task'}
                      value={inspTaskId}
                      onChange={(e) => setInspTaskId(e.target.value)}
                      options={taskOptions}
                    />
                    <SelectField
                      label={locale === 'kn' ? 'ಫಲಿತಾಂಶ' : 'Outcome'}
                      value={inspOutcome}
                      onChange={(e) =>
                        setInspOutcome(e.target.value as 'passed' | 'failed' | 'conditional')
                      }
                      options={[
                        { value: 'passed', label: 'Passed' },
                        { value: 'failed', label: 'Failed' },
                        { value: 'conditional', label: 'Conditional (Requires Re-inspection)' },
                      ]}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ತಪಾಸಣೆ ವಿಧ' : 'Inspection Type'}
                      value={inspType}
                      onChange={(e) => setInspType(e.target.value)}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಟಿಪ್ಪಣಿ' : 'Inspection Notes'}
                      value={inspNotes}
                      onChange={(e) => setInspNotes(e.target.value)}
                      required
                    />
                    {inspections.some((i) => i.outcome === 'failed' && i.is_superseded === 0) && (
                      <SelectField
                        label={locale === 'kn' ? 'ಹಿಂದಿನ ತಪಾಸಣೆ ಬದಲಿಸಿ' : 'Supersede Failed Inspection'}
                        value={supersedesId}
                        onChange={(e) => setSupersedesId(e.target.value)}
                        options={[
                          { value: '', label: 'None (New inspection)' },
                          ...inspections
                            .filter((i) => i.outcome === 'failed' && i.is_superseded === 0)
                            .map((i) => ({
                              value: i.id,
                              label: `${i.inspection_type} — ${i.notes.slice(0, 32)}`,
                            })),
                        ]}
                      />
                    )}
                    <Button type="submit" className="min-h-[48px] w-full">
                      {locale === 'kn' ? 'ತಪಾಸಣೆ ಉಳಿಸಿ' : 'Save Inspection'}
                    </Button>
                  </form>
                </SurfaceCard>

                <SurfaceCard className="p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-[var(--gh-ink)]">
                    <ShieldAlert className="h-4 w-4 text-[var(--gh-accent)]" />
                    <span>
                      {locale === 'kn' ? 'ಅಧಿಕೃತ ವಿಶೇಷ ಅನುಮತಿ' : 'Authorized Sequence Override'}
                    </span>
                  </h2>
                  <form onSubmit={(e) => void handleCreateOverride(e)} className="space-y-3">
                    <SelectField
                      label={locale === 'kn' ? 'ಕೆಲಸ' : 'Task'}
                      value={ovrTaskId}
                      onChange={(e) => setOvrTaskId(e.target.value)}
                      options={taskOptions}
                    />
                    <InputField
                      label={
                        locale === 'kn' ? 'ಕಾರಣ (ಕನಿಷ್ಠ 15 ಅಕ್ಷರಗಳು)' : 'Audit Reason (min 15 chars)'
                      }
                      value={ovrReason}
                      onChange={(e) => setOvrReason(e.target.value)}
                      placeholder="Explain why sequence prerequisite is overridden"
                      required
                    />
                    <Button type="submit" variant="secondary" className="min-h-[48px] w-full">
                      {locale === 'kn' ? 'ಅನುಮತಿ ದಾಖಲಿಸಿ' : 'Confirm Auditable Override'}
                    </Button>
                  </form>
                </SurfaceCard>

                <div className="space-y-2 lg:col-span-2">
                  {inspections.map((i) => (
                    <SurfaceCard
                      key={i.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-[var(--gh-ink)]">
                          {i.inspection_type} {i.is_superseded === 1 ? '(Superseded)' : ''}
                        </p>
                        <p className="text-xs text-[var(--gh-ink-muted)]">{i.notes}</p>
                      </div>
                      <StatusIndicator
                        label={i.outcome}
                        tone={
                          i.outcome === 'passed'
                            ? 'verified'
                            : i.outcome === 'failed'
                              ? 'critical'
                              : 'attention'
                        }
                      />
                    </SurfaceCard>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'hidden_works' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <SurfaceCard className="p-5 lg:col-span-1">
                  <h2 className="mb-4 text-base font-semibold text-[var(--gh-ink)]">
                    {locale === 'kn' ? 'ಅಡಗಿದ ಕೆಲಸ ದಾಖಲಿಸಿ' : 'Log HiddenWork Record'}
                  </h2>
                  <form onSubmit={(e) => void handleCreateHiddenWork(e)} className="space-y-3">
                    <SelectField
                      label={locale === 'kn' ? 'ವಿಭಾಗ' : 'Category'}
                      value={hwCategory}
                      onChange={(e) => setHwCategory(e.target.value)}
                      options={[
                        { value: 'concealed_electrical', label: 'Concealed Electrical' },
                        { value: 'concealed_plumbing', label: 'Concealed Plumbing' },
                        { value: 'waterproofing', label: 'Waterproofing' },
                        { value: 'reinforcement_steel', label: 'Reinforcement Steel' },
                        { value: 'other', label: 'Other' },
                      ]}
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಸ್ಥಳ / ವಲಯ' : 'Zone / Room Label'}
                      value={hwZone}
                      onChange={(e) => setHwZone(e.target.value)}
                      placeholder="e.g. Ground Floor Kitchen East Wall"
                      required
                    />
                    <InputField
                      label={locale === 'kn' ? 'ಟಿಪ್ಪಣಿ' : 'Notes'}
                      value={hwNotes}
                      onChange={(e) => setHwNotes(e.target.value)}
                    />
                    <p className="text-xs text-[var(--gh-ink-muted)]">
                      {locale === 'kn'
                        ? 'ಕ್ಲೌಡ್ ಫೋಟೋ ಸಂಗ್ರಹಣೆ ವಿಳಂಬವಾಗಿದೆ; ದಾಖಲೆಗಳು ಸಾಧನ-ಸಿದ್ಧ ಸ್ಥಿತಿಯಲ್ಲಿ ಉಳಿಯುತ್ತವೆ.'
                        : 'Cloud photo storage is deferred (₹0 policy); records preserve honest contractor-recorded provenance.'}
                    </p>
                    <Button type="submit" className="min-h-[48px] w-full">
                      {locale === 'kn' ? 'ದಾಖಲೆ ಉಳಿಸಿ' : 'Save HiddenWork'}
                    </Button>
                  </form>
                </SurfaceCard>

                <div className="space-y-3 lg:col-span-2">
                  {hiddenWorks.length === 0 ? (
                    <EmptyState
                      title={locale === 'kn' ? 'ಯಾವುದೇ ಅಡಗಿದ ಕೆಲಸ ದಾಖಲಾಗಿಲ್ಲ' : 'No HiddenWorks logged'}
                      description={
                        locale === 'kn'
                          ? 'ಪ್ಲಾಸ್ಟರಿಂಗ್ ಮೊದಲು ಪೈಪ್ ಮತ್ತು ವೈರಿಂಗ್ ದಾಖಲಿಸಿ.'
                          : 'Log concealed plumbing, electrical, or waterproofing before closing walls.'
                      }
                    />
                  ) : (
                    hiddenWorks.map((hw) => (
                      <SurfaceCard key={hw.id} className="p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-[var(--gh-ink)]">{hw.zone_label}</p>
                            <p className="text-xs text-[var(--gh-ink-muted)]">
                              {hw.category} {hw.notes ? `· ${hw.notes}` : ''}
                            </p>
                          </div>
                          <StatusIndicator label={hw.provenance_status} tone="neutral" />
                        </div>
                      </SurfaceCard>
                    ))
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AuthenticatedShell>
  );
}
