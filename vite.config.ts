import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {applySeoToHtml} from './src/seo/html.ts';
import {SEO_PAGES, buildSitemapXml} from './src/seo/pages.ts';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const configuredContactEmail = env.VITE_CONTACT_EMAIL || process.env.VITE_CONTACT_EMAIL || '';

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Automatically generates sitemap.xml and per-route SEO HTML files so every
      // public page returns HTTP 200 with unique title, meta description, canonical,
      // OpenGraph tags, and JSON-LD structured data for search engine crawlers.
      {
        name: 'generate-seo-pages-and-sitemap',
        apply: 'build',
        buildStart(): void {
          const publicDir = path.resolve(__dirname, 'public');
          if (fs.existsSync(publicDir)) {
            fs.writeFileSync(
              path.join(publicDir, 'sitemap.xml'),
              buildSitemapXml(),
              'utf-8'
            );
          }
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const publicDir = path.resolve(__dirname, 'public');
          const indexPath = path.join(distDir, 'index.html');

          const sitemapXml = buildSitemapXml();
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8');
          }
          if (fs.existsSync(publicDir)) {
            fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), sitemapXml, 'utf-8');
          }

          if (!fs.existsSync(indexPath)) {
            return;
          }

          const baseHtml = fs.readFileSync(indexPath, 'utf-8');
          for (const page of SEO_PAGES) {
            const pageHtml = applySeoToHtml(baseHtml, page, configuredContactEmail);
            const targetFile =
              page.path === '/'
                ? indexPath
                : path.join(distDir, `${page.path.slice(1)}.html`);
            fs.writeFileSync(targetFile, pageHtml, 'utf-8');
          }

          // Generate a dedicated noindex entry file for /admin so Vercel cleanUrls
          // and explicit rewrites always resolve /admin with HTTP 200 (never in sitemap.xml).
          let adminHtml = baseHtml
            .replace(/<title>[\s\S]*?<\/title>/i, '<title>Admin Dashboard — Daxora</title>')
            .replace(
              /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
              '<meta name="robots" content="noindex, nofollow" />'
            );
          if (!/<meta\s+name="robots"/i.test(adminHtml)) {
            adminHtml = adminHtml.replace(
              /<\/head>/i,
              '    <meta name="robots" content="noindex, nofollow" />\n  </head>'
            );
          }
          fs.writeFileSync(path.join(distDir, 'admin.html'), adminHtml, 'utf-8');
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'icons-vendor';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
