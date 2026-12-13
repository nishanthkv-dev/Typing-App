# Render Deployment Runbook — Typing Thalaiva

**Service:** `typing-thalaiva-backend` (`https://typing-thalaiva-backend.onrender.com`)  
**Current Live Commit:** `7e87892`  
**Target Commit:** `303f37d` (or latest validated `main`)  
**Database:** Cloud Firestore (`DB_DRIVER=firestore`, intentional)

## 1. Required Environment Variables (Verify Names in Render Dashboard)
- `NODE_ENV=production`
- `DB_DRIVER=firestore`
- `FIREBASE_PROJECT_ID=typingthalaiva`
- `FIREBASE_SERVICE_ACCOUNT_JSON` (secret)
- `GOOGLE_CLIENT_ID` (`1063058977311-rdj90sp2641te7errsq6shncpvql3fth.apps.googleusercontent.com`)
- `JWT_SECRET` (secret)
- `PAYMENT_WEBHOOK_SECRET` (secret)
- `PHONEPE_ENV` (`sandbox` or `production`)
- `PHONEPE_CLIENT_ID` (secret)
- `PHONEPE_CLIENT_SECRET` (secret)
- `PHONEPE_CLIENT_VERSION=1`
- `PHONEPE_WEBHOOK_USERNAME` (secret)
- `PHONEPE_WEBHOOK_PASSWORD` (secret)
- `RESEND_API_KEY` (secret)
- `EMAIL_FROM` (verified domain sender, e.g. `no-reply@srikalaimagal.in`)
- `APP_PUBLIC_URL=https://typing-thalaiva-backend.onrender.com`
- `ADMIN_ALLOWED_EMAILS`

## 2. Deployment Steps (Execute Only After User Approval)
1. Confirm all secrets above are populated in Render Dashboard → **Environment**.
2. Click **Manual Deploy → Deploy latest commit** (`303f37d`).
3. Wait for `==> Your service is live 🎉` in Render Logs.

## 3. Post-Deployment Smoke Tests
```powershell
curl.exe -s https://typing-thalaiva-backend.onrender.com/api/health
curl.exe -s https://typing-thalaiva-backend.onrender.com/api/public-config
curl.exe -s https://typing-thalaiva-backend.onrender.com/api/courses
```
Expected: `200 OK`, `"dbDriver":"firestore"`, `"firebaseConfigured":true`, and 6 DoTE courses returned.
