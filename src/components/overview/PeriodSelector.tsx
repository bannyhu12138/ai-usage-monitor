import { useSettingsStore } from '@/stores/settingsStore';
import type { TrendPreset } from '@/types';

export default function PeriodSelector() {
  const days = useSettingsStore((s) => s.trendPreset);
  const setDays = useSettingsStore((s) => s.setTrendPreset);
  return (
    <select
      className="period-selector"
      aria-label="统计周期"
      value={days}
      onChange={(event) => setDays(Number(event.target.value) as TrendPreset)}
    >
      {[7, 30, 90].map((value) => (
        <option key={value} value={value}>{value} 天</option>
      ))}
    </select>
  );
}
