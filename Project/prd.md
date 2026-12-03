# Product Requirements Document — Tastifyy

```
Last Updated: 2026-12-03
Source of Truth: Current codebase + original PRD v2.1
Status: Current (reflects what is actually built)
```

---

## Product Overview

Tastifyy is a premium food delivery platform for India. It enables customers to discover restaurants, order food online, and track real-time delivery. It provides restaurant partners with a complete order management and menu system. Delivery partners receive automatic job assignments. Admins have full platform oversight.

**Live product:** https://www.tastifyy.in (website) | Mobile via Expo

---

## Problem Statement

Indian food delivery is dominated by Swiggy and Zomato. Tastifyy aims to differentiate through:
- A restaurant-first approach (lower commissions, better tooling)
- A delivery partner experience designed for earnings transparency
- A premium customer UI focused on food discovery

---

## Platform Strategy

```
Single Backend API (tastifyy.onrender.com)
    |
    |---- Website (tastifyy.in / www.tastifyy.in)
    |     - Customer portal (order food)
    |     - Restaurant partner panel
    |     - Delivery partner panel
    |     - Admin panel
    |
    +---- Android/iOS App (Expo)
          - Customer experience
          - Delivery partner experience
          - Restaurant experience (basic)
          - Admin (shell)
```

---

## Target Users

| Role | Platform | Purpose |
|---|---|---|
| Customer | Website + Mobile | Browse restaurants, order food, track delivery |
| Restaurant Partner | Website + Mobile | Manage menu, add-ons, hours, analytics, accept orders, view earnings |
| Delivery Partner | Mobile (primary) + Website | Accept/claim deliveries, share live GPS, mark completion, earn |
| Admin | Website + Mobile | Approve partners, manage payouts/support/config, audit platform |

---

## Current Product (IMPLEMENTED)

### Customer
- Registration via email/password or Google OAuth (with phone completion)
- OTP login via phone (Redis TTL + in-memory dev fallback)
- Restaurant discovery, favorites, offers showcase (`/offers`), and search
- Full menu browsing with customizations and pricing
- Cart and checkout (Razorpay online + COD)
- Coupon application with per-user & total cap validation
- Real-time order tracking via Socket.io + in-app Notification Inbox (Web & Mobile)
- Delivery OTP confirmation and pending pre-prep order cancellation
- Order history, details, ratings, and reviews
- Support ticket creation
- AI food recommendations (rule-based dish matcher + optional live Gemini via `GEMINI_API_KEY`)

### Restaurant Partner
- Multi-step onboarding with document uploads
- Admin approval workflow
- Real-time order dashboard (Socket.io)
- Accept/reject orders with automatic refund on rejection
- Menu CRUD (categories, items, customizations, images)
- Stock management
- Profile and operating hours management
- Toggle open/closed status
- Razorpay Route onboarding for payout splits
- Transaction history

### Delivery Partner
- Onboarding with document verification
- Online/offline toggle
- Automatic proximity-based order assignment
- Real-time location sharing to customer
- Delivery OTP confirmation
- Earnings tracking

### Admin
- Full platform dashboard with KPIs and revenue chart
- User management (activate/suspend)
- Restaurant approval/suspension
- Delivery partner approval
- Coupon management
- Platform fee configuration
- Support ticket resolution
- Immutable audit logs for all admin actions

### Public Website Discovery
- Public brand and local discovery pages are crawlable without exposing account, checkout, or dashboard data.
- Restaurant detail pages are available to guests and use current approved, active restaurant and menu data.
- Sakoli landing page lists only current Sakoli restaurant records and remains non-indexable when listings are empty or unavailable.
- Public contact page reuses the customer-care phone already shown in the website header; no unverified address or email is published.
- Search metadata, structured data, robots rules, and a live sitemap must reflect verified public data only.

---

## Payment Model

- **Customer pays:** item price + delivery fee (Rs20-25) + platform fee (capped Rs5) + 2% tax - discount
- **Restaurant receives:** item subtotal - Tastifyy commission (default 15%) - restaurant's discount share
- **Delivery partner receives:** `max(Rs30, delivery_fee)` base earning with automated RazorpayX payout trigger on delivery
- **Tastifyy earns:** platform fee + commission from restaurants

Payment flow uses Razorpay Standard Checkout with Razorpay Route for automatic splits.

---

## Order Lifecycle

```
Customer places order (PENDING)
      ↓
Payment verified (RESTAURANT_CONFIRMED) [online] OR stays PENDING [COD]
      ↓
Restaurant marks PREPARING → triggers delivery partner assignment
      ↓
Delivery partner assigned (RIDER_ASSIGNED)
      ↓
Rider picks up (PICKED_UP) → SMS OTP sent to customer
      ↓
Out for delivery (OUT_FOR_DELIVERY)
      ↓
Delivered (customer enters OTP)
```

Cancellation at any stage triggers automatic refund if payment was captured.

---

## Notifications

| Type | Channel | Status |
|---|---|---|
| Auth OTP | BlackSMS SMS | IMPLEMENTED |
| Delivery OTP | BlackSMS SMS | IMPLEMENTED |
| Order status updates | Socket.io | IMPLEMENTED |
| Push notifications (order events) | FCM | CONFIG-GATED (code wired; requires production Firebase / `google-services.json` credentials) |
| In-app notification inbox | Socket.io + REST | IMPLEMENTED (Web dropdown + Mobile inbox screen) |

---

## Operational Cutover Items

| Item | Priority |
|---|---|
| Provision `REDIS_URL` & verify `FIREBASE_SERVICE_ACCOUNT_KEY` / `GOOGLE_SERVICES_JSON` in prod | HIGH |
| Verify Razorpay webhook `/api/payment/webhook` & RazorpayX / Route live settlement | HIGH |
| HTML escaping / strict sanitization audit on free-text UI inputs | LOW |

---

## Future Product / Roadmap

These are NOT implemented in any form:

- **Tastifyy Coins** — Loyalty/rewards program
- **Group Orders** — Multiple customers, one order
- **Subscription Plans** — Monthly customer passes
- **Tastifyy Pay** — Integrated wallet
- **Multi-language** — Hindi + regional languages
- **Dark Mode** — Full dark theme parity across all customer web screens

---

## Non-Functional Requirements

| Requirement | Target | Status |
|---|---|---|
| API response time | < 500ms (p95) | Healthy in live `/health` probes (not formally load tested) |
| Uptime | 99.5%+ | Recommend non-sleeping Render tier for production |
| Concurrent WebSocket connections | 1000+ | Not load tested |
| File upload size | 5MB max | IMPLEMENTED |
| Rate limiting | 1000 req/15min/IP (60 req/15min auth) | IMPLEMENTED |

---

## Security Requirements

| Requirement | Status |
|---|---|
| HTTPS enforced | YES (Render + Vercel) |
| JWT authentication on all protected routes | YES |
| RBAC enforcement | YES |
| Payment signature verification | YES |
| Webhook HMAC verification | YES |
| No raw card data stored | YES |
| Input validation | YES (basic) |
| XSS protection | PARTIAL (no explicit sanitization) |
| SQL injection protection | YES (Prisma parameterized) |
| CORS configured | YES |
| Rate limiting | YES |
