# Gahariel Unified Identity, Authentication & Terminology Architecture

## 1. Architectural Principle

One canonical identity (`users.id`), one verified contact registry (`user_contacts`), one session lifecycle (`sessions`), and one server-enforced authorization model (`tenant_memberships` + role/project permissions) serve the entire Gahariel ecosystem:

- Public Website (`apps/web`)
- Authenticated Web Workspaces (`apps/web`)
- Native Flutter Android Application (`apps/mobile`, `com.gahariel.app` / `com.gahariel.app.qa`)
- Shared Cloudflare Workers Backend (`apps/api`) & D1 Database

Authentication establishes **who** the user is. Authorization determines **what** that user can access. Switching login method never elevates role or crosses tenant boundaries.

## 2. Server-Authoritative Ordinary-User Auth Channels (`authChannels`)

`GET /api/v1/auth/me` exposes `authChannels`:

```json
{
  "passkey": true,
  "emailOtp": false,
  "smsOtp": false,
  "whatsappOtp": false
}
```

- Ordinary users see **Passkey** and **Continue with Email** on both Web and Native Android.
- When `emailOtp: false`, **Continue with Email** is clearly marked as unavailable in this environment (never simulated, never claims a code was sent).
- **SMS** and **WhatsApp** schemas (`otpChannelSchema`), database migration (`0020_whatsapp_otp_channel.sql`), and backend routes remain intact and extensible, but are **hidden from ordinary users** until their providers are configured and verified.
- OTP-only sessions (`otp_email`, `otp_sms`, `otp_whatsapp`) are strictly blocked from `/app/admin/*`, subscription grants, suspension, and passkey step-up (`requireRecentAuth`).

## 3. Missing External Dependency for Live Email Delivery

Zero email, SMS, or WhatsApp delivery bindings or API keys are currently configured in `apps/api/wrangler.toml` or Wrangler secrets.

Lowest-cost secure path when authorized by the founder:

1. **Option A (lowest cost, ₹0 to start):** Resend free tier (`3,000` emails/month, `100`/day) via HTTPS `fetch` with Wrangler secrets `RESEND_API_KEY`, `OTP_PEPPER_SECRET`, and a verified sender domain.
2. **Option B (Cloudflare-native):** Cloudflare Email Service (`send_email` binding) once a custom domain is attached to the account.

Never invent credentials, simulate email delivery, or log/return OTP codes in HTTP responses.

## 4. Terminology Policy (User-Facing Language)

| Internal / Technical Term      | Approved User-Facing Copy (EN)               | Approved User-Facing Copy (KN)  |
| ------------------------------ | -------------------------------------------- | ------------------------------- |
| `Passwordless WebAuthn`        | `Sign in with Passkey`                       | `ಪಾಸ್‌ಕೀ ಮೂಲಕ ಲಾಗಿನ್ ಮಾಡಿ`          |
| `128-bit recovery code`        | `Account recovery code` (only on `/recover`) | `ಖಾತೆ ಮರುಪಡೆಯುವಿಕೆ ಕೋಡ್`             |
| `CSRF token invalid`           | `Your session needs to be refreshed.`        | `ನಿಮ್ಮ ಸೆಷನ್ ಅನ್ನು ನವೀಕರಿಸಬೇಕಾಗಿದೆ.`    |
| `Offline Sync Queue`           | `Pending updates`                            | `ಬಾಕಿ ಇರುವ ನವೀಕರಣಗಳು`            |
| `Android Credential Manager`   | `device passkey`                             | `ಫೋನ್ ಪಾಸ್‌ಕೀ`                    |
| `WebAuthn verification failed` | `We couldn't verify your sign-in.`           | `ನಿಮ್ಮ ಲಾಗಿನ್ ಪರಿಶೀಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.` |

## 5. Evidence-Based Status Matrix

| Capability                                        | Status                                                   | Evidence / Blocker                                                               |
| ------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Backend identity, RBAC & tenant isolation         | `IMPLEMENTED` / `AUTOMATED-TESTED` / `SECURITY-VERIFIED` | `d1-auth-rbac.test.ts` + `webauthn-error-mapping.test.ts` pass                   |
| Derived `csrfToken` on session creation/rotation  | `IMPLEMENTED` / `AUTOMATED-TESTED`                       | Returned by all 5 auth endpoints + `POST /auth/otp/verify`                       |
| Server-authoritative `authChannels` on `/auth/me` | `IMPLEMENTED` / `AUTOMATED-TESTED`                       | Zod `authChannelsSchema` + `auth.ts` + Web + Flutter                             |
| Passkey auth (Web + Native Android)               | `IMPLEMENTED` / `AUTOMATED-TESTED`                       | Physical native passkey `BLOCKED` on plain-HTTP LAN                              |
| Email OTP (UI + backend + security)               | `IMPLEMENTED` / `BLOCKED` (delivery)                     | Shows honest unavailable state until `RESEND_API_KEY` / Email binding authorized |
| SMS & WhatsApp OTP                                | `IMPLEMENTED` (extensible, hidden)                       | Hidden from ordinary users until providers configured & verified                 |
| Terminology cleanup (EN/KN)                       | `IMPLEMENTED` / `AUTOMATED-TESTED`                       | Zero `128-bit` / `WebAuthn` / `Offline Sync Queue` strings in ordinary user UI   |
| Physical-device visual & login acceptance         | `BLOCKED`                                                | Vivo V2348 screen locked + awaiting approval of updated APK SHA-256              |
