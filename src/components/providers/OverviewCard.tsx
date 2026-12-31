import AccountConnection from './AccountConnection';
import NeonDial from '@/components/meters/NeonDial';
import Sparkline from '@/components/charts/Sparkline';

import Remaining from '@/components/providers/Remaining';
import {
  ModelBreakdownEntry,
  ProviderId,
  ProviderStatus,
  TrendData,
  UsageAlert,
  UsageSnapshot,
} from '@/types';
import { getProviderAccessState, providerAccessDotClass } from '@/utils/providerAccess';
import { ringWindows, remainingPct } from '@/utils/usageWindows';
import { useUsageStore } from '@/stores/usageStore';
import { formatUsd, todayCostUsd } from '@/utils/format';


const providerMeta: Record<ProviderId, { label: string; tint: 'claude' | 'codex' | 'antigravity' | 'grok'; color: string }> = {
  claude: { label: 'Claude', tint: 'claude', color: '#ff53af' },
  codex: { label: 'Codex', tint: 'codex', color: '#00e5ff' },
  antigravity: { label: 'Antigravity', tint: 'antigravity', color: '#b694ff' },
  grok: { label: 'Grok', tint: 'grok', color: '#99b8cd' },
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
  const access = getProviderAccessState(status, snapshot, authState);
  const [primary, secondary] = ringWindows(access.health === 'active' ? snapshot : undefined);
  const primaryPct = primary ? remainingPct(primary.utilization) : 0;
  const secondaryPct = secondary ? remainingPct(secondary.utilization) : undefined;
  const healthClass = providerAccessDotClass(access.health);

  return (
    <div
      className={`overview-card-v2 glass-${meta.tint}`}
      onClick={event => { if (!(event.target as Element).closest("dialog,button")) onClick(); }}
    >
      {/* Left: Gauge */}
      <div className="overview-card-gauge-wrap">
        <NeonDial provider={provider} primaryPct={primaryPct} secondaryPct={secondaryPct} />
      </div>

      {/* Center: Identity + metrics */}
      <div className={snapshot?.windows.some(w => w.group) ? "overview-card-body grouped-body" : "overview-card-body"}>
        <div className="overview-card-title-row">

          <button type="button" className="overview-card-title" onClick={onClick}>{meta.label}</button>
          <span className={`nav-tab-dot ${healthClass}`} />
          <span
            className="overview-card-status-badge"
            style={{ color: access.color, borderColor: access.color }}
          >
            {access.health === 'active' && snapshot ? '剩余额度 · '+new Date(snapshot.fetched_at).toLocaleTimeString('zh-CN',{hour12:false})+' 更新' : access.label}
          </span>
        </div>

        {/* Usage windows */}
        <div className="overview-card-windows">
          {snapshot && access.health === 'active' ? (
            <Remaining snapshot={snapshot} />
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
