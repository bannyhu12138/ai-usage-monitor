import { UsageSnapshot, UsageWindow } from '@/types';

const compactNumber = (value?: number | null) => {
  if (value == null) return '-';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
};

export const windowLabel = (window?: UsageWindow) => {
  switch (window?.window_type) {
    case 'five_hour':
      return '5小时';
    case 'seven_day':
      return '每周';
    case 'daily':
      return 'Daily';
    case 'monthly':
      return 'Monthly';
    case 'weekly':
      return '每周';
    case 'session':
      return '5小时';
    default:
      return 'Window';
  }
};

export const hasQuotaGroups = (snapshot?: UsageSnapshot) =>
  Boolean(snapshot?.windows.some((w) => w.group));

// Keep shared pools distinct from a standalone Claude subscription.
export const quotaGroupLabel = (group?: string | null) => {
  const name = group?.trim().replace(/\s+models?$/i, '') ?? '';
  if (/^claude\s*(?:and|&|\/|\+)\s*gpt$/i.test(name)) return 'CLAUDE/GPT';
  return name.toUpperCase();
};

export const groupPrefix = (window?: UsageWindow) =>
  window?.group ? `${quotaGroupLabel(window.group)} ` : '';

export function periodPair(windows: UsageWindow[]) {
  return [
    windows.find(w => w.window_type === 'five_hour' || w.window_type === 'session'),
    windows.find(w => w.window_type === 'weekly' || w.window_type === 'seven_day'),
  ] as const;
}

export function ringWindows(snapshot?: UsageSnapshot) {
  const windows = snapshot?.windows ?? [];
  const isGemini = (w: UsageWindow) => quotaGroupLabel(w.group) === 'GEMINI';
  const grouped = windows.some(isGemini);
  return periodPair(windows.filter(w => !w.disabled && (grouped
    ? isGemini(w)
    : snapshot?.provider !== 'antigravity' || !w.group)));
}

export const displayWindows = ringWindows;

export const windowValueLabel = (window?: UsageWindow) => {
  if (!window) return 'No data';
  if (window.accuracy === 'percent_only' || window.used == null || window.limit == null) {
    return '';
  }

  const prefix = window.accuracy === 'approximate' ? '~' : '';
  const base = `${prefix}${compactNumber(window.used)} / ${compactNumber(window.limit)}`;

  switch (window.unit) {
    case 'requests':
      return `${base} requests`;
    case 'tokens':
      return `${base} tokens`;
    default:
      return base;
  }
};

export const countdownLabel = (window?: UsageWindow) => {
  const secs = window?.reset_countdown_secs;
  if (secs == null || secs <= 0) return 'Reset unknown';
  if (secs < 7_200) return `${Math.ceil(secs / 60)}m left`;
  if (secs < 172_800) return `${Math.ceil(secs / 3_600)}h left`;
  return `${Math.ceil(secs / 86_400)}d left`;
};

export const remainingPct = (used: number) => Math.max(0, Math.min(100, 100-used));
