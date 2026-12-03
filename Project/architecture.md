# Architecture — Tastifyy

```
Last Updated: 2026-12-03
Source of Truth: Current codebase + live production probes
Status: Current
```

---

## System Overview

Tastifyy is a food delivery platform built on a centralized monolith backend with two client surfaces: a web app and a mobile app.

```
Customer / Restaurant / Delivery / Admin
          |
   +------+------+
   |              |
Website           Android App
(React + Vite)    (Expo / React Native)
   |              |
   +------+-------+
          |
    Backend API
    (Express + TypeScript)
          |
    Controllers / Services
          |
    Prisma ORM
          |
    PostgreSQL (Supabase)
```

---

## Repository Structure

```
tastifyy/
├── backend/          # Node.js Express API (TypeScript)
│   ├── src/
│   │   ├── index.ts          # Entry point
│   │   ├── config/           # passport.ts (JWT strategy)
│   │   ├── controllers/      # auth, menu, payment, restaurant
│   │   ├── middlewares/      # auth.ts (authenticate, authorizeRole)
│   │   ├── routes/           # All route files
│   │   ├── services/         # assignment, notification, sms, storage
│   │   ├── sockets/
│   │   ├── socket.ts         # Socket.io server
│   │   └── utils/            # prisma, supabase, jwt, storage
│   ├── prisma/
│   │   └── schema.prisma     # Source of truth for DB schema
│   ├── dist/                 # Compiled JS (committed, Render runs this)
│   └── ...                   # (Compiled dist mirrors src/)
├── website/          # React 19 + Vite + TypeScript
│   └── src/
│       ├── App.tsx            # Router setup + Google OAuth provider
│       ├── api/axios.ts       # Axios instance with Bearer token interceptor
│       ├── store/authStore.ts # Zustand auth state
│       ├── api/socket.ts      # Socket.io client
│       ├── pages/
│       │   ├── Landing.tsx
│       │   ├── admin/
│       │   ├── customer/
│       │   ├── delivery/
│       │   ├── onboarding/
│       │   └── restaurant/
│       └── components/
├── tastifyyApp/      # Expo SDK / React Native
│   ├── app/          # expo-router file-based routes
│   │   ├── _layout.tsx
│   │   ├── (auth)/
│   │   ├── (customer)/
│   │   ├── (delivery)/
│   │   ├── (restaurant)/
│   │   ├── (admin)/
│   │   └── onboarding/
│   ├── store/        # authStore, cartStore (Zustand)
│   └── api/          # axios.ts
└── Project/          # Documentation (single source of truth)
```

---

## Backend Architecture

### Express Server (`src/index.ts`)
- `app.set('trust proxy', 1)` — Required for Render (single proxy hop)
- CORS configured from `CORS_ORIGIN` env var, always includes `tastifyy.in` and `www.tastifyy.in`
- Helmet with `crossOriginOpenerPolicy: same-origin-allow-popups` (for Google OAuth popup)
- Rate limiting: 1000 req/15min global, 60 req/15min on `/api/auth` (`/` and `/health` unthrottled)
- Socket.io initialized on same HTTP server

### Authentication Flow
```
Client Request with Bearer Token
        |
Passport JWT Strategy (passport.ts)
        |
customSecretProvider()
  ├── alg=HS256 → JWT_SECRET (custom tokens)
  └── alg=RS256 → jwks-rsa (Supabase JWKS endpoint)
        |
prisma.user.findUnique({ where: { id: jwt_payload.sub } })
        |
req.user = dbUser
```

**Token issuance:** All auth flows (email/password login, register, OTP verify, Google login) now issue HS256 JWTs signed with `JWT_SECRET`. No raw Supabase tokens are passed to clients.

### RBAC Middleware
- `authenticate` — validates JWT, populates `req.user`
- `authorizeRole(['role1', 'role2'])` — checks `req.user.role`

---

## Frontend Architecture (Website)

### Tech Stack
- React 19, Vite 8, TypeScript
- React Router v7 (BrowserRouter)
- Non-core pages are lazy-loaded with a shared branded fallback; core public discovery pages stay in the app shell
- Zustand for auth state
- Axios with Bearer token interceptor
- `@react-oauth/google` for Google One-Tap login
- Socket.io-client for real-time events

### Route Structure
```
/                 — Public redirect to /customer/home
/landing          — Public marketing landing page
/customer/login       — Public (redirects to /customer/home if logged in)
/customer/register    — Public (Google signup flow redirects here)
/customer/home        — Public restaurant discovery (customer operations require authentication)
/food-delivery-in-sakoli — Public local discovery page
/restaurant/:seoSlug  — Public restaurant menu and detail page
/contact              — Public customer-care contact page
/customer/search      — Protected [customer]
/customer/restaurants — Protected [customer]
/customer/restaurants/:id — Public legacy restaurant detail URL (canonical points to /restaurant/:seoSlug)
/customer/checkout    — Protected [customer]
/customer/orders      — Protected [customer]
/customer/orders/:id  — Protected [customer]
/customer/profile     — Protected [customer]
/customer/cuisines    — Protected [customer]
/customer/offers      — Protected [customer]
/customer/about       — Public
/restaurant           — Public (Restaurant registration landing)
/restaurant/login     — Public
/restaurant/dashboard — Protected [restaurant_partner]
/restaurant/menu      — Protected [restaurant_partner]
/restaurant/profile   — Protected [restaurant_partner]
/restaurant/transactions — Protected [restaurant_partner]
/delivery/login       — Public
/delivery/dashboard   — Protected [delivery_partner]
/delivery/profile     — Protected [delivery_partner]
/admin                — Public (Admin login)
/admin/dashboard      — Protected [admin]
/onboarding/customer  — Protected [customer]
/onboarding/restaurant — Protected [restaurant_partner]
/onboarding/delivery  — Protected [delivery_partner]
/onboarding/status    — Protected [restaurant_partner, delivery_partner]
```

### Public SEO Delivery
- Vite serves static title, description, canonical, Open Graph, WebSite, and Organization metadata from `index.html`.
- Public React pages update title, description, canonical, social metadata, robots directives, and page JSON-LD after route data loads.
- Public restaurant pages use the existing optional-auth customer menu API; only approved, active, visible listings with an available menu are included in the live sitemap.
- Vercel rewrites `/sitemap.xml` to the Express `/api/seo/sitemap.xml` endpoint; `/robots.txt` is a static public asset.
- Private routed pages set `noindex`; robots rules also exclude account, checkout, dashboard, and legacy detail paths.
- This remains a client-rendered SPA; page-specific metadata is applied after JavaScript executes.
- Code splitting defers non-core page bundles until navigation; the homepage, local landing, and restaurant pages remain in the app shell for the service-worker fallback.

### Auth State Persistence
- Token stored in `localStorage` under key `token`
- On mount: `initAuth()` calls `GET /api/auth/me` to validate session
- On 401/403: `clearAuth()` removes token and redirects

---

## Mobile Architecture (tastifyyApp)

### Tech Stack
- Expo SDK 57, React Native 0.86, React 19
- expo-router (file-based routing)
- Zustand (`authStore`, `cartStore`, `locationStore`, `activeOrderStore`, `notificationStore`, `popupStore`)
- Axios with Bearer token & retry interceptor (`uploadMultipartWithXhr` via `XMLHttpRequest` for React Native file uploads)

### Route Structure
```
/                   → index (redirects based on role)
/(auth)/login       — OTP + Google OAuth login
/(auth)/register-restaurant
/(customer)/home    — Restaurant discovery
/(customer)/cart    — Cart + checkout flow
/(customer)/orders  — Order history
/(customer)/profile — Profile management
/(customer)/search  — Search
/(customer)/support
/(customer)/Assistant — AI recommendations
/(customer)/restaurant/[id] — Restaurant + menu
/(customer)/order/[id] — Order detail
/(delivery)/home    — Delivery partner dashboard
/(delivery)/profile
/(restaurant)/dashboard — Restaurant dashboard (mobile)
/(admin)/dashboard  — Admin (mobile shell)
/(auth)/register-restaurant
onboarding/*
```

### Auth-First Routing
Unauthenticated launches redirect to `/(auth)/login` (with Customer, Restaurant, and Delivery registration modes, Google OAuth, and optional Guest Browse access). Authenticated users redirect directly by role (`customer`, `restaurant_partner`, `delivery_partner`, `admin`).

---

## Real-time Architecture (Socket.io)

### Rooms
```
customer_<userId>         — Customer receives order status updates
restaurant_<userId>       — Restaurant receives order events
restaurant_<restaurantId> — Restaurant receives orders for their specific restaurant
delivery_<partnerId>      — Delivery partner receives assignment
admin                     — Admin receives all events
```

### Events Emitted by Backend
```
order:created             → restaurant room + admin
order:restaurant_confirmed → restaurant room + admin
order:preparing           → customer + admin
order:ready               → customer + admin
order:rider_assigned      → customer + admin
order:picked_up           → customer + admin
order:out_for_delivery    → customer + admin
order:delivered           → customer + admin
order:cancelled           → customer + admin
order:rejected            → customer + admin
delivery:assigned         → delivery partner room
order:rider_assigned      → restaurant room (rider info)
rider_location_update     → customer room (live location)
```

### Events Emitted by Clients
```
join                      — Join role-specific room
join_restaurant           — Join restaurant-specific room
update_location           — Delivery partner sends GPS coordinates
```

---

## Integrations

| Service | Purpose | Status |
|---|---|---|
| GitHub | Monorepo source (`mayank-gotmare/Android-Application01.git`, `main` branch) | Active |
| Vercel | Website hosting (`tastifyy.in` / `www.tastifyy.in`) from `website/` | Active (HTTP 200) |
| Render (Active API) | Backend Express + Socket.io hosting (`https://tastifyyps.onrender.com`) from `backend/` | Active (HTTP 200 `/health`; needs latest `main` redeploy) |
| Render (Legacy) | Old backend service (`https://tastifyy-ivyy.onrender.com`) | Suspended (`HTTP 503`, `suspend-by-user`) |
| Supabase PostgreSQL | Primary database via Prisma 7 (`wattwydmteijzerdvlvn.supabase.co`) | Active (connected from Render) |
| Supabase Auth | User identity, email/password auth (custom HS256 JWTs + RS256 JWKS) | Active |
| Supabase Storage | File storage bucket `restaurant-assets` (avatars, dish photos, onboarding docs) | Active |
| Expo EAS | Standalone Android APK / AAB builds (`eas.json`, `com.tastifyy.app`) | Configured |
| Google OAuth | Google sign-in (`google-auth-library` server verification) | Active |
| Razorpay | Payment gateway, Route (splits), RazorpayX (payouts), webhook `/api/payment/webhook` | Active (Live keys) |
| BlackSMS | OTP and delivery OTP via SMS | Active |
| Meta WhatsApp Cloud API | Order alert notifications (`whatsapp.service.ts`) | Configured (optional credentials) |
| Firebase FCM | Push notifications | PARTIAL — sends if `FIREBASE_SERVICE_ACCOUNT_KEY` set, otherwise logs mock |

---

## Deployment Architecture

### Production Topology Map

| Directory / Layer | Host / Platform | Live URL / Target | Build / Start Mechanism | Status |
|---|---|---|---|---|
| `backend/` | Render Web Service | `https://tastifyyps.onrender.com` | `npm run build` (`tsc`) → `npm start` (`node dist/index.js`); `backend/Dockerfile` (`node:22-alpine`, port `5000`) also provided | Live; serving pre-update commit (`ratelimit-limit: 20` on auth) — redeploy from `main` required |
| `website/` | Vercel | `https://www.tastifyy.in` (`tastifyy.in` redirects 308 → `www`) | Vite SPA (`npm run build` → `tsc -b && vite build`); `vercel.json` sets COOP header & proxies `/sitemap.xml` → Render `/api/seo/sitemap.xml` | Live (HTTP 200 on app & `/sitemap.xml`); `.env.example` still references suspended `tastifyy-ivyy.onrender.com` |
| `tastifyyApp/` | Expo Go (Dev) & Expo EAS (APK/Production) | Android `com.tastifyy.app` / iOS `com.tastifyy.app` | `tastifyyApp/eas.json`: `preview` (`buildType: "apk"`), `production`, `development`; targets `https://tastifyyps.onrender.com` via `constants/config.ts` & `.env` | Configured; native Google Sign-In & Razorpay require EAS APK/AAB build |
| Database / Storage / Auth | Supabase | `https://wattwydmteijzerdvlvn.supabase.co` | Prisma 7 schema (`backend/prisma/schema.prisma`), `restaurant-assets` Storage bucket, Auth | Live & connected |

> **Deployment Implementation Plan:** See artifact `deployment-implementation-plan.md` for step-by-step rollout phases, environment checklists, and post-deploy verification.

### Environment Variables (Backend)
```
DATABASE_URL              — Supabase PostgreSQL connection string
SUPABASE_URL              — Supabase project URL
SUPABASE_PUBLISHABLE_KEY  — Supabase anon key
SUPABASE_SECRET_KEY       — Supabase service role key (admin operations)
SUPABASE_JWKS_URL         — JWKS endpoint for RS256 token verification
JWT_SECRET                — HS256 signing secret for custom JWTs
GOOGLE_CLIENT_ID          — Google OAuth client ID
GOOGLE_CLIENT_SECRET      — Google OAuth client secret
RAZORPAY_KEY_ID           — Razorpay live key ID
RAZORPAY_KEY_SECRET       — Razorpay live key secret
RAZORPAY_WEBHOOK_SECRET   — Webhook HMAC secret
RAZORPAYX_ACCOUNT_NUMBER  — RazorpayX source account
BLACKSMS_AUTH_KEY         — BlackSMS access token
BLACKSMS_SENDER_ID        — BlackSMS sender ID
CORS_ORIGIN               — Comma-separated allowed origins
PORT                      — Server port (default 5000)
FIREBASE_SERVICE_ACCOUNT_KEY — FCM (set on Render for live push)
REDIS_URL                    — Managed Redis URL for persistent BullMQ queues, OTPs & JWT blacklist (optional in dev; falls back to in-memory)
PII_ENCRYPTION_KEY           — 64-hex AES-256-GCM key for bank/Aadhaar/PAN encryption at rest
GEMINI_API_KEY               — Optional Gemini model key for live AI recommendations
```

---

## Background Job Architecture

> **Current Implementation:** `backend/src/utils/redis.ts` and `backend/src/utils/memoryQueue.ts` automatically connect to **Redis / BullMQ** whenever `REDIS_URL` is configured, falling back to in-memory `MemoryRedis` and `MemoryQueue` (`smsQueue`, `notificationQueue`, `assignmentQueue`, `orderTimeoutQueue`, `whatsappQueue`, `payoutQueue`, `refundQueue`) when `REDIS_URL` is unset. In addition, `backend/src/jobs/sweeper.ts` runs a durable PostgreSQL interval sweeper every 60 seconds to auto-cancel overdue pending orders (10m) and abandoned unpaid online checkouts (30m) even across server restarts.

---

## Payment Architecture

```
Customer → POST /api/orders (creates Razorpay order + DB Order record, status=pending)
         → Client opens Razorpay Checkout SDK
         → Payment complete
         → POST /api/orders/verify-payment (HMAC signature check)
         → payment_status=success, order status=restaurant_confirmed
         → Restaurant accepts via PUT /api/orders/:id/status
         → Delivery partner assigned (assignDeliveryPartner service)
         → Order fulfilled → status=delivered
         → Razorpay Route transfer released to restaurant
         → Delivery partner earnings calculated (pending manual payout)
```
