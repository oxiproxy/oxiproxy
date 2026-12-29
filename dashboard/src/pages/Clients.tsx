import { useCallback, useState } from 'react';
import { Gauge, Monitor, Plus, RotateCcw } from 'lucide-react';
import { clientService, userService } from '../lib/services';
import type { Client } from '../lib/types';
import { formatDate } from '../lib/utils';
import { useToast } from '../contexts/ToastContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import { ResourceTable } from '@/components/ResourceTable';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { TableCell, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useLatestVersion } from '@/hooks/useLatestVersion';
import { DeviceActions, BatchUpdateButton } from '@/components/DeviceActions';
import { Action } from '@/components/RowActions';
import { CommandDialog } from '@/components/CommandDialog';
import { LogDialog } from '@/components/LogDialog';
import { Connection, Quota, Transfer, Version } from '@/components/ResourceCells';

export default function Clients() {
  const { showToast } = useToast();
  const { user, isAdmin } = useAuth();
  const { data: clients = [], loading, error, reload: loadClients } = useResource(clientService.getClients);
  const fetchQuota = useCallback(() => userService.getQuotaInfo(user!.id), [user]);
  const { data: userQuotaInfo, reload: loadUserQuotaInfo } = useResource(fetchQuota);
  const latestVersion = useLatestVersion();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newClientRegion, setNewClientRegion] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void }>({ open: false, title: '', message: '', onConfirm: () => {} });
  const [logsClient, setLogsClient] = useState<Client | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  // 配额分配相关状态
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [quotaFormData, setQuotaFormData] = useState({ quotaGb: '' });
  const [quotaSaving, setQuotaSaving] = useState(false);
  const [commandClient, setCommandClient] = useState<Client | null>(null);
  const [updatingClientId, setUpdatingClientId] = useState<number | null>(null);
  const [restartingClientId, setRestartingClientId] = useState<number | null>(null);
  const [batchUpdating, setBatchUpdating] = useState(false);

  const handleCreateClient = async () => {
    if (!newClientName.trim()) {
      showToast('请输入客户端名称', 'error');
      return;
    }

    try {
      const response = await clientService.createClient({ name: newClientName, region: newClientRegion || undefined });
      if (response.success) {
        showToast('客户端创建成功', 'success');
        setNewClientName('');
        setNewClientRegion('');
        setShowCreateModal(false);
        loadClients();
      } else {
        showToast(response.message || '创建失败', 'error');
      }
    } catch (error) {
      console.error('创建客户端失败:', error);
      showToast('创建失败', 'error');
    }
  };

  const handleDeleteClient = (id: number) => {
    setConfirmDialog({
      open: true,
      title: '删除客户端',
      message: '确定要删除这个客户端吗？',
      onConfirm: async () => {
        try {
          const response = await clientService.deleteClient(id);
          if (response.success) {
            showToast('客户端删除成功', 'success');
            loadClients();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch (error) {
          console.error('删除客户端失败:', error);
          showToast('删除失败', 'error');
        }
      },
    });
  };

  const handleAllocateQuota = (client: Client) => {
    setSelectedClient(client);
    setQuotaFormData({
      quotaGb: client.trafficQuotaGb !== null ? String(client.trafficQuotaGb) : '',
    });
    setShowQuotaModal(true);
  };

  const handleSaveQuota = async () => {
    if (!selectedClient) return;

    if (!quotaFormData.quotaGb || parseFloat(quotaFormData.quotaGb) < 0) {
      showToast('请输入有效的配额值', 'error');
      return;
    }

    const requestedQuota = parseFloat(quotaFormData.quotaGb);

    // 前端验证：检查是否超过用户可用配额
    if (userQuotaInfo && userQuotaInfo.total_quota_gb !== null) {
      const currentClientQuota = selectedClient.trafficQuotaGb || 0;
      const quotaDiff = requestedQuota - currentClientQuota;

      if (quotaDiff > userQuotaInfo.available_gb) {
        showToast(`配额不足：可用 ${userQuotaInfo.available_gb.toFixed(2)} GB，需要 ${quotaDiff.toFixed(2)} GB`, 'error');
        return;
      }
    }

    setQuotaSaving(true);
    try {
      const response = await clientService.allocateQuota(selectedClient.id, requestedQuota);

      if (response.success) {
        showToast('配额分配成功', 'success');
        setShowQuotaModal(false);
        setSelectedClient(null);
        loadClients();
        loadUserQuotaInfo(); // 重新加载用户配额信息
      } else {
        showToast(response.message || '分配失败', 'error');
      }
    } catch (error) {
      console.error('分配配额失败:', error);
      showToast('分配失败', 'error');
    } finally {
      setQuotaSaving(false);
    }
  };

  const handleResetTrafficExceeded = (client: Client) => {
    setConfirmDialog({
      open: true,
      title: '重置流量超限',
      message: '确定要重置该客户端的流量超限状态吗？',
      onConfirm: async () => {
        try {
          const response = await clientService.updateClient(client.id, {
            is_traffic_exceeded: false,
          });

          if (response.success) {
            showToast('已重置流量超限状态', 'success');
            loadClients();
          } else {
            showToast(response.message || '重置失败', 'error');
          }
        } catch (error) {
          console.error('重置流量超限状态失败:', error);
          showToast('重置失败', 'error');
        }
      },
    });
  };

  const handleClientUpdate = async (clientId: number) => {
    setUpdatingClientId(clientId);
    try {
      const response = await clientService.triggerUpdate(clientId);
      if (response.success && response.data?.success) {
        showToast(`客户端已更新到 v${response.data.newVersion}，正在重启...`, 'success');
        setTimeout(() => loadClients(), 10000);
      } else {
        showToast(response.data?.error || response.message || '更新失败', 'error');
      }
    } catch {
      showToast('请求失败', 'error');
    } finally {
      setUpdatingClientId(null);
    }
  };

  const handleClientRestart = (clientId: number) => {
    setConfirmDialog({
      open: true,
      title: '重启客户端',
      message: '确定要重启该客户端吗？重启期间客户端将暂时不可用。',
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, open: false }));
        setRestartingClientId(clientId);
        try {
          const response = await clientService.triggerRestart(clientId);
          if (response.success) {
            showToast('重启指令已发送，客户端正在重启...', 'success');
            setTimeout(() => loadClients(), 5000);
          } else {
            showToast(response.message || '重启失败', 'error');
          }
        } catch {
          showToast('请求失败', 'error');
        } finally {
          setRestartingClientId(null);
        }
      },
    });
  };

  const handleBatchUpdate = () => {
    const updatableCount = clients.filter(c => c.is_online && c.version).length;
    if (updatableCount === 0) {
      showToast('没有可更新的在线客户端', 'error');
      return;
    }
    setConfirmDialog({
      open: true,
      title: '批量更新客户端',
      message: `确定要更新所有在线客户端 (${updatableCount} 个) ${latestVersion ? `到最新版本 v${latestVersion}` : '到最新版本'}吗？更新后客户端将自动重启。`,
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, open: false }));
        setBatchUpdating(true);
        try {
          const response = await clientService.batchUpdate();
          if (response.success && response.data?.results) {
            const results = response.data.results;
            const successCount = results.filter(r => r.success).length;
            const failCount = results.filter(r => !r.success).length;
            if (failCount === 0) {
              showToast(`全部 ${successCount} 个客户端更新成功，正在重启...`, 'success');
            } else {
              const failNames = results.filter(r => !r.success).map(r => r.name || `#${r.id}`).join(', ');
              showToast(`${successCount} 个成功, ${failCount} 个失败 (${failNames})`, 'error');
            }
            setTimeout(() => loadClients(), 10000);
          } else {
            showToast(response.message || '批量更新失败', 'error');
          }
        } catch {
          showToast('批量更新请求失败', 'error');
        } finally {
          setBatchUpdating(false);
        }
      },
    });
  };

  const closeCreate = () => {
    setShowCreateModal(false);
    setNewClientName('');
    setNewClientRegion('');
  };

  const closeQuota = () => {
    if (quotaSaving) return;
    setShowQuotaModal(false);
    setSelectedClient(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="客户端管理" description="查看连接状态、流量配额与客户端版本">
        {isAdmin && clients.some(client => client.is_online && client.version) && (
          <BatchUpdateButton loading={batchUpdating} onClick={handleBatchUpdate} />
        )}
        <Button onClick={() => setShowCreateModal(true)}><Plus className="size-4" />新建客户端</Button>
      </PageHeader>
      <ResourceTable rows={clients} loading={loading} error={error} reload={loadClients}
        columns={['客户端', '连接状态', '公网 IP', '流量', '流量限制', '版本', '创建时间', '操作']}
        placeholder="搜索名称、地区或 IP" empty="暂无客户端"
        statuses={['在线', '离线']} statusOf={client => client.is_online ? '在线' : '离线'}
        searchFields={client => [client.name, client.region, client.publicIp, client.version]}>
        {client => {
          const busy = updatingClientId === client.id ? '更新中…' : restartingClientId === client.id ? '重启中…' : '';
          const used = (client.totalBytesSent + client.totalBytesReceived) / 1024 ** 3;
          return (
            <TableRow key={client.id}>
              <TableCell>
                <div className="flex items-center gap-3">
                  <span className="resource-icon"><Monitor className="size-[18px]" /></span>
                  <div className="min-w-0">
                    <p className="font-semibold">{client.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{client.region || '未设置地区'}</p>
                  </div>
                </div>
              </TableCell>
              <TableCell data-label="连接状态"><Connection online={client.is_online} lastOnline={client.lastOnlineAt} /></TableCell>
              <TableCell data-label="公网 IP" className="font-mono text-[13px]">{client.publicIp || '—'}</TableCell>
              <TableCell data-label="流量"><Transfer sent={client.totalBytesSent} received={client.totalBytesReceived} /></TableCell>
              <TableCell data-label="流量限制">
                <Quota total={client.trafficQuotaGb} remaining={(client.trafficQuotaGb ?? 0) - used} exceeded={client.isTrafficExceeded} />
              </TableCell>
              <TableCell data-label="版本"><Version value={client.version} latest={latestVersion} busy={busy} /></TableCell>
              <TableCell data-label="创建时间" className="resource-date">{formatDate(client.created_at)}</TableCell>
              <TableCell className="resource-actions">
                <DeviceActions name={client.name} online={client.is_online} version={client.version} latest={latestVersion}
                  busy={!!busy || batchUpdating} onLogs={() => setLogsClient(client)} onCommand={() => setCommandClient(client)}
                  onRestart={() => handleClientRestart(client.id)} onDelete={() => handleDeleteClient(client.id)}
                  onUpdate={() => setConfirmDialog({
                    open: true, title: '更新客户端', message: '更新「' + client.name + '」后客户端会自动重启，确定继续吗？',
                    onConfirm: () => handleClientUpdate(client.id),
                  })}>
                  <Action icon={Gauge} onSelect={() => handleAllocateQuota(client)}>分配配额</Action>
                  {isAdmin && client.isTrafficExceeded && (
                    <Action icon={RotateCcw} onSelect={() => handleResetTrafficExceeded(client)}>重置超限</Action>
                  )}
                </DeviceActions>
              </TableCell>
            </TableRow>
          );
        }}
      </ResourceTable>

      {showCreateModal && (
        <Modal icon={Monitor} title="新建客户端" onClose={closeCreate}>
          <div className="space-y-4">
            <div>
              <label htmlFor="clients-name" className="form-label">客户端名称</label>
              <input id="clients-name"
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="请输入客户端名称"
                className="form-control"
                onKeyDown={(e) => e.key === 'Enter' && handleCreateClient()}
              />
            </div>
            <div>
              <label htmlFor="clients-region" className="form-label">地区 <span className="text-muted-foreground font-normal">(可选)</span></label>
              <input id="clients-region"
                type="text"
                value={newClientRegion}
                onChange={(e) => setNewClientRegion(e.target.value)}
                placeholder="例如：北京、上海、广州"
                className="form-control"
                onKeyDown={(e) => e.key === 'Enter' && handleCreateClient()}
              />
            </div>
          </div>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeCreate}>取消</Button>
            <Button onClick={handleCreateClient}>创建</Button>
          </div>
        </Modal>
      )}
      {logsClient && <LogDialog key={logsClient.id} source="client" target={logsClient} onClose={() => setLogsClient(null)} />}
      {showQuotaModal && selectedClient && (
        <Modal icon={Gauge} title="分配流量配额" description={selectedClient.name} onClose={closeQuota}>
          {/* 用户配额信息 */}
          {userQuotaInfo && userQuotaInfo.total_quota_gb !== null && (
            <div className="mb-4 p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-start gap-2 mb-3">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5 text-primary flex-shrink-0 mt-0.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
                <div className="flex-1">
                  <p className="text-sm font-bold text-primary">您的配额信息</p>
                  <div className="mt-2 space-y-1 text-xs text-primary">
                    <div className="flex justify-between">
                      <span>总配额:</span>
                      <span className="font-semibold">{userQuotaInfo.total_quota_gb.toFixed(2)} GB</span>
                    </div>
                    <div className="flex justify-between">
                      <span>已使用:</span>
                      <span className="font-semibold">{userQuotaInfo.used_gb.toFixed(2)} GB</span>
                    </div>
                    <div className="flex justify-between">
                      <span>已分配给客户端:</span>
                      <span className="font-semibold">{userQuotaInfo.allocated_to_clients_gb.toFixed(2)} GB</span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-border">
                      <span className="font-bold">可用配额:</span>
                      <span className="font-bold text-green-600">{userQuotaInfo.available_gb.toFixed(2)} GB</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="w-full bg-muted rounded-full h-2">
                <div
                  className="h-2 rounded-full bg-primary transition-all"
                  style={{
                    width: `${Math.min(100, (userQuotaInfo.quota_usage_percent || 0))}%`,
                  }}
                ></div>
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="clients-quota" className="form-label">流量配额 (GB)</label>
              <input id="clients-quota"
                type="number"
                step="0.1"
                min="0"
                max={userQuotaInfo && userQuotaInfo.total_quota_gb !== null ?
                  (userQuotaInfo.available_gb + (selectedClient.trafficQuotaGb || 0)) : undefined}
                value={quotaFormData.quotaGb}
                onChange={(e) => setQuotaFormData({ quotaGb: e.target.value })}
                placeholder="请输入配额大小"
                className="form-control"
                autoFocus
              />
              <p className="mt-2 text-xs text-muted-foreground">
                设置此客户端的总流量配额（上传+下载）
                {userQuotaInfo && userQuotaInfo.total_quota_gb !== null && (
                  <span className="block mt-1 text-primary font-medium">
                    最多可分配: {(userQuotaInfo.available_gb + (selectedClient.trafficQuotaGb || 0)).toFixed(2)} GB
                  </span>
                )}
              </p>
            </div>
            {selectedClient.trafficQuotaGb && (
              <div className="p-4 bg-muted rounded-xl">
                <div className="flex items-start gap-2">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5 text-primary flex-shrink-0 mt-0.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                  </svg>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-primary">当前客户端配额</p>
                    <p className="text-xs text-primary mt-1">
                      当前配额: {selectedClient.trafficQuotaGb} GB<br />
                      已使用: {((selectedClient.totalBytesSent + selectedClient.totalBytesReceived) / (1024 * 1024 * 1024)).toFixed(2)} GB<br />
                      剩余: {(selectedClient.trafficQuotaGb - (selectedClient.totalBytesSent + selectedClient.totalBytesReceived) / (1024 * 1024 * 1024)).toFixed(2)} GB
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeQuota} disabled={quotaSaving}>取消</Button>
            <Button onClick={handleSaveQuota} disabled={quotaSaving}>{quotaSaving ? '分配中…' : '确认分配'}</Button>
          </div>
        </Modal>
      )}
      {commandClient && <CommandDialog program="client" name={commandClient.name} token={commandClient.token}
        onClose={() => setCommandClient(null)} />}

      {/* 确认对话框 */}
      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        variant={confirmDialog.title === '删除客户端' ? 'danger' : 'warning'}
        confirmText="确定"
        onConfirm={() => {
          confirmDialog.onConfirm();
          setConfirmDialog(prev => ({ ...prev, open: false }));
        }}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
}
