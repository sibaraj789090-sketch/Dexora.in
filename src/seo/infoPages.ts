import type { Language } from '../types/video';
import type { InfoRoutePath } from './pages.ts';

export interface InfoSectionBlock {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface InfoPageLocalizedContent {
  eyebrow: string;
  h1: string;
  lead: string;
  lastUpdatedLabel: string;
  lastUpdatedDate: string;
  sections: InfoSectionBlock[];
  relatedHeading: string;
}

export const INFO_PAGE_CONTENT: Record<
  InfoRoutePath,
  Record<Language, InfoPageLocalizedContent>
> = {
  '/about': {
    en: {
      eyebrow: 'About Daxora',
      h1: 'About Us',
      lead: 'Daxora (https://www.daxora.in/) is an independent, browser-based utility built to help users inspect available video and audio formats and save publicly accessible media they own or have permission to download.',
      lastUpdatedLabel: 'Last updated',
      lastUpdatedDate: 'November 29, 2026',
      sections: [
        {
          heading: 'What Daxora Does',
          paragraphs: [
            'Creators, educators, archivists, and everyday mobile users frequently need to save a copy of their own published videos or publicly licensed clips without installing heavy desktop software or creating third-party accounts.',
            'Daxora runs directly in modern mobile and desktop browsers. When you paste a publicly accessible link from YouTube, Instagram Reels, or Facebook, our backend inspects the actual streams returned by the source platform, displays real resolutions and estimated file sizes, merges separate audio and video streams with FFmpeg where needed, and streams the resulting file directly to your device.',
          ],
        },
        {
          heading: 'How We Handle Technical Quality & Reliability',
          paragraphs: [
            'Many online media utilities return silent video files or misleading download links. Daxora focuses on transparent technical execution:',
          ],
          bullets: [
            'Real format inspection: Only streams actually offered for that public link are displayed—no fabricated resolution labels.',
            'Verified audio merging: High-definition adaptive streams (such as YouTube 720p/1080p and Instagram Reels DASH tracks) are merged with FFmpeg and checked with FFprobe before delivery so downloaded MP4 files play with sound.',
            'No permanent hosting: Files are prepared inside isolated per-request temporary folders (up to 250 MB) and deleted automatically after delivery or short expiration.',
            'No login wall or app requirement: Works in Chrome, Safari, Firefox, and Edge, with optional Progressive Web App (PWA) home-screen access.',
          ],
        },
        {
          heading: 'What Daxora Intentionally Does Not Support',
          paragraphs: [
            'Respecting creator rights, user privacy, and platform protections is built into our architecture:',
          ],
          bullets: [
            'We do not bypass private account controls, Friends-only visibility settings, or platform login screens.',
            'We do not circumvent Digital Rights Management (DRM), paywalls, channel memberships, or geo-restrictions.',
            'We do not host, index, search, or archive user-submitted videos.',
            'We never request or store your Google, YouTube, Instagram, or Facebook credentials.',
          ],
        },
        {
          heading: 'Independent Platform Status',
          paragraphs: [
            'Daxora is an independent web service. We are not affiliated with, endorsed by, sponsored by, or officially connected to YouTube, Google LLC, Instagram, Facebook, or Meta Platforms, Inc. All product names, logos, and trademarks remain the property of their respective owners.',
          ],
        },
      ],
      relatedHeading: 'Related Policies & Tools',
    },
    hi: {
      eyebrow: 'Daxora के बारे में',
      h1: 'हमारे बारे में (About Us)',
      lead: 'Daxora (https://www.daxora.in/) एक स्वतंत्र, ब्राउज़र-आधारित टूल है जो उपयोगकर्ताओं को उनके अपने या अधिकृत पब्लिक वीडियो के उपलब्ध फॉर्मेट जाँचने और सेव करने में मदद करता है।',
      lastUpdatedLabel: 'अंतिम अपडेट',
      lastUpdatedDate: '29 नवंबर 2026',
      sections: [
        {
          heading: 'Daxora क्या करता है',
          paragraphs: [
            'क्रिएटर्स और सामान्य उपयोगकर्ताओं को अक्सर बिना अतिरिक्त सॉफ्टवेयर इंस्टॉल किए अपने पब्लिश किए गए या अनुमति-प्राप्त पब्लिक वीडियो सेव करने की आवश्यकता होती है।',
            'Daxora सीधे मोबाइल और डेस्कटॉप ब्राउज़र में काम करता है। जब आप YouTube, Instagram Reels या Facebook का कोई पब्लिक लिंक पेस्ट करते हैं, तो हमारा सर्वर वास्तविक उपलब्ध क्वालिटी और फ़ाइल साइज़ दिखाता है, ज़रूरत पड़ने पर FFmpeg से ऑडियो और वीडियो मर्ज करता है और फ़ाइल सीधे आपके डिवाइस पर भेजता है।',
          ],
        },
        {
          heading: 'तकनीकी पारदर्शिता और गुणवत्ता',
          paragraphs: ['Daxora साफ़ और विश्वसनीय प्रक्रिया पर केंद्रित है:'],
          bullets: [
            'वास्तविक फ़ॉर्मैट जाँच: केवल वही क्वालिटी दिखाई जाती हैं जो उस पब्लिक लिंक के लिए सचमुच उपलब्ध हैं।',
            'ऑडियो मर्जिंग व जाँच: HD स्ट्रीम को FFmpeg से मर्ज कर FFprobe से ऑडियो की पुष्टि की जाती है।',
            'स्थायी होस्टिंग नहीं: अस्थायी फ़ाइलें (अधिकतम 250 MB) ट्रांसफ़र या छोटी अवधि के बाद स्वतः हट जाती हैं।',
            'बिना लॉगिन के उपयोग: Chrome, Safari, Firefox और Edge में सीधे चलता है और PWA के रूप में इंस्टॉल किया जा सकता है।',
          ],
        },
        {
          heading: 'Daxora क्या सपोर्ट नहीं करता',
          paragraphs: ['कॉपीराइट, प्राइवेसी और सुरक्षा का सम्मान हमारे सिस्टम का हिस्सा है:'],
          bullets: [
            'प्राइवेट अकाउंट, Friends-only पोस्ट या लॉगिन-आवश्यक सामग्री को बायपास नहीं किया जाता।',
            'DRM, पेवॉल, मेंबरशिप या क्षेत्रीय प्रतिबंधों को बायपास नहीं किया जाता।',
            'हम किसी तीसरे पक्ष के वीडियो को होस्ट, इंडेक्स या संग्रहित नहीं करते।',
          ],
        },
        {
          heading: 'स्वतंत्र सेवा सूचना',
          paragraphs: [
            'Daxora एक स्वतंत्र वेबसाइट है। इसका YouTube, Google LLC, Instagram, Facebook या Meta Platforms, Inc. से कोई आधिकारिक संबंध या साझेदारी नहीं है।',
          ],
        },
      ],
      relatedHeading: 'संबंधित नीतियाँ और टूल्स',
    },
  },

  '/privacy-policy': {
    en: {
      eyebrow: 'Data Protection & Transparency',
      h1: 'Privacy Policy',
      lead: 'This Privacy Policy accurately describes what technical data Daxora processes, what we do not collect, how cookies and browser storage are used on https://www.daxora.in/, and how you can control your privacy choices.',
      lastUpdatedLabel: 'Last updated',
      lastUpdatedDate: 'November 29, 2026',
      sections: [
        {
          heading: '1. Information We Do Not Collect',
          paragraphs: [
            'Daxora does not require registration or user accounts. We do not collect or store your name, passwords, social media login credentials, session cookies from YouTube/Instagram/Facebook, payment details, or personal download histories.',
          ],
        },
        {
          heading: '2. Technical Data Processed Automatically',
          paragraphs: [
            'When you use Daxora to inspect or download a public link, limited technical data is processed solely to deliver the service and protect server stability:',
          ],
          bullets: [
            'Submitted Video URLs: The public URL you enter is transmitted to our processing backend (hosted on Render) to fetch available stream metadata and prepare your selected file.',
            'IP Address for Rate Limiting: Your IP address and recent request timestamps are held briefly in server memory to enforce per-IP sliding-window rate limits (preventing abuse and overload).',
            'Standard Infrastructure Access Logs: Our frontend hosting provider (Vercel) and backend hosting provider (Render) maintain standard web server/CDN access logs (such as IP address, timestamp, HTTP method, user-agent, and status code) for uptime, routing, and security.',
          ],
        },
        {
          heading: '3. Temporary File Storage & Automatic Deletion',
          paragraphs: [
            'When you initiate a download, the requested media stream (capped at 250 MB) is saved briefly in an isolated per-request temporary directory on our backend server so FFmpeg can merge audio and video when required and stream the file to your browser. Temporary files are automatically deleted shortly after download completion or expiration (default 10 minutes). We do not maintain any permanent media archive.',
          ],
        },
        {
          heading: '4. Cookies, Local Storage & Advertising Disclosure',
          paragraphs: [
            'We keep browser storage minimal and transparent:',
          ],
          bullets: [
            'Essential Local Storage: Daxora stores your cookie/privacy preference locally in your browser (key: daxora_privacy_consent_v1) so we remember your choice.',
            'Analytics & Tracking: Daxora does not currently run Google Analytics, Facebook Pixel, or third-party behavioral tracking scripts.',
            'Future Advertising (Google AdSense): Advertisements are NOT currently active on Daxora. If Daxora is later approved for Google AdSense and ads are enabled, Google and third-party ad vendors may use cookies (such as Google advertising cookies) to serve ads based on prior visits to this or other websites. You will be able to choose Essential Only or manage optional advertising cookie consent at any time using the Privacy & Cookie Settings control below or in the footer, and you may also manage ad personalization via Google Ads Settings (https://adssettings.google.com/).',
            'Clipboard Access: Browser clipboard reading is requested only when you explicitly tap the Paste button; pasted text stays in the input field unless you submit it.',
          ],
        },
        {
          heading: '5. Third-Party Services & External Platforms',
          paragraphs: [
            'Submitting a public YouTube, Instagram, or Facebook link causes our processing server to communicate with that platform’s public endpoints to retrieve stream metadata. Those third-party services operate independently under their own privacy policies and terms of service. Daxora also uses Google Fonts for typography.',
          ],
        },
        {
          heading: '6. Data Retention, Security & Children’s Privacy',
          paragraphs: [
            'We do not retain user profiles or permanent download logs. In-memory rate-limit counters expire automatically within minutes, and temporary media files expire automatically within ~10 minutes. All browser-to-server traffic uses HTTPS encryption.',
            'Daxora is not intended for children under the age of 13 (or the minimum digital consent age in your country), and we do not knowingly collect personal data from children.',
          ],
        },
        {
          heading: '7. Your Privacy Rights & Policy Changes',
          paragraphs: [
            'Depending on your region (such as the EEA/UK under GDPR, California under CCPA/CPRA, or India under the DPDP Act), you may have rights to request information about or deletion of any personal data you voluntarily send to us via direct correspondence. Because Daxora keeps no user accounts or download history, no personal user profile is stored on our servers. We may update this Privacy Policy whenever our technical practices or legal requirements change and will update the "Last updated" date at the top of this page.',
          ],
        },
      ],
      relatedHeading: 'Related Legal Pages',
    },
    hi: {
      eyebrow: 'डेटा सुरक्षा और पारदर्शिता',
      h1: 'गोपनीयता नीति (Privacy Policy)',
      lead: 'यह गोपनीयता नीति स्पष्ट रूप से बताती है कि Daxora (https://www.daxora.in/) कौन-सा सीमित तकनीकी डेटा प्रोसेस करता है, क्या एकत्र नहीं करता, और कुकीज़ व प्राइवेसी विकल्प कैसे काम करते हैं।',
      lastUpdatedLabel: 'अंतिम अपडेट',
      lastUpdatedDate: '29 नवंबर 2026',
      sections: [
        {
          heading: '1. हम कौन-सी जानकारी एकत्र नहीं करते',
          paragraphs: [
            'Daxora के लिए किसी अकाउंट या लॉगिन की आवश्यकता नहीं है। हम आपका नाम, पासवर्ड, सोशल मीडिया लॉगिन कुकीज़ या स्थायी डाउनलोड इतिहास एकत्र नहीं करते।',
          ],
        },
        {
          heading: '2. स्वतः प्रोसेस होने वाला तकनीकी डेटा',
          paragraphs: ['सेवा चलाने और सुरक्षा बनाए रखने के लिए केवल सीमित तकनीकी जानकारी प्रोसेस होती है:'],
          bullets: [
            'दर्ज किए गए URL: पब्लिक वीडियो लिंक केवल उपलब्ध फ़ॉर्मैट देखने और फ़ाइल तैयार करने के लिए हमारे सर्वर (Render) पर भेजे जाते हैं।',
            'रेट-लिमिटिंग के लिए IP पता: दुरुपयोग रोकने हेतु IP पता और अनुरोध समय अस्थायी रूप से सर्वर मेमोरी में रहता है।',
            'होस्टिंग लॉग्स: Vercel (फ्रंटएंड) और Render (बैकएंड) सुरक्षा और अपटाइम के लिए मानक HTTP लॉग्स रख सकते हैं।',
          ],
        },
        {
          heading: '3. अस्थायी फ़ाइलें और स्वतः डिलीट होना',
          paragraphs: [
            'डाउनलोड तैयार करने के लिए फ़ाइलें (अधिकतम 250 MB) अलग अस्थायी फ़ोल्डर में बनती हैं और ट्रांसफ़र के बाद या लगभग 10 मिनट में अपने आप डिलीट हो जाती हैं।',
          ],
        },
        {
          heading: '4. कुकीज़, लोकल स्टोरेज और विज्ञापन सूचना',
          paragraphs: ['हम ब्राउज़र स्टोरेज को न्यूनतम रखते हैं:'],
          bullets: [
            'आवश्यक लोकल स्टोरेज: आपकी कुकी पसंद याद रखने के लिए केवल स्थानीय प्राथमिकता सेव की जाती है।',
            'एनालिटिक्स: वर्तमान में Daxora पर कोई थर्ड-पार्टी ट्रैकिंग स्क्रिप्ट या एनालिटिक्स सक्रिय नहीं है।',
            'भविष्य के विज्ञापन (Google AdSense): वर्तमान में वेबसाइट पर कोई विज्ञापन सक्रिय नहीं हैं। यदि भविष्य में Google AdSense स्वीकृति मिलती है, तो विज्ञापन कुकीज़ आपकी सहमति और Google Ads Settings के अधीन होंगी।',
          ],
        },
        {
          heading: '5. थर्ड-पार्टी प्लेटफ़ॉर्म',
          paragraphs: [
            'YouTube, Instagram और Facebook के पब्लिक लिंक प्रोसेस करते समय उन प्लेटफ़ॉर्म की अपनी नीतियाँ लागू रहती हैं।',
          ],
        },
        {
          heading: '6. सुरक्षा और बच्चों की गोपनीयता',
          paragraphs: [
            'सभी कनेक्शन HTTPS द्वारा सुरक्षित हैं। यह सेवा 13 वर्ष से कम आयु के बच्चों के लिए नहीं है और हम जानबूझकर बच्चों का डेटा एकत्र नहीं करते।',
          ],
        },
        {
          heading: '7. आपके अधिकार और नीति अपडेट',
          paragraphs: [
            'चूँकि Daxora यूज़र अकाउंट या डाउनलोड इतिहास संग्रहित नहीं करता, सर्वर पर कोई व्यक्तिगत प्रोफ़ाइल सेव नहीं होती। किसी भी बदलाव पर ऊपर अंतिम अपडेट तिथि बदली जाएगी।',
          ],
        },
      ],
      relatedHeading: 'संबंधित कानूनी पेज',
    },
  },

  '/contact': {
    en: {
      eyebrow: 'Support & Official Inquiries',
      h1: 'Contact Us',
      lead: 'Reach out to the Daxora team for technical support, broken public link reports, privacy questions, or copyright and DMCA notices.',
      lastUpdatedLabel: 'Last updated',
      lastUpdatedDate: 'November 29, 2026',
      sections: [
        {
          heading: 'What You Can Contact Us About',
          paragraphs: [
            'To help us review your request quickly and accurately, please include relevant details depending on your inquiry type:',
          ],
          bullets: [
            'Technical & Link Issues: Include the public URL format, the error message displayed, and your browser/device type.',
            'Copyright or DMCA Complaints: Please review our Copyright and DMCA Policy (/dmca) first and include every required verification item so we can act promptly.',
            'Privacy & Data Questions: Reference the Privacy Policy section related to your question and do not include sensitive passwords or private account credentials.',
            'General Feedback: Suggestions for accessibility, supported public URL normalization, or documentation clarity are welcome.',
          ],
        },
        {
          heading: 'Important Notice About Private or Restricted Videos',
          paragraphs: [
            'Please note that we cannot unlock private accounts, Friends-only Facebook posts, members-only YouTube videos, DRM-protected streams, or login-restricted Instagram content. Requests asking to bypass platform security controls cannot be fulfilled.',
          ],
        },
      ],
      relatedHeading: 'Helpful Policies',
    },
    hi: {
      eyebrow: 'सहायता और आधिकारिक संपर्क',
      h1: 'संपर्क करें (Contact Us)',
      lead: 'तकनीकी सहायता, पब्लिक लिंक समस्या, गोपनीयता प्रश्न या कॉपीराइट/DMCA सूचना के लिए Daxora से संपर्क करें।',
      lastUpdatedLabel: 'अंतिम अपडेट',
      lastUpdatedDate: '29 नवंबर 2026',
      sections: [
        {
          heading: 'आप किन विषयों पर संपर्क कर सकते हैं',
          paragraphs: ['त्वरित और सटीक सहायता के लिए अपने संदेश में निम्न जानकारी शामिल करें:'],
          bullets: [
            'तकनीकी समस्या: पब्लिक लिंक का प्रकार, दिखाई गई त्रुटि और अपना ब्राउज़र/डिवाइस।',
            'कॉपीराइट या DMCA शिकायत: कृपया पहले हमारी कॉपीराइट और DMCA नीति (/dmca) पढ़ें और सभी आवश्यक विवरण शामिल करें।',
            'गोपनीयता प्रश्न: कृपया कोई पासवर्ड या निजी लॉगिन विवरण न भेजें।',
          ],
        },
        {
          heading: 'प्राइवेट वीडियो के संबंध में सूचना',
          paragraphs: [
            'हम प्राइवेट अकाउंट, लॉगिन-आवश्यक पोस्ट या DRM-सुरक्षित वीडियो को अनलॉक या बायपास नहीं करते।',
          ],
        },
      ],
      relatedHeading: 'उपयोगी नीतियाँ',
    },
  },

  '/terms-and-conditions': {
    en: {
      eyebrow: 'Acceptable Use & Legal Terms',
      h1: 'Terms and Conditions',
      lead: 'By accessing or using Daxora (https://www.daxora.in/), you agree to these Terms and Conditions. If you do not agree with any part of these terms, please do not use the website.',
      lastUpdatedLabel: 'Last updated',
      lastUpdatedDate: 'November 29, 2026',
      sections: [
        {
          heading: '1. Scope of Service',
          paragraphs: [
            'Daxora provides an online technical interface that inspects publicly accessible video links from supported platforms (YouTube, Instagram Reels, and Facebook) and converts or streams available formats to the user’s browser. Daxora does not host, upload, publish, or distribute third-party media libraries.',
          ],
        },
        {
          heading: '2. Permitted & Authorized Use Only',
          paragraphs: [
            'You may use Daxora solely to download content that you:',
          ],
          bullets: [
            'Created and own the rights to yourself (such as backing up your own public uploads);',
            'Have explicit written permission from the copyright owner to download; or',
            'Are expressly permitted to download under an applicable open license (such as Creative Commons where downloading is allowed) or statutory exception in your jurisdiction, consistent with the source platform’s terms.',
          ],
        },
        {
          heading: '3. Prohibited Conduct',
          paragraphs: [
            'When using Daxora, you agree NOT to:',
          ],
          bullets: [
            'Download copyrighted media, commercial movies, music, or creator videos without authorization where prohibited by law or the content provider’s terms;',
            'Attempt to bypass DRM, paywalls, age restrictions, private account settings, geo-blocks, or platform authentication mechanisms;',
            'Use bots, scrapers, or automated scripts to overload the API or circumvent server rate limits;',
            'Redistribute, resell, or commercially exploit downloaded third-party content without valid rights or licenses.',
          ],
        },
        {
          heading: '4. Intellectual Property & Trademarks',
          paragraphs: [
            'All website code, interface design, original text, and branding on Daxora belong to Daxora’s operator. All third-party trademarks, service marks, and logos (including YouTube, Google, Instagram, Facebook, and Meta) remain the exclusive property of their respective owners and are referenced solely for descriptive compatibility.',
          ],
        },
        {
          heading: '5. Service Limits & Availability',
          paragraphs: [
            'Downloads are subject to technical limits, including a maximum file size cap (250 MB), request timeouts, concurrent job limits, and per-IP rate limits. Third-party platforms may change their public endpoints or restrict automated access at any time without notice, which can affect availability.',
          ],
        },
        {
          heading: '6. Disclaimer of Warranties & Limitation of Liability',
          paragraphs: [
            'Daxora is provided on an "as is" and "as available" basis without warranties of any kind, express or implied. To the fullest extent permitted by applicable law, Daxora’s operator shall not be liable for any indirect, incidental, consequential, or special damages arising out of your use or inability to use the service, or any legal claim resulting from unauthorized downloads initiated by a user.',
          ],
        },
        {
          heading: '7. Modifications to Terms',
          paragraphs: [
            'We may revise these Terms and Conditions periodically to reflect legal, technical, or policy updates. Continued use of Daxora after changes are posted constitutes acceptance of the updated terms.',
          ],
        },
      ],
      relatedHeading: 'Related Legal Pages',
    },
    hi: {
      eyebrow: 'उपयोग की शर्तें',
      h1: 'नियम और शर्तें (Terms and Conditions)',
      lead: 'Daxora (https://www.daxora.in/) का उपयोग करके आप इन नियमों और शर्तों से सहमत होते हैं। यदि आप इनसे सहमत नहीं हैं, तो कृपया इस वेबसाइट का उपयोग न करें।',
      lastUpdatedLabel: 'अंतिम अपडेट',
      lastUpdatedDate: '29 नवंबर 2026',
      sections: [
        {
          heading: '1. सेवा का दायरा',
          paragraphs: [
            'Daxora केवल पब्लिक लिंक के लिए उपलब्ध फ़ॉर्मैट जाँचने और उन्हें आपके ब्राउज़र में स्ट्रीम करने का तकनीकी टूल है। हम किसी भी वीडियो सामग्री को होस्ट या प्रकाशित नहीं करते।',
          ],
        },
        {
          heading: '2. केवल अधिकृत उपयोग',
          paragraphs: ['आप Daxora का उपयोग केवल उस सामग्री के लिए कर सकते हैं:'],
          bullets: [
            'जिसके आप स्वयं निर्माता या स्वामी हैं;',
            'जिसे डाउनलोड करने के लिए आपके पास कॉपीराइट स्वामी की स्पष्ट अनुमति है; या',
            'जो लागू लाइसेंस और कानून के तहत डाउनलोड करने योग्य है।',
          ],
        },
        {
          heading: '3. प्रतिबंधित गतिविधियाँ',
          paragraphs: ['Daxora का उपयोग करते समय निम्न कार्य सख़्त मना हैं:'],
          bullets: [
            'बिना अनुमति के कॉपीराइट सामग्री डाउनलोड करना;',
            'DRM, पेवॉल, प्राइवेट अकाउंट या लॉगिन सुरक्षा को बायपास करने का प्रयास करना;',
            'बॉट्स या स्क्रिप्ट द्वारा सर्वर रेट-लिमिट का उल्लंघन करना।',
          ],
        },
        {
          heading: '4. सेवा सीमाएँ और दायित्व',
          paragraphs: [
            'डाउनलोड 250 MB सीमा, टाइमआउट और रेट-लिमिट के अधीन हैं। यह सेवा "जैसी है" (as is) आधार पर उपलब्ध है। अनधिकृत डाउनलोड के लिए उपयोगकर्ता स्वयं ज़िम्मेदार है।',
          ],
        },
      ],
      relatedHeading: 'संबंधित कानूनी पेज',
    },
  },

  '/dmca': {
    en: {
      eyebrow: 'Intellectual Property Protection',
      h1: 'Copyright and DMCA Policy',
      lead: 'Daxora respects the intellectual property rights of creators, publishers, and platforms. We do not host third-party media, do not bypass DRM or access restrictions, and respond promptly to valid copyright notices.',
      lastUpdatedLabel: 'Last updated',
      lastUpdatedDate: 'November 29, 2026',
      sections: [
        {
          heading: '1. Zero-Hosting Architecture & Technical Safeguards',
          paragraphs: [
            'Daxora does not upload, host, index, catalog, or permanently store any YouTube, Instagram, or Facebook videos on our servers. All media remains hosted exclusively on the original third-party platform. Temporary files created during an active user-initiated transfer are isolated and deleted automatically shortly after delivery or short expiration (~10 minutes).',
            'Our backend explicitly blocks DRM-protected content, paywalled or members-only videos, private posts, login-required streams, and live streams. We never bypass platform authentication or encryption.',
          ],
        },
        {
          heading: '2. Authorized Content Policy for Users',
          paragraphs: [
            'Users may only process URLs for content they own, created themselves, or have explicit legal permission from the copyright owner to save, and must comply with all applicable copyright laws and source-platform terms.',
          ],
        },
        {
          heading: '3. How to Submit a Copyright or DMCA Complaint',
          paragraphs: [
            'If you are a copyright owner (or an authorized agent) and believe that Daxora is being used to facilitate unauthorized access to your protected work, you may submit a written takedown or URL-blocking notice containing all of the following elements (consistent with 17 U.S.C. § 512(c)(3)):',
          ],
          bullets: [
            'Identification of the copyrighted work(s) claimed to have been infringed.',
            'The exact public URL(s) or channel/account identifiers you are requesting us to block from processing.',
            'Your full name, organization (if applicable), and verifiable contact information (email address and telephone number).',
            'A statement that you have a good-faith belief that the disputed use is not authorized by the copyright owner, its agent, or the law.',
            'A statement that the information in your notice is accurate and, under penalty of perjury, that you are the copyright owner or authorized to act on the owner’s behalf.',
            'Your physical or electronic signature.',
          ],
        },
        {
          heading: '4. Action on Valid Notices & Source-Platform Takedowns',
          paragraphs: [
            'Upon receiving a complete and valid copyright notice, we will review the request promptly and block processing of the identified URL(s) or take other appropriate compliance action.',
            'Because Daxora does not host the underlying video files, removing the media permanently from the internet also requires submitting a takedown notice directly to the hosting platform (YouTube, Instagram, or Facebook) where the video is published.',
          ],
        },
        {
          heading: '5. Repeat Infringement & No False Affiliation',
          paragraphs: [
            'We reserve the right to restrict IP addresses or URLs associated with repeated copyright complaints or abusive activity. Daxora is not affiliated with YouTube, Google, Instagram, Facebook, or Meta.',
          ],
        },
      ],
      relatedHeading: 'Related Compliance Pages',
    },
    hi: {
      eyebrow: 'बौद्धिक संपदा सुरक्षा',
      h1: 'कॉपीराइट और DMCA नीति',
      lead: 'Daxora सभी क्रिएटर्स और पब्लिशर्स के कॉपीराइट का सम्मान करता है। हम किसी भी तीसरे पक्ष के वीडियो को होस्ट नहीं करते और वैध कॉपीराइट शिकायतों पर त्वरित कार्रवाई करते हैं।',
      lastUpdatedLabel: 'अंतिम अपडेट',
      lastUpdatedDate: '29 नवंबर 2026',
      sections: [
        {
          heading: '1. जीरो-होस्टिंग और तकनीकी सुरक्षा',
          paragraphs: [
            'Daxora अपने सर्वर पर कोई भी YouTube, Instagram या Facebook वीडियो स्थायी रूप से होस्ट या संग्रहित नहीं करता। अस्थायी फ़ाइलें ट्रांसफ़र के तुरंत बाद स्वतः डिलीट हो जाती हैं। हमारा सर्वर DRM, पेवॉल, प्राइवेट पोस्ट और लॉगिन-आवश्यक वीडियो को स्पष्ट रूप से ब्लॉक करता है।',
          ],
        },
        {
          heading: '2. कॉपीराइट या DMCA शिकायत कैसे दर्ज करें',
          paragraphs: [
            'यदि आप कॉपीराइट स्वामी या अधिकृत प्रतिनिधि हैं और किसी विशेष URL की प्रोसेसिंग ब्लॉक कराना चाहते हैं, तो अपनी लिखित सूचना में निम्न विवरण शामिल करें:',
          ],
          bullets: [
            'कॉपीराइट कार्य की स्पष्ट पहचान।',
            'ब्लॉक करने योग्य सटीक पब्लिक URL।',
            'आपका पूरा नाम और सत्यापित संपर्क जानकारी।',
            'सद्भावना वक्तव्य कि विवादित उपयोग अधिकृत नहीं है।',
            'सत्यता एवं अधिकार की घोषणा और आपका इलेक्ट्रॉनिक या भौतिक हस्ताक्षर।',
          ],
        },
        {
          heading: '3. मूल प्लेटफ़ॉर्म पर शिकायत',
          paragraphs: [
            'चूँकि वीडियो मूल प्लेटफ़ॉर्म (YouTube, Instagram या Facebook) पर होस्ट हैं, वीडियो को इंटरनेट से स्थायी रूप से हटाने के लिए संबंधित प्लेटफ़ॉर्म पर भी कॉपीराइट रिपोर्ट दर्ज करें।',
          ],
        },
      ],
      relatedHeading: 'संबंधित नीतियाँ',
    },
  },

  '/disclaimer': {
    en: {
      eyebrow: 'Legal & Independence Notice',
      h1: 'Disclaimer',
      lead: 'Please read this Disclaimer carefully before using Daxora (https://www.daxora.in/). It clarifies our independent status, trademark ownership, user responsibilities, and service limitations.',
      lastUpdatedLabel: 'Last updated',
      lastUpdatedDate: 'November 29, 2026',
      sections: [
        {
          heading: '1. No Affiliation with Third-Party Platforms',
          paragraphs: [
            'Daxora is an independent web utility. Daxora is NOT affiliated with, associated with, authorized by, endorsed by, sponsored by, or in any way officially connected with YouTube, Google LLC, Instagram, Facebook, or Meta Platforms, Inc., or any of their subsidiaries or affiliates.',
            'The names YouTube, Instagram, Facebook, Google, and Meta, as well as related names, marks, emblems, and icons, are registered trademarks of their respective owners and are used solely to describe URL compatibility.',
          ],
        },
        {
          heading: '2. User Responsibility for Copyright & Platform Terms',
          paragraphs: [
            'Daxora acts purely as a technical browser utility for publicly accessible links. Users are solely responsible for verifying that they own the content, hold explicit permission from the rights holder, or otherwise have legal authorization before saving any video or audio file, and for respecting the Terms of Service of the source platform.',
          ],
        },
        {
          heading: '3. No Media Hosting & Accuracy of Information',
          paragraphs: [
            'Daxora does not host, control, or endorse any third-party videos linked by users. While we strive to keep our guides, FAQs, and format descriptions accurate and up to date, all content on this website is provided for general informational and technical utility purposes only and does not constitute legal advice.',
          ],
        },
        {
          heading: '4. Service Availability & Advertising Separation',
          paragraphs: [
            'We do not guarantee uninterrupted access to third-party media streams, as source platforms may alter availability, apply rate limits, or restrict access at any time.',
            'Advertisements are not currently active on Daxora. If advertising is later approved and enabled, any ad placements will be clearly distinguishable from download buttons, menus, and interactive controls, and Daxora will never use deceptive buttons or forced downloads.',
          ],
        },
      ],
      relatedHeading: 'Related Legal Pages',
    },
    hi: {
      eyebrow: 'कानूनी और स्वतंत्रता सूचना',
      h1: 'अस्वीकरण (Disclaimer)',
      lead: 'Daxora (https://www.daxora.in/) का उपयोग करने से पहले कृपया यह अस्वीकरण ध्यानपूर्वक पढ़ें।',
      lastUpdatedLabel: 'अंतिम अपडेट',
      lastUpdatedDate: '29 नवंबर 2026',
      sections: [
        {
          heading: '1. थर्ड-पार्टी प्लेटफ़ॉर्म से कोई संबद्धता नहीं',
          paragraphs: [
            'Daxora एक स्वतंत्र वेब टूल है। यह YouTube, Google LLC, Instagram, Facebook या Meta Platforms, Inc. से किसी भी प्रकार से संबद्ध, समर्थित या प्रायोजित नहीं है। सभी ट्रेडमार्क उनके संबंधित स्वामियों के हैं।',
          ],
        },
        {
          heading: '2. उपयोगकर्ता की कानूनी ज़िम्मेदारी',
          paragraphs: [
            'किसी भी पब्लिक वीडियो या ऑडियो को सेव करने से पहले यह सुनिश्चित करना पूरी तरह उपयोगकर्ता की ज़िम्मेदारी है कि उसके पास वैध अधिकार या अनुमति है और वह संबंधित प्लेटफ़ॉर्म की शर्तों का पालन कर रहा है।',
          ],
        },
        {
          heading: '3. सेवा उपलब्धता और जानकारी की सटीकता',
          paragraphs: [
            'इस वेबसाइट पर दी गई जानकारी सामान्य तकनीकी सहायता के लिए है और यह कानूनी सलाह नहीं है। वर्तमान में साइट पर कोई विज्ञापन सक्रिय नहीं हैं।',
          ],
        },
      ],
      relatedHeading: 'संबंधित कानूनी पेज',
    },
  },
};
