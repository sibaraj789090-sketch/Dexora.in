# Production Deployment Guide (Vercel Frontend + Render Backend)

This project uses a **split production architecture**:

- **Frontend (React + Vite):** Deployed on **Vercel** (`vercel.json`)
- **Backend (Python 3 + Flask + yt-dlp + FFmpeg + Gunicorn):** Deployed as a persistent Docker Web Service on **Render** (`render.yaml` + `backend/Dockerfile`)

> **Why Render for the backend?**
> Video inspection (`yt-dlp`), high-definition MP4 muxing (`ffmpeg`), Node.js challenge runtimes, large streaming responses, and stateful download progress polling (`/api/jobs/<job_id>`) require a persistent container runtime and cannot run inside Vercel's short-lived serverless functions.

---

## Step 1: Push Your Updated Repository to GitHub

Commit and push all project files (including `render.yaml`, `backend/Dockerfile`, `backend/gunicorn.conf.py`, `backend/app.py`, `backend/config.py`, and `src/services/api.ts`) to your GitHub `main` branch.

---

## Step 2: Deploy the Python Flask Backend on Render

### Option A: One-Click Blueprint Deployment (Recommended — uses `render.yaml`)

1. Sign in to [Render](https://dashboard.render.com/).
2. Click **New +** -> **Blueprint**.
3. Connect your GitHub repository (`main` branch). Render automatically detects `render.yaml`.
4. When prompted for environment variables with `sync: false`:
   - **`ALLOWED_ORIGINS`**: Enter your Vercel production URL (comma-separated if you also use a custom domain), with **no trailing slash**, for example:
     ```text
     https://your-app.vercel.app
     ```
   - **`ALLOWED_ORIGIN_REGEX`** *(optional)*: If you also want Vercel preview deployments to work, enter a scoped regex matching your Vercel project prefix, for example:
     ```text
     ^https://your-project-[a-z0-9-]+\.vercel\.app$
     ```
5. Click **Apply** and wait for Render to build `backend/Dockerfile` (installs Python 3.12, `ffmpeg`, `nodejs`, `yt-dlp`, `Flask`, and `gunicorn`).
6. Once the build finishes and status turns **Live**, copy your Render service URL (e.g., `https://video-downloader-api.onrender.com`).

### Option B: Manual Docker Web Service on Render

1. In Render, click **New +** -> **Web Service** and select your GitHub repository.
2. Configure:
   - **Runtime:** `Docker`
   - **Root Directory:** `backend`
   - **Dockerfile Path:** `./Dockerfile`
   - **Health Check Path:** `/health`
3. Add Environment Variables:
   - `FLASK_ENV` = `production`
   - `FLASK_DEBUG` = `false`
   - `LOG_LEVEL` = `INFO`
   - `ALLOWED_ORIGINS` = `https://your-app.vercel.app`
   - `GUNICORN_THREADS` = `8`
   - `GUNICORN_TIMEOUT` = `210`
   - `MAX_DOWNLOAD_SIZE_MB` = `250`
4. Click **Create Web Service**.

---

## Step 3: Verify the Live Render Backend

Before connecting Vercel, verify your Render service directly in a browser or with `curl`:

```bash
curl https://YOUR-RENDER-SERVICE.onrender.com/health
```

Expected response (`200 OK`):

```json
{
  "status": "ok",
  "service": "video-downloader-api",
  "environment": "production",
  "yt_dlp_version": "2026.11.23",
  "ffmpeg_available": true,
  "js_runtimes": ["node"],
  "max_download_size_mb": 250,
  "supported_platforms": ["youtube", "instagram", "facebook"]
}
```

Verify CORS preflight from your Vercel origin:

```bash
curl -i -X OPTIONS https://YOUR-RENDER-SERVICE.onrender.com/api/analyze \
  -H "Origin: https://your-app.vercel.app" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type"
```

Confirm the response includes `Access-Control-Allow-Origin: https://your-app.vercel.app`.

---

## Step 4: Connect Your Vercel Frontend to Render

1. Open your project in the [Vercel Dashboard](https://vercel.com/dashboard).
2. Go to **Settings** -> **Environment Variables**.
3. Add a new variable:
   - **Key:** `VITE_API_BASE_URL`
   - **Value:** `https://YOUR-RENDER-SERVICE.onrender.com` *(no trailing slash, no `/api` suffix)*
   - **Environments:** Production (and Preview if desired)
4. Save the variable.
5. Go to **Deployments** -> click **...** on the latest deployment -> **Redeploy** (Vite bakes `VITE_*` variables into the frontend bundle at build time, so a redeploy is required).

---

## Step 5: End-to-End Production Verification

1. Open your live Vercel URL (`https://your-app.vercel.app`).
2. Paste a public, authorized YouTube video URL and click **Download**.
3. Confirm formats load (e.g., `1080p Full HD`, `720p HD`, `Audio Only`), progress updates live, and the file saves to your device.
4. Test an Instagram Reel link and a Facebook video link:
   - If the platform serves a public stream without login restrictions, formats appear normally.
   - If Instagram/Facebook restricts unauthenticated datacenter requests or requires login, the UI displays a clear, platform-specific explanation rather than a generic failure.

---

## Troubleshooting

| Symptom | Cause & Fix |
| --- | --- |
| *"backend API is not connected"* | `VITE_API_BASE_URL` is missing in Vercel, or you didn't redeploy Vercel after setting it. |
| Browser Console CORS error | Your exact Vercel domain (including `https://`, without trailing `/`) is not listed in Render's `ALLOWED_ORIGINS` (or `ALLOWED_ORIGIN_REGEX`). Update Render env vars and wait for restart. |
| First request takes 30–50s or times out | Render's Free tier spins down idle services after 15 minutes of inactivity. Wait a few seconds and retry once, or upgrade Render to the Starter instance for always-on availability. |
| Instagram returns `INSTAGRAM_LOGIN_REQUIRED` | Instagram frequently blocks unauthenticated datacenter IPs and requires authentication. This app intentionally does not bypass logins, private accounts, or platform security protections. |
