import type { TranslationStrings } from '../i18n/translations';

interface LoadingSkeletonProps {
  t: TranslationStrings;
}

export function LoadingSkeleton({ t }: LoadingSkeletonProps) {
  return (
    <section
      aria-live="polite"
      aria-busy="true"
      className="rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-7 shadow-[0_14px_34px_-14px_rgba(124,58,237,0.14)]"
    >
      <div className="mb-6 space-y-2">
        <h2 className="text-base font-bold text-slate-900">{t.loading.title}</h2>
        <p className="text-sm text-slate-600">{t.loading.subtitle}</p>
        <div className="h-2 w-full overflow-hidden rounded-full bg-purple-100">
          <div className="indeterminate-bar h-full w-1/2 rounded-full bg-gradient-to-r from-[#EC4899] via-[#9333EA] to-[#3B82F6]" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="shimmer-bar aspect-video w-full rounded-2xl bg-slate-100" />
          <div className="space-y-2.5">
            <div className="shimmer-bar h-5 w-4/5 rounded-lg bg-slate-100" />
            <div className="shimmer-bar h-4 w-3/5 rounded-lg bg-slate-100" />
          </div>
        </div>

        <div className="space-y-3 lg:col-span-7">
          <div className="shimmer-bar h-11 w-56 rounded-xl bg-slate-100" />
          <div className="space-y-2.5">
            <div className="shimmer-bar h-16 w-full rounded-2xl bg-slate-100" />
            <div className="shimmer-bar h-16 w-full rounded-2xl bg-slate-100" />
            <div className="shimmer-bar h-16 w-full rounded-2xl bg-slate-100" />
          </div>
          <div className="shimmer-bar h-12 w-full rounded-2xl bg-slate-100" />
        </div>
      </div>
    </section>
  );
}
