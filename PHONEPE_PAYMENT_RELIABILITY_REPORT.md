# Typing Thalaiva — PhonePe Payment Reliability Report

- **Payment State Machine (`backend/services/enrollmentService.js`, `backend/server.js`):**
  - `pending` -> `verified` (`PAID`): Activated atomically inside `db.runTransaction` only after server-to-server PhonePe v2 status/webhook verification and integer-paise amount match.
  - `pending` -> `failed` / `cancelled`: Handled by `releaseFailedOrCancelledPurchase(draft, purchaseId, reason)` on initiation failure, webhook `FAILED`, status `FAILED`, `POST /api/payments/phonepe/cancel/:merchantOrderId`, and stale (>20 min) `payment_pending` auto-cleanup. Releases `reserved` coupon redemptions and cancels `payment_pending` enrollments so students can retry cleanly.
  - `failed` / `cancelled` -> `verified`: Blocked (`409 INVALID_PAYMENT_STATE_TRANSITION`) on client `/api/payments/verify`; only authoritative server-side PhonePe recovery may override if PhonePe confirms `PAID`.
  - Duplicate webhooks & idempotency keys: Safe and idempotent (`alreadyVerified: true`, zero duplicate enrollment or coupon count increments).
- **Website Recovery (`backend/web_portal.html`, `docs/index.html`):** Persists `tt_web_pending_order_v1` in `localStorage` and verifies real order status via `GET /api/payments/phonepe/status/:merchantOrderId` on return/refresh.
