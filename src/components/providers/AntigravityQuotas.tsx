import { periodPair, quotaGroupLabel } from '@/utils/usageWindows';
import ResetCountdown from '@/components/meters/ResetCountdown';
import LimitEta, { forecastFor } from '@/components/meters/LimitEta';
import { UsageSnapshot } from '@/types';
import { useUsageStore } from '@/stores/usageStore';


type Props = { snapshot: UsageSnapshot };

/** Subscription quota is percent-only: never derive token counts from it. */
export default function AntigravityQuotas({ snapshot }: Props) {
  const forecasts = useUsageStore((s) => s.forecasts.antigravity);
  const groups = new Map<string, typeof snapshot.windows>();
  for (const window of snapshot.windows) {
    const name = quotaGroupLabel(window.group) || 'Antigravity';
    groups.set(name, [...(groups.get(name) || []), window]);
  }
  if (!groups.size) return <span>Quota unavailable</span>;
  return <div className="antigravity-quotas">
    {snapshot.stale && <span className="antigravity-stale" title={`Last verified ${new Date(snapshot.fetched_at).toLocaleString()}`}>STALE</span>}
    {Array.from([...groups].sort(([a], [b]) => Number(b === "GEMINI") - Number(a === "GEMINI")), ([name, windows]) => <section data-muted={name === "CLAUDE/GPT"} className="antigravity-quota-group" key={name}>
      <h4>{name}</h4>
      <div className="antigravity-quota-tiles">
        {periodPair(windows).map((quota, index) => {
          const type = index ? 'weekly' : 'five_hour';
          if (!quota) return <div data-period={type} className="overview-card-window antigravity-quota-tile" key={type}><span className="widget-provider-window-label">{type === 'five_hour' ? '5小时' : '每周'}</span><strong className="antigravity-quota-state">UNAVAILABLE</strong></div>;
          const pct = Math.max(0, Math.min(100, quota.utilization));
          const label = type === 'five_hour' ? '5小时' : '每周';
          const forecast = forecastFor(forecasts, quota);
          return <div data-period={type} className="overview-card-window antigravity-quota-tile" key={quota.quota_id || type} title={`${pct.toFixed(2)}% consumed · ${(100-pct).toFixed(2)}% remaining`}>
            <div className="overview-card-window-head"><span className="widget-provider-window-label">{label}</span><strong className="overview-card-pct" data-tone={quota.disabled ? 'disabled' : type}>{quota.disabled ? '—' : `${(100-pct).toFixed(0)}%`}</strong></div>
            <span className={`antigravity-quota-state ${quota.disabled ? 'disabled' : pct >= 100 ? 'exhausted' : ''}`}>{quota.disabled ? 'DISABLED' : pct >= 100 ? 'EXHAUSTED' : `剩余`}</span>
            <span className="antigravity-reset" title={quota.resets_at ? new Date(quota.resets_at).toLocaleString() : 'Reset time unavailable'}>{quota.disabled ? '—' : quota.resets_at ? <ResetCountdown resetsAt={quota.resets_at} /> : 'RESET UNKNOWN'}</span>
            {!quota.disabled && <LimitEta forecast={forecast} className="overview-card-reset" />}
          </div>;
        })}
      </div>
    </section>)}
  </div>;
}
