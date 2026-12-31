import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-3');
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

async function runAxeAudit(page: Page, routeLabel: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations,
    `WCAG 2.2 AA violations on ${routeLabel}: ${JSON.stringify(results.violations, null, 2)}`,
  ).toEqual([]);
}

test.describe('Nirmaan Nexus Phase 3 — Contractor Business Core E2E, Visual & Accessibility Audit', () => {
  test('full contractor core workflow, persistence across reload, cross-tenant UI isolation, and responsive Kannada keypad audit', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const attachErrorListeners = (targetPage: Page) => {
      targetPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });
      targetPage.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });
    };

    // 1. Register Contractor A via WebAuthn Passkey
    const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await ctxA.newPage();
    attachErrorListeners(pageA);
    await attachVirtualAuthenticator(pageA);

    await pageA.goto('/register');
    await pageA.evaluate(() => document.fonts.ready);
    await pageA.getByRole('button', { name: 'EN', exact: true }).click();
    await pageA.getByRole('tab', { name: /Passkey/i }).click();
    await pageA.getByLabel(/Full name/i).fill('Vinay Kulkarni');
    await pageA.getByLabel(/Email address/i).fill('vinay@sahayadribuilders.example');
    await pageA.getByLabel(/Business name/i).fill('Sahyadri Civil Works');
    await pageA.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();

    await expect(pageA.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await pageA.getByRole('checkbox').check();
    await pageA.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(pageA).toHaveURL(/\/app\/contractor$/);
    const meA = (await (await pageA.request.get('/api/v1/auth/me')).json()) as {
      data: { csrfToken: string };
    };
    await pageA.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': meA.data.csrfToken },
      data: { confirmedByUser: true },
    });

    // 2. Customer Directory (No Login Required)
    await pageA.goto('/app/contractor/customers');
    await pageA.getByRole('button', { name: /\+ New Customer/i }).first().click();
    await expect(pageA.getByLabel(/Customer display name/i)).toBeVisible();
    await pageA.getByLabel(/Customer display name/i).fill('Smt. Kavitha Hegde');
    await pageA.getByLabel(/Phone \(optional\)/i).fill('+91 98450 55443');
    await pageA.getByLabel(/City/i).fill('Bengaluru');
    await pageA.getByLabel(/Requirements & construction notes/i).fill('G+1 Sadashivanagar plot');
    await pageA.getByRole('button', { name: /Save Customer/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('link', { name: 'Smt. Kavitha Hegde' })).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/customers');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-customers-desktop.png'),
      fullPage: true,
    });

    // 3. SiteSync Project + Milestones
    await pageA.goto('/app/contractor');
    await pageA.getByRole('button', { name: /New Site/i }).first().click();
    await expect(pageA.getByLabel(/Site code/i)).toBeVisible();
    await pageA.getByLabel(/Site code/i).fill('SAD-01');
    await pageA.getByLabel(/Site name/i).fill('Sadashivanagar Duplex');
    const custSelect = pageA.getByLabel(/Customer \(optional\)/i);
    await expect(custSelect.locator('option', { hasText: 'Smt. Kavitha Hegde' })).toBeAttached();
    await custSelect.selectOption({ label: 'Smt. Kavitha Hegde' });
    await pageA.getByLabel(/Estimated budget/i).fill('5500000');
    await pageA.getByLabel(/Site address/i).fill('8th Main, Sadashivanagar');
    await pageA.getByRole('button', { name: /Save Site/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('link', { name: 'Sadashivanagar Duplex' })).toBeVisible();

    await pageA.getByRole('link', { name: 'Sadashivanagar Duplex' }).click();
    await expect(pageA).toHaveURL(/\/app\/contractor\/projects\/prj_/);
    await pageA.getByLabel(/Milestone stage/i).fill('Foundation & Plinth');
    await pageA.getByLabel(/Weight \(%\)/i).fill('50');
    await pageA.getByRole('button', { name: /Add Milestone/i }).click();
    await expect(pageA.getByText('Foundation & Plinth')).toBeVisible();
    await pageA.getByRole('button', { name: /Mark Complete/i }).click();
    await expect(pageA.getByText(/50%/).first()).toBeVisible();
    await pageA.evaluate(() => window.scrollTo(0, 0));
    await runAxeAudit(pageA, '/app/contractor/projects/:id');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-project-detail-desktop.png'),
      fullPage: true,
    });

    // 4. Quote Intelligence -> Draft -> Server Totals -> Issue -> SmartContract v1 -> External Agreement
    await pageA.goto('/app/contractor/quotes');
    await pageA.getByRole('button', { name: /\+ New Quotation/i }).first().click();
    await expect(pageA.getByLabel('Work Description')).toBeVisible();
    await pageA.getByLabel('Work Description').fill('Civil structure, brickwork & plastering');
    await pageA.getByLabel('Item 1 description').fill('RCC Slab & Columns');
    await pageA.getByLabel('Qty').fill('1000');
    await pageA.getByLabel('Quote Rate (₹)').fill('2000');
    await pageA.getByLabel('Internal Cost (₹)').fill('1600');
    await pageA.getByLabel('Tax Mode').selectOption('exclusive_flat');
    await pageA.getByRole('button', { name: /Calculate & Save Quotation Draft/i }).click();

    await expect(pageA).toHaveURL(/\/app\/contractor\/quotes\/qt_/);
    await expect(pageA.getByText('₹23,60,000').first()).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/quotes/:id');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-quote-detail-desktop.png'),
      fullPage: true,
    });

    await pageA.getByRole('button', { name: /Issue Quotation/i }).click();
    await expect(pageA.getByText(/Issued to client/i)).toBeVisible();

    await pageA.getByRole('link', { name: /Draft SmartContract v1/i }).click();
    await expect(pageA).toHaveURL(/\/app\/contractor\/contracts/);
    await pageA.getByRole('button', { name: /\+ New Agreement/i }).first().click();
    await expect(pageA.getByLabel('Agreement Title')).toBeVisible();
    await pageA.getByLabel('Agreement Title').fill('Sadashivanagar Structural Agreement');
    await pageA
      .getByLabel('Agreed Work Scope')
      .fill('G+1 Sadashivanagar civil structure, masonry, brickwork and plastering');
    await pageA.getByRole('button', { name: /Create Agreement Draft/i }).click();

    await expect(pageA).toHaveURL(/\/app\/contractor\/contracts\/ctr_/);
    await pageA.getByLabel('Confirmed By (Customer Name)').fill('Smt. Kavitha Hegde');
    await pageA.getByRole('button', { name: /Record External Customer Agreement/i }).click();
    await expect(pageA.getByText(/Version v1 ·/i)).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/contracts/:id');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-contract-v1-desktop.png'),
      fullPage: true,
    });

    // 5. Daily Expense Ledger (Project + Confirmation Dialog + Business Overhead)
    await pageA.goto('/app/contractor/expenses');
    await pageA.getByRole('button', { name: '+ Record Expense', exact: true }).first().click();
    await expect(pageA.getByLabel('Description', { exact: true })).toBeVisible();
    await pageA.getByLabel('Description', { exact: true }).fill('UltraTech OPC 53 Cement 120 bags');
    await pageA.getByLabel('Payee / Vendor (optional)').fill('Karnataka Cement Agencies');
    await pageA.getByLabel('Amount (₹)').fill('45600');
    await pageA.getByRole('button', { name: /Review & Confirm Expense/i }).click();
    await expect(pageA.getByRole('button', { name: /Confirm & Post Expense/i })).toBeVisible();
    await pageA.getByRole('button', { name: /Confirm & Post Expense/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('cell', { name: /UltraTech OPC 53 Cement/i })).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/expenses');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-expenses-desktop.png'),
      fullPage: true,
    });

    // 6. PayTrack Customer Payment
    await pageA.goto('/app/contractor/payments');
    await pageA.getByRole('button', { name: '+ Record Payment', exact: true }).first().click();
    await expect(pageA.getByLabel('Amount (₹)')).toBeVisible();
    await pageA.getByLabel('Amount (₹)').fill('1000000');
    await pageA.getByLabel('Reference / UTR / Cheque No').fill('UTR99887766');
    await pageA.getByRole('dialog').getByRole('button', { name: /^Record Payment$/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('cell', { name: '₹10,00,000' })).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/payments');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-payments-desktop.png'),
      fullPage: true,
    });

    // 7. LabourTrack Worker Directory, Attendance & Wage Payout
    await pageA.goto('/app/contractor/labour');
    await pageA.getByRole('button', { name: '+ Add Worker', exact: true }).click();
    await expect(pageA.getByLabel('Worker Name')).toBeVisible();
    await pageA.getByLabel('Worker Name').fill('Basavaraj Mason');
    await pageA.getByLabel('Daily Wage (₹)').fill('950');
    await pageA.getByRole('dialog').getByRole('button', { name: /^Add Worker$/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('cell', { name: 'Basavaraj Mason' })).toBeVisible();

    await pageA.getByRole('button', { name: '+ Record Attendance', exact: true }).click();
    await pageA.getByRole('dialog').getByRole('button', { name: /^Record Attendance$/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByText('₹950').first()).toBeVisible();

    await pageA.getByRole('button', { name: '+ Record Wage Entry', exact: true }).click();
    await pageA.getByRole('dialog').getByLabel('Amount (₹)').fill('400');
    await pageA.getByRole('dialog').getByRole('button', { name: /^Record Wage Entry$/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByText('₹550').first()).toBeVisible();
    await pageA.evaluate(() => window.scrollTo(0, 0));
    await runAxeAudit(pageA, '/app/contractor/labour');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-labour-desktop.png'),
      fullPage: true,
    });

    // 8. Contractor Overview Dashboard Persistence After Reload + Financial Audit
    await pageA.goto('/app/contractor');
    await pageA.reload();
    await expect(pageA.getByText('₹23,60,000').first()).toBeVisible();
    await expect(pageA.getByText('₹10,00,000').first()).toBeVisible();
    await expect(pageA.getByText('₹45,600').first()).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor (populated)');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '08-contractor-overview-desktop.png'),
      fullPage: true,
    });

    // Verify Tablet 768px has zero horizontal overflow
    await pageA.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await pageA.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(tabletOverflow).toBe(false);

    // 9. Simplified Kannada Guided Mode + Real Keypad Submission + Mobile Viewport & High Contrast Audit
    await pageA.goto('/app/contractor/simple');
    for (const vp of [
      { width: 320, height: 640 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
    ]) {
      await pageA.setViewportSize(vp);
      const overflow = await pageA.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Mobile overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(pageA.getByRole('button', { name: /ಹಣ/i })).toBeVisible();

    // Open Money category -> Kannada guided Expense keypad -> enter 500 -> Confirm -> Persist
    await pageA.getByRole('button', { name: /ಹಣ/i }).click();
    await pageA.getByRole('button', { name: 'ಖರ್ಚು', exact: true }).click();
    await pageA.getByRole('button', { name: '5', exact: true }).click();
    await pageA.getByRole('button', { name: '0', exact: true }).click();
    await pageA.getByRole('button', { name: '0', exact: true }).click();
    await pageA.getByRole('button', { name: /ಮುಂದೆ — ಪರಿಶೀಲಿಸಿ|Review & Confirm/i }).click();
    await pageA.getByRole('button', { name: /ಹೌದು, ಉಳಿಸಿ|Save/i }).click();
    await expect(pageA.getByRole('dialog')).toBeHidden();
    await expect(pageA.getByText(/ಖರ್ಚು ಉಳಿಸಲಾಗಿದೆ|Expense saved/i)).toBeVisible();

    // Enable High Contrast & capture mobile Kannada screenshot
    await pageA
      .getByRole('button', { name: /ಖಾತೆ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ ಮೆನು|ಸೆಟ್ಟಿಂಗ್ ಮತ್ತು ಮೆನು|Account & settings menu/i })
      .click();
    await pageA.getByRole('button', { name: /ಹೆಚ್ಚು ಕಾಂಟ್ರಾಸ್ಟ್|High Contrast/i }).click();
    await expect(pageA.locator('html')).toHaveAttribute('data-contrast', 'high');
    await pageA
      .getByRole('button', { name: /ಖಾತೆ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ ಮೆನು|ಸೆಟ್ಟಿಂಗ್ ಮತ್ತು ಮೆನು|Account & settings menu/i })
      .click();
    await runAxeAudit(pageA, '/app/contractor/simple (kn high-contrast mobile)');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '09-simple-kn-mobile-390.png'),
      fullPage: true,
    });
    await ctxA.close();

    // 10. Separate Tenant B Context Verifies Zero Cross-Tenant Visibility
    const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageB = await ctxB.newPage();
    attachErrorListeners(pageB);
    await attachVirtualAuthenticator(pageB);

    await pageB.goto('/register');
    await pageB.getByRole('button', { name: 'EN', exact: true }).click();
    await pageB.getByRole('tab', { name: /Passkey/i }).click();
    await pageB.getByLabel(/Full name/i).fill('Arun Deshpande');
    await pageB.getByLabel(/Email address/i).fill('arun@deccaninfra.example');
    await pageB.getByLabel(/Business name/i).fill('Deccan Masonry Hub');
    await pageB.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(pageB.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await pageB.getByRole('checkbox').check();
    await pageB.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(pageB).toHaveURL(/\/app\/contractor$/);

    await expect(pageB.getByText('Sadashivanagar Duplex')).toHaveCount(0);
    await pageB.goto('/app/contractor/customers');
    await expect(pageB.getByRole('heading', { name: /Customer Directory/i })).toBeVisible();
    await expect(pageB.getByText('Smt. Kavitha Hegde')).toHaveCount(0);
    await pageB.goto('/app/contractor/expenses');
    await expect(pageB.getByRole('heading', { name: /Construction Expenses/i })).toBeVisible();
    await expect(pageB.getByText('₹0').first()).toBeVisible();
    await expect(pageB.getByText('UltraTech OPC 53 Cement')).toHaveCount(0);
    await pageB.screenshot({
      path: path.join(SCREENSHOT_DIR, '10-tenant-b-isolated-mobile.png'),
      fullPage: true,
    });
    await ctxB.close();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
