import { ArrowDownToLine, ArrowUpFromLine, ChartNoAxesCombined } from 'lucide-react';
import type { TotalTraffic } from '@/lib/types';
import { formatBytes } from '@/lib/utils';

export function TrafficTotals({ value }: { value: TotalTraffic }) {
  const metrics = [
    { label: '总流量', bytes: value.total_bytes, icon: ChartNoAxesCombined, tone: 'bg-blue-50 text-blue-700' },
    { label: '上传流量', bytes: value.total_bytes_sent, icon: ArrowUpFromLine, tone: 'bg-indigo-50 text-indigo-700' },
    { label: '下载流量', bytes: value.total_bytes_received, icon: ArrowDownToLine, tone: 'bg-teal-50 text-teal-700' },
  ];
  return (
    <div className="grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {metrics.map(({ label, bytes, icon: Icon, tone }) => (
        <div key={label} className="flex items-center gap-3 px-5 py-4 sm:flex-wrap sm:py-6">
          <span className={'grid size-10 shrink-0 place-items-center rounded-lg ' + tone}><Icon className="size-5" /></span>
          <dl>
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">{formatBytes(bytes)}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}
