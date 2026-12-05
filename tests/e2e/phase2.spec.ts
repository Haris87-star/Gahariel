import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-2');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const FOUNDER_BOOTSTRAP_TOKEN = 'e2e-founder-bootstrap-token-2026';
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

test.describe('Nirmaan Nexus Phase 2 WebAuthn, RBAC, Workspaces & Visual Audit', () => {
  test('full Founder bootstrap -> Contractor -> Invite Customer -> Recovery E2E with 11 visual audit screenshots', async ({
    browser,
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const attachErrorListeners = (targetPage: Page) => {
      targetPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          // Playwright virtual-auth tests log 401/403 network responses only on explicit negative assertions; filter non-fatal fetch error noise if expected
          consoleErrors.push(text);
        }
      });
      targetPage.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });
    };

    attachErrorListeners(page);

    // 1. Desktop Landing & Login Screen (English + Mobile check)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('link', { name: /Create Account/i })).toBeVisible();
    // Marketing landing page must not display technical jargon or raw DB enum identifiers
    const landingText = await page.locator('main').innerText();
    expect(landingText).not.toMatch(/contractor_approved|implemented|P0|P1|P2|\bDTO\b/);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-landing-desktop.png'),
      fullPage: true,
    });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /Sign in with Passkey/i })).toBeVisible();
    const loginOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(loginOverflow).toBe(false);
    const loginAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(loginAxe.violations).toEqual([]);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-login-mobile.png'),
      fullPage: true,
    });

    // 2. Founder One-Time Provisioning via WebAuthn Passkey
    const founderContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const founderPage = await founderContext.newPage();
    attachErrorListeners(founderPage);
    await attachVirtualAuthenticator(founderPage);

    await founderPage.goto('/founder-setup');
    await founderPage.evaluate(() => document.fonts.ready);
    await founderPage.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(
      founderPage.getByRole('button', { name: /Enroll Founder Passkey/i }),
    ).toBeVisible();
    await founderPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-founder-setup.png'),
      fullPage: true,
    });

    await founderPage.getByLabel('Founder Bootstrap Token').fill(FOUNDER_BOOTSTRAP_TOKEN);
    await founderPage.getByLabel('Founder Email').fill('founder@nirmaannexus.example');
    await founderPage.getByLabel('Display Name').fill('Harish Founder');
    await founderPage.getByRole('button', { name: /Enroll Founder Passkey/i }).click();

    await expect(founderPage.getByText(/Founder account provisioned/i)).toBeVisible();
    await founderPage.getByRole('checkbox').check();
    await founderPage.getByRole('button', { name: /Open Founder Command Centre/i }).click();

    await expect(founderPage).toHaveURL(/\/app\/admin$/);
    await expect(
      founderPage.getByRole('heading', { name: /Founder Command Centre/i }),
    ).toBeVisible();
    await expect(founderPage.getByText(/FOUNDER_BOOTSTRAP_COMPLETED/)).toBeVisible();
    const adminAxe = await new AxeBuilder({ page: founderPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(adminAxe.violations).toEqual([]);
    await founderPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-founder-command-centre.png'),
      fullPage: true,
    });

    // Regression: Verify only one active destination is highlighted with aria-current="page" on desktop and mobile
    const desktopActiveAdmin = await founderPage
      .locator('aside nav a[aria-current="page"]')
      .allInnerTexts();
    expect(desktopActiveAdmin).toEqual(['Command Centre']);

    await founderPage.setViewportSize({ width: 360, height: 800 });
    const mobileActiveAdmin = await founderPage
      .locator('[data-testid="mobile-bottom-nav"] a[aria-current="page"]')
      .allInnerTexts();
    expect(mobileActiveAdmin).toEqual(['Command Centre']);

    await founderPage
      .locator('[data-testid="mobile-bottom-nav"] a', { hasText: 'Workspaces' })
      .click();
    await expect(
      founderPage.getByRole('heading', { name: /Construction Business Workspaces/i }),
    ).toBeVisible();
    const mobileActiveWorkspaces = await founderPage
      .locator('[data-testid="mobile-bottom-nav"] a[aria-current="page"]')
      .allInnerTexts();
    expect(mobileActiveWorkspaces).toEqual(['Businesses']);

    await founderPage
      .locator('[data-testid="mobile-bottom-nav"] a', { hasText: 'Security' })
      .click();
    await expect(
      founderPage.getByRole('heading', { name: /Passkeys & Recovery Security/i }),
    ).toBeVisible();
    const mobileActiveSecurity = await founderPage
      .locator('[data-testid="mobile-bottom-nav"] a[aria-current="page"]')
      .allInnerTexts();
    expect(mobileActiveSecurity).toEqual(['Security']);

    await founderPage.setViewportSize({ width: 1440, height: 900 });
    await founderPage.goto('/app/admin');

    // Verify Founder Sign Out wipes storage cleanly
    await founderPage.getByRole('button', { name: /Sign Out/i }).click();
    await expect(founderPage).toHaveURL(/\/login$/);
    const localKeys = await founderPage.evaluate(() => Object.keys(window.localStorage));
    expect(localKeys.some((k) => k.toLowerCase().includes('session'))).toBe(false);
    await founderContext.close();

    // 3. Contractor Self-Service Registration + Recovery Codes + Workspace
    const contractorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contractorPage = await contractorContext.newPage();
    attachErrorListeners(contractorPage);
    await attachVirtualAuthenticator(contractorPage);

    await contractorPage.goto('/register');
    await contractorPage.evaluate(() => document.fonts.ready);
    await contractorPage.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(
      contractorPage.getByRole('button', { name: /Create Account & Enroll Passkey/i }),
    ).toBeVisible();
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-register-desktop.png'),
      fullPage: true,
    });

    await contractorPage.getByLabel(/Full name/i).fill('Ramesh Gowda');
    await contractorPage.getByLabel(/Email address/i).fill('ramesh@kaveribuilders.example');
    await contractorPage.getByLabel(/Business name/i).fill('Kaveri Constructions');
    await contractorPage.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await contractorPage.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();

    // Capture one-time recovery codes before entering workspace
    await expect(
      contractorPage.getByRole('heading', { name: /Save Your Recovery Codes/i }),
    ).toBeVisible();
    const recoveryItems = await contractorPage
      .getByLabel('Recovery codes')
      .locator('li')
      .allInnerTexts();
    expect(recoveryItems).toHaveLength(8);
    const firstRecoveryCode = recoveryItems[0]!;

    await contractorPage.getByRole('checkbox').check();
    await contractorPage.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(contractorPage).toHaveURL(/\/app\/contractor$/);
    const meC = (await (await contractorPage.request.get('/api/v1/auth/me')).json()) as {
      data: { csrfToken: string };
    };
    await contractorPage.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': meC.data.csrfToken },
      data: { confirmedByUser: true },
    });

    // Non-admin contractor accessing /app/admin sees Access Restricted cleanly
    await contractorPage.goto('/app/admin');
    await expect(contractorPage.getByRole('heading', { name: /Access Restricted/i })).toBeVisible();
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-access-denied.png'),
      fullPage: true,
    });

    // Return to /app/contractor, create site & customer invitation
    await contractorPage.goto('/app/contractor');
    await contractorPage.getByLabel(/Site code/i).fill('BLR-01');
    await contractorPage.getByLabel(/Site name/i).fill('Indiranagar Residence');
    await contractorPage.getByLabel(/Estimated budget/i).fill('4500000');
    await contractorPage.getByLabel(/Site address/i).fill('12th Main, HAL 2nd Stage');
    await contractorPage.getByRole('button', { name: /Save Site/i }).click();

    await expect(contractorPage.getByRole('cell', { name: 'Indiranagar Residence' })).toBeVisible();
    await expect(contractorPage.getByText('₹45,00,000')).toBeVisible();
    await expect(contractorPage.getByText('Planning in progress')).toBeVisible();

    await contractorPage.locator('summary', { hasText: /Team & Homeowner Invitations/i }).click();
    await contractorPage.getByLabel(/Scope to site/i).selectOption({ index: 1 });
    await contractorPage.getByLabel(/Recipient name/i).fill('Suresh Homeowner');
    await contractorPage.getByRole('button', { name: /Generate Invitation Link/i }).click();
    const inviteUrlLocator = contractorPage.locator('p.break-all');
    await expect(inviteUrlLocator).toBeVisible();
    const inviteUrl = (await inviteUrlLocator.innerText()).trim();

    const contractorAxe = await new AxeBuilder({ page: contractorPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(contractorAxe.violations).toEqual([]);
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-contractor-workspace.png'),
      fullPage: true,
    });

    // Simplified Kannada High-Contrast Mobile View & Responsive Regression (320px, 360px, 390px, 430px)
    await contractorPage.goto('/app/contractor/simple');
    for (const vp of [
      { width: 320, height: 640 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
    ]) {
      await contractorPage.setViewportSize(vp);
      const overflow = await contractorPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Simplified mobile overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    await contractorPage.setViewportSize({ width: 390, height: 844 });
    // Verify compact header height and unobstructed scroll above fixed bottom navigation
    const headerBox = await contractorPage.locator('header').first().boundingBox();
    expect(headerBox).not.toBeNull();
    expect(headerBox!.height).toBeLessThanOrEqual(84);

    await contractorPage.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const navBox = await contractorPage.getByTestId('mobile-bottom-nav').boundingBox();
    const lastActionBox = await contractorPage.locator('main button').last().boundingBox();
    expect(navBox).not.toBeNull();
    expect(lastActionBox).not.toBeNull();
    expect(lastActionBox!.y + lastActionBox!.height).toBeLessThanOrEqual(navBox!.y + 2);

    await contractorPage.evaluate(() => window.scrollTo(0, 0));
    await contractorPage.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(
      contractorPage.getByRole('button', { name: 'ಮಾತನಾಡಿ', exact: true }).first(),
    ).toBeVisible();
    await expect(
      contractorPage.getByRole('button', { name: 'ಲೆಕ್ಕ ಕೇಳಿ', exact: true }).first(),
    ).toBeVisible();

    // Expand mobile preferences menu and enable High Contrast
    await contractorPage
      .getByRole('button', {
        name: /ಖಾತೆ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ ಮೆನು|ಸೆಟ್ಟಿಂಗ್ ಮತ್ತು ಮೆನು|Account & settings menu/i,
      })
      .click();
    await contractorPage.getByRole('button', { name: /ಹೆಚ್ಚು ಕಾಂಟ್ರಾಸ್ಟ್|High Contrast/i }).click();
    await expect(contractorPage.locator('html')).toHaveAttribute('data-contrast', 'high');
    // Close menu cleanly before taking simplified screenshot
    await contractorPage
      .getByRole('button', {
        name: /ಖಾತೆ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ ಮೆನು|ಸೆಟ್ಟಿಂಗ್ ಮತ್ತು ಮೆನು|Account & settings menu/i,
      })
      .click();
    const simpleAxe = await new AxeBuilder({ page: contractorPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(simpleAxe.violations).toEqual([]);
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '08-contractor-simple-kn-hc.png'),
      fullPage: true,
    });
    await contractorContext.close();

    // 4. Customer Accepts Invitation in Isolated Context (Privacy Redaction Verified)
    const customerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const customerPage = await customerContext.newPage();
    attachErrorListeners(customerPage);
    await attachVirtualAuthenticator(customerPage);

    await customerPage.goto(inviteUrl);
    await customerPage.evaluate(() => document.fonts.ready);
    await customerPage.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(customerPage.getByText('Kaveri Constructions')).toBeVisible();
    await customerPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '09-invite-accept-mobile.png'),
      fullPage: true,
    });

    await customerPage.getByLabel(/Email address/i).fill('suresh@homeowner.example');
    await customerPage.getByRole('button', { name: /Create Passkey & Accept Invitation/i }).click();
    await expect(customerPage.getByRole('button', { name: /Open Workspace/i })).toBeVisible();
    await customerPage.getByRole('button', { name: /Open Workspace/i }).click();

    await expect(customerPage).toHaveURL(/\/app\/customer$/);
    await expect(customerPage.getByText('Indiranagar Residence')).toBeVisible();
    // Privacy invariant & human language: no internal builder costs and no technical DTO jargon
    await expect(customerPage.getByText('45,00,000')).toHaveCount(0);
    const custBody = await customerPage.locator('main').innerText();
    expect(custBody).not.toMatch(/\bDTO\b|contractor_approved|implemented/);
    await customerPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '10-customer-workspace.png'),
      fullPage: true,
    });
    await customerContext.close();

    // 5. Account Recovery -> Replacement Passkey Enrollment -> Security Settings
    const recoveryContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const recoveryPage = await recoveryContext.newPage();
    attachErrorListeners(recoveryPage);
    await attachVirtualAuthenticator(recoveryPage);

    await recoveryPage.goto('/recover');
    await recoveryPage.evaluate(() => document.fonts.ready);
    await recoveryPage.getByRole('button', { name: 'EN', exact: true }).click();
    await recoveryPage.getByLabel(/Email address/i).fill('ramesh@kaveribuilders.example');
    await recoveryPage.getByLabel(/Single-use recovery code/i).fill(firstRecoveryCode);
    await recoveryPage.getByRole('button', { name: /Verify Recovery Code/i }).click();

    await expect(
      recoveryPage.getByRole('button', { name: /Enroll Replacement Passkey/i }),
    ).toBeVisible();
    await recoveryPage.getByRole('button', { name: /Enroll Replacement Passkey/i }).click();

    await expect(recoveryPage).toHaveURL(/\/app\/security$/);
    await expect(
      recoveryPage.getByRole('heading', { name: /Passkeys & Recovery Security/i }),
    ).toBeVisible();
    await expect(recoveryPage.getByText('Replacement Passkey', { exact: true })).toBeVisible();
    await expect(recoveryPage.getByText('7 unused codes remaining')).toBeVisible();
    const secAxe = await new AxeBuilder({ page: recoveryPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(secAxe.violations).toEqual([]);
    await recoveryPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '11-security-settings.png'),
      fullPage: true,
    });
    await recoveryContext.close();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
