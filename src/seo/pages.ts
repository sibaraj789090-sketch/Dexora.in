import type { Language, SupportedPlatform } from '../types/video';

export const CANONICAL_ORIGIN = 'https://www.daxora.in';
export const SITE_NAME = 'Daxora';
export const DEFAULT_LASTMOD = '2026-11-29';

export type PageRoutePath =
  | '/'
  | '/youtube-video-downloader'
  | '/instagram-reels-downloader'
  | '/facebook-video-downloader';

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface SeoPageConfig {
  path: PageRoutePath;
  platform: SupportedPlatform | null;
  canonicalUrl: string;
  title: string;
  description: string;
  h1: string;
  lastmod: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
  breadcrumbLabel: string;
  shortNavLabel: string;
}

export interface PlatformLandingLocalizedContent {
  eyebrow: string;
  h1: string;
  subtitle: string;
  supporting: string;
  inputPlaceholder: string;
  overviewHeading: string;
  overviewParagraphs: string[];
  capabilitiesHeading: string;
  capabilities: Array<{
    title: string;
    description: string;
  }>;
  supportedLinksHeading: string;
  supportedLinksNote: string;
  supportedLinkExamples: string[];
  stepsHeading: string;
  stepsSubtitle: string;
  steps: Array<{
    number: string;
    title: string;
    description: string;
  }>;
  faqHeading: string;
  faqSubtitle: string;
  faqs: SeoFaqItem[];
  noticeHeading: string;
  noticeBody: string;
  relatedHeading: string;
  relatedSubtitle: string;
  homeLinkLabel: string;
  homeLinkDescription: string;
}

export const SEO_PAGES: readonly SeoPageConfig[] = [
  {
    path: '/',
    platform: null,
    canonicalUrl: `${CANONICAL_ORIGIN}/`,
    title: 'Daxora – Video Downloader for YouTube, Reels & Facebook',
    description:
      'Download publicly accessible videos from YouTube, Instagram Reels, and Facebook in MP4 or audio formats right in your browser with Daxora.',
    h1: 'Social Media Video Downloader',
    lastmod: DEFAULT_LASTMOD,
    changefreq: 'weekly',
    priority: '1.0',
    breadcrumbLabel: 'Home',
    shortNavLabel: 'All Platforms',
  },
  {
    path: '/youtube-video-downloader',
    platform: 'youtube',
    canonicalUrl: `${CANONICAL_ORIGIN}/youtube-video-downloader`,
    title: 'YouTube Video Downloader – Save MP4 & Audio | Daxora',
    description:
      'Analyze and download publicly accessible YouTube videos and Shorts in MP4 or M4A audio formats directly in your browser. Fast, mobile-friendly, no login.',
    h1: 'YouTube Video Downloader',
    lastmod: DEFAULT_LASTMOD,
    changefreq: 'weekly',
    priority: '0.9',
    breadcrumbLabel: 'YouTube Video Downloader',
    shortNavLabel: 'YouTube Downloader',
  },
  {
    path: '/instagram-reels-downloader',
    platform: 'instagram',
    canonicalUrl: `${CANONICAL_ORIGIN}/instagram-reels-downloader`,
    title: 'Instagram Reels Downloader with Audio (MP4) | Daxora',
    description:
      'Download publicly accessible Instagram Reels and video posts in MP4 with original audio preserved. Automatic FFmpeg audio merging, mobile-ready, no login.',
    h1: 'Instagram Reels Downloader',
    lastmod: DEFAULT_LASTMOD,
    changefreq: 'weekly',
    priority: '0.9',
    breadcrumbLabel: 'Instagram Reels Downloader',
    shortNavLabel: 'Instagram Reels',
  },
  {
    path: '/facebook-video-downloader',
    platform: 'facebook',
    canonicalUrl: `${CANONICAL_ORIGIN}/facebook-video-downloader`,
    title: 'Facebook Video & Reels Downloader in MP4 | Daxora',
    description:
      'Save publicly accessible Facebook Watch videos, Reels, and fb.watch clips in HD or SD MP4 directly to your phone or computer with Daxora.',
    h1: 'Facebook Video Downloader',
    lastmod: DEFAULT_LASTMOD,
    changefreq: 'weekly',
    priority: '0.9',
    breadcrumbLabel: 'Facebook Video Downloader',
    shortNavLabel: 'Facebook Downloader',
  },
] as const;

export const PLATFORM_TO_PATH: Record<SupportedPlatform, PageRoutePath> = {
  youtube: '/youtube-video-downloader',
  instagram: '/instagram-reels-downloader',
  facebook: '/facebook-video-downloader',
};

export function normalizeRoutePath(pathname: string): PageRoutePath {
  const cleaned = (pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const match = SEO_PAGES.find((page) => page.path === cleaned);
  return match ? match.path : '/';
}

export function getSeoPageByPath(pathname: string): SeoPageConfig {
  const normalized = normalizeRoutePath(pathname);
  return SEO_PAGES.find((page) => page.path === normalized) || SEO_PAGES[0];
}

export const PLATFORM_LANDING_CONTENT: Record<
  SupportedPlatform,
  Record<Language, PlatformLandingLocalizedContent>
> = {
  youtube: {
    en: {
      eyebrow: 'YouTube MP4 & Audio Saver',
      h1: 'YouTube Video Downloader',
      subtitle:
        'Paste a publicly accessible YouTube video or Shorts link to inspect real available resolutions and download in MP4 or audio-only format.',
      supporting: 'MP4 video up to available HD · Audio-only M4A · Works on mobile & desktop',
      inputPlaceholder: 'Paste a public YouTube URL (e.g. youtube.com/watch?v=... or youtu.be/...)',
      overviewHeading: 'Save Public YouTube Videos Without Installing Extra Software',
      overviewParagraphs: [
        'Daxora inspects the real streams provided by YouTube for any publicly accessible video or Shorts link and lets you choose the exact resolution or audio track before downloading. You can save videos you created, licensed clips, or public educational content directly from your browser on Android, iOS, Windows, or macOS.',
        'When YouTube serves high-definition video and audio as separate streams (such as 720p HD or 1080p Full HD), our backend automatically merges them with FFmpeg into a single playable MP4 file with AAC-compatible audio while showing live download progress.',
      ],
      capabilitiesHeading: 'What Daxora Supports for YouTube',
      capabilities: [
        {
          title: 'Real Quality Selection',
          description:
            'Inspect actual resolutions returned for the link—such as 360p, 720p HD, 1080p Full HD, or higher—along with estimated file sizes before downloading.',
        },
        {
          title: 'Automatic Audio + Video Merging',
          description:
            'High-definition YouTube streams that separate video and audio are merged on the server via FFmpeg so your MP4 plays with sound on every device.',
        },
        {
          title: 'Audio-Only Extraction',
          description:
            'Switch to the Audio Only tab after analyzing a link to save the available audio stream (such as M4A) when you do not need video.',
        },
        {
          title: 'Safe File Size & Direct Streaming',
          description:
            'Files up to 250 MB are streamed directly to your browser with live progress, and temporary server files are deleted automatically.',
        },
      ],
      supportedLinksHeading: 'Supported YouTube Link Formats',
      supportedLinksNote:
        'Copy the share link from the YouTube app or browser address bar in any of these formats:',
      supportedLinkExamples: [
        'https://www.youtube.com/watch?v=VIDEO_ID',
        'https://youtu.be/VIDEO_ID',
        'https://www.youtube.com/shorts/VIDEO_ID',
        'https://m.youtube.com/watch?v=VIDEO_ID',
      ],
      stepsHeading: 'How to Download a YouTube Video',
      stepsSubtitle: 'Four quick steps in any mobile or desktop browser.',
      steps: [
        {
          number: '01',
          title: 'Copy the YouTube link',
          description:
            'Open the public YouTube video or Short, tap Share, and choose Copy link (or copy the URL from your browser bar).',
        },
        {
          number: '02',
          title: 'Paste and analyze on Daxora',
          description:
            'Tap Paste in the input box above and press Download. Daxora reads the video title, thumbnail, duration, and available formats.',
        },
        {
          number: '03',
          title: 'Choose video quality or audio',
          description:
            'Select your preferred MP4 resolution from the Video tab, or switch to the Audio Only tab to pick an available audio bitrate.',
        },
        {
          number: '04',
          title: 'Save the file to your device',
          description:
            'Press Download to prepare and merge the selected stream. Once progress reaches 100%, your browser saves the file automatically.',
        },
      ],
      faqHeading: 'YouTube Downloader FAQs',
      faqSubtitle: 'Clear answers about supported formats, limits, and platform rules.',
      faqs: [
        {
          question: 'Which YouTube video formats and resolutions are available?',
          answer:
            'Daxora lists only the actual formats returned for that specific public video—commonly 360p, 480p, 720p HD, 1080p Full HD MP4 (merged with audio when needed), plus audio-only streams like M4A.',
        },
        {
          question: 'Can I download YouTube Shorts with Daxora?',
          answer:
            'Yes. Public YouTube Shorts URLs (youtube.com/shorts/...) are detected automatically and work the same way as standard watch links.',
        },
        {
          question: 'Why did a YouTube link fail or show a platform restriction notice?',
          answer:
            'Daxora only downloads publicly accessible, non-DRM videos. Private videos, members-only uploads, age-restricted videos, active live streams, or temporary YouTube rate limits on shared server IPs cannot be bypassed.',
        },
        {
          question: 'Is there a file size limit for YouTube downloads?',
          answer:
            'Yes. To keep processing fast and reliable, single downloads are limited to 250 MB. If a higher resolution exceeds 250 MB, choose a smaller quality option from the list.',
        },
        {
          question: 'Do I need to sign in to a Google or YouTube account?',
          answer:
            'No. Daxora never asks for your Google account, password, or browser cookies. All public link processing happens anonymously without user registration.',
        },
      ],
      noticeHeading: 'Authorized & Public Content Only',
      noticeBody:
        'Only download YouTube videos you own, have permission to use, or are permitted to save under applicable licenses and platform terms. Daxora does not bypass DRM, paywalls, or private account controls.',
      relatedHeading: 'Explore More Daxora Downloaders',
      relatedSubtitle: 'Switch to another supported platform or return to the all-in-one homepage.',
      homeLinkLabel: 'Daxora All-in-One Video Downloader',
      homeLinkDescription:
        'Return to the main Daxora homepage to analyze links from YouTube, Instagram, or Facebook in one place.',
    },
    hi: {
      eyebrow: 'YouTube MP4 और ऑडियो सेवर',
      h1: 'YouTube वीडियो डाउनलोडर',
      subtitle:
        'किसी भी पब्लिक YouTube वीडियो या Shorts लिंक को पेस्ट करें, उपलब्ध क्वालिटी देखें और सीधे MP4 या ऑडियो में सेव करें।',
      supporting: 'उपलब्ध HD तक MP4 वीडियो · ऑडियो-ओनली M4A · मोबाइल और डेस्कटॉप पर काम करता है',
      inputPlaceholder: 'पब्लिक YouTube लिंक पेस्ट करें (जैसे youtube.com/watch?v=... या youtu.be/...)',
      overviewHeading: 'बिना किसी अतिरिक्त ऐप के पब्लिक YouTube वीडियो सेव करें',
      overviewParagraphs: [
        'Daxora किसी भी पब्लिक YouTube वीडियो या Shorts के वास्तविक उपलब्ध फॉर्मेट दिखाता है ताकि आप डाउनलोड से पहले सही रेज़ोल्यूशन या ऑडियो चुन सकें। यह Android, iOS, Windows और macOS ब्राउज़र में सीधे काम करता है।',
        'जब YouTube 720p HD या 1080p Full HD वीडियो और ऑडियो अलग-अलग स्ट्रीम में देता है, तो हमारा सर्वर FFmpeg से दोनों को ऑटोमैटिक मर्ज करके साफ़ ऑडियो वाला MP4 तैयार करता है।',
      ],
      capabilitiesHeading: 'YouTube के लिए Daxora की वास्तविक सुविधाएँ',
      capabilities: [
        {
          title: 'वास्तविक क्वालिटी चुनाव',
          description:
            'लिंक के लिए उपलब्ध असली रेज़ोल्यूशन (जैसे 360p, 720p HD, 1080p Full HD) और अनुमानित फाइल साइज़ पहले से देखें।',
        },
        {
          title: 'ऑटोमैटिक ऑडियो + वीडियो मर्जिंग',
          description:
            'HD YouTube स्ट्रीम को सर्वर पर FFmpeg द्वारा ऑडियो के साथ मर्ज किया जाता है ताकि वीडियो हर डिवाइस पर आवाज़ के साथ चले।',
        },
        {
          title: 'ऑडियो-ओनली डाउनलोड',
          description:
            'अगर आपको केवल ऑडियो चाहिए, तो Audio Only टैब पर स्विच करके उपलब्ध M4A या ऑडियो फॉर्मेट सेव करें।',
        },
        {
          title: 'सुरक्षित 250 MB सीमा और डायरेक्ट सेव',
          description:
            '250 MB तक की फाइलें लाइव प्रोग्रेस के साथ सीधे आपके ब्राउज़र में सेव होती हैं और अस्थायी फाइलें अपने आप हट जाती हैं।',
        },
      ],
      supportedLinksHeading: 'सपोर्टेड YouTube लिंक फॉर्मेट',
      supportedLinksNote: 'YouTube ऐप या ब्राउज़र से इनमें से कोई भी पब्लिक लिंक कॉपी करें:',
      supportedLinkExamples: [
        'https://www.youtube.com/watch?v=VIDEO_ID',
        'https://youtu.be/VIDEO_ID',
        'https://www.youtube.com/shorts/VIDEO_ID',
        'https://m.youtube.com/watch?v=VIDEO_ID',
      ],
      stepsHeading: 'YouTube वीडियो कैसे डाउनलोड करें',
      stepsSubtitle: 'चार आसान चरणों में वीडियो सेव करें।',
      steps: [
        {
          number: '01',
          title: 'YouTube लिंक कॉपी करें',
          description: 'पब्लिक YouTube वीडियो या Short खोलें, Share पर टैप करें और Copy link चुनें।',
        },
        {
          number: '02',
          title: 'Daxora में पेस्ट और एनालाइज़ करें',
          description: 'ऊपर दिए बॉक्स में पेस्ट करें और Download दबाएँ। उपलब्ध फॉर्मेट तुरंत दिख जाएँगे।',
        },
        {
          number: '03',
          title: 'क्वालिटी या ऑडियो चुनें',
          description: 'Video टैब से MP4 क्वालिटी चुनें या Audio Only टैब से ऑडियो चुनें।',
        },
        {
          number: '04',
          title: 'डिवाइस में फाइल सेव करें',
          description: 'Download पर टैप करें। प्रोसेसिंग 100% होते ही फाइल आपके डिवाइस में सेव हो जाएगी।',
        },
      ],
      faqHeading: 'YouTube डाउनलोडर से जुड़े सवाल',
      faqSubtitle: 'फॉर्मेट, सीमा और उपयोग से जुड़े स्पष्ट उत्तर।',
      faqs: [
        {
          question: 'कौन से YouTube फॉर्मेट और क्वालिटी मिलती हैं?',
          answer:
            'Daxora वीडियो के लिए उपलब्ध असली फॉर्मेट दिखाता है—आमतौर पर 360p, 720p HD, 1080p Full HD MP4 और ऑडियो-ओनली M4A।',
        },
        {
          question: 'क्या YouTube Shorts भी डाउनलोड हो सकते हैं?',
          answer:
            'हाँ, पब्लिक YouTube Shorts लिंक (youtube.com/shorts/...) ऑटोमैटिक पहचान लिए जाते हैं।',
        },
        {
          question: 'कुछ YouTube लिंक क्यों नहीं खुलते?',
          answer:
            'प्राइवेट, मेंबर्स-ओनली, एज-रिस्ट्रिक्टेड, DRM-प्रोटेक्टेड या लाइव वीडियो डाउनलोड नहीं किए जाते। कभी-कभी प्लेटफॉर्म की अस्थायी रेट लिमिट भी लागू हो सकती है।',
        },
        {
          question: 'फाइल साइज़ की सीमा क्या है?',
          answer:
            'एक फाइल की अधिकतम सीमा 250 MB है। बड़ी फाइल के लिए कम रेज़ोल्यूशन चुनें।',
        },
        {
          question: 'क्या लॉगिन की ज़रूरत होती है?',
          answer:
            'नहीं, पब्लिक वीडियो के लिए किसी लॉगिन या अकाउंट की आवश्यकता नहीं है।',
        },
      ],
      noticeHeading: 'केवल पब्लिक और अधिकृत सामग्री',
      noticeBody:
        'कृपया केवल वही वीडियो डाउनलोड करें जिनका अधिकार आपके पास है या जिन्हें सेव करने की अनुमति है। Daxora प्राइवेट या DRM सुरक्षा को बायपास नहीं करता।',
      relatedHeading: 'अन्य Daxora डाउनलोडर देखें',
      relatedSubtitle: 'दूसरे सपोर्टेड प्लेटफॉर्म या मुख्य होमपेज पर जाएँ।',
      homeLinkLabel: 'Daxora ऑल-इन-वन वीडियो डाउनलोडर',
      homeLinkDescription:
        'एक ही जगह YouTube, Instagram और Facebook वीडियो डाउनलोड करने के लिए मुख्य होमपेज पर जाएँ।',
    },
  },
  instagram: {
    en: {
      eyebrow: 'Instagram Reels MP4 + Audio',
      h1: 'Instagram Reels Downloader',
      subtitle:
        'Save publicly accessible Instagram Reels and video posts in MP4 with verified audio intact. Works directly in mobile and desktop browsers.',
      supporting: 'HD MP4 with verified AAC audio · Original MP4 & M4A audio · No Instagram login',
      inputPlaceholder: 'Paste a public Instagram Reel URL (e.g. instagram.com/reel/...)',
      overviewHeading: 'Download Public Instagram Reels With Original Audio Preserved',
      overviewParagraphs: [
        'Many Reels downloaders save muted files because Instagram often separates high-definition video and audio into different DASH streams. Daxora inspects both video and audio tracks, merges them via FFmpeg into an MP4 container, and verifies the final file with FFprobe before sending it to your browser.',
        'You can choose between merged HD MP4 quality, the combined original MP4 stream when provided, or an audio-only M4A track—directly in Chrome, Safari, or any mobile browser without signing in to Instagram.',
      ],
      capabilitiesHeading: 'What Daxora Supports for Instagram Reels',
      capabilities: [
        {
          title: 'Verified Audio in Every Reel MP4',
          description:
            'Our server merges separate Instagram video and AAC audio streams with FFmpeg and checks the output with FFprobe so your saved Reel plays with sound.',
        },
        {
          title: 'HD Merged & Combined Original MP4',
          description:
            'Choose full available HD resolution (such as 720p or 1080p/1280p) or pick the combined Original MP4 option when offered by Instagram.',
        },
        {
          title: 'Reel Audio Extraction (M4A)',
          description:
            'Switch to the Audio Only tab to save the accessible audio track from a public Reel in M4A format.',
        },
        {
          title: 'Share Links & Standard Reel URLs',
          description:
            'Supports /reel/, /reels/, /share/reel/, /p/, and /tv/ public video links copied directly from the Instagram app.',
        },
      ],
      supportedLinksHeading: 'Supported Instagram Link Formats',
      supportedLinksNote:
        'Copy a public video or Reel link from Instagram using any of these URL formats:',
      supportedLinkExamples: [
        'https://www.instagram.com/reel/SHORTCODE/',
        'https://www.instagram.com/reels/SHORTCODE/',
        'https://www.instagram.com/p/SHORTCODE/',
        'https://www.instagram.com/share/reel/SHORTCODE/',
      ],
      stepsHeading: 'How to Download an Instagram Reel',
      stepsSubtitle: 'Save a public Reel with sound in four simple steps.',
      steps: [
        {
          number: '01',
          title: 'Copy the Instagram Reel link',
          description:
            'Open the public Reel in Instagram, tap the Share (paper plane) or three-dot icon, and select Copy link.',
        },
        {
          number: '02',
          title: 'Paste the link into Daxora',
          description:
            'Tap Paste in the box above and click Download. Daxora checks the public Reel and loads its real video and audio options.',
        },
        {
          number: '03',
          title: 'Pick MP4 quality or Audio Only',
          description:
            'Select an HD MP4 option (with merged audio), Original MP4, or switch to the Audio Only tab to save just the sound.',
        },
        {
          number: '04',
          title: 'Download to your gallery or files',
          description:
            'Click Download and wait a few seconds while video and audio are merged and verified. Your browser saves the MP4 automatically.',
        },
      ],
      faqHeading: 'Instagram Reels Downloader FAQs',
      faqSubtitle: 'Honest answers about audio, public visibility, and supported Instagram links.',
      faqs: [
        {
          question: 'Will my downloaded Instagram Reel have sound?',
          answer:
            'Yes, whenever Instagram provides an accessible audio stream for the Reel. Daxora merges separate audio and video tracks using FFmpeg, preserves AAC audio compatibility for iOS and Android playback, and verifies the final MP4 with FFprobe.',
        },
        {
          question: 'Why does Daxora sometimes say a Reel has no accessible audio stream?',
          answer:
            'If a Reel was uploaded silently or Instagram withholds its audio track from unauthenticated access, Daxora reports that clearly instead of pretending the download succeeded with a muted video.',
        },
        {
          question: 'Can I download Reels from private Instagram accounts?',
          answer:
            'No. Daxora only works with publicly accessible Reels and posts. It does not ask for your Instagram login and does not bypass private account or login restrictions.',
        },
        {
          question: 'Are Instagram photo posts or image carousels supported?',
          answer:
            'Daxora is a video downloader. If a link points to an image-only post with no video stream, you will see a clear message explaining that no downloadable video was found.',
        },
        {
          question: 'Can I use this on Android and iPhone without installing an app?',
          answer:
            'Yes. It runs directly in mobile browsers like Chrome and Safari, and you can optionally install Daxora to your home screen as a lightweight PWA.',
        },
      ],
      noticeHeading: 'Respect Creator Rights & Privacy',
      noticeBody:
        'Only save public Instagram Reels that you own or have permission to download. Daxora respects Instagram privacy controls and never bypasses logins or private accounts.',
      relatedHeading: 'Explore More Daxora Downloaders',
      relatedSubtitle: 'Download from YouTube or Facebook, or open the main Daxora homepage.',
      homeLinkLabel: 'Daxora All-in-One Video Downloader',
      homeLinkDescription:
        'Return to the main Daxora homepage to download public videos from YouTube, Instagram, and Facebook.',
    },
    hi: {
      eyebrow: 'Instagram Reels MP4 + ऑडियो',
      h1: 'Instagram Reels डाउनलोडर',
      subtitle:
        'पब्लिक Instagram Reels और वीडियो पोस्ट को असली ऑडियो के साथ MP4 में सेव करें। मोबाइल और डेस्कटॉप ब्राउज़र में सीधे काम करता है।',
      supporting: 'वेरिफाइड AAC ऑडियो के साथ HD MP4 · Original MP4 और M4A · लॉगिन की ज़रूरत नहीं',
      inputPlaceholder: 'पब्लिक Instagram Reel लिंक पेस्ट करें (जैसे instagram.com/reel/...)',
      overviewHeading: 'असली ऑडियो के साथ पब्लिक Instagram Reels डाउनलोड करें',
      overviewParagraphs: [
        'कई टूल्स से डाउनलोड की गई Reels म्यूट हो जाती हैं क्योंकि Instagram अक्सर HD वीडियो और ऑडियो अलग स्ट्रीम में देता है। Daxora दोनों ट्रैक को FFmpeg से मर्ज करता है और FFprobe से ऑडियो की जाँच करने के बाद ही MP4 फाइल देता है।',
        'आप बिना Instagram लॉगिन किए सीधे Chrome या Safari में मर्ज्ड HD MP4, Original MP4 या ऑडियो-ओनली M4A चुन सकते हैं।',
      ],
      capabilitiesHeading: 'Instagram Reels के लिए Daxora की सुविधाएँ',
      capabilities: [
        {
          title: 'हर Reel MP4 में वेरिफाइड ऑडियो',
          description:
            'सर्वर पर FFmpeg द्वारा वीडियो और AAC ऑडियो मर्ज किए जाते हैं और FFprobe से जाँचा जाता है कि फाइल में आवाज़ मौजूद है।',
        },
        {
          title: 'HD मर्ज्ड और Original MP4 विकल्प',
          description:
            'उपलब्ध HD रेज़ोल्यूशन चुनें या Instagram द्वारा दिया गया कंबाइंड Original MP4 सीधे सेव करें।',
        },
        {
          title: 'Reel ऑडियो (M4A) सेव करें',
          description:
            'Audio Only टैब से पब्लिक Reel का उपलब्ध ऑडियो ट्रैक M4A फॉर्मेट में डाउनलोड करें।',
        },
        {
          title: 'सभी पब्लिक Reel लिंक फॉर्मेट',
          description:
            'Instagram ऐप से कॉपी किए गए /reel/, /reels/, /share/reel/, /p/ और /tv/ पब्लिक वीडियो लिंक सपोर्ट करता है।',
        },
      ],
      supportedLinksHeading: 'सपोर्टेड Instagram लिंक फॉर्मेट',
      supportedLinksNote: 'Instagram ऐप से इनमें से कोई भी पब्लिक वीडियो या Reel लिंक कॉपी करें:',
      supportedLinkExamples: [
        'https://www.instagram.com/reel/SHORTCODE/',
        'https://www.instagram.com/reels/SHORTCODE/',
        'https://www.instagram.com/p/SHORTCODE/',
        'https://www.instagram.com/share/reel/SHORTCODE/',
      ],
      stepsHeading: 'Instagram Reel कैसे डाउनलोड करें',
      stepsSubtitle: 'चार आसान चरणों में ऑडियो के साथ Reel सेव करें।',
      steps: [
        {
          number: '01',
          title: 'Reel का लिंक कॉपी करें',
          description: 'Instagram में पब्लिक Reel खोलें, Share आइकन पर टैप करें और Copy link चुनें।',
        },
        {
          number: '02',
          title: 'Daxora में पेस्ट करें',
          description: 'ऊपर दिए बॉक्स में लिंक पेस्ट करें और Download पर टैप करें।',
        },
        {
          number: '03',
          title: 'MP4 क्वालिटी या ऑडियो चुनें',
          description: 'अपनी पसंद की HD MP4 क्वालिटी, Original MP4 या Audio Only विकल्प चुनें।',
        },
        {
          number: '04',
          title: 'गैलरी या फाइल्स में सेव करें',
          description: 'Download दबाएँ। ऑडियो-वीडियो मर्ज होते ही MP4 फाइल आपके डिवाइस में सेव हो जाएगी।',
        },
      ],
      faqHeading: 'Instagram Reels डाउनलोडर से जुड़े सवाल',
      faqSubtitle: 'ऑडियो, पब्लिक प्राइवेसी और सपोर्टेड लिंक के बारे में जानकारी।',
      faqs: [
        {
          question: 'क्या डाउनलोड की गई Reel में आवाज़ रहेगी?',
          answer:
            'हाँ, जब तक Instagram उस पब्लिक Reel का ऑडियो उपलब्ध कराता है, Daxora FFmpeg से ऑडियो-वीडियो मर्ज करके और FFprobe से जाँचकर AAC ऑडियो वाला MP4 देता है।',
        },
        {
          question: 'कभी-कभी ऑडियो न मिलने का संदेश क्यों दिखता है?',
          answer:
            'यदि Reel वास्तव में म्यूट है या Instagram ने उस लिंक के लिए ऑडियो एक्सेस नहीं दिया, तो Daxora म्यूट फाइल देने के बजाय स्पष्ट संदेश दिखाता है।',
        },
        {
          question: 'क्या प्राइवेट अकाउंट की Reels डाउनलोड हो सकती हैं?',
          answer:
            'नहीं, केवल पब्लिक Reels ही सपोर्टेड हैं। Daxora लॉगिन या प्राइवेट अकाउंट सुरक्षा को बायपास नहीं करता।',
        },
        {
          question: 'क्या फोटो पोस्ट भी डाउनलोड होती हैं?',
          answer:
            'Daxora केवल वीडियो डाउनलोडर है। फोटो पोस्ट का लिंक डालने पर आपको स्पष्ट सूचना दिखेगी।',
        },
        {
          question: 'क्या यह Android और iPhone दोनों पर काम करता है?',
          answer:
            'हाँ, यह सीधे मोबाइल ब्राउज़र में चलता है और आप चाहें तो इसे PWA के रूप में होम स्क्रीन पर जोड़ सकते हैं।',
        },
      ],
      noticeHeading: 'कंटेंट अधिकार और प्राइवेसी का सम्मान करें',
      noticeBody:
        'केवल वही पब्लिक Reels डाउनलोड करें जिनका अधिकार या अनुमति आपके पास हो। Daxora प्राइवेट या लॉगिन-आवश्यक कंटेंट को बायपास नहीं करता।',
      relatedHeading: 'अन्य Daxora डाउनलोडर देखें',
      relatedSubtitle: 'YouTube या Facebook वीडियो डाउनलोडर खोलें या मुख्य होमपेज पर जाएँ।',
      homeLinkLabel: 'Daxora ऑल-इन-वन वीडियो डाउनलोडर',
      homeLinkDescription:
        'YouTube, Instagram और Facebook वीडियो एक ही जगह डाउनलोड करने के लिए मुख्य होमपेज पर जाएँ।',
    },
  },
  facebook: {
    en: {
      eyebrow: 'Facebook Watch & Reels MP4',
      h1: 'Facebook Video Downloader',
      subtitle:
        'Paste a publicly accessible Facebook Watch video, Reel, or fb.watch link to save it in HD or SD MP4 with audio directly in your browser.',
      supporting: 'HD & SD MP4 with audio · Supports Watch, Reels & fb.watch · Mobile-friendly',
      inputPlaceholder: 'Paste a public Facebook video URL (e.g. facebook.com/watch/?v=... or fb.watch/...)',
      overviewHeading: 'Save Public Facebook Videos and Reels Directly in Your Browser',
      overviewParagraphs: [
        'Daxora makes it simple to save publicly shared Facebook Watch videos, page uploads, and Facebook Reels as standard MP4 files. Paste the link, preview the title and available quality options, and download straight to your phone or computer.',
        'Every video is verified for MP4 playback compatibility (with AAC audio preserved) and streamed directly from our processing server with real-time progress—without requiring you to log in to Facebook.',
      ],
      capabilitiesHeading: 'What Daxora Supports for Facebook',
      capabilities: [
        {
          title: 'HD & SD MP4 Quality Options',
          description:
            'View the actual video resolutions returned by Facebook for that public post—such as HD 720p or Standard SD MP4—and pick what fits your connection.',
        },
        {
          title: 'Watch, Reels & Short Links',
          description:
            'Works with facebook.com/watch links, Facebook Reels (/reel/), public page videos (/videos/), mobile links (m.facebook.com), and fb.watch URLs.',
        },
        {
          title: 'Verified Audio + Video Playback',
          description:
            'Output MP4 files preserve original audio tracks (or merge separate streams when needed) so saved videos play smoothly on Android, iPhone, and desktop.',
        },
        {
          title: 'No Login & Automatic Cleanup',
          description:
            'No Facebook account sign-in is required for public links. Files up to 250 MB stream directly, and temporary server files expire automatically.',
        },
      ],
      supportedLinksHeading: 'Supported Facebook Link Formats',
      supportedLinksNote:
        'Copy any public Facebook video link from the Facebook app or website in these formats:',
      supportedLinkExamples: [
        'https://www.facebook.com/watch/?v=VIDEO_ID',
        'https://www.facebook.com/reel/REEL_ID',
        'https://www.facebook.com/PAGE/videos/VIDEO_ID',
        'https://fb.watch/SHORT_CODE/',
      ],
      stepsHeading: 'How to Download a Facebook Video',
      stepsSubtitle: 'Four simple steps to save a public Facebook video or Reel.',
      steps: [
        {
          number: '01',
          title: 'Copy the Facebook video link',
          description:
            'Open the public Facebook video or Reel, tap Share, and select Copy link from the menu.',
        },
        {
          number: '02',
          title: 'Paste into Daxora and analyze',
          description:
            'Tap Paste in the input box above and press Download. Daxora checks the link and displays the available MP4 options.',
        },
        {
          number: '03',
          title: 'Select your preferred quality',
          description:
            'Pick HD or Standard quality from the list (or an audio track if available for that video).',
        },
        {
          number: '04',
          title: 'Save the MP4 to your device',
          description:
            'Press Download to prepare the file. As soon as progress completes, your browser downloads the MP4 directly.',
        },
      ],
      faqHeading: 'Facebook Video Downloader FAQs',
      faqSubtitle: 'Common questions about public Facebook videos, Reels, and privacy.',
      faqs: [
        {
          question: 'Can I download Facebook Reels and fb.watch links?',
          answer:
            'Yes. Daxora accepts public facebook.com/reel/ links, facebook.com/watch/ links, page /videos/ URLs, and fb.watch short links.',
        },
        {
          question: 'Why can some Facebook videos not be downloaded?',
          answer:
            'Facebook videos shared only with Friends, inside private groups, or requiring a Facebook login cannot be accessed. Daxora only downloads publicly accessible videos and does not bypass privacy controls.',
        },
        {
          question: 'Will the downloaded Facebook MP4 include audio?',
          answer:
            'Yes. Daxora preserves the original audio track in combined Facebook MP4 streams and automatically merges audio when separate HD video and audio tracks are returned.',
        },
        {
          question: 'What is the maximum file size supported?',
          answer:
            'Individual downloads can be up to 250 MB. If an HD stream exceeds that limit, choose a lower resolution option from the results.',
        },
        {
          question: 'Does Daxora store the Facebook videos I download?',
          answer:
            'No. Videos are processed temporarily only to prepare and stream the file to your browser, then removed automatically after delivery.',
        },
      ],
      noticeHeading: 'Public & Authorized Videos Only',
      noticeBody:
        'Only download public Facebook videos that you own or are authorized to save. Daxora never accesses private groups, friends-only posts, or account credentials.',
      relatedHeading: 'Explore More Daxora Downloaders',
      relatedSubtitle: 'Try our YouTube or Instagram Reels downloaders, or visit the main homepage.',
      homeLinkLabel: 'Daxora All-in-One Video Downloader',
      homeLinkDescription:
        'Return to the main Daxora homepage to analyze links from YouTube, Instagram, or Facebook.',
    },
    hi: {
      eyebrow: 'Facebook Watch और Reels MP4',
      h1: 'Facebook वीडियो डाउनलोडर',
      subtitle:
        'पब्लिक Facebook Watch वीडियो, Reel या fb.watch लिंक पेस्ट करें और सीधे अपने ब्राउज़र में HD या SD MP4 के रूप में सेव करें।',
      supporting: 'ऑडियो के साथ HD व SD MP4 · Watch, Reels व fb.watch सपोर्ट · मोबाइल-फ्रेंडली',
      inputPlaceholder: 'पब्लिक Facebook वीडियो लिंक पेस्ट करें (जैसे facebook.com/watch/?v=... या fb.watch/...)',
      overviewHeading: 'ब्राउज़र में सीधे पब्लिक Facebook वीडियो और Reels सेव करें',
      overviewParagraphs: [
        'Daxora से आप पब्लिक Facebook Watch वीडियो, पेज वीडियो और Facebook Reels को मानक MP4 फाइल के रूप में सेव कर सकते हैं। बस लिंक पेस्ट करें, उपलब्ध क्वालिटी चुनें और अपने फोन या कंप्यूटर में डाउनलोड करें।',
        'हर वीडियो MP4 और AAC ऑडियो कम्पैटिबिलिटी के साथ प्रोसेस होता है और बिना Facebook लॉगिन किए सीधे आपके ब्राउज़र में डाउनलोड हो जाता है।',
      ],
      capabilitiesHeading: 'Facebook के लिए Daxora की सुविधाएँ',
      capabilities: [
        {
          title: 'HD और SD MP4 विकल्प',
          description:
            'Facebook द्वारा उस पब्लिक पोस्ट के लिए उपलब्ध असली क्वालिटी (जैसे HD 720p या SD MP4) देखें और चुनें।',
        },
        {
          title: 'Watch, Reels और शॉर्ट लिंक',
          description:
            'facebook.com/watch, Facebook Reels (/reel/), पब्लिक पेज वीडियो (/videos/) और fb.watch लिंक सपोर्ट करता है।',
        },
        {
          title: 'ऑडियो के साथ साफ़ MP4 प्लेबैक',
          description:
            'डाउनलोड किए गए MP4 वीडियो में मूल ऑडियो सुरक्षित रहता है ताकि Android, iPhone और डेस्कटॉप पर आवाज़ के साथ चले।',
        },
        {
          title: 'बिना लॉगिन और ऑटो क्लीनअप',
          description:
            'पब्लिक वीडियो के लिए लॉगिन की ज़रूरत नहीं। 250 MB तक की फाइलें सीधे स्ट्रीम होती हैं और अस्थायी फाइलें अपने आप हट जाती हैं।',
        },
      ],
      supportedLinksHeading: 'सपोर्टेड Facebook लिंक फॉर्मेट',
      supportedLinksNote: 'Facebook ऐप या वेबसाइट से इनमें से कोई भी पब्लिक लिंक कॉपी करें:',
      supportedLinkExamples: [
        'https://www.facebook.com/watch/?v=VIDEO_ID',
        'https://www.facebook.com/reel/REEL_ID',
        'https://www.facebook.com/PAGE/videos/VIDEO_ID',
        'https://fb.watch/SHORT_CODE/',
      ],
      stepsHeading: 'Facebook वीडियो कैसे डाउनलोड करें',
      stepsSubtitle: 'चार सरल चरणों में पब्लिक Facebook वीडियो या Reel सेव करें।',
      steps: [
        {
          number: '01',
          title: 'Facebook वीडियो लिंक कॉपी करें',
          description: 'पब्लिक Facebook वीडियो या Reel खोलें, Share पर टैप करें और Copy link चुनें।',
        },
        {
          number: '02',
          title: 'Daxora में पेस्ट और एनालाइज़ करें',
          description: 'ऊपर दिए बॉक्स में लिंक पेस्ट करें और Download दबाएँ।',
        },
        {
          number: '03',
          title: 'क्वालिटी चुनें',
          description: 'दिखाई गई सूची से HD या Standard MP4 विकल्प चुनें।',
        },
        {
          number: '04',
          title: 'डिवाइस में सेव करें',
          description: 'Download पर टैप करें। प्रोग्रेस पूरा होते ही MP4 फाइल आपके डिवाइस में सेव हो जाएगी।',
        },
      ],
      faqHeading: 'Facebook डाउनलोडर से जुड़े सवाल',
      faqSubtitle: 'पब्लिक वीडियो, Reels और प्राइवेसी से जुड़े सामान्य प्रश्न।',
      faqs: [
        {
          question: 'क्या Facebook Reels और fb.watch लिंक काम करते हैं?',
          answer:
            'हाँ, पब्लिक facebook.com/reel/, facebook.com/watch/, /videos/ और fb.watch लिंक सपोर्टेड हैं।',
        },
        {
          question: 'कुछ Facebook वीडियो क्यों डाउनलोड नहीं होते?',
          answer:
            'केवल Friends के लिए शेयर किए गए, प्राइवेट ग्रुप के या लॉगिन वाले वीडियो डाउनलोड नहीं हो सकते। Daxora प्राइवेसी नियंत्रण बायपास नहीं करता।',
        },
        {
          question: 'क्या डाउनलोड किए गए Facebook वीडियो में आवाज़ रहेगी?',
          answer:
            'हाँ, कंबाइंड स्ट्रीम में मूल ऑडियो सुरक्षित रहता है और अलग स्ट्रीम होने पर FFmpeg से ऑडियो मर्ज किया जाता है।',
        },
        {
          question: 'अधिकतम फाइल साइज़ सीमा क्या है?',
          answer:
            'प्रति डाउनलोड 250 MB तक की फाइलें सपोर्टेड हैं।',
        },
        {
          question: 'क्या Daxora मेरे डाउनलोड किए गए वीडियो सेव रखता है?',
          answer:
            'नहीं, फाइलें केवल डाउनलोड तैयार करने के लिए अस्थायी रूप से प्रोसेस होती हैं और फिर अपने आप डिलीट हो जाती हैं।',
        },
      ],
      noticeHeading: 'केवल पब्लिक और अधिकृत वीडियो',
      noticeBody:
        'कृपया केवल वही पब्लिक Facebook वीडियो सेव करें जिनका अधिकार या अनुमति आपके पास हो।',
      relatedHeading: 'अन्य Daxora डाउनलोडर देखें',
      relatedSubtitle: 'YouTube या Instagram Reels डाउनलोडर पर जाएँ या मुख्य होमपेज खोलें।',
      homeLinkLabel: 'Daxora ऑल-इन-वन वीडियो डाउनलोडर',
      homeLinkDescription:
        'YouTube, Instagram और Facebook वीडियो एक ही जगह सेव करने के लिए मुख्य होमपेज पर जाएँ।',
    },
  },
};

export function buildSitemapXml(): string {
  const entries = SEO_PAGES.map(
    (page) => `  <url>
    <loc>${page.canonicalUrl}</loc>
    <lastmod>${page.lastmod}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>`
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

export function buildPageJsonLd(page: SeoPageConfig): Record<string, unknown> {
  const graph: Array<Record<string, unknown>> = [
    {
      '@type': 'WebApplication',
      '@id': `${page.canonicalUrl}#webapp`,
      name: page.platform ? `${SITE_NAME} ${page.h1}` : `${SITE_NAME} Social Media Video Downloader`,
      url: page.canonicalUrl,
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'All',
      description: page.description,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
  ];

  if (page.platform) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: `${CANONICAL_ORIGIN}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: page.breadcrumbLabel,
          item: page.canonicalUrl,
        },
      ],
    });

    const faqs = PLATFORM_LANDING_CONTENT[page.platform].en.faqs;
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
