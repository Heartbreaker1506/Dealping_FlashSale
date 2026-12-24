<div align="center">

# ⚡ DEALPING — AI FLASH SALE & SMART SHOPPING RADAR

### *Nền tảng Soi Đáy Giá 90 Ngày, Săn Deal Đa Sàn 24/7, Trợ Lý AI Bé Ping & Thử Đồ AR*

<br/>

[![Live App](https://img.shields.io/badge/Live-dealpingapp.com-FF5722?style=for-the-badge&logo=vercel&logoColor=white)](https://dealpingapp.com)
[![Node.js](https://img.shields.io/badge/Node.js_20-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript_5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma_ORM-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS_4-06B6D4?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge&logo=opensourceinitiative&logoColor=white)](LICENSE)

<br/>

> **Dán link sản phẩm — Soi lịch sử giá 90 ngày — Nhận cảnh báo sập giá tức thì & hoàn tiền đa sàn.**

[Truy Cập Ứng Dụng](https://dealpingapp.com) • [Tính Năng](#-tính-năng-cốt-lõi) • [Kiến Trúc](#-kiến-trúc-hệ-thống) • [Cài Đặt Nhanh](#-cài-đặt--chạy-local) • [API](#-api-endpoints-chính)

</div>

---

## 📌 Tổng Quan

**DealPing** là hệ sinh thái hỗ trợ mua sắm thông minh (Web App, Hybrid Mobile Capacitor & Chrome Extension Manifest V3) giúp người mua hàng trên **Shopee**, **TikTok Shop** và **Lazada**:

1. **Nhận diện Sale Ảo & Giá Mồi:** Đối chiếu giá hiện tại với thống kê đáy/trung vị/đỉnh **90 ngày** và tách đúng phân loại sản phẩm thay vì hiển thị giá mồi thấp giả.
2. **Bắt Giá Sau Voucher Thực Tế:** Kết hợp Chrome Extension Worker đọc giá hiển thị thực tế trên sàn thương mại điện tử và đồng bộ về Radar theo thời gian thực.
3. **Canh Giá Tự Động 24/7 & Báo Động Đa Tầng:** Tự động kiểm tra giá theo chu kỳ, phát còi cảnh báo Web Audio, Dynamic Island notification và Web Push / FCM ngay khi chạm giá mục tiêu.
4. **Mua Sắm Tương Tác Với AI Bé Ping:** Chatbot tư vấn chọn sản phẩm 4.9–5.0⭐ theo ngân sách, đọc phản hồi bằng giọng tiếng Việt 48kHz và hỗ trợ thử đồ AR / AI Try-On trực tiếp.

---

## ✨ Tính Năng Cốt Lõi

### 📊 1. Soi Đáy Giá 90 Ngày & Cảnh Báo Sale Ảo
- Tự động phân giải link dài và link rút gọn đa sàn, giữ chính xác biến thể (`vModelId`) và danh sách ảnh sản phẩm (`image_ids`, `images[]`).
- Trả về 3 mốc tham chiếu **90 ngày** (`min90dPrice`, `median90dPrice`, `max90dPrice`), biểu đồ lịch sử giá và cờ cảnh báo `isFakeSale`.
- Giữ trung thực giá niêm yết thực tế khi chưa xác minh được voucher live (`voucherPending: true`).

### 🧩 2. Chrome Extension Auto Worker (Manifest V3)
- Tiện ích mở rộng (`Dealping_Extension/`) tự động kết nối giữa tab sàn TMĐT và Web App (`dealpingapp.com` / `localhost`).
- Bắt đúng **Giá Sau Voucher**, biến thể và danh sách ảnh sản phẩm theo phiên người dùng, đẩy về `/api/worker/sync-extension`.

### 🤖 3. Trợ Lý AI Bé Ping (Chatbot & Giọng Nói Tiếng Việt 48kHz)
- **Tư vấn 3 bước (`POST /api/ai/chat`):** Xác định nhu cầu → ngân sách → lọc sản phẩm thời trang 4.9–5.0⭐ từ Catalog PostgreSQL và gợi ý trực tiếp.
- **Giọng nói AI tự nhiên (`POST /api/ai/tts`):** Tổng hợp audio tiếng Việt 48kHz qua HuggingFace `VieNeu-TTS-v3-Turbo` (`@gradio/client`), tự động dự phòng `Edge-TTS SSML` (`vi-VN-HoaiMyNeural`) khi Space quá tải.

### 👕 4. AI Virtual Try-On & AR Thử Đồ Trực Tiếp
- **AI Try-On (`POST /api/ar/try-on`):** Nhận ảnh người dùng và ảnh trang phục từ sàn qua `gemini-2.5-flash-image` (`responseModalities: ["IMAGE", "TEXT"]`) hoặc fallback qua provider cấu hình.
- **AR Camera Real-time & Cắt Nền Ảnh:** Tích hợp `@mediapipe/tasks-vision`, `@imgly/background-removal` và proxy ảnh chống CORS (`GET /api/proxy-image`).

### 🚨 5. Radar Quét Giá 24/7 & Ví Hoàn Tiền
- **Cảnh báo đa tầng:** `node-cron` kiểm tra giá định kỳ; kích hoạt còi Web Audio Synthesizer, banner in-app và background Push Notification (VAPID / Firebase).
- **Đăng nhập Google & Cashback:** Xác thực Google qua Firebase Popup → JWT phiên backend (`/api/auth/verify-token`), gắn link Sub-ID và theo dõi đơn hoàn tiền (`/api/cashback/orders`).

---

## 🏗️ Kiến Trúc Hệ Thống

```mermaid
flowchart LR
    Web["⚛️ Dealping Web App<br/>React 19 · Vite · AR"]
    Ext["🧩 Chrome Extension<br/>Manifest V3 Worker"]
    Auth["🔐 Firebase Auth<br/>Google OAuth"]
    API["⚙️ Dealping Backend<br/>Express · Cron · JWT"]
    DB[("🐘 PostgreSQL<br/>Prisma ORM")]
    Market["🛒 Marketplace APIs<br/>Price & 90d History"]
    AI["🤖 AI & Voice Engines<br/>Gemini · VieNeu · Edge-TTS"]

    Web -->|"Preview · Track · AI · Cashback"| API
    Ext -->|"Sync Live Voucher & Variants"| API
    Web <-->|"Popup Sign-In"| Auth
    Auth -.->|"Verify idToken"| API
    API -->|"Prisma Queries"| DB
    API -->|"Price & 90d Stats"| Market
    API -->|"Chat · TTS · Try-On"| AI
```

---

## 🗂️ Cấu Trúc Mã Nguồn

```text
Dealping_FlashSale/
├── Dealping_Backend/              # Node.js + Express REST API & Cron Worker
│   ├── prisma/                    # Prisma schema & SQL migrations
│   ├── scripts/                   # Catalog seeding & utility scripts
│   ├── src/
│   │   ├── config/                # Prisma, Firebase Admin & WebPush config
│   │   ├── controllers/           # Auth, tracking, notifications, user handlers
│   │   ├── middlewares/           # JWT auth guard & error handling
│   │   ├── routes/                # Express routers (/api/*)
│   │   ├── services/              # Price, AI chat, TTS, AR Try-On, cashback, cron
│   │   ├── utils/                 # SSRF protection, Gradio client & helpers
│   │   ├── app.js                 # Express application setup
│   │   └── server.js              # Server & cron entrypoint
│   ├── tests/                     # Automated unit & route tests (node --test)
│   ├── .env.example               # Mẫu biến môi trường (không chứa secret thật)
│   ├── Dockerfile                 # Container build cho production
│   └── package.json
│
├── Dealping_Frontend/             # React 19 + TypeScript + Vite 8 + TailwindCSS 4
│   ├── android/                   # Dự án Android đóng gói bằng Capacitor
│   ├── public/                    # Service Worker (sw.js) & WASM assets
│   ├── src/
│   │   ├── components/            # Radar UI, Mascot Bé Ping, AR Modal, Cashback Modal
│   │   ├── hooks/                 # State tracking slots, chart & price alarm
│   │   └── services/              # API client, Firebase Web Auth, TTS audio player
│   ├── capacitor.config.ts
│   └── package.json
│
├── Dealping_Extension/            # Chrome Extension Manifest V3 (Bridge & Auto Worker)
│   ├── manifest.json
│   ├── background.js
│   ├── content.js
│   ├── webapp_bridge.js
│   ├── page_interceptor.js
│   └── popup.html / popup.js
│
├── netlify.toml / vercel.json     # Cấu hình deploy Frontend
└── package.json                   # Script chạy đồng thời Frontend & Backend
```

---

## 💻 Tech Stack

| Tầng | Công Nghệ Chính |
| :--- | :--- |
| **Frontend & Mobile** | React 19, TypeScript 5, Vite 8, TailwindCSS 4, Framer Motion, Recharts, Capacitor 8 |
| **AR & Thị giác máy tính** | `@mediapipe/tasks-vision`, `@imgly/background-removal`, Canvas Image Proxy |
| **Backend & Scheduler** | Node.js 20, Express 4, `node-cron`, JWT, `nodemailer`, `web-push` (VAPID) |
| **Database & Auth** | PostgreSQL (Supabase), Prisma ORM 5, Firebase Auth & Firebase Admin SDK |
| **AI & Giọng nói** | Google Gemini API (Chat & Image Try-On), `@gradio/client` (`VieNeu-TTS-v3-Turbo`), `node-edge-tts` |
| **Extension** | Chrome Extensions Manifest V3 (`service_worker`, `MAIN` world bridge, DOM observer) |

---

## ⚡ Cài Đặt & Chạy Local

### 1. Yêu cầu hệ thống
- **Node.js** `>= 20.x`
- **PostgreSQL** (local hoặc managed cloud như Supabase / Neon)

### 2. Clone & Cài Đặt Packages
```bash
git clone https://github.com/Heartbreaker1506/Dealping_FlashSale.git
cd Dealping_FlashSale
npm run install:all
```

### 3. Cấu Hình Biến Môi Trường (`.env`)
> Không commit các file `.env`, key dịch vụ (`firebase-admin-key.json`) hoặc thông tin xác thực thật lên Git. Sử dụng file mẫu [`Dealping_Backend/.env.example`](Dealping_Backend/.env.example) để điền thông số cục bộ của bạn.

#### Backend (`Dealping_Backend/.env`)
```env
PORT=3000
DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<db_name>"
DIRECT_URL="postgresql://<user>:<password>@<host>:5432/<db_name>"
JWT_SECRET="<your-jwt-secret>"

# AI & Voice (tùy chọn bổ sung token/key riêng)
GEMINI_API_KEY="<your-gemini-api-key>"
GEMINI_MODEL="gemini-3-flash-preview"
GEMINI_AR_MODEL="gemini-2.5-flash-image"
TTS_PROVIDER="auto"
VIENEU_TTS_VOICE="Ngọc Huyền"
HF_TOKEN="<optional-huggingface-read-token>"

# Firebase Admin SDK & Web Push VAPID
FIREBASE_PROJECT_ID="<your-firebase-project-id>"
FIREBASE_CLIENT_EMAIL="<your-firebase-client-email>"
FIREBASE_PRIVATE_KEY="<your-firebase-private-key>"
VAPID_PUBLIC_KEY="<your-vapid-public-key>"
VAPID_PRIVATE_KEY="<your-vapid-private-key>"
VAPID_SUBJECT="mailto:support@example.com"
```

#### Frontend (`Dealping_Frontend/.env`)
```env
VITE_API_URL="http://localhost:3000"

# Firebase Web SDK (chỉ dùng cho nút Đăng nhập Google phía Client)
VITE_FIREBASE_API_KEY="<your-firebase-web-api-key>"
VITE_FIREBASE_AUTH_DOMAIN="<your-project>.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="<your-firebase-project-id>"
```

### 4. Đồng Bộ Database & Chạy Hệ Thống
```bash
# Đồng bộ Prisma schema
cd Dealping_Backend
npx prisma db push
npx prisma generate

# Chạy kiểm thử tự động Backend
npm test
cd ..

# Khởi chạy đồng thời Frontend (:5173) & Backend (:3000)
npm run dev
```

### 5. Cài Đặt Chrome Extension (Tùy Chọn)
1. Mở Chrome tại `chrome://extensions` và bật **Developer mode**.
2. Chọn **Load unpacked** → trỏ tới thư mục `Dealping_Extension/`.
3. Mở popup extension để kiểm tra kết nối tới Backend (`/health`).

---

## 📡 API Endpoints Chính

| Nhóm | Method & Endpoint | Chức Năng |
| :--- | :--- | :--- |
| **Health** | `GET /health` | Kiểm tra trạng thái sống & uptime server |
| **Tracking** | `POST /api/tracking-items/preview` | Soi giá niêm yết, đáy 90 ngày, cảnh báo sale ảo & ảnh sản phẩm |
| **Tracking** | `GET /api/tracking-items/live-voucher/:itemId` | Poll giá sau voucher do Extension cập nhật |
| **Tracking** | `GET / POST / DELETE /api/tracking-items` | Quản lý danh sách theo dõi & giả lập sập giá |
| **AI & AR** | `POST /api/ai/chat` | Chatbot Bé Ping tư vấn 3 bước theo Catalog 4.9–5.0⭐ |
| **AI & AR** | `POST /api/ai/tts` | Tổng hợp giọng nói AI tiếng Việt (`audio/wav` hoặc `.mp3`) |
| **AI & AR** | `POST /api/ar/try-on` | Ghép ảnh mặc thử trang phục bằng AI |
| **AI & AR** | `GET /api/proxy-image?url=...` | Proxy ảnh CDN có bảo vệ SSRF & header CORS cho Canvas AR |
| **Auth & Cashback** | `POST /api/auth/verify-token` | Xác thực Firebase `idToken` & cấp JWT phiên đăng nhập |
| **Auth & Cashback** | `GET / POST /api/cashback/orders` | Quản lý lịch sử đơn hoàn tiền của người dùng |
| **Extension Worker** | `POST /api/worker/sync-extension` | Đồng bộ giá sau voucher, phân loại & ảnh từ Chrome Extension |

---

## 🚀 Triển Khai

- **Frontend:** Triển khai qua **Vercel** (`vercel.json`) hoặc **Netlify** (`netlify.toml`).
- **Backend:** Triển khai qua **Render** hoặc container Docker (`Dealping_Backend/Dockerfile`).
- **Database:** PostgreSQL quản lý trên **Supabase**.

---

## 👥 Tác Giả & Bản Quyền

- **Nhóm phát triển:**
  - [Nguyễn Minh Quân (`Heartbreaker1506`)](https://github.com/Heartbreaker1506)
  - [Trần Võ Anh Kiệt (`tranvoanhkiet2607-eng`)](https://github.com/tranvoanhkiet2607-eng)
- **Đồ án:** EXE101 (FPT University)
- **Giấy phép:** [MIT License](LICENSE).
