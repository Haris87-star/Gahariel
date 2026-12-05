import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-8');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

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

test.describe('Phase 8 Site Intelligence, HiddenWorks & BuildingLife E2E', () => {
  test('Full E2E: Tasks -> DAG Cycle Rejection -> Inspections -> HiddenWorks -> Passport Grants/Revocation + Axe + Mobile', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const suffix = Date.now().toString().slice(-6);
    const contractorEmail = `cont.p8.${suffix}@example.com`;

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page: Page = await ctx.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (
          !txt.includes('401') &&
          !txt.includes('403') &&
          !txt.includes('404') &&
          !txt.includes('422')
        ) {
          consoleErrors.push(txt);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await attachVirtualAuthenticator(page);

    // 1. Register Contractor + Create Project
    await page.goto('/register');
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByLabel(/Full name/i).fill('Mahesh Contractor');
    await page.getByLabel(/Email address/i).fill(contractorEmail);
    await page.getByLabel(/Business name/i).fill('Nirmaan Builders');
    await page.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await page.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(page.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(page).toHaveURL(/\/app\/contractor/, { timeout: 25_000 });

    const csrfRes = await page.request.get('/api/v1/auth/me');
    const csrfJson = (await csrfRes.json()) as { data: { csrfToken: string } };
    await page.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': csrfJson.data.csrfToken },
      data: { confirmedByUser: true },
    });
    const pRes = await page.request.post('/api/v1/projects', {
      headers: { 'X-CSRF-Token': csrfJson.data.csrfToken },
      data: {
        code: `P8-${suffix}`,
        name: 'Indiranagar Residence',
        siteAddress: '100 Feet Road, Indiranagar',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status()).toBe(201);
    const projectId = ((await pRes.json()) as { data: { id: string } }).data.id;

    // 2. Open Site Intelligence
    await page.goto(`/app/contractor/projects/${projectId}/intelligence`);
    await expect(page.getByRole('button', { name: /What work can start\?/i })).toBeVisible({
      timeout: 15_000,
    });

    // Create Task 1 (Concealed + Inspection Required) & Task 2
    await page.getByLabel(/Task Title/i).fill('Concealed Electrical Conduit');
    await page.getByLabel(/Concealed Work/i).check();
    await page.getByLabel(/Requires Inspection Before Completion/i).check();
    await page.getByRole('button', { name: /Create Task/i }).click();
    await expect(page.getByText('Concealed Electrical Conduit').first()).toBeVisible({
      timeout: 10_000,
    });

    await page.getByLabel(/Task Title/i).fill('Wall Plastering');
    await page.getByLabel(/Concealed Work/i).uncheck();
    await page.getByLabel(/Requires Inspection Before Completion/i).uncheck();
    await page.getByRole('button', { name: /Create Task/i }).click();
    await expect(page.getByText('Wall Plastering').first()).toBeVisible({ timeout: 10_000 });

    // 3. Link Dependency (Concealed Electrical Conduit -> Wall Plastering) & test cycle rejection
    await page.getByRole('tab', { name: /Dependencies \(DAG\)/i }).click();
    await page.getByLabel(/Predecessor/i).selectOption({ label: 'Concealed Electrical Conduit' });
    await page.getByLabel(/Successor/i).selectOption({ label: 'Wall Plastering' });
    await page.getByRole('button', { name: /Link Dependency/i }).click();
    await expect(page.getByText(/→ \(FS\) →/i)).toBeVisible({ timeout: 10_000 });

    // Reverse dependency -> cycle rejected
    await page.getByLabel(/Predecessor/i).selectOption({ label: 'Wall Plastering' });
    await page.getByLabel(/Successor/i).selectOption({ label: 'Concealed Electrical Conduit' });
    await page.getByRole('button', { name: /Link Dependency/i }).click();
    await expect(page.getByText(/circular loop|cycle/i).first()).toBeVisible({ timeout: 10_000 });

    // 4. Filter Blocked Work
    await page.getByRole('button', { name: /What work is blocked\?/i }).click();
    await expect(page.getByText(/waiting for/i).first()).toBeVisible({ timeout: 10_000 });

    // 5. Record Passed Inspection & HiddenWork
    await page.getByRole('tab', { name: /Inspections & Overrides/i }).click();
    await page.getByLabel(/Inspection Notes/i).fill('Conduit pressure & saddle check passed');
    await page.getByRole('button', { name: /Save Inspection/i }).click();
    await expect(page.getByText('Conduit pressure & saddle check passed')).toBeVisible({
      timeout: 10_000,
    });

    await page.getByRole('tab', { name: /HiddenWorks Vault/i }).click();
    await page.getByLabel(/Zone \/ Room Label/i).fill('Master Bedroom East Wall');
    await page.getByRole('button', { name: /Save HiddenWork/i }).click();
    await expect(page.getByText('Master Bedroom East Wall')).toBeVisible({ timeout: 10_000 });

    // Desktop screenshot & Axe check on Intelligence page
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'intelligence-desktop-1440.png'),
      fullPage: true,
    });
    const axeIntel = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeIntel.violations).toEqual([]);

    // 6. Open BuildingLife Passport
    await page.goto(`/app/contractor/projects/${projectId}/passport`);
    await page.getByLabel(/Property Name/i).fill('Indiranagar Heritage Home');
    await page.getByLabel(/Property Address/i).fill('100 Feet Road, Indiranagar');
    await page.getByRole('button', { name: /Create Building Passport/i }).click();
    await expect(page.getByRole('heading', { name: 'Indiranagar Heritage Home' })).toBeVisible({
      timeout: 10_000,
    });

    // Add Entry, Warranty, Issue Grant & QR, Revoke Grant, Complete Handover
    await page.getByLabel(/Title/i).fill('East Wall Conduit Map');
    await page.getByLabel(/Description/i).fill('Concealed 25mm FRLS conduit documented');
    await page.getByRole('button', { name: /Add Entry/i }).click();
    await expect(page.getByText('East Wall Conduit Map')).toBeVisible({ timeout: 10_000 });

    await page.getByLabel(/Product \/ System/i).fill('Solar Heater 300L');
    await page.getByRole('button', { name: /Add Warranty/i }).click();
    await expect(page.getByText('Solar Heater 300L')).toBeVisible({ timeout: 10_000 });

    await page.getByLabel(/Recipient Email/i).fill('owner@example.com');
    await page.getByRole('button', { name: /Issue Grant & QR/i }).click();
    await expect(page.getByRole('img', { name: /Passport Access Grant QR/i })).toBeVisible({
      timeout: 10_000,
    });

    await page
      .getByRole('button', { name: /Revoke/i })
      .first()
      .click();
    await expect(page.getByText(/Revoked /i).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: /Mark Ready/i }).click();
    await expect(page.getByText('ready', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Complete Handover/i }).click();
    await expect(page.getByText('transferred', { exact: true }).first()).toBeVisible({
      timeout: 10_000,
    });

    const axePassport = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axePassport.violations).toEqual([]);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'passport-desktop-1440.png'),
      fullPage: true,
    });

    // Mobile viewports verification
    for (const [w, h] of [
      [320, 720],
      [360, 800],
      [390, 844],
      [430, 932],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `passport-mobile-${w}.png`),
        fullPage: false,
      });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(overflow).toBe(false);
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    await ctx.close();
  });
});
