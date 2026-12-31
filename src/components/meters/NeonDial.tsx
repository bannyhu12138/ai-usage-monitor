import { useId } from 'react';
import ProviderLogo from '@/components/providers/ProviderLogo';
import { ProviderId } from '@/types';

type Props = { provider: ProviderId; primaryPct: number; secondaryPct?: number };

export default function NeonDial({ provider, primaryPct, secondaryPct }: Props) {
  // Each dial needs a distinct SVG reference when several providers are visible.
  const glowId = 'dial-glow-' + useId().replace(/:/g, '');
  return (
    <div className="neon-dial">
        <svg viewBox="0 0 112 112" width="100%" aria-hidden="true">
          <defs>
            <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
              <feGaussianBlur stdDeviation="3.5" />
            </filter>
          </defs>
          {Array.from({length:60}, (_,i) => (
            <path key={i} d={i%5 ? 'M56 2v2' : 'M56 1v5'} transform={`rotate(${i*6} 56 56)`}
              stroke="currentColor" opacity={i%5 ? .16 : .42} />
          ))}
          {[primaryPct,secondaryPct].map((pct,i) => pct == null ? null : (
            <g key={i} transform="rotate(-90 56 56)" fill="none" strokeWidth={i ? 4 : 5}>
              <circle cx="56" cy="56" r={44-i*10} stroke="currentColor" opacity=".19" className={i ? 'track-inner' : 'track-outer'} />
              {!!pct && <g strokeDasharray={`${pct} 100`} strokeLinecap="round">
                <circle cx="56" cy="56" r={44-i*10} pathLength="100"
                  stroke={i ? 'var(--inner)' : 'var(--outer)'} className="quota-halo" filter={`url(#${glowId})`} />
                <circle cx="56" cy="56" r={44-i*10} pathLength="100"
                  stroke={i ? 'var(--inner)' : 'var(--outer)'} className={i ? 'quota-inner' : 'quota-outer'} />
                <circle cx="56" cy="56" r={44-i*10} pathLength="100"
                  className="quota-core" stroke="#ffffff" strokeWidth="var(--neon-core-width, 1.7)" opacity="var(--neon-core-opacity, 0.92)" />
              </g>}
            </g>
          ))}
        </svg>
        <div className="dial-logo"><ProviderLogo provider={provider} size={28} /></div>
    </div>
  );
}
