# Gahariel — Google Play Publishing Readiness Checklist & Store Listing

**Package ID:** `com.gahariel.app`  
**Version:** `0.11.0-private-beta` (`versionCode: 1100`)  
**Target SDK:** Android 15 (`targetSdk 35`, `minSdk 24`)  
**Status:** Prepared for future Play Console submission — **STOPPED before registration fee payment, public upload, or billing activation**

---

## 1. Google Play Publishing Checklist

| Gate                                      | Requirement                                                              | Current Status & Action Required                                                                                                                                                                    |
| :---------------------------------------- | :----------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Developer Account & Verification**   | Google Play Console account + identity/DUNS verification                 | **Pending Founder Authorization:** Do NOT pay registration fee or submit without founder approval.                                                                                                  |
| **2. Target API Level**                   | `targetSdk >= 35` for new app submissions                                | **Ready:** `compileSdk 35`, `targetSdk 35` configured in `android/app/build.gradle`.                                                                                                                |
| **3. App Signing (AAB)**                  | Signed `.aab` + Play App Signing enrollment                              | **Ready:** `Gahariel.aab` signed with owner-controlled RSA-2048 release key (`C:\Users\Harish\.gahariel-android\gahariel-release.jks`). Enroll in Play App Signing upon first upload.               |
| **4. Digital Asset Links**                | Verified TWA ownership at `/.well-known/assetlinks.json`                 | **Ready in Repo:** `apps/web/public/.well-known/assetlinks.json` & API route `/.well-known/assetlinks.json` configured with `com.gahariel.app` and release SHA-256 fingerprint.                     |
| **5. Canonical Branded Origin**           | Final production HTTPS URL (`https://gahariel.gahariel-api.workers.dev`) | **Pending Founder Subdomain Cutover:** See `docs/URL_MIGRATION_RUNBOOK.md`. Rebuild `.apk`/`.aab` with `-PtwaHost=gahariel.gahariel-api.workers.dev` after cutover before Play upload.              |
| **6. Privacy Policy**                     | Publicly accessible HTTPS Privacy Policy URL                             | **Pending Legal Review:** 12 bilingual privacy policies exist in-app; host a public unauthenticated `/privacy` page and obtain qualified Indian counsel (DPDP Act 2023) sign-off.                   |
| **7. Data Safety Form**                   | Accurate disclosure of collected data & encryption                       | **Prepared:** Collects name, email/phone, WebAuthn public-key credentials, and construction project/ledger records. Zero Aadhaar/PAN/biometric templates, zero third-party ad SDKs, TLS in transit. |
| **8. Account Deletion**                   | In-app + external web deletion URL                                       | **In-App Ready:** 30-day deletion grace flow exists in `CommercialPrivacyHubPage`. Add public web deletion instructions URL before Play submission.                                                 |
| **9. Closed Testing**                     | 12+ opted-in testers for 14 continuous days (personal accounts)          | **Pending Founder Execution:** Not required if registered as an Organization (with DUNS).                                                                                                           |
| **10. Store Graphics**                    | 512x512 icon, 1024x500 feature graphic, phone screenshots (`390x844`)    | **Partial:** 512x512 icon ready (`apps/web/public/icons/icon-512.png`); capture final screenshots after branded URL cutover.                                                                        |
| **11. App Access / Reviewer Credentials** | Play reviewer test instructions for gated login                          | **Pending:** Provide dedicated non-privileged reviewer credentials / passkey / access-code instructions in Play Console App Access section.                                                         |

---

## 2. Verified Store Listing Copy (English & Kannada)

> All claims below reflect strictly verified, implemented functionality in `0.11.0-private-beta`.

### English Listing

- **App Name:** `Gahariel`
- **Short Description (<=80 chars):**  
  `Kannada & English construction OS: quotes, ScopeLock, labour, wages & ProfitGuard.`
- **Full Description:**  
  Gahariel (ಗಹಾರಿಯೆಲ್) — _Intelligence. Integrity. Infinity._

  Gahariel is a bilingual (Kannada & English) construction management platform built for contractors, site supervisors, workers, suppliers, and homeowners.

  **Verified Capabilities:**
  - **Quotation & SmartContract:** Prepare itemised quotations, convert accepted quotes into versioned digital agreements, and track customer approvals.
  - **ScopeLock:** Record and approve scope changes and variation orders with transparent rupee-exact (integer paise) accounting.
  - **ProfitGuard:** Track contracted value, committed expenses, supplier payables, and worker wages separately from estimates.
  - **LabourTrack & Complete Construction Trades:** Manage 26+ construction trades (Mason, Maistri/Crew Leader, Bar Bender/Steel Fixer, Shuttering Carpenter, Scaffolder, Concrete Worker, Waterproofing, Granite/Flooring, POP/Gypsum, Fabricator, JCB/Excavation, HVAC, Aluminium/Glass, Demolition, Borewell, Equipment Operator, Site Security, Electrician, Plumber, Painter, Tile Worker, Welder) plus contractor-defined custom trades and multi-skills, daily attendance, advances, and weekly wage settlements.
  - **MaterialPulse & Saturday Accounts:** Track supplier credit purchases, deliveries, payables, and weekly Saturday business cash reviews.
  - **BuildingLife & Warranty Tracking:** Track physical construction completion (with concealed-work inspection safeguards), separate customer handover acknowledgement, returning-customer engagements on a permanent building record, and warranty/defect rectification costs.
  - **Kannada VoiceOS & Guided Touch Mode:** High-contrast Imperial Noir interface with oversized numeric keypads and Kannada/English voice draft entry requiring explicit confirmation.
  - **Offline Queue & Data Freedom Exports:** Queue site entries offline with automatic sync on reconnection and export records to `.xlsx`, `.csv`, `.json`, and `.zip`.

  _Note: Digital handover and agreements in Gahariel record project participants' confirmations and do not replace government completion/occupancy certificates or licensed structural engineering sign-off._

### Kannada Listing (ಕನ್ನಡ)

- **App Name:** `ಗಹಾರಿಯೆಲ್`
- **Short Description (<=80 chars):**  
  `ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್ ನಿರ್ಮಾಣ ಆ್ಯಪ್: ಕೊಟೇಶನ್, ಕೂಲಿ, ಖರ್ಚು, ಲಾಭ ಮತ್ತು ಹಸ್ತಾಂತರ.`
- **Full Description:**  
  ಗಹಾರಿಯೆಲ್ (Gahariel) — _ಬುದ್ಧಿವಂತಿಕೆ. ಪ್ರಾಮಾಣಿಕತೆ. ಅನಂತತೆ._

  ಗುತ್ತಿಗೆದಾರರು, ಸೈಟ್ ಮೇಲ್ವಿಚಾರಕರು, ಕಾರ್ಮಿಕರು, ಸಪ್ಲೈಯರ್‌ಗಳು ಮತ್ತು ಮನೆ ಮಾಲೀಕರಿಗಾಗಿ ನಿರ್ಮಿಸಲಾದ ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್ ನಿರ್ಮಾಣ ನಿರ್ವಹಣಾ ವೇದಿಕೆ.

  **ಪ್ರಮುಖ ಸೌಲಭ್ಯಗಳು:**
  - **ಕೊಟೇಶನ್ ಮತ್ತು ಒಪ್ಪಂದಗಳು:** ವಿವರವಾದ ಕೊಟೇಶನ್ ತಯಾರಿಸಿ, ಗ್ರಾಹಕರ ಒಪ್ಪಿಗೆಯೊಂದಿಗೆ ಡಿಜಿಟಲ್ ಒಪ್ಪಂದವಾಗಿ ಪರಿವರ್ತಿಸಿ.
  - **ScopeLock (ಕೆಲಸದ ಬದಲಾವಣೆಗಳು):** ಹೆಚ್ಚುವರಿ ಕೆಲಸ ಮತ್ತು ಬದಲಾವಣೆಗಳನ್ನು ಗ್ರಾಹಕರ ಒಪ್ಪಿಗೆಯೊಂದಿಗೆ ನಿಖರವಾಗಿ ದಾಖಲಿಸಿ.
  - **ProfitGuard (ಲಾಭ-ವೆಚ್ಚ):** ಅಂದಾಜು, ಒಪ್ಪಂದದ ಮೊತ್ತ, ಖರ್ಚು ಮತ್ತು ಬಾಕಿ ಪಾವತಿಗಳನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ನೋಡಿ.
  - **LabourTrack ಮತ್ತು ಎಲ್ಲಾ ನಿರ್ಮಾಣ ವೃತ್ತಿಗಳು:** ಮೇಸ್ತ್ರಿ, ಮೈಸ್ತ್ರಿ, ಬಾರ್ ಬೆಂಡರ್ (ಕಬ್ಬಿಣದ ಕೆಲಸ), ಶಟರಿಂಗ್ ಬಡಗಿ, ಸ್ಕ್ಯಾಫೋಲ್ಡರ್, ಕಾಂಕ್ರೀಟ್, ವಾಟರ್‌ಪ್ರೂಫಿಂಗ್, ಗ್ರಾನೈಟ್, ಜಿಪ್ಸಮ್, ಫ್ಯಾಬ್ರಿಕೇಟರ್, ಜೆಸಿಬಿ ಆಪರೇಟರ್, ಬೋರ್‌ವೆಲ್, ಸೆಕ್ಯೂರಿಟಿ ಸೇರಿದಂತೆ 26+ ವೃತ್ತಿಗಳು, ಕಸ್ಟಮ್ ಕೆಲಸಗಳು, ಹಾಜರಾತಿ, ಮುಂಗಡ ಮತ್ತು ವಾರದ ಕೂಲಿ ಲೆಕ್ಕ.
  - **BuildingLife ಮತ್ತು ವಾರಂಟಿ ದಾಖಲೆ:** ಕಾಮಗಾರಿ ಪೂರ್ಣಗೊಳಿಸುವಿಕೆ, ಗ್ರಾಹಕರ ಹಸ್ತಾಂತರ ಒಪ್ಪಿಗೆ, ಮರು-ನವೀಕರಣ ಕಾಮಗಾರಿಗಳು ಮತ್ತು ವಾರಂಟಿ ದುರಸ್ತಿ ವೆಚ್ಚಗಳ ದಾಖಲೆ.
  - **ಸುಲಭ ಕನ್ನಡ ಮೋಡ್ ಮತ್ತು ಆಫ್‌ಲೈನ್ ಸಿಂಕ್:** ದೊಡ್ಡ ಅಂಕಿಗಳ ಕೀಪ್ಯಾಡ್, ಕನ್ನಡ ಧ್ವನಿ ಕರಡು ಮತ್ತು ನೆಟ್‌ವರ್ಕ್ ಇಲ್ಲದಿದ್ದಾಗ ಆಫ್‌ಲೈನ್ ಉಳಿಸುವಿಕೆ.

---

## 3. Direct Private APK Distribution & Android Verification Notes

- **Private Beta Sideloading (`Gahariel.apk`):**
  1. Transfer `Gahariel.apk` securely to the founder's Android device.
  2. Enable **Install unknown apps** for the file manager/browser used, install `Gahariel.apk`, and verify the app icon shows **Gahariel** (`ಗಹಾರಿಯೆಲ್` in Kannada locale).
  3. **Android Developer Verification / Play Protect:** On newer Android versions (Android 14/15/16+) and Google Play Protect, sideloaded APKs signed with a newly created self-signed certificate may show a one-time **"Play Protect scan"** or **"Unknown developer"** prompt until the app is enrolled in Google Play Console / Android Developer Verification.
  4. **Never bypass** Play Protect, TLS, or Digital Asset Links verification.
