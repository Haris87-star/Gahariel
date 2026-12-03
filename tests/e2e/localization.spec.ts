import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-4/localization');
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

test.describe('Priority Zero — EN to Kannada Switching Remediation Verification', () => {
  test('switches every existing public and contractor screen cleanly from English to Kannada without leaked English cards or boxes', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } });
    const page = await ctx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await attachVirtualAuthenticator(page);

    // 1. Public Landing + System Status EN -> KN
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'kn');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-landing-kn-desktop.png'),
      fullPage: true,
    });

    await page.goto('/system-status');
    await expect(page.getByRole('heading', { name: 'ಸೇವಾ ಸಿದ್ಧತೆ ಮತ್ತು ಆರೋಗ್ಯ ಸ್ಥಿತಿ' })).toBeVisible();
    await expect(page.getByText('Operational')).toHaveCount(0);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-system-status-kn.png'),
      fullPage: true,
    });

    // 2. Register Contractor in EN then switch to KN across all Contractor core screens
    await page.goto('/register');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByLabel(/Full name/i).fill('Mahesh Gowda');
    await page.getByLabel(/Email address/i).fill('mahesh.i18n@nirmaan.example');
    await page.getByLabel(/Business name/i).fill('Kaveri Civil Contractors');
    await page.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await page.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(page).toHaveURL(/\/app\/contractor$/);

    // Capture EN Contractor Dashboard, then switch dynamically to KN and verify all cards & labels update
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-contractor-overview-en.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'kn');
    await expect(page.getByRole('heading', { name: 'ಗುತ್ತಿಗೆದಾರರ ಕಾರ್ಯಾಚರಣೆ' })).toBeVisible();
    await expect(page.getByText('Agreed Contracts')).toHaveCount(0);
    await expect(page.getByText('No expenses posted yet.')).toHaveCount(0);
    await expect(page.getByText('Founder Diagnostic Authorization')).toHaveCount(0);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-contractor-overview-kn.png'),
      fullPage: true,
    });

    // 3. Check Customers, Quotes, Contracts, Expenses, Payments, Labour in Kannada (no leaked English UI cards)
    await page.goto('/app/contractor/customers');
    await expect(page.getByRole('heading', { name: 'ಗ್ರಾಹಕರ ಪಟ್ಟಿ' })).toBeVisible();
    await expect(page.getByText('Customer Directory')).toHaveCount(0);

    await page.goto('/app/contractor/quotes');
    await expect(page.getByRole('heading', { name: 'ನಿರ್ಮಾಣ ಕೊಟೇಷನ್‌ಗಳು' })).toBeVisible();
    await expect(page.getByText('Itemized Estimates')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add Line' })).toHaveCount(0);

    await page.goto('/app/contractor/contracts');
    await expect(page.getByRole('heading', { name: 'ನಿರ್ಮಾಣ ಒಪ್ಪಂದಗಳು' })).toBeVisible();
    await expect(page.getByText('Draft SmartContract v1')).toHaveCount(0);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-contracts-kn.png'),
      fullPage: true,
    });

    await page.goto('/app/contractor/expenses');
    await expect(page.getByRole('heading', { name: 'ಸೈಟ್ ಮತ್ತು ಕಚೇರಿ ಖರ್ಚುಗಳು' })).toBeVisible();
    await expect(page.getByText('Total Expenses Incurred')).toHaveCount(0);

    await page.goto('/app/contractor/payments');
    await expect(page.getByRole('heading', { name: 'ಗ್ರಾಹಕರಿಂದ ಬಂದ ಪಾವತಿಗಳು' })).toBeVisible();
    await expect(page.getByText('Homeowner Payments')).toHaveCount(0);

    await page.goto('/app/contractor/labour');
    await expect(page.getByRole('heading', { name: 'ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಲೆಕ್ಕ' })).toBeVisible();
    await expect(page.getByText('ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...')).toBeHidden();
    await expect(page.getByText('Worker Directory')).toHaveCount(0);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-labour-kn.png'),
      fullPage: true,
    });

    // 4. Reload while in KN -> must persist Kannada
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'kn');
    await expect(page.getByRole('heading', { name: 'ಕಾರ್ಮಿಕರು, ಹಾಜರಾತಿ ಮತ್ತು ಕೂಲಿ ಲೆಕ್ಕ' })).toBeVisible();

    await ctx.close();
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
