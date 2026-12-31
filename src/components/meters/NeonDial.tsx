import { useId } from 'react';
import ProviderLogo from '@/components/providers/ProviderLogo';
import { ProviderId } from '@/types';

type Props = { provider: ProviderId; primaryPct: number; secondaryPct?: number };

export default function NeonDial({ provider, primaryPct, secondaryPct }: Props) {
  const id = useId();
  return (
    <div className="neon-dial">
        <svg viewBox="0 0 112 112" width="100%" aria-hidden="true">
          <defs>
            {[['#67f7ff', '#00b8ff'], ['#ff80cf', '#ff2a9d']].map(([start, end], i) =>
              <linearGradient key={i} id={id+i} x2="100%" y2="100%">
                <stop stopColor={start} />
                <stop offset="100%" stopColor={end} />
              </linearGradient>)}
          </defs>
          {Array.from({length:60}, (_,i) => (
            <path key={i} d={i%5 ? 'M56 2v2' : 'M56 1v5'} transform={`rotate(${i*6} 56 56)`}
              stroke="currentColor" opacity={i%5 ? .16 : .42} />
          ))}
          {[primaryPct,secondaryPct].map((pct,i) => pct == null ? null : (
            <g key={i} transform="rotate(-90 56 56)" fill="none" strokeWidth={i ? 4 : 5}>
              <circle cx="56" cy="56" r={44-i*10} stroke="currentColor" opacity=".19" className={i ? 'track-inner' : 'track-outer'} />
              {!!pct && <circle cx="56" cy="56" r={44-i*10} pathLength="100"
                strokeDasharray={`${pct} 100`} strokeLinecap="round"
                stroke={`url(#${id+i})`} className={i ? 'quota-inner' : 'quota-outer'} />}
            </g>
          ))}
        </svg>
        <div className="dial-logo"><ProviderLogo provider={provider} size={28} /></div>
    </div>
  );
}
