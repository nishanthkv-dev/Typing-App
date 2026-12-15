# Typing Thalaiva — Payment Website Performance & Accessibility Report

- **Zero-Framework Architecture (`docs/index.html`, `backend/web_portal.html`):** Single lightweight HTML document (~15 KB) with system font stack, zero external CSS frameworks, and `preload="none"` on student audio testimonials (`docs/assets/feedback/*.mp3`) to avoid blocking initial load or inflating LCP/bandwidth.
- **Render & CLS:** Fixed header/hero dimensions and `logo-light.png` / `logo-dark.png` explicit sizing prevent layout shifts.
- **Accessibility & Mobile Responsiveness:** Responsive CSS Grid (`repeat(auto-fit, minmax(280px, 1fr))`), `min-height: 40px` touch targets, `aria-label` on inputs, `<details>/<summary>` FAQ accordions, and `Escape` key modal closing.
- **Not Measured:** Automated Lighthouse CLI / Core Web Vitals field metrics against live Vercel/Render URLs were **NOT TESTED** in this offline/local audit pass.
