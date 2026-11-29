# Tastifyy — Full-Stack Food Delivery Platform

Tastifyy is a complete food delivery platform connecting Customers, Restaurant Partners, and Delivery Partners on a single platform.

## Repository Overview

```
├── tastifyyApp/    → Mobile Application (Expo SDK 57, React Native, expo-router, Zustand)
├── website/        → Web Application (React 19 + Vite 8 + TypeScript, React Router v7, Zustand)
├── backend/        → API & WebSocket Server (Node.js, Express, Socket.io, Prisma 7, PostgreSQL)
└── Project/        → Complete system documentation, architecture, API schemas, and test plans
```

## Features

- **Customer Experience:**
  - Dynamic restaurant discovery & cuisine filtering
  - Live GPS location auto-detection & reverse-geocoding
  - Real-time cart & customization groups
  - Razorpay Online Payments & Cash on Delivery (COD)
  - Live order tracking with Socket.io & 4-digit Delivery OTP verification
  - User profile management with photo uploads & address book

- **Restaurant Partner Portal:**
  - Real-time incoming order audio & haptic alert modal
  - Live order state transitions (Accept, Preparing, Ready for Pickup)
  - Full Menu Manager with item & category CRUD, photo uploads, and stock management
  - Restaurant profile settings, 30-day analytics, reviews, and coupon management

- **Delivery Partner Console:**
  - Online / Offline toggle with available order matching
  - Continuous native high-accuracy GPS tracking & Socket.io broadcast during delivery
  - Turn-by-turn navigation link & in-app delivery OTP confirmation
  - Earnings dashboard and payout tracking

- **Admin Management Console:**
  - KPI overview (revenue, orders, AOV, active partners)
  - Partner verification & approval workflow (stores & delivery riders)
  - System configuration and audit trail

## Quick Start

### 1. Mobile App (`tastifyyApp`)
```bash
cd tastifyyApp
npm install
npx expo start
```

### 2. Website (`website`)
```bash
cd website
npm install
npm run dev
```

### 3. Backend (`backend`)
```bash
cd backend
npm install
npm run build
npm start
```
