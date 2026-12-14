# Release Rollback Plan — Typing Thalaiva

## 1. Render Backend Rollback (`eb9c73e` → `7e87892`)
If post-deployment smoke tests (`/api/health`, `/api/public-config`, `/api/courses`, `/privacy-policy`, `/delete-account`, `/api/payments/phonepe/initiate`) fail after deploying `eb9c73e`:
1. Open **Render Dashboard → `typing-thalaiva-backend` → Deploys**.
2. Locate the prior live deploy for commit **`7e87892`** (`dep-dcam9mgjo6nc73bsq0pg`).
3. Click **Rollback** to restore `7e87892` immediately (zero database migration was performed, so Cloud Firestore remains 100% compatible).
4. Re-verify `GET https://typing-thalaiva-backend.onrender.com/api/health` returns `200 OK`.

## 2. Android / Play Console Rollback
- **Internal / Closed Testing:** Pause or halt the track in Play Console → Testing → Internal/Closed testing, or upload a higher `versionCode` build.
- **Signing Identity:** Never delete or regenerate `D:\Users\Nishanth\Music\TypingThalaiva_Release_Keystore\typing-thalaiva-upload.jks`.
