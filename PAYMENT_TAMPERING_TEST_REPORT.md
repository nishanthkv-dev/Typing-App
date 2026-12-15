# Typing Thalaiva — Payment Adversarial Tampering Test Report

Executed via `test_adversarial_tampering.js` against an isolated in-memory/temp `AtomicDatabase` & `createServer()` instance (no production data or real payments):

| Attack / Tampering Scenario | Expected | Observed HTTP & DB Result | Status |
| :--- | :--- | :--- | :--- |
| Tampered `finalAmount: 1`, `originalAmount: 1`, `discountAmount: 248`, `userId`, `paymentStatus` | Ignored; server enforces DB price & token UID | `201` with `finalAmount: 249`, `paymentStatus: 'pending'`, `userId === atk.id` | **PASS** |
| Inactive course checkout (`inactive_crs`) | Reject `404` | `404 COURSE_NOT_FOUND` | **PASS** |
| Expired coupon (`EXPIRED10`) | Reject `400` | `400 COUPON_EXPIRED` | **PASS** |
| Concurrent coupon race (`maxRedemptions: 1`, 2 users) | 1 succeeds, 1 rejected | `[201, 400]` atomically enforced | **PASS** |
| Cross-student order hijacking (`status` / `cancel`) | Reject `404` | `404 ORDER_NOT_FOUND` | **PASS** |
| Invalid PhonePe webhook auth (`SHA256 bad`) | Reject `401` | `401 INVALID_PHONEPE_SIGNATURE` | **PASS** |
| PhonePe amount mismatch (`100` paise vs `19900`) | Reject `400`, no unlock | `400 PAYMENT_AMOUNT_MISMATCH` | **PASS** |
| Cancelled order direct `/api/payments/verify` | Reject `409` | `409 INVALID_PAYMENT_STATE_TRANSITION` | **PASS** |
| Unauthenticated `/api/student/dashboard` | Reject `401` | `401` | **PASS** |
| Student token on `/api/admin/overview` | Reject `403` | `403` | **PASS** |
| Android native checkout (`X-TT-Platform: android`) | Reject `403` | `403 CONSUMPTION_ONLY_PLATFORM` | **PASS** |
