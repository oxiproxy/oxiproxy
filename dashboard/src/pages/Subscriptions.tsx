import { useState } from 'react';
import { Package, Plus, Trash2 } from 'lucide-react';
import { subscriptionService } from '../lib/services';
import type { Subscription } from '../lib/types';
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
import { Status } from '@/components/ResourceCells';

export default function Subscriptions() {
  const { showToast } = useToast();
  const { data: subscriptions = [], loading, error, reload: loadSubscriptions } = useResource(subscriptionService.getSubscriptions);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedSubscription, setSelectedSubscription] = useState<Subscription | null>(null);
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
    name: '',
    durationType: 'monthly',
    durationValue: '1',
    trafficQuotaGb: '',
    maxPortCount: '',
    maxNodeCount: '',
    maxClientCount: '',
    price: '',
    description: '',
    isActive: true,
  });

  const resetForm = () => {
    setFormData({
      name: '',
      durationType: 'monthly',
      durationValue: '1',
      trafficQuotaGb: '',
      maxPortCount: '',
      maxNodeCount: '',
      maxClientCount: '',
      price: '',
      description: '',
      isActive: true,
    });
  };

  const handleCreateSubscription = async () => {
    if (!formData.name || !formData.trafficQuotaGb) {
      showToast('请填写必填字段', 'error');
      return;
    }

    try {
      const response = await subscriptionService.createSubscription({
        name: formData.name,
        duration_type: formData.durationType,
        duration_value: parseInt(formData.durationValue) || 1,
        traffic_quota_gb: parseFloat(formData.trafficQuotaGb),
        max_port_count: formData.maxPortCount ? parseInt(formData.maxPortCount) : undefined,
        max_node_count: formData.maxNodeCount ? parseInt(formData.maxNodeCount) : undefined,
        max_client_count: formData.maxClientCount ? parseInt(formData.maxClientCount) : undefined,
        price: formData.price ? parseFloat(formData.price) : undefined,
        description: formData.description || undefined,
        is_active: formData.isActive,
      });
      if (response.success) {
        showToast('订阅套餐创建成功', 'success');
        resetForm();
        setShowCreateModal(false);
        loadSubscriptions();
      } else {
        showToast(response.message || '创建失败', 'error');
      }
    } catch (error) {
      console.error('创建订阅套餐失败:', error);
      showToast('创建失败', 'error');
    }
  };

  const handleEditSubscription = async () => {
    if (!selectedSubscription || !formData.name || !formData.trafficQuotaGb) {
      showToast('请填写必填字段', 'error');
      return;
    }

    try {
      const response = await subscriptionService.updateSubscription(selectedSubscription.id, {
        name: formData.name,
        duration_type: formData.durationType,
        duration_value: parseInt(formData.durationValue) || 1,
        traffic_quota_gb: parseFloat(formData.trafficQuotaGb),
        max_port_count: formData.maxPortCount ? parseInt(formData.maxPortCount) : undefined,
        max_node_count: formData.maxNodeCount ? parseInt(formData.maxNodeCount) : undefined,
        max_client_count: formData.maxClientCount ? parseInt(formData.maxClientCount) : undefined,
        price: formData.price ? parseFloat(formData.price) : undefined,
        description: formData.description || undefined,
        is_active: formData.isActive,
      });
      if (response.success) {
        showToast('订阅套餐更新成功', 'success');
        resetForm();
        setShowEditModal(false);
        setSelectedSubscription(null);
        loadSubscriptions();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新订阅套餐失败:', error);
      showToast('更新失败', 'error');
    }
  };

  const handleDeleteSubscription = (subscription: Subscription) => {
    setConfirmDialog({
      open: true,
      title: '删除订阅套餐',
      message: `确定要删除订阅套餐"${subscription.name}"吗？`,
      variant: 'danger',
      confirmText: '删除',
      onConfirm: async () => {
        try {
          const response = await subscriptionService.deleteSubscription(subscription.id);
          if (response.success) {
            showToast('订阅套餐删除成功', 'success');
            loadSubscriptions();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch (error) {
          console.error('删除订阅套餐失败:', error);
          showToast('删除失败', 'error');
        }
      },
    });
  };

  const handleToggleActive = async (subscription: Subscription) => {
    try {
      const response = await subscriptionService.updateSubscription(subscription.id, {
        is_active: !subscription.isActive,
      });
      if (response.success) {
        showToast(`订阅套餐已${subscription.isActive ? '停用' : '激活'}`, 'success');
        loadSubscriptions();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新订阅套餐失败:', error);
      showToast('更新失败', 'error');
    }
  };

  const openEditModal = (subscription: Subscription) => {
    setSelectedSubscription(subscription);
    setFormData({
      name: subscription.name,
      durationType: subscription.durationType,
      durationValue: subscription.durationValue.toString(),
      trafficQuotaGb: subscription.trafficQuotaGb.toString(),
      maxPortCount: subscription.maxPortCount?.toString() || '',
      maxNodeCount: subscription.maxNodeCount?.toString() || '',
      maxClientCount: subscription.maxClientCount?.toString() || '',
      price: subscription.price?.toString() || '',
      description: subscription.description || '',
      isActive: subscription.isActive,
    });
    setShowEditModal(true);
  };

  const getDurationText = (type: string, value: number) => {
    const typeMap: Record<string, string> = {
      daily: '天',
      weekly: '周',
      monthly: '月',
      yearly: '年',
    };
    return `${value} ${typeMap[type] || type}`;
  };

  const closeForm = () => {
    setShowCreateModal(false);
    setShowEditModal(false);
    setSelectedSubscription(null);
    resetForm();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="订阅套餐" description="设置套餐周期、价格与资源上限">
        <Button onClick={() => setShowCreateModal(true)}><Plus className="size-4" />创建订阅套餐</Button>
      </PageHeader>
      <ResourceTable rows={subscriptions} loading={loading} error={error} reload={loadSubscriptions}
        columns={['套餐', '周期', '流量配额', '资源上限', '价格', '状态', '创建时间', '操作']}
        placeholder="搜索套餐名称或描述" empty="暂无订阅套餐"
        statuses={['激活', '停用']} statusOf={plan => plan.isActive ? '激活' : '停用'}
        searchFields={plan => [plan.name, plan.description]}>
        {plan => (
          <TableRow key={plan.id}>
            <TableCell>
              <p className="font-semibold">{plan.name}</p>
              {plan.description && <p className="mt-1 text-xs text-muted-foreground">{plan.description}</p>}
            </TableCell>
            <TableCell data-label="周期">{getDurationText(plan.durationType, plan.durationValue)}</TableCell>
            <TableCell data-label="流量配额">{plan.trafficQuotaGb} GB</TableCell>
            <TableCell data-label="资源上限" className="space-y-1 text-xs">
              <p>端口 {plan.maxPortCount || '不限'} · 节点 {plan.maxNodeCount || '不限'}</p>
              <p>客户端 {plan.maxClientCount || '不限'}</p>
            </TableCell>
            <TableCell data-label="价格">{plan.price != null ? '¥' + plan.price : '—'}</TableCell>
            <TableCell data-label="状态"><Status active={plan.isActive}>{plan.isActive ? '激活' : '停用'}</Status></TableCell>
            <TableCell data-label="创建时间" className="resource-date">{formatDate(plan.createdAt)}</TableCell>
            <TableCell className="resource-actions">
              <div className="flex items-center justify-end gap-1">
                <Button variant="ghost" size="sm" className="px-2 text-primary" onClick={() => openEditModal(plan)}>编辑</Button>
                <Button variant="ghost" size="sm" className="mr-1 px-2" onClick={() => handleToggleActive(plan)}>{plan.isActive ? '停用' : '激活'}</Button>
                <RowActions name={plan.name}>
                  <Action icon={Trash2} danger onSelect={() => handleDeleteSubscription(plan)}>删除</Action>
                </RowActions>
              </div>
            </TableCell>
          </TableRow>
        )}
      </ResourceTable>

      {(showCreateModal || (showEditModal && selectedSubscription)) && (
        <Modal icon={Package} title={showCreateModal ? '创建订阅套餐' : '编辑订阅套餐'} className="max-w-xl" onClose={closeForm}>
          <div className="space-y-4">
            <div>
              <label htmlFor="subscriptions-name" className="form-label">套餐名称 *</label>
              <input id="subscriptions-name"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="form-control"
                placeholder="例如：月度套餐"
              />
            </div>
            <div>
              <label htmlFor="subscriptions-duration" className="form-label">订阅周期 *</label>
              <div className="flex gap-2">
                <select id="subscriptions-duration"
                  value={formData.durationType}
                  onChange={(e) => setFormData({ ...formData, durationType: e.target.value })}
                  className="form-control w-1/2"
                >
                  <option value="daily">日</option>
                  <option value="weekly">周</option>
                  <option value="monthly">月</option>
                  <option value="yearly">年</option>
                </select>
                <input
                  type="number" aria-label="周期数量"
                  value={formData.durationValue}
                  onChange={(e) => setFormData({ ...formData, durationValue: e.target.value })}
                  className="form-control w-1/2"
                  placeholder="数量"
                  min="1"
                />
              </div>
            </div>
            <div>
              <label htmlFor="subscriptions-quota" className="form-label">流量配额 (GB) *</label>
              <input id="subscriptions-quota"
                type="number"
                value={formData.trafficQuotaGb}
                onChange={(e) => setFormData({ ...formData, trafficQuotaGb: e.target.value })}
                className="form-control"
                placeholder="例如：100"
                min="0"
                step="0.1"
              />
            </div>
            <div>
              <label htmlFor="subscriptions-port-limit" className="form-label">端口数量限制</label>
              <input id="subscriptions-port-limit"
                type="number"
                value={formData.maxPortCount}
                onChange={(e) => setFormData({ ...formData, maxPortCount: e.target.value })}
                className="form-control"
                placeholder="留空表示无限制"
                min="1"
              />
            </div>
            <div>
              <label htmlFor="subscriptions-node-limit" className="form-label">节点数量限制</label>
              <input id="subscriptions-node-limit"
                type="number"
                value={formData.maxNodeCount}
                onChange={(e) => setFormData({ ...formData, maxNodeCount: e.target.value })}
                className="form-control"
                placeholder="留空表示无限制"
                min="1"
              />
            </div>
            <div>
              <label htmlFor="subscriptions-client-limit" className="form-label">客户端数量限制</label>
              <input id="subscriptions-client-limit"
                type="number"
                value={formData.maxClientCount}
                onChange={(e) => setFormData({ ...formData, maxClientCount: e.target.value })}
                className="form-control"
                placeholder="留空表示无限制"
                min="1"
              />
            </div>
            <div>
              <label htmlFor="subscriptions-price" className="form-label">价格 (¥)</label>
              <input id="subscriptions-price"
                type="number"
                value={formData.price}
                onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                className="form-control"
                placeholder="例如：29.9"
                min="0"
                step="0.01"
              />
            </div>
            <div>
              <label htmlFor="subscriptions-description" className="form-label">描述</label>
              <textarea id="subscriptions-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-4 py-3 border border-border rounded-xl text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all bg-muted/50 hover:bg-card resize-none"
                rows={3}
                placeholder="套餐描述（可选）"
              />
            </div>
            <div className="flex items-center gap-3 px-4 py-3 bg-muted/50 rounded-xl border border-border">
              <button
                type="button" role="switch" aria-label="激活套餐" aria-checked={formData.isActive}
                onClick={() => setFormData({ ...formData, isActive: !formData.isActive })}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary/20 ${
                  formData.isActive ? 'bg-primary' : 'bg-slate-400'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-card shadow ring-0 transition duration-200 ease-in-out ${
                    formData.isActive ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className="text-sm font-medium text-foreground">
                {formData.isActive ? '已激活' : '已停用'}
              </span>
            </div>
          </div>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeForm}>取消</Button>
            <Button onClick={showCreateModal ? handleCreateSubscription : handleEditSubscription}>
              {showCreateModal ? '创建' : '保存'}
            </Button>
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
