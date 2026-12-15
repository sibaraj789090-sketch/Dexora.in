import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  FileCheck2,
  Mail,
  MapPin,
  Scale,
  Settings2,
  Shield,
} from 'lucide-react';
import { INFO_PAGE_CONTENT } from '../seo/infoPages';
import {
  BUSINESS_LOCATION,
  CONTACT_EMAIL,
  CORE_TOOL_PAGES,
  DMCA_EMAIL,
  INFO_PAGES,
  OPERATOR_NAME,
  type InfoRoutePath,
  type PageRoutePath,
} from '../seo/pages';
import type { Language } from '../types/video';

interface InfoPageViewProps {
  path: InfoRoutePath;
  lang: Language;
  onNavigate: (path: PageRoutePath) => void;
  onOpenCookieSettings: () => void;
  contactEmailOverride?: string;
  ownerNameOverride?: string;
}

const CONTACT_TOPICS = {
  en: [
    'Technical Support / Broken Public Link',
    'Privacy & Data Request',
    'Copyright / DMCA Notice',
    'General Inquiry',
  ],
  hi: [
    'तकनीकी सहायता / पब्लिक लिंक समस्या',
    'गोपनीयता और डेटा अनुरोध',
    'कॉपीराइट / DMCA सूचना',
    'सामान्य पूछताछ',
  ],
} as const;

export function InfoPageView({
  path,
  lang,
  onNavigate,
  onOpenCookieSettings,
  contactEmailOverride,
  ownerNameOverride,
}: InfoPageViewProps) {
  const content = INFO_PAGE_CONTENT[path][lang];
  const [selectedTopic, setSelectedTopic] = useState(0);

  const handleLinkClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    target: PageRoutePath
  ) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(target);
  };

  const otherInfoPages = INFO_PAGES.filter((page) => page.path !== path);
  const resolvedContactEmail = (contactEmailOverride || '').trim() || CONTACT_EMAIL;
  const resolvedDmcaEmail = DMCA_EMAIL || resolvedContactEmail;
  const activeEmail = path === '/dmca' ? resolvedDmcaEmail : resolvedContactEmail;
  const resolvedOperatorName = (ownerNameOverride || '').trim() || OPERATOR_NAME;
  const topics = CONTACT_TOPICS[lang];
  const mailtoSubject = encodeURIComponent(`[Daxora] ${topics[selectedTopic] || topics[0]}`);

  return (
    <div className="space-y-10 pb-20">
      {/* Page Hero */}
      <section className="relative overflow-x-clip bg-gradient-to-b from-[#F4EBFF] via-[#FDF2F8]/80 to-[#F8F9FC] pb-10 pt-10 sm:pb-14 sm:pt-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[280px] bg-[radial-gradient(ellipse_75%_65%_at_50%_-10%,rgba(147,51,234,0.14),rgba(236,72,153,0.08)_48%,transparent_80%)]"
        />

        <div className="relative mx-auto max-w-4xl space-y-4 px-4 text-center sm:px-6">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-500"
          >
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="transition-colors hover:text-[#7C3AED]"
            >
              Home
            </a>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-slate-800">
              {content.eyebrow}
            </span>
          </nav>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-[1.14]">
            {content.h1}
          </h1>

          <p className="mx-auto max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600">
            {content.lead}
          </p>

          <p className="text-xs font-medium text-slate-500">
            {content.lastUpdatedLabel}: {content.lastUpdatedDate}
          </p>
        </div>
      </section>

      {/* Main Editorial Content */}
      <div className="mx-auto max-w-4xl space-y-8 px-4 sm:px-6">
        <article className="space-y-8 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_12px_32px_-18px_rgba(99,102,241,0.14)] sm:p-8">
          {content.sections.map((section) => (
            <section key={section.heading} className="space-y-3">
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
                {section.heading}
              </h2>
              {section.paragraphs.map((paragraph, idx) => (
                <p key={idx} className="text-sm sm:text-base leading-relaxed text-slate-600">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="list-disc space-y-2 pl-5 text-sm sm:text-base leading-relaxed text-slate-600">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          {/* Interactive Cookie Preferences Trigger on Privacy Policy Page */}
          {path === '/privacy-policy' && (
            <div className="rounded-2xl border border-purple-200/80 bg-purple-50/50 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">
                    {lang === 'en'
                      ? 'Manage Your Cookie & Privacy Preferences'
                      : 'अपनी कुकी और गोपनीयता प्राथमिकताएँ प्रबंधित करें'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600">
                    {lang === 'en'
                      ? 'Update your browser consent preferences at any time.'
                      : 'आप किसी भी समय अपनी ब्राउज़र सहमति प्राथमिकता बदल सकते हैं।'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenCookieSettings}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] focus-visible:ring-offset-2 cursor-pointer"
                >
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {lang === 'en' ? 'Privacy & Cookie Settings' : 'कुकी सेटिंग्स'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Configurable Contact / DMCA Box (No fake emails, no fake form submission) */}
          {(path === '/contact' || path === '/dmca' || path === '/privacy-policy') && (
            <section
              aria-labelledby="official-contact-channel-heading"
              className="space-y-4 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-5 sm:p-6"
            >
              <div className="flex items-center gap-2.5">
                {path === '/dmca' ? (
                  <Scale className="h-5 w-5 text-[#7C3AED]" aria-hidden="true" />
                ) : path === '/privacy-policy' ? (
                  <Shield className="h-5 w-5 text-[#7C3AED]" aria-hidden="true" />
                ) : (
                  <Mail className="h-5 w-5 text-[#7C3AED]" aria-hidden="true" />
                )}
                <h2
                  id="official-contact-channel-heading"
                  className="text-base sm:text-lg font-bold text-slate-900"
                >
                  {path === '/dmca'
                    ? lang === 'en'
                      ? 'Copyright & DMCA Reporting Channel'
                      : 'कॉपीराइट और DMCA रिपोर्टिंग चैनल'
                    : lang === 'en'
                      ? 'Official Contact Channel'
                      : 'आधिकारिक संपर्क चैनल'}
                </h2>
              </div>

              {activeEmail ? (
                <div className="space-y-4">
                  <p className="text-sm leading-relaxed text-slate-600">
                    {lang === 'en'
                      ? 'Send inquiries directly via your email client to:'
                      : 'अपने ईमेल क्लाइंट से सीधे इस पते पर संपर्क करें:'}{' '}
                    <a
                      href={`mailto:${activeEmail}`}
                      className="font-semibold text-[#7C3AED] hover:underline"
                    >
                      {activeEmail}
                    </a>
                  </p>

                  {path === '/contact' && (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <label htmlFor="contact-topic-select" className="sr-only">
                        {lang === 'en' ? 'Select inquiry topic' : 'विषय चुनें'}
                      </label>
                      <select
                        id="contact-topic-select"
                        value={selectedTopic}
                        onChange={(e) => setSelectedTopic(Number(e.target.value))}
                        className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 focus:border-[#7C3AED] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                      >
                        {topics.map((topic, idx) => (
                          <option key={topic} value={idx}>
                            {topic}
                          </option>
                        ))}
                      </select>
                      <a
                        href={`mailto:${activeEmail}?subject=${mailtoSubject}`}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-105"
                      >
                        <Mail className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {lang === 'en' ? 'Compose Email' : 'ईमेल लिखें'}
                        </span>
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-slate-600">
                  {lang === 'en'
                    ? 'The site owner’s direct contact email is not yet configured in this deployment. Once configured, the verified contact address and direct email link will appear here automatically. We do not display placeholder addresses or accept unmonitored form submissions.'
                    : 'इस डिप्लॉयमेंट में वेबसाइट स्वामी का सीधा संपर्क ईमेल अभी कॉन्फ़िगर नहीं है। कॉन्फ़िगर होते ही सत्यापित ईमेल पता और लिंक यहाँ स्वतः दिखाई देंगे।'}
                </p>
              )}

              {(resolvedOperatorName || BUSINESS_LOCATION) && (
                <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-200/80 pt-3 text-xs sm:text-sm text-slate-600">
                  {resolvedOperatorName && (
                    <span className="inline-flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span>{resolvedOperatorName}</span>
                    </span>
                  )}
                  {BUSINESS_LOCATION && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span>{BUSINESS_LOCATION}</span>
                    </span>
                  )}
                </div>
              )}
            </section>
          )}
        </article>

        {/* Internal Links Navigation */}
        <section
          aria-labelledby="info-related-heading"
          className="space-y-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="info-related-heading" className="text-base sm:text-lg font-bold text-slate-900">
              {content.relatedHeading}
            </h2>
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#7C3AED] hover:text-[#5B21B6]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{lang === 'en' ? 'Back to Daxora Downloader' : 'मुख्य डाउनलोडर पर लौटें'}</span>
            </a>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {otherInfoPages.map((page) => (
              <a
                key={page.path}
                href={page.path}
                onClick={(e) => handleLinkClick(e, page.path)}
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50/50 hover:text-[#7C3AED]"
              >
                <span className="inline-flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 shrink-0 text-[#7C3AED]" aria-hidden="true" />
                  <span>{page.breadcrumbLabel}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs font-semibold text-slate-500">
            {CORE_TOOL_PAGES.map((toolPage) => (
              <a
                key={toolPage.path}
                href={toolPage.path}
                onClick={(e) => handleLinkClick(e, toolPage.path)}
                className="transition-colors hover:text-[#7C3AED]"
              >
                {toolPage.breadcrumbLabel}
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
