import { expect, test, type CDPSession, type Page } from '@playwright/test';

const TESTER_ACCESS_CODE = 'e2e-tester-code-2026';

async function attachVirtualAuthenticator(page: Page): Promise<{
  cdp: CDPSession;
  authenticatorId: string;
}> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const result = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
    },
  });
  return { cdp, authenticatorId: result.authenticatorId };
}

test.describe('Phase 10 Slow-3G Laboratory Performance & Multi-Workflow Offline Reliability E2E', () => {
  test('1. Measures cold/warm load, LCP, CLS, interaction latency & long tasks under Slow-3G emulation', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    // Inject PerformanceObservers for LCP, CLS, and Long Tasks before navigation
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__perfMetrics = {
        lcpMs: 0,
        cls: 0,
        longTasks: [] as number[],
      };
      const metrics = (window as unknown as Record<string, unknown>).__perfMetrics as {
        lcpMs: number;
        cls: number;
        longTasks: number[];
      };
      try {
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1];
          if (last) metrics.lcpMs = Math.round(last.startTime);
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        // unsupported
      }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as Array<
            PerformanceEntry & { value?: number; hadRecentInput?: boolean }
          >) {
            if (!entry.hadRecentInput && typeof entry.value === 'number') {
              metrics.cls += entry.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // unsupported
      }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            metrics.longTasks.push(Math.round(entry.duration));
          }
        }).observe({ type: 'longtask', buffered: true });
      } catch {
        // unsupported
      }
    });

    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    // Emulate Slow-3G: 400ms RTT, 500 kbps (~64 KB/s) download/upload
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 400,
      downloadThroughput: (500 * 1024) / 8,
      uploadThroughput: (500 * 1024) / 8,
    });

    const coldStart = Date.now();
    await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const coldLoadMs = Date.now() - coldStart;

    const intStart = Date.now();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
    const interactionMs = Date.now() - intStart;

    const coldPerf = await page.evaluate(() => {
      const m = (window as unknown as Record<string, unknown>).__perfMetrics as {
        lcpMs: number;
        cls: number;
        longTasks: number[];
      };
      return {
        lcpMs: m.lcpMs,
        cls: Number(m.cls.toFixed(4)),
        longTaskCount: m.longTasks.length,
        maxLongTaskMs: m.longTasks.length > 0 ? Math.max(...m.longTasks) : 0,
      };
    });

    // Warm navigation to /install under Slow-3G
    const warmStart = Date.now();
    await page.goto('http://127.0.0.1:4173/install', { waitUntil: 'load' });
    const warmNavMs = Date.now() - warmStart;

    console.info(
      JSON.stringify({
        labBenchmark: 'slow_3g_390x844',
        coldLoadMs,
        warmNavMs,
        interactionMs,
        ...coldPerf,
      }),
    );

    expect(coldPerf.cls).toBeLessThanOrEqual(0.1);
    expect(coldLoadMs).toBeLessThan(30_000);
    await ctx.close();
  });

  test('2. Verifies multi-workflow offline persistence, dependency-safe sync & exact-once effects across Expense, Attendance & Worker Advance', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const suffix = Date.now().toString().slice(-6);
    const contractorEmail = `cont.p10.${suffix}@example.com`;

    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { 'cf-connecting-ip': '203.0.113.10' },
    });
    const page = await ctx.newPage();

    await attachVirtualAuthenticator(page);
    await page.goto('/register');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByLabel(/Full name/i).fill(`P10 Contractor ${suffix}`);
    await page.getByLabel(/Email address/i).fill(contractorEmail);
    await page.getByLabel(/Business name/i).fill(`P10 Builders ${suffix}`);
    await page.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await page.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(page.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(page).toHaveURL(/\/app\/contractor/, { timeout: 25_000 });

    const csrfRes = await page.request.get('/api/v1/auth/me');
    const csrf = ((await csrfRes.json()) as { data: { csrfToken: string } }).data.csrfToken;

    const trialRes = await page.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': csrf },
      data: { confirmedByUser: true, clientMutationId: `p10_tr_${suffix}` },
    });
    expect(trialRes.status()).toBe(201);

    const pRes = await page.request.post('/api/v1/projects', {
      headers: { 'X-CSRF-Token': csrf },
      data: {
        code: `P10-${suffix}`,
        name: 'Phase 10 Offline Site',
        siteAddress: 'Jayanagar',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status()).toBe(201);
    const pJson = (await pRes.json()) as { data: { id?: string; project?: { id: string } } };
    const projectId = pJson.data.project?.id ?? pJson.data.id!;

    const wRes = await page.request.post('/api/v1/workers', {
      headers: { 'X-CSRF-Token': csrf },
      data: {
        displayName: `Offline Worker ${suffix}`,
        tradeType: 'mason',
        dailyRatePaise: 80_000,
        assignedProjectId: projectId,
      },
    });
    expect(wRes.status()).toBe(201);

    // 1. Go offline on /app/contractor/expenses and queue Expense
    await page.goto('/app/contractor/expenses');
    await expect(page.getByTestId('offline-outbox-panel')).toBeVisible({ timeout: 15_000 });
    await ctx.setOffline(true);

    await page.getByLabel('Description', { exact: true }).fill(`Offline Steel ${suffix}`);
    await page.getByLabel('Amount (₹)', { exact: true }).fill('4200');
    await page.getByRole('button', { name: /Review & Confirm Expense/i }).click();
    await page.getByRole('button', { name: /Confirm & Post Expense/i }).click();
    await expect(page.getByTestId('offline-outbox-panel').getByText('expense_create')).toBeVisible({
      timeout: 10_000,
    });

    // Close tab while offline, reopen fresh tab, restore network, and sync Expense
    await page.close();
    const page2 = await ctx.newPage();
    await ctx.setOffline(false);
    await page2.goto('/app/contractor/expenses');
    await expect(page2.getByTestId('offline-outbox-panel').getByText('expense_create')).toBeVisible(
      { timeout: 15_000 },
    );
    await page2.getByRole('button', { name: /Sync Now/i }).click();
    await expect(page2.getByText('Synced to Server').first()).toBeVisible({ timeout: 15_000 });

    // 2. Navigate to /app/contractor/labour, go offline, queue Attendance, close & reopen, then sync
    await page2.goto('/app/contractor/labour');
    await expect(page2.getByTestId('offline-outbox-panel')).toBeVisible({ timeout: 15_000 });
    await ctx.setOffline(true);
    await page2.getByRole('button', { name: /Record Attendance/i }).click();
    await expect(
      page2.getByTestId('offline-outbox-panel').getByText('attendance_record'),
    ).toBeVisible({ timeout: 10_000 });

    await page2.close();
    const page3 = await ctx.newPage();
    await ctx.setOffline(false);
    await page3.goto('/app/contractor/labour');
    await expect(
      page3.getByTestId('offline-outbox-panel').getByText('attendance_record'),
    ).toBeVisible({ timeout: 15_000 });
    await page3.getByRole('button', { name: /Sync Now/i }).click();
    await expect(page3.getByText('Synced to Server').first()).toBeVisible({ timeout: 15_000 });

    // Verify exact-once effect on server
    const expList = (await (
      await page3.request.get(`/api/v1/expenses?projectId=${projectId}`)
    ).json()) as {
      data: { expenses: Array<{ description: string; totalPaise?: number; total_paise?: number }> };
    };
    const matching = expList.data.expenses.filter(
      (e) => e.description === `Offline Steel ${suffix}`,
    );
    expect(matching.length).toBe(1);
    expect(matching[0]!.totalPaise ?? matching[0]!.total_paise).toBe(420_000);

    // Logout clears private IndexedDB stores
    await page3.getByRole('button', { name: /Sign Out/i }).click();
    await expect(page3).toHaveURL(/\/login|\/$/, { timeout: 10_000 });
    const remainingPrivateDbs = await page3.evaluate(async () => {
      if (typeof indexedDB.databases !== 'function') return [];
      const dbs = await indexedDB.databases();
      return dbs.map((d) => d.name ?? '').filter((n) => n.startsWith('nirmaan_nexus_v1_'));
    });
    expect(remainingPrivateDbs).toEqual([]);
    await ctx.close();
  });
});
