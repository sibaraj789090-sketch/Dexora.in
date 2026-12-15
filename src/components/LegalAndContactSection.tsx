import { useState } from 'react';
import {
  ArrowRight,
  FileText,
  Mail,
  Scale,
  Shield,
} from 'lucide-react';
import type { TranslationStrings } from '../i18n/translations';
import { CONTACT_EMAIL, DMCA_EMAIL, type PageRoutePath } from '../seo/pages';
import type { Language } from '../types/video';

interface LegalAndContactSectionProps {
  t: TranslationStrings;
  lang: Language;
  onNavigate?: (path: PageRoutePath) => void;
  contactEmailOverride?: string;
}

type LegalTab = 'privacy' | 'terms' | 'copyright';

export function LegalAndContactSection({
  t,
  lang,
  onNavigate,
  contactEmailOverride,
}: LegalAndContactSectionProps) {
  const [activeTab, setActiveTab] = useState<LegalTab>('privacy');
  const activeContent = t.legal[activeTab];
  const resolvedContactEmail = (contactEmailOverride || '').trim() || CONTACT_EMAIL;
  const resolvedDmcaEmail = DMCA_EMAIL || resolvedContactEmail;

  const handleLink = (
    event: React.MouseEvent<HTMLAnchorElement>,
    path: PageRoutePath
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
    onNavigate(path);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
      {/* Privacy Policy, Terms of Use & Copyright Notice */}
      <section
        id="legal"
        className="scroll-mt-24 flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_12px_32px_-18px_rgba(99,102,241,0.14)] lg:col-span-7"
      >
        <div className="space-y-6">
          <div className="space-y-4">
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              {t.legal.sectionTitle}
            </h2>

            {/* Interactive Policy Switcher Tabs */}
            <div
              role="tablist"
              aria-label={t.legal.sectionTitle}
              className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/80 p-1.5"
            >
              {(
                [
                  { id: 'privacy', label: t.legal.tabs.privacy, Icon: Shield },
                  { id: 'terms', label: t.legal.tabs.terms, Icon: FileText },
                  { id: 'copyright', label: t.legal.tabs.copyright, Icon: Scale },
                ] as const
              ).map(({ id, label, Icon }) => {
                const isSelected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(id)}
                    className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white text-[#7C3AED] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-base font-bold text-slate-900">{activeContent.heading}</h3>
            <ul className="space-y-3 text-sm leading-relaxed text-slate-600">
              {activeContent.points.map((point, i) => (
                <li key={point} className="flex items-start gap-3">
                  <span className="mt-0.5 font-mono text-xs font-bold text-[#7C3AED]">
                    0{i + 1}.
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-xs font-semibold text-slate-600">
          <a
            href="/privacy-policy"
            onClick={(e) => handleLink(e, '/privacy-policy')}
            className="text-[#7C3AED] hover:underline"
          >
            {lang === 'en' ? 'Full Privacy Policy' : 'पूरी गोपनीयता नीति'}
          </a>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <a
            href="/terms-and-conditions"
            onClick={(e) => handleLink(e, '/terms-and-conditions')}
            className="text-[#7C3AED] hover:underline"
          >
            {lang === 'en' ? 'Terms & Conditions' : 'नियम और शर्तें'}
          </a>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <a
            href="/dmca"
            onClick={(e) => handleLink(e, '/dmca')}
            className="text-[#7C3AED] hover:underline"
          >
            {lang === 'en' ? 'Copyright & DMCA' : 'कॉपीराइट व DMCA'}
          </a>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <a
            href="/disclaimer"
            onClick={(e) => handleLink(e, '/disclaimer')}
            className="text-[#7C3AED] hover:underline"
          >
            {lang === 'en' ? 'Disclaimer' : 'अस्वीकरण'}
          </a>
        </div>
      </section>

      {/* Support, Privacy & Copyright Contact Card (No fake form submission) */}
      <section
        id="contact"
        className="scroll-mt-24 flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_12px_32px_-18px_rgba(99,102,241,0.14)] lg:col-span-5"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              {t.contact.sectionTitle}
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              {t.contact.sectionSubtitle}
            </p>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-4 text-sm text-slate-600">
            <p className="font-semibold text-slate-900">
              {lang === 'en'
                ? 'Supported Inquiry Channels'
                : 'उपलब्ध संपर्क विषय'}
            </p>
            <ul className="space-y-1.5 text-xs sm:text-sm leading-relaxed">
              <li>
                {lang === 'en'
                  ? '• Technical support and broken public link reports'
                  : '• तकनीकी सहायता और पब्लिक लिंक से जुड़ी समस्याएँ'}
              </li>
              <li>
                {lang === 'en'
                  ? '• Privacy, log retention, and cookie preference questions'
                  : '• गोपनीयता, लॉग और कुकी प्राथमिकताओं से जुड़े सवाल'}
              </li>
              <li>
                {lang === 'en'
                  ? '• Copyright and DMCA removal or URL-blocking requests'
                  : '• कॉपीराइट और DMCA रिपोर्टिंग अनुरोध'}
              </li>
            </ul>
          </div>

          {resolvedContactEmail ? (
            <div className="space-y-3">
              <a
                href={`mailto:${resolvedContactEmail}?subject=${encodeURIComponent('[Daxora] Inquiry')}`}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#2563EB] px-5 py-3 text-sm font-bold text-white shadow-md shadow-indigo-500/20 transition-all hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] focus-visible:ring-offset-2"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>{resolvedContactEmail}</span>
              </a>
              {resolvedDmcaEmail && resolvedDmcaEmail !== resolvedContactEmail && (
                <p className="text-center text-xs text-slate-500">
                  {lang === 'en' ? 'Copyright / DMCA:' : 'कॉपीराइट / DMCA:'}{' '}
                  <a
                    href={`mailto:${resolvedDmcaEmail}`}
                    className="font-semibold text-slate-700 hover:text-[#7C3AED] hover:underline"
                  >
                    {resolvedDmcaEmail}
                  </a>
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-600">
              <div className="flex items-start gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#7C3AED]" aria-hidden="true" />
                <span>{t.contact.emailPendingNotice}</span>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs font-semibold">
          <a
            href="/contact"
            onClick={(e) => handleLink(e, '/contact')}
            className="inline-flex items-center gap-1.5 text-[#7C3AED] hover:underline"
          >
            <span>{lang === 'en' ? 'Open Contact Page' : 'संपर्क पेज खोलें'}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>

          <a
            href="/about"
            onClick={(e) => handleLink(e, '/about')}
            className="text-slate-600 transition-colors hover:text-[#7C3AED]"
          >
            {lang === 'en' ? 'About Daxora' : 'Daxora के बारे में'}
          </a>
        </div>
      </section>
    </div>
  );
}

