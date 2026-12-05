# Gahariel — Android Packaging, Signing & Encrypted Key Backup Guide

## 1. Architecture Summary

- **Packaging Architecture:** Google Trusted Web Activity (TWA) using `com.google.androidbrowserhelper:androidbrowserhelper:2.5.0` (`android/`).
- **Package ID:** `com.gahariel.app`
- **Version:** `0.11.0-private-beta` (`versionCode: 1100`)
- **SDK:** `minSdk 24`, `compileSdk 35`, `targetSdk 35`
- **Display Names:** `Gahariel` (`en`), `ಗಹಾರಿಯೆಲ್` (`kn`)
- **Digital Asset Links:** `/.well-known/assetlinks.json` (served both as static asset and Hono route)

## 2. Owner-Controlled Signing Key Policy

- **Keystore Location (Off-Repo):** `C:\Users\Harish\.gahariel-android\gahariel-release.jks`
- **Key Alias:** `gahariel` (RSA 2048-bit, SHA256withRSA)
- **Certificate SHA-256 Fingerprint:**  
  `9F:5B:F4:CE:6F:5F:99:94:44:FE:14:CA:0C:A1:C0:24:5E:6E:6C:40:60:DD:59:15:88:83:64:5F:5A:CC:ED:92`
- **Strict Git Hygiene:** `*.jks`, `*.keystore`, `keystore.properties`, `*.apk`, and `*.aab` are excluded in `.gitignore`. Never commit signing keys or passwords.

## 3. Encrypted Backup & Recovery Instructions (Founder Action)

> **CRITICAL:** If you lose `gahariel-release.jks` (or its password) without Play App Signing enrolled, you cannot publish updates to `com.gahariel.app` under the same signature.

1. Create an encrypted archive containing:
   - `C:\Users\Harish\.gahariel-android\gahariel-release.jks`
   - `C:\Users\Harish\.gahariel-android\keystore-pass.txt`
2. Encrypt with AES-256 (e.g., 7-Zip `7z a -p -mhe=on gahariel-keystore-backup.7z ...` or BitLocker-encrypted USB + password manager entry).
3. Store the encrypted backup in **two** independent offline/cloud locations (e.g., encrypted USB drive + password manager vault), separate from the development laptop.
4. Once `docs/URL_MIGRATION_RUNBOOK.md` cutover to `https://gahariel.gahariel-api.workers.dev` is complete, rebuild the TWA targeting the new origin:
   ```powershell
   cd android
   gradle assembleRelease bundleRelease -PtwaHost=gahariel.gahariel-api.workers.dev --no-daemon
   ```
