import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('PWA Manifest & Service Worker integrity', () => {
  const publicDir = path.resolve('apps/web/public');

  it('manifest.webmanifest is valid JSON with required icons present on disk', () => {
    const manifestPath = path.join(publicDir, 'manifest.webmanifest');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };

    expect(manifest.name).toContain('Nirmaan Nexus');
    expect(manifest.short_name).toBe('Nirmaan Nexus');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#101113');
    expect(manifest.background_color).toBe('#101113');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconDiskPath = path.join(publicDir, icon.src.replace(/^\//, ''));
      expect(fs.existsSync(iconDiskPath)).toBe(true);
      expect(fs.statSync(iconDiskPath).size).toBeGreaterThan(0);
    }
  });

  it('service worker explicitly skips /api/ routes from caching', () => {
    const swCode = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
    expect(swCode).toContain("url.pathname.startsWith('/api/')");
    expect(swCode).toContain('caches.delete');
  });
});
