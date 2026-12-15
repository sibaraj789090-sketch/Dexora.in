import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  Plus,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { ApiRequestError } from '../../services/api';
import {
  adminConfigToPublicConfig,
  changeAdminPassword,
  deleteAdminAvatar,
  fetchAdminAuthStatus,
  fetchAdminSettings,
  isSafeExternalUrl,
  loginAdmin,
  logoutAdmin,
  normalizeExternalUrl,
  notifyPublicSiteUpdated,
  resolveBackendAssetUrl,
  setupInitialAdmin,
  updateAdminSettings,
  updateAdminSocialLinks,
  uploadAdminAvatar,
} from '../../services/siteApi';
import type {
  AdminAuthStatus,
  AdminSiteConfig,
  AdminSocialLink,
  PublicSiteConfig,
  SiteSettingsFields,
} from '../../types/site';
import { BrandMark } from '../PlatformIcons';
import { SocialBrandIcon } from '../SocialConnectSection';

type AdminTab = 'overview' | 'profile' | 'social' | 'email' | 'settings';

interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

interface AdminDashboardProps {
  onBackToSite: () => void;
  onSiteUpdated: (latestPublic?: PublicSiteConfig) => Promise<void> | void;
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminDashboard({ onBackToSite, onSiteUpdated }: AdminDashboardProps) {
  // Keep admin session token strictly in React memory (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Login / Initial setup form state
  const [usernameInput, setUsernameInput] = useState('admin');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Dashboard workspace state
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [config, setConfig] = useState<AdminSiteConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(false);

  // Editable form drafts
  const [settingsDraft, setSettingsDraft] = useState<SiteSettingsFields>({
    site_name: 'Daxora',
    site_tagline: '',
    owner_name: '',
    owner_role: '',
    contact_email: '',
    social_section_title: 'Connect With Us',
    social_section_subtitle: '',
    show_owner_photo: true,
    show_social_section: true,
  });
  const [socialDraft, setSocialDraft] = useState<AdminSocialLink[]>([]);

  // Custom link add form
  const [newCustomLabel, setNewCustomLabel] = useState('');
  const [newCustomUrl, setNewCustomUrl] = useState('');

  // Avatar upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [confirmRemoveAvatar, setConfirmRemoveAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Save indicators
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSocial, setSavingSocial] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingWebsite, setSavingWebsite] = useState(false);

  // Password change state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // Toast notifications
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((kind: 'success' | 'error', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), kind, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
      }
    };
  }, [selectedPreviewUrl]);

  const syncFromConfig = useCallback((nextConfig: AdminSiteConfig) => {
    setConfig(nextConfig);
    setSettingsDraft(nextConfig.settings);
    setSocialDraft(nextConfig.social_links);
  }, []);

  const broadcastSiteUpdate = useCallback(
    async (updatedConfig: AdminSiteConfig) => {
      const publicSnapshot = adminConfigToPublicConfig(updatedConfig);
      notifyPublicSiteUpdated(publicSnapshot);
      await onSiteUpdated(publicSnapshot);
    },
    [onSiteUpdated]
  );

  const loadAdminDashboardData = useCallback(
    async (token: string) => {
      setConfigLoading(true);
      try {
        const data = await fetchAdminSettings(token);
        syncFromConfig(data);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) {
          setAuthToken(null);
          setAuthStatus((prev) =>
            prev ? { ...prev, authenticated: false, username: null } : prev
          );
          setAuthError('Your admin session expired. Please sign in again.');
          return;
        }
        const msg =
          err instanceof Error ? err.message : 'Unable to load admin settings from server.';
        pushToast('error', msg);
      } finally {
        setConfigLoading(false);
      }
    },
    [pushToast, syncFromConfig]
  );

  // Check initial auth status on mount
  useEffect(() => {
    const controller = new AbortController();
    setAuthLoading(true);
    setAuthError(null);

    void fetchAdminAuthStatus(null, controller.signal)
      .then((status) => {
        setAuthStatus(status);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to reach the Daxora backend API. Please try again.'
        );
      })
      .finally(() => {
        setAuthLoading(false);
      });

    return () => controller.abort();
  }, []);

  const handleAuthSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthError(null);

    const trimmedUser = usernameInput.trim();
    if (!trimmedUser) {
      setAuthError('Please enter your admin username.');
      return;
    }

    const isInitialSetup = authStatus && !authStatus.configured;
    if (isInitialSetup) {
      if (passwordInput.length < 10) {
        setAuthError('Please choose a strong password with at least 10 characters.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('Passwords do not match.');
        return;
      }
    } else if (!passwordInput) {
      setAuthError('Please enter your admin password.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const session = isInitialSetup
        ? await setupInitialAdmin(trimmedUser, passwordInput)
        : await loginAdmin(trimmedUser, passwordInput);

      setAuthToken(session.token);
      setAuthStatus({
        configured: true,
        env_managed: session.env_managed,
        authenticated: true,
        username: session.username,
      });
      setPasswordInput('');
      setConfirmPasswordInput('');
      await loadAdminDashboardData(session.token);
      pushToast(
        'success',
        isInitialSetup
          ? 'Admin account created and signed in securely.'
          : `Signed in as ${session.username}.`
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    const tokenToRevoke = authToken;
    setAuthToken(null);
    setConfig(null);
    setSidebarOpen(false);
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false, username: null } : prev
    );
    await logoutAdmin(tokenToRevoke);
    pushToast('success', 'You have been signed out.');
  };

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    if (!ALLOWED_IMAGE_MIME.has(file.type)) {
      pushToast('error', 'Unsupported image type. Please choose a JPG, PNG, or WebP file.');
      return;
    }
    const maxMb = config?.meta.max_avatar_size_mb || 5;
    if (file.size > maxMb * 1024 * 1024) {
      pushToast('error', `Image is too large. Maximum allowed size is ${maxMb} MB.`);
      return;
    }
    if (selectedPreviewUrl) {
      URL.revokeObjectURL(selectedPreviewUrl);
    }
    setSelectedFile(file);
    setSelectedPreviewUrl(URL.createObjectURL(file));
    setConfirmRemoveAvatar(false);
  };

  const handleUploadAvatar = async () => {
    if (!authToken || !selectedFile) return;
    setAvatarBusy(true);
    try {
      let updated = await uploadAdminAvatar(authToken, selectedFile);
      // Ensure photo visibility is enabled if user explicitly uploads a photo
      if (!updated.settings.show_owner_photo) {
        updated = await updateAdminSettings(authToken, { show_owner_photo: true });
      }
      syncFromConfig(updated);
      if (selectedPreviewUrl) {
        URL.revokeObjectURL(selectedPreviewUrl);
      }
      setSelectedFile(null);
      setSelectedPreviewUrl(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      await broadcastSiteUpdate(updated);
      pushToast('success', 'Owner profile photo saved and live in the website header.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to upload profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleDeleteAvatar = async () => {
    if (!authToken) return;
    setAvatarBusy(true);
    try {
      const updated = await deleteAdminAvatar(authToken);
      syncFromConfig(updated);
      setConfirmRemoveAvatar(false);
      await broadcastSiteUpdate(updated);
      pushToast('success', 'Owner profile photo removed from the website.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to remove profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSaveProfileMeta = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authToken) return;
    setSavingProfile(true);
    try {
      // If a new photo was selected but not yet uploaded, upload it automatically so it is never lost
      if (selectedFile) {
        await uploadAdminAvatar(authToken, selectedFile);
        if (selectedPreviewUrl) {
          URL.revokeObjectURL(selectedPreviewUrl);
        }
        setSelectedFile(null);
        setSelectedPreviewUrl(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
      const updated = await updateAdminSettings(authToken, {
        owner_name: settingsDraft.owner_name,
        owner_role: settingsDraft.owner_role,
        show_owner_photo: settingsDraft.show_owner_photo,
      });
      syncFromConfig(updated);
      await broadcastSiteUpdate(updated);
      pushToast('success', 'Owner profile settings saved and live on the website.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save profile settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSocialFieldChange = (
    id: string,
    field: 'label' | 'url' | 'enabled',
    value: string | boolean
  ) => {
    setSocialDraft((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === 'url' && typeof value === 'string') {
          const prevEmpty = !item.url.trim();
          const nextTrimmed = value.trim();
          // Auto-enable when entering a URL into an empty slot; auto-disable when cleared
          const nextEnabled =
            !nextTrimmed ? false : prevEmpty ? true : item.enabled;
          return { ...item, url: value, enabled: nextEnabled };
        }
        return { ...item, [field]: value };
      })
    );
  };

  const handleAddCustomSocialLink = (event: React.FormEvent) => {
    event.preventDefault();
    const label = newCustomLabel.trim();
    const normalizedUrl = normalizeExternalUrl(newCustomUrl);
    if (!label) {
      pushToast('error', 'Please enter a label for the custom link.');
      return;
    }
    if (!isSafeExternalUrl(normalizedUrl)) {
      pushToast('error', 'Please enter a valid URL (e.g. https://example.com/your-profile).');
      return;
    }
    if (socialDraft.length >= 20) {
      pushToast('error', 'Maximum of 20 social links reached.');
      return;
    }
    const newId = `custom_${Date.now().toString(36)}`;
    setSocialDraft((prev) => [
      ...prev,
      {
        id: newId,
        platform: 'custom',
        label,
        url: normalizedUrl,
        enabled: true,
        is_custom: true,
        sort_order: prev.length,
      },
    ]);
    setNewCustomLabel('');
    setNewCustomUrl('');
    pushToast('success', `Added "${label}". Click "Save Social Links" to publish.`);
  };

  const handleDeleteCustomSocialLink = (id: string) => {
    setSocialDraft((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSaveSocialLinks = async () => {
    if (!authToken) return;

    const normalizedDraft = socialDraft.map((item, idx) => {
      const normalizedUrl = normalizeExternalUrl(item.url);
      return {
        ...item,
        label: item.label.trim() || item.platform,
        url: normalizedUrl,
        sort_order: idx,
      };
    });

    for (const item of normalizedDraft) {
      if (item.enabled && !isSafeExternalUrl(item.url)) {
        pushToast(
          'error',
          `Please enter a valid URL for "${item.label}" before enabling it.`
        );
        return;
      }
      if (item.url && !isSafeExternalUrl(item.url)) {
        pushToast('error', `The URL for "${item.label}" must be a valid https:// or http:// link.`);
        return;
      }
    }

    setSavingSocial(true);
    try {
      const payload = normalizedDraft.map((item, idx) => ({
        id: item.id,
        platform: item.platform,
        label: item.label,
        url: item.url,
        enabled: item.enabled,
        sort_order: idx,
      }));
      const updated = await updateAdminSocialLinks(authToken, payload);
      syncFromConfig(updated);
      await broadcastSiteUpdate(updated);
      const liveCount = updated.social_links.filter(
        (l) => l.enabled && isSafeExternalUrl(l.url)
      ).length;
      pushToast(
        'success',
        liveCount > 0
          ? `Saved! ${liveCount} social ${liveCount === 1 ? 'link is' : 'links are'} now live on your homepage.`
          : 'Social links saved. Toggle at least one link with a URL to Visible to display it on your homepage.'
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save social links.');
    } finally {
      setSavingSocial(false);
    }
  };

  const handleSaveContactEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authToken) return;
    const trimmed = settingsDraft.contact_email.trim();
    if (trimmed && !EMAIL_PATTERN.test(trimmed)) {
      pushToast('error', 'Please enter a valid email address.');
      return;
    }
    setSavingEmail(true);
    try {
      const updated = await updateAdminSettings(authToken, {
        contact_email: trimmed,
      });
      syncFromConfig(updated);
      await broadcastSiteUpdate(updated);
      pushToast(
        'success',
        trimmed
          ? 'Official contact email updated across the website.'
          : 'Contact email cleared from public pages.'
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save contact email.');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSaveWebsiteSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authToken) return;
    if (!settingsDraft.site_name.trim()) {
      pushToast('error', 'Website brand name cannot be empty.');
      return;
    }
    setSavingWebsite(true);
    try {
      const updated = await updateAdminSettings(authToken, {
        site_name: settingsDraft.site_name.trim(),
        site_tagline: settingsDraft.site_tagline.trim(),
        social_section_title: settingsDraft.social_section_title.trim() || 'Connect With Us',
        social_section_subtitle: settingsDraft.social_section_subtitle.trim(),
        show_social_section: settingsDraft.show_social_section,
      });
      syncFromConfig(updated);
      await broadcastSiteUpdate(updated);
      pushToast('success', 'Website settings saved and published.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save website settings.');
    } finally {
      setSavingWebsite(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authToken) return;
    if (newPwd.length < 10) {
      pushToast('error', 'New password must be at least 10 characters long.');
      return;
    }
    if (newPwd !== confirmNewPwd) {
      pushToast('error', 'New passwords do not match.');
      return;
    }
    setChangingPwd(true);
    try {
      await changeAdminPassword(authToken, currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmNewPwd('');
      pushToast('success', 'Admin password updated securely. Other sessions were signed out.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not update admin password.');
    } finally {
      setChangingPwd(false);
    }
  };

  const liveAvatarUrl = useMemo(
    () => resolveBackendAssetUrl(config?.owner_photo?.url || null),
    [config?.owner_photo?.url]
  );

  const enabledSocialCount = useMemo(
    () => socialDraft.filter((item) => item.enabled && isSafeExternalUrl(item.url)).length,
    [socialDraft]
  );

  const navItems: Array<{ id: AdminTab; label: string; Icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
    { id: 'profile', label: 'Owner Profile Photo', Icon: Camera },
    { id: 'social', label: 'Social Media Links', Icon: Link2 },
    { id: 'email', label: 'Contact Email', Icon: Mail },
    { id: 'settings', label: 'Website Settings', Icon: Settings },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Overview';

  // ---------------------------------------------------------------------------
  // 1. Auth Loading Gate
  // ---------------------------------------------------------------------------
  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FC] px-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#7C3AED]" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-600">Checking administrator session…</p>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. Unauthenticated View (Initial Setup Claim OR Secure Login)
  // ---------------------------------------------------------------------------
  if (!authToken || !authStatus?.authenticated) {
    const isInitialSetup = authStatus !== null && !authStatus.configured;

    return (
      <div className="relative flex min-h-screen flex-col justify-center bg-gradient-to-b from-[#F4EBFF] via-[#FDF2F8]/80 to-[#F8F9FC] px-4 py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[320px] bg-[radial-gradient(ellipse_75%_65%_at_50%_-10%,rgba(147,51,234,0.16),rgba(236,72,153,0.1)_48%,transparent_80%)]"
        />

        <div className="relative mx-auto w-full max-w-md space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBackToSite}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-white/80 hover:text-[#7C3AED] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Daxora</span>
            </button>
          </div>

          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_18px_42px_-20px_rgba(124,58,237,0.22)]">
            <div className="mb-6 space-y-3 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#4F46E5] text-white shadow-md shadow-purple-500/20">
                {isInitialSetup ? (
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <Lock className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1">
                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                  {isInitialSetup ? 'Set Up Daxora Admin' : 'Daxora Admin Login'}
                </h1>
                <p className="text-sm text-slate-600">
                  {isInitialSetup
                    ? 'Create your private administrator credentials to secure this dashboard. This one-time setup locks immediately after completion.'
                    : 'Sign in with your administrator credentials to manage profile photo, social links, contact email, and settings.'}
                </p>
              </div>
            </div>

            {authError && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-medium text-rose-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="admin-username" className="block text-xs font-semibold text-slate-700">
                  Admin Username
                </label>
                <input
                  id="admin-username"
                  type="text"
                  autoComplete="username"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  required
                  minLength={3}
                  maxLength={64}
                  placeholder="admin"
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 transition-colors focus:border-[#7C3AED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="admin-password" className="block text-xs font-semibold text-slate-700">
                  {isInitialSetup ? 'Create Strong Password (min. 10 chars)' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isInitialSetup ? 'new-password' : 'current-password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    required
                    minLength={isInitialSetup ? 10 : 1}
                    maxLength={128}
                    placeholder={isInitialSetup ? 'At least 10 characters' : 'Enter your password'}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] pl-3.5 pr-11 text-sm text-slate-900 transition-colors focus:border-[#7C3AED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {isInitialSetup && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-password-confirm"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="admin-password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    required
                    minLength={10}
                    maxLength={128}
                    placeholder="Re-enter your password"
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 transition-colors focus:border-[#7C3AED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-purple-500/20 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {authSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{isInitialSetup ? 'Create Admin Account & Sign In' : 'Sign In to Dashboard'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Authenticated Admin Workspace
  // ---------------------------------------------------------------------------
  const headerPreviewSrc = selectedPreviewUrl || liveAvatarUrl;

  return (
    <div className="min-h-screen bg-[#F8F9FC] text-slate-900">
      {/* Global Toast Notification */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className="fixed right-4 top-4 z-50 max-w-sm"
        >
          <div
            className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium shadow-lg ${
              toast.kind === 'success'
                ? 'border-emerald-200 bg-white text-slate-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            )}
            <span className="flex-1 leading-snug">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="rounded-lg p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Sidebar Backdrop & Drawer */}
      <div
        aria-hidden={!sidebarOpen}
        className={`fixed inset-0 z-40 lg:hidden transition-opacity duration-200 ${
          sidebarOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div
          onClick={() => setSidebarOpen(false)}
          className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]"
        />
        <aside
          aria-label="Admin mobile navigation"
          className={`absolute left-0 top-0 flex h-full w-72 flex-col border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-5">
            <div className="flex items-center gap-2.5">
              <BrandMark className="h-8 w-8 shrink-0" />
              <span className="font-display text-base font-extrabold text-slate-900">
                Daxora Admin
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <nav className="flex-1 space-y-1 p-3">
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setSidebarOpen(false);
                  }}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#FAF5FF] to-[#FDF2F8] text-[#7C3AED] ring-1 ring-purple-200/80'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>
          <div className="space-y-2 border-t border-slate-200/80 p-4">
            <button
              type="button"
              onClick={onBackToSite}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-purple-200 hover:text-[#7C3AED] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View Public Website</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>
      </div>

      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Admin sidebar navigation"
          className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200/80 bg-white"
        >
          <div className="flex h-16 items-center gap-2.5 border-b border-slate-200/80 px-5">
            <BrandMark className="h-8 w-8 shrink-0" />
            <span className="font-display text-base font-extrabold tracking-tight text-slate-900">
              Daxora Admin
            </span>
          </div>

          <nav className="flex-1 space-y-1 p-3">
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#FAF5FF] to-[#FDF2F8] text-[#7C3AED] ring-1 ring-purple-200/80'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-2.5 border-t border-slate-200/80 p-4">
            <div className="flex items-center gap-2.5 px-1 text-xs text-slate-600">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-100 text-[#7C3AED]">
                <User className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900">
                  {authStatus.username || 'Admin'}
                </p>
                <p className="truncate text-[11px] text-slate-500">Administrator</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onBackToSite}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50/50 hover:text-[#7C3AED] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View Public Site</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50/60 px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open admin menu"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:border-purple-200 hover:text-[#7C3AED] lg:hidden cursor-pointer"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span className="hidden text-slate-400 sm:inline">Daxora Admin</span>
                <span aria-hidden="true" className="hidden text-slate-300 sm:inline">
                  /
                </span>
                <h1 className="truncate font-bold text-slate-900">{activeNavLabel}</h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={onBackToSite}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:text-[#7C3AED] cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">View Live Site</span>
                <span className="sm:hidden">Site</span>
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Logout</span>
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
            {configLoading && !config ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[0, 1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : (
              <>
                {/* ========================================================= */}
                {/* TAB 1: OVERVIEW                                           */}
                {/* ========================================================= */}
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    {/* KPI Summary Strip */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
                        <p className="text-xs font-medium text-slate-500">Owner Profile Photo</p>
                        <p className="mt-2 text-xl font-extrabold text-slate-900">
                          {config?.owner_photo ? 'Uploaded' : 'Not Set'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {config?.owner_photo
                            ? `${formatFileSize(config.owner_photo.file_size)} · ${
                                settingsDraft.show_owner_photo ? 'Visible' : 'Hidden'
                              }`
                            : 'Upload a circular header avatar'}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
                        <p className="text-xs font-medium text-slate-500">Active Social Links</p>
                        <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-slate-900">
                          {enabledSocialCount}
                          <span className="text-sm font-medium text-slate-400">
                            {' '}
                            / {socialDraft.length}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Shown in Connect With Us
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
                        <p className="text-xs font-medium text-slate-500">Official Contact Email</p>
                        <p className="mt-2 truncate text-base font-bold text-slate-900">
                          {settingsDraft.contact_email || 'Not configured'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {settingsDraft.contact_email
                            ? 'Live on Connect & Contact pages'
                            : 'Add email in Contact tab'}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
                        <p className="text-xs font-medium text-slate-500">Storage &amp; Security</p>
                        <p
                          className={`mt-2 text-base font-bold ${
                            config?.meta.is_ephemeral_render ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {config?.meta.storage_mode === 'postgresql'
                            ? config.meta.supabase_storage_configured
                              ? 'PostgreSQL + Supabase Storage'
                              : 'PostgreSQL Connected'
                            : config?.meta.storage_mode === 'postgresql_unconfigured'
                              ? 'Database Not Configured'
                              : config?.meta.is_ephemeral_render
                                ? 'Temporary Render Disk'
                                : 'Local Development DB'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {config?.meta.env_managed_auth ? 'Server Env Auth' : 'Scrypt Protected Auth'}
                        </p>
                      </div>
                    </div>

                    {config?.meta.is_ephemeral_render && (
                      <div
                        role="alert"
                        className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3.5 text-xs sm:text-sm text-amber-950"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                        <div className="space-y-1">
                          <p className="font-bold">Configure Supabase PostgreSQL &amp; Storage on Render</p>
                          <p className="leading-relaxed text-amber-900">
                            Set <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">DATABASE_URL</code> (Supabase PostgreSQL Session Pooler) plus <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">SUPABASE_URL</code> and <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">SUPABASE_SERVICE_ROLE_KEY</code> in your Render service Environment Variables to persist owner photos, social links, contact email, and admin settings permanently.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Live Header Lockup Preview */}
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <h2 className="text-base font-bold text-slate-900">
                            Live Website Header Preview
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-500">
                            Shows how your owner profile photo appears beside the Daxora logo.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('profile')}
                          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-4 text-xs font-semibold text-white transition-all hover:brightness-110 cursor-pointer"
                        >
                          <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Manage Photo</span>
                        </button>
                      </div>

                      <div className="mt-5 flex items-center justify-between rounded-2xl border border-slate-200/80 bg-[#F8F9FC] px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-2">
                            <BrandMark className="h-8 w-8 shrink-0" />
                            <span className="font-display text-base font-extrabold text-slate-900">
                              {settingsDraft.site_name || 'Daxora'}
                            </span>
                          </div>
                          {settingsDraft.show_owner_photo && headerPreviewSrc ? (
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#4F46E5] p-[2px]">
                              <img
                                src={headerPreviewSrc}
                                alt="Owner profile preview"
                                referrerPolicy="no-referrer"
                                className="h-full w-full rounded-full object-cover ring-1 ring-white"
                              />
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">
                              No photo shown in header
                            </span>
                          )}
                        </div>
                        <span className="hidden text-xs font-medium text-slate-400 sm:inline">
                          daxora.in
                        </span>
                      </div>
                    </section>

                    {/* Quick Actions */}
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6">
                      <h2 className="text-base font-bold text-slate-900">Quick Management</h2>
                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {[
                          {
                            tab: 'profile' as AdminTab,
                            title: 'Owner Profile Photo',
                            desc: 'Upload, replace, or remove your circular header photo.',
                            Icon: Camera,
                          },
                          {
                            tab: 'social' as AdminTab,
                            title: 'Social Media Links',
                            desc: 'Configure Instagram, YouTube, Facebook, Telegram, WhatsApp & custom links.',
                            Icon: Link2,
                          },
                          {
                            tab: 'email' as AdminTab,
                            title: 'Contact Email',
                            desc: 'Update the official clickable email address shown to visitors.',
                            Icon: Mail,
                          },
                          {
                            tab: 'settings' as AdminTab,
                            title: 'Website Settings & Security',
                            desc: 'Customize brand name, Connect section title, and admin password.',
                            Icon: Settings,
                          },
                        ].map(({ tab, title, desc, Icon }) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setActiveTab(tab)}
                            className="flex items-start gap-3.5 rounded-2xl border border-slate-200/80 bg-[#F8F9FC]/70 p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-purple-300 hover:bg-white cursor-pointer"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-100/80 text-[#7C3AED]">
                              <Icon className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <span className="space-y-0.5">
                              <span className="block text-sm font-bold text-slate-900">
                                {title}
                              </span>
                              <span className="block text-xs leading-relaxed text-slate-600">
                                {desc}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  </div>
                )}

                {/* ========================================================= */}
                {/* TAB 2: OWNER PROFILE PHOTO                                */}
                {/* ========================================================= */}
                {activeTab === 'profile' && (
                  <div className="space-y-6">
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-6">
                      <div>
                        <h2 className="text-lg font-extrabold text-slate-900">
                          Owner Profile Photo
                        </h2>
                        <p className="mt-1 text-sm text-slate-600">
                          Displayed in a circular gradient frame beside the Daxora logo in the website header. Supports JPG, PNG, and WebP up to {config?.meta.max_avatar_size_mb || 5} MB.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-6 md:grid-cols-12 md:items-center">
                        {/* Current / Selected Circular Preview */}
                        <div className="flex flex-col items-center gap-3 md:col-span-4">
                          <div className="flex h-32 w-32 items-center justify-center rounded-full bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#4F46E5] p-[3px] shadow-md shadow-purple-500/15">
                            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white ring-2 ring-white">
                              {headerPreviewSrc ? (
                                <img
                                  src={headerPreviewSrc}
                                  alt="Owner profile preview"
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <User className="h-12 w-12 text-slate-300" aria-hidden="true" />
                              )}
                            </div>
                          </div>

                          <p className="text-xs font-medium text-slate-500">
                            {selectedFile
                              ? `Preview: ${selectedFile.name} (${formatFileSize(selectedFile.size)})`
                              : config?.owner_photo
                                ? `Saved · ${formatFileSize(config.owner_photo.file_size)}`
                                : 'No photo uploaded yet'}
                          </p>
                        </div>

                        {/* Upload Controls */}
                        <div className="space-y-4 md:col-span-8">
                          <div
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              const file = e.dataTransfer.files?.[0] || null;
                              handleFilePicked(file);
                            }}
                            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 bg-[#F8F9FC] px-6 py-8 text-center transition-colors hover:border-purple-300"
                          >
                            <Upload className="h-6 w-6 text-[#7C3AED]" aria-hidden="true" />
                            <p className="text-sm font-semibold text-slate-800">
                              Drop an image here, or choose from your device
                            </p>
                            <p className="text-xs text-slate-500">
                              Square photo recommended · JPG, PNG, or WebP (max{' '}
                              {config?.meta.max_avatar_size_mb || 5} MB)
                            </p>
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                              className="sr-only"
                              id="owner-avatar-input"
                            />
                            <label
                              htmlFor="owner-avatar-input"
                              className="mt-2 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:border-purple-300 hover:text-[#7C3AED] cursor-pointer"
                            >
                              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Select Image File</span>
                            </label>
                          </div>

                          {selectedFile && (
                            <div className="rounded-xl border border-purple-200 bg-purple-50/80 px-3.5 py-2.5 text-xs font-medium text-purple-900">
                              New photo selected ({selectedFile.name}). Click{' '}
                              <span className="font-bold">
                                {config?.owner_photo ? 'Replace Profile Photo' : 'Upload & Publish Photo'}
                              </span>{' '}
                              below to publish it to the live website header.
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              disabled={!selectedFile || avatarBusy}
                              onClick={() => void handleUploadAvatar()}
                              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50 cursor-pointer"
                            >
                              {avatarBusy ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <Upload className="h-4 w-4" aria-hidden="true" />
                              )}
                              <span>
                                {config?.owner_photo ? 'Replace Profile Photo' : 'Upload & Publish Photo'}
                              </span>
                            </button>

                            {selectedFile && (
                              <button
                                type="button"
                                disabled={avatarBusy}
                                onClick={() => {
                                  if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
                                  setSelectedFile(null);
                                  setSelectedPreviewUrl(null);
                                  if (fileInputRef.current) fileInputRef.current.value = '';
                                }}
                                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Cancel Selection
                              </button>
                            )}

                            {config?.owner_photo && !confirmRemoveAvatar && (
                              <button
                                type="button"
                                disabled={avatarBusy}
                                onClick={() => setConfirmRemoveAvatar(true)}
                                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-4 text-sm font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                                <span>Remove Photo</span>
                              </button>
                            )}

                            {config?.owner_photo && confirmRemoveAvatar && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={avatarBusy}
                                  onClick={() => void handleDeleteAvatar()}
                                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 cursor-pointer"
                                >
                                  {avatarBusy && (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                  )}
                                  <span>Confirm Remove</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={avatarBusy}
                                  onClick={() => setConfirmRemoveAvatar(false)}
                                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                                >
                                  Keep
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Owner Display Details */}
                    <form
                      onSubmit={handleSaveProfileMeta}
                      className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-5"
                    >
                      <h3 className="text-base font-bold text-slate-900">
                        Owner Profile Details & Visibility
                      </h3>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label htmlFor="owner-name" className="block text-xs font-semibold text-slate-700">
                            Owner Display Name (Optional)
                          </label>
                          <input
                            id="owner-name"
                            type="text"
                            maxLength={80}
                            value={settingsDraft.owner_name}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({ ...prev, owner_name: e.target.value }))
                            }
                            placeholder="e.g. Haren Das"
                            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="owner-role" className="block text-xs font-semibold text-slate-700">
                            Owner Title / Role (Optional)
                          </label>
                          <input
                            id="owner-role"
                            type="text"
                            maxLength={80}
                            value={settingsDraft.owner_role}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({ ...prev, owner_role: e.target.value }))
                            }
                            placeholder="e.g. Founder & Creator"
                            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                          />
                        </div>
                      </div>

                      <label className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] px-4 py-3.5 cursor-pointer">
                        <div>
                          <span className="block text-sm font-semibold text-slate-900">
                            Display profile photo in website header
                          </span>
                          <span className="block text-xs text-slate-500">
                            Show the circular owner photo beside the Daxora logo for all visitors.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={settingsDraft.show_owner_photo}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              show_owner_photo: e.target.checked,
                            }))
                          }
                          className="h-5 w-5 rounded border-slate-300 text-[#7C3AED] focus:ring-[#7C3AED]"
                        />
                      </label>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingProfile}
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 text-sm font-semibold text-white transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer"
                        >
                          {savingProfile ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Save className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>Save Profile Settings</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* ========================================================= */}
                {/* TAB 3: SOCIAL MEDIA LINKS                                 */}
                {/* ========================================================= */}
                {activeTab === 'social' && (
                  <div className="space-y-6">
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <h2 className="text-lg font-extrabold text-slate-900">
                            Social Media Links
                          </h2>
                          <p className="mt-1 text-sm text-slate-600">
                            Only enabled links with a valid URL appear in the public “Connect With Us” section.
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={savingSocial}
                          onClick={() => void handleSaveSocialLinks()}
                          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer"
                        >
                          {savingSocial ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Save className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>Save Social Links</span>
                        </button>
                      </div>

                      <div className="space-y-3">
                        {socialDraft.map((item) => {
                          const hasValidUrl = isSafeExternalUrl(item.url);
                          return (
                            <div
                              key={item.id}
                              className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-[#F8F9FC]/70 p-4 md:flex-row md:items-center"
                            >
                              <div className="flex items-center gap-3 md:w-44 md:shrink-0">
                                <SocialBrandIcon platform={item.platform} className="h-6 w-6 shrink-0" />
                                <input
                                  type="text"
                                  aria-label={`${item.platform} display label`}
                                  maxLength={60}
                                  value={item.label}
                                  onChange={(e) =>
                                    handleSocialFieldChange(item.id, 'label', e.target.value)
                                  }
                                  className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-900 focus:border-[#7C3AED] focus:outline-none"
                                />
                              </div>

                              <div className="flex-1">
                                <input
                                  type="url"
                                  aria-label={`${item.label} URL`}
                                  maxLength={500}
                                  value={item.url}
                                  onChange={(e) =>
                                    handleSocialFieldChange(item.id, 'url', e.target.value)
                                  }
                                  placeholder={`https://${item.platform === 'custom' ? 'example.com/your-profile' : `${item.platform}.com/your-handle`}`}
                                  className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-[#7C3AED] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                                />
                              </div>

                              <div className="flex items-center justify-between gap-3 md:shrink-0">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={item.enabled}
                                  onClick={() =>
                                    handleSocialFieldChange(item.id, 'enabled', !item.enabled)
                                  }
                                  className={`inline-flex min-h-[36px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                                    item.enabled
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-700'
                                  }`}
                                >
                                  <span
                                    className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                                      item.enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-300 justify-start'
                                    }`}
                                  >
                                    <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                                  </span>
                                  <span>{item.enabled ? 'Visible' : 'Hidden'}</span>
                                </button>

                                {hasValidUrl && (
                                  <a
                                    href={normalizeExternalUrl(item.url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Open ${item.label}`}
                                    aria-label={`Test ${item.label} link in new tab`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-purple-200 hover:text-[#7C3AED]"
                                  >
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                  </a>
                                )}

                                {item.is_custom && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCustomSocialLink(item.id)}
                                    aria-label={`Remove ${item.label}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    {/* Add Custom Social Link */}
                    <form
                      onSubmit={handleAddCustomSocialLink}
                      className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-4"
                    >
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          Add Custom Social Link
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-500">
                          Add X (Twitter), Threads, LinkedIn, Discord, or any other custom channel.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-4">
                          <label htmlFor="custom-link-label" className="sr-only">
                            Custom link label
                          </label>
                          <input
                            id="custom-link-label"
                            type="text"
                            maxLength={60}
                            value={newCustomLabel}
                            onChange={(e) => setNewCustomLabel(e.target.value)}
                            placeholder="Platform label (e.g. X / LinkedIn)"
                            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-6">
                          <label htmlFor="custom-link-url" className="sr-only">
                            Custom link URL
                          </label>
                          <input
                            id="custom-link-url"
                            type="url"
                            maxLength={500}
                            value={newCustomUrl}
                            onChange={(e) => setNewCustomUrl(e.target.value)}
                            placeholder="https://..."
                            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3 text-sm font-semibold text-[#7C3AED] transition-colors hover:bg-purple-100 cursor-pointer"
                          >
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            <span>Add</span>
                          </button>
                        </div>
                      </div>
                    </form>
                  </div>
                )}

                {/* ========================================================= */}
                {/* TAB 4: CONTACT EMAIL                                      */}
                {/* ========================================================= */}
                {activeTab === 'email' && (
                  <form
                    onSubmit={handleSaveContactEmail}
                    className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-6"
                  >
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900">
                        Official Contact Email
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        Displayed in the “Connect With Us” section, homepage Contact card, and the dedicated Contact & Legal pages. Clicking opens the visitor’s default email app.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="official-contact-email" className="block text-xs font-semibold text-slate-700">
                        Contact Email Address
                      </label>
                      <input
                        id="official-contact-email"
                        type="email"
                        maxLength={160}
                        value={settingsDraft.contact_email}
                        onChange={(e) =>
                          setSettingsDraft((prev) => ({ ...prev, contact_email: e.target.value }))
                        }
                        placeholder="contact@yourdomain.com"
                        className="min-h-[46px] w-full max-w-lg rounded-xl border border-slate-200 bg-[#F8F9FC] px-4 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]/15"
                      />
                      <p className="text-xs text-slate-500">
                        Leave blank to hide the email button on public pages.
                      </p>
                    </div>

                    {/* Live Preview */}
                    <div className="rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-4 space-y-2">
                      <p className="text-xs font-semibold text-slate-500">Public Link Preview</p>
                      {settingsDraft.contact_email.trim() &&
                      EMAIL_PATTERN.test(settingsDraft.contact_email.trim()) ? (
                        <a
                          href={`mailto:${settingsDraft.contact_email.trim()}`}
                          className="inline-flex items-center gap-2.5 rounded-xl border border-purple-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:text-[#7C3AED]"
                        >
                          <Mail className="h-4 w-4 text-[#7C3AED]" aria-hidden="true" />
                          <span>{settingsDraft.contact_email.trim()}</span>
                        </a>
                      ) : (
                        <p className="text-xs text-slate-500">
                          No valid email entered yet.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-3">
                      {settingsDraft.contact_email && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettingsDraft((prev) => ({ ...prev, contact_email: '' }))
                          }
                          className="inline-flex min-h-[42px] items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingEmail}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer"
                      >
                        {savingEmail ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Save Contact Email</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* ========================================================= */}
                {/* TAB 5: WEBSITE SETTINGS & SECURITY                        */}
                {/* ========================================================= */}
                {activeTab === 'settings' && (
                  <div className="space-y-6">
                    <form
                      onSubmit={handleSaveWebsiteSettings}
                      className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-5"
                    >
                      <div>
                        <h2 className="text-lg font-extrabold text-slate-900">Website Settings</h2>
                        <p className="mt-1 text-sm text-slate-600">
                          Customize branding text and visibility of the Connect With Us section.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label htmlFor="site-name" className="block text-xs font-semibold text-slate-700">
                            Brand Name
                          </label>
                          <input
                            id="site-name"
                            type="text"
                            required
                            maxLength={60}
                            value={settingsDraft.site_name}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({ ...prev, site_name: e.target.value }))
                            }
                            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="social-title" className="block text-xs font-semibold text-slate-700">
                            Social Section Title
                          </label>
                          <input
                            id="social-title"
                            type="text"
                            maxLength={80}
                            value={settingsDraft.social_section_title}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({
                                ...prev,
                                social_section_title: e.target.value,
                              }))
                            }
                            placeholder="Connect With Us"
                            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="social-subtitle" className="block text-xs font-semibold text-slate-700">
                          Social Section Subtitle (Optional)
                        </label>
                        <input
                          id="social-subtitle"
                          type="text"
                          maxLength={200}
                          value={settingsDraft.social_section_subtitle}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              social_section_subtitle: e.target.value,
                            }))
                          }
                          placeholder="Follow official Daxora channels for updates or reach out directly via email."
                          className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="site-tagline" className="block text-xs font-semibold text-slate-700">
                          Custom Tagline (Optional)
                        </label>
                        <input
                          id="site-tagline"
                          type="text"
                          maxLength={160}
                          value={settingsDraft.site_tagline}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({ ...prev, site_tagline: e.target.value }))
                          }
                          placeholder="Leave blank to use the default bilingual tagline"
                          className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <label className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] px-4 py-3.5 cursor-pointer">
                        <div>
                          <span className="block text-sm font-semibold text-slate-900">
                            Show “Connect With Us” section on homepage
                          </span>
                          <span className="block text-xs text-slate-500">
                            Appears immediately below the downloader card and above How It Works when enabled links or email are configured.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={settingsDraft.show_social_section}
                          onChange={(e) =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              show_social_section: e.target.checked,
                            }))
                          }
                          className="h-5 w-5 rounded border-slate-300 text-[#7C3AED] focus:ring-[#7C3AED]"
                        />
                      </label>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingWebsite}
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#4F46E5] px-5 text-sm font-semibold text-white transition-all hover:brightness-110 disabled:opacity-60 cursor-pointer"
                        >
                          {savingWebsite ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Save className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>Save Website Settings</span>
                        </button>
                      </div>
                    </form>

                    {/* Admin Password / Security Management */}
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 space-y-5">
                      <div className="flex items-center gap-2.5">
                        <KeyRound className="h-5 w-5 text-[#7C3AED]" aria-hidden="true" />
                        <h3 className="text-base font-bold text-slate-900">
                          Administrator Security
                        </h3>
                      </div>

                      {config?.meta.env_managed_auth ? (
                        <p className="rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-4 text-sm text-slate-600">
                          Admin login is locked to the server-side{' '}
                          <code className="font-mono text-xs font-semibold text-slate-800">
                            ADMIN_PASSWORD
                          </code>{' '}
                          environment variable. To change your password, update that secret in your Render dashboard and restart the service.
                        </p>
                      ) : (
                        <form onSubmit={handleChangePassword} className="space-y-4">
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div className="space-y-1.5">
                              <label htmlFor="current-pwd" className="block text-xs font-semibold text-slate-700">
                                Current Password
                              </label>
                              <input
                                id="current-pwd"
                                type="password"
                                autoComplete="current-password"
                                required
                                value={currentPwd}
                                onChange={(e) => setCurrentPwd(e.target.value)}
                                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="new-pwd" className="block text-xs font-semibold text-slate-700">
                                New Password (min. 10 chars)
                              </label>
                              <input
                                id="new-pwd"
                                type="password"
                                autoComplete="new-password"
                                required
                                minLength={10}
                                value={newPwd}
                                onChange={(e) => setNewPwd(e.target.value)}
                                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label htmlFor="confirm-new-pwd" className="block text-xs font-semibold text-slate-700">
                                Confirm New Password
                              </label>
                              <input
                                id="confirm-new-pwd"
                                type="password"
                                autoComplete="new-password"
                                required
                                minLength={10}
                                value={confirmNewPwd}
                                onChange={(e) => setConfirmNewPwd(e.target.value)}
                                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-[#F8F9FC] px-3.5 text-sm text-slate-900 focus:border-[#7C3AED] focus:bg-white focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={changingPwd}
                              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                            >
                              {changingPwd && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              )}
                              <span>Update Password</span>
                            </button>
                          </div>
                        </form>
                      )}
                    </section>
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
