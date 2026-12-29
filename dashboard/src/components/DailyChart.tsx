import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { DailyTraffic } from '@/lib/types';
import { formatBytes } from '@/lib/utils';

export function DailyChart({ entries }: { entries: DailyTraffic[] }) {
  const [selected, setSelected] = useState('');
  const current = entries.find(item => item.date === selected) ?? entries.at(-1);
  if (!current) return <p className="py-16 text-center text-sm text-muted-foreground">暂无每日流量记录</p>;
  const peak = Math.max(1, ...entries.map(item => item.total_bytes));

  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] tabular-nums" aria-live="polite">
        <span className="font-medium max-sm:w-full">{current.date} · {formatBytes(current.total_bytes)}</span>
        <span className="inline-flex items-center gap-1.5"><ArrowUp className="size-4 text-indigo-600" />上传 {formatBytes(current.total_bytes_sent)}</span>
        <span className="inline-flex items-center gap-1.5"><ArrowDown className="size-4 text-teal-700" />下载 {formatBytes(current.total_bytes_received)}</span>
      </div>
      <div className="flex h-44 border-b bg-[linear-gradient(to_bottom,#edf1f6_1px,transparent_1px)] bg-size-[100%_25%] sm:gap-1">
        {entries.map(item => (
          <button type="button" key={item.date}
            className="flex min-w-0 flex-1 flex-col items-center justify-end rounded-t-sm focus-visible:z-10 hover:bg-accent aria-pressed:bg-accent"
            aria-label={item.date + ' 总流量 ' + formatBytes(item.total_bytes)}
            aria-pressed={current.date === item.date} tabIndex={current.date === item.date ? 0 : -1}
            onKeyDown={event => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
              const bar = event.currentTarget;
              const next = event.key === 'ArrowRight' ? bar.nextElementSibling : bar.previousElementSibling;
              if (next instanceof HTMLElement) next.focus();
            }}
            onMouseEnter={() => setSelected(item.date)} onClick={() => setSelected(item.date)} onFocus={() => setSelected(item.date)}>
            <span className="w-4/5 max-w-16 rounded-t-sm bg-teal-500" style={{ height: item.total_bytes_received / peak * 100 + '%' }} />
            <span className="w-4/5 max-w-16 bg-indigo-500" style={{ height: item.total_bytes_sent / peak * 100 + '%' }} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>{entries[0].date}</span>
        <span>共 {entries.length} 天有记录 · UTC</span>
        <span>{entries.at(-1)?.date}</span>
      </div>
    </div>
  );
}
