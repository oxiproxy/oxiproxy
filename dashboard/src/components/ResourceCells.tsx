import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, CircleArrowUp } from 'lucide-react';
import { cn, formatBytes, formatDate, formatRelativeTime } from '@/lib/utils';

export function Status({ active, children, warning = false }: { active: boolean; children: ReactNode; warning?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium',
      warning ? 'bg-rose-50 text-rose-700' : active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600')}>
      <span className={cn('size-1.5 rounded-full', warning ? 'bg-rose-500' : active ? 'bg-emerald-500' : 'bg-slate-400')} />
      {children}
    </span>
  );
}

export function Connection({ online, lastOnline }: { online: boolean; lastOnline: string | null }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <Status active={online} warning={!online}>{online ? '在线' : '离线'}</Status>
      {!online && lastOnline && (
        <span className="text-xs text-muted-foreground" title={'上次在线 ' + formatDate(lastOnline)}>{formatRelativeTime(lastOnline)}</span>
      )}
    </div>
  );
}

export function Version({ value, latest, busy }: { value: string | null; latest: string | null; busy?: string }) {
  return (
    <div className="flex items-center gap-1 whitespace-nowrap text-[13px]">
      {busy || (value ? 'v' + value : '—')}
      {!busy && value && latest && value !== latest && (
        <span title={'最新版本 v' + latest} className="text-amber-700">
          <CircleArrowUp className="size-3.5" aria-label={'最新版本 v' + latest} />
        </span>
      )}
    </div>
  );
}

export function Transfer({ sent, received }: { sent: number; received: number }) {
  return (
    <div className="space-y-1 whitespace-nowrap text-xs">
      <div className="flex items-center gap-1"><ArrowUp className="size-3.5 text-blue-600" aria-label="上传" />{formatBytes(sent)}</div>
      <div className="flex items-center gap-1"><ArrowDown className="size-3.5 text-emerald-700" aria-label="下载" />{formatBytes(received)}</div>
    </div>
  );
}

export function Quota({ total, remaining, exceeded }: { total: number | null; remaining: number | null; exceeded: boolean }) {
  const ratio = total ? Math.min(1, Math.max(0, (remaining ?? 0) / total)) : 0;
  return (
    <div className="space-y-1 text-xs">
      {exceeded && <span className="text-rose-700">配额已用尽</span>}
      {total ? (
        <>
          <p>配额 {total} GB</p>
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
            <div className={cn('h-full rounded-full', ratio < 0.2 ? 'bg-rose-500' : ratio < 0.5 ? 'bg-amber-500' : 'bg-emerald-500')}
              style={{ width: ratio * 100 + '%' }} />
          </div>
          <p className="text-muted-foreground">剩余 {remaining == null ? '—' : Math.max(0, remaining).toFixed(2) + ' GB'}</p>
        </>
      ) : <span className="text-muted-foreground">未设置配额</span>}
    </div>
  );
}
