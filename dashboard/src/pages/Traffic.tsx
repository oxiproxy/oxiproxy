import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { trafficService } from '@/lib/services';
import type { TotalTraffic } from '@/lib/types';
import { DailyChart } from '@/components/DailyChart';
import { cn, formatBytes } from '@/lib/utils';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import { TrafficTotals } from '@/components/TrafficTotals';
import { TableSkeleton } from '@/components/Skeleton';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableContainer, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function Traffic() {
  const [days, setDays] = useState(30);
  const [interval, setIntervalSeconds] = useState(5);
  return (
    <div className="space-y-5">
      <PageHeader title="流量统计" description="查看累计用量与每日流量趋势">
        <label className="flex items-center gap-2 text-sm">自动刷新
          <select className="form-control w-auto" value={interval} onChange={event => setIntervalSeconds(Number(event.target.value))}>
            <option value={0}>关闭</option>
            {[3, 5, 10, 30].map(value => <option value={value} key={value}>{value} 秒</option>)}
          </select>
        </label>
      </PageHeader>
      <Report key={days} days={days} onDaysChange={setDays} interval={interval} />
    </div>
  );
}

function Report({ days, onDaysChange, interval }: { days: number; onDaysChange: (days: number) => void; interval: number }) {
  const { user, isAdmin } = useAuth();
  const request = useCallback(() => isAdmin ? trafficService.getTrafficOverview(days)
    : trafficService.getUserTraffic(user!.id, days), [days, isAdmin, user]);
  const { data, loading, error, reload } = useResource(request);

  // Wait for the previous response and avoid polling a background tab.
  useEffect(() => {
    if (!interval || loading) return;
    const timer = window.setInterval(() => { if (!document.hidden) reload(); }, interval * 1000);
    return () => window.clearInterval(timer);
  }, [interval, loading, reload]);

  if (!data && loading) return <TableSkeleton />;
  return (
    <>
      {error && <p role="alert" className="text-sm text-destructive">{error}{data && '，当前显示上次结果'}</p>}
      <Card>
        <div className="flex items-center justify-between border-b px-5 py-3">
          <h2 className="font-semibold">{isAdmin ? '客户端累计流量' : '账户累计流量'}</h2>
          <Button size="sm" variant="ghost" disabled={loading} onClick={reload} aria-label="刷新流量">
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} />刷新
          </Button>
        </div>
        {data && <TrafficTotals value={data.total_traffic} />}
      </Card>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
          <h2 className="font-semibold">每日流量趋势</h2>
          <select className="form-control w-auto" value={days} aria-label="趋势时间范围"
            onChange={event => onDaysChange(Number(event.target.value))}>
            {[7, 30, 90].map(value => <option value={value} key={value}>最近 {value} 天</option>)}
          </select>
        </div>
        {data && <DailyChart entries={data.daily_traffic.slice(-days)} />}
      </Card>
      {data && (
        <>
          <Ranking title="用户" rows={data.by_user.map(row => ({ ...row, id: row.user_id, name: row.username }))} />
          <Ranking title="客户端" rows={data.by_client.map(row => ({ ...row, id: row.client_id, name: row.client_name }))} />
          <Ranking title="代理" rows={data.by_proxy.map(row => ({ ...row, id: row.proxy_id, name: row.proxy_name, client: row.client_name }))} />
        </>
      )}
    </>
  );
}

type RankingRow = TotalTraffic & { id: number; name: string; client?: string };

function Ranking({ title, rows }: { title: string; rows: RankingRow[] }) {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => b.total_bytes - a.total_bytes);
  return (
    <TableContainer>
      <h2 className="border-b px-5 py-4 font-semibold">{title}流量排行</h2>
      <Table className="ranking-table">
        <TableHeader>
          <TableRow>
            <TableHead>{title}</TableHead>
            <TableHead className="text-right">上传</TableHead>
            <TableHead className="text-right">下载</TableHead>
            <TableHead className="text-right">总流量</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map(row => (
            <TableRow key={row.id}>
              <TableCell className="min-w-28 max-w-80 break-all font-medium">{row.name}
                {row.client && <p className="mt-1 text-xs text-muted-foreground">客户端 · {row.client}</p>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right text-muted-foreground">{formatBytes(row.total_bytes_sent)}</TableCell>
              <TableCell className="whitespace-nowrap text-right text-muted-foreground">{formatBytes(row.total_bytes_received)}</TableCell>
              <TableCell className="whitespace-nowrap text-right font-semibold">{formatBytes(row.total_bytes)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
