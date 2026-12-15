import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { applySeoToHtml } from './src/seo/html.ts';
import { SEO_PAGES, buildSitemapXml, getSeoPageByPath } from './src/seo/pages.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const FLASK_HOST = process.env.FLASK_HOST || '127.0.0.1';
const FLASK_CONNECT_HOST =
  FLASK_HOST === '0.0.0.0' || FLASK_HOST === '::' ? '127.0.0.1' : FLASK_HOST;
const FLASK_PORT = Number(process.env.FLASK_PORT || 5001);
const IS_PROD = process.env.NODE_ENV === 'production';

let flaskProcess: ChildProcess | null = null;
let isShuttingDown = false;

function waitForFlask(timeoutMs = 15000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      if (Date.now() > deadline) {
        resolve(false);
        return;
      }
      const req = http.get(
        {
          hostname: FLASK_CONNECT_HOST,
          port: FLASK_PORT,
          path: '/api/health',
          timeout: 1000,
        },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve(true);
          } else {
            setTimeout(attempt, 250);
          }
        }
      );
      req.on('error', () => setTimeout(attempt, 250));
      req.on('timeout', () => {
        req.destroy();
        setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

function pythonHasFlask(pythonBin: string): boolean {
  try {
    const check = spawnSync(pythonBin, ['-c', 'import flask'], {
      stdio: 'ignore',
      timeout: 4000,
    });
    return check.status === 0;
  } catch {
    return false;
  }
}

function resolvePythonBin(): string {
  const envBin = (process.env.PYTHON_BIN || '').trim();
  const venvCandidates = [
    path.resolve(__dirname, 'backend', '.venv', 'bin', 'python'),
    path.resolve(__dirname, '.venv', 'bin', 'python'),
    path.resolve(__dirname, 'backend', '.venv', 'Scripts', 'python.exe'),
    path.resolve(__dirname, '.venv', 'Scripts', 'python.exe'),
  ].filter((candidate) => fs.existsSync(candidate));

  const isGenericEnvBin = !envBin || envBin === 'python' || envBin === 'python3';
  const orderedCandidates: string[] = [];

  if (envBin && !isGenericEnvBin) {
    orderedCandidates.push(envBin);
  }
  orderedCandidates.push(...venvCandidates);
  if (envBin && isGenericEnvBin) {
    orderedCandidates.push(envBin);
  }
  if (!orderedCandidates.includes('python3')) {
    orderedCandidates.push('python3');
  }

  for (const candidate of orderedCandidates) {
    if (pythonHasFlask(candidate)) {
      return candidate;
    }
  }

  return venvCandidates[0] || envBin || 'python3';
}

function startFlaskBackend(): void {
  const backendEntry = path.resolve(__dirname, 'backend', 'app.py');
  if (!fs.existsSync(backendEntry)) {
    console.error('[server] backend/app.py not found.');
    return;
  }

  const pythonBin = resolvePythonBin();
  console.log(`[server] Starting Python Flask backend using: ${pythonBin}`);
  const child = spawn(pythonBin, [backendEntry], {
    cwd: path.resolve(__dirname, 'backend'),
    env: {
      ...process.env,
      FLASK_HOST,
      FLASK_PORT: String(FLASK_PORT),
      PORT: String(FLASK_PORT),
      FLASK_DEBUG: 'false',
      PYTHONUNBUFFERED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  flaskProcess = child;

  child.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(`[flask] ${chunk.toString()}`);
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(`[flask] ${chunk.toString()}`);
  });

  child.on('exit', (code, signal) => {
    if (!isShuttingDown) {
      console.error(`[flask] Backend exited unexpectedly (code=${code}, signal=${signal}).`);
      flaskProcess = null;
    }
  });
}

function stopFlaskBackend(): void {
  isShuttingDown = true;
  if (flaskProcess && !flaskProcess.killed) {
    flaskProcess.kill('SIGTERM');
    flaskProcess = null;
  }
}

async function createServer() {
  const app = express();
  app.set('trust proxy', true);

  startFlaskBackend();
  const ready = await waitForFlask(15000);
  if (!ready) {
    console.warn(
      `[server] Flask API did not respond on http://${FLASK_CONNECT_HOST}:${FLASK_PORT} within startup window. Verify Python dependencies are installed (pip install -r requirements.txt).`
    );
  } else {
    console.log(`[server] Flask API ready on http://${FLASK_CONNECT_HOST}:${FLASK_PORT}`);
  }

  const proxyToFlask = (targetPath: string, req: express.Request, res: express.Response) => {
    const headers: http.OutgoingHttpHeaders = { ...req.headers };
    headers.host = `${FLASK_CONNECT_HOST}:${FLASK_PORT}`;
    const clientIp = req.ip || req.socket.remoteAddress || '';
    if (clientIp) {
      headers['x-forwarded-for'] = req.headers['x-forwarded-for']
        ? `${req.headers['x-forwarded-for']}, ${clientIp}`
        : clientIp;
    }

    const proxyReq = http.request(
      {
        hostname: FLASK_CONNECT_HOST,
        port: FLASK_PORT,
        path: targetPath,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        res.status(proxyRes.statusCode || 502);
        for (const [key, value] of Object.entries(proxyRes.headers)) {
          if (value !== undefined) {
            res.setHeader(key, value);
          }
        }
        proxyRes.pipe(res);
      }
    );

    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.status(503).json({
          code: 'BACKEND_UNAVAILABLE',
          error: 'Video processing service is temporarily unavailable. Please try again shortly.',
        });
      } else {
        res.end();
      }
    });

    req.on('aborted', () => {
      proxyReq.destroy();
    });

    req.pipe(proxyReq);
  };

  // Proxy /health directly to Flask so local preview mirrors Render's health check path
  app.get('/health', (req, res) => {
    proxyToFlask('/health', req, res);
  });

  // Stream /api/* directly to the Python Flask backend without buffering downloads in memory
  app.use('/api', (req, res) => {
    proxyToFlask(`/api${req.url}`, req, res);
  });

  // Serve static SEO files directly with strict MIME types before SPA fallback
  const staticSeoRoot = IS_PROD
    ? path.resolve(__dirname, 'dist')
    : path.resolve(__dirname, 'public');

  app.get('/sitemap.xml', (_req, res) => {
    const sitemapPath = path.join(staticSeoRoot, 'sitemap.xml');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    if (IS_PROD && fs.existsSync(sitemapPath)) {
      res.sendFile(sitemapPath);
      return;
    }
    res.status(200).send(buildSitemapXml());
  });

  app.get('/robots.txt', (_req, res) => {
    const robotsPath = path.join(staticSeoRoot, 'robots.txt');
    if (!fs.existsSync(robotsPath)) {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(robotsPath);
  });

  const seoRoutePaths = SEO_PAGES.map((page) => page.path);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get(seoRoutePaths, async (req, res, next) => {
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const page = getSeoPageByPath(req.path);
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const seoHtml = applySeoToHtml(transformed, page);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(seoHtml);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(seoRoutePaths, (req, res) => {
      const page = getSeoPageByPath(req.path);
      const htmlFile =
        page.path === '/'
          ? path.join(distDir, 'index.html')
          : path.join(distDir, `${page.path.slice(1)}.html`);
      if (fs.existsSync(htmlFile)) {
        res.status(200).sendFile(htmlFile);
        return;
      }
      res.status(200).sendFile(path.join(distDir, 'index.html'));
    });
    app.get(['/admin', '/admin/*'], (_req, res) => {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'private, no-store');
      const adminHtmlFile = path.join(distDir, 'admin.html');
      if (fs.existsSync(adminHtmlFile)) {
        res.status(200).sendFile(adminHtmlFile);
        return;
      }
      res.status(200).sendFile(path.join(distDir, 'index.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] Listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    stopFlaskBackend();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

createServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  stopFlaskBackend();
  process.exit(1);
});
