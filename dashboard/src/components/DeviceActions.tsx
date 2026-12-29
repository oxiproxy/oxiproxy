import type { ReactNode } from 'react';
import { Download, FileText, RefreshCw, RotateCw, Terminal, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from './ui/button';
import { Action, RowActions } from './RowActions';

interface DeviceActionsProps {
  name: string;
  online: boolean;
  version: string | null;
  latest: string | null;
  busy: boolean;
  onLogs: () => void;
  onCommand: () => void;
  onUpdate: () => void;
  onRestart: () => void;
  onDelete: () => void;
  children: ReactNode;
}

export function DeviceActions({ name, online, version, latest, busy, onLogs, onCommand,
  onUpdate, onRestart, onDelete, children }: DeviceActionsProps) {
  const { isAdmin } = useAuth();
  return (
    <div className="flex items-center justify-end gap-1 whitespace-nowrap">
      <Button variant="ghost" size="sm" disabled={!online} title={online ? '查看日志' : '离线时无法获取日志'}
        className="gap-1.5 px-2 text-[13px] text-primary" onClick={onLogs}>
        <FileText className="size-4" />查看日志
      </Button>
      <Button variant="ghost" size="sm" className="mr-1 gap-1.5 px-2 text-[13px]" onClick={onCommand}>
        <Terminal className="size-4" />启动命令
      </Button>
      <RowActions name={name}>
        {children}
        {isAdmin && online && version && (
          <Action icon={Download} onSelect={onUpdate} disabled={busy}>
            {latest && latest !== version ? '更新至 v' + latest : latest ? '重新安装' : '检查并更新'}
          </Action>
        )}
        {isAdmin && online && <Action icon={RotateCw} onSelect={onRestart} disabled={busy}>重启</Action>}
        <Action icon={Trash2} onSelect={onDelete} danger>删除</Action>
      </RowActions>
    </div>
  );
}

export function BatchUpdateButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" className="bg-card px-3" disabled={loading} onClick={onClick}>
      <RefreshCw className={loading ? 'size-4 animate-spin' : 'size-4'} />
      {loading ? '更新中…' : '批量更新'}
    </Button>
  );
}
