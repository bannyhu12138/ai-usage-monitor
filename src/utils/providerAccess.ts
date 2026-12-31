import { AuthState, ProviderStatus, UsageSnapshot } from '@/types';

export type ProviderAccessHealth = ProviderStatus['health'] | 'unknown';

export type ProviderAccessState = {
  health: ProviderAccessHealth;
  label: 'LIVE' | '未登录账号' | '额度暂不可用' | '检测中';
  detail: string;
  color: string;
};

// CSS tokens (glass.css) so badge text keeps contrast in both themes.
export const providerAccessColor = (health: ProviderAccessHealth) => {
  if (health === 'active') return 'var(--status-active)';
  if (health === 'error') return 'var(--status-error)';
  if (health === 'unknown') return 'var(--text-muted)';
  return 'var(--status-waiting)';
};

export const providerAccessDotClass = (health: ProviderAccessHealth) =>
  health === 'unknown' ? 'health-unknown' : `health-${health}`;

// Keep the UI on a small set of human-facing states even though snapshots can come
// from several backends. The goal is to answer one question consistently:
// "Can the app access live provider usage right now?"
export const getProviderAccessState = (
  status?: ProviderStatus,
  snapshot?: UsageSnapshot,
  authState?: AuthState
): ProviderAccessState => {
  const live = snapshot && !snapshot.stale && snapshot.source !== 'local_log'
    && snapshot.provenance !== 'derived_local' && snapshot.windows.some(w => !w.disabled);
  if (live) return { health: 'active', label: 'LIVE', detail: '已获取实时额度', color: providerAccessColor('active') };
  const expired = authState?.kind === 'oauth' && authState.expires_at_unix_secs != null
    && authState.expires_at_unix_secs <= Date.now() / 1000;
  if (authState?.kind === 'none' || expired) {
    return { health: 'waiting', label: '未登录账号', detail: '未检测到有效的本机登录授权', color: '#ffc954' };
  }
  if (!authState && !snapshot && !status) {
    return { health: 'unknown', label: '检测中', detail: '正在检测本机授权', color: providerAccessColor('unknown') };
  }
  return { health: 'waiting', label: '额度暂不可用', detail: snapshot?.stale ? '上次读取的额度已过期' : '暂时无法读取实时额度', color: '#ff944f' };
};

export function isProviderConnected(status?: ProviderStatus, snapshot?: UsageSnapshot, authState?: AuthState) {
  const access = getProviderAccessState(status, snapshot, authState);
  return access.health === 'active' || Boolean(snapshot?.windows.length && snapshot.source !== 'local_log');
}
