import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, ArrowUpRight, Gauge, Monitor, RefreshCw, Server } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { dashboardService, trafficService } from '@/lib/services';
import { cn } from '@/lib/utils';
import { useResource } from '@/hooks/useResource';
import { DashboardSkeleton } from '@/components/Skeleton';
import { PageHeader } from '@/components/PageHeader';
import { DailyChart } from '@/components/DailyChart';
import { TrafficTotals } from '@/components/TrafficTotals';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function Dashboard() {
  const { user, isAdmin } = useAuth();
  const fetchStats = useCallback(() => dashboardService.getDashboardStats(user!.id), [user]);
  const { data: stats, loading, error, reload } = useResource(fetchStats);

  const fetchTrend = useCallback(async () => {
    const response = isAdmin ? await trafficService.getTrafficOverview(14) : await trafficService.getUserTraffic(user!.id, 14);
    return { ...response, data: response.data?.daily_traffic.slice(-14) };
  }, [isAdmin, user]);
  const trend = useResource(fetchTrend);

  if (!stats && loading) return <DashboardSkeleton />;
  const resources = stats && [
    { label: '客户端', href: '/clients', icon: Monitor, count: stats.online_clients, total: stats.total_clients, status: '在线' },
    { label: '代理', href: '/proxies', icon: ArrowLeftRight, count: stats.enabled_proxies, total: stats.total_proxies, status: '启用' },
    ...(isAdmin ? [{ label: '节点', href: '/nodes', icon: Server, count: stats.online_nodes, total: stats.total_nodes, status: '在线' }] : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="资源概览" description={isAdmin ? '查看全部客户端、代理和节点的运行状态' : '查看我的客户端和代理运行状态'}>
        <Button variant="outline" className="bg-card" onClick={() => { reload(); trend.reload(); }} disabled={loading || trend.loading}>
          <RefreshCw className={cn('size-4', (loading || trend.loading) && 'animate-spin')} />刷新
        </Button>
      </PageHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}{stats && '，当前显示上次结果'}</p>}
      {stats && (
        <>
          <div className={cn('grid gap-4 sm:grid-cols-2', isAdmin ? 'xl:grid-cols-4' : 'lg:grid-cols-3')}>
            {resources?.map(({ label, href, icon: Icon, count, total, status }) => (
              <Card key={href}>
                <Link to={href} className="group block rounded-xl p-5 hover:bg-accent/30">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Icon className="size-[18px] text-primary" />{label}
                    <ArrowUpRight className="ml-auto size-4 text-muted-foreground group-hover:text-primary" />
                  </div>
                  <div className="my-4 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold tabular-nums">{count}</span>
                    <span className="text-sm text-muted-foreground">/ {total} {status}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: total ? count / total * 100 + '%' : 0 }} />
                  </div>
                </Link>
              </Card>
            ))}
            <Card className="p-5">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Gauge className="size-[18px] text-primary" />账户流量配额
              </div>
              <div className="mt-4 text-2xl font-semibold tabular-nums">
                {stats.user_total_quota_gb == null ? '无限制' : stats.user_total_quota_gb.toFixed(2) + ' GB'}
              </div>
            </Card>
          </div>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
              <h2 className="font-semibold">{isAdmin ? '全部代理累计流量' : '我的代理累计流量'}</h2>
              <Button variant="ghost" size="sm" className="text-primary" asChild>
                <Link to="/traffic">流量统计 <ArrowUpRight className="size-4" /></Link>
              </Button>
            </div>
            <TrafficTotals value={stats.user_traffic} />
          </Card>
          <Card>
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="font-semibold">每日流量趋势</h2>
              <span className="text-[13px] text-muted-foreground">最近 14 天</span>
            </div>
            {trend.error && <p role="alert" className="p-5 text-sm text-destructive">流量趋势加载失败，请刷新重试</p>}
            {trend.loading && !trend.data && <div className="m-5 h-44 animate-pulse rounded-lg bg-muted" />}
            {trend.data && <DailyChart entries={trend.data} />}
          </Card>
        </>
      )}
    </div>
  );
}
