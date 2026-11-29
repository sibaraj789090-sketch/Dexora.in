# Video Downloader

A mobile-first Social Media Video Downloader built with **React + TypeScript + Tailwind CSS** for the frontend and **Python Flask + yt-dlp** for the backend API.

Users can paste a public video URL they own or are authorized to download from **YouTube**, **Instagram Reels**, or **Facebook**, inspect available formats and resolutions, track real-time server download progress, and save the file directly to their device.

---

## Project Structure

```text
.
├── backend/                     # Separated Python Flask + yt-dlp API
│   ├── app.py                   # Flask app factory, API routes, CORS & security headers
│   ├── config.py                # Environment-driven limits, timeouts, and temp storage config
│   ├── requirements.txt         # Python dependencies (Flask, flask-cors, yt-dlp, gunicorn)
│   └── services/
│       ├── url_validator.py     # Strict URL parsing, platform allowlist, and network safety checks
│       ├── rate_limiter.py      # Sliding-window per-IP rate limiting
│       ├── cleanup.py           # Isolated temp directories and automatic periodic cleanup
│       └── downloader.py        # yt-dlp metadata extraction and progressive download job manager
├── src/                         # Separated React + TypeScript frontend
│   ├── App.tsx                  # Main application state and workflow
│   ├── components/              # Modular UI components (Header, UrlInputCard, VideoResultCard, etc.)
│   ├── i18n/translations.ts     # English & Hindi (हिन्दी) interface translations
│   ├── services/api.ts          # Typed REST API client
│   ├── types/video.ts           # TypeScript interfaces
│   └── utils/platform.ts        # Client-side platform detection, URL validation & formatters
├── server.ts                    # Optional Express gateway that proxies /api/* to Flask and serves the SPA
├── requirements.txt             # Root reference to backend/requirements.txt
├── .env.example                 # Configuration template
└── package.json                 # Frontend scripts and Node dependencies
```

---

## Features & Safeguards

- **Supported Platforms**: Automatic detection for YouTube (videos & Shorts), Instagram Reels, and Facebook videos (`fb.watch`, `/reel/`, `/videos/`, `/watch`).
- **Bilingual Interface**: Instant English / Hindi (`हिन्दी`) toggle.
- **Real Format Inspection**: Lists actual video+audio and audio-only streams available from the platform via `yt-dlp` (with `ffmpeg` merging when available).
- **Live Download Progress**: Streams real progress percentage, transferred MB, speed, and ETA before saving the file to your device.
- **Server-Side Security & Resource Controls**:
  - Strict URL scheme (`http`/`https`), host allowlist, and resolved IP checks.
  - Per-IP sliding-window rate limits (`429 Too Many Requests` with `Retry-After`).
  - Download size cap (default `250 MB`), analysis timeout (`25s`), and download timeout (`180s`).
  - Isolated per-job temporary folders cleaned automatically after transfer and on a background TTL schedule.
  - Never exposes server filesystem paths, never bypasses login/DRM/paywalls, and never downloads private content.

---

## Prerequisites

- **Node.js** 20+ (22+ recommended)
- **Python** 3.10+
- **ffmpeg** (recommended so high-resolution video and audio tracks can merge into MP4)

---

## Installation

### 1. Install Python Backend Dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate        # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 2. Install Frontend Dependencies

```bash
npm install
```

### 3. Configure Environment Variables (Optional)

Copy `.env.example` to `.env` and adjust limits or CORS origins as needed:

```bash
cp .env.example .env
```

---

## Running Locally

### Option A: Unified Dev Mode (Recommended)

Starts both the React frontend (Vite middleware) and the Python Flask backend together on port `3000`:

```bash
npm run dev
```

Open `http://localhost:3000`.

### Option B: Run Frontend and Backend Independently

**Terminal 1 — Python Flask API (port 5001):**

```bash
source .venv/bin/activate
python backend/app.py
```

**Terminal 2 — React Frontend (Vite dev server):**

```bash
VITE_API_BASE_URL=http://127.0.0.1:5001 npx vite --port 5173
```

---

## Production Deployment

### 1. Build the React Frontend

```bash
npm run build
```

### 2. Run the Python Flask API with Gunicorn

For production, run the Flask backend using the included `backend/gunicorn.conf.py` (uses `--workers 1 --threads 8` so in-memory download job status stays consistent across polling requests):

```bash
gunicorn --chdir backend -c backend/gunicorn.conf.py app:app
```

### 3. Production Architecture (Vercel Frontend + Render Backend)

> **Why the `backend/` folder runs on Render instead of Vercel Serverless Functions:**
> Vercel serverless functions impose short execution timeouts, small response payload caps, ephemeral stateless execution (breaking background progress polling), and do not bundle `ffmpeg` or Node.js alongside Python for `yt-dlp` stream merging and JS challenge solving.

Keep the **React frontend on Vercel** and deploy the **`backend/` directory** on **Render** using the included `render.yaml` Blueprint and `backend/Dockerfile`. See **[DEPLOYMENT.md](./DEPLOYMENT.md)** for the full step-by-step guide:

1. **Deploy `backend/` on Render** via `render.yaml` (`backend/Dockerfile` includes Python 3.12, `yt-dlp[default]`, `ffmpeg`, `nodejs`, and `gunicorn`).
2. Set `ALLOWED_ORIGINS=https://your-project.vercel.app` on Render.
3. Verify `GET https://your-render-service.onrender.com/health` returns `200 OK`.
4. On **Vercel**, set `VITE_API_BASE_URL=https://your-render-service.onrender.com` and redeploy.

Alternatively, for single-host deployment on a VPS/container, set `NODE_ENV=production` and run `npm start` (starts `server.ts`, serving `dist/` and proxying `/api/*` and `/health` to Flask).

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Render & container health check (service status, `yt-dlp`, `ffmpeg`, JS runtimes) |
| `GET` | `/api/health` | Same health payload under `/api/*` |
| `POST` | `/api/analyze` | Validate URL and return video metadata + available formats (`{ "url": "..." }`) |
| `POST` | `/api/download` | Start a background download job (`{ "url": "...", "format_id": "..." }`) |
| `GET` | `/api/jobs/<job_id>` | Poll download job progress and status |
| `GET` | `/api/jobs/<job_id>/file` | Stream the completed media file and clean up temp storage |
| `DELETE` | `/api/jobs/<job_id>` | Cancel an active job and delete temporary files |

---

## Privacy & Copyright Notice

This tool is intended strictly for downloading videos you own or have explicit permission to save. It does not support private content, login bypassing, DRM circumvention, or paywalled media. Temporary files are automatically purged after transfer or expiration.
