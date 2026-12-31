import { invoke } from '@tauri-apps/api/core';
import { ArrowDownToLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_VERSION } from '@/constants/appMeta';
import { isTauriRuntime } from '@/utils/runtime';

type Release = {
  has_update: boolean;
  latest_version: string;
  dmg_url: string | null;
  dmg_name: string | null;
  notes: string;
};

export function UpdateButton({ compact = false }) {
  return <button type="button" className={compact ? 'nav-action-btn update-trigger' : 'stg-toggle-btn'}
    title="检查更新" aria-label="检查更新" onClick={() => window.dispatchEvent(new Event('check-update'))}>
    {compact ? <ArrowDownToLine size={13} /> : '检查更新'}
  </button>;
}

export function UpdateChecker() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [release, setRelease] = useState<Release>();
  const [status, setStatus] = useState('检查中');
  const [busy, setBusy] = useState(false);
  const checking = useRef(false);
  const started = useRef(false);

  async function check() {
    if (checking.current) return;
    checking.current = true;
    setStatus('检查中');
    try {
      const result = await invoke<Release>('check_github_update', { currentVersion: APP_VERSION });
      setRelease(result);
      setStatus(result.has_update ? '发现新版本' : `已是最新版 v${APP_VERSION}`);
    } catch (error) {
      setStatus(`检查失败 · ${error}`);
    } finally {
      checking.current = false;
    }
  }

  useEffect(() => {
    if (!started.current && isTauriRuntime()) {
      started.current = true;
      void check();
    }
    function show() {
      dialog.current?.showModal();
      if (!release?.has_update) void check();
    }
    window.addEventListener('check-update', show);
    return () => window.removeEventListener('check-update', show);
  }, [release]);

  async function download() {
    if (!release?.dmg_url || !release.dmg_name) return;
    setBusy(true);
    setStatus('正在下载');
    try {
      await invoke('download_and_open_update', { dmgUrl: release.dmg_url, dmgName: release.dmg_name });
      setStatus('已下载并打开 DMG，拖入 Applications 即可');
    } catch (error) {
      setStatus(`升级失败 · ${error}`);
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="update-dialog" data-available={release?.has_update} aria-label="检查更新">
    <h3>软件更新 v{release?.has_update ? release.latest_version : APP_VERSION}</h3>
    <p role="status">{status}</p>
    {release?.has_update && <>
      <p className="update-notes">{release.notes}</p>
      {release.dmg_url && release.dmg_name
        ? <button disabled={busy} onClick={download}>下载并打开升级包</button>
        : <p>此版本暂无适用的 DMG</p>}
    </>}
    <button onClick={() => dialog.current?.close()}>关闭</button>
  </dialog>;
}
