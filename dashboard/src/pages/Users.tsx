import { useCallback, useState } from 'react';
import { Gauge, Plus, RotateCcw, Server, ShieldCheck, Trash2, UserRound, UserRoundPlus } from 'lucide-react';
import { userService, nodeService } from '../lib/services';
import type { UserWithNodeCount, Node } from '../lib/types';
import { formatDate } from '../lib/utils';
import { useToast } from '../contexts/ToastContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import { ResourceTable } from '@/components/ResourceTable';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { TableCell, TableRow } from '@/components/ui/table';
import { Action, RowActions } from '@/components/RowActions';
import { Quota, Transfer, Status } from '@/components/ResourceCells';

export default function Users() {
  const { showToast } = useToast();
  const { data: users = [], loading, error, reload: loadUsers } = useResource(userService.getUsers);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [bindingUser, setBindingUser] = useState<UserWithNodeCount | null>(null);
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserWithNodeCount | null>(null);
  const [quotaSaving, setQuotaSaving] = useState(false);
  const [quotaChangeGb, setQuotaChangeGb] = useState('');
  const [portLimitSaving, setPortLimitSaving] = useState(false);
  const [portLimitData, setPortLimitData] = useState({ maxPortCount: '', allowedPortRange: '', maxNodeCount: '', maxClientCount: '' });
  const [confirmDialog, setConfirmDialog] = useState<{ open: boolean; title: string; message: string; variant: 'danger' | 'warning' | 'info'; confirmText: string; onConfirm: () => void }>({ open: false, title: '', message: '', variant: 'danger', confirmText: '确定', onConfirm: () => {} });
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    is_admin: false,
  });

  const resetForm = () => {
    setFormData({ username: '', password: '', is_admin: false });
  };

  const handleCreateUser = async () => {
    if (!formData.username) {
      showToast('请输入用户名', 'error');
      return;
    }

    try {
      const response = await userService.createUser({
        username: formData.username,
        password: formData.password || undefined,
        is_admin: formData.is_admin,
      });
      if (response.success) {
        showToast('用户创建成功', 'success');
        resetForm();
        setShowCreateModal(false);
        loadUsers();
      } else {
        showToast(response.message || '创建失败', 'error');
      }
    } catch (error) {
      console.error('创建用户失败:', error);
      showToast('创建失败', 'error');
    }
  };

  const handleDeleteUser = (id: number) => {
    setConfirmDialog({
      open: true,
      title: '删除用户',
      message: '确定要删除这个用户吗？',
      variant: 'danger',
      confirmText: '删除',
      onConfirm: async () => {
        try {
          const response = await userService.deleteUser(id);
          if (response.success) {
            showToast('用户删除成功', 'success');
            loadUsers();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch (error) {
          console.error('删除用户失败:', error);
          showToast('删除失败', 'error');
        }
      },
    });
  };

  const handleToggleAdmin = async (user: UserWithNodeCount) => {
    try {
      const response = await userService.updateUser(user.id, {
        is_admin: !user.is_admin,
      });
      if (response.success) {
        showToast(`用户已${user.is_admin ? '取消管理员权限' : '设为管理员'}`, 'success');
        loadUsers();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新用户失败:', error);
      showToast('更新失败', 'error');
    }
  };

  const handleResetTrafficExceeded = (user: UserWithNodeCount) => {
    setConfirmDialog({
      open: true,
      title: '重置超限状态',
      message: '确定要重置该用户的超限状态吗？',
      variant: 'warning',
      confirmText: '重置',
      onConfirm: async () => {
        try {
          const response = await userService.updateUser(user.id, {
            is_traffic_exceeded: false,
          });
          if (response.success) {
            showToast('超限状态已重置', 'success');
            loadUsers();
          } else {
            showToast(response.message || '重置失败', 'error');
          }
        } catch (error) {
          console.error('重置超限状态失败:', error);
          showToast('重置失败', 'error');
        }
      },
    });
  };

  const handleManageQuota = (user: UserWithNodeCount) => {
    setSelectedUser(user);
    setQuotaChangeGb('');
    setPortLimitData({
      maxPortCount: user.maxPortCount?.toString() || '',
      allowedPortRange: user.allowedPortRange || '',
      maxNodeCount: user.maxNodeCount?.toString() || '',
      maxClientCount: user.maxClientCount?.toString() || '',
    });
    setShowQuotaModal(true);
  };

  const handleAdjustQuota = async (isIncrease: boolean) => {
    if (!selectedUser || !quotaChangeGb) {
      showToast('请输入配额变更数量', 'error');
      return;
    }

    const changeValue = parseFloat(quotaChangeGb);
    if (isNaN(changeValue) || changeValue <= 0) {
      showToast('请输入有效的配额数量', 'error');
      return;
    }

    try {
      setQuotaSaving(true);
      const quotaChange = isIncrease ? changeValue : -changeValue;
      const response = await userService.adjustQuota(selectedUser.id, quotaChange);

      if (response.success) {
        showToast(response.data || '配额调整成功', 'success');
        setShowQuotaModal(false);
        setSelectedUser(null);
        setQuotaChangeGb('');
        loadUsers();
      } else {
        showToast(response.message || '配额调整失败', 'error');
      }
    } catch (error) {
      console.error('配额调整失败:', error);
      showToast('配额调整失败', 'error');
    } finally {
      setQuotaSaving(false);
    }
  };

  const handleSavePortLimit = async () => {
    if (!selectedUser) return;

    try {
      setPortLimitSaving(true);
      const response = await userService.updateUser(selectedUser.id, {
        max_port_count: portLimitData.maxPortCount ? parseInt(portLimitData.maxPortCount) : null,
        allowed_port_range: portLimitData.allowedPortRange || null,
        max_node_count: portLimitData.maxNodeCount ? parseInt(portLimitData.maxNodeCount) : null,
        max_client_count: portLimitData.maxClientCount ? parseInt(portLimitData.maxClientCount) : null,
      });

      if (response.success) {
        showToast('配额设置更新成功', 'success');
        setShowQuotaModal(false);
        setSelectedUser(null);
        setPortLimitData({ maxPortCount: '', allowedPortRange: '', maxNodeCount: '', maxClientCount: '' });
        loadUsers();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新配额设置失败:', error);
      showToast('更新失败', 'error');
    } finally {
      setPortLimitSaving(false);
    }
  };

  const closeCreate = () => {
    setShowCreateModal(false);
    resetForm();
  };

  const closeQuota = () => {
    if (portLimitSaving || quotaSaving) return;
    setShowQuotaModal(false);
    setSelectedUser(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="用户管理" description="管理用户角色、节点访问权限和流量配额">
        <Button onClick={() => setShowCreateModal(true)}><Plus className="size-4" />新建用户</Button>
      </PageHeader>
      <ResourceTable rows={users} loading={loading} error={error} reload={loadUsers}
        columns={['用户', '角色', '绑定节点', '流量', '流量限制', '创建时间', '操作']}
        placeholder="搜索用户名或 ID" empty="暂无用户"
        statuses={['管理员', '普通用户']} statusOf={user => user.is_admin ? '管理员' : '普通用户'}
        searchFields={user => [user.username, user.id]}>
        {user => (
          <TableRow key={user.id}>
            <TableCell>
              <div className="flex items-center gap-3">
                <span className="resource-icon"><UserRound className="size-[18px]" /></span>
                <div className="min-w-0">
                  <p className="font-semibold">{user.username}</p>
                  <p className="mt-1 text-xs text-muted-foreground">ID {user.id}</p>
                </div>
              </div>
            </TableCell>
            <TableCell data-label="角色">
              {user.is_admin ? <span className="inline-flex items-center gap-1 text-primary"><ShieldCheck className="size-4" />管理员</span> : '普通用户'}
            </TableCell>
            <TableCell data-label="绑定节点">{user.node_count} 个</TableCell>
            <TableCell data-label="流量"><Transfer sent={user.totalBytesSent} received={user.totalBytesReceived} /></TableCell>
            <TableCell data-label="流量限制"><Quota total={user.trafficQuotaGb} remaining={user.remainingQuotaGb} exceeded={user.isTrafficExceeded} /></TableCell>
            <TableCell data-label="创建时间" className="resource-date">{formatDate(user.created_at)}</TableCell>
            <TableCell className="resource-actions">
              <div className="flex items-center justify-end gap-1">
                <Button variant="ghost" size="sm" className="px-2 text-[13px] text-primary" onClick={() => handleManageQuota(user)}>配额设置</Button>
                <Button variant="ghost" size="sm" className="mr-1 px-2 text-[13px]" onClick={() => setBindingUser(user)}>管理节点</Button>
                <RowActions name={user.username}>
                  {user.isTrafficExceeded && <Action icon={RotateCcw} onSelect={() => handleResetTrafficExceeded(user)}>重置超限</Action>}
                  <Action icon={ShieldCheck} onSelect={() => handleToggleAdmin(user)}>{user.is_admin ? '取消管理员' : '设为管理员'}</Action>
                  <Action icon={Trash2} danger onSelect={() => handleDeleteUser(user.id)}>删除</Action>
                </RowActions>
              </div>
            </TableCell>
          </TableRow>
        )}
      </ResourceTable>

      {showCreateModal && (
        <Modal icon={UserRoundPlus} title="新建用户" onClose={closeCreate}>
          <div className="space-y-4">
            <div>
              <label htmlFor="users-username" className="form-label">用户名 *</label>
              <input id="users-username"
                type="text"
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                placeholder="请输入用户名"
                className="form-control"
              />
            </div>
            <div>
              <label htmlFor="users-password" className="form-label">密码</label>
              <input id="users-password"
                type="password"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="留空自动生成"
                className="form-control"
              />
            </div>
            <div className="flex items-center gap-3 p-3 bg-muted rounded-xl">
              <input
                type="checkbox"
                id="is_admin"
                checked={formData.is_admin}
                onChange={(e) => setFormData({ ...formData, is_admin: e.target.checked })}
                className="h-4 w-4 text-primary focus:ring-primary border-border rounded"
              />
              <label htmlFor="is_admin" className="text-sm text-foreground font-medium">
                设为管理员
              </label>
            </div>
          </div>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeCreate}>取消</Button>
            <Button onClick={handleCreateUser}>创建</Button>
          </div>
        </Modal>
      )}
      {bindingUser && (
        <UserNodesDialog key={bindingUser.id} user={bindingUser} onClose={() => setBindingUser(null)} onChange={loadUsers} />
      )}
      {showQuotaModal && selectedUser && (
        <Modal icon={Gauge} title="配额设置" description={selectedUser.username} className="max-w-xl" onClose={closeQuota}>
          {/* 流量配额区域 */}
          <div className="mb-5">
            <h4 className="text-sm font-semibold text-foreground mb-3">流量配额</h4>
            <div className="p-4 bg-muted rounded-xl border border-border mb-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-muted-foreground">当前配额</span>
                  <span className="text-sm font-semibold text-foreground">
                    {selectedUser.trafficQuotaGb ? `${selectedUser.trafficQuotaGb} GB` : '未设置'}
                  </span>
                </div>
                {selectedUser.trafficQuotaGb && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <span className="text-sm text-muted-foreground">剩余配额</span>
                      <span className="text-sm font-semibold text-green-600">
                        {selectedUser.remainingQuotaGb?.toFixed(2) || '0.00'} GB
                      </span>
                    </div>
                    <div className="w-full bg-muted rounded-full h-2 mt-2">
                      <div
                        className={`h-2 rounded-full transition-all ${
                          (selectedUser.remainingQuotaGb || 0) / selectedUser.trafficQuotaGb < 0.2
                            ? 'bg-red-500'
                            : (selectedUser.remainingQuotaGb || 0) / selectedUser.trafficQuotaGb < 0.5
                            ? 'bg-yellow-500'
                            : 'bg-green-500'
                        }`}
                        style={{
                          width: `${Math.max(0, Math.min(100, ((selectedUser.remainingQuotaGb || 0) / selectedUser.trafficQuotaGb) * 100))}%`,
                        }}
                      ></div>
                    </div>
                  </>
                )}
              </div>
            </div>
            <div>
              <label htmlFor="users-quota-adjustment" className="form-label">调整配额 (GB)</label>
              <div className="flex gap-2">
                <input id="users-quota-adjustment"
                  type="number"
                  step="0.1"
                  min="0"
                  value={quotaChangeGb}
                  onChange={(e) => setQuotaChangeGb(e.target.value)}
                  placeholder="输入配额数量"
                  className="flex-1 px-4 py-2.5 border border-border rounded-xl text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all bg-muted/50 hover:bg-card"
                />
                <button
                  onClick={() => handleAdjustQuota(false)}
                  disabled={quotaSaving || !quotaChangeGb}
                  className="px-3 py-2.5 bg-rose-700 text-primary-foreground text-xs font-medium rounded-xl hover:bg-rose-800 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {quotaSaving ? '...' : '减少'}
                </button>
                <button
                  onClick={() => handleAdjustQuota(true)}
                  disabled={quotaSaving || !quotaChangeGb}
                  className="px-3 py-2.5 bg-emerald-700 text-primary-foreground text-xs font-medium rounded-xl hover:bg-emerald-800 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {quotaSaving ? '...' : '增加'}
                </button>
              </div>
            </div>
          </div>

          <hr className="border-border mb-5" />

          {/* 数量限制区域 */}
          <div className="mb-5">
            <h4 className="text-sm font-semibold text-foreground mb-3">数量限制</h4>
            <div className="p-4 bg-muted rounded-xl border border-border mb-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-muted-foreground">端口数量</span>
                  <span className="text-sm font-semibold text-foreground">
                    {selectedUser.currentPortCount || 0}{selectedUser.maxPortCount ? ` / ${selectedUser.maxPortCount}` : ''} 个
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-muted-foreground">节点数量</span>
                  <span className="text-sm font-semibold text-foreground">
                    {selectedUser.node_count || 0}{selectedUser.maxNodeCount ? ` / ${selectedUser.maxNodeCount}` : ''} 个
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <span className="text-sm text-muted-foreground">客户端数量</span>
                  <span className="text-sm font-semibold text-foreground">
                    {selectedUser.currentClientCount || 0}{selectedUser.maxClientCount ? ` / ${selectedUser.maxClientCount}` : ''} 个
                  </span>
                </div>
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="users-port-limit" className="form-label">最大端口数量</label>
                <input id="users-port-limit"
                  type="number"
                  min="0"
                  value={portLimitData.maxPortCount}
                  onChange={(e) => setPortLimitData({ ...portLimitData, maxPortCount: e.target.value })}
                  placeholder="留空表示无限制"
                  className="w-full px-4 py-2.5 border border-border rounded-xl text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all bg-muted/50 hover:bg-card"
                />
              </div>
              <div>
                <label htmlFor="users-node-limit" className="form-label">最大节点数量</label>
                <input id="users-node-limit"
                  type="number"
                  min="0"
                  value={portLimitData.maxNodeCount}
                  onChange={(e) => setPortLimitData({ ...portLimitData, maxNodeCount: e.target.value })}
                  placeholder="留空表示无限制"
                  className="w-full px-4 py-2.5 border border-border rounded-xl text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all bg-muted/50 hover:bg-card"
                />
              </div>
              <div>
                <label htmlFor="users-client-limit" className="form-label">最大客户端数量</label>
                <input id="users-client-limit"
                  type="number"
                  min="0"
                  value={portLimitData.maxClientCount}
                  onChange={(e) => setPortLimitData({ ...portLimitData, maxClientCount: e.target.value })}
                  placeholder="留空表示无限制"
                  className="w-full px-4 py-2.5 border border-border rounded-xl text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all bg-muted/50 hover:bg-card"
                />
              </div>
              <div>
                <label htmlFor="users-allowed-ports" className="form-label">允许的端口范围</label>
                <input id="users-allowed-ports"
                  type="text"
                  value={portLimitData.allowedPortRange}
                  onChange={(e) => setPortLimitData({ ...portLimitData, allowedPortRange: e.target.value })}
                  placeholder="例如: 1000-9999,20000-30000"
                  className="w-full px-4 py-2.5 border border-border rounded-xl text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all bg-muted/50 hover:bg-card font-mono text-sm"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  格式: 单个端口 (8080) 或范围 (1000-9999)，多个用逗号分隔
                </p>
              </div>
            </div>
          </div>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeQuota} disabled={portLimitSaving || quotaSaving}>取消</Button>
            <Button onClick={handleSavePortLimit} disabled={portLimitSaving}>{portLimitSaving ? '保存中…' : '保存数量限制'}</Button>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        variant={confirmDialog.variant}
        confirmText={confirmDialog.confirmText}
        onConfirm={() => {
          confirmDialog.onConfirm();
          setConfirmDialog(prev => ({ ...prev, open: false }));
        }}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
}

interface UserNodesDialogProps {
  user: UserWithNodeCount;
  onClose: () => void;
  onChange: () => void;
}

function UserNodesDialog({ user, onClose, onChange }: UserNodesDialogProps) {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const fetchAssigned = useCallback(() => userService.getUserNodes(user.id), [user.id]);
  const assigned = useResource(fetchAssigned);
  const all = useResource(nodeService.getNodes);
  const busy = saving || assigned.loading || all.loading;
  const error = assigned.error || all.error;
  const bound = assigned.data ?? [];
  const ids = new Set(bound.map(node => node.id));
  const available = all.data?.filter(node => node.nodeType === 'dedicated' && !ids.has(node.id)) ?? [];

  async function change(node: Node, remove: boolean) {
    setSaving(true);
    try {
      const response = remove ? await userService.removeNode(user.id, node.id) : await userService.assignNode(user.id, node.id);
      if (!response.success) {
        showToast(response.message || '更新节点绑定失败', 'error');
        return;
      }
      showToast(remove ? '节点解绑成功' : '节点绑定成功', 'success');
      assigned.reload();
      onChange();
    } catch {
      showToast('更新节点绑定失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  const groups = [
    { title: '已绑定的节点', items: bound, remove: true },
    { title: '可绑定的独享节点', items: available, remove: false },
  ];
  return (
    <Modal icon={Server} title="管理用户节点" className="max-w-xl" description={user.username} onClose={onClose}>
      {error ? (
        <Button variant="outline" onClick={() => { assigned.reload(); all.reload(); }}>加载节点失败，点击重试</Button>
      ) : !assigned.data || !all.data ? (
        <p role="status" className="text-sm text-muted-foreground">正在加载节点…</p>
      ) : (
        <div className="space-y-5">
          {groups.map(({ title, items, remove }) => (
            <section key={title}>
              <h3 className="mb-3 text-sm font-medium">{title} · {items.length}</h3>
              {!items.length && <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">暂无节点</p>}
              <div className="divide-y">
                {items.map(node => (
                  <div key={node.id} className="flex flex-wrap items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">{node.name}</p>
                      <p className="text-xs text-muted-foreground">{node.region}</p>
                    </div>
                    <Status active={node.isOnline}>{node.isOnline ? '在线' : '离线'}</Status>
                    <Button size="sm" variant="outline" disabled={busy} className={remove ? 'text-destructive' : 'text-primary'}
                      onClick={() => change(node, remove)}>{remove ? '解绑' : '绑定'}</Button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
