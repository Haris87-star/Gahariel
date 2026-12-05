import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-7');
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

test.describe('Phase 7 VoiceOS (Kannada & English) + Performance E2E', () => {
  test('Full E2E: Simple Mode -> VoiceOS Mic (Simulated Browser ASR) -> Keypad -> Confirm Expense -> Briefing -> EN/KN + Mobile + Axe', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const suffix = Date.now().toString().slice(-6);
    const contractorEmail = `cont.p7.${suffix}@example.com`;

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    // Simulated W3C SpeechRecognition harness for deterministic E2E testing (labeled simulated)
    await ctx.addInitScript(() => {
      class SimulatedSpeechRecognition {
        lang = 'kn-IN';
        continuous = false;
        interimResults = false;
        maxAlternatives = 1;
        onresult: ((ev: unknown) => void) | null = null;
        onerror: ((ev: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          setTimeout(() => {
            const text = this.lang === 'kn-IN' ? 'ಸಿಮೆಂಟ್ ಖರ್ಚು 500 ನಗದು' : 'Spent 500 on cement cash';
            this.onresult?.({
              resultIndex: 0,
              results: {
                length: 1,
                0: {
                  isFinal: true,
                  0: { transcript: text, confidence: 0.96 },
                },
              },
            });
            this.onend?.();
          }, 80);
        }
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition =
        SimulatedSpeechRecognition;
    });

    const page: Page = await ctx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('401') && !txt.includes('403') && !txt.includes('404')) {
          consoleErrors.push(txt);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await attachVirtualAuthenticator(page);

    // 1. Register Contractor + Create 1 Project
    await page.goto('/register');
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByLabel(/Full name/i).fill('Basavaraj Contractor');
    await page.getByLabel(/Email address/i).fill(contractorEmail);
    await page.getByLabel(/Business name/i).fill('Kaveri Constructions');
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
        code: `KV-${suffix}`,
        name: 'Jayanagar Site',
        siteAddress: '4th Block Jayanagar',
        city: 'Bengaluru',
      },
    });
    expect(pRes.status()).toBe(201);

    // 2. Open Simple Mode and click prominent VoiceOS Mic Entry
    await page.goto('/app/contractor/simple');
    await page.getByRole('button', { name: /Speak|ಮಾತನಾಡಿ/i }).click();
    await page.waitForURL('**/app/contractor/voice', { timeout: 15_000 });

    // 3. Test Simulated Kannada Voice Recognition -> Review -> Confirm & Save
    await page.getByRole('button', { name: 'ಕನ್ನಡ', exact: true }).click();
    await page.getByRole('button', { name: /ಮಾತನಾಡಲು ಒತ್ತಿರಿ/i }).click();
    await expect(page.getByText(/ಖರ್ಚು ದಾಖಲಿಸಿ/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/₹\s?500/)).toBeVisible();
    await page.getByRole('button', { name: /ಹೌದು — ಖಚಿತಪಡಿಸಿ/i }).click();
    await expect(page.getByText(/ದೃಢೀಕರಿಸಲಾಗಿದೆ/i)).toBeVisible({ timeout: 10_000 });

    // 4. Switch to English, test Large Numeric Keypad (750) -> Review -> Confirm & Save
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await page.getByRole('button', { name: '7', exact: true }).click();
    await page.getByRole('button', { name: '5', exact: true }).click();
    await page.getByRole('button', { name: '0', exact: true }).click();
    await page.getByRole('button', { name: /Use Amount/i }).click();
    await expect(page.getByText(/₹\s?750/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Confirm & Save/i }).click();
    await expect(page.getByText(/Confirmed and saved/i)).toBeVisible({ timeout: 10_000 });

    // 5. Read Today's Evening Briefing (live ₹1,250.00 total expenses)
    await page.getByRole('button', { name: /Read Today’s Briefing/i }).click();
    await expect(page.getByText(/₹\s?1,250.*in expenses/i)).toBeVisible({ timeout: 10_000 });

    // 6. Axe WCAG 2.2 AA scan + Desktop & Mobile Viewport Screenshots
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'voiceos-desktop-1440.png'),
      fullPage: true,
    });

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);

    for (const vp of [
      { w: 768, h: 1024, name: 'voiceos-tablet-768.png' },
      { w: 430, h: 932, name: 'voiceos-mobile-430.png' },
      { w: 390, h: 844, name: 'voiceos-mobile-390.png' },
      { w: 360, h: 800, name: 'voiceos-mobile-360.png' },
      { w: 320, h: 640, name: 'voiceos-mobile-320.png' },
    ]) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at ${vp.w}px`).toBe(false);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, vp.name), fullPage: true });
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    await ctx.close();
  });
});
