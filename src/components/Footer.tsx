import { Languages } from 'lucide-react';
import type { Language } from '../types/video';
import type { TranslationStrings } from '../i18n/translations';
import { BrandMark } from './PlatformIcons';

interface FooterProps {
  t: TranslationStrings;
  lang: Language;
  onToggleLanguage: () => void;
}

export function Footer({ t, lang, onToggleLanguage }: FooterProps) {
  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-12 sm:px-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2.5">
            <a
              href="#downloader"
              className="inline-flex items-center gap-2.5 text-base font-extrabold tracking-tight text-slate-900"
            >
              <BrandMark className="h-8 w-8 shrink-0" />
              <span className="font-display">{t.brand}</span>
            </a>
            <p className="max-w-md text-sm text-slate-600">{t.footer.tagline}</p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="transition-colors hover:text-[#7C3AED]">
              {t.nav.howItWorks}
            </a>
            <a href="#features" className="transition-colors hover:text-[#7C3AED]">
              {t.nav.features}
            </a>
            <a href="#platforms" className="transition-colors hover:text-[#7C3AED]">
              {t.nav.platforms}
            </a>
            <a href="#faq" className="transition-colors hover:text-[#7C3AED]">
              {t.nav.faq}
            </a>
            <a href="#legal" className="transition-colors hover:text-[#7C3AED]">
              {t.nav.legal}
            </a>
            <a href="#contact" className="transition-colors hover:text-[#7C3AED]">
              {t.nav.contact}
            </a>
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-slate-100 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">{t.footer.copyrightLine}</p>

          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label={
              lang === 'en'
                ? 'Switch interface language to Hindi'
                : 'Switch interface language to English'
            }
            className="inline-flex min-h-[38px] w-fit items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-[#7C3AED] cursor-pointer"
          >
            <Languages className="h-3.5 w-3.5 text-[#7C3AED]" aria-hidden="true" />
            <span>{t.langToggleLabel}</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
