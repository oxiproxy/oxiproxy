import { useState, type ReactNode } from 'react';
import { Inbox, RefreshCw, Search, SearchX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Table, TableBody, TableContainer, TableHead, TableHeader, TableRow } from './ui/table';
import { TableSkeleton } from './Skeleton';

interface ResourceTableProps<T> {
  rows: T[];
  columns: string[];
  placeholder: string;
  empty: string;
  loading: boolean;
  error: string;
  reload: () => void;
  statuses: string[];
  statusOf: (item: T) => string;
  searchFields: (item: T) => Array<string | number | null | undefined>;
  children: (item: T) => ReactNode;
}

export function ResourceTable<T>({
  rows, columns, placeholder, empty, loading, error, reload, statuses, statusOf, searchFields, children,
}: ResourceTableProps<T>) {
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const matches = search ? rows.filter(item => searchFields(item).some(field =>
    field != null && String(field).toLowerCase().includes(search)
  )) : rows;
  const visible = status ? matches.filter(item => statusOf(item) === status) : matches;
  const filtered = Boolean(search || status);

  if (loading && !rows.length) return <TableSkeleton cols={columns.length} />;
  return (
    <TableContainer aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:px-5 sm:py-4">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1" role="group" aria-label="筛选列表">
          {['', ...statuses].map(item => (
            <button key={item} type="button" aria-pressed={status === item} onClick={() => setStatus(item)}
              className={cn('flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-offset-[-2px] sm:px-3',
                status === item ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
              {item || '全部'}
              <span className="text-xs tabular-nums">{item ? matches.filter(row => statusOf(row) === item).length : matches.length}</span>
            </button>
          ))}
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input type="search" aria-label={placeholder} placeholder={placeholder}
              value={query} onChange={event => setQuery(event.target.value)} className="h-9 bg-card pl-9" />
          </div>
          <Button size="icon" variant="outline" aria-label="刷新列表" title="刷新列表" disabled={loading}
            onClick={reload} className="size-9 shrink-0 bg-card text-muted-foreground">
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>
      {error && (
        <div role="alert" className="flex items-center justify-between gap-2 bg-rose-50 px-4 py-2 text-sm text-rose-800">
          <span className="break-all">{error}{rows.length > 0 && '，当前显示上次结果'}</span>
          <Button variant="ghost" size="sm" onClick={reload} disabled={loading}>重试</Button>
        </div>
      )}
      {visible.length ? (
        <Table className="resource-table">
          <TableHeader>
            <TableRow>
              {columns.map(name => <TableHead scope="col" key={name} className={name === '操作' ? 'text-right' : ''}>{name}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>{visible.map(children)}</TableBody>
        </Table>
      ) : !error && (
        <div role="status" className="flex flex-col items-center gap-3 px-4 py-14 text-sm text-muted-foreground">
          {filtered ? <SearchX className="size-7" /> : <Inbox className="size-7" />}
          {filtered ? '没有符合筛选条件的记录' : empty}
          {filtered && <Button variant="link" size="sm" onClick={() => { setQuery(''); setStatus(''); }}>清除筛选</Button>}
        </div>
      )}
    </TableContainer>
  );
}
