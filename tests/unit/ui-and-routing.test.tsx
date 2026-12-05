import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { domAnimation, LazyMotion } from 'motion/react';
import {
  AppShell,
  Button,
  ConfirmationControls,
  ContrastToggle,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  InputField,
  LanguageSelector,
  LoadingState,
  MoneyAmount,
  GaharielMonogram,
  GaharielWordmark,
  ProgressIndicator,
  SelectField,
  StatusIndicator,
  ToastProvider,
  VoiceControlButton,
} from '@gahariel/ui';
import { PreferencesProvider } from '../../apps/web/src/state/PreferencesContext.js';
import { AuthProvider } from '../../apps/web/src/state/AuthContext.js';
import { humanizeRole, humanizeStatus } from '../../apps/web/src/i18n/statusLabels.js';
import { buildQrMatrix } from '../../apps/web/src/lib/qrSvg.js';
import PublicLandingPage from '../../apps/web/src/routes/PublicLandingPage.js';
import ContractorShell from '../../apps/web/src/routes/shells/ContractorShell.js';
import * as devMode from '../../apps/web/src/config/devMode.js';

describe('Design System Primitives, Routing, i18n, and Production Preview Boundary', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-contrast');
    document.documentElement.lang = 'kn';
    vi.restoreAllMocks();
  });

  it('renders design system primitives with accessible roles and INR formatting', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <LazyMotion features={domAnimation}>
        <ToastProvider>
          <GaharielMonogram />
          <GaharielWordmark showTagline />
          <Button>Save Entry</Button>
          <InputField label="Site Name" placeholder="Bengaluru" />
          <SelectField
            label="Trade"
            options={[{ value: 'mason', label: 'Mason' }]}
            defaultValue="mason"
          />
          <StatusIndicator tone="verified" label="Synced" />
          <ProgressIndicator label="Slab Progress" value={60} />
          <MoneyAmount paise={350_000} />
          <DataTable<{ name: string }>
            caption="Test"
            columns={[{ key: 'name', header: 'Item', render: (r) => r.name }]}
            rows={[{ name: 'Cement' }]}
            rowKey={(r) => r.name}
            emptyLabel="Empty"
          />
          <EmptyState title="Nothing Yet" description="Add item" />
          <LoadingState label="Loading..." />
          <ErrorState title="Error" description="Try again" />
          <VoiceControlButton
            label="Speak"
            hint="Kannada"
            statusTag="Planned"
            onPress={() => undefined}
          />
          <ConfirmationControls
            confirmLabel="Save"
            cancelLabel="Cancel"
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
          <Dialog open={false} onClose={() => undefined} title="Modal" closeLabel="Close">
            Body
          </Dialog>
        </ToastProvider>
      </LazyMotion>,
    );

    expect(screen.getByText('₹3,500')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Slab Progress' })).toHaveAttribute(
      'aria-valuenow',
      '60',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('switches between Kannada and English and persists high-contrast mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          request_id: 'req_test',
          data: {
            authenticated: false,
            user: null,
            csrfToken: null,
            session: null,
            activeMembership: null,
            memberships: [],
            registrationMode: 'restricted',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <LazyMotion features={domAnimation}>
        <PreferencesProvider>
          <AuthProvider>
            <ToastProvider>
              <MemoryRouter initialEntries={['/']}>
                <Routes>
                  <Route path="/" element={<PublicLandingPage />} />
                </Routes>
              </MemoryRouter>
            </ToastProvider>
          </AuthProvider>
        </PreferencesProvider>
      </LazyMotion>,
    );

    // Defaults to Kannada-first
    expect(document.documentElement.lang).toBe('kn');
    expect(screen.getByRole('button', { name: 'ಕನ್ನಡ' })).toHaveAttribute('aria-pressed', 'true');

    // Switch to English
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en');
    });
    expect(window.localStorage.getItem('nn_locale')).toBe('en');
    expect(
      screen.getByRole('heading', {
        name: /Architectural discipline for every site, worker, and rupee/i,
      }),
    ).toBeInTheDocument();

    // Toggle High-Contrast Mode
    fireEvent.click(screen.getByRole('button', { name: /High Contrast/i }));
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-contrast')).toBe('high');
    });
    expect(window.localStorage.getItem('nn_contrast')).toBe('high');
  });

  it('renders LanguageSelector and ContrastToggle cleanly in isolation', () => {
    const onLocale = vi.fn();
    const onContrast = vi.fn();
    render(
      <>
        <LanguageSelector locale="en" onChange={onLocale} label="Language" />
        <ContrastToggle
          contrast="standard"
          onToggle={onContrast}
          label="High Contrast"
          activeLabel="High Contrast On"
        />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ಕನ್ನಡ' }));
    expect(onLocale).toHaveBeenCalledWith('kn');
    fireEvent.click(screen.getByRole('button', { name: 'High Contrast' }));
    expect(onContrast).toHaveBeenCalledTimes(1);
  });

  it('excludes development-only role switching when isDevPreviewsEnabled() is false (production)', () => {
    vi.spyOn(devMode, 'isDevPreviewsEnabled').mockReturnValue(false);

    render(
      <LazyMotion features={domAnimation}>
        <PreferencesProvider>
          <AuthProvider>
            <ToastProvider>
              <MemoryRouter initialEntries={['/preview/contractor']}>
                <Routes>
                  <Route path="/preview/contractor" element={<ContractorShell />} />
                  <Route path="/" element={<PublicLandingPage />} />
                </Routes>
              </MemoryRouter>
            </ToastProvider>
          </AuthProvider>
        </PreferencesProvider>
      </LazyMotion>,
    );

    expect(screen.queryByLabelText(/Dev Role Shell|Switch preview role/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Sign-In Required|Authentication Required|ಸೈನ್ ಇನ್ ಅಗತ್ಯವಿದೆ/i),
    ).toBeInTheDocument();
  });

  it('maps raw workflow enums and role codes to natural human English & Kannada copy', () => {
    expect(humanizeStatus('contractor_approved', 'en').label).toBe('Awaiting customer approval');
    expect(humanizeStatus('implemented', 'en').label).toBe('Work change completed');
    expect(humanizeStatus('contractor_approved', 'kn').label).toBe('ಮನೆ ಮಾಲೀಕರ ಒಪ್ಪಿಗೆಗೆ ಬಾಕಿ');
    expect(humanizeRole('customer', 'en')).toBe('Homeowner');
    expect(humanizeRole('customer', 'kn')).toBe('ಮನೆ ಮಾಲೀಕ');
  });

  it('builds valid square QR matrices with standard finder patterns for public profile URLs', () => {
    const qr = buildQrMatrix(
      'https://nirmaan-nexus-staging.nirmaan-api.workers.dev/b/kaveri-builders',
    );
    expect(qr.size).toBeGreaterThanOrEqual(21);
    expect(qr.modules).toHaveLength(qr.size);
    expect(qr.modules[0]).toHaveLength(qr.size);
    // Top-left, top-right, bottom-left 7x7 finder outer corners & center must be dark
    expect(qr.modules[0]![0]).toBe(true);
    expect(qr.modules[3]![3]).toBe(true);
    expect(qr.modules[0]![qr.size - 1]).toBe(true);
    expect(qr.modules[qr.size - 1]![0]).toBe(true);
  });

  it('highlights exactly one founder destination (Command Centre, Workspaces, Security) with aria-current="page" on mobile and desktop', () => {
    const founderNav = [
      { to: '/app/admin', label: 'Command Centre', icon: <span>A</span>, end: true },
      { to: '/app?manage=1', label: 'Workspaces', icon: <span>W</span>, end: true },
      { to: '/app/security', label: 'Security', icon: <span>S</span>, end: true },
    ];

    const assertActiveRoute = (initialEntry: string, expectedActiveLabel: string) => {
      const { unmount } = render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <AppShell
            skipToContentLabel="Skip"
            roleLabel="Founder Governance"
            navItems={founderNav}
            navAriaLabel="Workspace navigation"
          >
            <div>Body</div>
          </AppShell>
        </MemoryRouter>,
      );

      // Both DesktopSidebar and MobileBottomNav render 1 link per destination -> 2 links per label
      const activeLinks = screen
        .getAllByRole('link')
        .filter((el) => el.getAttribute('aria-current') === 'page');
      expect(activeLinks).toHaveLength(2);
      expect(activeLinks.every((el) => el.textContent?.includes(expectedActiveLabel))).toBe(true);

      const mobileNav = screen.getByTestId('mobile-bottom-nav');
      const mobileActive = Array.from(mobileNav.querySelectorAll('a')).filter(
        (el) => el.getAttribute('aria-current') === 'page',
      );
      expect(mobileActive).toHaveLength(1);
      expect(mobileActive[0]?.textContent).toContain(expectedActiveLabel);
      unmount();
    };

    assertActiveRoute('/app/admin', 'Command Centre');
    assertActiveRoute('/app?manage=1', 'Workspaces');
    assertActiveRoute('/app/security', 'Security');
  });
});
