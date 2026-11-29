import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { FaqSection } from './components/FaqSection';
import { FeaturesSection } from './components/FeaturesSection';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HowItWorksSection } from './components/HowItWorksSection';
import { InstallAppModal } from './components/InstallAppModal';
import { LegalAndContactSection } from './components/LegalAndContactSection';
import { LoadingSkeleton } from './components/LoadingSkeleton';
import {
  BrandMark,
  FacebookIcon,
  InstagramIcon,
  YouTubeIcon,
} from './components/PlatformIcons';
import { SupportedPlatformsSection } from './components/SupportedPlatformsSection';
import { UrlInputCard } from './components/UrlInputCard';
import { VideoResultCard } from './components/VideoResultCard';
import { resolveLocalizedError, TRANSLATIONS } from './i18n/translations';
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
import type { DownloadJob, Language, VideoInfo } from './types/video';
import { detectAndValidateUrl, detectPlatformQuick } from './utils/platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function App() {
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

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) {
      setIsInstalled(true);
    }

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

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('scroll', handleScroll);
      stopPolling();
      analyzeAbortRef.current?.abort();
      wakeController.abort();
    };
  }, [stopPolling]);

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
      const initialJob = await startDownloadJob(videoInfo.url, selectedFormatId);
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

  const showPromoBar = showMobilePromo && !promoDismissed && !isInstalled && !videoInfo;

  return (
    <div className="min-h-screen bg-[#F8F9FC] text-slate-900 overflow-x-clip">
      <Header
        t={t}
        lang={lang}
        onToggleLanguage={handleToggleLanguage}
        onInstallClick={() => void handleInstallClick()}
      />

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
            {/* Small Platform Icons Row */}
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <YouTubeIcon className="h-4 w-4 shrink-0" />
                <span>YouTube</span>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <InstagramIcon className="h-4 w-4 shrink-0" />
                <span>Instagram</span>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FacebookIcon className="h-4 w-4 shrink-0" />
                <span>Facebook</span>
              </span>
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
          </div>

          <div className="mx-auto max-w-3xl space-y-6">
            <UrlInputCard
              t={t}
              url={url}
              detectedPlatform={detectedPlatform}
              isAnalyzing={isAnalyzing}
              errorMessage={analyzeError}
              clipboardHint={clipboardHint}
              onUrlChange={handleUrlChange}
              onPaste={handlePaste}
              onAnalyze={handleAnalyze}
              onClear={handleClear}
            />

            {isAnalyzing && <LoadingSkeleton t={t} />}

            {!isAnalyzing && videoInfo && (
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
            )}
          </div>
        </div>
      </section>

      {/* Main Content Sections */}
      <main
        className={`mx-auto max-w-6xl space-y-20 px-4 pt-6 sm:px-6 ${
          showPromoBar ? 'pb-28 md:pb-20' : 'pb-20'
        }`}
      >
        <HowItWorksSection t={t} />
        <FeaturesSection t={t} />
        <SupportedPlatformsSection t={t} />
        <FaqSection t={t} />
        <LegalAndContactSection t={t} />
      </main>

      <Footer t={t} lang={lang} onToggleLanguage={handleToggleLanguage} />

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

      <InstallAppModal
        t={t}
        isOpen={installModalOpen}
        canPromptInstall={Boolean(deferredInstallPrompt)}
        isInstalled={isInstalled}
        onTriggerNativeInstall={() => void handleTriggerNativeInstall()}
        onClose={() => setInstallModalOpen(false)}
      />
    </div>
  );
}
