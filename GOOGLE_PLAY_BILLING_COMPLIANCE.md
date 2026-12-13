# Google Play Billing & India Policy Compliance — Typing Thalaiva

**Date:** 2026-12-13  
**Market:** India (`in.srikalaimagal.typingthalaiva`)  
**Product Sold:** Digital Typing Courses (`combo_speed`, `english_junior`, `english_senior`, `tamil_junior`, `tamil_senior`) & `coa_exam`

## Policy Findings (Official Google Play Payments Policy — India)
1. **In-App Digital Goods Rule:** Apps distributed on Google Play that sell digital courses/content/subscriptions inside the app must use **Google Play Billing**, unless enrolled in an eligible alternative billing program.
2. **India User Choice Billing (Alternative Billing):**
   - **Eligibility:** Gaming and non-gaming mobile/tablet apps distributing digital goods to users in India.
   - **Requirement:** Must present a Google-mandated User Choice screen letting users pick **Google Play Billing** OR **PhonePe**, enroll in Play Console, use Google's Alternative Billing APIs, and report external PhonePe transactions to Google Play.
   - **Service Fee:** Standard Play fee (15% for first \$1M USD/yr) applies to Play Billing transactions; reduced by **4 percentage points** (e.g., 15% → 11%) for transactions completed via PhonePe under User Choice Billing.
3. **Compliant Options Before Production Submission (Requires Your Decision):**
   - **Option A (Recommended for Zero Billing Integration):** Keep the Play Store app as a companion/practice app without in-app PhonePe checkout (students enroll/pay externally on the website `https://typing-thalaiva-backend.onrender.com`).
   - **Option B (Keep PhonePe In-App):** Enroll in **User Choice Billing (India)** in Play Console + integrate Google Play Billing Library alongside PhonePe + implement transaction reporting API.
   - **Option C (Play Billing Only):** Replace in-app PhonePe checkout with Google Play Billing Library inside the Play app.
