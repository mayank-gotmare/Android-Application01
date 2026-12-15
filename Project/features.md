# Tastifyy — Complete System Design & Features Specification

> **Source of Truth:** Verified directly against the repository (`main` / `test` branches: `backend/`, `website/`, `tastifyyApp/`, `Project/`).  
> **Live Web URL:** `https://android-application01.vercel.app/` (custom domain `https://www.tastifyy.in`)  
> **Backend API:** `https://tastifyyps.onrender.com`

---

## 1. System Architecture & Tech Stack

Tastifyy is a multi-role food delivery platform connecting **Customers**, **Restaurant Partners**, **Delivery Partners**, and **Platform Admins** through a centralized monolith backend and two client applications.

| Layer | Technology & Purpose |
|---|---|
| **Backend API & WebSockets** | Node.js, Express, TypeScript, Passport-JWT, Socket.IO, Helmet, `express-rate-limit` (`backend/src/index.ts`) |
| **Database & ORM** | PostgreSQL (Supabase) managed via Prisma 7 (`backend/prisma/schema.prisma`, 20+ models) |
| **File Storage** | Supabase Storage (`restaurant-assets` bucket) with signed URL support for KYC documents |
| **Queues & Caching** | Redis + BullMQ (`REDIS_URL`) with automatic in-memory `MemoryRedis` / `MemoryQueue` fallback (`sms`, `notification`, `assignment`, `orderTimeout`, `whatsapp`, `payout`, `refund`) + 60s durable PostgreSQL `sweeper.ts` |
| **Web Frontend (`website/`)** | React 19, Vite 8, TypeScript, React Router v7, Zustand, Axios, `@react-oauth/google`, Socket.IO Client, PWA (`manifest.json`, `sw.js`), Vercel |
| **Mobile App (`tastifyyApp/`)** | Expo SDK 57, React Native 0.86, React 19, `expo-router`, Zustand v5, Axios + `XMLHttpRequest` multipart uploads, `@react-native-google-signin/google-signin`, `expo-location`, `expo-notifications` (FCM), `react-native-razorpay`, Expo EAS (`com.tastifyy.app`) |
| **External Integrations** | Razorpay (Checkout, Route splits, RazorpayX payouts, Webhooks), BlackSMS (OTP & delivery OTP), Google OAuth, Firebase Admin FCM, Meta WhatsApp Cloud API, Nominatim / India Post Pincode API |

---

## 2. Authentication, Sessions & Security

### 2.1 Auth Methods
- **Email & Password (`POST /api/auth/register`, `POST /api/auth/login`):**
  - Supports registration for `customer`, `restaurant_partner`, and `delivery_partner` (blocks `admin` self-registration).
  - Supports optional `dob` and `profile_photo` multipart upload on registration.
  - Issues custom **HS256 JWT** signed with `JWT_SECRET`.
- **Phone OTP (`POST /api/auth/otp/send`, `POST /api/auth/otp/verify`):**
  - Dispatches 5-minute expiring OTP via BlackSMS, stored in Redis (or in-memory TTL fallback) with atomic send-lock.
  - Available on Web Customer Login (`website/src/pages/customer/Login.tsx`).
- **Google OAuth (`POST /api/auth/google`):**
  - **Web:** `@react-oauth/google` One-Tap / button flow.
  - **Mobile:** Native `@react-native-google-signin/google-signin` (guarded for Expo Go compatibility via `isNativeGoogleSigninAvailable()`).
  - Existing users sign in directly; unregistered Google users (`GOOGLE_USER_NOT_REGISTERED`) transition to a `+91` phone collection step (`google_phone` mode) and complete registration.
- **Guest Browse:** Supported on Web public discovery pages and Mobile Customer portal (`Browse as Guest` on `PortalAuthScreen`).

### 2.2 Session, RBAC & Security Controls
- **Passport-JWT Strategy (`backend/src/config/passport.ts`):** Dual verification supporting HS256 (`JWT_SECRET`) and RS256 (Supabase JWKS).
- **Session Validation & Logout:** `GET /api/auth/me` validates session on app mount (`initAuth()`); `POST /api/auth/logout` adds token to server-side JWT revocation blacklist (Redis / TTL) and clears local auth, cart, favorites, active order, and socket state.
- **Role-Based Access Control (`authenticate`, `authorizeRole`):** Enforced on backend routes, Web `ProtectedRoute.tsx`, and Mobile `RoleRouteGuard.tsx`.
- **Rate Limiting & Headers:** Global limit (1000 req / 15 min / IP), strict `/api/auth` limit (60 req / 15 min / IP), Helmet with `COOP: same-origin-allow-popups`, `trust proxy: 1`.
- **PII Encryption (`piiCrypto.ts`):** AES-256-GCM encryption at rest (`PII_ENCRYPTION_KEY`) for sensitive bank account, PAN, and Aadhaar fields.

---

## 3. Customer Functionalities

### 3.1 Discovery, Location & Search
- **Location Detection & Zones:**
  - Auto-detects GPS coordinates (`navigator.geolocation` on Web, `expo-location` on Mobile) with reverse-geocoding (Nominatim / BigDataCloud) and 6-digit Indian pincode lookup (`api.postalpincode.in`).
  - Defaults to Sakoli (`441802`) with 12 predefined `DELIVERY_ZONES` and Haversine distance calculation.
  - Reuses saved default address before prompting GPS.
- **Home & Restaurant Listing (`/customer/home`, `/customer/restaurants`):**
  - Displays active, approved, visible, open-first restaurants sorted by distance.
  - Filter tabs: `all`, `for_you`, `trending`, `top_rated`, `fast_delivery`, `offers`, `veg`, plus `Open Now` toggle and cuisine filter chips.
- **Cuisines & Offers (`/customer/cuisines`, `/customer/offers`):**
  - Dynamic cuisine directory linking to filtered restaurant results.
  - Active platform and restaurant promo coupons (`GET /api/customer/offers`) with one-tap copy / selection.
- **Unified Search (`/customer/search`):** Searches both restaurants and individual dishes (`GET /api/restaurants/search?q=...`) with veg/open filters.
- **Favorites (`/customer/favorites`):** Optimistic save/remove favorite restaurants synced via `GET/POST/DELETE /api/customer/favorites`.

### 3.2 Menu, Cart & Checkout
- **Restaurant Detail & Menu (`/restaurant/:seoSlug`, `/customer/restaurants/:id`):**
  - Displays restaurant status, rating, average prep time, pure-veg badge, sticky category navigation, and dish cards.
  - **Customizations (`CustomizationModal`):** Supports required/optional and single/multi-select variant and add-on groups with dynamic pricing.
- **Single-Restaurant Cart (`useCartStore`):**
  - Persisted locally (`localStorage` on Web, `AsyncStorage` on Mobile); prompts confirmation before replacing items from a different restaurant.
  - Real-time calculation of item subtotal, distance-based delivery fee, 2% GST tax, platform fee, and coupon discounts.
- **Checkout (`/customer/checkout`, `/(customer)/cart`):**
  - Address selection, inline new-address creation (with GPS/pincode autofill), and explicit address confirmation gate.
  - Coupon validation (`POST /api/orders/validate-coupon`) enforcing `max_uses_per_user` and `max_uses_total`.
  - Dynamic launch-day config (`GET /api/orders/checkout-config`) controlling `onlinePaymentEnabled`, `freeDeliveryEnabled`, and `deliveryCharge`.
  - **Idempotent Order Placement (`POST /api/orders`):** Enforces DB-level `idempotency_key`, validates service radius and item stock, and decrements `stock_quantity` atomically.
  - Payment options: **Cash on Delivery (COD)** and **Razorpay Online** (`upi`, `card`, `net_banking`, `wallet`).

### 3.3 Live Order Tracking, Ratings & Support
- **Order History (`/customer/orders`):** `All`, `Active`, and `Past` tabs (Mobile groups by `Today`, `Yesterday`, `Earlier This Week`), plus 1-click **Reorder** to cart.
- **Real-Time Order Tracking (`/customer/orders/:id`):**
  - 8-stage lifecycle tracker (`pending` → `restaurant_confirmed` → `preparing` → `ready` → `rider_assigned` → `picked_up` → `out_for_delivery` → `delivered`).
  - Live rider GPS distance (Haversine via Socket.IO `rider_location_update`), Google Maps link, and click-to-call rider.
  - Displays **4-digit Delivery OTP** required for rider handoff.
  - Persistent floating `ActiveOrderBar` / `CustomerBottomCards` across customer screens.
- **Order Cancellation:** Permitted while `pending` (and `restaurant_confirmed` before `preparing` on backend), restoring stock and auto-triggering refund for paid online orders.
- **Ratings & Reviews (`POST /api/orders/:id/rate`, `POST /api/reviews`):** Post-delivery 1–5 star ratings for food, restaurant, and delivery partner, plus review text and optional tags/photos.
- **Support Tickets (`GET/POST /api/support`):** Create and track issue tickets (`missing_item`, `wrong_item`, `payment_issue`, `delivery_issue`, `restaurant_issue`, `account_issue`) linked to orders.
- **Profile & Address Book (`/customer/profile`):** Edit name, phone, email, DOB; upload/delete profile photo (`Supabase Storage`); full saved address CRUD with default assignment and soft-delete.
- **Notification Inbox:** Header `NotificationBell` dropdown with Web Audio chime on Web; dedicated `Notifications` screen with unread badge and deep-linking on Mobile (`PATCH /api/notifications/:id/read`, `read-all`).

---

## 4. Restaurant Partner Functionalities

### 4.1 Live Kitchen Display & Order Management
- **Kitchen Dashboard (`/restaurant/dashboard`):**
  - 3-column Kanban board (`NEW ORDERS`, `PREPARING`, `READY / PICKUP`) powered by Socket.IO (`order:created` and lifecycle events) + haptic/audio alerts.
  - `Accepting Orders` open/closed toggle (`PATCH /api/profile/accepting-orders`).
  - **Order State Transitions (`PUT /api/orders/:id/status`):** Accept (`restaurant_confirmed`), Reject (`rejected` — auto-refunds online payments), `preparing`, and `ready`.
  - Accepting/preparing triggers automatic proximity-based delivery partner assignment (`assignDeliveryPartner`).

### 4.2 Menu, Variants, Add-ons & Bulk Import
- **Menu Categories & Items (`/restaurant/menu`):**
  - Full CRUD for categories (with display ordering) and dishes (price, veg/non-veg, prep time, bestseller, optional `stock_quantity` auto-decrement).
  - Availability toggle, 1-click dish duplication (`POST /api/menu/items/:id/duplicate`), and dish photo upload/delete.
- **Variants & Reusable Add-ons:**
  - Item-level variant groups (`/api/menu/items/:id/variants`) and store-wide add-on groups (`/api/menu/addons`).
- **CSV Bulk Import (`POST /api/menu/bulk-import`):** Upload CSV (`Name,Description,Price,Category,IsVeg,PrepTimeMins`) via Web or Mobile document picker.

### 4.3 Analytics, Coupons, Reviews & Store Profile
- **Analytics (`/restaurant/analytics`):** Period filters (`today`, `yesterday`, `7d`, `30d`, `custom`), KPIs (Gross Revenue, Net Revenue, AOV, Discounts), dual-area revenue chart, and sortable per-item earnings breakdown (`GET /api/analytics/restaurant`).
- **Transactions & Settlements (`/restaurant/transactions`):** Completed order history with commission, discount share, and net transfer breakdown (`GET /api/orders/restaurant/transactions`).
- **Coupons (`/restaurant/coupons`):** Create restaurant-funded percentage/flat coupons with min order, cap, usage limits, and expiry; toggle active/inactive.
- **Reviews (`/restaurant/reviews`):** View average Food/Restaurant/Delivery ratings and customer feedback.
- **Store Profile & Hours (`/restaurant/profile`):** Edit store details, upload/delete logo & cover image, configure day-by-day `RestaurantOperatingHour`, manage GPS/pincode location (with `RestaurantLocationChangeRequest` support), and manage bank/PAN/Razorpay Route KYC.

---

## 5. Delivery Partner Functionalities

### 5.1 Online Status, Order Assignment & Live Tracking
- **Online/Offline Toggle (`PATCH /api/delivery/status`):** Controls rider eligibility for auto-assignment and pool claims.
- **Dual Assignment Model (`assignment.service.ts` & `/api/delivery/orders/*`):**
  - **Automatic Proximity Assignment:** Haversine nearest-first matching of online, idle riders.
  - **Available Pool (Pull-Claim):** Riders can browse and claim available orders (`POST /api/delivery/orders/:id/accept`) with guaranteed minimum base earning (`computeRiderEarning`).
- **Active Delivery & Navigation (`/delivery/dashboard`, `/(delivery)/home`):**
  - Pickup and dropoff addresses with Google Maps navigation links and `tel:` call actions.
  - **Live GPS Broadcast:** During `out_for_delivery`, continuously watches GPS (`watchPosition` / `Location.watchPositionAsync`) and emits `update_location` over Socket.IO + `POST /api/delivery/location` to relay live position to the customer room.
- **2-Step OTP Delivery Completion:**
  - Progresses `picked_up` → `out_for_delivery` → `delivered`.
  - Requires 4-digit **Delivery OTP** verification (`POST /api/delivery/orders/:id/verify-otp`) and COD collection confirmation before marking `delivered`.

### 5.2 Earnings & Profile
- **Earnings & History (`/delivery/earnings`):** Today, Week, Month, and All-Time KPIs, 7-day earnings bar chart (`GET /api/delivery/earnings`), and paginated delivery history with payout status badges (`GET /api/delivery/orders/history`).
- **Rider Profile (`/delivery/profile`):** Edit personal info, avatar upload, vehicle type/number/model, service location pinning, and bank account / IFSC / UPI payout details.

---

## 6. Admin Console Functionalities

Accessible via `/admin/dashboard` (Web) and `/(admin)/dashboard` (Mobile), organized into 10 management tabs:
1. **Overview:** Marketplace KPIs (`GET /api/admin/dashboard`), 30-day daily revenue chart (`GET /api/analytics/admin`), and Launch Day Operations / order status breakdown (`GET /api/admin/launch-status`).
2. **Restaurant Management:** Filter (`pending`, `active`, `rejected`, `suspended`, `all`), inspect signed KYC documents (`GET /api/admin/documents/signed-url`), and Approve / Reject / Suspend / Reactivate restaurants.
3. **Delivery Fleet Management:** Filter and Approve / Reject delivery partners.
4. **Live Order Monitor:** Status-filtered order table (`GET /api/admin/orders`) with real-time Socket.IO updates and manual status override.
5. **User Management:** Searchable user directory (`GET /api/admin/users`) with Block / Unblock controls (`PATCH /api/admin/users/:id/block`).
6. **Payouts & Failed Refunds:** List delivery payouts (`GET /api/admin/payouts`), trigger/retry RazorpayX payouts (`POST /api/payments/payout`, `POST /api/admin/payouts/:id/retry`), and inspect/retry failed customer refunds (`GET /api/admin/refunds/failed`, `POST /api/admin/refunds/:orderId/retry`).
7. **Support Center:** View and resolve customer tickets (`PATCH /api/admin/support/:id/resolve`) with resolution notes and optional **Cancel & Issue Refund**.
8. **Audit Logs & WhatsApp Alerts:** Immutable paginated `AdminAuditLog` viewer (`GET /api/admin/audit-logs`) and backup WhatsApp alert delivery logs & recipient management (`GET/PUT /api/admin/whatsapp-alerts`).
9. **Platform Config:** Live editing of `AdminConfig` keys (`PLATFORM_FEE`, `DELIVERY_BASE_FEE`, `DELIVERY_PER_KM_FEE`, `ORDER_ACCEPT_TIMEOUT_MINS`, `ONLINE_PAYMENT_ENABLED`, `FREE_DELIVERY_ENABLED`, `LAUNCH_DAY_END_DATE`, `WHATSAPP_ALERT_RECIPIENTS`).
10. **Admin Profile:** Profile details and avatar upload/delete.

---

## 7. Onboarding & KYC Workflows

- **Customer Onboarding (`/onboarding/customer`):** 2-step setup (dietary preference / DOB + primary delivery address with GPS reverse-geocoding) via `PATCH /api/onboarding/customer`.
- **Restaurant Onboarding (`/onboarding/restaurant`):** 3-step wizard: (1) Store details, (2) GPS/pincode location, service radius & prep time, (3) PAN, bank account, IFSC & 3-step Razorpay Route linked-account creation; document uploads (FSSAI, PAN, logo, cover) via `POST /api/onboarding/restaurant/documents`.
- **Delivery Partner Onboarding (`/onboarding/delivery`):** 2-step wizard: (1) Vehicle & driving license details, (2) Service area, availability (`full_time` / `part_time`), bank/UPI details, and KYC document uploads (ID proof, license, RC).
- **Application Status (`/onboarding/status`):** Polls `/api/onboarding/{restaurant|delivery}/status` for `pending`, `rejected`, `suspended`, or auto-redirects to partner dashboard once `active`.

---

## 8. Payments, Refunds & Payouts Architecture

- **Fee Formula:**
  - `delivery_fee`: Distance-based (`<= 2 km`: ₹20, `2–5 km`: ₹22, `> 5 km`: ₹25; overridden to ₹0 if `FREE_DELIVERY_ENABLED`).
  - `tax_amount`: 2% of `item_subtotal`.
  - `platform_fee`: Capped at ₹5 (via `AdminConfig`).
- **Online Checkout & Verification:** `POST /api/orders` creates a Razorpay Order (with Route transfer `on_hold=1` if restaurant Route account is active); `POST /api/orders/verify-payment` verifies HMAC-SHA256 signature and confirms the order.
- **Webhooks (`/api/payment/webhook`):** Raw-body HMAC-verified Razorpay webhook handler for async payment, refund, and payout events.
- **Automated & Idempotent Refunds (`processRefund`):** Triggered automatically on restaurant rejection, customer cancellation, or 10-minute restaurant response timeout. Reverses Route transfers if applicable, blocks duplicate refunds via `refund_status`, and rolls back order status on synchronous refund failure.
- **Razorpay Route (Restaurant Settlements):** 4-endpoint onboarding (`/api/payments/linked-account`, `stakeholder`, `product-config`, `bank-account`) + post-delivery `on_hold` transfer release (`payout.service.ts`).
- **RazorpayX (Delivery Rider Payouts):** Automated post-delivery payout creation (Contacts + Fund Accounts + Payouts) with atomic DB locking, deterministic idempotency keys, and retryable `payoutQueue` / admin retry.

---

## 9. Real-Time, Notifications & Background Jobs

- **Socket.IO (`backend/src/socket.ts`):**
  - Rooms: `customer_<userId>`, `restaurant_<userId>`, `restaurant_<restaurantId>`, `delivery_<partnerId>`, `admin`.
  - Events: `order:created`, `order:restaurant_confirmed`, `order:preparing`, `order:ready`, `order:rider_assigned`, `order:picked_up`, `order:out_for_delivery`, `order:delivered`, `order:cancelled`, `order:rejected`, `delivery:assigned`, `rider_location_update`, `notification:new`.
- **Multi-Channel Notifications:**
  - **In-App:** Persisted `Notification` model + real-time Socket.IO push.
  - **Push (FCM):** Firebase Admin (`notification.service.ts`) + Expo `Notifications.getDevicePushTokenAsync()` (`tastifyy_orders` Android channel); requires `FIREBASE_SERVICE_ACCOUNT_KEY` and `google-services.json` in production.
  - **SMS (BlackSMS):** Login OTPs and 4-digit delivery handoff OTPs.
  - **WhatsApp (`whatsapp.service.ts`):** Backup order alert notifications with `WhatsAppNotificationLog` retry tracking.
- **Durable Recovery Sweeper (`backend/src/jobs/sweeper.ts`):** Runs every 60 seconds against PostgreSQL to:
  1. Auto-cancel `pending` orders exceeding `ORDER_ACCEPT_TIMEOUT_MINS` (restoring stock, logging `AdminAuditLog`, and queueing refunds).
  2. Retry failed `WhatsAppNotificationLog` deliveries (up to 3 attempts).
  3. Re-queue stalled `refund_pending` orders older than 5 minutes.

---

## 10. AI Assistant — FoodieBot

- **Endpoint (`POST /api/ai/recommend`):** Authenticated dish recommendation engine combining deterministic intent extraction (budget/max price, veg/non-veg in English/Hindi/Marathi, keyword matching) with live DB queries scoped to active, open restaurants in the user's pincode/city (and optional `GEMINI_API_KEY` enrichment).
- **Web (`FoodieBot.tsx`) & Mobile (`Assistant.tsx`):** Floating/tabbed chat interface with quick-prompt chips, guest-mode local search fallback on Mobile, dish cards with ratings/images, and 1-click **Add to Cart**.

---

## 11. SEO, Local Discovery & PWA (Website)

- **Dynamic Metadata (`SeoMetadata.tsx`):** Manages page `<title>`, `<meta name="description">`, `robots` (`index,follow` / `noindex,follow`), Open Graph, Twitter cards, canonical URLs, and JSON-LD structured data (`Restaurant`, `Menu`, `BreadcrumbList`, `FAQPage`, `ContactPage`).
- **Local SEO Landing (`/food-delivery-in-sakoli`):** Dedicated Sakoli discovery page with FAQ schema and live restaurant grid.
- **Live XML Sitemap (`GET /api/seo/sitemap.xml`):** Proxied from Vercel `/sitemap.xml`; dynamically lists public pages and approved, visible, active restaurants with available menus.
- **PWA (`manifest.json`, `sw.js`):** Installable standalone web app (`Tastifyy`, `#FF7900` theme) with network-first service worker caching and `beforeinstallprompt` install UX on `Landing.tsx`.
