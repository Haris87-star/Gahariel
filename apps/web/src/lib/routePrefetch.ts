const CHUNK_RELOAD_STORAGE_KEY = 'gh_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  return (
    /ChunkLoadError/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Unable to preload CSS/i.test(message)
  );
}

/**
 * Triggers a single safe page reload when stale chunk hashes fail after a new deploy.
 * Uses sessionStorage timestamp cooldown so offline or persistent errors never infinite-loop.
 */
export function reloadOnStaleChunkOnce(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) ?? '0');
    if (Number.isFinite(last) && now - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

export const routeLoaders = {
  systemStatus: () => import('../routes/SystemStatusPage.js'),
  publicBusinessProfile: () => import('../routes/PublicBusinessProfilePage.js'),
  founderVision: () => import('../routes/FounderVisionPage.js'),
  installGuide: () => import('../routes/InstallGuidePage.js'),
  login: () => import('../routes/auth/LoginPage.js'),
  register: () => import('../routes/auth/RegisterPage.js'),
  recover: () => import('../routes/auth/RecoverPage.js'),
  founderSetup: () => import('../routes/auth/FounderSetupPage.js'),
  inviteAccept: () => import('../routes/auth/InviteAcceptPage.js'),
  securityPages: () => import('../routes/auth/SecurityPages.js'),
  workspaceHub: () => import('../routes/app/WorkspaceHubPage.js'),
  contractorWorkspace: () => import('../routes/app/ContractorWorkspacePage.js'),
  contractorCustomers: () => import('../routes/app/ContractorCustomersPage.js'),
  contractorProjectDetail: () => import('../routes/app/ContractorProjectDetailPage.js'),
  contractorTeam: () => import('../routes/app/ContractorTeamAccessPage.js'),
  contractorQuotesContracts: () => import('../routes/app/ContractorQuotesContractsPage.js'),
  contractorExpensesPayments: () => import('../routes/app/ContractorExpensesPaymentsPage.js'),
  contractorLabour: () => import('../routes/app/ContractorLabourPage.js'),
  contractorScopeLock: () => import('../routes/app/ContractorScopeLockPage.js'),
  contractorProfitGuard: () => import('../routes/app/ContractorProfitGuardPage.js'),
  projectIntelligence: () => import('../routes/app/ProjectIntelligencePage.js'),
  buildingPassport: () => import('../routes/app/BuildingPassportPage.js'),
  contractorLeadConnect: () => import('../routes/app/ContractorLeadConnectPage.js'),
  notifications: () => import('../routes/app/NotificationsPage.js'),
  securitySettings: () => import('../routes/app/SecuritySettingsPage.js'),
  userProfileSettings: () => import('../routes/app/UserProfileSettingsPage.js'),
  commercialPrivacyHub: () => import('../routes/app/CommercialPrivacyHubPage.js'),
  documentExportCentre: () => import('../routes/app/DocumentExportCentrePage.js'),
  customerWorkspaces: () => import('../routes/app/CustomerWorkspacePages.js'),
  voiceOs: () => import('../routes/app/VoiceOSPage.js'),
  saturdayAccounts: () => import('../routes/app/SaturdayAccountsPage.js'),
  roleWorkspaces: () => import('../routes/app/RoleWorkspacePages.js'),
  founderCommandCentre: () => import('../routes/app/FounderCommandCentrePage.js'),
} as const;

type LoaderKey = keyof typeof routeLoaders;
const prefetchedKeys = new Set<LoaderKey>();

function triggerLoader(key: LoaderKey): void {
  if (prefetchedKeys.has(key)) return;
  prefetchedKeys.add(key);
  void routeLoaders[key]().catch(() => {
    prefetchedKeys.delete(key);
  });
}

function resolveLoaderKeyForPath(to: string): LoaderKey | null {
  const path = to.split(/[?#]/, 1)[0] ?? to;
  if (path === '/app' || path === '/app/hub') return 'workspaceHub';
  if (path === '/app/notifications') return 'notifications';
  if (path === '/app/profile' || path === '/app/security') return 'userProfileSettings';
  if (path === '/app/billing' || path === '/app/commercial-privacy') {
    return 'commercialPrivacyHub';
  }
  if (path === '/app/exports') return 'documentExportCentre';
  if (path === '/app/contractor' || path === '/app/contractor/simple') {
    return 'contractorWorkspace';
  }
  if (path.startsWith('/app/contractor/customers')) return 'contractorCustomers';
  if (path.startsWith('/app/contractor/team')) return 'contractorTeam';
  if (path.startsWith('/app/contractor/quotes') || path.startsWith('/app/contractor/contracts')) {
    return 'contractorQuotesContracts';
  }
  if (
    path.startsWith('/app/contractor/expenses') ||
    path.startsWith('/app/contractor/payments')
  ) {
    return 'contractorExpensesPayments';
  }
  if (path.startsWith('/app/contractor/labour')) return 'contractorLabour';
  if (path.startsWith('/app/contractor/scopelock')) return 'contractorScopeLock';
  if (path.startsWith('/app/contractor/profitguard')) return 'contractorProfitGuard';
  if (path.startsWith('/app/contractor/leads')) return 'contractorLeadConnect';
  if (path.startsWith('/app/contractor/voice')) return 'voiceOs';
  if (path.startsWith('/app/contractor/accounts')) return 'saturdayAccounts';
  if (path.includes('/intelligence')) return 'projectIntelligence';
  if (path.includes('/passport')) return 'buildingPassport';
  if (path.startsWith('/app/contractor/projects')) return 'contractorProjectDetail';
  if (path.startsWith('/app/customer')) return 'customerWorkspaces';
  if (
    path.startsWith('/app/worker') ||
    path.startsWith('/app/supervisor') ||
    path.startsWith('/app/supplier') ||
    path.startsWith('/app/accountant')
  ) {
    return 'roleWorkspaces';
  }
  if (path === '/app/admin') return 'founderCommandCentre';
  if (path === '/app/admin/security') return 'securitySettings';
  if (path === '/app/admin/system-status' || path === '/system-status') return 'systemStatus';
  return null;
}

/** Prefetches the lazy JS chunk for a route path cleanly once per session. */
export function prefetchRoute(to: string): void {
  if (typeof window === 'undefined') return;
  const key = resolveLoaderKeyForPath(to);
  if (key) {
    triggerLoader(key);
  }
}

/** Warms top sibling workspace chunks during idle time when Save-Data is not active. */
export function warmRoleRoutes(role: 'contractor' | 'customer'): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const nav = window.navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return () => undefined;

  const keys: readonly LoaderKey[] =
    role === 'contractor'
      ? [
          'contractorWorkspace',
          'contractorCustomers',
          'contractorTeam',
          'contractorQuotesContracts',
          'contractorExpensesPayments',
          'contractorLabour',
          'contractorProfitGuard',
        ]
      : ['customerWorkspaces', 'notifications', 'userProfileSettings'];

  const runWarm = () => {
    for (const key of keys) {
      triggerLoader(key);
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(runWarm, { timeout: 1500 });
    return () => window.cancelIdleCallback(id);
  }

  const timer = window.setTimeout(runWarm, 600);
  return () => window.clearTimeout(timer);
}
