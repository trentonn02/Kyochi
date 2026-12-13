// A tier's mark: a small faceted piece of its metal (bronze, silver, gold) or a cut gem (diamond).
import { useId } from 'react';
import type { MetalTier } from '../srs/tiers';

const COLORS: Record<Exclude<MetalTier, ''>, [string, string, string]> = {
  // light, mid, dark
  bronze: ['#f2c49a', '#c07a45', '#7a4a26'],
  silver: ['#ffffff', '#b8c0ca', '#6b737c'],
  gold: ['#fff2b8', '#e0ac1e', '#8f6508'],
  diamond: ['#e9fcff', '#2fc6da', '#0b6578'],
};

export function TierMedal({ tier, size = 14 }: { tier: Exclude<MetalTier, ''>; size?: number }) {
  const id = 'tm' + useId().replace(/:/g, '');
  const [l, m, d] = COLORS[tier];
  const grad = (
    <defs>
      <linearGradient id={id} x1="0.1" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor={l} />
        <stop offset="0.55" stopColor={m} />
        <stop offset="1" stopColor={d} />
      </linearGradient>
    </defs>
  );
  if (tier === 'diamond')
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className="tier-medal diamond">
        {grad}
        <path d="M4.5 2.5h7l3 4L8 14.5 1.5 6.5Z" fill={`url(#${id})`} stroke={d} strokeWidth="0.7" strokeLinejoin="round" />
        <path d="M1.5 6.5h13M6 2.5l-1 4 3 8 3-8-1-4M5 6.5 8 2.5l3 4" fill="none" stroke={d} strokeOpacity="0.4" strokeWidth="0.5" strokeLinejoin="round" />
        <path d="M5.3 4 4.6 5.6" stroke="#fff" strokeOpacity="0.9" strokeWidth="0.9" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={`tier-medal ${tier}`}>
      {grad}
      {/* a cut hexagonal piece: outer facets around a flat table */}
      <path d="M8 1.2 14 4.6v6.8L8 14.8 2 11.4V4.6Z" fill={`url(#${id})`} stroke={d} strokeWidth="0.7" strokeLinejoin="round" />
      <path d="M8 4.6 11 6.3v3.4L8 11.4 5 9.7V6.3Z" fill={l} fillOpacity="0.45" stroke={d} strokeOpacity="0.35" strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M8 1.2v3.4M14 4.6l-3 1.7M14 11.4l-3-1.7M8 14.8v-3.4M2 11.4l3-1.7M2 4.6l3 1.7" stroke={d} strokeOpacity="0.3" strokeWidth="0.5" />
    </svg>
  );
}
