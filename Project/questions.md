# Open Questions — Tastifyy

```
Last Updated: 2026-12-03
Source of Truth: Codebase audit + production observations
Status: Current
```

These are unresolved operational and future-roadmap questions after Phases 1-7. Resolved implementation questions (Redis OTPs, 10m timeout sweeper, automated RazorpayX payout triggers, COD settlement on delivery, customer pre-prep cancellation, and notification inbox) have been removed.

---

## Authentication

**Q1: Is Google login restricted solely to customer signup, or should partner onboarding also support one-tap Google login?**
Currently `googleLogin` (`backend/src/controllers/auth.controller.ts`) allows validated role selection (`customer`, `restaurant_partner`, `delivery_partner`) when completing phone registration in mobile, while website primarily exposes customer Google sign-in. Confirm whether web partner onboarding should expose Google sign-in permanently.

**Q2: Should we add rotating refresh tokens in addition to stateless 7-day JWTs?**
Currently custom HS256 JWTs support server-side revocation (`jti` Redis blacklist on logout) with a fixed expiry, without silent refresh rotation. Decide if refresh tokens should be introduced post-launch.

---

## Production Dashboard & Cutover Verification

**Q3: Managed `REDIS_URL`, Firebase FCM credentials, and Render `main` redeploy status.**
Code now auto-connects to Redis/BullMQ when `REDIS_URL` is configured (falling back to in-memory TTL + 60s DB sweeper) and wires `FIREBASE_SERVICE_ACCOUNT_KEY` + `GOOGLE_SERVICES_JSON`. Live production probes on 2026-12-03 show `GET /api/customer/offers` returns `404` on `tastifyyps.onrender.com` until Render redeploys latest `main`, and live dashboard confirmation is needed for `REDIS_URL`, `FIREBASE_SERVICE_ACCOUNT_KEY`, `PII_ENCRYPTION_KEY`, and Supabase private `documents` bucket + auth audit logs.

**Q4: Razorpay webhook (`/api/payment/webhook`) & Route settlement verification.**
Confirm in the Razorpay Live Dashboard that `/api/payment/webhook` is subscribed to `payment.captured`, `payment.failed`, `refund.*`, `transfer.processed`, and `payout.*`, and verify `RAZORPAYX_ACCOUNT_NUMBER` live balance for automated rider payouts.

---

## Security

**Q5: Additional XSS escaping/sanitization for user-supplied free-text inputs?**
Prisma handles SQL injection and backend validation enforces types/bounds, while React auto-escapes JSX. Confirm whether strict server-side HTML stripping should be enforced on `review_text` and `special_instructions` before external integrations or admin HTML exports.
