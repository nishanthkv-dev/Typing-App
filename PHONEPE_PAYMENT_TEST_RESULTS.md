# PhonePe Payment Test Results — Typing Thalaiva

| Test Case | Method / Suite | Actual Result | Status |
| :--- | :--- | :--- | :--- |
| Live Render `POST /api/payments/phonepe/initiate` | Live HTTPS call to `typing-thalaiva-backend.onrender.com` | `201 Created`, `configured: true`, `mercury-t2.phonepe.com` URL returned | **PASS** |
| Modified amount / price tampering in `/initiate` | `node test_auth_payment_security_audit.js` | Server ignores client `amount`/`finalAmount`, uses `249` INR | **PASS** |
| Simultaneous duplicate initiation (`idempotencyKey`) | `node test_auth_payment_security_audit.js` | `idempotentReplay: true`, returns same `merchantOrderId` | **PASS** |
| Invalid v1 `X-VERIFY` webhook signature | `node test_auth_payment_security_audit.js` | Rejected with `401 INVALID_PHONEPE_SIGNATURE` | **PASS** |
| Amount mismatch in v1 webhook (`100` vs `24900` paise) | `node test_auth_payment_security_audit.js` | Rejected with `400 PAYMENT_AMOUNT_MISMATCH` | **FIXED** |
| Amount mismatch in v2 status check (`100` vs `24900` paise) | `node test_auth_payment_security_audit.js` | Rejected with `400 PAYMENT_AMOUNT_MISMATCH` | **FIXED** |
| Failed / cancelled PhonePe payment | `node test_auth_payment_security_audit.js`, `node test_phonepe_checkout.js` | Returns `FAILED`; `entitlement.isPremium === false` | **PASS** |
| Cross-student order status query | `node test_auth_payment_security_audit.js` | Rejected with `404 ORDER_NOT_FOUND` | **PASS** |
| PhonePe v2 webhook server-to-server cross-verification & replay | `node test_auth_payment_security_audit.js` | Cross-verified via `checkPhonePeOrderStatus()`; replay creates 1 enrollment | **FIXED** |
| App resume (`visibilitychange`) status re-check | `www/js/student_portal.js` | Immediately calls `checkPhonePeStatus()` when returning to app | **FIXED** |
| 100% free coupon (`WELCOME100`) & 25% coupon (`TYPE25`) | `node test_courses_coupons_admin.js` | 50/50 assertions passed | **PASS** |
| Real interactive rupee/sandbox PhonePe checkout on device | Physical device | Requires live interactive checkout in PhonePe app/browser | **BLOCKED** |
