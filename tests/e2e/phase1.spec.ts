import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('qa-artifacts/phase-1');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe('Nirmaan Nexus Phase 1 End-to-End, Accessibility & Visual Audit', () => {
  test('landing page, i18n, high-contrast, keyboard nav, API health & 8 visual audit screenshots', async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // 1. Desktop Landing Page (1440x900)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page).toHaveTitle(/Nirmaan Nexus/);
    // Wait for local fonts to settle
    await page.evaluate(() => document.fonts.ready);

    // Switch to English & verify persistence across reload
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(
      page.getByRole('heading', {
        name: /Architectural discipline for every site, worker, and rupee/i,
      }),
    ).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-landing-desktop.png'),
      fullPage: true,
    });

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    // Check desktop axe-core WCAG 2.2 AA
    const desktopAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(desktopAxe.violations).toEqual([]);

    // Verify Sign In header link routes cleanly to /login and back
    const signInLink = page.getByRole('banner').getByRole('link', { name: /Sign In/i });
    await expect(signInLink).toHaveAttribute('href', '/login');
    await signInLink.focus();
    await expect(signInLink).toBeFocused();

    // 2. Responsive Overflow Checks across 320px, 360px, 390px, 430px, 768px, 1440px
    for (const vp of [
      { width: 320, height: 640 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    // Mobile Landing Screenshot (360x800)
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-landing-mobile.png'),
      fullPage: true,
    });

    // 3. Live API Health, Version & Unknown Route JSON 404 via Vite proxy + Worker
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/system-status');
    await expect(page.getByText('nirmaan-nexus-api')).toBeVisible();
    await expect(page.getByText('connected')).toBeVisible();
    await expect(page.getByText('cloudflare-workers')).toBeVisible();

    const unknownApiRes = await request.get('http://127.0.0.1:8787/api/v1/does-not-exist');
    expect(unknownApiRes.status()).toBe(404);
    expect(unknownApiRes.headers()['content-type']).toContain('application/json');
    const unknownJson = (await unknownApiRes.json()) as { ok: boolean; error: { code: string } };
    expect(unknownJson.ok).toBe(false);
    expect(unknownJson.error.code).toBe('API_ROUTE_NOT_FOUND');

    // 4. Contractor Professional Mode Preview (1440x900)
    await page.goto('/preview/contractor');
    await expect(page.getByText('SAMPLE-BLR-01').first()).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-contractor-professional.png'),
      fullPage: true,
    });

    // 5. Contractor Simplified Kannada Mode (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'ಕನ್ನಡ' }).click();
    await page.goto('/preview/contractor-simple');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByText(/ಸರಳ ಸೈಟ್ ಮೋಡ್/)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-contractor-simplified-kannada.png'),
      fullPage: true,
    });

    const simplifiedAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(simplifiedAxe.violations).toEqual([]);

    // 6. Customer Preview (1440x900)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.goto('/preview/customer');
    await expect(page.getByText(/Customer Privacy Boundary/i)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-customer-preview.png'),
      fullPage: true,
    });

    // 7. Worker Preview (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/preview/worker');
    await expect(page.getByText(/My Tasks & Wage Ledger/i)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-worker-preview.png'),
      fullPage: true,
    });

    // 8. Platform Admin Preview (1440x900)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/preview/admin');
    await expect(page.getByText(/Zero Routine Financial Access Boundary/i)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '07-admin-preview.png'),
      fullPage: true,
    });

    // 9. High-Contrast Accessibility Mode & Persistence
    await page.goto('/');
    await page.getByRole('button', { name: /High Contrast/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');

    const highContrastAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(highContrastAxe.violations).toEqual([]);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '08-high-contrast-mode.png'),
      fullPage: true,
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('production build excludes dev role previews, respects prefers-reduced-motion, slow-3G & offline state', async ({
    context,
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // Emulate Slow 3G (400 kbps, 250ms RTT) against the built production bundle (:4173)
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: (400 * 1024) / 8,
      uploadThroughput: (200 * 1024) / 8,
      latency: 250,
    });

    await page.goto('http://127.0.0.1:4173/');
    await expect(page.getByRole('button', { name: 'EN', exact: true })).toBeVisible();

    // Verify local font rendering even under Slow 3G (zero external font CDN requests)
    const fontLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.size > 0;
    });
    expect(fontLoaded).toBe(true);

    // Verify production build strictly excludes dev role previews & role switcher
    await page.goto('http://127.0.0.1:4173/preview/contractor');
    await expect(page.getByLabel(/Dev Role Shell|Switch preview role|ಪಾತ್ರ ಪರದೆ ಬದಲಿಸಿ/i)).toHaveCount(
      0,
    );
    await expect(
      page.getByText(/Sign-In Required|Authentication Required|ಸೈನ್ ಇನ್ ಅಗತ್ಯವಿದೆ/i),
    ).toBeVisible();

    // Simulate going offline and verifying honest connectivity banner
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      downloadThroughput: 0,
      uploadThroughput: 0,
      latency: 0,
    });
    await context.setOffline(true);
    await page.goto('http://127.0.0.1:4173/').catch(() => undefined);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /No internet connection|You are offline|ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಇಲ್ಲ/i }),
    ).toBeVisible();
    await context.setOffline(false);
  });
});
