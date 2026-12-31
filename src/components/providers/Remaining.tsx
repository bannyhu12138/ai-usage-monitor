import ResetCountdown from '@/components/meters/ResetCountdown';
import { quotaGroupLabel, remainingPct } from '@/utils/usageWindows';
import { UsageWindow, WindowType } from '@/types';

export const periods: Record<WindowType,string> = {
  five_hour:'5 小时', session:'5 小时', weekly:'每周', seven_day:'7 天', daily:'每日', monthly:'每月'
};

export default function Remaining({windows, small=false}:{windows:UsageWindow[];small?:boolean}) {
  const groups = new Map<string,UsageWindow[]>();
  for(const w of windows) {
    if(w.disabled) continue;
    const group=quotaGroupLabel(w.group);
    groups.set(group,[...(groups.get(group) ?? []),w]);
  }
  if(groups.has('GEMINI') || [...groups.keys()].some(Boolean)) {
    const ordered=[...groups].sort(([a],[b])=>Number(b==='GEMINI')-Number(a==='GEMINI'));
    return <div className={'quota-matrix'+(small?' mini':'')}>
      {ordered.slice(0,2).map(([name,items])=><div key={name}>
        <b>{name}</b>
        {[...items].sort((a,b)=>Number(b.window_type==='weekly')-Number(a.window_type==='weekly')).slice(0,2).map(w=>
          <div className="quota-line" key={w.window_type}>
            <span>{periods[w.window_type]}</span>
            <strong>{remainingPct(w.utilization).toFixed(0)}%</strong>
            {!small && <ResetCountdown resetsAt={w.resets_at} className="quota-clock"/>}
          </div>)}
      </div>)}
    </div>;
  }
  return <>{windows.filter(w=>!w.disabled).slice(0,2).map((w,i)=>
    <div className={small?'widget-provider-complication':'overview-card-window'} key={i}>
      <div className={small?'widget-provider-complication-head':'overview-card-window-head'}>
        <span className="widget-provider-window-label">{periods[w.window_type]}</span>
        <span className={small?'widget-provider-value':'overview-card-pct'} style={w.utilization>80?{color:'var(--severity-critical)'}:undefined}>
          {remainingPct(w.utilization).toFixed(0)}%
        </span>
      </div>
      <ResetCountdown resetsAt={w.resets_at} className={small?'widget-provider-reset':'overview-card-reset'}/>
    </div>)}</>;
}
