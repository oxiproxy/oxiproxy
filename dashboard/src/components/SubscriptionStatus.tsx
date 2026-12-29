import type { UserSubscription } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Status } from './ResourceCells';

export function SubscriptionStatus({ value }: { value: UserSubscription }) {
  return (
    <Status active={value.isActive} warning={value.isExpired}>
      {value.isExpired ? '已过期' : value.isActive ? '激活中' : '已停用'}
    </Status>
  );
}

export function TrafficProgress({ value }: { value: UserSubscription }) {
  const { trafficUsedGb, trafficQuotaGb } = value;
  if (trafficQuotaGb <= 0) return null;
  const percent = Math.max(0, Math.min(100, trafficUsedGb / trafficQuotaGb * 100));
  return (
    <div role="progressbar" aria-label="已用流量" aria-valuenow={Math.round(percent)}
      className="h-2 overflow-hidden rounded-full bg-muted">
      <div className={cn('h-full rounded-full', percent >= 90 ? 'bg-rose-500' : percent >= 70 ? 'bg-amber-500' : 'bg-primary')}
        style={{ width: percent + '%' }} />
    </div>
  );
}
