import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-9');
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

test.describe('Phase 9 Commercial Entitlements, PWA Install Guide, Privacy Hub & Anti-Cloning E2E', () => {
  test('Public /install EN/KN QR guide + CommercialPrivacyHub trial activation, export & Axe', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const suffix = Date.now().toString().slice(-6);
    const contractorEmail = `cont.p9.${suffix}@example.com`;
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('401') && !txt.includes('403') && !txt.includes('404')) {
          consoleErrors.push(txt);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Public /install guide + QR + EN/KN + Axe + Mobile
    await page.goto('/install');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole('img', { name: /QR/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: /Gahariel Android App Download/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(page.getByRole('heading', { name: /ಗಹಾರಿಯೆಲ್ ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್ ಡೌನ್‌ಲೋಡ್/i })).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();

    const axeInstall = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeInstall.violations).toEqual([]);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'install-desktop-1440.png'),
      fullPage: true,
    });

    // 2. Register Contractor & open /app/commercial-privacy
    await attachVirtualAuthenticator(page);
    await page.goto('/register');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByLabel(/Full name/i).fill('Mahesh Contractor P9');
    await page.getByLabel(/Email address/i).fill(contractorEmail);
    await page.getByLabel(/Business name/i).fill('Gahariel Builders P9');
    await page.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await page.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(page.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(page).toHaveURL(/\/app\/contractor/, { timeout: 25_000 });

    await page.goto('/app/commercial-privacy');
    await expect(page.getByRole('button', { name: /Activate 30-Day Free Trial/i })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: /Activate 30-Day Free Trial/i }).click();
    await expect(page.getByText('trial').first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: /Export My Data \(JSON\)/i }).click();
    await expect(page.getByText(contractorEmail).first()).toBeVisible({ timeout: 10_000 });

    const axeHub = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeHub.violations).toEqual([]);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'commercial-privacy-desktop-1440.png'),
      fullPage: true,
    });

    for (const [w, h] of [
      [320, 720],
      [360, 800],
      [390, 844],
      [430, 932],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(overflow).toBe(false);
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'commercial-privacy-mobile-360.png'),
      fullPage: false,
    });

    // 3. Visit /app/exports (Gahariel Data Freedom — Document & Export Centre)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/exports');
    await expect(page.getByRole('heading', { name: /Gahariel Data Freedom/i })).toBeVisible({
      timeout: 15_000,
    });
    const axeExports = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeExports.violations).toEqual([]);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'exports-desktop-1440.png'),
      fullPage: true,
    });

    // 4. Real Offline Operation: create offline expense -> close & reopen page -> restore network -> sync -> verify DB & logout wipe
    const csrfRes = await page.request.get('/api/v1/auth/me');
    const csrfToken = ((await csrfRes.json()) as { data: { csrfToken: string } }).data.csrfToken;
    const pRes = await page.request.post('/api/v1/projects', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: {
        code: 'P9-OFF-1',
        name: 'Offline Test Site',
        siteAddress: 'MG Road',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status()).toBe(201);

    await page.goto('/app/contractor/expenses');
    await expect(page.getByTestId('offline-outbox-panel')).toBeVisible({ timeout: 15_000 });

    await ctx.setOffline(true);
    await page.getByLabel('Description', { exact: true }).fill('Offline Cement 50 bags');
    await page.getByLabel('Amount (₹)', { exact: true }).fill('2500');
    await page.getByRole('button', { name: /Review & Confirm Expense/i }).click();
    await page.getByRole('button', { name: /Confirm & Post Expense/i }).click();
    await expect(page.getByTestId('offline-outbox-panel').getByText('expense_create')).toBeVisible({
      timeout: 10_000,
    });

    // Close page and reopen in a fresh tab, then restore network and sync
    await page.close();
    const page2 = await ctx.newPage();
    await ctx.setOffline(false);
    await page2.goto('/app/contractor/expenses');
    await expect(page2.getByTestId('offline-outbox-panel').getByText('expense_create')).toBeVisible(
      {
        timeout: 15_000,
      },
    );

    await page2.getByRole('button', { name: /Sync Now/i }).click();
    await expect(page2.getByText('Synced to Server')).toBeVisible({ timeout: 15_000 });
    await page2.reload();
    await expect(page2.getByText('Offline Cement 50 bags').first()).toBeVisible({
      timeout: 15_000,
    });

    // Logout clears private IndexedDB stores
    await page2.getByRole('button', { name: /Sign Out/i }).click();
    await expect(page2).toHaveURL(/\/login|\/$/, { timeout: 10_000 });
    const remainingPrivateDbs = await page2.evaluate(async () => {
      if (typeof indexedDB.databases !== 'function') return [];
      const dbs = await indexedDB.databases();
      return dbs.map((d) => d.name ?? '').filter((n) => n.startsWith('nirmaan_nexus_v1_'));
    });
    expect(remainingPrivateDbs).toEqual([]);

    expect(consoleErrors.filter((e) => !e.includes('ERR_INTERNET_DISCONNECTED'))).toEqual([]);
    expect(pageErrors).toEqual([]);
    await ctx.close();
  });
});
