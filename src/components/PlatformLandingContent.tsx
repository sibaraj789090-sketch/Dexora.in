import { useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, Link2, ShieldCheck } from 'lucide-react';
import type { Language, SupportedPlatform } from '../types/video';
import {
  PLATFORM_LANDING_CONTENT,
  PLATFORM_TO_PATH,
  SEO_PAGES,
  type PageRoutePath,
} from '../seo/pages';
import { AdSlot } from './AdSlot';
import { BrandMark, PlatformIcon } from './PlatformIcons';

interface PlatformLandingContentProps {
  platform: SupportedPlatform;
  lang: Language;
  onNavigate: (path: PageRoutePath) => void;
}

const OTHER_PLATFORMS: Record<SupportedPlatform, SupportedPlatform[]> = {
  youtube: ['instagram', 'facebook'],
  instagram: ['youtube', 'facebook'],
  facebook: ['youtube', 'instagram'],
};

const PLATFORM_ACCENT: Record<SupportedPlatform, string> = {
  youtube: 'bg-rose-50 border-rose-100',
  instagram: 'bg-fuchsia-50 border-fuchsia-100',
  facebook: 'bg-blue-50 border-blue-100',
};

export function PlatformLandingContent({
  platform,
  lang,
  onNavigate,
}: PlatformLandingContentProps) {
  const content = PLATFORM_LANDING_CONTENT[platform][lang];
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const relatedPlatforms = OTHER_PLATFORMS[platform];

  const handleLinkClick = (event: React.MouseEvent<HTMLAnchorElement>, path: PageRoutePath) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="space-y-16 sm:space-y-20">
      {/* Overview & Real Capabilities */}
      <section aria-labelledby="platform-overview-heading" className="space-y-8">
        <div className="mx-auto max-w-3xl space-y-4 text-center">
          <h2
            id="platform-overview-heading"
            className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900"
          >
            {content.overviewHeading}
          </h2>
          <div className="space-y-3 text-sm sm:text-base leading-relaxed text-slate-600">
            {content.overviewParagraphs.map((paragraph, idx) => (
              <p key={idx}>{paragraph}</p>
            ))}
          </div>
        </div>

        <div className="space-y-5">
          <h3 className="text-center text-lg sm:text-xl font-bold text-slate-900">
            {content.capabilitiesHeading}
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
            {content.capabilities.map((cap) => (
              <div
                key={cap.title}
                className="flex items-start gap-3.5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)]"
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#7C3AED]">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-base font-bold text-slate-900">{cap.title}</h4>
                  <p className="text-sm leading-relaxed text-slate-600">{cap.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform-Specific Format & Technical Guide */}
      <section
        aria-labelledby="platform-format-guide-heading"
        className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)]"
      >
        <div className="space-y-2">
          <h2
            id="platform-format-guide-heading"
            className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900"
          >
            {content.formatGuideHeading}
          </h2>
          <p className="text-sm sm:text-base leading-relaxed text-slate-600">
            {content.formatGuideIntro}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {content.formatGuideItems.map((item) => (
            <article
              key={item.label}
              className="space-y-2 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-5"
            >
              <h3 className="text-sm sm:text-base font-bold text-slate-900">{item.label}</h3>
              <p className="text-sm leading-relaxed text-slate-600">{item.detail}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Dormant Ad Placement (strictly below fold & away from interactive controls; hidden before approval) */}
      <AdSlot placement="editorial-mid" />

      {/* Step-by-Step Instructions */}
      <section id="how-it-works" className="scroll-mt-24 space-y-8">
        <div className="mx-auto max-w-2xl space-y-2.5 text-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            {content.stepsHeading}
          </h2>
          <p className="text-sm sm:text-base leading-relaxed text-slate-600">
            {content.stepsSubtitle}
          </p>
        </div>

        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {content.steps.map((step) => (
            <li
              key={step.number}
              className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)]"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F4EBFF] to-[#FCE7F3] font-mono text-sm font-extrabold text-[#7C3AED]">
                {step.number}
              </span>
              <h3 className="text-base font-bold text-slate-900">{step.title}</h3>
              <p className="text-sm leading-relaxed text-slate-600">{step.description}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Supported Link Formats */}
      <section
        aria-labelledby="supported-links-heading"
        className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)]"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${PLATFORM_ACCENT[platform]}`}
            >
              <Link2 className="h-5 w-5 text-[#7C3AED]" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="supported-links-heading"
                className="text-lg sm:text-xl font-bold text-slate-900"
              >
                {content.supportedLinksHeading}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">{content.supportedLinksNote}</p>
            </div>
          </div>

          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {content.supportedLinkExamples.map((example) => (
              <li
                key={example}
                className="truncate rounded-2xl border border-slate-200/80 bg-[#F8F9FC] px-4 py-3 font-mono text-xs sm:text-sm text-slate-700"
              >
                {example}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Platform-Specific FAQs */}
      <section id="faq" aria-labelledby="platform-faq-heading" className="scroll-mt-24 space-y-8">
        <div className="mx-auto max-w-2xl space-y-2.5 text-center">
          <h2
            id="platform-faq-heading"
            className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900"
          >
            {content.faqHeading}
          </h2>
          <p className="text-sm sm:text-base leading-relaxed text-slate-600">
            {content.faqSubtitle}
          </p>
        </div>

        <div className="mx-auto max-w-3xl space-y-3">
          {content.faqs.map((faq, index) => {
            const isOpen = openFaq === index;
            const buttonId = `${platform}-faq-trigger-${index}`;
            const panelId = `${platform}-faq-panel-${index}`;
            return (
              <div
                key={faq.question}
                className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_24px_-18px_rgba(99,102,241,0.14)]"
              >
                <h3 className="m-0">
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : index)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm sm:text-base font-bold text-slate-900 transition-colors hover:text-[#7C3AED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7C3AED] cursor-pointer"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-slate-400 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#7C3AED]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                  className="border-t border-slate-100 px-5 pb-5 pt-3.5 text-sm leading-relaxed text-slate-600"
                >
                  {faq.answer}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Compliance Notice */}
      <section
        aria-labelledby="authorized-notice-heading"
        className="mx-auto max-w-3xl rounded-3xl border border-purple-200/70 bg-gradient-to-r from-purple-50/70 via-white to-pink-50/60 p-6"
      >
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#7C3AED] shadow-xs border border-purple-100">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 id="authorized-notice-heading" className="text-base font-bold text-slate-900">
              {content.noticeHeading}
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">{content.noticeBody}</p>
            <p className="text-xs leading-relaxed text-slate-500">
              {lang === 'en'
                ? 'Daxora is an independent web utility and is not affiliated with, endorsed by, or sponsored by YouTube, Google, Instagram, Facebook, or Meta.'
                : 'Daxora एक स्वतंत्र वेब टूल है और YouTube, Google, Instagram, Facebook या Meta से संबद्ध नहीं है।'}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs font-semibold">
              <a
                href="/dmca"
                onClick={(e) => handleLinkClick(e, '/dmca')}
                className="text-[#7C3AED] hover:underline"
              >
                {lang === 'en' ? 'Copyright & DMCA Policy' : 'कॉपीराइट और DMCA नीति'}
              </a>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <a
                href="/terms-and-conditions"
                onClick={(e) => handleLinkClick(e, '/terms-and-conditions')}
                className="text-[#7C3AED] hover:underline"
              >
                {lang === 'en' ? 'Terms and Conditions' : 'नियम और शर्तें'}
              </a>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <a
                href="/disclaimer"
                onClick={(e) => handleLinkClick(e, '/disclaimer')}
                className="text-[#7C3AED] hover:underline"
              >
                {lang === 'en' ? 'Disclaimer' : 'अस्वीकरण'}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Internal Links to Homepage & Other Downloaders */}
      <section aria-labelledby="related-downloaders-heading" className="space-y-6">
        <div className="mx-auto max-w-2xl space-y-2 text-center">
          <h2
            id="related-downloaders-heading"
            className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900"
          >
            {content.relatedHeading}
          </h2>
          <p className="text-sm sm:text-base text-slate-600">{content.relatedSubtitle}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Homepage Card */}
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="group flex flex-col justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-[0_18px_36px_-18px_rgba(124,58,237,0.2)]"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <BrandMark className="h-10 w-10 shrink-0" />
                <h3 className="text-base font-bold text-slate-900 group-hover:text-[#7C3AED]">
                  {content.homeLinkLabel}
                </h3>
              </div>
              <p className="text-sm leading-relaxed text-slate-600">
                {content.homeLinkDescription}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7C3AED]">
              <span>{content.homeLinkCta}</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
          </a>

          {/* Other Two Platform Downloader Pages */}
          {relatedPlatforms.map((other) => {
            const otherPath = PLATFORM_TO_PATH[other];
            const otherSeo = SEO_PAGES.find((p) => p.path === otherPath)!;
            const otherLocalized = PLATFORM_LANDING_CONTENT[other][lang];
            return (
              <a
                key={other}
                href={otherPath}
                onClick={(e) => handleLinkClick(e, otherPath)}
                className="group flex flex-col justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-[0_18px_36px_-18px_rgba(124,58,237,0.2)]"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${PLATFORM_ACCENT[other]}`}
                    >
                      <PlatformIcon platform={other} className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-[#7C3AED]">
                      {otherLocalized.h1}
                    </h3>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-600">
                    {otherLocalized.subtitle}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7C3AED]">
                  <span>{otherSeo.shortNavLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </a>
            );
          })}
        </div>
      </section>
    </div>
  );
}
