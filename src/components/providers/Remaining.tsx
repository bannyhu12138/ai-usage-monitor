import ResetCountdown from '@/components/meters/ResetCountdown';
import { periodPair, quotaGroupLabel, remainingPct, ringWindows, windowLabel } from '@/utils/usageWindows';
import { UsageSnapshot } from '@/types';

export default function Remaining({ snapshot }: { snapshot: UsageSnapshot }) {
  const pair = ringWindows(snapshot);
  const shared = periodPair(snapshot.windows.filter(w => quotaGroupLabel(w.group) === 'CLAUDE/GPT'));
  const gemini = snapshot.windows.some(w => quotaGroupLabel(w.group) === 'GEMINI');
  return <>
    {pair.map((w, i) => (
      <div className="overview-card-window" key={i} data-period={i ? 'weekly' : 'five_hour'}>
        <div className="overview-card-window-head">
          <span className="widget-provider-window-label">{i ? '每周' : '5小时'}</span>
          <span className="overview-card-pct">{w ? remainingPct(w.utilization).toFixed(0) + '%' : '—'}</span>
        </div>
        {w && <ResetCountdown resetsAt={w.resets_at} className="overview-card-reset" />}
      </div>
    ))}
    {(gemini || shared.some(Boolean)) && <div className="quota-summary">
      {gemini && <b>Gemini</b>}
      {shared.some(Boolean) && <> Claude/GPT {shared.map(w => w &&
        <span key={w.window_type}>{windowLabel(w)} {w.disabled ? '—' : remainingPct(w.utilization).toFixed(0) + '%'}</span>)}</>}
    </div>}
  </>;
}
