# Functionality — Tastifyy

```
Last Updated: 2026-12-03
Source of Truth: Current codebase
Status: Current
```

Legend: IMPLEMENTED | PARTIAL | BROKEN | PLANNED

---

## Customer Functionality

| Feature | Status | Notes |
|---|---|---|
| **Registration** (email+password) | IMPLEMENTED | Via /auth/register |
| **Login** (email+password) | IMPLEMENTED | Returns custom JWT |
| **Google Login** | IMPLEMENTED | Existing user: signs in. New user: redirects to /customer/register with pre-filled email/name |
| **OTP Login** (phone) | IMPLEMENTED | Redis-backed when `REDIS_URL` is set; TTL in-memory fallback without Redis |
| **Logout** | IMPLEMENTED | Server-side JWT revocation blacklist (`REDIS_URL` / TTL) + local store clear |
| **Session Persistence** | IMPLEMENTED | initAuth() validates token on mount via GET /auth/me |
| **Profile View** | IMPLEMENTED | Name, phone, email, DOB, photo |
| **Profile Edit** | IMPLEMENTED | Name, phone, email, DOB |
| **Profile Photo Upload** | IMPLEMENTED | Upload to Supabase Storage |
| **Profile Photo Delete** | IMPLEMENTED | |
| **Address List** | IMPLEMENTED | Shows non-deleted addresses, default first |
| **Add Address** | IMPLEMENTED | With optional GPS coordinates |
| **Delete Address** | IMPLEMENTED | Soft-delete, re-assigns default if needed |
| **Set Default Address** | IMPLEMENTED | |
| **Restaurant Discovery** | IMPLEMENTED | Sorted by created_at, active restaurants only |
| **Restaurant Search** | IMPLEMENTED | Search by name/cuisine across both website and mobile |
| **Restaurant Detail + Menu** | IMPLEMENTED | Grouped by category, customizations, images |
| **Cart** | IMPLEMENTED | Zustand store (website + mobile), quantity management |
| **Checkout** | IMPLEMENTED | Razorpay online + COD, address confirmation required |
| **Coupon Application** | IMPLEMENTED | Validates against DB, applies discount |
| **Order Placement** | IMPLEMENTED | Idempotency key enforced, stock decremented |
| **Payment Verification** | IMPLEMENTED | HMAC signature check |
| **COD Orders** | IMPLEMENTED | payment_status=pending on creation |
| **Order History** | IMPLEMENTED | All orders with status |
| **Order Detail** | IMPLEMENTED | Full breakdown, tracking events |
| **Real-time Order Tracking** | IMPLEMENTED | Socket.io events for status changes |
| **Delivery OTP Confirmation** | IMPLEMENTED | 4-digit OTP sent via SMS when out_for_delivery |
| **Order Rating** | IMPLEMENTED | Food, restaurant, delivery ratings after delivery |
| **Review Submission** | IMPLEMENTED | Via /api/reviews |
| **Support Ticket** | IMPLEMENTED | Create and list tickets |
| **AI Recommendations** | IMPLEMENTED | Rule-based dish matcher + optional live Gemini (`GEMINI_API_KEY`) on Web & Mobile |
| **Cuisines Page** | IMPLEMENTED | Dynamic cuisine discovery + filters backed by live restaurants |
| **Offers Page** | IMPLEMENTED | Dedicated `Offers` screen fed by `GET /api/customer/offers` + one-tap copy |
| **Favorites** | IMPLEMENTED | Save/remove favorites across Web & Mobile (`useFavoriteStore`) |
| **Order Cancellation** | IMPLEMENTED | Customer cancel permitted while `pending` or `restaurant_confirmed` before `preparing` |
| **About Page** | IMPLEMENTED | Static info page |
| **FCM Push Notifications** | PARTIAL | Backend Firebase Admin + mobile channel/token registration wired; requires `FIREBASE_SERVICE_ACCOUNT_KEY` & `GOOGLE_SERVICES_JSON` in prod |

---

## Restaurant Partner Functionality

| Feature | Status | Notes |
|---|---|---|
| **Registration/Onboarding** | IMPLEMENTED | Multi-step via website |
| **Document Upload** | IMPLEMENTED | FSSAI, PAN, logo, cover via Supabase Storage |
| **Admin Approval** | IMPLEMENTED | Admin reviews and activates |
| **Login** | IMPLEMENTED | Email/password |
| **Restaurant Profile Edit** | IMPLEMENTED | Name, description, contact, location, hours |
| **Logo/Cover Upload** | IMPLEMENTED | Supabase Storage |
| **Operating Hours** | IMPLEMENTED | Day-by-day open/close times |
| **Toggle Open/Closed** | IMPLEMENTED | is_open toggle |
| **Menu Category CRUD** | IMPLEMENTED | Create, rename, delete, reorder |
| **Menu Item CRUD** | IMPLEMENTED | Create, edit, delete, toggle availability |
| **Menu Item Image Upload** | IMPLEMENTED | Supabase Storage |
| **Menu Customizations** | IMPLEMENTED | Groups + options with prices |
| **Stock Management** | IMPLEMENTED | Optional stock_quantity, auto-decrements on order |
| **Live Order Dashboard** | IMPLEMENTED | Socket.io real-time feed of pending/active orders |
| **Accept Order** | IMPLEMENTED | Sets status to restaurant_confirmed → triggers delivery assignment |
| **Reject Order** | IMPLEMENTED | Triggers automatic refund if payment was made |
| **Update Order Status** | IMPLEMENTED | preparing, ready transitions |
| **Transactions/Earnings** | IMPLEMENTED | DB-backed net settlement, commission & discount breakdown |
| **Analytics & Reviews** | IMPLEMENTED | Restaurant revenue/top-items analytics & customer review feed (Web + Mobile) |
| **Add-ons & Variants** | IMPLEMENTED | Option groups, add-ons, operating hours modal & CSV menu bulk import (Mobile + Web) |
| **Razorpay Route Onboarding** | IMPLEMENTED | Linked account, stakeholder, product config, bank account steps |

---

## Delivery Partner Functionality

| Feature | Status | Notes |
|---|---|---|
| **Onboarding** | IMPLEMENTED | Via website + mobile |
| **Document Upload** | IMPLEMENTED | ID proof, driving license, RC |
| **Admin Approval** | IMPLEMENTED | |
| **Login** | IMPLEMENTED | Email/password (website) / OTP (mobile) |
| **Toggle Online/Offline** | IMPLEMENTED | is_online flag |
| **View Active Order** | IMPLEMENTED | Currently assigned order |
| **Delivery Assignment** | IMPLEMENTED | Proximity-first Haversine assignment + pull-claim available feed (`>= Rs30` base earning) |
| **Live Location Update** | IMPLEMENTED | Socket.io `update_location` verified against active assignment -> relayed to customer room |
| **Order Status Update** | IMPLEMENTED | picked_up → out_for_delivery → delivered |
| **Delivery OTP Entry** | IMPLEMENTED | Required to mark as delivered |
| **Earnings View** | IMPLEMENTED | Basic earnings summary |
| **Profile Management** | IMPLEMENTED | |

---

## Admin Functionality

| Feature | Status | Notes |
|---|---|---|
| **Login** | IMPLEMENTED | Email/password |
| **Dashboard KPIs** | IMPLEMENTED | Revenue, orders, AOV, estimated commission |
| **Revenue Chart** | IMPLEMENTED | 30-day daily chart |
| **User Management** | IMPLEMENTED | List, view, activate/suspend users |
| **Restaurant Management** | IMPLEMENTED | List, view, approve/reject/suspend |
| **Delivery Partner Management** | IMPLEMENTED | List, approve/reject |
| **Order Management** | IMPLEMENTED | View all orders, update status |
| **Coupon Management** | IMPLEMENTED | Create, edit, delete coupons |
| **Platform Config** | IMPLEMENTED | Edit PLATFORM_FEE, DELIVERY fees |
| **Support Ticket Management** | IMPLEMENTED | View and resolve tickets |
| **Audit Log** | IMPLEMENTED | Immutable log of admin actions (refunds, cancellations) |
| **Manual Refund Trigger** | IMPLEMENTED | Admin can trigger refund via status update |

---

## Cross-Platform Feature Matrix

| Feature | Website | Mobile App |
|---|---|---|
| Customer Login | YES | YES |
| Customer Google Login | YES | YES (mobile OAuth flow + phone completion) |
| Restaurant Discovery | YES | YES |
| Cart + Checkout | YES | YES |
| Order Tracking | YES | YES |
| Delivery Partner Dashboard | YES | YES |
| Restaurant Dashboard | YES | YES |
| Admin Dashboard | YES | YES |
| AI Assistant | YES | YES |
| OTP Login | YES | YES |

---

## Known Production Env / Operational Dependencies

| Feature | Status | Notes |
|---|---|---|
| Redis OTP & BullMQ durability | CONFIG-GATED | Uses `REDIS_URL` + BullMQ when set; falls back to in-memory TTL + 60s DB `sweeper.ts` |
| FCM push in production | CONFIG-GATED | Needs `FIREBASE_SERVICE_ACCOUNT_KEY` (Render) + `GOOGLE_SERVICES_JSON` (EAS) |
| Real payout & Route settlement | IMPLEMENTED | Automated RazorpayX payout trigger on delivery & Route `on_hold` release (requires live RazorpayX env) |
| Notification inbox | IMPLEMENTED | Customer header bell dropdown (Web) & Notifications screen + unread badge (Mobile) |
| Restaurant-side order expiry/timeout | IMPLEMENTED | 10-minute durable DB sweeper (`sweeper.ts`) + `order-timeout` queue with auto-refund |
