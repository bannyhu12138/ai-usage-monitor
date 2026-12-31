import { useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ProviderId } from '@/types';
import { useUsageStore } from '@/stores/usageStore';
import { getProviderAccessState } from '@/utils/providerAccess';
import ProviderLogo from './ProviderLogo';

const services = {
  claude: ['Claude', 'https://claude.ai/settings/usage', '在这台 Mac 上登录 Claude Code，或在终端运行 claude auth login。'],
  codex: ['Codex', 'https://chatgpt.com/codex/settings/usage', '使用 ChatGPT 账号登录这台 Mac 上的 Codex 客户端，再回到这里检测。'],
  antigravity: ['Antigravity', 'https://antigravity.google.com/', '打开并登录 Antigravity，保持客户端运行。需要分组额度时请更新 agy 并登录。'],
};

export default function AccountConnection({ provider, settings = false }: {provider: ProviderId; settings?: boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, url, instructions] = services[provider];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const auth = useUsageStore(s => s.authStates[provider]);
  const snapshot = useUsageStore(s => s.snapshots[provider]);
  const status = useUsageStore(s => s.statuses[provider]);
  const access = getProviderAccessState(status, snapshot, auth);
  const check = async () => {
    setBusy(true);
    setMessage('');
    const store = useUsageStore.getState();
    const [result] = await Promise.allSettled([store.refreshProvider(provider), store.fetchStatus(provider)]);
    await store.fetchAuthState(provider).catch(() => undefined);
    const latest = useUsageStore.getState();
    const current = getProviderAccessState(latest.statuses[provider], latest.snapshots[provider], latest.authStates[provider]);
    setMessage(result.status === 'fulfilled' && current.health === 'active' ? '已读取最新额度' : '未读取到实时额度，请核对本机登录状态。');
    setBusy(false);
  };
  return <>
    <button className="connect-account" type="button" onClick={() => {setMessage(''); dialog.current?.showModal();}}>
      {settings ? <><ProviderLogo provider={provider} size={15}/>{name}<span style={{color:access.color}}>{access.label}</span></> : '连接账号 ↗'}
    </button>
    <dialog ref={dialog} className="account-dialog" aria-label={name+' 连接账号'}>
      <header><ProviderLogo provider={provider} size={24}/>{name} · 连接账号
        <button type="button" aria-label="关闭" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <strong style={{color:access.color}}>{access.label}</strong>
      <p>{instructions}</p>
      <p>可以直接在浏览器打开官网。网页登录不会自动授权本应用，自动同步需要本机可用的授权或服务。</p>
      <footer>
        <button onClick={() => openUrl(url).catch(() => setMessage('请在浏览器打开 '+url))}>
          {provider === 'antigravity' ? '官方登录 ↗' : '登录并查看用量 ↗'}
        </button>
        <button disabled={busy} onClick={check}>{busy ? '正在检测…' : '重新检测'}</button>
      </footer>
      <div role="status">{message}</div>
    </dialog>
  </>;
}
