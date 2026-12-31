import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-5');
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

test.describe('Phase 5 ClientConnect, LeadConnect, Simplicity-First UX & Vision E2E', () => {
  test('Full E2E: Simplicity-First 4-category Home, LeadConnect Public Enquiry -> Conversion, ClientConnect Dossier, Payments, Access Revoke, /about Gate & WCAG 2.2 AA', async ({
    browser,
    page,
  }) => {
    test.setTimeout(150_000);
    const uniqueSuffix = Date.now().toString().slice(-6);
    const businessSlug = `kaveri-builders-${uniqueSuffix}`;
    const contractorEmail = `cont.p5.${uniqueSuffix}@example.com`;
    const customerEmail = `cust.p5.${uniqueSuffix}@example.com`;

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const attachErrorMonitor = (targetPage: Page) => {
      targetPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          if (!txt.includes('401') && !txt.includes('403') && !txt.includes('404')) {
            consoleErrors.push(txt);
          }
        }
      });
      targetPage.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });
    };

    attachErrorMonitor(page);

    // 1. Public Founder & Vision Page (/about) — Gated default state + EN/KN + Mobile/Desktop + Axe
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/about');
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Harish P\./i })).toBeVisible();
    await expect(page.getByText(/Founder & Technopreneur/i)).toBeVisible();
    await expect(page.getByText(/Computer Science & Engineering/i)).toBeVisible();
    // Detailed biography & photo remain unpublished by default
    await expect(
      page.getByText(/remain private until explicitly approved for publication/i),
    ).toBeVisible();

    const aboutAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(aboutAxe.violations).toEqual([]);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-founder-vision-desktop.png'),
      fullPage: true,
    });

    // Check /about in Kannada
    await page.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await expect(page.getByText(/ಸ್ಥಾಪಕರು ಮತ್ತು ತಂತ್ರಜ್ಞಾನ ಉದ್ಯಮಿ/i)).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();

    // 2. Register Contractor with Virtual WebAuthn Passkey
    const contractorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contractorPage = await contractorCtx.newPage();
    attachErrorMonitor(contractorPage);
    await attachVirtualAuthenticator(contractorPage);

    await contractorPage.goto('/register');
    await contractorPage.evaluate(() => document.fonts.ready);
    await contractorPage.getByRole('button', { name: 'EN', exact: true }).click();
    await contractorPage.getByRole('tab', { name: /Passkey/i }).click();
    await contractorPage.getByLabel(/Full name/i).fill('Basavaraj Gowda');
    await contractorPage.getByLabel(/Email address/i).fill(contractorEmail);
    await contractorPage.getByLabel(/Business name/i).fill('Kaveri Builders & Civil');
    await contractorPage.getByRole('button', { name: /Create Account & Enroll Passkey/i }).click();

    await expect(
      contractorPage.getByRole('heading', { name: /Save Your Recovery Codes/i }),
    ).toBeVisible({ timeout: 25_000 });
    await contractorPage.getByRole('checkbox').check();
    await contractorPage.getByRole('button', { name: /Open Workspace/i }).click();
    await contractorPage.waitForURL('**/app/contractor**', { timeout: 25_000 });
    const meC = (await (await contractorPage.request.get('/api/v1/auth/me')).json()) as {
      data: { csrfToken: string };
    };
    await contractorPage.request.post('/api/v1/billing/trial/activate', {
      headers: { 'X-CSRF-Token': meC.data.csrfToken },
      data: { confirmedByUser: true },
    });

    // 3. Verify Simplicity-First Contractor Home + Progressive Disclosure + Mobile 390px audit
    await contractorPage.setViewportSize({ width: 390, height: 844 });
    await contractorPage.goto('/app/contractor/simple');
    await expect(contractorPage.locator('main h1').first()).toBeVisible();
    // Primary Simplified 4-category cards
    await expect(contractorPage.getByRole('button', { name: /Workers/i })).toBeVisible();
    await expect(contractorPage.getByRole('button', { name: /Projects/i })).toBeVisible();
    await expect(contractorPage.getByRole('button', { name: /Money/i })).toBeVisible();
    await expect(contractorPage.getByRole('button', { name: /Customers/i })).toBeVisible();

    const simpleOverflow = await contractorPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(simpleOverflow).toBe(false);
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-contractor-simple-home-mobile.png'),
      fullPage: true,
    });

    // Switch back to Desktop 1440px and check Pro Operations + Navigation restraint
    await contractorPage.setViewportSize({ width: 1440, height: 900 });
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-contractor-home-desktop.png'),
      fullPage: true,
    });

    // 4. LeadConnect: Configure & Publish Business Profile (/app/contractor/leads)
    await contractorPage.goto('/app/contractor/leads');
    await expect(
      contractorPage.getByRole('heading', { name: /LeadConnect & Business Page/i }),
    ).toBeVisible();

    await contractorPage.getByLabel(/Public URL Slug/i).fill(businessSlug);
    await contractorPage.getByLabel(/Public Business Name/i).fill('Kaveri Builders & Civil');
    await contractorPage
      .getByLabel(/Business Description \(English\)/i)
      .fill('Quality residential & structural contracting across Bengaluru and Mysuru.');
    await contractorPage
      .getByLabel(/Services \(comma-separated\)/i)
      .fill('Residential Home Construction, Structural RCC, Renovation');
    await contractorPage
      .getByLabel(/Service Areas \(comma-separated\)/i)
      .fill('Bengaluru South, Mysuru');
    await contractorPage.getByLabel(/Add Work Example Title/i).fill('Jayanagar Heritage Home');
    await contractorPage
      .getByLabel(/Public Summary/i)
      .fill('Completed pre-Nirmaan G+2 stone masonry villa.');
    await contractorPage.getByRole('button', { name: /Add Work Item/i }).click();
    await expect(contractorPage.getByText('Jayanagar Heritage Home')).toBeVisible();
    await contractorPage.getByRole('button', { name: /Save Business Profile Draft/i }).click();
    await expect(contractorPage.getByText(/Unpublished Draft/i)).toBeVisible();

    // Anonymous public check BEFORE publish must show unavailable
    const anonCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const anonPage = await anonCtx.newPage();
    attachErrorMonitor(anonPage);
    await anonPage.goto(`/b/${businessSlug}`);
    await anonPage.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(
      anonPage.getByText(/unavailable|not currently published|not found/i),
    ).toBeVisible();

    // Now Publish from Contractor LeadConnect console & verify QR Code toggle
    await contractorPage.getByRole('button', { name: /Publish Business Profile/i }).click();
    await expect(contractorPage.getByText(/^Published$/i).first()).toBeVisible();
    await contractorPage.getByRole('button', { name: /QR Code/i }).click();
    await expect(
      contractorPage.getByRole('img', { name: /QR code for Kaveri Builders/i }),
    ).toBeVisible();
    await contractorPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-contractor-leadconnect-desktop.png'),
      fullPage: true,
    });

    // 5. Public Business Profile (/b/:slug) — Verify Portfolio + No Fake Ratings + QR + Submit Enquiry
    await anonPage.goto(`/b/${businessSlug}`);
    await anonPage.evaluate(() => document.fonts.ready);
    await anonPage.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(anonPage.getByRole('heading', { name: 'Kaveri Builders & Civil' })).toBeVisible();
    await expect(anonPage.getByText('Jayanagar Heritage Home')).toBeVisible();
    await expect(anonPage.getByText(/Contractor-reported/i)).toBeVisible();
    await anonPage.getByRole('button', { name: /Profile QR/i }).click();
    await expect(anonPage.getByRole('img', { name: /QR code for Kaveri Builders/i })).toBeVisible();
    const publicText = await anonPage.locator('main').innerText();
    expect(publicText).not.toMatch(/4\.9\/5|500\+|100% satisfaction|testimonial/i);

    const publicAxe = await new AxeBuilder({ page: anonPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(publicAxe.violations).toEqual([]);

    await anonPage.getByLabel(/Your Name/i).fill('Suresh Kulkarni');
    await anonPage.getByLabel(/Phone Number/i).fill('+919845077665');
    await anonPage.getByLabel(/Broad Site Location/i).fill('Banashankari 3rd Stage');
    await anonPage
      .getByLabel(/Project Description/i)
      .fill('G+1 30x40 independent house turnkey construction.');
    await anonPage.getByRole('checkbox').check();
    await anonPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-public-profile-mobile.png'),
      fullPage: true,
    });
    await anonPage.getByRole('button', { name: /Submit Enquiry/i }).click();
    await expect(anonPage.getByText(/Enquiry Received Successfully/i)).toBeVisible();
    await anonCtx.close();

    // 6. Contractor Reviews Enquiry -> Converts Idempotently to Customer + Project
    await contractorPage.reload();
    await expect(contractorPage.getByRole('heading', { name: 'Suresh Kulkarni' })).toBeVisible();
    await contractorPage.getByRole('button', { name: /Convert to Customer & Site/i }).click();
    await expect(contractorPage.getByRole('link', { name: /Open Site/i })).toBeVisible();
    await contractorPage.getByRole('link', { name: /Open Site/i }).click();
    await contractorPage.waitForURL('**/app/contractor/projects/**');
    const convertedProjectUrl = contractorPage.url();
    const projectId = convertedProjectUrl.split('/app/contractor/projects/')[1]!.split('?')[0]!;

    // 7. Contractor Generates Customer Invite via Workspace Team & Access Drawer
    await contractorPage.goto('/app/contractor');
    await contractorPage.getByRole('tab', { name: /Team & Access/i }).click();
    await contractorPage.getByRole('button', { name: /Invite Member/i }).click();
    await expect(contractorPage.getByLabel(/Scope to site/i)).toBeVisible();
    await contractorPage.getByLabel(/Scope to site/i).selectOption(projectId);
    await contractorPage.getByLabel(/Recipient name/i).fill('Suresh Kulkarni');
    await contractorPage.getByRole('button', { name: /Generate Invitation Link/i }).click();
    await expect(contractorPage.getByRole('dialog')).toHaveCount(0);
    const inviteUrlLocator = contractorPage.locator('p.break-all');
    await expect(inviteUrlLocator).toBeVisible();
    const inviteUrl = (await inviteUrlLocator.innerText()).trim();

    // 8. Contractor Creates & Issues ₹5,00,000 Quotation with Hidden Internal Cost (₹4,12,340)
    await contractorPage.goto('/app/contractor/quotes');
    await expect(
      contractorPage.getByRole('heading', { name: /Itemized Quotations/i }),
    ).toBeVisible();
    await contractorPage.getByRole('button', { name: /\+ New Quotation/i }).first().click();
    await expect(contractorPage.getByLabel(/Construction Site/i)).toBeVisible();
    await contractorPage.getByLabel(/Construction Site/i).selectOption(projectId);
    await contractorPage.getByLabel(/Work Description/i).fill('G+1 Turnkey Residence Construction');
    await contractorPage.getByLabel(/Valid Until/i).fill('2027-12-31');
    await contractorPage.getByLabel(/Item 1 description/i).fill('Excavation & RCC Superstructure');
    await contractorPage.getByLabel(/Qty/i).fill('1000');
    await contractorPage.getByLabel(/Quote Rate \(₹\)/i).fill('500');
    await contractorPage.getByLabel(/Internal Cost \(₹\)/i).fill('412.34');
    await contractorPage.getByRole('button', { name: /Calculate & Save Quotation Draft/i }).click();
    await contractorPage.waitForURL('**/app/contractor/quotes/qt_*', { timeout: 15_000 });
    await expect(contractorPage.getByText(/QT-2026-001/i).first()).toBeVisible();
    await expect(contractorPage.getByRole('button', { name: /Issue Quotation/i })).toBeVisible();
    await contractorPage.getByRole('button', { name: /Issue Quotation/i }).click();
    await expect(contractorPage.getByRole('button', { name: /Issue Quotation/i })).toHaveCount(0);

    // 9. Customer Registers in Mobile Browser Context (390x844) & Accepts Quote -> SmartContract v1
    const custCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const custPage = await custCtx.newPage();
    attachErrorMonitor(custPage);
    await attachVirtualAuthenticator(custPage);

    await custPage.goto(inviteUrl);
    await custPage.evaluate(() => document.fonts.ready);
    await custPage.getByRole('button', { name: 'EN', exact: true }).click();
    await custPage.getByLabel(/Email address/i).fill(customerEmail);
    await custPage.getByRole('button', { name: /Create Passkey & Accept Invitation/i }).click();
    await expect(custPage.getByRole('button', { name: /Open Workspace/i })).toBeVisible({
      timeout: 25_000,
    });
    await custPage.getByRole('button', { name: /Open Workspace/i }).click();
    await custPage.waitForURL('**/app/customer**', { timeout: 25_000 });

    await expect(
      custPage.getByRole('heading', { name: /Your Home Construction Dossier/i }),
    ).toBeVisible();
    await expect(custPage.getByRole('link', { name: /Open Project Dossier/i })).toBeVisible();

    const custHomeAxe = await new AxeBuilder({ page: custPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(custHomeAxe.violations).toEqual([]);
    await custPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-customer-home-mobile.png'),
      fullPage: true,
    });

    // Customer opens project dossier, checks NO internal contractor cost leaks, accepts quote & converts to SmartContract v1
    await custPage.getByRole('link', { name: /Open Project Dossier/i }).click();
    await custPage.waitForURL(`**/app/customer/projects/${projectId}`);
    await expect(custPage.getByText('QT-2026-001')).toBeVisible();
    const custDossierText = await custPage.locator('main').innerText();
    expect(custDossierText).not.toMatch(/412\.34|4,12,340|estimatedCost/);

    await custPage.getByRole('button', { name: /Accept Quotation/i }).click();
    await expect(
      custPage.getByRole('button', { name: /Convert to SmartContract v1/i }),
    ).toBeVisible();
    await custPage.getByRole('button', { name: /Convert to SmartContract v1/i }).click();
    await expect(
      custPage.getByRole('button', { name: /Convert to SmartContract v1/i }),
    ).toHaveCount(0);

    // 10. Contractor Countersigns & Activates v1 + Issues Stage Payment Request ₹1,00,000 + Publishes Progress Update (with Private Note)
    await contractorPage.goto('/app/contractor/contracts');
    await contractorPage
      .getByRole('link', { name: /CT-2026-001/i })
      .first()
      .click();
    await expect(
      contractorPage.getByRole('button', { name: /Countersign & Activate v1/i }),
    ).toBeVisible();
    await contractorPage.getByRole('button', { name: /Countersign & Activate v1/i }).click();
    await expect(contractorPage.getByText(/Agreement v1 countersigned & active/i)).toBeVisible();

    await contractorPage.goto(`/app/contractor/projects/${projectId}`);
    // Expand Progress Updates drawer and publish update with internal private note
    await contractorPage
      .locator('summary', { hasText: /ClientConnect Daily Progress Updates/i })
      .click();
    await contractorPage.getByLabel(/Update Title/i).fill('Foundation & Plinth Completed');
    await contractorPage
      .getByLabel(/Work Completed \(Customer Visible\)/i)
      .fill('Completed M25 footing & plinth beam shuttering.');
    await contractorPage
      .getByLabel(/Current Construction Activity/i)
      .fill('Curing plinth masonry and preparing reinforcement.');
    await contractorPage
      .getByLabel(/Private Internal Site Notes/i)
      .fill('SECRET_CONTRACTOR_NOTE_DO_NOT_LEAK');
    await contractorPage.getByLabel(/Planned Work Qty/i).fill('100');
    await contractorPage.getByLabel(/Completed Work Qty/i).fill('65');
    await contractorPage.getByLabel(/Material Shortage Alert/i).fill('20mm aggregate low');
    await contractorPage.getByRole('button', { name: /Publish to Homeowner/i }).click();
    await expect(contractorPage.getByText('Foundation & Plinth Completed')).toBeVisible();
    await expect(contractorPage.getByText(/Remaining:\s*35\.0/i)).toBeVisible();

    // Expand Stage Payment Requests & issue ₹1,00,000 request
    await contractorPage.locator('summary', { hasText: /Stage Payment Requests/i }).click();
    await contractorPage.getByLabel(/Stage Title/i).fill('Plinth Milestone Stage');
    await contractorPage.getByLabel(/Amount \(₹\)/i).fill('100000');
    await contractorPage.getByRole('button', { name: /Issue Request/i }).click();
    await expect(contractorPage.getByText('PR-2026-001')).toBeVisible();

    // 11. Customer Sees Published Update (NO Private Note), then Views PR-2026-001 & Reports Payment on Payments Page
    await custPage.reload();
    await expect(custPage.getByText('Foundation & Plinth Completed')).toBeVisible();
    expect(await custPage.locator('main').innerText()).not.toContain(
      'SECRET_CONTRACTOR_NOTE_DO_NOT_LEAK',
    );

    const custDossierAxe = await new AxeBuilder({ page: custPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(custDossierAxe.violations).toEqual([]);
    await custPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-customer-dossier-mobile.png'),
      fullPage: true,
    });

    await custPage.goto('/app/customer/payments');
    await expect(custPage.getByText('PR-2026-001', { exact: true })).toBeVisible();
    await custPage.getByRole('button', { name: /\+ Report Payment/i }).click();
    await expect(custPage.getByLabel(/Amount Paid \(₹\)/i)).toBeVisible();
    await custPage.getByLabel(/Amount Paid \(₹\)/i).fill('25000');
    await custPage.getByLabel(/UTR \/ Reference Number/i).fill('UTR-E2E-25000');
    await custPage.getByRole('dialog').getByRole('button', { name: /Report External Payment/i }).click();
    await expect(custPage.getByRole('dialog')).toHaveCount(0);
    await expect(custPage.getByText('UTR-E2E-25000')).toBeVisible();

    const custPaymentsAxe = await new AxeBuilder({ page: custPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(custPaymentsAxe.violations).toEqual([]);
    await custPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '08-customer-payments-mobile.png'),
      fullPage: true,
    });

    // Customer Notifications page + Kannada switch
    await custPage.goto('/app/notifications');
    await expect(custPage.getByRole('heading', { name: /Notification Centre/i })).toBeVisible();
    const knBtn = custPage.getByRole('button', { name: 'ಕನ್ನಡ', exact: true });
    let openedMenu = false;
    if (!(await knBtn.isVisible().catch(() => false))) {
      await custPage.getByRole('button', { name: /Account & settings menu/i }).click();
      openedMenu = true;
    }
    await knBtn.click();
    if (openedMenu) {
      await custPage
        .getByRole('button', { name: /Account & settings menu|ಖಾತೆ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ ಮೆನು/i })
        .click();
    }
    await expect(custPage.getByRole('heading', { name: /ಸೂಚನೆಗಳು ಮತ್ತು ನವೀಕರಣಗಳು/i })).toBeVisible();
    await custPage.screenshot({
      path: path.join(SCREENSHOT_DIR, '09-notifications-kannada-mobile.png'),
      fullPage: true,
    });

    // 12. Customer Cannot Access Contractor or Admin Routes
    await custPage.goto('/app/admin');
    await expect(
      custPage.getByRole('heading', { name: /Access Restricted|ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ/i }),
    ).toBeVisible();
    await custPage.goto('/app/contractor');
    await expect(
      custPage.getByText(/ಅನುಮತಿ|ನಿರ್ಬಂಧ|ಸಾಧ್ಯವಾಗಲಿಲ್ಲ|denied|forbidden|restricted/i).first(),
    ).toBeVisible();

    // 13. Responsive Overflow Audit Across Mandatory Breakpoints on Customer Payments Page
    for (const width of [320, 360, 390, 430, 768, 1440]) {
      await custPage.setViewportSize({ width, height: 844 });
      await custPage.goto('/app/customer/payments');
      await expect(custPage.getByText('PR-2026-001', { exact: true })).toBeVisible();
      const hasOverflow = await custPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasOverflow, `Overflow detected on Customer Payments at ${width}px`).toBe(false);
    }

    // Contractor revokes customer access from project detail drawer & customer access becomes denied
    await contractorPage.reload();
    await contractorPage.locator('summary', { hasText: /Stage Payment Requests/i }).click();
    await expect(
      contractorPage.getByRole('button', { name: /Revoke Access/i }).first(),
    ).toBeVisible();
    await contractorPage
      .getByRole('button', { name: /Revoke Access/i })
      .first()
      .click();
    await expect(contractorPage.getByRole('button', { name: /Revoke Access/i })).toHaveCount(0);

    await custPage.goto(`/app/customer/projects/${projectId}`);
    await expect(custPage.getByText('Foundation & Plinth Completed')).toHaveCount(0);
    await expect(
      custPage.getByText(/unable to load|denied|ಪ್ರವೇಶ|ಸಾಧ್ಯವಾಗಲಿಲ್ಲ|ಅನುಮತಿ/i).first(),
    ).toBeVisible();

    // 14. Verify Remote Monitoring Evening Summary + Document Studio Templates + Standalone Below-Cost Bid on /app/contractor & /app/contractor/quotes
    await contractorPage.goto('/app/contractor');
    const supervisionTab = contractorPage.getByRole('tab', { name: /Daily Supervision/i });
    await expect(supervisionTab).toBeVisible();
    await supervisionTab.click();
    await expect(
      contractorPage.getByRole('heading', { name: /Remote Daily Monitoring/i }),
    ).toBeVisible();
    await expect(contractorPage.getByText(/Reported today/i).first()).toBeVisible();

    await contractorPage.goto('/app/contractor/quotes');
    const studioSection = contractorPage.locator('section', {
      hasText: /Document Studio Reusable Templates/i,
    });
    await studioSection
      .getByRole('button', { name: /Document Studio Reusable Templates/i })
      .click();
    await studioSection.getByRole('button', { name: /\+ New Template/i }).click();
    const tplDialog = contractorPage.getByRole('dialog');
    await expect(tplDialog.getByLabel(/Header Business Name/i)).toBeVisible();
    await tplDialog.getByLabel(/Header Business Name/i).fill('Kaveri Builders Letterhead');
    await tplDialog.getByRole('button', { name: /Save Document Template/i }).click();
    await expect(contractorPage.getByRole('dialog')).toHaveCount(0);
    await expect(studioSection.getByText('Kaveri Builders Letterhead').first()).toBeVisible();

    const bidSection = contractorPage.locator('section', {
      hasText: /Competitive Quotes & Standalone Tenders/i,
    });
    await bidSection
      .getByRole('button', { name: /Competitive Quotes & Standalone Tenders/i })
      .click();
    await bidSection.getByRole('button', { name: /\+ New Standalone Bid/i }).click();
    const bidDialog = contractorPage.getByRole('dialog');
    await expect(bidDialog.getByLabel(/Bid Title/i)).toBeVisible();
    await bidDialog.getByLabel(/Bid Title/i).fill('Whitefield Commercial Compound');
    await bidDialog.getByLabel(/Prospect \/ Client Name/i).fill('Meenakshi Logistics');
    await bidDialog.getByLabel(/Tender Scope Summary/i).fill('Precast boundary compound wall.');
    await bidDialog.getByLabel(/^Bid Qty$/i).fill('100');
    await bidDialog.getByLabel(/Bid Unit Rate \(₹\)/i).fill('150');
    await bidDialog.getByLabel(/Est\. Cost \(₹\)/i).fill('200');
    await bidDialog.getByRole('button', { name: /Save Standalone Bid Draft/i }).click();
    await expect(contractorPage.getByRole('dialog')).toHaveCount(0);
    await expect(
      bidSection.getByText(/Private ProfitGuard Warning: Below-Cost Bid Detected/i),
    ).toBeVisible();
    await bidSection.getByRole('button', { name: /Mark Prepared/i }).click();
    await expect(bidSection.getByRole('button', { name: /Submit & Lock Bid/i })).toBeVisible();
    await bidSection.getByRole('button', { name: /Submit & Lock Bid/i }).click();
    await expect(bidSection.getByRole('button', { name: /Mark Won/i })).toBeVisible();

    await custCtx.close();
    await contractorCtx.close();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
