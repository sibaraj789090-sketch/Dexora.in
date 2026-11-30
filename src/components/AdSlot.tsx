import { ADSENSE_CLIENT_ID } from '../seo/pages';

interface AdSlotProps {
  /**
   * Reserved placement identifier strictly separated from download buttons,
   * URL inputs, header menus, and navigation controls.
   */
  placement: 'editorial-mid' | 'editorial-lower';
}

/**
 * Dormant AdSense placement container.
 *
 * Intentionally renders nothing until:
 * 1) Google AdSense approval is granted, AND
 * 2) A real publisher ID (VITE_ADSENSE_CLIENT_ID) and approved ad unit code are explicitly enabled.
 *
 * Never injects fake publisher IDs, fake ad scripts, or empty boxes before approval.
 */
export function AdSlot({ placement }: AdSlotProps) {
  if (!ADSENSE_CLIENT_ID) {
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      data-ad-placement={placement}
      className="mx-auto my-2 max-w-4xl rounded-2xl border border-slate-200/70 bg-white/70 p-4 text-center"
    >
      <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
        Advertisement
      </p>
    </aside>
  );
}
