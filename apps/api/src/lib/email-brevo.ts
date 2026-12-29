import { ApiHttpError } from './d1.js';
import type { ApiBindings } from '../types.js';

export const BREVO_SMTP_EMAIL_API_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_REQUEST_TIMEOUT_MS = 8_000;

export function isBrevoEmailConfigured(env?: ApiBindings): boolean {
  if (!env) return false;
  const apiKey = env.BREVO_API_KEY?.trim() ?? '';
  const senderEmail = env.BREVO_SENDER_EMAIL?.trim() ?? '';
  const pepper = env.OTP_PEPPER_SECRET?.trim() ?? '';
  return apiKey.length >= 16 && senderEmail.includes('@') && pepper.length >= 16;
}

export interface SendBrevoOtpEmailParams {
  env: ApiBindings;
  toEmail: string;
  code: string;
  ttlMinutes: number;
  purpose: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Sends a transactional 6-digit verification code via Brevo's HTTPS API.
 * Cloudflare Workers cannot open raw SMTP sockets (port 587 STARTTLS),
 * so Brevo REST API is used with Worker secret `BREVO_API_KEY`.
 * Never logs the API key or verification code.
 */
export async function sendBrevoOtpEmail(params: SendBrevoOtpEmailParams): Promise<void> {
  const apiKey = params.env.BREVO_API_KEY?.trim();
  const senderEmail = params.env.BREVO_SENDER_EMAIL?.trim();
  const senderName = params.env.BREVO_SENDER_NAME?.trim() || 'Gahariel';

  if (!apiKey || !senderEmail) {
    throw new ApiHttpError(
      503,
      'OTP_PROVIDER_DISABLED',
      'Email verification is not configured in this environment.',
      {
        messageKn: 'ಇಮೇಲ್ ಪರಿಶೀಲನೆ ಈ ಪರಿಸರದಲ್ಲಿ ಇನ್ನೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ.',
      },
    );
  }

  const safeCode = escapeHtml(params.code);
  const subject = 'Gahariel Verification Code / ಗಹಾರಿಯೆಲ್ ಪರಿಶೀಲನಾ ಕೋಡ್';
  const textContent = [
    `Your Gahariel verification code is: ${params.code}`,
    '',
    `This code expires in ${params.ttlMinutes} minutes. Do not share it with anyone.`,
    `If you did not request this code, you can safely ignore this email.`,
    '',
    `ನಿಮ್ಮ ಗಹಾರಿಯೆಲ್ ಪರಿಶೀಲನಾ ಕೋಡ್: ${params.code}`,
    `ಈ ಕೋಡ್ ${params.ttlMinutes} ನಿಮಿಷಗಳಲ್ಲಿ ಅವಧಿ ಮುಗಿಯುತ್ತದೆ. ಇದನ್ನು ಯಾರೊಂದಿಗೂ ಹಂಚಿಕೊಳ್ಳಬೇಡಿ.`,
  ].join('\n');

  const htmlContent = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#101113;color:#F1EDE6;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#242528;border:1px solid rgba(198,164,119,0.45);border-radius:10px;padding:28px;">
      <tr>
        <td>
          <div style="font-size:13px;letter-spacing:2.4px;color:#C6A477;font-weight:700;text-transform:uppercase;">GAHARIEL</div>
          <h1 style="margin:12px 0 8px;font-size:22px;color:#F1EDE6;">Verification Code</h1>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#cfcac2;">
            Enter this one-time code to continue signing in. It expires in ${params.ttlMinutes} minutes.
          </p>
          <div style="margin:0 0 18px;padding:16px;text-align:center;background:#101113;border:1px solid #C6A477;border-radius:8px;font-size:32px;letter-spacing:8px;font-weight:700;color:#C6A477;">
            ${safeCode}
          </div>
          <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#cfcac2;">
            ನಿಮ್ಮ ಗಹಾರಿಯೆಲ್ ಪರಿಶೀಲನಾ ಕೋಡ್ ಮೇಲೆ ನೀಡಲಾಗಿದೆ. ಇದು ${params.ttlMinutes} ನಿಮಿಷಗಳಲ್ಲಿ ಅವಧಿ ಮುಗಿಯುತ್ತದೆ. ಈ ಕೋಡ್ ಅನ್ನು ಯಾರೊಂದಿಗೂ ಹಂಚಿಕೊಳ್ಳಬೇಡಿ.
          </p>
          <p style="margin:16px 0 0;font-size:12px;color:#929395;">
            If you did not request this email, please ignore it safely.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), BREVO_REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(BREVO_SMTP_EMAIL_API_URL, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: params.toEmail }],
        subject,
        textContent,
        htmlContent,
        tags: ['gahariel-otp', params.purpose],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new ApiHttpError(
        503,
        'EMAIL_DELIVERY_FAILED',
        'We could not deliver your verification email right now. Please try again shortly.',
        {
          messageKn:
            'ಪರಿಶೀಲನಾ ಇಮೇಲ್ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
          details: { providerStatus: res.status },
        },
      );
    }
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    throw new ApiHttpError(
      503,
      'EMAIL_DELIVERY_FAILED',
      'We could not deliver your verification email right now. Please try again shortly.',
      {
        messageKn:
          'ಪರಿಶೀಲನಾ ಇಮೇಲ್ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      },
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
