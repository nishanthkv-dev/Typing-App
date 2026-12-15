# Android UI/UX & Accessibility Audit — Typing Thalaiva

- **Brand & Visual System:** Royal navy, gold, red, and clean white with adaptive `#hdrBrandLogo` (`logo-light.png` on Light theme, `logo-dark.png` on Dark/Gold themes).
- **Verified Viewports & Accessibility:**
  - `run_playwright_qa.js` (`82/82 PASSED`): Verified `320x640`, `360x740`, `412x915`, `740x360`, `915x412`, `1024x768`, `1366x768` (`100%` width, `0px` horizontal overflow, `WCAG >= 4.5:1` contrast across White/Black/Golden themes, `48px` Line mode buttons, `36px` general touch targets, `prefers-reduced-motion` & `touch-action: manipulation`).
  - `test_coupon_lifecycle_and_modal.js` (`3/3` modal checks): Verified `#googleOnboardingModal` centered in viewport (`320x568`, `360x640`, `1280x800`) and restricted to Profile tab (`profileOnly: true`).
  - Real Motorola Edge 50 Pro (Android 16) visual screenshots confirmed clean status-bar insets and layout.
