import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { AdSlot } from './components/AdSlot';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { EducationalGuideSection } from './components/EducationalGuideSection';
import { FaqSection } from './components/FaqSection';
import { FeaturesSection } from './components/FeaturesSection';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HowItWorksSection } from './components/HowItWorksSection';
import { InfoPageView } from './components/InfoPageView';
import { LegalAndContactSection } from './components/LegalAndContactSection';
import { LoadingSkeleton } from './components/LoadingSkeleton';
import {
  BrandMark,
  FacebookIcon,
  InstagramIcon,
  PlatformIcon,
  YouTubeIcon,
} from './components/PlatformIcons';
import { PlatformLandingContent } from './components/PlatformLandingContent';
import { SocialConnectSection } from './components/SocialConnectSection';
import { SupportedPlatformsSection } from './components/SupportedPlatformsSection';
import { UrlInputCard } from './components/UrlInputCard';

const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const InstallAppModal = lazy(() =>
  import('./components/InstallAppModal').then((m) => ({ default: m.InstallAppModal }))
);
const VideoResultCard = lazy(() =>
  import('./components/VideoResultCard').then((m) => ({ default: m.VideoResultCard }))
);
import { resolveLocalizedError, TRANSLATIONS } from './i18n/translations';
import {
  buildPageJsonLd,
  CONTACT_EMAIL,
  getSeoPageByPath,
  isInfoRoutePath,
  normalizeRoutePath,
  PLATFORM_LANDING_CONTENT,
  PLATFORM_TO_PATH,
  type PageRoutePath,
} from './seo/pages';
import {
  analyzeVideoUrl,
  ApiRequestError,
  cancelDownloadJob,
  checkBackendHealth,
  fetchDownloadJobStatus,
  getApiBaseUrl,
  getJobFileDownloadUrl,
  startDownloadJob,
} from './services/api';
import {
  fetchPublicSiteConfigWithRetry,
  readCachedPublicSiteConfig,
  resolveBackendAssetUrl,
  subscribePublicSiteUpdates,
  subscribeSupabaseSiteRealtime,
} from './services/siteApi';
import type { PublicSiteConfig } from './types/site';
import type { DownloadJob, Language, VideoInfo } from './types/video';
import { detectAndValidateUrl, detectPlatformQuick } from './utils/platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isAdminPathname(pathname: string): boolean {
  const cleaned = (pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return cleaned === '/admin' || cleaned === '/admin.html' || cleaned.startsWith('/admin/');
}

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isAdminPathname(window.location.pathname) : false
  );
  const [currentPath, setCurrentPath] = useState<PageRoutePath>(() =>
    typeof window !== 'undefined' ? normalizeRoutePath(window.location.pathname) : '/'
  );
  const [publicSite, setPublicSite] = useState<PublicSiteConfig | null>(() =>
    readCachedPublicSiteConfig()
  );
  const [lang, setLang] = useState<Language>('en');
  const [url, setUrl] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);

  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [downloadJob, setDownloadJob] = useState<DownloadJob | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Install app state (real beforeinstallprompt + fallback guide modal)
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [promoDismissed, setPromoDismissed] = useState(false);
  const [showMobilePromo, setShowMobilePromo] = useState(false);
  const [cookieSettingsOpen, setCookieSettingsOpen] = useState(false);

  const analyzeAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const autoTriggeredJobRef = useRef<string | null>(null);

  const t = TRANSLATIONS[lang];
  const detectedPlatform = detectPlatformQuick(url);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const triggerBrowserFileDownload = useCallback((jobId: string, filename?: string | null) => {
    const fileUrl = getJobFileDownloadUrl(jobId);
    const link = document.createElement('a');
    link.href = fileUrl;
    if (filename) {
      link.download = filename;
    }
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, []);

  const refreshPublicSiteConfig = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await fetchPublicSiteConfigWithRetry(signal);
      if (data) {
        setPublicSite(data);
      }
    } catch {
      // Non-blocking: public downloader works normally even if site settings fail to load
    }
  }, []);

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) {
      setIsInstalled(true);
    }

    // Load dynamic owner profile, social links, and contact email directly from Supabase
    const siteController = new AbortController();
    void refreshPublicSiteConfig(siteController.signal);

    // Subscribe to instant cross-tab updates and Supabase Realtime changes when saved in /admin
    const unsubscribeSync = subscribePublicSiteUpdates((nextData) => {
      setPublicSite(nextData);
    });
    const unsubscribeRealtime = subscribeSupabaseSiteRealtime(() => {
      void refreshPublicSiteConfig();
    });

    // Silently wake up external production backend (e.g. Render free tier) so first analyze is fast
    const wakeController = new AbortController();
    if (getApiBaseUrl()) {
      void checkBackendHealth(wakeController.signal).catch(() => {
        // Ignore silent warm-up failures
      });
    }

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredInstallPrompt(null);
    };

    const handleScroll = () => {
      // Only show compact mobile install strip after scrolling well past the hero download box
      setShowMobilePromo(window.scrollY > 560);
    };

    const handlePopState = () => {
      const nextAdmin = isAdminPathname(window.location.pathname);
      setIsAdminRoute(nextAdmin);
      if (!nextAdmin) {
        setCurrentPath(normalizeRoutePath(window.location.pathname));
        void refreshPublicSiteConfig();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !isAdminPathname(window.location.pathname)) {
        void refreshPublicSiteConfig();
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubscribeSync();
      unsubscribeRealtime();
      stopPolling();
      analyzeAbortRef.current?.abort();
      wakeController.abort();
      siteController.abort();
    };
  }, [refreshPublicSiteConfig, stopPolling]);

  const liveContactEmail = (publicSite?.contact_email || '').trim() || CONTACT_EMAIL;

  // Keep <title>, meta description, robots, canonical, OpenGraph, Twitter, and JSON-LD synced on route navigation
  useEffect(() => {
    const upsertMeta = (attr: 'name' | 'property', key: string, value: string) => {
      let tag = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attr, key);
        document.head.appendChild(tag);
      }
      tag.setAttribute('content', value);
    };

    if (isAdminRoute) {
      document.title = 'Admin Dashboard | Daxora';
      upsertMeta('name', 'robots', 'noindex, nofollow');
      return;
    }

    upsertMeta('name', 'robots', 'index, follow');
    const seoPage = getSeoPageByPath(currentPath);
    document.title = seoPage.title;

    upsertMeta('name', 'description', seoPage.description);
    upsertMeta('property', 'og:title', seoPage.title);
    upsertMeta('property', 'og:description', seoPage.description);
    upsertMeta('property', 'og:url', seoPage.canonicalUrl);
    upsertMeta('property', 'og:image:alt', seoPage.ogImageAlt);
    upsertMeta('name', 'twitter:title', seoPage.title);
    upsertMeta('name', 'twitter:description', seoPage.description);
    upsertMeta('name', 'twitter:image:alt', seoPage.ogImageAlt);

    let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', seoPage.canonicalUrl);

    let ldScript = document.getElementById('daxora-jsonld') as HTMLScriptElement | null;
    if (!ldScript) {
      ldScript = document.createElement('script');
      ldScript.id = 'daxora-jsonld';
      ldScript.type = 'application/ld+json';
      document.head.appendChild(ldScript);
    }
    ldScript.textContent = JSON.stringify(buildPageJsonLd(seoPage, liveContactEmail));
  }, [currentPath, isAdminRoute, liveContactEmail]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const navigateTo = useCallback((targetPath: PageRoutePath, hash?: string) => {
    const normalized = normalizeRoutePath(targetPath);
    const nextUrl = hash ? `${normalized}${hash}` : normalized;
    if (window.location.pathname + window.location.hash !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setIsAdminRoute(false);
    setCurrentPath(normalized);

    if (hash) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(hash.replace(/^#/, ''));
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        }
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleInstallClick = async () => {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setDeferredInstallPrompt(null);
          return;
        }
      } catch {
        // Fall through to install instructions modal
      }
    }
    setInstallModalOpen(true);
  };

  const handleTriggerNativeInstall = async () => {
    if (!deferredInstallPrompt) return;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredInstallPrompt(null);
        setInstallModalOpen(false);
      }
    } catch {
      // Keep manual instructions visible
    }
  };

  const handleToggleLanguage = () => {
    setLang((prev) => (prev === 'en' ? 'hi' : 'en'));
  };

  const handleUrlChange = (nextValue: string) => {
    setUrl(nextValue);
    if (analyzeError) setAnalyzeError(null);
    if (clipboardHint) setClipboardHint(null);
  };

  const handlePaste = async () => {
    setClipboardHint(null);
    setAnalyzeError(null);
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      setClipboardHint(t.input.pasteUnsupported);
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setUrl(text.trim());
      } else {
        setClipboardHint(t.input.pasteUnsupported);
      }
    } catch {
      setClipboardHint(t.input.pasteUnsupported);
    }
  };

  const handleClear = useCallback(() => {
    stopPolling();
    analyzeAbortRef.current?.abort();
    if (downloadJob && ['queued', 'downloading', 'merging', 'ready'].includes(downloadJob.status)) {
      void cancelDownloadJob(downloadJob.job_id);
    }
    setUrl('');
    setIsAnalyzing(false);
    setAnalyzeError(null);
    setClipboardHint(null);
    setVideoInfo(null);
    setSelectedFormatId('');
    setDownloadJob(null);
    setDownloadError(null);
    autoTriggeredJobRef.current = null;
  }, [downloadJob, stopPolling]);

  const handleAnalyze = async () => {
    setClipboardHint(null);
    setAnalyzeError(null);
    setDownloadError(null);

    const validation = detectAndValidateUrl(url);
    if (!validation.valid) {
      setAnalyzeError(resolveLocalizedError(lang, validation.errorCode));
      return;
    }

    stopPolling();
    if (downloadJob && ['queued', 'downloading', 'merging'].includes(downloadJob.status)) {
      void cancelDownloadJob(downloadJob.job_id);
    }
    setDownloadJob(null);
    setVideoInfo(null);
    setSelectedFormatId('');
    autoTriggeredJobRef.current = null;

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;

    setIsAnalyzing(true);
    try {
      const info = await analyzeVideoUrl(url.trim(), controller.signal);
      setVideoInfo(info);
      const preferred =
        info.formats.find((f) => f.kind === 'video' && f.has_audio && !f.exceeds_limit) ||
        info.formats.find((f) => f.kind === 'video' && !f.exceeds_limit) ||
        info.formats.find((f) => !f.exceeds_limit) ||
        info.formats[0];
      setSelectedFormatId(preferred ? preferred.format_id : '');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof ApiRequestError) {
        setAnalyzeError(resolveLocalizedError(lang, err.code, err.message));
      } else {
        setAnalyzeError(resolveLocalizedError(lang, 'EXTRACTION_FAILED'));
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleStartDownload = async () => {
    if (!videoInfo || !selectedFormatId) return;

    stopPolling();
    setDownloadError(null);
    autoTriggeredJobRef.current = null;

    try {
      const selectedFmt = videoInfo.formats.find((f) => f.format_id === selectedFormatId);
      const initialJob = await startDownloadJob(videoInfo.url, selectedFormatId, {
        kind: selectedFmt?.kind,
        height: selectedFmt?.height,
      });
      setDownloadJob(initialJob);

      let consecutiveNetworkErrors = 0;

      const pollOnce = async () => {
        try {
          const updated = await fetchDownloadJobStatus(initialJob.job_id);
          consecutiveNetworkErrors = 0;
          setDownloadJob(updated);

          if (updated.status === 'ready') {
            stopPolling();
            if (autoTriggeredJobRef.current !== updated.job_id) {
              autoTriggeredJobRef.current = updated.job_id;
              triggerBrowserFileDownload(updated.job_id, updated.filename);
            }
          } else if (updated.status === 'error') {
            stopPolling();
            setDownloadError(
              resolveLocalizedError(lang, updated.error_code, updated.error_message)
            );
          } else if (updated.status === 'cancelled') {
            stopPolling();
          }
        } catch (pollErr) {
          const isTransientNetwork =
            (pollErr instanceof ApiRequestError &&
              (pollErr.code === 'NETWORK_ERROR' || pollErr.code === 'TIMEOUT')) ||
            !(pollErr instanceof ApiRequestError);

          if (isTransientNetwork && consecutiveNetworkErrors < 3) {
            consecutiveNetworkErrors += 1;
            return;
          }

          stopPolling();
          if (pollErr instanceof ApiRequestError) {
            setDownloadError(resolveLocalizedError(lang, pollErr.code, pollErr.message));
          } else {
            setDownloadError(resolveLocalizedError(lang, 'NETWORK_ERROR'));
          }
        }
      };

      pollTimerRef.current = window.setInterval(() => {
        void pollOnce();
      }, 900);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setDownloadError(resolveLocalizedError(lang, err.code, err.message));
      } else {
        setDownloadError(resolveLocalizedError(lang, 'NETWORK_ERROR'));
      }
    }
  };

  const handleCancelDownload = () => {
    stopPolling();
    if (downloadJob) {
      void cancelDownloadJob(downloadJob.job_id);
    }
    setDownloadJob(null);
    setDownloadError(null);
  };

  const activeSeoPage = getSeoPageByPath(currentPath);
  const activePlatform = activeSeoPage.platform;
  const isInfoPage = isInfoRoutePath(currentPath);
  const activePlatformContent = activePlatform ? PLATFORM_LANDING_CONTENT[activePlatform][lang] : null;
  const showPromoBar =
    showMobilePromo && !promoDismissed && !isInstalled && !videoInfo && !isInfoPage && !cookieSettingsOpen;
  const ownerPhotoUrl = resolveBackendAssetUrl(publicSite?.owner_photo_url || null);

  if (isAdminRoute) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#F8F9FC] text-sm font-medium text-slate-600">
            Loading Daxora Admin…
          </div>
        }
      >
        <AdminDashboard
          onBackToSite={() => {
            void refreshPublicSiteConfig();
            navigateTo('/');
          }}
          onSiteUpdated={(latestPublic) => {
            if (latestPublic) {
              setPublicSite(latestPublic);
            }
            return refreshPublicSiteConfig();
          }}
        />
      </Suspense>
    );
  }

  const handlePlatformChipNav = (
    event: React.MouseEvent<HTMLAnchorElement>,
    path: PageRoutePath
  ) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigateTo(path);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] text-slate-900 overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#7C3AED] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      <Header
        t={t}
        lang={lang}
        currentPath={currentPath}
        onNavigate={navigateTo}
        onToggleLanguage={handleToggleLanguage}
        onInstallClick={() => void handleInstallClick()}
        ownerPhotoUrl={ownerPhotoUrl}
        ownerName={publicSite?.owner_name || ''}
        showOwnerPhoto={publicSite?.show_owner_photo ?? true}
        siteNameOverride={publicSite?.site_name}
      />

      <main id="main-content">
      {isInfoPage ? (
        <InfoPageView
          path={currentPath}
          lang={lang}
          onNavigate={(path) => navigateTo(path)}
          onOpenCookieSettings={() => setCookieSettingsOpen(true)}
          contactEmailOverride={liveContactEmail}
          ownerNameOverride={publicSite?.owner_name || ''}
        />
      ) : (
      <>
      {/* Hero Section with Soft Purple/Pink Top Gradient */}
      <section
        id="downloader"
        className="relative scroll-mt-16 overflow-x-clip bg-gradient-to-b from-[#F4EBFF] via-[#FDF2F8]/80 to-[#F8F9FC] pb-14 pt-10 sm:pb-20 sm:pt-14"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[360px] bg-[radial-gradient(ellipse_75%_65%_at_50%_-10%,rgba(147,51,234,0.16),rgba(236,72,153,0.1)_48%,transparent_80%)]"
        />

        <div className="relative mx-auto max-w-4xl space-y-7 px-4 sm:px-6">
          <div className="mx-auto max-w-2xl space-y-4 text-center">
            {activePlatform && activePlatformContent ? (
              <>
                <nav
                  aria-label="Breadcrumb"
                  className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-500"
                >
                  <a
                    href="/"
                    onClick={(e) => handlePlatformChipNav(e, '/')}
                    className="transition-colors hover:text-[#7C3AED]"
                  >
                    Home
                  </a>
                  <span aria-hidden="true">/</span>
                  <span
                    aria-current="page"
                    className="inline-flex items-center gap-1.5 text-slate-800"
                  >
                    <PlatformIcon platform={activePlatform} className="h-3.5 w-3.5 shrink-0" />
                    <span>{activePlatformContent.eyebrow}</span>
                  </span>
                </nav>

                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.12]">
                  {activePlatformContent.h1}
                </h1>

                <p className="mx-auto max-w-xl text-sm sm:text-base lg:text-lg leading-relaxed text-slate-600">
                  {activePlatformContent.subtitle}
                </p>

                <p className="text-xs sm:text-sm font-semibold text-[#7C3AED]">
                  {activePlatformContent.supporting}
                </p>
              </>
            ) : (
              <>
                {/* Small Platform Icons Row (with crawlable links to dedicated platform pages) */}
                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm font-semibold text-slate-700">
                  <a
                    href={PLATFORM_TO_PATH.youtube}
                    onClick={(e) => handlePlatformChipNav(e, PLATFORM_TO_PATH.youtube)}
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-[#7C3AED]"
                  >
                    <YouTubeIcon className="h-4 w-4 shrink-0" />
                    <span>YouTube</span>
                  </a>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <a
                    href={PLATFORM_TO_PATH.instagram}
                    onClick={(e) => handlePlatformChipNav(e, PLATFORM_TO_PATH.instagram)}
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-[#7C3AED]"
                  >
                    <InstagramIcon className="h-4 w-4 shrink-0" />
                    <span>Instagram</span>
                  </a>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <a
                    href={PLATFORM_TO_PATH.facebook}
                    onClick={(e) => handlePlatformChipNav(e, PLATFORM_TO_PATH.facebook)}
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-[#7C3AED]"
                  >
                    <FacebookIcon className="h-4 w-4 shrink-0" />
                    <span>Facebook</span>
                  </a>
                </div>

                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.12]">
                  {t.hero.title}
                </h1>

                <p className="mx-auto max-w-xl text-sm sm:text-base lg:text-lg leading-relaxed text-slate-600">
                  {t.hero.subtitle}
                </p>

                <p className="text-xs sm:text-sm font-semibold text-[#7C3AED]">
                  {t.hero.supporting}
                </p>
              </>
            )}
          </div>

          <div className="mx-auto max-w-3xl space-y-6">
            <UrlInputCard
              t={t}
              url={url}
              detectedPlatform={detectedPlatform}
              isAnalyzing={isAnalyzing}
              errorMessage={analyzeError}
              clipboardHint={clipboardHint}
              placeholderOverride={activePlatformContent?.inputPlaceholder}
              onUrlChange={handleUrlChange}
              onPaste={handlePaste}
              onAnalyze={handleAnalyze}
              onClear={handleClear}
            />

            {isAnalyzing && <LoadingSkeleton t={t} />}

            {!isAnalyzing && videoInfo && (
              <Suspense fallback={<LoadingSkeleton t={t} />}>
                <VideoResultCard
                  t={t}
                  video={videoInfo}
                  selectedFormatId={selectedFormatId}
                  downloadJob={downloadJob}
                  downloadError={downloadError}
                  onSelectFormat={(fid) => {
                    setSelectedFormatId(fid);
                    if (downloadJob && downloadJob.status === 'ready') {
                      setDownloadJob(null);
                    }
                    setDownloadError(null);
                  }}
                  onStartDownload={handleStartDownload}
                  onCancelDownload={handleCancelDownload}
                  onTriggerFileSave={triggerBrowserFileDownload}
                  onReset={handleClear}
                />
              </Suspense>
            )}
          </div>
        </div>
      </section>

      {/* Main Content Sections */}
      <div
        className={`mx-auto max-w-6xl space-y-20 px-4 pt-6 sm:px-6 ${
          showPromoBar ? 'pb-28 md:pb-20' : 'pb-20'
        }`}
      >
        {/* Connect With Us: Immediately below the main video downloader card & above How It Works */}
        <SocialConnectSection
          title={publicSite?.social_section_title || 'Connect With Us'}
          subtitle={publicSite?.social_section_subtitle || ''}
          ownerName={publicSite?.owner_name || ''}
          ownerRole={publicSite?.owner_role || ''}
          socialLinks={publicSite?.social_links || []}
          contactEmail={liveContactEmail}
          lang={lang}
          showSection={publicSite?.show_social_section ?? true}
        />

        {activePlatform ? (
          <PlatformLandingContent
            platform={activePlatform}
            lang={lang}
            onNavigate={(path) => navigateTo(path)}
          />
        ) : (
          <>
            <HowItWorksSection t={t} />
            <FeaturesSection t={t} />
            {/* Dormant Ad Placement (strictly between editorial sections; renders nothing before AdSense approval) */}
            <AdSlot placement="editorial-mid" />
            <SupportedPlatformsSection t={t} onNavigate={(path) => navigateTo(path)} />
            <EducationalGuideSection lang={lang} onNavigate={(path) => navigateTo(path)} />
            <FaqSection t={t} />
            <LegalAndContactSection
              t={t}
              lang={lang}
              onNavigate={(path) => navigateTo(path)}
              contactEmailOverride={liveContactEmail}
            />
          </>
        )}
      </div>
      </>
      )}
      </main>

      <Footer
        t={t}
        lang={lang}
        currentPath={currentPath}
        onNavigate={navigateTo}
        onToggleLanguage={handleToggleLanguage}
        onOpenCookieSettings={() => setCookieSettingsOpen(true)}
      />

      <CookieConsentBanner
        lang={lang}
        settingsOpen={cookieSettingsOpen}
        onOpenSettings={() => setCookieSettingsOpen(true)}
        onCloseSettings={() => setCookieSettingsOpen(false)}
        onNavigate={(path) => navigateTo(path)}
      />

      {/* Compact Non-Blocking Mobile Install Bar (Appears only after scrolling past hero) */}
      {showPromoBar && (
        <div className="fixed inset-x-3 bottom-3 z-30 md:hidden">
          <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-purple-200/80 bg-white/95 px-3.5 py-2.5 shadow-xl shadow-purple-900/10 backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2.5">
              <BrandMark className="h-8 w-8 shrink-0" />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-slate-900">{t.promoBar.title}</p>
                <p className="truncate text-[11px] text-slate-500">{t.promoBar.subtitle}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-3 text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.promoBar.action}</span>
              </button>

              <button
                type="button"
                onClick={() => setPromoDismissed(true)}
                aria-label={t.promoBar.dismiss}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {installModalOpen && (
        <Suspense fallback={null}>
          <InstallAppModal
            t={t}
            isOpen={installModalOpen}
            canPromptInstall={Boolean(deferredInstallPrompt)}
            isInstalled={isInstalled}
            onTriggerNativeInstall={() => void handleTriggerNativeInstall()}
            onClose={() => setInstallModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
