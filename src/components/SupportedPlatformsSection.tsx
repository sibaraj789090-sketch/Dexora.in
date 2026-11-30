import { ArrowRight } from 'lucide-react';
import type { SupportedPlatform } from '../types/video';
import type { TranslationStrings } from '../i18n/translations';
import { PLATFORM_TO_PATH, SEO_PAGES, type PageRoutePath } from '../seo/pages';
import { PlatformIcon } from './PlatformIcons';

interface SupportedPlatformsSectionProps {
  t: TranslationStrings;
  onNavigate?: (path: PageRoutePath) => void;
}

const PLATFORM_ORDER: SupportedPlatform[] = ['youtube', 'instagram', 'facebook'];

const PLATFORM_TINT: Record<SupportedPlatform, string> = {
  youtube: 'bg-rose-50 border-rose-100',
  instagram: 'bg-fuchsia-50 border-fuchsia-100',
  facebook: 'bg-blue-50 border-blue-100',
};

export function SupportedPlatformsSection({ t, onNavigate }: SupportedPlatformsSectionProps) {
  return (
    <section id="platforms" className="scroll-mt-24 space-y-8">
      <div className="mx-auto max-w-2xl space-y-2.5 text-center">
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          {t.platforms.sectionTitle}
        </h2>
        <p className="text-sm sm:text-base leading-relaxed text-slate-600">
          {t.platforms.sectionSubtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3">
        {PLATFORM_ORDER.map((platform) => {
          const item = t.platforms.items[platform];
          const path = PLATFORM_TO_PATH[platform];
          const pageMeta = SEO_PAGES.find((p) => p.path === path)!;
          return (
            <div
              key={platform}
              className="flex flex-col justify-between gap-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-[0_18px_36px_-18px_rgba(124,58,237,0.2)]"
            >
              <div className="space-y-4">
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${PLATFORM_TINT[platform]}`}
                  >
                    <PlatformIcon platform={platform} className="h-6 w-6" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">{item.name}</h3>
                </div>

                <p className="text-sm leading-relaxed text-slate-600">{item.detail}</p>
              </div>

              <div className="space-y-2.5 border-t border-slate-100 pt-3.5">
                <p className="truncate font-mono text-xs text-slate-500">{item.example}</p>
                <a
                  href={path}
                  onClick={(event) => {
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
                    onNavigate(path);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7C3AED] transition-colors hover:text-[#5B21B6]"
                >
                  <span>Open {pageMeta.breadcrumbLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
