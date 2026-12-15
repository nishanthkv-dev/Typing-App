# Typing Thalaiva — Payment Security Audit

- **Trust Boundaries Verified:**
  1. **Authentication (`backend/server.js`):** Firebase ID tokens verified via Firebase Admin SDK (`verifyIncomingFirebaseToken`); student UID is derived strictly from the verified token (`requireStudent`), never from `req.body.userId`.
  2. **Price & Coupon Authority (`backend/services/couponService.js`, `backend/services/enrollmentService.js`):** All prices (`roundInr(course.priceInr)`) and discounts are computed server-side inside `db.runTransaction(...)`. `POST /api/payments/phonepe/initiate` rejects tampered client financial/status fields (`finalAmount`, `originalAmount`, `discountAmount`, `userId`, `paymentStatus`, `status`) with `400 TAMPERED_PAYLOAD_REJECTED`.
  3. **Android Separation (`backend/server.js`):** `POST /api/payments/phonepe/initiate` rejects `X-TT-Platform: android` and `Origin: capacitor://...` with `403 CONSUMPTION_ONLY_PLATFORM`.
  4. **XSS & Security Headers:** Added `esc()` HTML escaping across `web_portal.html` / `docs/index.html`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and HTTPS `Strict-Transport-Security`.
  5. **Firestore Rules (`firestore.rules`):** Default deny; students cannot self-assign `role`, `isAdmin`, `entitlement`, `activeCourseIds`, `status`, `uid`, `email`, or write `courses`, `purchases`, `enrollments`, `coupons`, or `couponRedemptions`.
  6. **Rate Limiting:** `authLimiter` and `checkoutLimiter` active on auth and payment endpoints.
