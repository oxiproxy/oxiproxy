import { useState } from 'react';
import { CreditCard, Plus, Trash2 } from 'lucide-react';
import { userSubscriptionService, subscriptionService, userService } from '../lib/services';
import type { UserSubscription } from '../lib/types';
import { formatDate } from '../lib/utils';
import { useToast } from '../contexts/ToastContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import { ResourceTable } from '@/components/ResourceTable';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { TableCell, TableRow } from '@/components/ui/table';
import { SubscriptionStatus, TrafficProgress } from '@/components/SubscriptionStatus';

export default function UserSubscriptions() {
  const { showToast } = useToast();
  const { data: userSubscriptions = [], loading, error, reload: loadData } = useResource(userSubscriptionService.getAllUserSubscriptions);
  const { data: subscriptions = [], error: planError, reload: loadPlans } = useResource(subscriptionService.getActiveSubscriptions);
  const { data: users = [], error: userError, reload: loadUsers } = useResource(userService.getUsers);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: 'danger' | 'warning' | 'info';
    confirmText: string;
    onConfirm: () => void;
  }>({
    open: false,
    title: '',
    message: '',
    variant: 'danger',
    confirmText: '确定',
    onConfirm: () => {},
  });
  const [formData, setFormData] = useState({
    userId: '',
    subscriptionId: '',
  });

  const resetForm = () => {
    setFormData({
      userId: '',
      subscriptionId: '',
    });
  };

  const handleCreateUserSubscription = async () => {
    if (!formData.userId || !formData.subscriptionId) {
      showToast('请选择用户和订阅套餐', 'error');
      return;
    }

    try {
      const response = await userSubscriptionService.createUserSubscription({
        user_id: parseInt(formData.userId),
        subscription_id: parseInt(formData.subscriptionId),
      });
      if (response.success) {
        showToast('用户订阅创建成功', 'success');
        resetForm();
        setShowCreateModal(false);
        loadData();
      } else {
        showToast(response.message || '创建失败', 'error');
      }
    } catch (error) {
      console.error('创建用户订阅失败:', error);
      showToast('创建失败', 'error');
    }
  };

  const handleDeleteUserSubscription = (userSubscription: UserSubscription) => {
    setConfirmDialog({
      open: true,
      title: '删除用户订阅',
      message: `确定要删除用户订阅吗？`,
      variant: 'danger',
      confirmText: '删除',
      onConfirm: async () => {
        try {
          const response = await userSubscriptionService.deleteUserSubscription(userSubscription.id);
          if (response.success) {
            showToast('用户订阅删除成功', 'success');
            loadData();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch (error) {
          console.error('删除用户订阅失败:', error);
          showToast('删除失败', 'error');
        }
      },
    });
  };

  const handleToggleActive = async (userSubscription: UserSubscription) => {
    try {
      const response = await userSubscriptionService.updateUserSubscription(userSubscription.id, {
        is_active: !userSubscription.isActive,
      });
      if (response.success) {
        showToast(`用户订阅已${userSubscription.isActive ? '停用' : '激活'}`, 'success');
        loadData();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新用户订阅失败:', error);
      showToast('更新失败', 'error');
    }
  };

  const getUserName = (userId: number) => {
    const user = users.find((u) => u.id === userId);
    return user ? user.username : `用户 ${userId}`;
  };

  const closeForm = () => {
    setShowCreateModal(false);
    resetForm();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="用户订阅" description="分配套餐，查看有效期和剩余流量">
        <Button onClick={() => setShowCreateModal(true)}><Plus className="size-4" />分配订阅</Button>
      </PageHeader>
      <ResourceTable rows={userSubscriptions} loading={loading} error={error || userError} reload={() => { loadData(); loadUsers(); loadPlans(); }}
        columns={['用户', '订阅套餐', '有效期', '流量使用', '状态', '操作']}
        placeholder="搜索用户、ID 或套餐" empty="暂无用户订阅"
        statuses={['激活', '停用', '过期']} statusOf={sub => sub.isExpired ? '过期' : sub.isActive ? '激活' : '停用'}
        searchFields={sub => [getUserName(sub.userId), sub.userId, sub.subscriptionName]}>
        {sub => (
          <TableRow key={sub.id}>
            <TableCell>
              <p className="font-semibold">{getUserName(sub.userId)}</p>
              <p className="mt-1 text-xs text-muted-foreground">ID {sub.userId}</p>
            </TableCell>
            <TableCell data-label="订阅套餐">{sub.subscriptionName}</TableCell>
            <TableCell data-label="有效期" className="text-[13px]">
              <p>{formatDate(sub.startDate)}</p>
              <p className="mt-1 text-muted-foreground">至 {formatDate(sub.endDate)}</p>
            </TableCell>
            <TableCell data-label="流量使用" className="space-y-1 text-[13px]">
              <p>{sub.trafficUsedGb.toFixed(2)} / {sub.trafficQuotaGb.toFixed(2)} GB</p>
              <TrafficProgress value={sub} />
              <p className="text-xs text-muted-foreground">剩余 {sub.trafficRemainingGb.toFixed(2)} GB</p>
            </TableCell>
            <TableCell data-label="状态"><SubscriptionStatus value={sub} /></TableCell>
            <TableCell className="resource-actions">
              <div className="flex items-center justify-end gap-1">
                {!sub.isExpired && (
                  <Button variant="ghost" size="sm" onClick={() => handleToggleActive(sub)}>{sub.isActive ? '停用' : '激活'}</Button>
                )}
                <Button variant="ghost" size="sm" className="text-destructive hover:bg-rose-50 hover:text-destructive" onClick={() => handleDeleteUserSubscription(sub)}>
                  <Trash2 className="size-4" />删除
                </Button>
              </div>
            </TableCell>
          </TableRow>
        )}
      </ResourceTable>
      {showCreateModal && (
        <Modal icon={CreditCard} title="分配订阅" onClose={closeForm}>
          {(planError || userError) && <Button variant="outline" onClick={() => { loadPlans(); loadUsers(); }}>选项加载失败，点击重试</Button>}
          <div className="space-y-4">
            <div>
              <label htmlFor="usersubscriptions-user" className="form-label">选择用户 *</label>
              <select id="usersubscriptions-user"
                value={formData.userId}
                onChange={(e) => setFormData({ ...formData, userId: e.target.value })}
                className="form-control"
              >
                <option value="">请选择用户</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.username} (ID: {user.id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="usersubscriptions-plan" className="form-label">选择订阅套餐 *</label>
              <select id="usersubscriptions-plan"
                value={formData.subscriptionId}
                onChange={(e) => setFormData({ ...formData, subscriptionId: e.target.value })}
                className="form-control"
              >
                <option value="">请选择订阅套餐</option>
                {subscriptions.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name} - {sub.trafficQuotaGb} GB
                    {sub.price && ` (¥${sub.price})`}
                  </option>
                ))}
              </select>
            </div>
            {formData.subscriptionId && (() => {
              const selected = subscriptions.find(s => s.id === parseInt(formData.subscriptionId));
              if (!selected) return null;
              const typeMap: Record<string, string> = { daily: '天', weekly: '周', monthly: '月', yearly: '年' };
              return (
                <div className="px-4 py-3 bg-muted/80 rounded-xl border border-border">
                  <div className="flex items-center gap-2 mb-1">
                    <svg className="w-4 h-4 text-primary" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
                    </svg>
                    <span className="text-sm font-medium text-primary">套餐详情</span>
                  </div>
                  <div className="text-sm text-primary space-y-0.5">
                    <p>周期：{selected.durationValue} {typeMap[selected.durationType] || selected.durationType}</p>
                    <p>流量：{selected.trafficQuotaGb} GB</p>
                    {selected.price && <p>价格：¥{selected.price}</p>}
                    {selected.description && <p>描述：{selected.description}</p>}
                  </div>
                </div>
              );
            })()}
            <div className="flex items-center gap-2 px-4 py-3 bg-muted/80 rounded-xl border border-border">
              <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
              </svg>
              <span className="text-sm text-muted-foreground">订阅将从当前时间开始生效</span>
            </div>
          </div>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeForm}>取消</Button>
            <Button onClick={handleCreateUserSubscription}>分配</Button>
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
          setConfirmDialog({ ...confirmDialog, open: false });
        }}
        onCancel={() => setConfirmDialog({ ...confirmDialog, open: false })}
      />
    </div>
  );
}
