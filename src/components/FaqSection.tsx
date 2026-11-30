import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { TranslationStrings } from '../i18n/translations';

interface FaqSectionProps {
  t: TranslationStrings;
}

export function FaqSection({ t }: FaqSectionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" aria-labelledby="home-faq-heading" className="scroll-mt-24 space-y-8">
      <div className="mx-auto max-w-2xl space-y-2.5 text-center">
        <h2
          id="home-faq-heading"
          className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900"
        >
          {t.faq.sectionTitle}
        </h2>
        <p className="text-sm sm:text-base leading-relaxed text-slate-600">
          {t.faq.sectionSubtitle}
        </p>
      </div>

      <div className="mx-auto max-w-3xl divide-y divide-slate-200/80 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_12px_32px_-18px_rgba(99,102,241,0.14)]">
        {t.faq.items.map((item, idx) => {
          const isOpen = openIndex === idx;
          const buttonId = `home-faq-trigger-${idx}`;
          const panelId = `home-faq-panel-${idx}`;
          return (
            <div key={item.question}>
              <h3 className="m-0">
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-4 px-5 sm:px-6 py-4 text-left transition-colors hover:bg-purple-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7C3AED] cursor-pointer"
                >
                  <span className="text-sm sm:text-base font-bold text-slate-900">
                    {item.question}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`h-5 w-5 shrink-0 text-[#7C3AED] transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </h3>

              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                hidden={!isOpen}
                className="px-5 sm:px-6 pb-5 pt-0.5 text-sm leading-relaxed text-slate-600"
              >
                {item.answer}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
