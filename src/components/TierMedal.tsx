// A tier's badge: a medal on a ribbon for bronze, silver and gold, a cut teal gem for diamond.
import { useId } from 'react';
import type { MetalTier } from '../srs/tiers';

const METAL: Record<'bronze' | 'silver' | 'gold', [string, string, string]> = {
  // light, mid, dark
  bronze: ['#f0be8f', '#c07a45', '#7a4a26'],
  silver: ['#ffffff', '#b8c0ca', '#6b737c'],
  gold: ['#fff0b0', '#e0ac1e', '#8f6508'],
};

export function TierMedal({ tier, size = 28 }: { tier: Exclude<MetalTier, ''>; size?: number }) {
  const id = 'tm' + useId().replace(/:/g, '');
  if (tier === 'diamond')
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="tier-medal diamond">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e9fffb" />
            <stop offset="0.5" stopColor="#2fd4c4" />
            <stop offset="1" stopColor="#0b6f69" />
          </linearGradient>
        </defs>
        {/* a brilliant cut seen from the side: table, crown facets, pavilion */}
        <path d="M9 6h14l6 8-13 15L3 14Z" fill={`url(#${id})`} stroke="#0b6f69" strokeWidth="1" strokeLinejoin="round" />
        <path d="M3 14h26M9 6l3 8 4-8 4 8 3-8M12 14l4 15 4-15" fill="none" stroke="#0b6f69" strokeOpacity="0.45" strokeWidth="0.9" strokeLinejoin="round" />
        <path d="M11 8.5l1.6 4" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  const [l, m, d] = METAL[tier];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={`tier-medal ${tier}`}>
      <defs>
        <radialGradient id={id} cx="0.38" cy="0.34" r="0.75">
          <stop offset="0" stopColor={l} />
          <stop offset="0.55" stopColor={m} />
          <stop offset="1" stopColor={d} />
        </radialGradient>
      </defs>
      {/* ribbon */}
      <path d="M10 1h5l2 9h-5Z" fill="#c4473f" />
      <path d="M17 1h5l-2 9h-5Z" fill="#3f6fb0" />
      {/* medal */}
      <circle cx="16" cy="20" r="10" fill={`url(#${id})`} stroke={d} strokeWidth="1" />
      <circle cx="16" cy="20" r="6.8" fill="none" stroke={d} strokeOpacity="0.45" strokeWidth="0.9" />
      <path d="M16 15.6l1.3 2.7 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4Z" fill={l} fillOpacity="0.9" stroke={d} strokeOpacity="0.4" strokeWidth="0.5" />
    </svg>
  );
}
