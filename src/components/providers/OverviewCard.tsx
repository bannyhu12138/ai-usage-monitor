import AccountConnection from './AccountConnection';
import ProviderLogo from '@/components/providers/ProviderLogo';
import Sparkline from '@/components/charts/Sparkline';

import LimitEta, { forecastFor } from '@/components/meters/LimitEta';
import {
  ModelBreakdownEntry,
  ProviderId,
  ProviderStatus,
  TrendData,
  UsageAlert,
  UsageSnapshot,
} from '@/types';
import { getProviderAccessState, providerAccessDotClass } from '@/utils/providerAccess';
import { displayWindows, quotaGroupLabel, windowLabel } from '@/utils/usageWindows';
import { useUsageStore } from '@/stores/usageStore';
import { formatUsd, todayCostUsd } from '@/utils/format';


const providerMeta: Record<ProviderId, { label: string; tint: 'claude' | 'codex' | 'antigravity'; color: string }> = {
  claude: { label: 'Claude', tint: 'claude', color: '#ff53af' },
  codex: { label: 'Codex', tint: 'codex', color: '#00e5ff' },
  antigravity: { label: 'Antigravity', tint: 'antigravity', color: '#b694ff' },
};

const widgetWindowLabel = (windowType?: string) => {
  switch (windowType) {
    case 'five_hour': return '5H';
    case 'seven_day': return '7D';
    case 'daily': return 'DAY';
    case 'monthly': return 'MO';
    case 'weekly': return 'WK';
    case 'session': return 'SES';
    default: return 'WIN';
  }
};

const severityColor: Record<UsageAlert['severity'], string> = {
  warning: 'var(--severity-warning)',
  high: 'var(--severity-high)',
  critical: 'var(--severity-critical)',
};

const formatTokens = (value: number) => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
};

type OverviewCardProps = {
  provider: ProviderId;
  snapshot?: UsageSnapshot;
  trend?: TrendData;
  breakdown?: ModelBreakdownEntry[];
  alerts?: UsageAlert[];
  status?: ProviderStatus;
  onClick: () => void;
};

const OverviewCard = ({ provider, snapshot, trend, breakdown = [], alerts = [], status, onClick }: OverviewCardProps) => {
  const meta = providerMeta[provider];

  const costToday = todayCostUsd(trend?.points);
  const authState = useUsageStore((s) => s.authStates[provider]);
  const forecasts = useUsageStore((s) => s.forecasts[provider]);
  const access = getProviderAccessState(status, snapshot, authState);
  const [primary, secondary] = displayWindows(access.health === 'active' ? snapshot : undefined);
  const primaryPct = Math.max(0, Math.min(100, primary?.utilization ?? 0));
  const secondaryPct = secondary ? Math.max(0, Math.min(100, secondary.utilization ?? 0)) : undefined;
  const healthClass = providerAccessDotClass(access.health);

  return (
    <div
      className={`overview-card-v2 glass-${meta.tint}`}
      onClick={event => { if (!(event.target as Element).closest("dialog,button")) onClick(); }}
    >
      {/* Left: Gauge */}
      <div className="overview-card-gauge-wrap">
        <svg viewBox="0 0 112 112" width="100%" aria-hidden="true">
          {Array.from({length:60}, (_,i) => (
            <path key={i} d={i%5 ? 'M56 2v2' : 'M56 1v5'} transform={`rotate(${i*6} 56 56)`}
              stroke="currentColor" opacity={i%5 ? .32 : .8} />
          ))}
          {[primaryPct,secondaryPct].map((pct,i) => pct == null ? null : (
            <g key={i} transform="rotate(-90 56 56)" fill="none" strokeWidth={i ? 4 : 5}>
              <circle cx="56" cy="56" r={44-i*10} stroke="currentColor" opacity=".19" className={i ? 'track-inner' : 'track-outer'} />
              {!!pct && [false,true].map(core => <circle key={String(core)} cx="56" cy="56" r={44-i*10} pathLength="100"
                strokeDasharray={`${pct} 100`} strokeLinecap="round"
                stroke="currentColor" className={core ? 'quota-core' : i ? 'quota-inner' : 'quota-outer'} />)}
            </g>
          ))}
        </svg>
        <div className="dial-logo"><ProviderLogo provider={provider} size={28} /></div>
      </div>

      {/* Center: Identity + metrics */}
      <div className="overview-card-body">
        <div className="overview-card-title-row">

          <button type="button" className="overview-card-title" onClick={onClick}>{meta.label}</button>
          <span className={`nav-tab-dot ${healthClass}`} />
          <span
            className="overview-card-status-badge"
            style={{ color: access.color, borderColor: access.color }}
          >
            {access.label}
          </span>
        </div>

        {/* Usage windows */}
        <div className="overview-card-windows">
          {snapshot && primary ? (
            <>
              <div className="overview-card-window">
                <div className="overview-card-window-head">
                  <span className={`widget-provider-window-label${primary?.group ? ' grouped' : ''}`}>
                    {quotaGroupLabel(primary?.group) || widgetWindowLabel(primary?.window_type)}
                  </span>
                  <span className="overview-card-pct" style={{ color: primaryPct > 80 ? "var(--severity-critical)" : undefined }}>
                    {primaryPct.toFixed(0)}%
                  </span>
                </div>
                <div className="quota-timing">
                  {primary?.group && <span className="quota-period">{windowLabel(primary).replace(" Window", "")}</span>}
                  <LimitEta replacesReset resetsAt={primary?.resets_at} forecast={forecastFor(forecasts, primary)} className="overview-card-reset" />
                </div>
              </div>
              {secondaryPct != null && secondary && (
                <div className="overview-card-window">
                  <div className="overview-card-window-head">
                    <span className={`widget-provider-window-label${secondary?.group ? ' grouped' : ''}`}>
                      {quotaGroupLabel(secondary?.group) || widgetWindowLabel(secondary?.window_type)}
                    </span>
                    <span className="overview-card-pct" style={{ color: secondaryPct > 80 ? "var(--severity-critical)" : undefined }}>
                      {secondaryPct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="quota-timing">
                    {secondary?.group && <span className="quota-period">{windowLabel(secondary).replace(" Window", "")}</span>}
                    <LimitEta replacesReset resetsAt={secondary?.resets_at} forecast={forecastFor(forecasts, secondary)} className="overview-card-reset" />
                  </div>
                </div>
              )}
            </>
          ) : (
            <AccountConnection provider={provider} />
          )}
        </div>

        {/* Model + alerts row */}
          <div className="overview-card-meta-row">
            {breakdown.length > 0 && (
              <span className="overview-card-model-chip">
                {breakdown[0].model} · {formatTokens(breakdown[0].total_tokens)}
              </span>
            )}
            {alerts.length > 0 && (
              <div className="overview-card-alerts">
                {alerts.slice(0, 2).map((alert) => (
                  <span
                    key={`${alert.group ?? ''}-${alert.window_type}-${alert.threshold_percent}`}
                    className="overview-card-alert-badge"
                    style={{
                      color: severityColor[alert.severity],
                      borderColor: severityColor[alert.severity],
                    }}
                  >
                    {alert.severity}
                  </span>
                ))}
              </div>
            )}
          </div>
      </div>

      {/* Right: Sparkline + cost */}
      <div className="overview-card-spark-col">
        <div className="overview-card-spark">
          <Sparkline points={trend?.points ?? []} color={meta.color} height={40} />
        </div>
        <div className="overview-card-cost-row">
          <span className="overview-card-cost-label">Today</span><span className="overview-card-cost">{trend?.points.length ? formatUsd(costToday) : "—"}</span>
          <span className="overview-card-cost-label">
            {trend?.points.length ? `${trend.days}d · ${formatUsd(trend.total_cost_usd)}` : ""}
          </span>
        </div>
      </div>
    </div>
  );
};

export default OverviewCard;
