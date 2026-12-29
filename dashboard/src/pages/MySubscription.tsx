import { useCallback } from 'react';
import { CreditCard, RefreshCw } from 'lucide-react';
import { userSubscriptionService } from '@/lib/services';
import { formatDate, parseTimestamp } from '@/lib/utils';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import { SubscriptionStatus, TrafficProgress } from '@/components/SubscriptionStatus';
import { Button } from '@/components/ui/button';
import { useAuth } from '../contexts/AuthContext';
import { TableSkeleton } from '../components/Skeleton';
import {
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '../components/ui/table';

export default function MySubscription() {
  const { user } = useAuth();
  const request = useCallback(async () => {
    const [history, active] = await Promise.all([
      userSubscriptionService.getUserSubscriptions(user!.id),
      userSubscriptionService.getUserActiveSubscription(user!.id),
    ]);
    return {
      success: history.success && active.success,
      message: history.success ? active.message : history.message,
      data: { history: history.data ?? [], active: active.data },
    };
  }, [user]);
  const { data, loading, error, reload } = useResource(request);
  const subscriptions = data?.history ?? [];
  const activeSubscription = data?.active;
  const formatTraffic = (gb: number) => {
    if (gb >= 1024) {
      return `${(gb / 1024).toFixed(2)} TB`;
    }
    return `${gb.toFixed(2)} GB`;
  };

  const getDaysRemaining = (endDate: string) => {
    const end = parseTimestamp(endDate);
    const now = new Date();
    const diff = end.getTime() - now.getTime();
    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
    return days > 0 ? days : 0;
  };

  return (
    <div className="space-y-5">
      <PageHeader title="我的订阅" description="查看当前套餐、剩余流量和订阅历史">
        <Button variant="outline" className="bg-card" onClick={reload} disabled={loading}><RefreshCw className="size-4" />刷新</Button>
      </PageHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {loading && !data ? <TableSkeleton /> : data && (
        <>
          {activeSubscription && (
            <div className="bg-card rounded-xl shadow-xs p-5 [overflow-wrap:anywhere] border border-border">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-foreground">当前订阅</h2>
                <SubscriptionStatus value={activeSubscription} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <p className="text-sm text-muted-foreground mb-1">套餐名称</p>
                    <p className="text-lg font-semibold text-foreground">{activeSubscription.subscriptionName}</p>
                  </div>

                  <div>
                    <p className="text-sm text-muted-foreground mb-1">有效期</p>
                    <p className="text-base text-foreground">
                      {formatDate(activeSubscription.startDate)} 至 {formatDate(activeSubscription.endDate)}
                    </p>
                    <p className="text-sm font-medium mt-1 text-primary">
                      剩余 {getDaysRemaining(activeSubscription.endDate)} 天
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <p className="text-sm text-muted-foreground mb-2">流量使用情况</p>
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2 justify-between text-sm">
                        <span className="text-foreground">已使用</span>
                        <span className="font-semibold text-foreground">
                          {formatTraffic(activeSubscription.trafficUsedGb)} / {formatTraffic(activeSubscription.trafficQuotaGb)}
                        </span>
                      </div>
                      <TrafficProgress value={activeSubscription} />
                      <div className="flex flex-wrap gap-2 justify-between text-sm">
                        <span className="text-foreground">剩余流量</span>
                        <span className="font-semibold text-emerald-700">
                          {formatTraffic(activeSubscription.trafficRemainingGb)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 订阅历史 */}
          <TableContainer>
            <div className="px-6 py-4 border-b border-border">
              <h2 className="text-lg font-semibold text-foreground">订阅历史</h2>
            </div>

            {subscriptions.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <CreditCard className="mx-auto mb-4 size-8" />
                <p className="text-lg font-medium">暂无订阅记录</p>
                <p className="text-sm mt-2">请联系管理员为您分配订阅套餐</p>
              </div>
            ) : (
              <Table className="resource-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>套餐名称</TableHead>
                    <TableHead>有效期</TableHead>
                    <TableHead>流量配额</TableHead>
                    <TableHead>已使用</TableHead>
                    <TableHead>状态</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subscriptions.map((sub) => (
                    <TableRow key={sub.id}>
                      <TableCell className="font-semibold">{sub.subscriptionName}</TableCell>
                      <TableCell data-label="有效期">
                        <p>{formatDate(sub.startDate)}</p>
                        <p className="mt-1 text-muted-foreground">至 {formatDate(sub.endDate)}</p>
                      </TableCell>
                      <TableCell data-label="流量配额">{formatTraffic(sub.trafficQuotaGb)}</TableCell>
                      <TableCell data-label="已使用">
                        {formatTraffic(sub.trafficUsedGb)}
                        {sub.trafficQuotaGb > 0 && <p className="mt-1 text-xs text-muted-foreground">
                          {(sub.trafficUsedGb / sub.trafficQuotaGb * 100).toFixed(1)}%
                        </p>}
                      </TableCell>
                      <TableCell data-label="状态"><SubscriptionStatus value={sub} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </TableContainer>
        </>
      )}
    </div>
  );
}
