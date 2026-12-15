# Privacy, Data Safety & Account Deletion Audit — Typing Thalaiva

- **Data Inventory (Verified by Source Inspection):**
  - **Guest Mode:** Zero PII collected; practice history stays local on device.
  - **Authenticated Student:** Name, Email, Mobile, City, Firebase UID, Course Enrollments, and Purchase Records stored in Firestore via `typing-thalaiva-backend` over HTTPS.
  - **No Ads / No Third-Party Ad SDKs:** Zero advertising SDKs or Ad ID usage.
- **Account Deletion (Verified by E2E `Play-Del` & Source Inspection):**
  - **In-App:** Profile -> **Delete Account** calls `DELETE /api/student/account` + deletes Firebase Auth user + clears local token.
  - **External Web URL (No App Required):** `https://typing-thalaiva-backend.onrender.com/delete-account` (verified accessible).
- **Privacy Policy URL:** `https://typing-thalaiva-backend.onrender.com/privacy-policy` + in-app modal verified on `emulator-5554`.
- **Target Audience:** General learners / DoTE typewriting & COA exam candidates (not directed at children; standard educational app declarations apply).
