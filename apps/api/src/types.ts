import type { MembershipSummary, UserProfile } from '@gahariel/schemas';

export interface ApiBindings {
  APP_ENV?: string;
  APP_VERSION?: string;
  STORAGE_MODE?: string;
  PUBLIC_PROFILES_ENABLED?: string;
  ALLOWED_ORIGIN?: string;
  RP_ID?: string;
  RP_NAME?: string;
  EXPECTED_ORIGIN?: string;
  ANDROID_APK_KEY_HASHES?: string;
  REGISTRATION_MODE?: string;
  TESTER_ACCESS_CODE_SHA256?: string;
  FOUNDER_BOOTSTRAP_TOKEN_SHA256?: string;
  FOUNDER_BOOTSTRAP_EXPIRES_AT?: string;
  OTP_CHANNEL_MODE?: string;
  OTP_PEPPER_SECRET?: string;
  LOCAL_DEV_OTP_CONSOLE?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  ASSETS?: Fetcher;
  DB?: D1Database;
  MEDIA_DB?: D1Database;
}

export interface SessionContext {
  id: string;
  userId: string;
  activeTenantId: string | null;
  authMethod:
    | 'passkey'
    | 'password'
    | 'recovery_code'
    | 'bootstrap'
    | 'invite_enroll'
    | 'otp_sms'
    | 'otp_whatsapp'
    | 'otp_email';
  recentAuthAt: string;
  idleExpiresAt: string;
  expiresAt: string;
  csrfSecretHash: string;
}

export interface ApiVariables {
  requestId: string;
  user?: UserProfile;
  session?: SessionContext;
  activeMembership?: MembershipSummary | null;
  memberships?: MembershipSummary[];
}

export type AppEnv = {
  Bindings: ApiBindings;
  Variables: ApiVariables;
};
