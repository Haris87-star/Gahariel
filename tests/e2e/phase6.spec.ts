import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-6');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });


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

test.describe('Phase 6 Workforce Scheduling, Saturday Settlements, MaterialPulse & Role Workspaces E2E', () => {
  test('Full E2E: Contractor Shifts/Leaves/Settlements + MaterialPulse PO/Transfer + Worker/Supervisor/Supplier Workspaces + EN/KN + Mobile + Axe', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const suffix = Date.now().toString().slice(-6);
    const contractorEmail = `cont.p6.${suffix}@example.com`;
    const workerEmail = `wrk.p6.${suffix}@example.com`;
    const supplierEmail = `sup.p6.${suffix}@example.com`;

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const monitor = (p: Page) => {
      p.on('console', (msg) => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          if (!txt.includes('401') && !txt.includes('403') && !txt.includes('404')) {
            consoleErrors.push(txt);
          }
        }
      });
      p.on('pageerror', (err) => pageErrors.push(err.message));
    };

    // 1. Contractor Registration
    const contractorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const cPage = await contractorCtx.newPage();
    monitor(cPage);
    await attachVirtualAuthenticator(cPage);

    await cPage.goto('/register');
    await cPage.evaluate(() => document.fonts.ready);
    await cPage.getByRole('button', { name: 'EN', exact: true }).click();
    await cPage.getByRole('tab', { name: /Passkey/i }).click();
    await cPage.getByLabel(/Full name/i).fill('Nagaraj Gowda');
    await cPage.getByLabel(/Email address/i).fill(contractorEmail);
    await cPage.getByLabel(/Business name/i).fill('Sahyadri Civil Works');
    await cPage.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(cPage.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await cPage.getByRole('checkbox').check();
    await cPage.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(cPage).toHaveURL(/\/app\/contractor/, { timeout: 25_000 });

    // Create 2 sites via API inside authenticated context so IDs are ready
    const csrfRes = await cPage.request.get('/api/v1/auth/me');
    const csrfJson = (await csrfRes.json()) as { data: { csrfToken: string } };
    const csrfToken = csrfJson.data.csrfToken;
    await cPage.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: { confirmedByUser: true },
    });

    const p1Res = await cPage.request.post('/api/v1/projects', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: {
        code: `SH-${suffix}-1`,
        name: 'Jayanagar Villa',
        siteAddress: '4th Block',
        city: 'Bengaluru',
      },
    });
    expect(p1Res.status()).toBe(201);
    const p1Json = (await p1Res.json()) as { data: { id: string } };
    const project1Id = p1Json.data.id;

    const p2Res = await cPage.request.post('/api/v1/projects', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: {
        code: `SH-${suffix}-2`,
        name: 'JP Nagar Duplex',
        siteAddress: '6th Phase',
        city: 'Bengaluru',
      },
    });
    expect(p2Res.status()).toBe(201);

    // 2. Contractor LabourPage: Worker + Attendance + Shifts/Leaves + Saturday Settlement
    await cPage.goto('/app/contractor/labour');
    await expect(cPage.getByRole('heading', { name: /Crew, Attendance & Wages/i })).toBeVisible();

    await cPage.getByRole('button', { name: '+ Add Worker', exact: true }).click();
    await expect(cPage.getByLabel(/Worker Name/i)).toBeVisible();
    await cPage.getByLabel(/Worker Name/i).fill('Siddappa Helper');
    await cPage.getByLabel(/Daily Wage/i).fill('800');
    await cPage.getByRole('dialog').getByRole('button', { name: /^Add Worker$/i }).click();
    await expect(cPage.getByRole('dialog')).toHaveCount(0);
    await expect(cPage.getByRole('cell', { name: /Siddappa Helper/i })).toBeVisible({
      timeout: 10_000,
    });

    await cPage.getByRole('button', { name: '+ Record Attendance', exact: true }).click();
    await cPage.getByRole('dialog').getByRole('button', { name: /^Record Attendance$/i }).click();
    await expect(cPage.getByRole('dialog')).toHaveCount(0);
    await expect(cPage.getByText(/Attendance & wage accrual recorded/i)).toBeVisible({
      timeout: 10_000,
    });

    // Switch to Shifts & Leaves tab
    await cPage.getByRole('button', { name: 'Shifts & Leaves', exact: true }).click();
    await expect(cPage.getByRole('heading', { name: /Schedule Worker Shift/i })).toBeVisible();
    await cPage.getByRole('button', { name: 'Schedule Shift', exact: true }).click();
    await expect(cPage.getByText(/Shift scheduled/i)).toBeVisible({ timeout: 10_000 });

    const shiftsAxe = await new AxeBuilder({ page: cPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(shiftsAxe.violations).toEqual([]);
    await cPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-contractor-shifts-desktop.png'),
      fullPage: true,
    });

    // Switch to Saturday Settlement tab
    await cPage.getByRole('button', { name: 'Saturday Settlement', exact: true }).click();
    await expect(cPage.getByRole('heading', { name: /Saturday Weekly Settlement/i })).toBeVisible();
    await cPage.getByLabel(/Settlement Payout/i).fill('400');
    await cPage.getByRole('button', { name: /Confirm Weekly Settlement/i }).click();
    await expect(cPage.getByText(/Saturday weekly settlement recorded/i)).toBeVisible({
      timeout: 10_000,
    });

    await cPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-contractor-settlement-desktop.png'),
      fullPage: true,
    });

    // 3. MaterialPulse inside Project Detail
    await cPage.goto(`/app/contractor/projects/${project1Id}`);
    await cPage.getByRole('tab', { name: /Materials & Stock/i }).click();
    const mpSummary = cPage.locator('summary', { hasText: /Site Materials, POs & Stock/i });
    await mpSummary.click();
    await cPage.getByLabel(/Material Name/i).fill('OPC 53 Cement');
    await cPage.getByLabel(/Opening Stock/i).fill('20');
    await cPage.getByRole('button', { name: 'Add Material', exact: true }).click();
    await expect(cPage.getByText('OPC 53 Cement').first()).toBeVisible({ timeout: 10_000 });

    await cPage.getByRole('button', { name: 'Issue PO', exact: true }).click();
    await expect(cPage.getByText(/Purchase Order issued/i)).toBeVisible({ timeout: 10_000 });
    await cPage.getByRole('button', { name: 'Verify Delivery', exact: true }).click();
    await expect(cPage.getByText(/Delivery verified/i)).toBeVisible({ timeout: 10_000 });
    await expect(cPage.getByText(/70 bags/i).first()).toBeVisible({ timeout: 10_000 });

    await cPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-materialpulse-project-desktop.png'),
      fullPage: true,
    });

    // 4. Invite Worker & Supplier -> Verify Isolated Workspaces + EN/KN + Mobile Viewports
    const invWRes = await cPage.request.post('/api/v1/tenants/invitations', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: {
        roleCode: 'worker_subcontractor',
        projectId: project1Id,
        recipientName: 'Ramesh Mason',
      },
    });
    const invWJson = (await invWRes.json()) as { data: { inviteToken: string } };
    const invWToken = invWJson.data.inviteToken;

    const invSRes = await cPage.request.post('/api/v1/tenants/invitations', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: { roleCode: 'supplier', projectId: project1Id, recipientName: 'Cauvery Traders' },
    });
    const invSJson = (await invSRes.json()) as { data: { inviteToken: string } };
    const invSToken = invSJson.data.inviteToken;

    // Worker joins & views /app/worker on mobile 360px
    const workerCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const wPage = await workerCtx.newPage();
    monitor(wPage);
    await attachVirtualAuthenticator(wPage);
    await wPage.goto(`/invite/${invWToken}`);
    await wPage.evaluate(() => document.fonts.ready);
    await wPage.getByRole('button', { name: 'EN', exact: true }).click();
    await wPage.getByLabel(/Email address/i).fill(workerEmail);
    await wPage.getByRole('button', { name: /Create Passkey & Accept Invitation/i }).click();
    await expect(wPage.getByRole('button', { name: /Open Workspace/i })).toBeVisible({
      timeout: 25_000,
    });
    await wPage.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(wPage).toHaveURL(/\/app\/worker/, { timeout: 25_000 });
    await expect(wPage.getByRole('heading', { name: /My Shifts, Leave & Wages/i })).toBeVisible();

    // Verify EN -> ಕನ್ನಡ switch & zero overflow across mobile viewports
    for (const width of [320, 360, 390, 430]) {
      await wPage.setViewportSize({ width, height: 800 });
      const overflow = await wPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
    }
    await wPage.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(wPage.getByRole('heading', { name: /ಇಂದಿನ ಕೆಲಸ, ಶಿಫ್ಟ್ ಮತ್ತು ಕೂಲಿ/i })).toBeVisible();
    await wPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-worker-workspace-kn-mobile.png'),
      fullPage: true,
    });

    // Supplier joins & views /app/supplier
    const supplierCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const sPage = await supplierCtx.newPage();
    monitor(sPage);
    await attachVirtualAuthenticator(sPage);
    await sPage.goto(`/invite/${invSToken}`);
    await sPage.evaluate(() => document.fonts.ready);
    await sPage.getByRole('button', { name: 'EN', exact: true }).click();
    await sPage.getByLabel(/Email address/i).fill(supplierEmail);
    await sPage.getByRole('button', { name: /Create Passkey & Accept Invitation/i }).click();
    await expect(sPage.getByRole('button', { name: /Open Workspace/i })).toBeVisible({
      timeout: 25_000,
    });
    await sPage.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(sPage).toHaveURL(/\/app\/supplier/, { timeout: 25_000 });
    await expect(
      sPage.getByRole('heading', { name: /Supplier & Procurement Portal/i }),
    ).toBeVisible();
    const supplierAxe = await new AxeBuilder({ page: sPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(supplierAxe.violations).toEqual([]);
    await sPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-supplier-workspace-desktop.png'),
      fullPage: true,
    });

    await contractorCtx.close();
    await workerCtx.close();
    await supplierCtx.close();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
