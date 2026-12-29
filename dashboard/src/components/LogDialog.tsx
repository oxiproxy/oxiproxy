import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Copy, Expand, Loader2, RefreshCw, Search, Shrink, SquareTerminal } from 'lucide-react';
import { clientService, nodeService } from '@/lib/services';
import type { LogEntry } from '@/lib/types';
import { cn, copyToClipboard, formatLogTime } from '@/lib/utils';
import { useToast } from '@/contexts/ToastContext';
import { Modal } from './ui/modal';
import { Button } from './ui/button';
import { Input } from './ui/input';

type Source = 'node' | 'client';
interface LogDialogProps {
  source: Source;
  target: { id: number; name: string };
  onClose: () => void;
}

const levelColors: Record<string, string> = {
  ERROR: 'bg-rose-400/15 text-rose-300',
  WARN: 'bg-amber-400/15 text-amber-300',
  INFO: 'bg-sky-400/15 text-sky-300',
  DEBUG: 'bg-violet-400/15 text-violet-300',
  TRACE: 'bg-slate-400/15 text-slate-300',
};

async function fetchLogs(source: Source, id: number, signal: AbortSignal) {
  if (source === 'node') {
    const result = await nodeService.getNodeLogs(id, 100, signal);
    if (result.success && result.data) return result.data.logs;
    throw new Error(result.message);
  }
  const result = await clientService.getClientLogs(id, signal);
  if (result.success && result.data) return result.data;
  throw new Error(result.message);
}

export function LogDialog({ source, target, onClose }: LogDialogProps) {
  const { showToast } = useToast();
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('');
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetchLogs(source, target.id, signal)
      .then(data => { if (!signal.aborted) setEntries(data); })
      .catch(cause => {
        if (!signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : '获取日志失败');
      })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [source, target.id, revision]);

  const refresh = () => {
    setLoading(true);
    setError('');
    setRevision(value => value + 1);
  };
  const search = query.trim().toLowerCase();
  const levels = [...new Set([...Object.keys(levelColors), ...entries.map(entry => entry.level.toUpperCase()), level])].filter(Boolean);
  const visible = entries.filter(entry => {
    if (level && entry.level.toUpperCase() !== level) return false;
    return !search || [entry.timestamp, formatLogTime(entry.timestamp), entry.level, entry.message]
      .some(value => value.toLowerCase().includes(search));
  });

  useLayoutEffect(() => {
    const element = viewport.current;
    if (element) element.scrollTop = search || level ? 0 : element.scrollHeight;
  }, [entries, search, level]);

  const copyVisible = async () => {
    const text = visible.map(row => [row.timestamp, row.level, row.message].join(' ')).join('\n');
    if (await copyToClipboard(text)) showToast('已复制 ' + visible.length + ' 条日志', 'success');
    else showToast('复制失败，请手动选择日志内容', 'error');
  };

  return (
    <Modal
      title={source === 'node' ? '节点日志' : '客户端日志'}
      icon={SquareTerminal}
      description={<span title={target.name}>{target.name}</span>}
      className={expanded ? 'h-dvh max-h-dvh w-full max-w-none rounded-none sm:max-h-dvh' : 'h-[min(82dvh,48rem)] max-w-5xl'}
      bodyClassName="flex flex-1 flex-col overflow-hidden p-0 sm:p-0"
      onClose={onClose}
      dismissOnOutsideClick
      actions={
        <Button variant="ghost" size="icon" className="size-9 text-muted-foreground"
          aria-label={expanded ? '还原窗口' : '放大窗口'} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Shrink className="size-4" /> : <Expand className="size-4" />}
        </Button>
      }
    >
      <div className="flex shrink-0 items-center gap-2 px-3 py-3 sm:px-6">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input type="search" aria-label="搜索日志" placeholder="搜索日志" value={query}
            onChange={event => setQuery(event.target.value)} className="h-9 bg-card pl-9" />
        </div>
        <select className="h-9 max-w-28 rounded-lg border border-input bg-card px-2 text-sm"
          aria-label="日志级别" value={level} onChange={event => setLevel(event.target.value)}>
          <option value="">全部级别</option>
          {levels.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
        <Button variant="outline" size="sm" className="ml-auto bg-card px-2.5" aria-label="刷新日志"
          title="刷新日志" disabled={loading} onClick={refresh}>
          <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
          <span className="hidden sm:inline">刷新</span>
        </Button>
      </div>
      {error && (
        <div role="alert" className="flex max-h-24 shrink-0 items-center justify-between gap-2 overflow-auto bg-rose-50 px-4 py-2 text-sm text-rose-800 sm:px-6">
          <span className="break-all">{entries.length > 0 && '刷新失败，保留上次结果。'}{error}</span>
          <Button className="shrink-0" size="sm" variant="ghost" onClick={refresh}>重试</Button>
        </div>
      )}
      <div ref={viewport} role="region" aria-label="日志内容" aria-busy={loading} tabIndex={0}
        className="log-viewport min-h-0 flex-1 overflow-auto overscroll-contain bg-[#101827] py-2 font-mono text-[13px] leading-5 text-slate-100 focus-visible:outline-offset-[-2px]">
        {visible.length === 0 ? (
          <div className="flex min-h-full items-center justify-center gap-2 text-sm text-slate-300">
            {loading ? <><Loader2 className="size-4 animate-spin" />正在获取日志</> :
              entries.length ? '没有符合筛选条件的日志' : error ? '日志加载失败' : '暂无日志'}
          </div>
        ) : visible.map((entry, index) => (
          <div key={index} className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-1 px-3 py-1.5 hover:bg-white/[0.06] max-sm:border-b max-sm:border-white/10 sm:grid-cols-[auto_3.75rem_1fr] sm:px-6 sm:py-1">
            <span className="break-all text-[#a4b3c9]" title={entry.timestamp}>{formatLogTime(entry.timestamp)}</span>
            <span className={cn('rounded px-1.5 text-center text-xs font-semibold leading-5 break-all',
              levelColors[entry.level.toUpperCase()] || 'bg-slate-400/15 text-slate-200')}>{entry.level}</span>
            <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] max-sm:col-span-2">{entry.message}</span>
          </div>
        ))}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-1 px-3 py-2 sm:px-6 sm:py-3">
        <span role="status" className="text-xs tabular-nums text-muted-foreground max-sm:flex max-sm:flex-col">
          {visible.length} / {entries.length} 条<span><span className="hidden sm:inline"> · </span>本地时间<span className="hidden sm:inline"> · 最近 {source === 'node' ? 100 : 200} 条</span></span>
        </span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="px-2 text-xs sm:text-sm" disabled={!visible.length}
            onClick={() => viewport.current?.scrollTo({ top: viewport.current.scrollHeight })}>
            <ArrowDownToLine className="size-4" />最新
          </Button>
          <Button size="sm" className="px-2.5 text-xs sm:text-sm" onClick={copyVisible} disabled={!visible.length}>
            <Copy className="size-4" />复制{query || level ? '结果' : '日志'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
