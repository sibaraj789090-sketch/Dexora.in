import type { Language, SupportedPlatform } from '../types/video';

export interface TranslationStrings {
  brand: string;
  installApp: string;
  nav: {
    downloader: string;
    howItWorks: string;
    features: string;
    platforms: string;
    faq: string;
    legal: string;
    contact: string;
  };
  menu: {
    title: string;
    languageLabel: string;
    close: string;
  };
  langToggleLabel: string;
  hero: {
    title: string;
    subtitle: string;
    supporting: string;
  };
  input: {
    label: string;
    placeholder: string;
    paste: string;
    pasteUnsupported: string;
    downloadBtn: string;
    processing: string;
    clear: string;
    detectedPrefix: string;
    waitingHint: string;
  };
  loading: {
    title: string;
    subtitle: string;
  };
  result: {
    videoTab: string;
    audioTab: string;
    selectQuality: string;
    download: string;
    downloading: string;
    preparing: string;
    merging: string;
    ready: string;
    saveAgain: string;
    cancel: string;
    newLink: string;
    sizeUnknown: string;
    exceedsLimit: string;
    mergedLabel: string;
    noFormatsInTab: string;
    viewsSuffix: string;
    maxLimitNote: string;
    downloadStartedNotice: string;
  };
  howItWorks: {
    sectionTitle: string;
    sectionSubtitle: string;
    steps: Array<{
      number: string;
      title: string;
      description: string;
    }>;
  };
  features: {
    sectionTitle: string;
    sectionSubtitle: string;
    items: Array<{
      id: 'fast' | 'hd' | 'mp4' | 'audio' | 'mobile' | 'privacy';
      title: string;
      description: string;
    }>;
  };
  platforms: {
    sectionTitle: string;
    sectionSubtitle: string;
    items: Record<
      SupportedPlatform,
      {
        name: string;
        detail: string;
        example: string;
      }
    >;
  };
  faq: {
    sectionTitle: string;
    sectionSubtitle: string;
    items: Array<{
      question: string;
      answer: string;
    }>;
  };
  legal: {
    sectionTitle: string;
    tabs: {
      privacy: string;
      terms: string;
      copyright: string;
    };
    privacy: {
      heading: string;
      points: string[];
    };
    terms: {
      heading: string;
      points: string[];
    };
    copyright: {
      heading: string;
      points: string[];
    };
  };
  contact: {
    sectionTitle: string;
    sectionSubtitle: string;
    nameLabel: string;
    namePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    messageLabel: string;
    messagePlaceholder: string;
    submit: string;
    successMessage: string;
    invalidEmail: string;
    missingFields: string;
    directEmailNote: string;
  };
  installModal: {
    title: string;
    subtitle: string;
    installNow: string;
    installed: string;
    androidSteps: string;
    iosSteps: string;
    desktopSteps: string;
    close: string;
  };
  promoBar: {
    title: string;
    subtitle: string;
    action: string;
    dismiss: string;
  };
  footer: {
    tagline: string;
    copyrightLine: string;
  };
  errors: Record<string, string>;
}

export const TRANSLATIONS: Record<Language, TranslationStrings> = {
  en: {
    brand: 'Video Downloader',
    installApp: 'Install App',
    nav: {
      downloader: 'Downloader',
      howItWorks: 'How It Works',
      features: 'Features',
      platforms: 'Platforms',
      faq: 'FAQ',
      legal: 'Policies',
      contact: 'Contact',
    },
    menu: {
      title: 'Menu',
      languageLabel: 'Language',
      close: 'Close menu',
    },
    langToggleLabel: 'हिन्दी',
    hero: {
      title: 'Social Media Video Downloader',
      subtitle: 'Download videos from supported platforms in a few simple steps.',
      supporting: 'Fast. Simple. No unnecessary login.',
    },
    input: {
      label: 'Video link',
      placeholder: 'Paste video link here...',
      paste: 'Paste',
      pasteUnsupported:
        'Clipboard access was blocked by your browser. Please paste the link manually.',
      downloadBtn: 'Download',
      processing: 'Analyzing link...',
      clear: 'Clear',
      detectedPrefix: 'Detected platform',
      waitingHint:
        'Supports public YouTube videos & Shorts, Instagram Reels, and Facebook videos.',
    },
    loading: {
      title: 'Fetching video details',
      subtitle:
        'Checking available resolutions, MP4 streams, and audio formats from the platform.',
    },
    result: {
      videoTab: 'Video + Audio',
      audioTab: 'Audio Only',
      selectQuality: 'Available quality options',
      download: 'Download Now',
      downloading: 'Downloading',
      preparing: 'Queued on server...',
      merging: 'Finalizing MP4 stream...',
      ready: 'Ready — saving to your device',
      saveAgain: 'Save File',
      cancel: 'Cancel',
      newLink: 'New Link',
      sizeUnknown: 'Size varies',
      exceedsLimit: 'Over server size limit',
      mergedLabel: 'Audio merged',
      noFormatsInTab: 'No formats available in this category for this video.',
      viewsSuffix: 'views',
      maxLimitNote: 'Server file limit',
      downloadStartedNotice:
        'Download started. Temporary server files are deleted automatically.',
    },
    howItWorks: {
      sectionTitle: 'How It Works',
      sectionSubtitle: 'Save authorized public videos to your phone or computer in three clear steps.',
      steps: [
        {
          number: '01',
          title: 'Copy video link',
          description:
            'Open YouTube, Instagram Reels, or Facebook and copy the link of a public video you own or are permitted to save.',
        },
        {
          number: '02',
          title: 'Paste link into our website',
          description:
            'Tap the Paste button in the download box above. The platform is detected automatically.',
        },
        {
          number: '03',
          title: 'Tap Download and save when available',
          description:
            'Choose your preferred video resolution or audio option, watch live progress, and save the file to your device.',
        },
      ],
    },
    features: {
      sectionTitle: 'Built for everyday mobile & desktop saving',
      sectionSubtitle: 'Real format inspection, transparent limits, and a clean experience across devices.',
      items: [
        {
          id: 'fast',
          title: 'Fast Video Processing',
          description:
            'Quickly inspects supported URLs and streams your selected file with real-time progress tracking.',
        },
        {
          id: 'hd',
          title: 'HD Quality When Available',
          description:
            'Lists actual source resolutions—including 720p, 1080p Full HD, and higher—when offered by the platform.',
        },
        {
          id: 'mp4',
          title: 'MP4 Video Downloads',
          description:
            'Automatically merges high-definition video and audio into widely compatible MP4 files for phones and desktops.',
        },
        {
          id: 'audio',
          title: 'Audio Options When Supported',
          description:
            'Switch to the Audio Only tab to extract clean audio tracks whenever the platform provides separate audio streams.',
        },
        {
          id: 'mobile',
          title: 'Mobile Friendly',
          description:
            'Designed mobile-first for Android and iOS screens with large tap targets, clipboard paste, and responsive cards.',
        },
        {
          id: 'privacy',
          title: 'Privacy Focused',
          description:
            'No account signup required. Temporary downloaded files are isolated per request and automatically removed after transfer.',
        },
      ],
    },
    platforms: {
      sectionTitle: 'Supported Platforms',
      sectionSubtitle:
        'Automatic platform recognition where public access is permitted by the source platform.',
      items: {
        youtube: {
          name: 'YouTube',
          detail:
            'Public videos, Shorts, and educational or creator uploads in MP4 and audio-only formats.',
          example: 'youtube.com/watch?v=... · youtu.be/...',
        },
        instagram: {
          name: 'Instagram Reels',
          detail:
            'Public Instagram Reels and shareable video posts accessible without account login.',
          example: 'instagram.com/reel/...',
        },
        facebook: {
          name: 'Facebook Videos',
          detail:
            'Public Facebook Watch videos, Reels, and fb.watch share links.',
          example: 'facebook.com/reel/... · fb.watch/...',
        },
      },
    },
    faq: {
      sectionTitle: 'Frequently Asked Questions',
      sectionSubtitle: 'Clear answers about supported links, quality choices, and privacy.',
      items: [
        {
          question: 'Which platforms are supported right now?',
          answer:
            'You can analyze and download public links from YouTube (standard videos and Shorts), Instagram Reels, and Facebook videos (including fb.watch links) where platform access permits.',
        },
        {
          question: 'Why did a private or login-required video fail to download?',
          answer:
            'To respect platform security and user privacy, this tool only works with publicly accessible videos you own or are authorized to save. It never bypasses logins, private posts, DRM, or paywalls.',
        },
        {
          question: 'How do I pick HD video or audio-only formats?',
          answer:
            'After pasting your link and tapping Download, the app inspects the source and displays Video + Audio and Audio Only tabs with every available quality option and estimated file size.',
        },
        {
          question: 'Are my downloaded videos stored on the server?',
          answer:
            'No. Videos are processed in isolated temporary folders only for the duration of your transfer and are cleaned up automatically shortly after download or expiration.',
        },
        {
          question: 'Is there a file size limit?',
          answer:
            'Yes, downloads are capped at the server maximum (default 250 MB) to keep processing fast and reliable. If a resolution exceeds the limit, simply pick a smaller quality option.',
        },
      ],
    },
    legal: {
      sectionTitle: 'Privacy, Terms & Copyright',
      tabs: {
        privacy: 'Privacy Policy',
        terms: 'Terms of Use',
        copyright: 'Copyright Notice',
      },
      privacy: {
        heading: 'Privacy Policy',
        points: [
          'No account creation, social media credentials, or personal login cookies are requested or stored.',
          'Submitted video URLs are validated on the server and used strictly to retrieve available formats for your active session.',
          'Temporary media files are stored in isolated per-request directories and automatically deleted after transfer or short expiration.',
        ],
      },
      terms: {
        heading: 'Terms of Use',
        points: [
          'Use Video Downloader solely for content you own, created, or have explicit authorization to download.',
          'Do not attempt to use this service to access private accounts, bypass login walls, circumvent DRM, or violate platform terms.',
          'Automated abuse is prevented through server-side rate limits, request timeouts, and file size caps.',
        ],
      },
      copyright: {
        heading: 'Copyright Notice',
        points: [
          'All trademarks, brand logos, and media belong to their respective owners and platforms.',
          'Video Downloader does not host, index, or archive third-party media content.',
          'Users remain solely responsible for complying with copyright laws and content licenses in their jurisdiction.',
        ],
      },
    },
    contact: {
      sectionTitle: 'Contact & Support',
      sectionSubtitle:
        'Questions about supported links, bug reports, or copyright inquiries? Reach out directly.',
      nameLabel: 'Your name',
      namePlaceholder: 'Alex Sharma',
      emailLabel: 'Email address',
      emailPlaceholder: 'you@example.com',
      messageLabel: 'Message',
      messagePlaceholder: 'Share feedback, report a broken link format, or ask a question...',
      submit: 'Send Message',
      successMessage:
        'Thank you—your message has been validated and prepared. You can also reach us directly via email below.',
      invalidEmail: 'Please enter a valid email address.',
      missingFields: 'Please fill in your name, email, and message.',
      directEmailNote: 'Direct inquiries',
    },
    installModal: {
      title: 'Install Video Downloader',
      subtitle: 'Add a quick shortcut to your home screen for one-tap access on mobile or desktop.',
      installNow: 'Install App Now',
      installed: 'Video Downloader is ready on your device.',
      androidSteps: 'Android (Chrome): Tap the browser menu (⋮) and choose "Add to Home screen" or "Install app".',
      iosSteps: 'iPhone / iPad (Safari): Tap the Share icon and select "Add to Home Screen".',
      desktopSteps: 'Desktop (Chrome / Edge): Click the install icon in the address bar to pin as an app.',
      close: 'Close',
    },
    promoBar: {
      title: 'Quick mobile access',
      subtitle: 'Install Video Downloader to your home screen.',
      action: 'Install',
      dismiss: 'Dismiss install banner',
    },
    footer: {
      tagline: 'Fast, clean social media video saving for authorized public content.',
      copyrightLine: 'Video Downloader · No files stored permanently · Respect copyright & platform rules.',
    },
    errors: {
      EMPTY_URL: 'Please paste a video link first.',
      INVALID_URL: 'Please enter a valid video URL starting with https://.',
      INVALID_SCHEME: 'Only standard http:// and https:// links are supported.',
      URL_TOO_LONG: 'This link is too long to process.',
      UNSUPPORTED_PLATFORM:
        'Unsupported link. Please paste a YouTube, Instagram Reel, or Facebook video link.',
      INVALID_VIDEO_URL:
        'Please paste a direct video or Reel link rather than a homepage or channel link.',
      PRIVATE_VIDEO:
        'This video is private and cannot be downloaded. Only publicly accessible videos you own or are authorized to save are supported.',
      LOGIN_REQUIRED:
        'This video requires a platform login, membership, or age verification. This tool does not bypass logins or account restrictions.',
      INSTAGRAM_LOGIN_REQUIRED:
        'Instagram restricted unauthenticated server access for this Reel (login or authorization required). This tool does not bypass Instagram login or access controls.',
      NO_VIDEO_IN_POST:
        'This link points to a photo or carousel post with no downloadable video stream.',
      NO_AUDIO_STREAM:
        'Instagram did not provide an accessible audio stream for this Reel, or the video has no audio track.',
      AUDIO_MERGE_FAILED:
        'Could not merge audio and video into a playable MP4 file right now. Please try another quality option.',
      PLATFORM_RESTRICTED:
        'The platform temporarily blocked automated access from this server IP (bot check or HTTP 403). Try another public video or retry later.',
      PLATFORM_RATE_LIMITED:
        'The source platform is temporarily rate-limiting requests from this server. Please wait a few minutes and try again.',
      ACCESS_RESTRICTED:
        'This video is private, age-restricted, or requires platform login. Only public or authorized videos can be downloaded.',
      DRM_OR_PAYWALL: 'This video is protected by DRM or a paywall and cannot be downloaded.',
      VIDEO_UNAVAILABLE:
        'This video could not be found, has no downloadable stream, or was removed from the platform.',
      NO_PLAYABLE_FORMATS:
        'No downloadable public video or audio formats were found for this link.',
      UNSUPPORTED_URL:
        'This link format is not supported. Please paste a direct public YouTube, Instagram Reel, or Facebook video URL.',
      LIVE_STREAM_UNSUPPORTED:
        'Active live streams cannot be downloaded. Try again after the stream ends.',
      SIZE_LIMIT_EXCEEDED:
        'This quality exceeds the server size limit. Please select a lower resolution.',
      TIMEOUT: 'The request timed out while contacting the platform. Please try again.',
      RATE_LIMITED:
        'You have reached the temporary request limit. Please wait a moment and try again.',
      SERVER_BUSY: 'Several downloads are already running. Please try again in a few seconds.',
      BACKEND_NOT_CONFIGURED:
        'The Python Flask video backend is not connected to this deployment. Deploy the backend on Render and set VITE_API_BASE_URL in Vercel.',
      BACKEND_UNAVAILABLE:
        'The video processing server is starting up or temporarily unavailable. Please try again.',
      GEO_RESTRICTED: 'This video is restricted in the server region by the platform.',
      NETWORK_ERROR: 'Could not reach the server. Check your internet connection and try again.',
      CANCELLED: 'Download was cancelled.',
      EXTRACTION_FAILED:
        'Could not extract downloadable formats from this video right now. Please try again later or test another public link.',
    },
  },
  hi: {
    brand: 'Video Downloader',
    installApp: 'ऐप इंस्टॉल करें',
    nav: {
      downloader: 'डाउनलोडर',
      howItWorks: 'कैसे काम करता है',
      features: 'विशेषताएँ',
      platforms: 'प्लेटफ़ॉर्म',
      faq: 'सवाल-जवाब',
      legal: 'नीतियाँ',
      contact: 'संपर्क',
    },
    menu: {
      title: 'मेनू',
      languageLabel: 'भाषा',
      close: 'मेनू बंद करें',
    },
    langToggleLabel: 'English',
    hero: {
      title: 'Social Media Video Downloader',
      subtitle: 'समर्थित प्लेटफ़ॉर्म से कुछ आसान चरणों में वीडियो डाउनलोड करें।',
      supporting: 'तेज़। सरल। बिना अनावश्यक लॉगिन के।',
    },
    input: {
      label: 'वीडियो लिंक',
      placeholder: 'यहाँ वीडियो लिंक पेस्ट करें...',
      paste: 'पेस्ट करें',
      pasteUnsupported:
        'ब्राउज़र ने क्लिपबोर्ड की अनुमति नहीं दी। कृपया लिंक मैन्युअल रूप से पेस्ट करें।',
      downloadBtn: 'डाउनलोड करें',
      processing: 'लिंक जाँचा जा रहा है...',
      clear: 'साफ़ करें',
      detectedPrefix: 'पहचाना गया प्लेटफ़ॉर्म',
      waitingHint:
        'पब्लिक YouTube वीडियो व Shorts, Instagram Reels और Facebook वीडियो के लिए उपलब्ध।',
    },
    loading: {
      title: 'वीडियो की जानकारी प्राप्त की जा रही है',
      subtitle: 'प्लेटफ़ॉर्म से उपलब्ध रेज़ोल्यूशन, MP4 और ऑडियो फ़ॉर्मैट लोड हो रहे हैं।',
    },
    result: {
      videoTab: 'वीडियो + ऑडियो',
      audioTab: 'केवल ऑडियो',
      selectQuality: 'उपलब्ध क्वालिटी विकल्प',
      download: 'अभी डाउनलोड करें',
      downloading: 'डाउनलोड हो रहा है',
      preparing: 'सर्वर पर तैयार हो रहा है...',
      merging: 'MP4 फ़ाइल तैयार की जा रही है...',
      ready: 'तैयार — आपके डिवाइस में सेव हो रहा है',
      saveAgain: 'फ़ाइल सेव करें',
      cancel: 'रद्द करें',
      newLink: 'नया लिंक',
      sizeUnknown: 'अनुमानित साइज',
      exceedsLimit: 'सर्वर सीमा से अधिक',
      mergedLabel: 'ऑडियो सहित',
      noFormatsInTab: 'इस वीडियो के लिए इस श्रेणी में कोई फ़ॉर्मैट उपलब्ध नहीं है।',
      viewsSuffix: 'व्यूज़',
      maxLimitNote: 'अधिकतम फ़ाइल सीमा',
      downloadStartedNotice:
        'डाउनलोड शुरू हो गया है। अस्थायी फ़ाइलें सर्वर से अपने आप हट जाती हैं।',
    },
    howItWorks: {
      sectionTitle: 'यह कैसे काम करता है',
      sectionSubtitle: 'तीन आसान चरणों में अधिकृत पब्लिक वीडियो अपने डिवाइस में सेव करें।',
      steps: [
        {
          number: '01',
          title: 'वीडियो लिंक कॉपी करें',
          description:
            'YouTube, Instagram Reels या Facebook से अपने या अधिकृत पब्लिक वीडियो का लिंक कॉपी करें।',
        },
        {
          number: '02',
          title: 'हमारी वेबसाइट पर लिंक पेस्ट करें',
          description:
            'ऊपर दिए गए बॉक्स में पेस्ट बटन दबाएँ — प्लेटफ़ॉर्म अपने आप पहचान लिया जाएगा।',
        },
        {
          number: '03',
          title: 'डाउनलोड पर टैप करें और सेव करें',
          description:
            'पसंदीदा क्वालिटी या ऑडियो फ़ॉर्मैट चुनें, लाइव प्रोग्रेस देखें और फ़ाइल सेव करें।',
        },
      ],
    },
    features: {
      sectionTitle: 'मोबाइल और डेस्कटॉप के लिए बेहतरीन अनुभव',
      sectionSubtitle: 'वास्तविक फ़ॉर्मैट जाँच, स्पष्ट सीमाएँ और तेज़ इंटरफ़ेस।',
      items: [
        {
          id: 'fast',
          title: 'तेज़ वीडियो प्रोसेसिंग',
          description: 'समर्थित लिंक की तुरंत जाँच और लाइव प्रोग्रेस के साथ सीधा डाउनलोड।',
        },
        {
          id: 'hd',
          title: 'उपलब्ध होने पर HD क्वालिटी',
          description: 'प्लेटफ़ॉर्म द्वारा उपलब्ध 720p, 1080p Full HD और अन्य वास्तविक रेज़ोल्यूशन।',
        },
        {
          id: 'mp4',
          title: 'MP4 वीडियो डाउनलोड',
          description: 'फ़ोन और कंप्यूटर दोनों पर चलने वाली मानक MP4 वीडियो फ़ाइलें।',
        },
        {
          id: 'audio',
          title: 'समर्थित होने पर ऑडियो विकल्प',
          description: 'जहाँ ऑडियो ट्रैक उपलब्ध हो वहाँ सीधे ऑडियो-ओनली विकल्प चुनें।',
        },
        {
          id: 'mobile',
          title: 'मोबाइल फ्रेंडली',
          description: 'Android और iOS स्क्रीन के लिए बड़े बटन और आसान एक-हाथ उपयोग।',
        },
        {
          id: 'privacy',
          title: 'गोपनीयता केंद्रित',
          description: 'किसी लॉगिन की ज़रूरत नहीं। अस्थायी फ़ाइलें ट्रांसफ़र के बाद स्वतः हट जाती हैं।',
        },
      ],
    },
    platforms: {
      sectionTitle: 'समर्थित प्लेटफ़ॉर्म',
      sectionSubtitle: 'जहाँ पब्लिक एक्सेस उपलब्ध है वहाँ स्वतः प्लेटफ़ॉर्म पहचान।',
      items: {
        youtube: {
          name: 'YouTube',
          detail: 'पब्लिक वीडियो और Shorts को MP4 या ऑडियो फ़ॉर्मैट में सेव करें।',
          example: 'youtube.com/watch?v=... · youtu.be/...',
        },
        instagram: {
          name: 'Instagram Reels',
          detail: 'बिना लॉगिन के उपलब्ध पब्लिक Reels और वीडियो पोस्ट।',
          example: 'instagram.com/reel/...',
        },
        facebook: {
          name: 'Facebook वीडियो',
          detail: 'पब्लिक Facebook Watch वीडियो, Reels और fb.watch शेयर लिंक।',
          example: 'facebook.com/reel/... · fb.watch/...',
        },
      },
    },
    faq: {
      sectionTitle: 'अक्सर पूछे जाने वाले सवाल',
      sectionSubtitle: 'समर्थित लिंक, क्वालिटी और गोपनीयता से जुड़े स्पष्ट उत्तर।',
      items: [
        {
          question: 'कौन-कौन से प्लेटफ़ॉर्म समर्थित हैं?',
          answer:
            'आप YouTube (वीडियो और Shorts), Instagram Reels और Facebook वीडियो के पब्लिक लिंक जाँच और डाउनलोड कर सकते हैं।',
        },
        {
          question: 'प्राइवेट या लॉगिन वाले वीडियो डाउनलोड क्यों नहीं होते?',
          answer:
            'हम प्लेटफ़ॉर्म सुरक्षा और गोपनीयता का सम्मान करते हैं। यह टूल केवल पब्लिक व अधिकृत वीडियो के लिए है और लॉगिन, DRM या पेवॉल को बायपास नहीं करता।',
        },
        {
          question: 'HD या केवल ऑडियो कैसे चुनें?',
          answer:
            'लिंक पेस्ट करके डाउनलोड दबाने के बाद वीडियो + ऑडियो और केवल ऑडियो टैब में सभी उपलब्ध क्वालिटी दिखाई देती हैं।',
        },
        {
          question: 'क्या वीडियो सर्वर पर सेव रहते हैं?',
          answer:
            'नहीं। अस्थायी फ़ाइलें केवल ट्रांसफ़र के दौरान बनती हैं और उसके बाद अपने आप हटा दी जाती हैं।',
        },
        {
          question: 'क्या फ़ाइल साइज की कोई सीमा है?',
          answer:
            'हाँ, तेज़ सेवा के लिए सर्वर पर अधिकतम साइज सीमा (250 MB) लागू है। बड़ी फ़ाइल होने पर कम रेज़ोल्यूशन चुनें।',
        },
      ],
    },
    legal: {
      sectionTitle: 'गोपनीयता, नियम और कॉपीराइट',
      tabs: {
        privacy: 'गोपनीयता नीति',
        terms: 'उपयोग की शर्तें',
        copyright: 'कॉपीराइट सूचना',
      },
      privacy: {
        heading: 'गोपनीयता नीति',
        points: [
          'कोई अकाउंट, पासवर्ड या सोशल मीडिया लॉगिन नहीं माँगा जाता।',
          'दर्ज किए गए लिंक केवल उपलब्ध फ़ॉर्मैट जाँचने के लिए उपयोग होते हैं।',
          'अस्थायी फ़ाइलें ट्रांसफ़र के बाद या समय सीमा समाप्त होने पर स्वतः हट जाती हैं।',
        ],
      },
      terms: {
        heading: 'उपयोग की शर्तें',
        points: [
          'केवल उन्हीं वीडियो को डाउनलोड करें जिनके आप मालिक हैं या आपके पास अनुमति है।',
          'प्राइवेट सामग्री, लॉगिन या DRM सुरक्षा को बायपास करने का प्रयास न करें।',
          'सेवा की स्थिरता के लिए रेट लिमिट, टाइमआउट और फ़ाइल साइज सीमा लागू है।',
        ],
      },
      copyright: {
        heading: 'कॉपीराइट सूचना',
        points: [
          'सभी ट्रेडमार्क, लोगो और मीडिया उनके संबंधित स्वामियों के हैं।',
          'यह वेबसाइट किसी तीसरे पक्ष के वीडियो को होस्ट या संग्रहित नहीं करती।',
          'कॉपीराइट नियमों का पालन करना उपयोगकर्ता की ज़िम्मेदारी है।',
        ],
      },
    },
    contact: {
      sectionTitle: 'संपर्क और सहायता',
      sectionSubtitle: 'किसी प्रश्न, सुझाव या कॉपीराइट सूचना के लिए संपर्क करें।',
      nameLabel: 'आपका नाम',
      namePlaceholder: 'आरव शर्मा',
      emailLabel: 'ईमेल पता',
      emailPlaceholder: 'you@example.com',
      messageLabel: 'संदेश',
      messagePlaceholder: 'अपना प्रश्न या सुझाव यहाँ लिखें...',
      submit: 'संदेश भेजें',
      successMessage: 'धन्यवाद — आपका संदेश तैयार है। आप नीचे दिए गए ईमेल से भी संपर्क कर सकते हैं।',
      invalidEmail: 'कृपया सही ईमेल पता दर्ज करें।',
      missingFields: 'कृपया नाम, ईमेल और संदेश सभी भरें।',
      directEmailNote: 'सीधा संपर्क',
    },
    installModal: {
      title: 'Video Downloader इंस्टॉल करें',
      subtitle: 'एक टैप में खोलने के लिए अपने होम स्क्रीन पर शॉर्टकट जोड़ें।',
      installNow: 'अभी ऐप इंस्टॉल करें',
      installed: 'Video Downloader आपके डिवाइस पर तैयार है।',
      androidSteps: 'Android (Chrome): ब्राउज़र मेनू (⋮) दबाएँ और "Add to Home screen" या "Install app" चुनें।',
      iosSteps: 'iPhone / iPad (Safari): Share आइकन दबाएँ और "Add to Home Screen" चुनें।',
      desktopSteps: 'Desktop (Chrome / Edge): एड्रेस बार में Install आइकन पर क्लिक करें।',
      close: 'बंद करें',
    },
    promoBar: {
      title: 'तेज़ मोबाइल एक्सेस',
      subtitle: 'होम स्क्रीन पर Video Downloader जोड़ें।',
      action: 'इंस्टॉल',
      dismiss: 'बैनर बंद करें',
    },
    footer: {
      tagline: 'अधिकृत पब्लिक सोशल मीडिया वीडियो सेव करने का सरल और स्वच्छ तरीका।',
      copyrightLine: 'Video Downloader · कोई फ़ाइल स्थायी रूप से सेव नहीं होती · कॉपीराइट का सम्मान करें।',
    },
    errors: {
      EMPTY_URL: 'कृपया पहले कोई वीडियो लिंक पेस्ट करें।',
      INVALID_URL: 'कृपया https:// से शुरू होने वाला सही वीडियो लिंक दर्ज करें।',
      INVALID_SCHEME: 'केवल सामान्य http:// और https:// लिंक समर्थित हैं।',
      URL_TOO_LONG: 'यह लिंक बहुत लंबा है।',
      UNSUPPORTED_PLATFORM:
        'यह प्लेटफ़ॉर्म समर्थित नहीं है। कृपया YouTube, Instagram Reel या Facebook वीडियो लिंक पेस्ट करें।',
      INVALID_VIDEO_URL:
        'कृपया होमपेज या चैनल के बजाय सीधे किसी वीडियो या Reel का लिंक पेस्ट करें।',
      PRIVATE_VIDEO:
        'यह वीडियो प्राइवेट है और इसे डाउनलोड नहीं किया जा सकता। केवल पब्लिक और अधिकृत वीडियो समर्थित हैं।',
      LOGIN_REQUIRED:
        'इस वीडियो के लिए लॉगिन, मेंबरशिप या आयु सत्यापन आवश्यक है। यह टूल लॉगिन या खाता प्रतिबंधों को बायपास नहीं करता।',
      INSTAGRAM_LOGIN_REQUIRED:
        'Instagram ने इस Reel के लिए बिना लॉगिन के सर्वर एक्सेस सीमित किया है। यह टूल Instagram लॉगिन या सुरक्षा प्रतिबंधों को बायपास नहीं करता।',
      NO_VIDEO_IN_POST:
        'यह लिंक किसी फ़ोटो या कैरोसेल पोस्ट का है जिसमें डाउनलोड योग्य वीडियो नहीं है।',
      NO_AUDIO_STREAM:
        'Instagram ने इस Reel के लिए कोई ऑडियो स्ट्रीम उपलब्ध नहीं कराई है, या इस वीडियो में ध्वनि नहीं है।',
      AUDIO_MERGE_FAILED:
        'ऑडियो और वीडियो को MP4 में मर्ज करने में समस्या आई। कृपया दूसरा क्वालिटी विकल्प चुनें।',
      PLATFORM_RESTRICTED:
        'प्लेटफ़ॉर्म ने इस सर्वर IP से स्वचालित अनुरोध को अस्थायी रूप से रोका है (बॉट जाँच या HTTP 403)। कृपया बाद में या किसी अन्य पब्लिक लिंक के साथ प्रयास करें।',
      PLATFORM_RATE_LIMITED:
        'स्रोत प्लेटफ़ॉर्म ने इस सर्वर के अनुरोधों पर अस्थायी सीमा लगाई है। कृपया कुछ मिनट बाद पुनः प्रयास करें।',
      ACCESS_RESTRICTED:
        'यह वीडियो प्राइवेट है या इसके लिए लॉगिन आवश्यक है। केवल पब्लिक या अधिकृत वीडियो ही डाउनलोड किए जा सकते हैं।',
      DRM_OR_PAYWALL: 'यह सामग्री DRM या पेवॉल द्वारा सुरक्षित है और इसे डाउनलोड नहीं किया जा सकता।',
      VIDEO_UNAVAILABLE: 'यह वीडियो उपलब्ध नहीं है, हटा दिया गया है या इसमें कोई डाउनलोड योग्य वीडियो नहीं है।',
      NO_PLAYABLE_FORMATS: 'इस लिंक के लिए कोई डाउनलोड योग्य पब्लिक वीडियो या ऑडियो फ़ॉर्मैट नहीं मिला।',
      UNSUPPORTED_URL:
        'यह लिंक फ़ॉर्मैट समर्थित नहीं है। कृपया सीधे किसी पब्लिक YouTube, Instagram Reel या Facebook वीडियो का लिंक पेस्ट करें।',
      LIVE_STREAM_UNSUPPORTED:
        'चलती हुई लाइव स्ट्रीम डाउनलोड नहीं की जा सकती। स्ट्रीम समाप्त होने के बाद प्रयास करें।',
      SIZE_LIMIT_EXCEEDED:
        'यह क्वालिटी सर्वर की साइज सीमा से अधिक है। कृपया कम रेज़ोल्यूशन चुनें।',
      TIMEOUT: 'प्लेटफ़ॉर्म से संपर्क करने में अधिक समय लगा। कृपया कुछ देर बाद पुनः प्रयास करें।',
      RATE_LIMITED: 'आपने अस्थायी अनुरोध सीमा पूरी कर ली है। कृपया कुछ सेकंड प्रतीक्षा करें।',
      SERVER_BUSY: 'इस समय कई डाउनलोड चल रहे हैं। कृपया कुछ सेकंड बाद पुनः प्रयास करें।',
      BACKEND_NOT_CONFIGURED:
        'इस डिप्लॉयमेंट से Python Flask बैकएंड जुड़ा नहीं है। Render पर बैकएंड डिप्लॉय करें और Vercel में VITE_API_BASE_URL सेट करें।',
      BACKEND_UNAVAILABLE:
        'वीडियो प्रोसेसिंग सर्वर अभी उपलब्ध नहीं है। कृपया कुछ क्षण बाद प्रयास करें।',
      GEO_RESTRICTED: 'यह वीडियो इस सर्वर क्षेत्र में प्लेटफ़ॉर्म द्वारा प्रतिबंधित है।',
      NETWORK_ERROR: 'सर्वर से संपर्क नहीं हो सका। अपना इंटरनेट कनेक्शन जाँचें।',
      CANCELLED: 'डाउनलोड रद्द कर दिया गया।',
      EXTRACTION_FAILED:
        'इस वीडियो के डाउनलोड फ़ॉर्मैट अभी प्राप्त नहीं हो सके। कृपया कुछ देर बाद पुनः प्रयास करें।',
    },
  },
};

export function resolveLocalizedError(
  lang: Language,
  code?: string | null,
  fallbackMessage?: string | null
): string {
  const dict = TRANSLATIONS[lang].errors;
  if (code && dict[code]) {
    return dict[code];
  }
  if (fallbackMessage && lang === 'en') {
    return fallbackMessage;
  }
  return fallbackMessage || dict.EXTRACTION_FAILED;
}
