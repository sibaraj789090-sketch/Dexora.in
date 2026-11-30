import { BookOpen, FileVideo2, ShieldCheck } from 'lucide-react';
import type { PageRoutePath } from '../seo/pages';
import type { Language } from '../types/video';

interface EducationalGuideSectionProps {
  lang: Language;
  onNavigate: (path: PageRoutePath) => void;
}

const GUIDE_CONTENT: Record<
  Language,
  {
    heading: string;
    subtitle: string;
    cards: Array<{
      id: 'formats' | 'rights' | 'limits';
      title: string;
      body: string;
    }>;
    policyNotePrefix: string;
    dmcaLabel: string;
    termsLabel: string;
    aboutLabel: string;
  }
> = {
  en: {
    heading: 'Video Formats, Audio Merging & Responsible Saving Guide',
    subtitle:
      'Practical technical context on how online video streams work and how to verify permission before downloading.',
    cards: [
      {
        id: 'formats',
        title: 'Progressive MP4 vs. Adaptive HD Streams',
        body: 'Standard-definition clips often arrive as a single combined MP4 file, while 720p and 1080p HD streams on platforms like YouTube and Instagram frequently separate video and audio. Daxora merges compatible video and AAC audio streams on the server with FFmpeg so saved MP4 files play cleanly with sound on Android, iOS, and desktop players.',
      },
      {
        id: 'rights',
        title: 'Verify Ownership or Permission First',
        body: 'Before saving any online clip, confirm that you created the video, hold explicit permission from the copyright owner, or are acting under an open license (such as Creative Commons) where downloading is allowed. Downloading protected content without authorization may violate copyright law or the source platform’s terms.',
      },
      {
        id: 'limits',
        title: 'Why Private, DRM & Live Links Are Blocked',
        body: 'Daxora only inspects publicly accessible, non-DRM streams up to 250 MB. Videos protected by DRM encryption, paywalls, memberships, Friends-only privacy, or login requirements are intentionally rejected rather than bypassed.',
      },
    ],
    policyNotePrefix: 'Learn more about how Daxora operates:',
    dmcaLabel: 'Copyright & DMCA Policy',
    termsLabel: 'Terms and Conditions',
    aboutLabel: 'About Us',
  },
  hi: {
    heading: 'वीडियो फ़ॉर्मैट, ऑडियो मर्जिंग और जिम्मेदार उपयोग गाइड',
    subtitle:
      'ऑनलाइन वीडियो स्ट्रीम कैसे काम करते हैं और डाउनलोड से पहले अधिकार कैसे सत्यापित करें, इसकी स्पष्ट जानकारी।',
    cards: [
      {
        id: 'formats',
        title: 'MP4 और एडैप्टिव HD स्ट्रीम का अंतर',
        body: 'सामान्य क्वालिटी अक्सर एक ही MP4 स्ट्रीम में मिलती है, जबकि 720p और 1080p HD वीडियो में वीडियो और ऑडियो अलग आते हैं। Daxora सर्वर पर FFmpeg द्वारा दोनों को मर्ज करता है ताकि फ़ाइल हर मोबाइल और कंप्यूटर पर आवाज़ के साथ चले।',
      },
      {
        id: 'rights',
        title: 'डाउनलोड से पहले अनुमति की पुष्टि करें',
        body: 'केवल वही पब्लिक वीडियो सेव करें जिनके आप स्वयं निर्माता हैं, जिनके लिए आपके पास कॉपीराइट स्वामी की अनुमति है, या जो लागू लाइसेंस के तहत डाउनलोड के लिए उपलब्ध हैं।',
      },
      {
        id: 'limits',
        title: 'प्राइवेट, DRM और लाइव लिंक क्यों ब्लॉक होते हैं',
        body: 'Daxora केवल 250 MB तक के पब्लिक और नॉन-DRM स्ट्रीम प्रोसेस करता है। DRM, पेवॉल, प्राइवेट पोस्ट या लॉगिन-आवश्यक वीडियो को जानबूझकर ब्लॉक रखा जाता है।',
      },
    ],
    policyNotePrefix: 'Daxora की नीतियों के बारे में अधिक जानें:',
    dmcaLabel: 'कॉपीराइट और DMCA नीति',
    termsLabel: 'नियम और शर्तें',
    aboutLabel: 'हमारे बारे में',
  },
};

export function EducationalGuideSection({
  lang,
  onNavigate,
}: EducationalGuideSectionProps) {
  const c = GUIDE_CONTENT[lang];

  const handleLink = (
    event: React.MouseEvent<HTMLAnchorElement>,
    path: PageRoutePath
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
    onNavigate(path);
  };

  return (
    <section
      aria-labelledby="educational-guide-heading"
      className="space-y-8"
    >
      <div className="mx-auto max-w-2xl space-y-2.5 text-center">
        <h2
          id="educational-guide-heading"
          className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900"
        >
          {c.heading}
        </h2>
        <p className="text-sm sm:text-base leading-relaxed text-slate-600">
          {c.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        {c.cards.map((card) => {
          const Icon =
            card.id === 'formats'
              ? FileVideo2
              : card.id === 'rights'
                ? ShieldCheck
                : BookOpen;
          return (
            <article
              key={card.id}
              className="flex flex-col gap-3.5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)]"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-purple-50 text-[#7C3AED]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-base font-bold text-slate-900">{card.title}</h3>
              <p className="text-sm leading-relaxed text-slate-600">{card.body}</p>
            </article>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-600">
        <span>{c.policyNotePrefix}</span>
        <a
          href="/about"
          onClick={(e) => handleLink(e, '/about')}
          className="font-semibold text-[#7C3AED] hover:underline"
        >
          {c.aboutLabel}
        </a>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <a
          href="/dmca"
          onClick={(e) => handleLink(e, '/dmca')}
          className="font-semibold text-[#7C3AED] hover:underline"
        >
          {c.dmcaLabel}
        </a>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <a
          href="/terms-and-conditions"
          onClick={(e) => handleLink(e, '/terms-and-conditions')}
          className="font-semibold text-[#7C3AED] hover:underline"
        >
          {c.termsLabel}
        </a>
      </div>
    </section>
  );
}
