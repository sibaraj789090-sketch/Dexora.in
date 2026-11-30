import { useEffect } from 'react';
import { Shield, X } from 'lucide-react';
import { CONTACT_EMAIL } from '../seo/pages';
import type { Language } from '../types/video';

interface PrivacyPolicyModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
}

interface PolicySection {
  heading: string;
  body: string;
  bullets?: string[];
}

interface LocalizedPrivacyPolicy {
  title: string;
  subtitle: string;
  lastUpdatedLabel: string;
  lastUpdatedDate: string;
  intro: string;
  sections: PolicySection[];
  contactHeading: string;
  contactWithEmailPrefix: string;
  contactWithoutEmail: string;
  closeLabel: string;
}

const PRIVACY_POLICY_CONTENT: Record<Language, LocalizedPrivacyPolicy> = {
  en: {
    title: 'Privacy Policy',
    subtitle: 'How Daxora handles data during browser-based video processing',
    lastUpdatedLabel: 'Last updated',
    lastUpdatedDate: 'November 29, 2026',
    intro:
      'Daxora ("we", "our", or "the service") is a web-based utility for saving publicly accessible videos from supported platforms (YouTube, Instagram Reels, and Facebook). This Privacy Policy explains what limited technical data is processed when you use https://www.daxora.in/, how temporary media files are handled, and what rights you have.',
    sections: [
      {
        heading: '1. Information We Do Not Collect',
        body: 'Daxora is designed to work without user accounts or personal tracking:',
        bullets: [
          'We do not require account registration, sign-in, or user profiles.',
          'We never ask for or store your YouTube, Google, Instagram, or Facebook passwords, session cookies, or private account tokens.',
          'We do not build behavioral advertising profiles or sell personal data to third parties.',
        ],
      },
      {
        heading: '2. Data Processed When You Use the Service',
        body: 'To inspect links, deliver requested files, and protect server stability, we process minimal technical information:',
        bullets: [
          'Submitted URLs: Public video links you paste are sent to our processing API strictly to inspect available resolutions/audio tracks and prepare your requested download.',
          'Rate-Limiting & Security Metadata: Your IP address and request timestamps are processed temporarily in server memory to enforce per-IP rate limits and prevent automated abuse.',
          'Standard Hosting Logs: Our web hosting provider (Vercel) and backend host (Render) may retain standard HTTP access logs (such as IP address, user-agent, and response status) for security, uptime, and abuse prevention.',
        ],
      },
      {
        heading: '3. Temporary Media Files & Automatic Deletion',
        body: 'Daxora does not permanently host, index, or archive downloaded media:',
        bullets: [
          'Requested video or audio streams (up to 250 MB per file) are downloaded and merged inside isolated per-request temporary directories solely to stream the completed file to your browser.',
          'Temporary files are automatically deleted shortly after transfer completes or after a short expiration window (default 10 minutes).',
        ],
      },
      {
        heading: '4. Cookies, Local Storage & Clipboard Access',
        body: 'We minimize browser storage and permissions:',
        bullets: [
          'Daxora does not set third-party advertising or cross-site tracking cookies.',
          'Clipboard read access is triggered only when you explicitly click the "Paste" button and is never transmitted unless you submit the link.',
          'Installing Daxora as a Progressive Web App (PWA) stores only standard app manifest metadata locally on your device.',
        ],
      },
      {
        heading: '5. Third-Party Platforms & Infrastructure',
        body: 'When you submit a public video URL, our server fetches publicly accessible stream metadata directly from the source platform (YouTube, Instagram, or Facebook). Your interaction with those platforms and any content obtained from them remains subject to their respective privacy policies and terms of service.',
      },
      {
        heading: '6. Copyright, Authorized Use & Privacy Controls',
        body: 'Daxora only processes publicly accessible links and never bypasses private account controls, logins, paywalls, or DRM protection. You are solely responsible for ensuring you own or have permission to download any video you process.',
      },
      {
        heading: '7. Children’s Privacy',
        body: 'Daxora is a general-audience utility and is not directed to children under 13 (or the applicable age of digital consent in your jurisdiction). We do not knowingly collect personal information from children.',
      },
      {
        heading: '8. Your Privacy Rights & Policy Updates',
        body: 'Depending on your jurisdiction (including GDPR, UK GDPR, CCPA/CPRA, and India’s DPDP Act), you may have rights to request access, correction, or deletion of personal information you voluntarily provide in support inquiries. Because Daxora does not maintain user accounts or permanent download histories, no personal download profile exists to retrieve or erase. We may update this policy as legal or technical requirements evolve and will revise the "Last updated" date above.',
      },
    ],
    contactHeading: '9. Contact',
    contactWithEmailPrefix:
      'For privacy questions, data inquiries, or legal notices, contact us at',
    contactWithoutEmail:
      'For privacy questions, data inquiries, or legal notices, please use the Contact & Support section on the homepage.',
    closeLabel: 'Close',
  },
  hi: {
    title: 'गोपनीयता नीति',
    subtitle: 'ब्राउज़र-आधारित वीडियो प्रोसेसिंग के दौरान Daxora डेटा को कैसे संभालता है',
    lastUpdatedLabel: 'अंतिम अपडेट',
    lastUpdatedDate: '29 नवंबर 2026',
    intro:
      'Daxora समर्थित प्लेटफ़ॉर्म (YouTube, Instagram Reels और Facebook) से पब्लिक वीडियो सेव करने के लिए एक वेब-आधारित टूल है। यह गोपनीयता नीति बताती है कि https://www.daxora.in/ का उपयोग करते समय कौन-सी सीमित तकनीकी जानकारी प्रोसेस होती है और अस्थायी फ़ाइलों को कैसे संभाला जाता है।',
    sections: [
      {
        heading: '1. हम कौन-सी जानकारी एकत्र नहीं करते',
        body: 'Daxora बिना अकाउंट और बिना व्यक्तिगत ट्रैकिंग के काम करने के लिए बनाया गया है:',
        bullets: [
          'हम किसी अकाउंट रजिस्ट्रेशन, लॉगिन या यूज़र प्रोफ़ाइल की माँग नहीं करते।',
          'हम कभी भी आपके YouTube, Google, Instagram या Facebook के पासवर्ड, सेशन कुकीज़ या प्राइवेट टोकन नहीं माँगते और न ही स्टोर करते हैं।',
          'हम विज्ञापन ट्रैकिंग प्रोफ़ाइल नहीं बनाते और न ही कोई व्यक्तिगत डेटा तीसरे पक्ष को बेचते हैं।',
        ],
      },
      {
        heading: '2. सेवा के उपयोग के दौरान प्रोसेस होने वाला डेटा',
        body: 'लिंक जाँचने, फ़ाइल तैयार करने और सर्वर सुरक्षा के लिए सीमित तकनीकी जानकारी प्रोसेस की जाती है:',
        bullets: [
          'दर्ज किए गए URL: आपके द्वारा पेस्ट किए गए पब्लिक वीडियो लिंक केवल उपलब्ध क्वालिटी/ऑडियो देखने और डाउनलोड तैयार करने के लिए उपयोग होते हैं।',
          'रेट-लिमिटिंग और सुरक्षा: दुरुपयोग रोकने और प्रति-IP रेट लिमिट लागू करने के लिए IP पता और अनुरोध समय अस्थायी रूप से सर्वर मेमोरी में प्रोसेस होते हैं।',
          'होस्टिंग लॉग्स: हमारे होस्टिंग प्रदाता (Vercel और Render) सुरक्षा और अपटाइम के लिए मानक HTTP एक्सेस लॉग्स रख सकते हैं।',
        ],
      },
      {
        heading: '3. अस्थायी मीडिया फ़ाइलें और स्वतः डिलीट होना',
        body: 'Daxora डाउनलोड किए गए वीडियो को स्थायी रूप से होस्ट या संग्रहित नहीं करता:',
        bullets: [
          'प्रत्येक अनुरोध की फ़ाइलें (अधिकतम 250 MB) केवल आपके ब्राउज़र तक पहुँचाने के लिए अलग अस्थायी फ़ोल्डर में तैयार की जाती हैं।',
          'ट्रांसफ़र पूरा होने या छोटी अवधि (डिफ़ॉल्ट 10 मिनट) समाप्त होने के बाद अस्थायी फ़ाइलें अपने आप हटा दी जाती हैं।',
        ],
      },
      {
        heading: '4. कुकीज़, लोकल स्टोरेज और क्लिपबोर्ड अनुमति',
        body: 'हम ब्राउज़र अनुमतियों को न्यूनतम रखते हैं:',
        bullets: [
          'Daxora कोई थर्ड-पार्टी विज्ञापन या क्रॉस-साइट ट्रैकिंग कुकीज़ सेट नहीं करता।',
          'क्लिपबोर्ड एक्सेस केवल तभी होता है जब आप स्वयं "पेस्ट करें" बटन दबाते हैं।',
          'PWA के रूप में इंस्टॉल करने पर केवल मानक ऐप मैनिफ़ेस्ट डेटा आपके डिवाइस पर सेव होता है।',
        ],
      },
      {
        heading: '5. थर्ड-पार्टी प्लेटफ़ॉर्म और इंफ्रास्ट्रक्चर',
        body: 'जब आप कोई पब्लिक वीडियो लिंक दर्ज करते हैं, तो हमारा सर्वर सीधे उस प्लेटफ़ॉर्म (YouTube, Instagram या Facebook) से पब्लिक स्ट्रीम जानकारी प्राप्त करता है। उन प्लेटफ़ॉर्म की अपनी गोपनीयता नीतियाँ और नियम लागू होते हैं।',
      },
      {
        heading: '6. कॉपीराइट, अधिकृत उपयोग और प्राइवेसी नियंत्रण',
        body: 'Daxora केवल पब्लिक लिंक प्रोसेस करता है और प्राइवेट अकाउंट, लॉगिन, पेवॉल या DRM सुरक्षा को कभी बायपास नहीं करता। केवल उन्हीं वीडियो को सेव करना आपकी ज़िम्मेदारी है जिनका अधिकार या अनुमति आपके पास है।',
      },
      {
        heading: '7. बच्चों की गोपनीयता',
        body: 'यह सेवा 13 वर्ष से कम आयु के बच्चों (या आपके क्षेत्र में लागू डिजिटल सहमति आयु) के लिए नहीं है और हम जानबूझकर बच्चों का व्यक्तिगत डेटा एकत्र नहीं करते।',
      },
      {
        heading: '8. आपके अधिकार और नीति में बदलाव',
        body: 'लागू कानूनों (जैसे GDPR, CCPA या भारत के DPDP अधिनियम) के तहत आप स्वेच्छा से भेजी गई सहायता पूछताछ से संबंधित जानकारी के बारे में अनुरोध कर सकते हैं। चूँकि Daxora यूज़र अकाउंट या डाउनलोड इतिहास नहीं रखता, कोई व्यक्तिगत डाउनलोड प्रोफ़ाइल संग्रहित नहीं होती। नीति में बदलाव होने पर ऊपर "अंतिम अपडेट" तिथि अपडेट की जाएगी।',
      },
    ],
    contactHeading: '9. संपर्क',
    contactWithEmailPrefix: 'गोपनीयता या कानूनी पूछताछ के लिए हमसे इस ईमेल पर संपर्क करें:',
    contactWithoutEmail:
      'गोपनीयता या कानूनी पूछताछ के लिए कृपया होमपेज पर दिए गए संपर्क और सहायता अनुभाग का उपयोग करें।',
    closeLabel: 'बंद करें',
  },
};

export function PrivacyPolicyModal({ isOpen, lang, onClose }: PrivacyPolicyModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const content = PRIVACY_POLICY_CONTENT[lang];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
      />

      <div className="relative flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-slate-200/80 bg-white shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-purple-50 text-[#7C3AED] border border-purple-100">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="privacy-policy-modal-title"
                className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900"
              >
                {content.title}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600">{content.subtitle}</p>
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                {content.lastUpdatedLabel}: {content.lastUpdatedDate}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={content.closeLabel}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Legal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm leading-relaxed text-slate-600 sm:px-6">
          <p>{content.intro}</p>

          {content.sections.map((section) => (
            <section key={section.heading} className="space-y-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                {section.heading}
              </h3>
              <p>{section.body}</p>
              {section.bullets && (
                <ul className="list-disc space-y-1.5 pl-5 text-slate-600">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <section className="space-y-1.5 rounded-2xl border border-slate-200/80 bg-[#F8F9FC] p-4">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              {content.contactHeading}
            </h3>
            {CONTACT_EMAIL ? (
              <p>
                {content.contactWithEmailPrefix}{' '}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="font-semibold text-[#7C3AED] hover:underline"
                >
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
            ) : (
              <p>{content.contactWithoutEmail}</p>
            )}
          </section>
        </div>

        {/* Footer Action */}
        <div className="border-t border-slate-200/80 bg-white px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:border-purple-200 hover:bg-purple-50/60 hover:text-[#7C3AED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] cursor-pointer"
          >
            {content.closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
