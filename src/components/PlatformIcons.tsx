import { useId } from 'react';
import type { SupportedPlatform } from '../types/video';

interface IconProps {
  className?: string;
}

export function BrandMark({ className = 'w-8 h-8' }: IconProps) {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="2"
          y1="2"
          x2="34"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#EC4899" />
          <stop offset="0.52" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="10" fill={`url(#${gradId})`} />
      <path
        d="M18 10.5V21.25M18 21.25L13.5 16.75M18 21.25L22.5 16.75M12.25 25H23.75"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function YouTubeIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M22.54 6.42a2.78 2.78 0 0 0-1.95-1.96C18.88 4 12 4 12 4s-6.88 0-8.59.46a2.78 2.78 0 0 0-1.95 1.96A29 29 0 0 0 1 12a29 29 0 0 0 .46 5.58 2.78 2.78 0 0 0 1.95 1.96C5.12 20 12 20 12 20s6.88 0 8.59-.46a2.78 2.78 0 0 0 1.95-1.96A29 29 0 0 0 23 12a29 29 0 0 0-.46-5.58Z"
        fill="#EF4444"
      />
      <path d="M9.75 15.02 15.5 12 9.75 8.98v6.04Z" fill="#FFFFFF" />
    </svg>
  );
}

export function InstagramIcon({ className = 'w-5 h-5' }: IconProps) {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={gradId} x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F59E0B" />
          <stop offset="0.5" stopColor="#EC4899" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill={`url(#${gradId})`} />
      <rect x="6.5" y="6.5" width="11" height="11" rx="3" stroke="#FFFFFF" strokeWidth="1.75" />
      <circle cx="12" cy="12" r="2.6" stroke="#FFFFFF" strokeWidth="1.75" />
      <circle cx="15.4" cy="8.6" r="0.9" fill="#FFFFFF" />
    </svg>
  );
}

export function FacebookIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="10" fill="#2563EB" />
      <path
        d="M15.1 12.6l.4-2.6h-2.5V8.3c0-.72.35-1.42 1.48-1.42h1.15V4.65S14.58 4.47 13.6 4.47c-2.08 0-3.44 1.26-3.44 3.54V10H7.88v2.6h2.28v6.3c.46.07.93.1 1.41.1.48 0 .95-.03 1.41-.1v-6.3h2.12Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function PlatformIcon({
  platform,
  className = 'w-5 h-5',
}: {
  platform: SupportedPlatform;
  className?: string;
}) {
  if (platform === 'youtube') return <YouTubeIcon className={className} />;
  if (platform === 'instagram') return <InstagramIcon className={className} />;
  return <FacebookIcon className={className} />;
}
