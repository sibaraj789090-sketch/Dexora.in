import { Film, Headphones, MonitorPlay, ShieldCheck, Smartphone, Zap } from 'lucide-react';
import type { TranslationStrings } from '../i18n/translations';

interface FeaturesSectionProps {
  t: TranslationStrings;
}

const FEATURE_VISUALS = {
  fast: {
    Icon: Zap,
    gradient: 'from-[#EC4899] to-[#9333EA]',
  },
  hd: {
    Icon: MonitorPlay,
    gradient: 'from-[#9333EA] to-[#6366F1]',
  },
  mp4: {
    Icon: Film,
    gradient: 'from-[#6366F1] to-[#2563EB]',
  },
  audio: {
    Icon: Headphones,
    gradient: 'from-[#D946EF] to-[#7C3AED]',
  },
  mobile: {
    Icon: Smartphone,
    gradient: 'from-[#8B5CF6] to-[#3B82F6]',
  },
  privacy: {
    Icon: ShieldCheck,
    gradient: 'from-[#7C3AED] to-[#1D4ED8]',
  },
} as const;

export function FeaturesSection({ t }: FeaturesSectionProps) {
  return (
    <section id="features" className="scroll-mt-24 space-y-8">
      <div className="mx-auto max-w-2xl space-y-2.5 text-center">
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          {t.features.sectionTitle}
        </h2>
        <p className="text-sm sm:text-base leading-relaxed text-slate-600">
          {t.features.sectionSubtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
        {t.features.items.map((item) => {
          const { Icon, gradient } = FEATURE_VISUALS[item.id];
          return (
            <article
              key={item.id}
              className="flex flex-col gap-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_10px_28px_-18px_rgba(99,102,241,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-[0_18px_36px_-18px_rgba(124,58,237,0.2)]"
            >
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br ${gradient} text-white shadow-sm`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>

              <div className="space-y-2">
                <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  {item.description}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
