# HeatShield — India Occupational Heat & WBGT Command Platform

HeatShield is a full-stack TypeScript + React occupational thermal safety platform engineered for construction zones, traffic marshals, solar arrays, and outdoor delivery fleets across India. It pairs live hyperlocal WBGT heat-stress telemetry with Google Gemini multimodal AI, OpenStreetMap & Maps Grounding, a Three.js 3D rescue simulator, and strict role-based safety workflows.

[![Deploy GitHub Pages](https://github.com/purvishnistane/heatshield/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/purvishnistane/heatshield/actions/workflows/deploy-pages.yml)

**Live frontend preview:** [purvishnistane.github.io/heatshield](https://purvishnistane.github.io/heatshield/)

> The GitHub Pages preview serves the static frontend only. Authentication, live telemetry, AI features, and other `/api` operations require the Express backend and are not available in this preview. For the complete app, run the server locally using the instructions below.

---

## Key Features

- **Live Thermal Telemetry & All-India Worksite Map**: Interactive OpenStreetMap / Leaflet field map tracking worksites across Gujarat and India, live coordinate inspection, and automatic multi-source weather failover (**Open-Meteo** -> **MET Norway Locationforecast** -> **wttr.in**).
- **Google Gemini Multi-Modal AI Suite** (server-proxied via `@google/genai`):
  - **Clinical Check-In Triage & AI Risk Assessment** (`gemini-4-hydrogen` / `gemini-3.1-flash-lite`)
  - **Visual Worksite PPE & Shade Audit** (camera/photo inspection for shade canopies, hydration drums, hard hats, and vests)
  - **Multilingual Neural Voice Alerts** (`gemini-3.8-flash-lite-tts` producing real playable WAV audio in Hindi, Gujarati, and Indian English)
  - **Worker Audio Check-In Transcription** (`gemini-3.5-transcribe`)
  - **48h Hyperlocal Heatwave & Shift Planner** + **Nearby Cooling Shelter & Hospital Grounding** (`googleMaps` tool via Gemini)
- **3D Heat Safety Rescue Simulator**: Interactive Three.js training simulation for deploying shade canopies, cooling water, and rest breaks under rising heat stress.
- **Privacy-Isolated Personal GPS**: Personal device location requires explicit opt-in consent, stays isolated per user outside employer worksite records, and can be permanently purged anytime via **Stop Tracking & Clear GPS**.
- **Role-Based Access Control (RBAC) & Local Persistence**: Salted `scrypt` password hashing, signed HS256 JWT sessions (`jose`), and atomic JSON persistence (`./data/heatshield-db.json`). Self-registration strictly assigns least-privilege `Worker` access.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Leaflet (`react-leaflet`), Recharts, Three.js, Lucide Icons
- **Backend**: Express, Node.js, `@google/genai`, `jose`, `dotenv`
- **Weather & Geocoding**: Open-Meteo, MET Norway (`api.met.no`), `wttr.in`, OpenStreetMap Nominatim

---

## Quick Start (Requires Only `GEMINI_API_KEY`)

You only need a **Google Gemini API key** to run the full application locally—no external database, cloud billing keys, or extra secrets are required. If `JWT_SIGNING_SECRET` is not set, the server automatically generates and persists a local signing key under `./data/.jwt-secret`. If `VITE_GOOGLE_MAPS_API_KEY` is not provided, the Live Thermal Heat Map renders seamlessly with OpenStreetMap while shelter grounding continues to work through the Gemini API.

### 1. Clone & Install

```bash
git clone https://github.com/<your-username>/heatshield.git
cd heatshield
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Add your Gemini API key to `.env`:

```env
GEMINI_API_KEY="your-gemini-api-key"
```

### 3. Run Development Server

```bash
npm run dev
```

Open `http://localhost:3000`.

### 4. Production Build & Start

```bash
npm run build
NODE_ENV=production npm start
```

---

## Default Staff Accounts & Roles

| Email | Default Password | Role |
| --- | --- | --- |
| `director@heatshield.in` | `HeatShield#Director1` | `SafetyDirector` (full access, role promotions, baseline reset) |
| `supervisor@heatshield.in` | `HeatShield#Supervisor1` | `SiteSupervisor` (sites, workers, heatwave drills, alerts, reports) |
| `worker@heatshield.in` | `HeatShield#Worker1` | `Worker` (telemetry read, personal GPS consent, check-ins) |

New accounts created via **Create Account** automatically start as `Worker` and can be promoted by a `SafetyDirector` via `POST /api/admin/users/role`.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express API + Vite dev server on port `3000` |
| `npm run build` | Build production frontend bundle to `dist/` |
| `npm start` | Start production Express server serving `dist/` and `/api/*` |
| `npm test` | Run unit & backend integration tests (`tsx --test`) |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`) |

---

## Project Structure

```text
.
├── server.ts                 # Express API routes, Gemini AI proxies, weather sync & Vite/static host
├── server/
│   ├── auth.ts               # HS256 JWT signing/verification & RBAC middleware
│   ├── store.ts              # Local persistent atomic JSON store & test memory store
│   └── weather.ts            # Multi-source live weather failover & Nominatim reverse geocoding
├── src/
│   ├── components/           # Dashboard, maps, 3D simulator, Gemini suite, check-ins & reports
│   ├── data/                 # Regional worksite seeds
│   ├── services/             # Frontend auth & API client
│   ├── types/                # Shared TypeScript interfaces
│   └── utils/                # WBGT physics, RBAC rules, check-in signal triage & unit tests
└── tests/
    └── api.test.ts           # Full API, RBAC, weather failover & persistence integration suite
```

---

## License

Licensed under the Apache License 2.0.

---

## Note

`src/data/seedData.ts` and `src/data/indiaSites.ts` contain starter sample data (8 Indian worksites, one check-in, one alert). Replace them with your own real sites as needed.
