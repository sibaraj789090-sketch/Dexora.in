import { ClipboardPaste, Copy, Download } from 'lucide-react';
import type { TranslationStrings } from '../i18n/translations';

interface HowItWorksSectionProps {
  t: TranslationStrings;
}

const STEP_ICONS = [Copy, ClipboardPaste, Download];

const STEP_GRADIENTS = [
  'from-[#EC4899] to-[#9333EA]',
  'from-[#9333EA] to-[#6366F1]',
  'from-[#6366F1] to-[#2563EB]',
];

export function HowItWorksSection({ t }: HowItWorksSectionProps) {
  return (
    <section id="how-it-works" className="scroll-mt-24 space-y-8">
      <div className="mx-auto max-w-2xl space-y-2.5 text-center">
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          {t.howItWorks.sectionTitle}
        </h2>
        <p className="text-sm sm:text-base leading-relaxed text-slate-600">
          {t.howItWorks.sectionSubtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3">
        {t.howItWorks.steps.map((step, index) => {
          const Icon = STEP_ICONS[index] || Download;
          const gradient = STEP_GRADIENTS[index] || STEP_GRADIENTS[0];

          return (
            <div
              key={step.number}
              className="group relative flex flex-col gap-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_30px_-18px_rgba(79,70,229,0.16)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-[0_18px_36px_-18px_rgba(124,58,237,0.22)]"
            >
              <div className="flex items-center justify-between gap-3">
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${gradient} text-white shadow-md shadow-purple-500/20`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="font-mono text-sm font-bold text-slate-400">
                  {step.number}.
                </span>
              </div>

              <div className="space-y-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  {step.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
