import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { MonitorSmartphone } from 'lucide-react';
import { ProviderId, WindowType } from '@/types';
import ProviderLogo from '@/components/providers/ProviderLogo';
import { periods } from '@/components/providers/Remaining';
import { remainingPct } from '@/utils/usageWindows';

type Quota = { period:WindowType; group:string|null; used:number; reset:number|null };
type Service = { provider:ProviderId; fetched:number|null; stale:boolean; quotas:Quota[]; costs:[string,number][] };
type Mac = { id:string; name:string; updated:number; services:Service[]; ack:number|null };
type View = { local:{id:string;name:string;enabled:boolean};available:boolean;devices:Mac[] };
const names={codex:'Codex',claude:'Claude',antigravity:'Antigravity'};
const stamp=(n:number)=>new Date(n*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function DeviceService({s}:{s:Service}) {
  return <section className="device-service">
    <header><ProviderLogo provider={s.provider} size={16}/>{names[s.provider]}
      <small>{s.stale?'缓存 · ':''}{s.fetched ? stamp(s.fetched) : '未读取'}</small>
    </header>
    {!s.quotas.length && <small>暂无可同步的额度</small>}
    {s.quotas.map((q,i)=><div className="device-quota" key={i}>
      <span>{q.group} {periods[q.period]}</span>
      <strong>剩余 {remainingPct(q.used).toFixed(0)}%</strong>
      <small>{q.reset ? stamp(q.reset)+' 重置' : '—'}</small>
    </div>)}
    {s.costs.length>0 && <details><summary>近 30 天估算费用 · ${s.costs.reduce((n,c)=>n+c[1],0).toFixed(2)}</summary>
      {[...s.costs].reverse().map(([d,c])=><div key={d}>{d}　${c.toFixed(2)}</div>)}
    </details>}
  </section>;
}

export default function Devices(){
  const dialog=useRef<HTMLDialogElement>(null);
  const [opened,setOpened]=useState(false);
  const [view,setView]=useState<View>();
  const [name,setName]=useState('');
  const [selected,select]=useState('');
  const [editing,edit]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [requests,setRequests]=useState<Record<string,number>>({});
  const load=async(initial=false)=>{
    const next=await invoke<View>('devices');
    setView(next);
    if(initial){ setName(next.local.name);edit(!next.local.enabled); }
  };
  useEffect(()=>{
    if(!opened)return;
    const timer=setInterval(()=>load().catch(e=>setError(String(e))),10000);
    return ()=>clearInterval(timer);
  },[opened]);
  const act=async(fn:()=>Promise<void>)=>{
    setBusy(true);setError('');
    try{await fn()}catch(e){setError(String(e))}finally{setBusy(false)}
  };
  const save=(enabled:boolean)=>act(async()=>{
    await invoke('configure_devices',{name:enabled?name:view?.local.name,enabled});
    await load(true);select('');
  });
  const device=view?.devices.find(d=>d.id===selected) || view?.devices[0];
  const pending=device && requests[device.id];
  const elapsed=pending ? Date.now()/1000-pending : 0;
  const confirmed=!!(pending && device?.ack && device.ack>=pending);
  return <>
    <button className="device-open" onClick={()=>{dialog.current?.showModal();setOpened(true);void act(()=>load(true))}}>
      <MonitorSmartphone size={14}/>我的设备
    </button>
    <dialog className="account-dialog devices" ref={dialog} onClose={()=>setOpened(false)} aria-label="我的设备">
      <header>我的设备 <small>iCloud 云盘</small><button aria-label="关闭" onClick={()=>dialog.current?.close()}>×</button></header>
      {error && <p role="alert">{error}</p>}
      {view && !view.available && <p>请在系统设置中开启 iCloud 云盘，并确认已登录同一个 Apple 账号。</p>}
      {view && (editing || !view.local.enabled) && <>
        <p>在每台 Mac 上分别开启。通过 iCloud 云盘的 OpenTokenMonitor 文件夹交换设备名、额度、重置时间和近 30 天每日费用，不上传账号凭据、对话或项目文件。请勿共享该文件夹。</p>
        <label>本机名称 <input value={name} maxLength={28} onChange={e=>setName(e.target.value)} placeholder="例如 MacBook"/></label>
        <footer>
          <button disabled={busy||!name.trim()||!view.available} onClick={()=>save(true)}>{view.local.enabled?'保存':'开启同步'}</button>
          {view.local.enabled && <><button onClick={()=>edit(false)}>返回</button><button disabled={busy} onClick={()=>save(false)}>停用并移除本机汇总</button></>}
        </footer>
      </>}
      {view?.local.enabled && !editing && <>
        <div className="device-tabs">
          {view.devices.map(d=><button key={d.id} aria-pressed={device?.id===d.id} onClick={()=>select(d.id)}>{d.name} · {d.id===view.local.id?'本机':d.id.slice(0,4)}</button>)}
          <button onClick={()=>{setName(view.local.name);edit(true)}}>管理本机</button>
        </div>
        {view.devices.length<2 && <p>在另一台 Mac 安装 V6，点「我的设备」开启同步。云盘同步完成后会自动出现。</p>}
        {device && <>
          <div className="device-info">
            <small>{Date.now()/1000-device.updated>180?'上次记录':'最近写入'} · {stamp(device.updated)}</small>
            {device.id!==view.local.id && <button disabled={busy||!!pending&&!confirmed&&elapsed<300} onClick={()=>act(async()=>{
              const ts=await invoke<number>('request_device',{id:device.id});
              setRequests(old=>({...old,[device.id]:ts}));
            })}>请求刷新</button>}
          </div>
          {pending && <p role="status">{confirmed?'对方已执行刷新，请核对各服务读取时间。':elapsed>=300?'请求已过期，请确认对方应用正在运行。':'等待对方响应，5 分钟后过期。'}</p>}
          {device.services.map(s=><DeviceService s={s} key={s.provider}/>)}
        </>}
        <small>每分钟写入一次汇总。云盘传输可能延迟，各设备额度独立显示，不相加。</small>
      </>}
    </dialog>
  </>;
}
