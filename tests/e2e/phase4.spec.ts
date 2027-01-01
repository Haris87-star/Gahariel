import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-4');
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

test.describe('Nirmaan Nexus Phase 4 — ScopeLock, Contract Revisions, ProfitGuard & Customer Approval E2E', () => {
  test('runs end-to-end Contractor -> Homeowner CR sign-off -> v2 Contract -> Cancellation CR -> ProfitGuard Portfolio + Mobile/Axe audit', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const watchErrors = (p: Page) => {
      p.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
      p.on('pageerror', (e) => pageErrors.push(e.message));
    };

    // 1. Register Contractor A on 1440x900
    const ctxContractor = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await ctxContractor.newPage();
    watchErrors(pageA);
    await attachVirtualAuthenticator(pageA);

    await pageA.goto('/register');
    await pageA.evaluate(() => document.fonts.ready);
    await pageA.getByRole('button', { name: 'EN', exact: true }).click();
    await pageA.getByRole('tab', { name: /Passkey/i }).click();
    await pageA.getByLabel(/Full name/i).fill('Prakash Shetty');
    await pageA.getByLabel(/Email address/i).fill('prakash.p4@nirmaan.example');
    await pageA.getByLabel(/Business name/i).fill('Shetty Structural Engineers');
    await pageA.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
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

    // 2. Create Site + Invite Customer + Create & Finalize SmartContract v1 (Rs 10,00,000)
    await pageA.getByRole('button', { name: /New Site/i }).first().click();
    await expect(pageA.getByLabel(/Site code/i)).toBeVisible();
    await pageA.getByLabel(/Site code/i).fill('SL-01');
    await pageA.getByLabel(/Site name/i).fill('HSR Layout Residence');
    await pageA.getByLabel(/Estimated budget/i).fill('850000');
    await pageA.getByLabel(/Site address/i).fill('27th Main, HSR Sector 1');
    await pageA.getByRole('button', { name: /Save Site/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('link', { name: 'HSR Layout Residence' })).toBeVisible();

    // Create Customer Invite bound to HSR Layout Residence (Team & Access tab -> Invite Member drawer)
    await pageA.getByRole('tab', { name: /Team & Access/i }).click();
    await pageA.getByRole('button', { name: /Invite Member/i }).click();
    await expect(pageA.getByLabel(/Scope to site/i)).toBeVisible();
    await pageA.getByLabel(/Scope to site/i).selectOption({ index: 1 });
    await pageA.getByLabel(/Recipient name \(optional\)/i).fill('Deepa Kulkarni');
    await pageA.getByRole('button', { name: /Generate Invitation Link/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    const inviteUrlEl = pageA.locator('p.font-mono.break-all');
    await expect(inviteUrlEl).toBeVisible();
    const inviteUrl = (await inviteUrlEl.textContent())!.trim();

    // Draft & Issue SmartContract v1
    await pageA.goto('/app/contractor/contracts');
    await pageA.getByRole('button', { name: /\+ New Agreement/i }).first().click();
    await expect(pageA.getByLabel(/Agreed Amount/i)).toBeVisible();
    await pageA.getByLabel(/Agreed Amount/i).fill('1000000');
    await pageA.getByLabel(/Agreement Title/i).fill('HSR Main Civil Contract');
    await pageA.getByLabel(/Agreed Work Scope/i).fill('G+1 structural civil & finishing scope');
    await pageA.getByRole('button', { name: /Create Agreement Draft/i }).click();
    await expect(pageA).toHaveURL(/\/app\/contractor\/contracts\/ctr_/);
    await pageA.getByRole('button', { name: /Issue Agreement v1/i }).click();
    await expect(pageA.getByText(/Version v1 ·/i)).toBeVisible();

    // 3. Homeowner accepts invitation in isolated context (mobile 390px viewport)
    const ctxCustomer = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageCust = await ctxCustomer.newPage();
    watchErrors(pageCust);
    await attachVirtualAuthenticator(pageCust);

    await pageCust.goto(inviteUrl);
    await pageCust.evaluate(() => document.fonts.ready);
    await pageCust.getByRole('button', { name: 'EN', exact: true }).click();
    await pageCust.getByLabel(/Your name/i).fill('Deepa Kulkarni');
    await pageCust.getByLabel(/Email address/i).fill('deepa.p4@nirmaan.example');
    await pageCust.getByRole('button', { name: /Create Passkey & Accept Invitation/i }).click();
    await pageCust.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(pageCust).toHaveURL(/\/app\/customer$/);

    // 4. Contractor creates CR-001 (Add Work +Rs 1,20,000, internal cost +Rs 85,000) -> Submits -> Approves
    await pageA.goto('/app/contractor/scopelock');
    await pageA.getByRole('button', { name: /\+ New ScopeLock CR/i }).first().click();
    await expect(pageA.getByLabel(/Change Title/i)).toBeVisible();
    await pageA.getByLabel(/Change Title/i).fill('Compound Wall & MS Gate');
    await pageA
      .getByLabel(/Scope & Reason/i)
      .fill('Add boundary compound wall and sliding steel gate');
    await pageA.getByLabel(/Revised Work Value/i).fill('120000');
    await pageA.getByText(/Detailed Cost, Material & Tax Breakdown/i).click();
    await expect(pageA.getByLabel(/Contractor Cost Delta/i)).toBeVisible();
    await pageA.getByLabel(/Contractor Cost Delta/i).fill('85000');
    await pageA.getByLabel(/Schedule Impact/i).fill('7');
    await pageA.getByRole('button', { name: /Save ScopeLock Draft/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('link', { name: 'CR-001' })).toBeVisible();

    await pageA.getByRole('link', { name: 'CR-001' }).click();
    await expect(pageA).toHaveURL(/\/app\/contractor\/scopelock\/cr_/);
    await pageA.getByRole('button', { name: /Submit for Review/i }).click();
    await expect(pageA.getByRole('button', { name: /Approve as Contractor/i })).toBeVisible();
    await pageA.getByRole('button', { name: /Approve as Contractor/i }).click();
    await expect(pageA.getByText(/Awaiting homeowner account sign-off/i)).toBeVisible();

    await runAxeAudit(pageA, '/app/contractor/scopelock/:crId (EN)');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-scopelock-detail-awaiting-customer.png'),
      fullPage: true,
    });

    // 5. Homeowner reviews CR-001 on mobile 390px -> verifies zero internal cost leak -> Approves!
    await pageCust.reload();
    await expect(pageCust.getByText('CR-001')).toBeVisible();
    await expect(pageCust.getByText('Compound Wall & MS Gate')).toBeVisible();
    await expect(pageCust.getByText('85,000')).toHaveCount(0); // Contractor cost NEVER shown to customer!
    await pageCust.getByLabel(/Your Note \/ Question/i).fill('Approved for compound wall!');
    await pageCust.getByRole('button', { name: /Approve Work Change/i }).click();
    await expect(
      pageCust
        .locator('#main-content')
        .getByText(/Approved by homeowner/i)
        .first(),
    ).toBeVisible();
    await runAxeAudit(pageCust, '/app/customer (with ScopeLock decision)');
    await pageCust.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-customer-scopelock-approved-mobile.png'),
      fullPage: true,
    });

    // 6. Contractor implements CR-001 -> Contract v2 created -> ProfitGuard reflects revised Rs 11,20,000!
    await pageA.reload();
    await expect(
      pageA.getByRole('button', { name: /Implement Change & Lock New Contract Version/i }),
    ).toBeVisible();
    await pageA
      .getByRole('button', { name: /Implement Change & Lock New Contract Version/i })
      .click();
    await expect(pageA.getByText(/Work change completed/i).first()).toBeVisible();

    // 7. Contractor creates CR-002 Cancellation Settlement (Rs 1,00,000 cancelled, Rs 40,000 material, Rs 25,000 recoverable => -Rs 85,000) & switches to Kannada
    await pageA.goto('/app/contractor/scopelock');
    await pageA.getByRole('button', { name: /\+ New ScopeLock CR/i }).first().click();
    await expect(pageA.getByLabel(/Change Type/i)).toBeVisible();
    await pageA.getByLabel(/Change Type/i).selectOption('cancel_unstarted');
    await pageA.getByLabel(/Change Title/i).fill('Cancel Pergola Canopy');
    await pageA.getByLabel(/Scope & Reason/i).fill('Homeowner cancelled terrace pergola canopy');
    await pageA.getByLabel(/Original Work Value/i).fill('100000');
    await pageA.getByText(/Detailed Cost, Material & Tax Breakdown/i).click();
    await expect(pageA.getByLabel(/Material Purchases/i)).toBeVisible();
    await pageA.getByLabel(/Material Purchases/i).fill('40000');
    await pageA.getByLabel(/Recoverable Credit/i).fill('25000');
    await pageA.getByRole('button', { name: /Save ScopeLock Draft/i }).click();
    await expect(pageA.getByRole('dialog')).toHaveCount(0);
    await expect(pageA.getByRole('table').getByText('-₹85,000')).toBeVisible();

    await pageA.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(pageA.getByRole('heading', { name: 'ಕೆಲಸದ ಬದಲಾವಣೆ ವಿನಂತಿಗಳು' })).toBeVisible();
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-scopelock-list-kn-desktop.png'),
      fullPage: true,
    });

    // 8. ProfitGuard Portfolio + Site Forecast + Commitments (switch back EN for Axe & assertions, then KN screenshot)
    await pageA.getByRole('button', { name: 'EN', exact: true }).click();
    await pageA.goto('/app/contractor/profitguard');
    await expect(pageA.getByText('₹11,20,000').first()).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/profitguard (portfolio)');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-profitguard-portfolio-desktop.png'),
      fullPage: true,
    });
    await pageA.setViewportSize({ width: 360, height: 800 });
    expect(
      await pageA.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
    await runAxeAudit(pageA, '/app/contractor/profitguard (portfolio 360px mobile)');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-profitguard-portfolio-mobile-360.png'),
      fullPage: true,
    });
    await pageA.setViewportSize({ width: 1440, height: 900 });

    await pageA.getByRole('link', { name: /HSR Layout Residence/i }).click();
    await expect(pageA).toHaveURL(/\/app\/contractor\/projects\/prj_.*\/profitguard/);
    await pageA.getByLabel(/Original Cost Budget/i).fill('900000');
    await pageA.getByLabel(/Min Margin Warning/i).fill('25');
    await pageA.getByRole('button', { name: /Save Budget Baseline/i }).click();
    await expect(
      pageA.getByText(/Projected margin is below your configured target/i),
    ).toBeVisible();

    await pageA.getByLabel(/Vendor \/ Subcontractor/i).fill('Bangalore ReadyMix');
    await pageA.getByLabel(/Commitment Scope/i).fill('M25 Roof Concrete Supply');
    await pageA.getByLabel(/Committed Amount/i).fill('250000');
    await pageA.getByRole('button', { name: /Record Vendor Commitment/i }).click();
    await expect(pageA.getByRole('table').getByText('Bangalore ReadyMix')).toBeVisible();
    await runAxeAudit(pageA, '/app/contractor/projects/:id/profitguard');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-profitguard-site-desktop.png'),
      fullPage: true,
    });

    // Verify Responsive Viewports (768, 430, 390, 360, 320) have zero horizontal overflow
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 430, height: 932 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
      { width: 320, height: 640 },
    ]) {
      await pageA.setViewportSize(vp);
      const overflow = await pageA.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Overflow at ${vp.width}x${vp.height} on ProfitGuard`).toBe(false);
    }

    // Mobile Kannada + High Contrast Screenshot on ProfitGuard -> ALSO verify active toast switched reactively to Kannada!
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(pageA.getByText('ಬಜೆಟ್ ಮತ್ತು ಎಚ್ಚರಿಕೆ ಮಿತಿ ಉಳಿಸಲಾಗಿದೆ')).toBeVisible();
    await expect(pageA.getByText('ತೆರೆದ ವ್ಯಾಪಾರಿ ಬದ್ಧತೆ ಸೇರಿಸಲಾಗಿದೆ')).toBeVisible();
    await pageA
      .getByRole('button', { name: /ಖಾತೆ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ ಮೆನು|Account & settings menu/i })
      .click();
    await pageA.getByRole('button', { name: /ಹೆಚ್ಚು ಕಾಂಟ್ರಾಸ್ಟ್|High Contrast/i }).click();
    await pageA.keyboard.press('Escape');
    await expect(pageA.getByRole('button', { name: /Close menu/i })).toHaveCount(0);
    await runAxeAudit(pageA, '/app/contractor/projects/:id/profitguard (kn high-contrast 390)');
    await pageA.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-profitguard-kn-hc-mobile-390.png'),
      fullPage: true,
    });

    await ctxCustomer.close();
    await ctxContractor.close();
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
