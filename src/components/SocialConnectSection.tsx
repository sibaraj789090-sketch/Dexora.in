import { ArrowUpRight, Globe, Mail } from 'lucide-react';
import type { PublicSocialLink, SocialPlatform } from '../types/site';
import type { Language } from '../types/video';
import { isSafeExternalUrl, normalizeExternalUrl } from '../services/siteApi';

export function SocialBrandIcon({
  platform,
  className = 'h-5 w-5',
}: {
  platform: SocialPlatform;
  className?: string;
}) {
  switch (platform) {
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
          <defs>
            <linearGradient id="connect-ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="50%" stopColor="#DD2A7B" />
              <stop offset="100%" stopColor="#8134AF" />
            </linearGradient>
          </defs>
          <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="url(#connect-ig-grad)" />
          <rect x="6.75" y="6.75" width="10.5" height="10.5" rx="3.25" stroke="white" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="2.6" stroke="white" strokeWidth="1.7" />
          <circle cx="15.8" cy="8.2" r="0.9" fill="white" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
          <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#FF0000" />
          <path d="M10 8.8L15.8 12L10 15.2V8.8Z" fill="white" />
        </svg>
      );
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
          <circle cx="12" cy="12" r="10.5" fill="#1877F2" />
          <path
            d="M13.3 19.5V12.8H15.55L15.9 10.2H13.3V8.55C13.3 7.8 13.52 7.28 14.62 7.28H16V4.95C15.76 4.92 14.95 4.85 14 4.85C12.02 4.85 10.67 6.06 10.67 8.28V10.2H8.45V12.8H10.67V19.5H13.3Z"
            fill="white"
          />
        </svg>
      );
    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
          <circle cx="12" cy="12" r="10.5" fill="#229ED9" />
          <path
            d="M17.35 7.45L15.32 17.02C15.17 17.69 14.77 17.85 14.2 17.54L11.12 15.27L9.63 16.7C9.47 16.86 9.33 17 9.02 17L9.24 13.86L14.96 8.7C15.21 8.48 14.9 8.35 14.58 8.57L7.52 13.02L4.47 12.07C3.81 11.86 3.8 11.41 4.61 11.09L16.53 6.5C17.08 6.3 17.56 6.63 17.35 7.45Z"
            fill="white"
          />
        </svg>
      );
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none">
          <circle cx="12" cy="12" r="10.5" fill="#25D366" />
          <path
            d="M16.95 14.43C16.7 14.3 15.46 13.7 15.23 13.61C15 13.53 14.84 13.49 14.67 13.74C14.5 13.99 14.03 14.55 13.88 14.72C13.73 14.89 13.59 14.91 13.34 14.78C13.09 14.65 12.28 14.39 11.33 13.54C10.59 12.88 10.09 12.06 9.94 11.81C9.8 11.56 9.93 11.42 10.05 11.3C10.17 11.18 10.31 11 10.43 10.85C10.56 10.7 10.6 10.59 10.68 10.42C10.76 10.25 10.72 10.11 10.66 9.98C10.6 9.85 10.1 8.62 9.89 8.12C9.69 7.64 9.48 7.7 9.33 7.69C9.18 7.69 9.02 7.68 8.85 7.68C8.68 7.68 8.41 7.74 8.18 7.99C7.95 8.24 7.31 8.84 7.31 10.07C7.31 11.3 8.2 12.49 8.33 12.66C8.45 12.83 10.09 15.35 12.6 16.43C13.2 16.69 13.66 16.84 14.03 16.96C14.63 17.15 15.17 17.12 15.61 17.06C16.09 16.99 17.09 16.45 17.3 15.86C17.51 15.27 17.51 14.77 17.45 14.66C17.39 14.55 17.2 14.55 16.95 14.43Z"
            fill="white"
          />
        </svg>
      );
    default:
      return (
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#4F46E5] text-white">
          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      );
  }
}

function platformHoverAccent(platform: SocialPlatform): string {
  switch (platform) {
    case 'instagram':
      return 'hover:border-pink-300/90 hover:shadow-pink-500/10';
    case 'youtube':
      return 'hover:border-red-300/90 hover:shadow-red-500/10';
    case 'facebook':
      return 'hover:border-blue-300/90 hover:shadow-blue-500/10';
    case 'telegram':
      return 'hover:border-sky-300/90 hover:shadow-sky-500/10';
    case 'whatsapp':
      return 'hover:border-emerald-300/90 hover:shadow-emerald-500/10';
    default:
      return 'hover:border-purple-300/90 hover:shadow-purple-500/10';
  }
}

interface SocialConnectSectionProps {
  title: string;
  subtitle?: string;
  ownerName?: string;
  ownerRole?: string;
  socialLinks: PublicSocialLink[];
  contactEmail: string;
  lang: Language;
  showSection: boolean;
}

export function SocialConnectSection({
  title,
  subtitle,
  ownerName,
  ownerRole,
  socialLinks,
  contactEmail,
  lang,
  showSection,
}: SocialConnectSectionProps) {
  if (!showSection) return null;

  const validLinks = socialLinks.filter((item) => isSafeExternalUrl(item.url));
  const hasEmail = Boolean(contactEmail && contactEmail.includes('@'));

  if (validLinks.length === 0 && !hasEmail) {
    return null;
  }

  const heading = title.trim() || (lang === 'en' ? 'Connect With Us' : 'हमसे जुड़ें');
  const defaultSubtitle =
    lang === 'en'
      ? 'Follow official Daxora channels for updates or reach out directly via email.'
      : 'नए अपडेट के लिए आधिकारिक Daxora चैनलों से जुड़ें या सीधे ईमेल द्वारा संपर्क करें।';

  return (
    <section
      id="connect-with-us"
      aria-labelledby="connect-with-us-heading"
      className="scroll-mt-24"
    >
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_14px_34px_-20px_rgba(124,58,237,0.18)]">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          {/* Heading & Optional Owner Attribution */}
          <div className="space-y-2 text-center lg:text-left">
            <h2
              id="connect-with-us-heading"
              className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900"
            >
              {heading}
            </h2>
            <p className="mx-auto max-w-xl text-sm leading-relaxed text-slate-600 lg:mx-0">
              {subtitle?.trim() || defaultSubtitle}
            </p>
            {(ownerName || ownerRole) && (
              <p className="text-xs font-medium text-slate-500">
                <span>{ownerName}</span>
                {ownerName && ownerRole && <span aria-hidden="true"> · </span>}
                <span>{ownerRole}</span>
              </p>
            )}
          </div>

          {/* Official Contact Email Direct Action */}
          {hasEmail && (
            <div className="flex justify-center lg:justify-end">
              <a
                href={`mailto:${contactEmail}`}
                className="group inline-flex min-h-[48px] max-w-full items-center gap-3 rounded-2xl border border-purple-200/80 bg-gradient-to-r from-[#FAF5FF] to-[#FDF2F8] px-4 py-2.5 text-sm font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:border-purple-300 hover:shadow-md hover:shadow-purple-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] focus-visible:ring-offset-2"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#4F46E5] text-white shadow-xs transition-transform duration-150 group-hover:scale-105">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 text-left">
                  <span className="block text-[11px] font-medium text-slate-500">
                    {lang === 'en' ? 'Official Contact Email' : 'आधिकारिक संपर्क ईमेल'}
                  </span>
                  <span className="block truncate font-semibold text-slate-900 group-hover:text-[#7C3AED]">
                    {contactEmail}
                  </span>
                </span>
              </a>
            </div>
          )}
        </div>

        {/* Enabled Social Media Links Grid */}
        {validLinks.length > 0 && (
          <div className="mt-6 border-t border-slate-100 pt-6">
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {validLinks.map((item) => (
                <li key={item.id}>
                  <a
                    href={normalizeExternalUrl(item.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`group flex min-h-[52px] items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-[#F8F9FC]/70 px-3.5 py-2.5 text-sm font-semibold text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:bg-white hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] focus-visible:ring-offset-2 ${platformHoverAccent(
                      item.platform
                    )}`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <SocialBrandIcon
                        platform={item.platform}
                        className="h-6 w-6 shrink-0 transition-transform duration-150 group-hover:scale-110"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#7C3AED]"
                      aria-hidden="true"
                    />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
