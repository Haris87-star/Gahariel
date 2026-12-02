/**
 * Development role previews are strictly gated out of production builds.
 * Vite replaces `import.meta.env.DEV` at compile time (`false` during `vite build`).
 */
export function isDevPreviewsEnabled(): boolean {
  return import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_PREVIEWS === 'true';
}
