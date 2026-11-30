import { type FormEvent, type KeyboardEvent } from 'react';
import { AlertCircle, ClipboardPaste, Download, Link2, Loader2, X } from 'lucide-react';
import type { SupportedPlatform } from '../types/video';
import type { TranslationStrings } from '../i18n/translations';
import { PlatformIcon } from './PlatformIcons';

interface UrlInputCardProps {
  t: TranslationStrings;
  url: string;
  detectedPlatform: SupportedPlatform | null;
  isAnalyzing: boolean;
  errorMessage: string | null;
  clipboardHint: string | null;
  onUrlChange: (value: string) => void;
  onPaste: () => void;
  onAnalyze: () => void;
  onClear: () => void;
  placeholderOverride?: string;
}

export function UrlInputCard({
  t,
  url,
  detectedPlatform,
  isAnalyzing,
  errorMessage,
  clipboardHint,
  onUrlChange,
  onPaste,
  onAnalyze,
  onClear,
  placeholderOverride,
}: UrlInputCardProps) {
  const hasText = url.trim().length > 0;
  const detectedName = detectedPlatform ? t.platforms.items[detectedPlatform].name : null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAnalyzing) {
      onAnalyze();
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (event.key === 'Enter') {
      event.preventDefault();
      if (!isAnalyzing) {
        onAnalyze();
      }
    } else if (event.key === 'Escape' && hasText && !isAnalyzing) {
      event.preventDefault();
      onClear();
    }
  };

  return (
    <div className="rounded-3xl border border-purple-200/70 bg-white p-4 sm:p-6 shadow-[0_20px_50px_-20px_rgba(124,58,237,0.2)]">
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        {/* Detected platform status line */}
        {detectedPlatform && detectedName && (
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#7C3AED]">
              <PlatformIcon platform={detectedPlatform} className="h-4 w-4 shrink-0" />
              <span>
                {t.input.detectedPrefix}: {detectedName}
              </span>
            </div>

            {!isAnalyzing && (
              <button
                type="button"
                onClick={onClear}
                className="text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 cursor-pointer"
              >
                {t.input.clear}
              </button>
            )}
          </div>
        )}

        {/* Rounded URL Input + Right Paste Button */}
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-[#F8F9FC] p-1.5 transition-all focus-within:border-[#7C3AED] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#7C3AED]/10">
          <label htmlFor="video-url-input" className="sr-only">
            {t.input.label}
          </label>

          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs border border-slate-100">
            {detectedPlatform ? (
              <PlatformIcon platform={detectedPlatform} className="h-5 w-5" />
            ) : (
              <Link2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
            )}
          </div>

          <input
            id="video-url-input"
            type="url"
            inputMode="url"
            enterKeyHint="go"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={placeholderOverride || t.input.placeholder}
            disabled={isAnalyzing}
            aria-invalid={Boolean(errorMessage)}
            aria-describedby={errorMessage ? 'url-error-message' : 'url-helper-hint'}
            className="min-h-[44px] min-w-0 flex-1 bg-transparent px-1 text-sm sm:text-base text-slate-900 placeholder-slate-400 focus:outline-none disabled:opacity-60"
          />

          {hasText && !isAnalyzing && (
            <button
              type="button"
              onClick={onClear}
              aria-label={t.input.clear}
              title={t.input.clear}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onPaste}
            disabled={isAnalyzing}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 sm:px-4 text-xs sm:text-sm font-semibold text-slate-700 shadow-xs transition-all hover:border-purple-200 hover:bg-purple-50 hover:text-[#7C3AED] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] disabled:opacity-50 cursor-pointer"
          >
            <ClipboardPaste className="h-4 w-4 text-[#7C3AED]" aria-hidden="true" />
            <span>{t.input.paste}</span>
          </button>
        </div>

        {/* Full-Width Pink/Purple Gradient Download Button */}
        <button
          type="submit"
          disabled={isAnalyzing || !hasText}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-6 py-3.5 text-base font-bold text-white shadow-lg shadow-[#9333EA]/25 transition-all hover:brightness-105 hover:shadow-xl hover:shadow-[#9333EA]/30 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] focus-visible:ring-offset-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>{t.input.processing}</span>
            </>
          ) : (
            <>
              <Download className="h-5 w-5" aria-hidden="true" />
              <span>{t.input.downloadBtn}</span>
            </>
          )}
        </button>

        {/* Inline Error or Helper Feedback */}
        {errorMessage ? (
          <div
            id="url-error-message"
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <p className="leading-relaxed">{errorMessage}</p>
          </div>
        ) : clipboardHint ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p className="leading-relaxed">{clipboardHint}</p>
          </div>
        ) : (
          <p id="url-helper-hint" className="text-center text-xs leading-relaxed text-slate-500">
            {t.input.waitingHint}
          </p>
        )}
      </form>
    </div>
  );
}
