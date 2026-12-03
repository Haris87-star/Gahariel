/**
 * Builds user-initiated sharing URLs (WhatsApp deep link & origin link) without
 * embedding private financial details or credentials. Sharing occurs strictly
 * when the user manually activates the share button.
 */
export function buildShareOriginUrl(relativePath: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://nirmaan-nexus-staging.nirmaan-api.workers.dev';
  return `${origin}${relativePath.startsWith('/') ? relativePath : `/${relativePath}`}`;
}

export function buildManualWhatsAppShareUrl(message: string, pathToShare: string): string {
  const fullUrl = buildShareOriginUrl(pathToShare);
  const text = `${message}\n${fullUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
