import { useEffect, useState } from 'react';
import { Download, Languages, Menu, X } from 'lucide-react';
import type { Language } from '../types/video';
import type { TranslationStrings } from '../i18n/translations';
import {
  CORE_TOOL_PAGES,
  INFO_PAGES,
  isInfoRoutePath,
  type PageRoutePath,
} from '../seo/pages';
import { BrandMark } from './PlatformIcons';

interface HeaderProps {
  t: TranslationStrings;
  lang: Language;
  currentPath?: PageRoutePath;
  onNavigate?: (path: PageRoutePath, hash?: string) => void;
  onToggleLanguage: () => void;
  onInstallClick: () => void;
  ownerPhotoUrl?: string | null;
  ownerName?: string;
  showOwnerPhoto?: boolean;
  siteNameOverride?: string;
}

export function Header({
  t,
  lang,
  currentPath = '/',
  onNavigate,
  onToggleLanguage,
  onInstallClick,
  ownerPhotoUrl = null,
  ownerName = '',
  showOwnerPhoto = true,
  siteNameOverride,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [avatarRetryCount, setAvatarRetryCount] = useState(0);

  useEffect(() => {
    setAvatarFailed(false);
    setAvatarRetryCount(0);
  }, [ownerPhotoUrl]);

  const displayBrand = (siteNameOverride || '').trim() || t.brand;
  const effectivePhotoUrl =
    ownerPhotoUrl && avatarRetryCount > 0
      ? `${ownerPhotoUrl}${ownerPhotoUrl.includes('?') ? '&' : '?'}r=${avatarRetryCount}`
      : ownerPhotoUrl;
  const shouldRenderPhoto = Boolean(showOwnerPhoto && effectivePhotoUrl && !avatarFailed);

  useEffect(() => {
    if (!menuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const isHome = currentPath === '/';
  const isInfoPage = isInfoRoutePath(currentPath);
  const sectionHref = (hash: string, existsOnSubpage = false) =>
    isHome || (!isInfoPage && existsOnSubpage) ? hash : `/${hash}`;

  const navItems = [
    { href: sectionHref('#downloader', true), hash: '#downloader', onSubpage: true, label: t.nav.downloader },
    { href: sectionHref('#how-it-works', true), hash: '#how-it-works', onSubpage: true, label: t.nav.howItWorks },
    { href: sectionHref('#features', false), hash: '#features', onSubpage: false, label: t.nav.features },
    { href: sectionHref('#platforms', false), hash: '#platforms', onSubpage: false, label: t.nav.platforms },
    { href: sectionHref('#faq', true), hash: '#faq', onSubpage: true, label: t.nav.faq },
    { href: sectionHref('#legal', false), hash: '#legal', onSubpage: false, label: t.nav.legal },
    { href: sectionHref('#contact', false), hash: '#contact', onSubpage: false, label: t.nav.contact },
  ];

  const desktopNavItems = navItems.slice(1, 6);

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
    setMenuOpen(false);
    onNavigate(path, hash);
  };

  return (
    <>
      <header className="sticky top-0 z-40 h-16 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
          {/* Left: Custom Logo + Brand Name + Owner Profile Photo */}
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <a
              href="/"
              aria-label={`${displayBrand} home`}
              onClick={(e) => handleRouteLink(e, '/')}
              className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl text-base sm:text-lg font-extrabold tracking-tight text-slate-900 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]"
            >
              <BrandMark className="h-8 w-8 shrink-0" />
              <span className="font-display">{displayBrand}</span>
            </a>

            {shouldRenderPhoto && effectivePhotoUrl && (
              <a
                href="#connect-with-us"
                title={ownerName ? `${ownerName} · ${displayBrand}` : `${displayBrand} Owner`}
                aria-label={ownerName ? `${ownerName} profile` : `${displayBrand} owner profile`}
                onClick={(e) => {
                  if (!isHome) {
                    handleRouteLink(e, '/', '#connect-with-us');
                  }
                }}
                className="group relative flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#4F46E5] p-[2px] shadow-sm shadow-purple-500/20 transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] focus-visible:ring-offset-2"
              >
                <span className="block h-full w-full overflow-hidden rounded-full bg-white ring-1 ring-white">
                  <img
                    src={effectivePhotoUrl}
                    alt={ownerName ? `${ownerName} profile photo` : `${displayBrand} owner profile photo`}
                    width={40}
                    height={40}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (avatarRetryCount < 1) {
                        window.setTimeout(() => setAvatarRetryCount((c) => c + 1), 2500);
                      } else {
                        setAvatarFailed(true);
                      }
                    }}
                    className="h-full w-full object-cover"
                  />
                </span>
              </a>
            )}
          </div>

          {/* Center: Clean Desktop Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            {desktopNavItems.map((item) => (
              <a
                key={item.hash}
                href={item.href}
                onClick={(e) => {
                  if (!isHome && (isInfoPage || !item.onSubpage)) {
                    handleRouteLink(e, '/', item.hash);
                  }
                }}
                className="whitespace-nowrap shrink-0 transition-colors hover:text-[#7C3AED]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Right: Gradient Install App Button + Hamburger Menu */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={onInstallClick}
              className="inline-flex min-h-[40px] sm:min-h-[42px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-md shadow-[#9333EA]/20 transition-all hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] focus-visible:ring-offset-2 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.installApp}</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label={t.menu.title}
              aria-expanded={menuOpen}
              aria-controls="mobile-slide-drawer"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50/70 hover:text-[#7C3AED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Slide-in Navigation Drawer */}
      <div
        aria-hidden={!menuOpen}
        inert={!menuOpen}
        className={`fixed inset-0 z-50 transition-opacity duration-200 ${
          menuOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {/* Backdrop */}
        <div
          onClick={() => setMenuOpen(false)}
          className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]"
        />

        {/* Right Panel */}
        <aside
          id="mobile-slide-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={t.menu.title}
          className={`absolute right-0 top-0 flex h-full w-[82%] max-w-xs flex-col bg-white shadow-2xl transition-transform duration-300 ease-out ${
            menuOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-5">
            <div className="flex items-center gap-2.5">
              <BrandMark className="h-7 w-7 shrink-0" />
              <span className="font-display text-base font-bold text-slate-900">
                {t.brand}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label={t.menu.close}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-4 py-5 space-y-5" aria-label="Slide-in navigation">
            <ul className="space-y-1">
              {navItems.map((item) => (
                <li key={item.hash}>
                  <a
                    href={item.href}
                    onClick={(e) => {
                      if (!isHome && (isInfoPage || !item.onSubpage)) {
                        handleRouteLink(e, '/', item.hash);
                      } else {
                        setMenuOpen(false);
                      }
                    }}
                    className="flex min-h-[44px] items-center rounded-xl px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-purple-50 hover:text-[#7C3AED]"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>

            <div className="border-t border-slate-100 pt-4">
              <p className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {t.nav.platforms}
              </p>
              <ul className="space-y-1">
                {CORE_TOOL_PAGES.map((page) => {
                  const isActive = currentPath === page.path;
                  return (
                    <li key={page.path}>
                      <a
                        href={page.path}
                        onClick={(e) => handleRouteLink(e, page.path)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex min-h-[42px] items-center rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                          isActive
                            ? 'bg-purple-50 text-[#7C3AED]'
                            : 'text-slate-700 hover:bg-purple-50 hover:text-[#7C3AED]'
                        }`}
                      >
                        {page.breadcrumbLabel}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <p className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {lang === 'en' ? 'Information & Policies' : 'जानकारी और नीतियाँ'}
              </p>
              <ul className="space-y-1">
                {INFO_PAGES.map((page) => {
                  const isActive = currentPath === page.path;
                  return (
                    <li key={page.path}>
                      <a
                        href={page.path}
                        onClick={(e) => handleRouteLink(e, page.path)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex min-h-[40px] items-center rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                          isActive
                            ? 'bg-purple-50 text-[#7C3AED]'
                            : 'text-slate-700 hover:bg-purple-50 hover:text-[#7C3AED]'
                        }`}
                      >
                        {page.shortNavLabel}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          </nav>

          <div className="space-y-3 border-t border-slate-200/80 p-5">
            <button
              type="button"
              onClick={() => {
                onToggleLanguage();
              }}
              aria-label={
                lang === 'en'
                  ? 'Switch interface language to Hindi'
                  : 'Switch interface language to English'
              }
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50/70 hover:text-[#7C3AED] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Languages className="h-4 w-4 text-[#7C3AED]" aria-hidden="true" />
                <span>{t.menu.languageLabel}</span>
              </span>
              <span className="text-[#7C3AED]">{t.langToggleLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onInstallClick();
              }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-4 text-sm font-semibold text-white shadow-md shadow-[#9333EA]/20 transition-all hover:brightness-110 active:scale-[0.98] cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t.installApp}</span>
            </button>
          </div>
        </aside>
      </div>
    </>
  );
}
