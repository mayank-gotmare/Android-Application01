# Phases — Tastifyy Development Roadmap

```
Last Updated: 2026-12-03
Source of Truth: Current codebase + live deployment audit
Status: Current
```

---

## Phase Status Legend
- COMPLETE — Fully implemented, in production
- PARTIAL — Core implemented, some gaps remain
- IN PROGRESS — Actively being worked on
- PLANNED — Decided but not started
- NOT STARTED — Not begun

---

## Phase A — Authentication & Sessions
**Status: COMPLETE**

| Feature | Status |
|---|---|
| Email/password registration | COMPLETE |
| Email/password login | COMPLETE |
| Custom JWT issuance (HS256, JWT_SECRET) | COMPLETE |
| Google OAuth (ID token → server verify) | COMPLETE |
| OTP send/verify (BlackSMS) | COMPLETE |
| FCM token registration | COMPLETE |
| GET /auth/me (session validation) | COMPLETE |
| Role-based middleware (RBAC) | COMPLETE |
| Passport-JWT strategy (HS256 + RS256) | COMPLETE |
| Trust proxy: 1 for Render | COMPLETE |
| Rate limiting on auth routes | COMPLETE |

Operational Dependencies:
- Production `REDIS_URL` recommended so OTPs and JWT blacklist survive Render restarts (TTL in-memory fallback is active when `REDIS_URL` is absent)

---

## Phase B — Customer Experience
**Status: COMPLETE (minor gaps)**

| Feature | Status |
|---|---|
| Customer registration/login (web + mobile) | COMPLETE |
| Google login flow | COMPLETE |
| Profile view + edit + photo | COMPLETE |
| Address management (add, delete, default) | COMPLETE |
| Restaurant discovery | COMPLETE |
| Restaurant search (web + mobile) | COMPLETE |
| Restaurant detail + full menu | COMPLETE |
| Cart (Zustand) | COMPLETE |
| Checkout (Razorpay + COD) | COMPLETE |
| Coupon application | COMPLETE |
| Order history | COMPLETE |
| Order detail + real-time status | COMPLETE |
| Delivery OTP confirmation | COMPLETE |
| Order rating + review | COMPLETE |
| Support ticket creation | COMPLETE |
| AI recommendation (rule-based + optional Gemini LLM) | COMPLETE — uses `GEMINI_API_KEY` when set; smart fallback otherwise |
| Cuisines/Offers/Favorites pages | COMPLETE — dynamic discovery, `/offers` promo feed, `useFavoriteStore` |
| Notification inbox | COMPLETE — Website dropdown + Mobile Notification Center & Socket badge |

---

## Phase C — Restaurant Partner Experience
**Status: COMPLETE (payouts partial)**

| Feature | Status |
|---|---|
| Restaurant onboarding (multi-step) | COMPLETE |
| Document upload (FSSAI, PAN, etc.) | COMPLETE |
| Admin approval workflow | COMPLETE |
| Live order dashboard (Socket.io) | COMPLETE |
| Accept / reject orders | COMPLETE |
| Order status updates | COMPLETE |
| Menu category + item CRUD | COMPLETE |
| Menu item image upload | COMPLETE |
| Item customizations | COMPLETE |
| Stock management (auto-decrement) | COMPLETE |
| Restaurant profile + hours | COMPLETE |
| Toggle open/closed | COMPLETE |
| Transactions/earnings & analytics view | COMPLETE — DB net settlement breakdown + analytics/reviews screens (Web + Mobile) |
| Razorpay Route onboarding | COMPLETE |
| Payout settlement & Route `on_hold` release | COMPLETE — triggered post-delivery (`payout.service.ts`) |

---

## Phase D — Delivery Partner Experience
**Status: COMPLETE (payout not automated)**

| Feature | Status |
|---|---|
| Delivery onboarding (web + mobile) | COMPLETE |
| Document upload (license, RC, ID) | COMPLETE |
| Admin approval | COMPLETE |
| Toggle online/offline | COMPLETE |
| View active order | COMPLETE |
| Automatic + pull-claim delivery assignment | COMPLETE |
| Real-time location relay via Socket.io | COMPLETE |
| Order status updates (pickup → delivery) | COMPLETE |
| Delivery OTP entry | COMPLETE |
| Earnings view | COMPLETE |
| Automatic payout via RazorpayX | COMPLETE — automated trigger & retryable worker via `payoutQueue` (requires live RazorpayX env) |

---

## Phase E — Admin
**Status: COMPLETE**

| Feature | Status |
|---|---|
| Admin login | COMPLETE |
| KPI dashboard + revenue chart | COMPLETE |
| User management (activate/suspend) | COMPLETE |
| Restaurant management (approve/reject/suspend) | COMPLETE |
| Delivery partner management | COMPLETE |
| Order management | COMPLETE |
| Coupon management | COMPLETE |
| Platform config management | COMPLETE |
| Support ticket management | COMPLETE |
| Admin audit log (immutable) | COMPLETE |
| Manual refund trigger | COMPLETE |

---

## Phase F — Payments & Lifecycle Automation
**Status: COMPLETE**

| Feature | Status |
|---|---|
| Razorpay online payment | COMPLETE |
| Payment signature verification | COMPLETE |
| Route transfer (splits + `on_hold` release) | COMPLETE |
| COD orders (`payment_status: success` on delivery) | COMPLETE |
| Automatic refunds on cancellation | COMPLETE |
| Idempotent refunds | COMPLETE |
| Razorpay webhook handler (`/api/payment/webhook`) | COMPLETE |
| Delivery partner payout (RazorpayX) | COMPLETE |
| Restaurant response timeout (10m) + auto-refund | COMPLETE |
| Orphaned unpaid checkout cleanup (30m) | COMPLETE |

---

## Phase G — Real-time & Notifications
**Status: COMPLETE**

| Feature | Status |
|---|---|
| Socket.io order event broadcasting | COMPLETE |
| Live delivery location relay | COMPLETE |
| BlackSMS OTP (auth + delivery) | COMPLETE |
| FCM push notifications (backend + mobile) | COMPLETE — backend Firebase Admin & mobile token registration/cleanup/routing wired; `google-services.json` & `FIREBASE_SERVICE_ACCOUNT_KEY` configured |
| Notification inbox UI | COMPLETE — Website dropdown + Mobile Notification Center & Socket badge |

---

## Phase H — Infrastructure & Deployment Rollout
**Status: IN PROGRESS (Ready for Production Deploy)**

| Feature | Status |
|---|---|
| Original Production (`tastifyy.in` + `tastifyyps.onrender.com`) | LIVE (commit & push latest changes to trigger Render redeploy) |
| Isolated Testing Blueprint (`render.yaml` → `tastifyy-backend`) | READY (synced with Phase 1–7 & FCM env vars) |
| Legacy Render reference cleanup | COMPLETE (`tastifyyps.onrender.com` across `.env.example`, `eas.json`, `config.ts`) |
| `trust proxy: 1` & Helmet COOP configuration | COMPLETE |
| CORS & rate limiting (`1000` global / `60` auth) | COMPLETE |
| Expo EAS APK/AAB build & OTA config (`com.tastifyy.app`, `eas.json`, SDK 57) | COMPLETE |
| Managed Redis + BullMQ support (`REDIS_URL` + 60s DB sweeper) | COMPLETE (auto-connects when `REDIS_URL` is configured) |

---

## Phase I — Testing & Verification
**Status: COMPLETE**

| Feature | Status |
|---|---|
| Jest + Supertest integration suites (`backend`, 34 suites, 205 tests) | COMPLETE |
| Website Vite/Vitest-free `node --test` (8 tests) + `tsc -b && vite build` | COMPLETE |
| Mobile `tastifyyApp` unit tests (6 tests) + `tsc --noEmit` + Expo config/fingerprint CI | COMPLETE |
| Ephemeral Socket.IO multi-role handshake & room isolation test | COMPLETE |
| Live production HTTPS endpoint probes & Render redeploy verification | IN PROGRESS (pending git push & Render deploy) |

---

## Phase J — Future Roadmap (NOT STARTED)

- AI food recommendations using real LLM (Gemini/OpenAI)
- Tastifyy Coins / loyalty program
- Group orders
- Subscription plans for customers
- Advanced restaurant analytics
- Multi-language support
- Tastifyy Pay (wallet)

## Phase K — SEO & Local Discovery (IN PROGRESS)

| Feature | Status |
|---|---|
| Brand metadata, canonical URLs, and social metadata | COMPLETE — build and local route smoke test passed |
| Website and Organization structured data | COMPLETE — JSON-LD parse and build passed |
| Public Sakoli restaurant discovery page | COMPLETE — route and unavailable-data state smoke-tested (live verify after Render deploy) |
| Guest-accessible restaurant details and dynamic metadata | COMPLETE — build passed (live verify after Render deploy) |
| Verified customer-care contact page | COMPLETE — reuses the phone already shown in the website header |
| Private-page noindex and robots.txt rules | COMPLETE — `ProtectedRoute` `noindex`, `robots.txt` private disallows, and Vercel rewrites verified by automated test |
| Database-backed sitemap proxied through Vercel | COMPLETE — sharded sitemaps + backend SEO tests passing (live verify after Render deploy) |
| Route-level code splitting for mobile first-load performance | COMPLETE — separate page chunks verified in `vite build` |
| Server-rendered page metadata | PARTIAL — `GET /api/seo/prerender` SSR HTML + JSON-LD implemented on backend; interactive routes remain client-rendered SPA |
| Search Console ownership and sitemap submission | NOT CONFIGURED — external Google Search Console verification required |
