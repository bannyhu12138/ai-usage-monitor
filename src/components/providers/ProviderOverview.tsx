import { getProviderAccessState, isProviderConnected } from '@/utils/providerAccess';
import { useUsageStore } from '@/stores/usageStore';
import AccountConnection from './AccountConnection';
import ProviderLogo from './ProviderLogo';
import OverviewCard from '@/components/providers/OverviewCard';
import {
  ModelBreakdownEntry,
  ProviderId,
  ProviderStatus,
  TrendData,
  UsageAlert,
  UsageSnapshot,
} from '@/types';

type ProviderOverviewProps = {
  providers: ProviderId[];
  snapshots: Record<ProviderId, UsageSnapshot | undefined>;
  trends: Record<ProviderId, TrendData | undefined>;
  modelBreakdowns: Record<ProviderId, ModelBreakdownEntry[]>;
  alerts: Record<ProviderId, UsageAlert[]>;
  statuses: Record<ProviderId, ProviderStatus | undefined>;
  onNavigate: (provider: ProviderId) => void;
};



const ProviderOverview = ({
  providers,
  snapshots,
  trends,
  modelBreakdowns,
  alerts,
  statuses,
  onNavigate,
}: ProviderOverviewProps) => {
  const auth = useUsageStore(s => s.authStates);
  const connected = providers.filter(id => isProviderConnected(statuses[id], snapshots[id], auth[id]));
  const disconnected = providers.filter(id => !connected.includes(id));
  const name = (id: ProviderId) => id[0].toUpperCase() + id.slice(1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0, overflowY: "auto", padding: 6 }}>
      {(connected.length ? connected : providers).map((id) => (
        <OverviewCard
          key={id}
          provider={id}
          snapshot={snapshots[id]}
          trend={trends[id]}
          breakdown={modelBreakdowns[id]}
          alerts={alerts[id]}
          status={statuses[id]}
          onClick={() => onNavigate(id)}
        />
      ))}
      {connected.length > 0 && disconnected.length > 0 && (
        <details className="offline-providers">
          <summary>未登录 ({disconnected.length})　{disconnected.map(name).join(' · ')}</summary>
          {disconnected.map(id => (
            <div key={id}>
              <ProviderLogo provider={id} size={18} />
              {name(id)}
              <span>{getProviderAccessState(statuses[id], snapshots[id], auth[id]).label}</span>
              <AccountConnection provider={id} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
};

export default ProviderOverview;
