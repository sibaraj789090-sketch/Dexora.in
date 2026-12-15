import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Music,
  RotateCcw,
  X,
} from 'lucide-react';
import type { DownloadJob, VideoFormat, VideoInfo } from '../types/video';
import type { TranslationStrings } from '../i18n/translations';
import {
  formatBytes,
  formatDuration,
  formatSpeed,
  formatViews,
} from '../utils/platform';
import { PlatformIcon } from './PlatformIcons';

interface VideoResultCardProps {
  t: TranslationStrings;
  video: VideoInfo;
  selectedFormatId: string;
  downloadJob: DownloadJob | null;
  downloadError: string | null;
  onSelectFormat: (formatId: string) => void;
  onStartDownload: () => void;
  onCancelDownload: () => void;
  onTriggerFileSave: (jobId: string, filename?: string | null) => void;
  onReset: () => void;
}

export function VideoResultCard({
  t,
  video,
  selectedFormatId,
  downloadJob,
  downloadError,
  onSelectFormat,
  onStartDownload,
  onCancelDownload,
  onTriggerFileSave,
  onReset,
}: VideoResultCardProps) {
  const [activeTab, setActiveTab] = useState<'video' | 'audio'>('video');
  const [imgFailed, setImgFailed] = useState(false);
  const [displayProgress, setDisplayProgress] = useState(0);

  const lastJobIdRef = useRef<string | null>(null);
  const displayProgressRef = useRef(0);

  useEffect(() => {
    setImgFailed(false);
    const hasVideo = video.formats.some((f) => f.kind === 'video');
    setActiveTab(hasVideo ? 'video' : 'audio');
  }, [video]);

  // Smoothly interpolate progress between polling intervals during downloading and merging
  useEffect(() => {
    if (!downloadJob) {
      lastJobIdRef.current = null;
      displayProgressRef.current = 0;
      setDisplayProgress(0);
      return;
    }

    if (lastJobIdRef.current !== downloadJob.job_id) {
      lastJobIdRef.current = downloadJob.job_id;
      const initial = Math.min(Math.max(downloadJob.progress, 0), 100);
      displayProgressRef.current = initial;
      setDisplayProgress(initial);
    }

    if (downloadJob.status === 'ready') {
      displayProgressRef.current = 100;
      setDisplayProgress(100);
      return;
    }

    if (downloadJob.status !== 'downloading' && downloadJob.status !== 'merging') {
      const clamped = Math.min(Math.max(downloadJob.progress, 0), 100);
      displayProgressRef.current = clamped;
      setDisplayProgress(clamped);
      return;
    }

    let frameId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;

      const current = displayProgressRef.current;
      let next = current;

      if (downloadJob.status === 'downloading') {
        const serverProgress = Math.min(Math.max(downloadJob.progress, 0), 98.5);
        const hasSpeedEstimate =
          Boolean(downloadJob.speed_bps && downloadJob.speed_bps > 0) &&
          Boolean(downloadJob.total_bytes && downloadJob.total_bytes > 0);

        const maxLead = hasSpeedEstimate ? 2.8 : 1.4;
        const ceiling = Math.min(98.5, serverProgress + maxLead);

        if (current < serverProgress) {
          const catchup = (serverProgress - current) * Math.min(1, dt * 6.5);
          next = Math.min(serverProgress, current + Math.max(catchup, dt * 4));
        } else if (current < ceiling) {
          const ratePerSec = hasSpeedEstimate
            ? Math.min(
                4.0,
                ((downloadJob.speed_bps as number) / (downloadJob.total_bytes as number)) * 100 * 0.7
              )
            : 0.45;
          next = Math.min(ceiling, current + ratePerSec * dt);
        }
      } else if (downloadJob.status === 'merging') {
        const mergeTarget = 99.4;
        const baseFloor = Math.max(current, Math.min(downloadJob.progress, 99.0));
        if (baseFloor < mergeTarget) {
          next = baseFloor + (mergeTarget - baseFloor) * Math.min(1, dt * 0.65);
        } else {
          next = baseFloor;
        }
      }

      if (Math.abs(next - displayProgressRef.current) >= 0.02) {
        displayProgressRef.current = next;
        setDisplayProgress(next);
      }

      frameId = window.requestAnimationFrame(step);
    };

    frameId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [
    downloadJob?.job_id,
    downloadJob?.status,
    downloadJob?.progress,
    downloadJob?.speed_bps,
    downloadJob?.total_bytes,
  ]);

  const videoFormats = video.formats.filter((f) => f.kind === 'video');
  const audioFormats = video.formats.filter((f) => f.kind === 'audio');
  const visibleFormats = activeTab === 'video' ? videoFormats : audioFormats;

  const selectedFormat: VideoFormat | undefined = video.formats.find(
    (f) => f.format_id === selectedFormatId
  );

  const isBusy =
    downloadJob !== null &&
    (downloadJob.status === 'queued' ||
      downloadJob.status === 'downloading' ||
      downloadJob.status === 'merging');

  const isReady = downloadJob !== null && downloadJob.status === 'ready';

  const durationText = formatDuration(video.duration);
  const viewsText = formatViews(video.view_count);
  const platformName = t.platforms.items[video.platform].name;

  const handleTabSwitch = (nextTab: 'video' | 'audio') => {
    setActiveTab(nextTab);
    const pool = nextTab === 'video' ? videoFormats : audioFormats;
    const currentInPool = pool.some((f) => f.format_id === selectedFormatId);
    if (!currentInPool && pool.length > 0) {
      const firstAllowed = pool.find((f) => !f.exceeds_limit) || pool[0];
      onSelectFormat(firstAllowed.format_id);
    }
  };

  const progressStageLabel = (() => {
    if (!downloadJob) return '';
    if (downloadJob.status === 'queued') return t.result.preparing;
    if (downloadJob.status === 'downloading') return t.result.downloading;
    if (downloadJob.status === 'merging') return t.result.merging;
    if (downloadJob.status === 'ready') return t.result.ready;
    return '';
  })();

  const downloadedText = formatBytes(downloadJob?.downloaded_bytes);
  const totalText = formatBytes(downloadJob?.total_bytes);
  const speedText = formatSpeed(downloadJob?.speed_bps);

  return (
    <section
      aria-label={video.title}
      className="rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-7 shadow-[0_18px_42px_-18px_rgba(99,102,241,0.16)]"
    >
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Thumbnail Preview & Video Info */}
        <div className="space-y-4 lg:col-span-5">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-100">
            {video.thumbnail && !imgFailed ? (
              <img
                src={video.thumbnail}
                alt={`${video.title} — ${platformName} video thumbnail`}
                width={640}
                height={360}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-purple-50 via-pink-50 to-blue-50 p-6 text-center">
                <PlatformIcon platform={video.platform} className="h-10 w-10" />
                <span className="line-clamp-2 max-w-xs text-xs font-medium text-slate-600">
                  {video.title}
                </span>
              </div>
            )}

            {/* Measured dark contrast scrim for overlay legibility */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent px-4 pb-3 pt-10">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <PlatformIcon platform={video.platform} className="h-4 w-4 shrink-0" />
                <span>{platformName}</span>
              </div>
              {durationText && (
                <span className="font-mono text-xs font-semibold tabular-nums text-white">
                  {durationText}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2 text-left">
            <h2 className="text-lg sm:text-xl font-bold leading-snug text-slate-900">
              {video.title}
            </h2>

            {/* Clean unboxed metadata */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-600">
              <span className="font-medium text-slate-700">{platformName}</span>
              {video.uploader && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="max-w-[220px] truncate">{video.uploader}</span>
                </>
              )}
              {viewsText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {viewsText} {t.result.viewsSuffix}
                  </span>
                </>
              )}
            </div>

            <p className="text-xs text-slate-500">
              {t.result.maxLimitNote}:{' '}
              <span className="font-mono font-medium tabular-nums text-slate-700">
                {video.max_size_mb} MB
              </span>
            </p>
          </div>
        </div>

        {/* Right Column: Format Selector & Real Download Controls */}
        <div className="space-y-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">
              {t.result.selectQuality}
            </h3>

            {/* Interactive Segmented Tabs */}
            <div
              role="tablist"
              aria-label={t.result.selectQuality}
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100/90 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'video'}
                disabled={isBusy}
                onClick={() => handleTabSwitch('video')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'video'
                    ? 'bg-white text-[#7C3AED] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-50`}
              >
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.result.videoTab}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'audio'}
                disabled={isBusy || audioFormats.length === 0}
                onClick={() => handleTabSwitch('audio')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'audio'
                    ? 'bg-white text-[#7C3AED] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                } disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <Music className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.result.audioTab}</span>
              </button>
            </div>
          </div>

          {/* Honest notice when the source platform returned only video-only (muted) streams */}
          {activeTab === 'video' &&
            videoFormats.length > 0 &&
            (video.has_audio === false || videoFormats.every((f) => !f.has_audio)) && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <p className="leading-relaxed">{video.audio_notice || t.result.noAudioNotice}</p>
              </div>
            )}

          {/* Selectable Quality Rows */}
          {visibleFormats.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
              {t.result.noFormatsInTab}
            </div>
          ) : (
            <div role="radiogroup" aria-label={t.result.selectQuality} className="space-y-2">
              {visibleFormats.map((fmt) => {
                const isSelected = fmt.format_id === selectedFormatId;
                const sizeText = formatBytes(fmt.filesize) || t.result.sizeUnknown;
                return (
                  <button
                    key={fmt.format_id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isBusy || fmt.exceeds_limit}
                    onClick={() => onSelectFormat(fmt.format_id)}
                    className={`flex min-h-[60px] w-full items-center justify-between gap-4 rounded-2xl border px-4 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] ${
                      fmt.exceeds_limit
                        ? 'border-slate-200 bg-slate-50/70 opacity-50 cursor-not-allowed'
                        : isSelected
                          ? 'border-[#7C3AED] bg-purple-50/70 shadow-xs cursor-pointer'
                          : 'border-slate-200/90 bg-white hover:border-purple-200 hover:bg-purple-50/30 cursor-pointer'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span
                        aria-hidden="true"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          isSelected
                            ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {fmt.quality}
                          </span>
                          <span className="font-mono text-xs font-medium uppercase text-slate-500">
                            {fmt.ext}
                          </span>
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          {fmt.fps && fmt.fps >= 48 && (
                            <>
                              <span className="font-mono tabular-nums">{fmt.fps} fps</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          {fmt.needs_merge && (
                            <>
                              <span>{t.result.mergedLabel}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span>
                            {fmt.exceeds_limit
                              ? t.result.exceedsLimit
                              : fmt.kind === 'audio'
                                ? t.result.audioTab
                                : fmt.has_audio
                                  ? t.result.videoTab
                                  : t.result.videoOnlyLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span className="shrink-0 font-mono text-xs sm:text-sm font-semibold tabular-nums text-slate-700">
                      {sizeText}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Live Download Progress Panel */}
          {downloadJob && (isBusy || isReady) && (
            <div
              aria-live="polite"
              className="space-y-3 rounded-2xl border border-purple-200/70 bg-purple-50/40 p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  {isReady ? (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-[#7C3AED]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate text-sm font-semibold text-slate-900">
                    {progressStageLabel}
                  </span>
                </div>

                <span className="shrink-0 font-mono text-sm font-bold tabular-nums text-[#7C3AED]">
                  {Math.round(displayProgress)}%
                </span>
              </div>

              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(displayProgress)}
                className="h-2.5 w-full overflow-hidden rounded-full bg-purple-200/70"
              >
                {downloadJob.status === 'queued' ? (
                  <div className="indeterminate-bar h-full w-1/2 rounded-full bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#3B82F6]" />
                ) : (
                  <div
                    className={`h-full w-full rounded-full will-change-transform ${
                      isReady
                        ? 'bg-emerald-500 transition-transform duration-300 ease-out'
                        : 'progress-fill-sheen bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#3B82F6]'
                    }`}
                    style={{
                      transform: `translateX(${Math.max(3, Math.min(100, displayProgress)) - 100}%)`,
                    }}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  {downloadedText && (
                    <span>
                      {downloadedText}
                      {totalText ? ` / ${totalText}` : ''}
                    </span>
                  )}
                  {speedText && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{speedText}</span>
                    </>
                  )}
                  {downloadJob.eta_seconds !== null &&
                    downloadJob.eta_seconds > 0 &&
                    downloadJob.status === 'downloading' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>ETA {downloadJob.eta_seconds}s</span>
                      </>
                    )}
                </div>

                {isReady && (
                  <span className="font-sans font-medium text-emerald-700">
                    {t.result.downloadStartedNotice}
                  </span>
                )}
              </div>

              {isReady && downloadJob.has_audio === false && downloadJob.audio_warning && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                  <p className="leading-relaxed">{downloadJob.audio_warning}</p>
                </div>
              )}
            </div>
          )}

          {/* Download Error Banner */}
          {downloadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
              <p className="leading-relaxed">{downloadError}</p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
            {isBusy ? (
              <button
                type="button"
                onClick={onCancelDownload}
                className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm font-bold text-rose-700 transition-colors hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>{t.result.cancel}</span>
              </button>
            ) : isReady && downloadJob ? (
              <button
                type="button"
                onClick={() => onTriggerFileSave(downloadJob.job_id, downloadJob.filename)}
                className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#9333EA]/25 transition-all hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{t.result.saveAgain}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!selectedFormat || selectedFormat.exceeds_limit}
                onClick={onStartDownload}
                className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#9333EA]/25 transition-all hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {t.result.download}
                  {selectedFormat ? ` · ${selectedFormat.quality}` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-[50px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50/50 hover:text-[#7C3AED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{t.result.newLink}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
