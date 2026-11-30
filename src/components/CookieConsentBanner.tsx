import { useEffect, useState } from 'react';
import { Cookie, Settings2, ShieldCheck, X } from 'lucide-react';
import { ADSENSE_CLIENT_ID, type PageRoutePath } from '../seo/pages';
import type { Language } from '../types/video';

export interface PrivacyConsentState {
  essential: true;
  advertising: boolean;
  updatedAt: string;
}

const CONSENT_STORAGE_KEY = 'daxora_privacy_consent_v1';

export function readStoredConsent(): PrivacyConsentState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PrivacyConsentState>;
    if (typeof parsed.advertising === 'boolean' && typeof parsed.updatedAt === 'string') {
      return {
        essential: true,
        advertising: parsed.advertising,
        updatedAt: parsed.updatedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredConsent(advertising: boolean): PrivacyConsentState {
  const next: PrivacyConsentState = {
    essential: true,
    advertising,
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode failures cleanly
  }
  return next;
}

interface CookieConsentBannerProps {
  lang: Language;
  settingsOpen: boolean;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onNavigate: (path: PageRoutePath) => void;
}

export function CookieConsentBanner({
  lang,
  settingsOpen,
  onOpenSettings,
  onCloseSettings,
  onNavigate,
}: CookieConsentBannerProps) {
  const [consent, setConsent] = useState<PrivacyConsentState | null>(() => readStoredConsent());
  const [adPreference, setAdPreference] = useState<boolean>(() => consent?.advertising ?? false);

  useEffect(() => {
    if (settingsOpen) {
      setAdPreference(consent?.advertising ?? false);
    }
  }, [settingsOpen, consent]);

  useEffect(() => {
    if (!settingsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseSettings();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settingsOpen, onCloseSettings]);

  const handleSave = (allowAdvertising: boolean) => {
    const saved = saveStoredConsent(allowAdvertising);
    setConsent(saved);
    setAdPreference(saved.advertising);
    onCloseSettings();
  };

  const handlePrivacyLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
    onCloseSettings();
    onNavigate('/privacy-policy');
  };

  const adsActive = Boolean(ADSENSE_CLIENT_ID);

  return (
    <>
      {/* Non-intrusive Bottom Consent Bar (only shown until a preference is saved) */}
      {!consent && !settingsOpen && (
        <aside
          aria-label={lang === 'en' ? 'Cookie and privacy notice' : 'कुकी और गोपनीयता सूचना'}
          className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-4xl rounded-2xl border border-slate-200/90 bg-white/95 p-4 shadow-xl shadow-slate-900/10 backdrop-blur-md sm:inset-x-6 sm:p-5"
        >
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-[#7C3AED]">
                <Cookie className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-1 text-xs sm:text-sm text-slate-600">
                <p className="font-bold text-slate-900">
                  {lang === 'en' ? 'Your Privacy Choices on Daxora' : 'Daxora पर आपकी गोपनीयता पसंद'}
                </p>
                <p className="leading-relaxed">
                  {lang === 'en'
                    ? 'Daxora uses essential browser storage only to remember your privacy preference. No analytics or ad cookies are currently active. Read our '
                    : 'Daxora केवल आपकी गोपनीयता प्राथमिकता याद रखने के लिए आवश्यक ब्राउज़र स्टोरेज का उपयोग करता है। वर्तमान में कोई ट्रैकिंग या विज्ञापन कुकी सक्रिय नहीं है। पढ़ें: '}
                  <a
                    href="/privacy-policy"
                    onClick={handlePrivacyLink}
                    className="font-semibold text-[#7C3AED] underline-offset-2 hover:underline"
                  >
                    {lang === 'en' ? 'Privacy Policy' : 'गोपनीयता नीति'}
                  </a>
                  .
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <button
                type="button"
                onClick={() => handleSave(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-[#7C3AED] cursor-pointer"
              >
                {lang === 'en' ? 'Essential Only' : 'केवल आवश्यक'}
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50 hover:text-[#7C3AED] cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{lang === 'en' ? 'Manage' : 'प्रबंधित करें'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="min-h-[40px] rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] cursor-pointer"
              >
                {lang === 'en' ? 'Accept Preferences' : 'स्वीकार करें'}
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Privacy & Cookie Preferences Dialog */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-settings-title"
          className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <div
            onClick={onCloseSettings}
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
          />

          <div className="relative w-full max-w-lg rounded-t-3xl border border-slate-200/80 bg-white p-6 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-purple-50 text-[#7C3AED]">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="cookie-settings-title" className="text-lg font-bold text-slate-900">
                    {lang === 'en' ? 'Privacy & Cookie Settings' : 'गोपनीयता और कुकी सेटिंग्स'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {lang === 'en'
                      ? 'Control optional browser storage and future advertising cookies.'
                      : 'वैकल्पिक ब्राउज़र स्टोरेज और भविष्य की विज्ञापन कुकीज़ नियंत्रित करें।'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onCloseSettings}
                aria-label={lang === 'en' ? 'Close privacy settings' : 'सेटिंग्स बंद करें'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {/* Essential Storage */}
              <div className="rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-slate-900">
                    {lang === 'en' ? 'Essential Storage' : 'आवश्यक स्टोरेज'}
                  </span>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                    {lang === 'en' ? 'Always Active' : 'हमेशा सक्रिय'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {lang === 'en'
                    ? 'Stores your privacy choice locally in your browser so this banner does not reappear on every page load. Does not track you across websites.'
                    : 'आपकी गोपनीयता पसंद को आपके ब्राउज़र में स्थानीय रूप से सेव रखता है। यह आपको अन्य वेबसाइटों पर ट्रैक नहीं करता।'}
                </p>
              </div>

              {/* Optional Advertising Cookies */}
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-sm font-bold text-slate-900">
                      {lang === 'en' ? 'Advertising Cookies (Optional)' : 'विज्ञापन कुकीज़ (वैकल्पिक)'}
                    </span>
                    {!adsActive && (
                      <p className="text-[11px] font-medium text-slate-500">
                        {lang === 'en'
                          ? 'Currently inactive — no ads are running on Daxora yet.'
                          : 'वर्तमान में निष्क्रिय — Daxora पर अभी कोई विज्ञापन नहीं चल रहे हैं।'}
                      </p>
                    )}
                  </div>
                  <label className="relative inline-flex cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={adPreference}
                      onChange={(e) => setAdPreference(e.target.checked)}
                      aria-label={
                        lang === 'en'
                          ? 'Allow optional advertising cookies when ads are enabled'
                          : 'विज्ञापन सक्रिय होने पर वैकल्पिक विज्ञापन कुकीज़ की अनुमति दें'
                      }
                      className="peer sr-only"
                    />
                    <span className="h-6 w-11 rounded-full bg-slate-200 transition-colors peer-checked:bg-[#7C3AED] peer-focus-visible:ring-2 peer-focus-visible:ring-[#7C3AED] peer-focus-visible:ring-offset-2 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-xs after:transition-transform peer-checked:after:translate-x-5" />
                  </label>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {lang === 'en'
                    ? 'Applies only if Google AdSense is later approved and activated. Choosing Essential Only keeps optional advertising cookies off.'
                    : 'यह केवल तभी लागू होगा जब भविष्य में Google AdSense स्वीकृत होकर सक्रिय हो।'}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <a
                href="/privacy-policy"
                onClick={handlePrivacyLink}
                className="text-xs font-semibold text-[#7C3AED] hover:underline"
              >
                {lang === 'en' ? 'Read full Privacy Policy' : 'पूरी गोपनीयता नीति पढ़ें'}
              </a>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:flex-initial cursor-pointer"
                >
                  {lang === 'en' ? 'Essential Only' : 'केवल आवश्यक'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(adPreference)}
                  className="min-h-[42px] flex-1 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] sm:flex-initial cursor-pointer"
                >
                  {lang === 'en' ? 'Save Preferences' : 'सेव करें'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
