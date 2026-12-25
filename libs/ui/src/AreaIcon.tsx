import type { CareAreaKey } from '@albarakah/domain';

/** Line icons for the care areas a patient picks from ("what's bothering you?"). */
const PATHS: Record<CareAreaKey, React.ReactNode> = {
  general: <><path d="M14 14.76V4a2 2 0 0 0-4 0v10.76a4 4 0 1 0 4 0Z" /><path d="M12 9v7" /></>,
  child: <><circle cx="12" cy="13" r="7" /><path d="M9.5 12.5h.01M14.5 12.5h.01M10 15.8a2.6 2.6 0 0 0 4 0M12 6c0-1.6 1-2.6 2.6-2.6" /></>,
  women: <><circle cx="12" cy="9" r="5" /><path d="M12 14v7M9 18h6" /></>,
  skin: <><path d="M11 3l1.8 4.7 4.7 1.8-4.7 1.8L11 16l-1.8-4.7L4.5 9.5l4.7-1.8Z" /><path d="M18 14l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z" /></>,
  stomach: <path d="M9 3v4c0 2-3 3-3 7a6 6 0 0 0 6 6c3.6 0 6-2 6-5s-2.6-4.4-5-4.4S10.5 9.5 10.5 7.5V3" />,
  breathing: <><path d="M12 4v7M12 11l-3 2M12 11l3 2" /><path d="M8.5 7C6 7 4 11 4 16c0 2 1 3 2.5 3S9 18 9 16V9.5C9 8 9 7 8.5 7ZM15.5 7C18 7 20 11 20 16c0 2-1 3-2.5 3S15 18 15 16V9.5C15 8 15 7 15.5 7Z" /></>,
  heart: <><path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" /><path d="M7.5 12.5h2.5l1-2 2 4 1-2h2.5" /></>,
  diabetes: <><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z" /><path d="M10 14.5h4M12 12.5v4" /></>,
  bones: <><path d="M9.2 9.2l5.6 5.6" /><circle cx="6.5" cy="8.5" r="2" /><circle cx="8.5" cy="6.5" r="2" /><circle cx="15.5" cy="17.5" r="2" /><circle cx="17.5" cy="15.5" r="2" /></>,
  ent: <><path d="M7 9.5a5 5 0 0 1 10 0c0 3.2-3 4-3 7.2a3 3 0 0 1-5.4 1.8" /><path d="M10 9.5a2 2 0 0 1 4 0c0 1.5-2 2-2 3.5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
  mind: <><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /><path d="M16 4h3l-3 3.5h3" /></>,
};

export function AreaIcon({ area }: { area: CareAreaKey }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="area-icon">
      {PATHS[area]}
    </svg>
  );
}

/** A soft tint per area, so the grid reads at a glance. */
export const AREA_HUE: Record<CareAreaKey, number> = {
  general: 204, child: 32, women: 330, skin: 18, stomach: 145, breathing: 190,
  heart: 352, diabetes: 262, bones: 40, ent: 172, eye: 220, mind: 282,
};
