<div align="center">

# ✨ joy (zabanJo) — Personal Offline-First Language Coach

### Learn English daily with FSRS scheduling, an energy-aware Load Governor, Leitner boxes, silent mode, and a Liquid Glass PWA interface.

**joy (zabanJo)** is an **offline-first Progressive Web App (PWA)** designed specifically for **Persian speakers** learning English (with multi-language course support). Practice daily in **5, 15, or 25-minute sessions**, review words in a **5-box FSRS-backed Leitner system**, browse a **7,000-word CEFR (A1–C2) bank**, watch videos with **bilingual subtitles**, and track real retention — all stored locally on your device with optional cloud sync.

<p align="center">
  <a href="https://zabanjo-app.pages.dev">
    <strong>🚀 Open Live App</strong>
  </a>
  ·
  <a href="#-features">
    <strong>Features</strong>
  </a>
  ·
  <a href="#️-see-joy-in-action">
    <strong>Screenshots</strong>
  </a>
  ·
  <a href="README.fa.md">
    <strong>🇮🇷 فارسی</strong>
  </a>
</p>

<img
  src="https://img.shields.io/badge/version-1.2.0-orange.svg"
  alt="joy version 1.2.0"
/>

<img
  src="https://img.shields.io/badge/platform-PWA%20%7C%20Web%20%7C%20Mobile%20%7C%20Desktop-blue.svg"
  alt="joy supported platforms: PWA, Web, Mobile, and Desktop"
/>

<img
  src="https://img.shields.io/badge/offline--first-Dexie%20%2B%20IndexedDB-success.svg"
  alt="joy offline-first storage with Dexie and IndexedDB"
/>

<img
  src="https://img.shields.io/badge/stack-React%2019%20%7C%20Vite%208%20%7C%20Tailwind%20v4-6366f1.svg"
  alt="joy tech stack: React 19, Vite 8, Tailwind CSS v4"
/>

</div>

<br />

<div align="center">
  <img
    src="./docs/screenshots/hero-banner.png"
    alt="joy (zabanJo) daily dashboard and energy selector"
    width="850"
  />
</div>

<br />

## 🖥️ See joy in Action

<div align="center">

<table>
  <tr>
    <td align="center">

### ⚡ Daily Lesson Session

<img
  src="./docs/screenshots/session.png"
  alt="joy active daily lesson session with pronunciation and silent mode"
  width="420"
/>

</td>

<td align="center">

### 🗂️ Leitner Box (FSRS)

<img
  src="./docs/screenshots/leitner.png"
  alt="joy integrated 5-box Leitner review system backed by FSRS"
  width="420"
/>

</td>
  </tr>

  <tr>
    <td align="center">

### 📈 Real Progress

<img
  src="./docs/screenshots/progress.png"
  alt="joy real progress tracking with retention and comeback stats"
  width="420"
/>

</td>

<td align="center">

### 📚 7,000+ Word Bank

<img
  src="./docs/screenshots/words.png"
  alt="joy searchable 7000-word bank with CEFR A1-C2 filters"
  width="420"
/>

</td>
  </tr>
</table>

</div>

<p align="center">
  <sub>Real screenshots from joy (zabanJo) — captured directly from the running app.</sub>
</p>

---

## 🧐 What is joy (zabanJo)?

**joy** (repository: **zabanJo**) is an **offline-first personal language coach PWA** crafted for Persian speakers who want calm, sustainable daily progress without streak anxiety.

It combines an **FSRS spaced-repetition scheduler, energy-aware Load Governor, 5-box Leitner system, 7,000-word CEFR bank, bilingual movie subtitle player, on-device TTS engine, and resilient progress tracker** inside a single Liquid Glass web app.

All core learning data stays locally in your browser using **Dexie (IndexedDB)** and a **Workbox auto-updating service worker**. You can optionally connect **Cloudflare Workers + D1** (or **Supabase**) to sync progress across devices, or back up and restore everything as JSON.

### Why joy?

- 🔒 **Offline-first & private** — your progress, notes, and saved phrases live locally in IndexedDB.
- 🧠 **Smart FSRS + Load Governor** — adapts daily workload to your energy (5, 15, or 25 minutes) and softly resets after breaks.
- 🤫 **Silent Mode built in** — switch listening/speaking drills mid-session without needing a microphone.
- 🧘 **No streak guilt** — tracks real comebacks, active days, and 7/30-day recall instead of fragile streak counters.
- 📱 **Installable PWA** — works smoothly on desktop and mobile with full RTL Persian UI and dark/light themes.

---

## ✨ Features

### 🧠 FSRS Scheduling & Load Governor

Stay consistent without burning out thanks to a science-backed spaced-repetition engine tailored to real life.

- Energy-based daily caps: **Tired (5 min)**, **Normal (15 min)**, **Energized (25 min)**
- Time-first planning instead of rigid item counts
- Soft return/reset after absences
- Balanced rest days and a **4:00 AM day boundary**
- Cold-start controls: **"I know this completely"** (30-day check) and **"Know it, show later"** (7 / 14 / 30 days with Undo)
- Stubborn word handling and transactional JSON content upserts (`schema_version: 3`) that preserve personal progress and notes

---

### ⚡ Active Daily Session & Silent Mode

Designed to start easily and finish cleanly, even on busy days.

- Instant 3-second warm-up win at the start of every session
- Interactive pronunciation playback and multiple-choice / recall exercises
- Live **Silent Mode** switching mid-session (no recording or microphone permission required)
- Speech matching support and keyboard shortcuts for desktop learners
- Pause, resume, and finish early without losing progress
- End-of-session **Progress Mirror** summary

---

### 🗂️ Integrated 5-Box Leitner System

Review vocabulary and custom phrases seamlessly inside one FSRS-backed system.

- 5 memory boxes synchronized with FSRS intervals (1, 3, 7, 14, and 90+ days)
- Soft capacity indicators per box (e.g., Box 1 soft cap)
- Add custom phrases directly or save them from the word bank
- **Free Review** mode without altering scheduled intervals
- Filter cards by **All**, **Mastered**, and **Archived**

---

### 📚 7,000+ Word Bank & CEFR Levels

Explore and organize a rich, structured lexicon directly offline.

- Fast search across English words and Persian meanings
- Filter by knowledge state (Unknown, Learning, Known, Hard / Snoozed)
- Filter by **CEFR levels (A1, A2, B1, B2, C1, C2)** with per-level progress counts
- IPA phonetics, audio playback buttons, and detailed word sheets
- Multi-course architecture supporting additional languages (including starter Italian course assets and TTS settings)

---

### 🎬 Bilingual Movie Subtitle Player & Stories

Practice English in real context beyond isolated flashcards.

- Play **local video files or links** with bilingual subtitles
- Look up words directly from subtitles and save them for review
- Dedicated Story reading view for contextual learning

---

### 🔊 Pronunciation & On-Device TTS

Multiple audio layers ensure clear pronunciation both online and offline.

- Built-in device Web Speech TTS support
- Bundled on-device neural TTS infrastructure (**ONNX Runtime Web**, **espeak-ng WASM**, and Kitten TTS engines for English & Italian)
- Edge pronunciation proxy (`/api/pronounce`) cached via Workbox for fast repeat playback

---

### 📈 Real Progress & Resilience Tracking

Measure what actually matters for long-term fluency.

- Tracks **Comebacks** (returning after a pause)
- Real **7-day and 30-day recall** metrics
- **Active days this month** without stressful streak punishment
- Learned-words chart with **Week / Month / Year** views
- **Today's Mirror** quick reflection sheet

---

### 💎 Liquid Glass PWA Experience

- 🇮🇷 Full Persian interface with complete RTL layout
- 🌙 Dark and light themes (auto-follows system preference)
- ♿ Reduced motion preference toggle
- 📦 Auto-updating service worker (`vite-plugin-pwa` + `version.json` manifest)
- 💾 JSON backup export & import right from Settings

---

## 🌐 Live App & Cloud Sync

### Live Web App (Cloudflare Pages)

**[Open joy (zabanJo) on Cloudflare Pages](https://zabanjo-app.pages.dev)**

Open it in Chrome, Edge, or Safari and install it to your home screen or desktop as a standalone PWA.

### Optional Cloud Sync

1. **Cloudflare Workers + D1 (`cloudflare-worker/`):**
   Provides account sync for progress, notes, saved phrases, and sessions, plus the `/api/pronounce` edge endpoint.
   `functions/api/[[path]].ts` proxies `/api/*` requests through the Pages domain so it works reliably even on networks where `*.workers.dev` is restricted.
2. **Supabase (Optional):**
   Run `supabase/migrations/0001_joy_schema.sql` in your Supabase project and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your environment.
   Without these variables, the app runs completely locally with JSON export/import available in Settings.

---

## 🛠️ Build from Source

### Prerequisites

- [Node.js](https://nodejs.org/) 20+ (CI uses Node 22)
- npm (included with Node.js)

### Clone the Repository

```bash
git clone https://github.com/javadSharifi/zabanJo.git
cd zabanJo
```

### Install Dependencies

```bash
npm install
```

### Run in Development

```bash
npm run dev
```

The app starts at `http://localhost:3000`.

### Run Unit Tests (Domain Logic)

```bash
npx --yes tsx --test tests/domain.test.ts
```

### Type-Check, Build & Preview Production PWA

```bash
npm run lint
npm run build
npm run preview
```

### Deploy to Cloudflare (Optional)

```bash
# Backend Worker (zabanjo-api)
npm run typecheck:worker
npm run deploy:worker

# Frontend Pages (zabanjo-app)
npm run deploy:pages
```

---

## 🧩 Tech Stack

| Layer                  | Technology                                         |
| :--------------------- | :------------------------------------------------- |
| Frontend               | React 19 + TypeScript                              |
| Build & Dev Server     | Vite 8 + Express (`server.ts`) + `tsx`             |
| Styling                | Tailwind CSS v4 + Liquid Glass UI                  |
| Offline Storage        | Dexie 4 (IndexedDB)                                |
| PWA & Caching          | `vite-plugin-pwa` 2 (Workbox auto-update)          |
| On-Device TTS          | `onnxruntime-web` + `espeak-ng` (WASM)             |
| Cloud Backend (Opt.)   | Cloudflare Workers + D1 / Supabase                 |
| AI Integration (Opt.)  | `@google/genai`                                    |
| Icons                  | `lucide-react`                                     |

---

## 🔐 Privacy & Offline-First Storage

joy is built around local-first learning:

- Core learning progress, FSRS scheduling states, notes, and saved phrases are stored locally in your browser's **IndexedDB** via Dexie.
- The app works offline once loaded and cached by the service worker.
- You can export and import a full **JSON backup** anytime in Settings.
- Cloud sync (Cloudflare Worker + D1 or Supabase) is strictly optional.

---

## 🤝 Contributing

Contributions, bug reports, feature requests, and improvements are welcome.

### 1. Fork the repository

Fork **[zabanJo on GitHub](https://github.com/javadSharifi/zabanJo)**.

### 2. Create a feature branch

```bash
git checkout -b feature/your-feature
```

### 3. Make your changes

Implement your feature or fix and run `npm run lint` plus the domain tests.

### 4. Commit your changes

```bash
git commit -m "Add your feature"
```

### 5. Push your branch

```bash
git push origin feature/your-feature
```

### 6. Open a Pull Request

Submit your pull request on GitHub.

For bugs and feature requests, use the **[zabanJo Issues](https://github.com/javadSharifi/zabanJo/issues)** page.

---

## ⭐ Support joy

If joy (zabanJo) helps you learn more calmly and consistently, consider giving the project a ⭐ on GitHub.

**[⭐ Star zabanJo on GitHub](https://github.com/javadSharifi/zabanJo)**

---

## ❓ Frequently Asked Questions

### What is joy (zabanJo)?

joy (zabanJo) is an **offline-first personal language coach PWA** built for Persian speakers, combining FSRS spaced repetition, an energy-aware Load Governor, a 5-box Leitner system, a 7,000+ word bank, and bilingual movie subtitles.

### Does joy work offline?

Yes. All vocabulary packs, learning progress, FSRS states, and saved phrases are stored locally using Dexie/IndexedDB and cached by a Workbox service worker.

### What is the Load Governor?

The Load Governor caps your daily session by available energy (**5, 15, or 25 minutes**), prioritizes time over raw item counts, balances rest days, and applies a soft reset after absences so you never face an overwhelming backlog.

### Do I need a microphone to practice?

No. **Silent Mode** lets you convert listening and speaking exercises live inside a session without recording audio or granting microphone permission.

### Is cloud sync required?

No. The app works completely locally with JSON backup/restore in Settings. Optional sync is available via **Cloudflare Workers + D1** or **Supabase**.

### Can I install it on my phone or desktop?

Yes. joy is a standard **Progressive Web App (PWA)** — open it in Chrome, Edge, or Safari and select **Install App / Add to Home Screen**.

---

## 📄 License

See the repository for licensing and contribution details.

---

<div align="center">

## ✨ joy (zabanJo)

### Offline-First Personal Language Coach PWA

Built with ❤️ by [Javad Sharifi](https://github.com/javadSharifi) for calm, consistent language learners.

</div>
