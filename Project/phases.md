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
**Status: PARTIAL**

| Feature | Status |
|---|---|
| Socket.io order event broadcasting | COMPLETE |
| Live delivery location relay | COMPLETE |
| BlackSMS OTP (auth + delivery) | COMPLETE |
| FCM push notifications (backend + mobile) | PARTIAL — backend Firebase Admin & mobile token registration/routing wired; needs production `google-services.json` & Firebase credential |
| Notification inbox UI | COMPLETE — Website dropdown + Mobile Notification Center & Socket badge |

---

## Phase H — Infrastructure & Deployment Rollout
**Status: IN PROGRESS**

| Feature | Status |
|---|---|
| Original Production (`tastifyy.in` + `tastifyyps.onrender.com`) | LIVE (redeploy `main` on Render to serve `/api/customer/offers` & latest updates) |
| Isolated Testing Blueprint (`render.yaml` → `tastifyy-test-backend`) | READY |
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
| Jest + Supertest integration suites (`backend`, 27 suites, 145 tests) | COMPLETE |
| Website Vite/Vitest-free `node --test` + ESLint suites | COMPLETE |
| Mobile `tastifyyApp` unit tests + Expo config/fingerprint CI | COMPLETE |
| Ephemeral Socket.IO multi-role handshake & room isolation test | COMPLETE |
| Live production HTTPS endpoint probes & Render redeploy verification | IN PROGRESS (`/offers` pending Render deploy) |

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
| Brand metadata, canonical URLs, and social metadata | IMPLEMENTED — build and local route smoke test passed |
| Website and Organization structured data | IMPLEMENTED — JSON-LD parse and build passed |
| Public Sakoli restaurant discovery page | IMPLEMENTED — route and unavailable-data state smoke-tested; Render backend is suspended |
| Guest-accessible restaurant details and dynamic metadata | IMPLEMENTED — build passed; Render backend is suspended |
| Verified customer-care contact page | IMPLEMENTED — reuses the phone already shown in the website header |
| Private-page noindex and robots.txt rules | IMPLEMENTED — robots asset checked; private-route behavior not runtime-tested |
| Database-backed sitemap proxied through Vercel | IMPLEMENTED — 5 focused tests passed; live endpoint returns 503 while Render is suspended |
| Route-level code splitting for mobile first-load performance | IMPLEMENTED — entry bundle reduced from 795.60 KB to 261.37 KB |
| Search Console ownership and sitemap submission | NOT CONFIGURED — verification access required |
| Server-rendered page metadata | NOT IMPLEMENTED — current site remains a client-rendered SPA |
