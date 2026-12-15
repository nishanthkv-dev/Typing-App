# Android Security & Permissions Audit — Typing Thalaiva

- **Merged Manifest Permissions (After `SCHEDULE_EXACT_ALARM` Removal):**
  - `android.permission.INTERNET`: Required for Firebase Auth & `typing-thalaiva-backend` HTTPS APIs.
  - `android.permission.POST_NOTIFICATIONS`: Practice reminders / local notifications (Android 13+ runtime prompt).
  - `android.permission.VIBRATE`: Haptic/notification feedback.
  - `android.permission.RECEIVE_BOOT_COMPLETED`: Reschedule local reminders on device reboot.
  - `android.permission.WAKE_LOCK` / `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`: Standard AndroidX/Capacitor internal permissions.
  - **Removed:** `android.permission.SCHEDULE_EXACT_ALARM` (via `tools:node="remove"`).
- **Application & WebView Hardening (Verified by Source Inspection & Playwright `ITEM_13`):**
  - `android:allowBackup="false"`, `dataExtractionRules` & `fullBackupContent` configured.
  - `capacitor.config.json`: `androidScheme: "https"`, `webContentsDebuggingEnabled: false`, no cleartext traffic.
  - `MainActivity.java`: Only `MainActivity` is `android:exported="true"`; `FileProvider` is `exported="false"`.
  - Release build uses R8/ProGuard & `isDebuggable = false`.
