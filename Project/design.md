# Design System — Tastifyy

```
Last Updated: 2026-12-03
Source of Truth: website/src/index.css, website/src/pages/**, tastifyyApp/constants/theme.ts, tastifyyApp/app/**
Status: Current (describes implemented design)
```

---

## Brand Identity

| Attribute | Value |
|---|---|
| Brand Name | Tastifyy |
| Brand Symbol | "T" in a rounded orange square |
| Primary Color | `#FF7900` (vibrant warm orange) |
| Secondary Color | `#E36D00` (darker orange) / `#269B24` (fresh green accent) |
| Dark/Text Color | `#171717` (near-black) |
| Background Light | `#FFF5E8` (warm cream) |
| Brand Voice | Premium, energetic, warm, food-forward |

---

## Color Palette

| Token | HEX | Usage |
|---|---|---|
| `brand-primary` | `#FF7900` | Buttons, icons, active states, accents |
| `brand-secondary` | `#E36D00` | Button hover, secondary accents (`#269B24` veg/online green) |
| `brand-dark` | `#171717` | Text, headings |
| `brand-light` | `#FFF5E8` | Page backgrounds |
| White | `#FFFFFF` | Cards, modals |
| Gray 200 | `#E5E7EB` | Borders, dividers |
| Gray 500 | `#6B7280` | Secondary text |

---

## Typography

- **Font Family:** System fonts (Inter/Roboto from Tailwind base). Google Fonts not explicitly loaded.
- **Website (Tailwind classes):**
  - `text-4xl font-black` — Hero headings
  - `text-3xl font-bold` — Page headings
  - `text-lg font-medium` — Subheadings
  - `text-sm font-medium` — Labels
- **Mobile (React Native):**
  - fontWeight: '900' for brand name
  - fontSize: 28 for brand, 36 for logo

---

## Component Library (Website)

### Logo Component (`components/ui/Logo.tsx`)
- Renders "T" in orange rounded square + "Tastifyy" text
- Supports `size` prop (sm/md/lg) and `invert` for light-on-dark

### Buttons
- **Primary:** Orange bg, white text, rounded-xl, shadow, hover-lift effect
  - `bg-brand-primary hover:bg-brand-secondary hover:-translate-y-0.5 shadow-lg shadow-brand-primary/30`
- **Disabled:** `opacity-70 cursor-not-allowed`
- **Loading state:** Spinning white circle + text change

### Cards
- `rounded-3xl shadow-2xl` for major containers (login cards)
- `rounded-xl` for content cards (restaurant cards, order cards)
- Hover: subtle scale + shadow elevation

### Forms / Inputs
- `rounded-xl border border-gray-200 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20`
- Password toggle (Eye/EyeOff icons from Lucide)
- Error state: `bg-red-50 text-red-500 border border-red-100 rounded-xl`

### Navigation (Website)
- **Customer:** `Header.tsx` with sticky glassmorphism effect (backdrop-blur)
  - Desktop: Links + search + profile
  - Mobile: Hamburger menu + bottom nav (`MobileBottomNav.tsx`)
- **Restaurant:** Left sidebar in `DashboardLayout.tsx` (sticky, collapsible)
- **Admin:** Similar left sidebar
- **Delivery:** Simple top bar layout

### Page Layouts
- **Auth pages (Login/Register):** 2-column card layout (brand image + form)
  - Left: Brand gradient panel with quote
  - Right: Form panel
- **Customer Home:** Header + hero search + restaurant grid
- **Public Sakoli Discovery:** Existing customer header, responsive local-food introduction, live restaurant cards, current cuisine labels, and FAQs; only API-backed listings are shown.
- **Contact:** Existing customer header with one call-to-action for the current customer-care phone; no unsupported contact details or hours.
- **Restaurant Dashboard:** Sidebar + content area with real-time order cards
- **Admin Dashboard:** Wide table-focused layout with KPI cards

---

## Mobile Design (tastifyyApp)

### Splash Screen
- Cream background (`#FFF5E8`)
- Orange rounded square with "T" (72x72, radius 20)
- "Tastifyy" brand name (28px, fontWeight 900)
- Orange spinner

### Mobile Customer Home Screen (Redesign Reference)
- **Top Bar:** Tastifyy brand logo + "Tastifyy", Search icon, Cart button with dynamic badge counter (`useCartStore`), and profile/menu shortcut.
- **Hero Banner:** Full-bleed rich dark food banner with overlay:
  - Pill subtitle: "Good Food • Great Mood"
  - Main headline: "Multiple Restaurants \nOne Platform" (accentuated with brand primary orange)
  - Description: "Explore a variety of cuisines from your favorite restaurants."
  - Embedded Search Input: Rounded pill search bar with search icon and placeholder "Search for restaurants or cuisines..."
- **Horizontal Filter & Cuisine Carousel:** Circular category icon badges with active underline indicator:
  - "All", "Favorites", and live restaurant cuisine chips (e.g., "North Indian", "Biryani", "Chinese", "Fast Food", "South Indian", "Desserts", "Beverages").
- **Top Restaurants Section:**
  - Section header: "Top Restaurants" (bold), subtitle "Discover the best food from top restaurants near you.", and right-aligned "View All →".
- **Dynamic Restaurant Card with Menu Items Preview Carousel:**
  - Header Row: Circular restaurant logo/monogram, Restaurant name, cuisine tags, live star rating (`★ {avg_rating}` + review count, or `★ New` when zero reviews), delivery time (`🛵 30-40 min`), "Open" status badge, Favorite heart toggle, and chevron.
  - Preview Dish Carousel: Horizontal scroll of real menu items belonging to that restaurant, showing dish photo with rounded corners, dish title, and bold brand orange price (`₹${price}`).
- **Bottom Navigation Bar (Mobile Customer):** 5 aligned items in `(customer)/_layout.tsx`:
  - 1. Home (active brand orange)
  - 2. Search
  - 3. Center Circular AI Stars Button (custom `tabBarButton` rendering a `44x44` `#FF7900` circle with white `sparkles` icon, centered vertically/horizontally with zero text label, routes to `/(customer)/Assistant`)
  - 4. Orders
  - 5. Account
- **Mobile Restaurant Partner Portal:**
  - **Menu Manager (`(restaurant)/menu.tsx`):** Segmented pill switcher (`Menu Items` / `Categories`), uniform horizontal filter pills, structured dish cards (left veg/category meta, title, bold price, description; right `78x78` dish image/placeholder; bottom stock status pill + switch, Edit pill & Delete button), and `KeyboardAvoidingView` bottom-sheet Add/Edit Item modal with sticky inline validation banner, compact photo + `Pure Veg`/`Non-Veg` dietary pills row, bordered inputs, and pinned `Cancel` / `Add to Menu` footer.
  - **Restaurant Profile (`(restaurant)/profile.tsx`):** Identity hero card with live open/closed toggle strip, 2x2 Partner Tools grid (`Analytics`, `Reviews`, `Coupons`, `Earnings`), uniform 2-column form sections with `popup`/`toast` feedback and `KeyboardAvoidingView`.

### Navigation (Mobile)
- Tab-based navigation (expo-router layout groups)
- No shared bottom nav component — each role group has its own layout

### Colors (same brand, React Native)
- Primary: `#FF7900` (`primaryDark`: `#E36D00`)
- Secondary / Fresh Accent: `#269B24`
- Background: `#FFF5E8`, `#FFFFFF`
- Text: `#171717`

### Pop-up Message & Toast Notification System (Mobile & Web)
- **Design Philosophy:** Replaces static, unbranded OS dialogs (`Alert.alert`) and static labels with animated, on-brand micro-interactions.
- **Visual Palette:**
  - `primary` / `brand`: `#FF7900` (vibrant warm orange) with `#FFF5E8` badge background
  - `success`: `#269B24` (food-fresh green) with `#EAF7E8` badge background
  - `danger` / `error`: `#DC2626` (crimson red) with `#FFF1F2` badge background
  - `warning`: `#D97706` (warm amber) with `#FEF3C7` badge background
  - `info`: `#2563EB` (vibrant blue) with `#EFF6FF` badge background
  - `surface`: `#FFFFFF` with layered elevation shadow and `border: #EFE4D7`
- **Component Variants:**
  1. **Branded Modal Pop-up Dialog (`PopUpDialog`):**
     - Centered modal with semi-transparent backdrop overlay (`rgba(0,0,0,0.55)`).
     - Spring scale & fade entrance animation.
     - Large 64px circular badge icon matching variant color with subtle pulse.
     - Title (bold 18-20px `#171717`), description (14px `#555555`), and formatted action CTAs.
     - Primary button: full-bleed rounded-xl brand orange (`#FF7900`) or danger (`#DC2626`) button with white text and haptic tap.
     - Secondary button: outlined/ghost rounded-xl button with `#555555` text for dismiss/cancel.
  2. **Top-Floating Toast Notification (`ToastBanner`):**
     - Floats smoothly right below device status bar (`safeAreaInsets.top + 10`).
     - Spring slide-down animation with light haptic feedback.
     - Left icon pill, message title + subtitle, right dismiss cross, auto-dismiss timer (3000ms default).
     - Swipe-up or tap to dismiss.
- **Required Sections & Integration:**
  - **Customer Cart & Checkout:** Item added/quantity update toast, coupon applied/invalid toast, clear cart confirm dialog, missing address prompt dialog, order placed celebratory modal.
  - **Customer Restaurant Menu:** Cart conflict modal ("Clear cart and switch restaurant?"), dish added toast.
  - **Customer Orders:** Confirm order cancellation modal with refund details, order cancelled toast, review submitted toast.
  - **Customer Profile:** Profile update toast, photo upload toast, delete address confirm modal, logout confirm modal.
  - **Delivery Partner Console:** Live GPS synced toast, Online/Offline status toast, invalid delivery OTP alert modal, order delivered celebration modal.
  - **Restaurant Partner Dashboard:** New order alert modal with haptics, order accepted/rejected toast, dish stock toggle toast.
  - **Admin Console:** Store approve/suspend toast, driver verification toast.
  - **Auth & Login:** OTP sent toast, invalid credentials modal, welcome back toast.

---

## Design Principles

1. **Premium First:** No MVP-looking layouts. Cards, gradients, and micro-animations everywhere.
2. **Food-Forward Warmth:** Orange as the dominant color; cream backgrounds feel warm and appetizing.
3. **Responsive by Default:** All customer pages have mobile breakpoints.
4. **Clear Role Isolation:** Restaurant dashboard looks distinctly different from customer portal.
5. **Glassmorphism Headers:** Customer header uses `backdrop-filter: blur` for a modern feel.
6. **Shadow Depth:** Cards use layered shadows for perceived elevation.

---

## Implemented vs Planned Design

| Area | Status | Notes |
|---|---|---|
| Customer Login page | IMPLEMENTED | Premium 2-column layout, Google button (`customer` role only); `/restaurant/login`, `/delivery/login`, and `/admin` live on dedicated routes (`/admin` hidden from public footer) |
| Customer Register page | IMPLEMENTED | Multi-step form with Google pre-fill |
| Customer Home | IMPLEMENTED | Sticky header, restaurant grid, search hero |
| Public Sakoli Discovery | IMPLEMENTED | Responsive local landing page; listings and cuisine labels come from the live restaurant API |
| Contact | IMPLEMENTED | Uses the customer-care phone already present in the public header |
| Customer Restaurant Detail | IMPLEMENTED | Full menu with categories, cart |
| Customer Checkout | IMPLEMENTED | Address select, coupon, Razorpay |
| Customer Orders | IMPLEMENTED | Active `LiveOrderTrackingCard` hero component (clicking re-enables floating tracker & opens live route screen) + categorized (`All`, `Delivered`, `Cancelled`) timeline history (`Today`, `Yesterday`, etc.) |
| Customer Floating Order Bar | IMPLEMENTED | Renders exclusively on Home & Orders tabs; persists dismissal (`dismissed_active_order_id`) across sessions until customer taps `LiveOrderTrackingCard` or places a new order |
| Customer Order Detail | IMPLEMENTED | Full live tracking screen: pulsing `LIVE UPDATES` banner, stage progress bar, animated route tracker (Restaurant → Rider → Customer) with live Haversine distance & map link, 4-digit OTP, partner call & cancel/rating |
| Customer Profile | IMPLEMENTED | Photo upload, address management |
| Customer Favorites (web) | IMPLEMENTED | `/customer/favorites` page, heart toggles across Home/Restaurants/Detail, header & profile links |
| Restaurant Dashboard | IMPLEMENTED | Sidebar layout, live order cards |
| Restaurant Menu Manager | IMPLEMENTED | Category/item CRUD with image upload |
| Restaurant Profile | IMPLEMENTED | Editable profile + hours |
| Restaurant Transactions | IMPLEMENTED | Earnings table |
| Delivery Dashboard (web) | IMPLEMENTED | Active orders, location toggle |
| Admin Dashboard (web) | IMPLEMENTED | KPIs, user/restaurant/order management |
| Mobile Customer Home | IMPLEMENTED | Restaurant discovery, Favorites chip filter, heart toggles, live ratings; clean default customer login (`/(auth)/login`) with separate non-visible deep-link portals (`restaurant-login`, `delivery-login`, `admin-login`) & logo long-press gateway |
| Mobile Cart | IMPLEMENTED | Automatic default GPS delivery address creation/selection + manual change option, flattened customizations, coupon, Razorpay key guard / COD |
| Mobile Orders | IMPLEMENTED | Order history + detail |
| Mobile Profile | IMPLEMENTED | Profile edit + address management |
| Mobile Delivery Dashboard | IMPLEMENTED | Assignment, OTP confirmation, Sakoli 5km service zone check (dead stub removed) |
| Notification inbox UI | IMPLEMENTED | Website bell dropdown, Mobile Notification Center (`/(customer)/notifications`) & Android FCM push token registration + tap routing |
| Dark mode | NOT IMPLEMENTED | Not in current design system |
| Restaurant owner mobile dashboard | IMPLEMENTED | Live orders, menu/category CRUD, duplicate, variants, add-ons, CSV import, branding uploads, operating hours, 3-step Route KYC, full period analytics, coupon expiry, popups |
| Mobile Admin Console | IMPLEMENTED | 10-tab parity console (Overview, Stores + KYC preview, Fleet, Orders, Users, Payouts/Refunds, Support Resolve modal, Audit & WhatsApp Alerts, Config, Profile) |
| AI Assistant UI (mobile) | IMPLEMENTED | Center circular `#FF7900` stars icon button (`sparkles`, no text) in customer bottom tab bar; structured FoodieBot layout with 6 default suggestion chips, cart add CTA & guest fallback |
| Cuisines / Offers pages | IMPLEMENTED | Live `GET /api/customer/offers` coupon feed in Mobile Offers + popup/toast code selection; Cuisines discovery intact |
