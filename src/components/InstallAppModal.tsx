import { useEffect } from 'react';
import { CheckCircle2, Download, Laptop, Smartphone, X } from 'lucide-react';
import type { TranslationStrings } from '../i18n/translations';
import { BrandMark } from './PlatformIcons';

interface InstallAppModalProps {
  t: TranslationStrings;
  isOpen: boolean;
  canPromptInstall: boolean;
  isInstalled: boolean;
  onTriggerNativeInstall: () => void;
  onClose: () => void;
}

export function InstallAppModal({
  t,
  isOpen,
  canPromptInstall,
  isInstalled,
  onTriggerNativeInstall,
  onClose,
}: InstallAppModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
      />

      <div className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-6 shadow-2xl border border-slate-200/80">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10 shrink-0" />
            <div>
              <h2 id="install-modal-title" className="text-lg font-bold text-slate-900">
                {t.installModal.title}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
                {t.installModal.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.installModal.close}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          {isInstalled ? (
            <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{t.installModal.installed}</span>
            </div>
          ) : canPromptInstall ? (
            <button
              type="button"
              onClick={onTriggerNativeInstall}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#9333EA]/25 transition-all hover:brightness-110 active:scale-[0.98] cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t.installModal.installNow}</span>
            </button>
          ) : null}

          <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-xs sm:text-sm text-slate-700">
            <div className="flex items-start gap-2.5">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#7C3AED]" aria-hidden="true" />
              <p className="leading-relaxed">{t.installModal.androidSteps}</p>
            </div>
            <div className="flex items-start gap-2.5">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#EC4899]" aria-hidden="true" />
              <p className="leading-relaxed">{t.installModal.iosSteps}</p>
            </div>
            <div className="flex items-start gap-2.5">
              <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
              <p className="leading-relaxed">{t.installModal.desktopSteps}</p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
        >
          {t.installModal.close}
        </button>
      </div>
    </div>
  );
}
