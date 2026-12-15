# Android Performance & Compatibility Report — Typing Thalaiva

- **Verified Devices & Emulators:**
  - **Android 16 Emulator (`emulator-5554`, `medium_phone`, API 36):** `test_emu_run87_live.js --local-only` (`4/4` local checks PASSED, zero FATAL or `SCHEDULE_EXACT_ALARM` logcat errors).
  - **Motorola Edge 50 Pro (`ZD222M4BQ7`, Android 16 / SDK 36, `1220x2712`):** Run #92 & Run #97 release APKs installed & launched cleanly; Home & Profile screens verified.
- **Older/Budget Device Optimizations (Verified in `www/index.html`):**
  - Removed infinite `flamePulse` animation and replaced 12 `transition: all` rules with non-layout transitions (`transform`, `opacity`, `background-color`, `box-shadow`).
  - Added `touch-action: manipulation` (removes 300ms tap delay) and `@media (prefers-reduced-motion: reduce)`.
- **Not Tested:** Physical device running minimum SDK (`minSdkVersion 24` / Android 7.0); tested on Android 16 only.
