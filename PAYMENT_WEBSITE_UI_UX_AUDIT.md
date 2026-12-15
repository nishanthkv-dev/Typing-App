# Typing Thalaiva — Payment Website UI/UX Audit

- **Brand & Visual System:** Royal navy (`#0f172a` / `#1e3a8a`), gold (`#f59e0b`), and clean white surfaces (`#ffffff` / `#f8fafc`) with adaptive `logo-light.png` & `logo-dark.png`.
- **Audited & Improved Surfaces (`backend/web_portal.html` & `docs/index.html`):**
  1. **Landing & Course Catalogue:** 6 active courses from `GET /api/courses` with slashed MRP (`<del>`), discounted price, and `SAVE %` badges.
  2. **Google-Only Student Sign-In:** Single-click Firebase Google Sign-In (`?signin=1` / `?from=app` auto-prompts sign-in first).
  3. **Checkout Price Breakdown:** Displays Course Title, Description, Original MRP, Course Price, Coupon Discount, Final Payable Amount, Order Reference, Payment Method (`PhonePe`), and verification notice.
  4. **Payment State Recovery & Duplicate-Submit Prevention:** Disables `#btnWebPayNow` while initiating; persists `tt_web_pending_order_v1` in `localStorage` and checks status on return/refresh (`PENDING`, `PAID`, `FAILED`, `CANCELLED` + `Check Payment Status` + `Retry Payment`).
  5. **Verified Student Feedback & FAQ:** Integrated 5 verified student reviews (`docs/assets/feedback/*.mp3` + written quotes) and expandable `<details>` FAQ/Support.
  6. **Accessibility:** Added `aria-label`s, `<label>`/`summary` keyboard support, `Escape` modal dismissal, and `esc()` HTML output encoding.
