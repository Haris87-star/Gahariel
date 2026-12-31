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

test.describe('Phase 11 Lifecycle Safeguards, BuildingLife, Warranty & Worker Trades E2E', () => {
  test('1. Enforces completion/handover/BuildingLife/warranty & expanded worker trades in real browser', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const suffix = Date.now().toString().slice(-6);

    const contractorCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { 'cf-connecting-ip': '203.0.113.11' },
    });
    const page = await contractorCtx.newPage();
    await attachVirtualAuthenticator(page);

    // 1. Register Contractor
    await page.goto('/register');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByLabel(/Full name/i).fill(`P11 Contractor ${suffix}`);
    await page.getByLabel(/Email address/i).fill(`p11-e2e-${suffix}@gahariel.test`);
    await page.getByLabel(/Business name/i).fill(`P11 Builders ${suffix}`);
    await page.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await page.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(page.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(page).toHaveURL(/\/app\/contractor/, { timeout: 25_000 });

    const meRes = await page.request.get('/api/v1/auth/me');
    const csrf = ((await meRes.json()) as { data: { csrfToken: string } }).data.csrfToken;

    const trialRes = await page.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': csrf },
      data: { confirmedByUser: true, clientMutationId: `p11_e2e_tr_${suffix}` },
    });
    expect(trialRes.status()).toBe(201);

    const pRes = await page.request.post('/api/v1/projects', {
      headers: { 'X-CSRF-Token': csrf },
      data: {
        code: `P11-${suffix}`,
        name: `Jayanagar Villa ${suffix}`,
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status()).toBe(201);
    const pJson = (await pRes.json()) as { data: { id?: string; project?: { id: string } } };
    const projectId = pJson.data.project?.id ?? pJson.data.id!;

    // Invite Customer
    const invRes = await page.request.post('/api/v1/tenants/invitations', {
      headers: { 'X-CSRF-Token': csrf },
      data: {
        targetEmail: `p11-cust-${suffix}@gahariel.test`,
        roleCode: 'customer',
        projectId,
      },
    });
    expect(invRes.status()).toBe(201);
    const inviteToken = ((await invRes.json()) as { data: { inviteToken: string } }).data
      .inviteToken;

    // 2. Open Contractor Project Detail -> verify legacy status dropdown does NOT expose 'completed'
    await page.goto(`/app/contractor/projects/${projectId}`);
    await expect(
      page.getByRole('heading', { name: /Construction, Handover & Financial Closure/i }),
    ).toBeVisible({ timeout: 15_000 });

    const stageOptions = await page.getByLabel('Project stage').locator('option').allTextContents();
    expect(stageOptions.some((t) => t.trim() === 'Completed')).toBe(false);

    // 3. Link Permanent BuildingLife Identity
    await page.getByRole('button', { name: /Link Permanent Building Identity/i }).click();
    await expect(page.getByText(/Lifetime Agreed/i)).toBeVisible({ timeout: 10_000 });

    // 4. Complete Construction via Phase 11 safeguard workflow
    await page.getByLabel(/I confirm physical construction is complete/i).check();
    await page.getByRole('button', { name: /^Complete Construction$/i }).click();
    await expect(page.getByText('Construction completed')).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByText(/Contractor reported \(awaiting customer acknowledgement\)/i),
    ).toBeVisible();

    // 5. Record Warranty / Defect Correction (₹0 customer charge)
    await page.getByLabel('Description', { exact: true }).fill('Bathroom sealant touch-up');
    await page.getByLabel('Contractor Cost (₹)', { exact: true }).fill('4500');
    await page.getByLabel(/Confirm warranty record/i).check();
    await page.getByRole('button', { name: /Record Warranty \/ Defect/i }).click();
    await expect(page.getByText('Bathroom sealant touch-up')).toBeVisible({ timeout: 10_000 });

    // 6. Create Returning-Customer Engagement on the same permanent building
    await page.getByLabel('Project Code', { exact: true }).fill(`REN-${suffix}`);
    await page.getByLabel('Engagement Name', { exact: true }).fill('Terrace Waterproofing');
    await page.getByRole('button', { name: /Create Returning Engagement/i }).click();
    await expect(page.getByText(`REN-${suffix} · Terrace Waterproofing`)).toBeVisible({
      timeout: 10_000,
    });

    // 7. Verify Expanded Worker Trades in /app/contractor/labour
    await page.goto('/app/contractor/labour');
    await page.getByRole('button', { name: '+ Add Worker', exact: true }).click();
    await expect(page.getByLabel('Worker Name')).toBeVisible();
    await page.getByLabel('Worker Name').fill(`Bhim BarBender ${suffix}`);
    await page.getByLabel('Trade').selectOption('steel_fixer');
    await page.getByLabel('Daily Wage (₹)').fill('950');
    await page.getByRole('dialog').getByRole('button', { name: /^Add Worker$/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page
        .locator('p')
        .filter({ hasText: `Bhim BarBender ${suffix}` })
        .first(),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page
        .locator('p')
        .filter({ hasText: /Bar Bender \/ Steel Fixer/i })
        .first(),
    ).toBeVisible();

    await contractorCtx.close();

    // 8. Customer registers, accepts invite, and genuinely acknowledges handover
    const custCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { 'cf-connecting-ip': '203.0.113.12' },
    });
    const custPage = await custCtx.newPage();
    await attachVirtualAuthenticator(custPage);

    await custPage.goto('/register');
    await custPage.getByRole('button', { name: 'EN', exact: true }).click();
    await custPage.getByLabel(/Full name/i).fill(`Homeowner ${suffix}`);
    await custPage.getByLabel(/Email address/i).fill(`p11-cust-${suffix}@gahariel.test`);
    await custPage.getByLabel(/Private staging access code/i).fill(TESTER_ACCESS_CODE);
    await custPage.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();
    await expect(custPage.getByRole('heading', { name: /Save Your Recovery Codes/i })).toBeVisible({
      timeout: 25_000,
    });
    await custPage.getByRole('checkbox').check();
    await custPage.getByRole('button', { name: /Open Workspace/i }).click();
    await expect(custPage).toHaveURL(/\/app/, { timeout: 20_000 });
    const custMe = (await (await custPage.request.get('/api/v1/auth/me')).json()) as {
      data: { csrfToken: string };
    };
    const accRes = await custPage.request.post(`/api/v1/invitations/${inviteToken}/accept`, {
      headers: { 'X-CSRF-Token': custMe.data.csrfToken },
      data: {},
    });
    expect(accRes.status()).toBe(200);

    await custPage.goto(`/app/customer/projects/${projectId}`);
    await expect(
      custPage.getByRole('heading', { name: /Construction Status, Handover & Balance/i }),
    ).toBeVisible({ timeout: 15_000 });
    await custPage.getByLabel(/I acknowledge receipt of construction handover/i).check();
    await custPage.getByRole('button', { name: /Acknowledge Handover/i }).click();
    await expect(custPage.getByText(/Customer acknowledged handover/i)).toBeVisible({
      timeout: 10_000,
    });

    await custCtx.close();
  });
});
