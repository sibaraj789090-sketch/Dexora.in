import { Languages } from 'lucide-react';
import type { Language } from '../types/video';
import type { TranslationStrings } from '../i18n/translations';
import {
  CORE_TOOL_PAGES,
  INFO_PAGES,
  type PageRoutePath,
} from '../seo/pages';
import { BrandMark } from './PlatformIcons';

interface FooterProps {
  t: TranslationStrings;
  lang: Language;
  currentPath?: PageRoutePath;
  onNavigate?: (path: PageRoutePath, hash?: string) => void;
  onToggleLanguage: () => void;
  onOpenCookieSettings?: () => void;
}

export function Footer({
  t,
  lang,
  currentPath = '/',
  onNavigate,
  onToggleLanguage,
  onOpenCookieSettings,
}: FooterProps) {
  const handleRouteLink = (
    event: React.MouseEvent<HTMLAnchorElement>,
    path: PageRoutePath,
    hash?: string
  ) => {
    if (
      !onNavigate ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(path, hash);
  };

  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-12 sm:px-6">
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2.5">
            <a
              href="/"
              onClick={(e) => handleRouteLink(e, '/')}
              className="inline-flex items-center gap-2.5 text-base font-extrabold tracking-tight text-slate-900"
            >
              <BrandMark className="h-8 w-8 shrink-0" />
              <span className="font-display">{t.brand}</span>
            </a>
            <p className="max-w-md text-sm text-slate-600">{t.footer.tagline}</p>
            <p className="max-w-md text-xs text-slate-500">
              {lang === 'en'
                ? 'Independent browser utility. Not affiliated with YouTube, Google, Instagram, Facebook, or Meta.'
                : 'स्वतंत्र वेब टूल। YouTube, Google, Instagram, Facebook या Meta से संबद्ध नहीं।'}
            </p>
          </div>

          <div className="space-y-3.5 md:text-right">
            {/* Required Policy & Information Pages */}
            <nav
              aria-label="Company and legal policies"
              className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium text-slate-600 md:justify-end"
            >
              {INFO_PAGES.map((page) => (
                <a
                  key={page.path}
                  href={page.path}
                  onClick={(e) => handleRouteLink(e, page.path)}
                  aria-current={currentPath === page.path ? 'page' : undefined}
                  className={`transition-colors hover:text-[#7C3AED] ${
                    currentPath === page.path ? 'font-semibold text-[#7C3AED]' : ''
                  }`}
                >
                  {page.shortNavLabel}
                </a>
              ))}
              {onOpenCookieSettings && (
                <button
                  type="button"
                  onClick={onOpenCookieSettings}
                  className="transition-colors hover:text-[#7C3AED] cursor-pointer"
                >
                  {lang === 'en' ? 'Cookie Settings' : 'कुकी सेटिंग्स'}
                </button>
              )}
            </nav>

            {/* Platform Downloader Pages */}
            <nav
              aria-label="Platform downloaders"
              className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-500 md:justify-end"
            >
              {CORE_TOOL_PAGES.map((page) => (
                <a
                  key={page.path}
                  href={page.path}
                  onClick={(e) => handleRouteLink(e, page.path)}
                  aria-current={currentPath === page.path ? 'page' : undefined}
                  className={`transition-colors hover:text-[#7C3AED] ${
                    currentPath === page.path ? 'text-[#7C3AED]' : ''
                  }`}
                >
                  {page.breadcrumbLabel}
                </a>
              ))}
            </nav>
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

