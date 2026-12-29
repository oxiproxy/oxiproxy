import { useState } from 'react';
import { Activity, Pencil, Plus, Server } from 'lucide-react';
import { nodeService } from '../lib/services';
import type { Node } from '../lib/types';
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
import { Connection, Version } from '@/components/ResourceCells';

export default function Nodes() {
  const { showToast } = useToast();
  const { isAdmin } = useAuth();
  const { data: nodes = [], loading, error, reload: loadNodes } = useResource(nodeService.getNodes);
  const latestVersion = useLatestVersion();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [commandNode, setCommandNode] = useState<Pick<Node, 'name' | 'secret'> & { created?: boolean } | null>(null);
  const [editingNode, setEditingNode] = useState<Node | null>(null);
  const [logsNode, setLogsNode] = useState<Node | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    url: '',
    secret: '',
    region: '',
    description: '',
    tunnelAddr: '',
    tunnelPort: '7000',
    tunnelProtocol: 'quic',
    nodeType: 'shared',
    maxProxyCount: '',
    allowedPortRange: '',
    trafficQuotaGb: '',
    trafficResetCycle: 'none',
    speedLimit: '',
  });
  const [confirmDialog, setConfirmDialog] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void }>({ open: false, title: '', message: '', onConfirm: () => {} });
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [updatingNodeId, setUpdatingNodeId] = useState<number | null>(null);
  const [restartingNodeId, setRestartingNodeId] = useState<number | null>(null);
  const [batchUpdating, setBatchUpdating] = useState(false);

  const handleCreateNode = async () => {
    if (!formData.name.trim()) {
      showToast('请填写名称', 'error');
      return;
    }

    try {
      const response = await nodeService.createNode({
        name: formData.name,
        url: formData.url || '',
        secret: formData.secret || undefined,
        region: formData.region || undefined,
        description: formData.description || undefined,
        tunnelAddr: formData.tunnelAddr || undefined,
        tunnelPort: formData.tunnelPort ? Number(formData.tunnelPort) : undefined,
        tunnelProtocol: formData.tunnelProtocol || undefined,
        nodeType: formData.nodeType || undefined,
        maxProxyCount: formData.maxProxyCount ? parseInt(formData.maxProxyCount) : undefined,
        allowedPortRange: formData.allowedPortRange || undefined,
        trafficQuotaGb: formData.trafficQuotaGb ? parseFloat(formData.trafficQuotaGb) : undefined,
        trafficResetCycle: formData.trafficResetCycle !== 'none' ? formData.trafficResetCycle : undefined,
        speedLimit: formData.speedLimit ? Math.round(parseFloat(formData.speedLimit) * 1024 * 1024) : undefined,
      });
      if (response.success && response.data) {
        showToast('节点创建成功', 'success');
        setCommandNode({ name: response.data.name, secret: response.data.secret, created: true });
        setShowCreateModal(false);
        resetForm();
        loadNodes();
      } else {
        showToast(response.message || '创建失败', 'error');
      }
    } catch (error) {
      console.error('创建节点失败:', error);
      showToast('创建失败', 'error');
    }
  };

  const handleEditNode = async () => {
    if (!editingNode) return;

    try {
      const response = await nodeService.updateNode(editingNode.id, {
        name: formData.name || undefined,
        url: formData.url || undefined,
        secret: formData.secret || undefined,
        region: formData.region,
        description: formData.description,
        tunnelAddr: formData.tunnelAddr || undefined,
        tunnelPort: formData.tunnelPort ? Number(formData.tunnelPort) : undefined,
        tunnelProtocol: formData.tunnelProtocol || undefined,
        nodeType: formData.nodeType || undefined,
        maxProxyCount: formData.maxProxyCount ? parseInt(formData.maxProxyCount) : null,
        allowedPortRange: formData.allowedPortRange || null,
        trafficQuotaGb: formData.trafficQuotaGb ? parseFloat(formData.trafficQuotaGb) : null,
        trafficResetCycle: formData.trafficResetCycle || 'none',
        speedLimit: formData.speedLimit ? Math.round(parseFloat(formData.speedLimit) * 1024 * 1024) : null,
      });
      if (response.success) {
        showToast('节点更新成功', 'success');
        resetForm();
        setEditingNode(null);
        loadNodes();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新节点失败:', error);
      showToast('更新失败', 'error');
    }
  };

  const handleDeleteNode = (node: Node) => {
    setConfirmDialog({
      open: true,
      title: '删除节点',
      message: `确定要删除节点 "${node.name}" 吗？`,
      onConfirm: async () => {
        try {
          const response = await nodeService.deleteNode(node.id);
          if (response.success) {
            showToast('节点已删除', 'success');
            loadNodes();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch (error) {
          console.error('删除节点失败:', error);
          showToast('删除失败', 'error');
        }
        setConfirmDialog(prev => ({ ...prev, open: false }));
      },
    });
  };

  const handleTestConnection = async (node: Node) => {
    setTestingId(node.id);
    try {
      const response = await nodeService.testConnection(node.id);
      if (response.success && response.data) {
        const online = response.data.online;
        showToast('节点「' + node.name + (online ? '」连接正常' : '」当前离线'), online ? 'success' : 'error');
        if (online !== node.isOnline) loadNodes();
      } else {
        showToast(response.message || '测试连接失败', 'error');
      }
    } catch (error) {
      console.error('测试连接失败:', error);
      showToast('测试连接失败', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleNodeUpdate = async (nodeId: number) => {
    setUpdatingNodeId(nodeId);
    try {
      const response = await nodeService.triggerUpdate(nodeId);
      if (response.success && response.data?.success) {
        showToast(`节点已更新到 v${response.data.newVersion}，正在重启...`, 'success');
        setTimeout(() => loadNodes(), 10000);
      } else {
        showToast(response.data?.error || response.message || '更新失败', 'error');
      }
    } catch {
      showToast('请求失败', 'error');
    } finally {
      setUpdatingNodeId(null);
    }
  };

  const handleNodeRestart = (nodeId: number) => {
    setConfirmDialog({
      open: true,
      title: '重启节点',
      message: '确定要重启该节点吗？重启期间节点将暂时不可用。',
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, open: false }));
        setRestartingNodeId(nodeId);
        try {
          const response = await nodeService.triggerRestart(nodeId);
          if (response.success) {
            showToast('重启指令已发送，节点正在重启...', 'success');
            setTimeout(() => loadNodes(), 5000);
          } else {
            showToast(response.message || '重启失败', 'error');
          }
        } catch {
          showToast('请求失败', 'error');
        } finally {
          setRestartingNodeId(null);
        }
      },
    });
  };

  const handleBatchUpdate = () => {
    const updatableCount = nodes.filter(n => n.isOnline && n.version).length;
    if (updatableCount === 0) {
      showToast('没有可更新的在线节点', 'error');
      return;
    }
    setConfirmDialog({
      open: true,
      title: '批量更新节点',
      message: `确定要更新所有在线节点 (${updatableCount} 个) ${latestVersion ? `到最新版本 v${latestVersion}` : '到最新版本'}吗？更新后节点将自动重启。`,
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, open: false }));
        setBatchUpdating(true);
        try {
          const response = await nodeService.batchUpdate();
          if (response.success && response.data?.results) {
            const results = response.data.results;
            const successCount = results.filter(r => r.success).length;
            const failCount = results.filter(r => !r.success).length;
            if (failCount === 0) {
              showToast(`全部 ${successCount} 个节点更新成功，正在重启...`, 'success');
            } else {
              const failNames = results.filter(r => !r.success).map(r => r.name || `#${r.id}`).join(', ');
              showToast(`${successCount} 个成功, ${failCount} 个失败 (${failNames})`, 'error');
            }
            setTimeout(() => loadNodes(), 10000);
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

  const openEditModal = (node: Node) => {
    setEditingNode(node);
    setFormData({
      name: node.name,
      url: node.url,
      secret: '',
      region: node.region || '',
      description: node.description || '',
      tunnelAddr: node.tunnelAddr || '',
      tunnelPort: String(node.tunnelPort || 7000),
      tunnelProtocol: node.tunnelProtocol || 'quic',
      nodeType: node.nodeType || 'shared',
      maxProxyCount: node.maxProxyCount != null ? String(node.maxProxyCount) : '',
      allowedPortRange: node.allowedPortRange || '',
      trafficQuotaGb: node.trafficQuotaGb != null ? String(node.trafficQuotaGb) : '',
      trafficResetCycle: node.trafficResetCycle || 'none',
      speedLimit: node.speedLimit != null ? String(node.speedLimit / 1024 / 1024) : '',
    });
  };

  const resetForm = () => {
    setFormData({ name: '', url: '', secret: '', region: '', description: '', tunnelAddr: '', tunnelPort: '7000', tunnelProtocol: 'quic', nodeType: 'shared', maxProxyCount: '', allowedPortRange: '', trafficQuotaGb: '', trafficResetCycle: 'none', speedLimit: '' });
  };

  const port = Number(formData.tunnelPort);
  const invalidPort = formData.tunnelPort !== '' && (!Number.isInteger(port) || port < 1 || port > 65535);
  const tunnelChanged = editingNode && (
    (formData.tunnelPort !== '' && port !== editingNode.tunnelPort) ||
    (formData.tunnelAddr && formData.tunnelAddr !== editingNode.tunnelAddr) ||
    formData.tunnelProtocol !== editingNode.tunnelProtocol
  );

  const tunnelFields = (
    <>
      <div className="border-t border-border pt-4 mt-4">
        <h3 className="text-sm font-semibold text-foreground mb-3">隧道连接配置</h3>
      </div>
      <div>
        <label htmlFor="nodes-tunnel-address" className="form-label">隧道地址</label>
        <input id="nodes-tunnel-address"
          type="text"
          value={formData.tunnelAddr}
          onChange={(e) => setFormData({ ...formData, tunnelAddr: e.target.value })}
          className="form-control"
          placeholder="客户端连接的公网地址，例如：1.2.3.4"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="nodes-tunnel-port" className="form-label">隧道端口</label>
          <input id="nodes-tunnel-port" min={1} max={65535} aria-invalid={invalidPort}
            type="number"
            value={formData.tunnelPort}
            onChange={(e) => setFormData({ ...formData, tunnelPort: e.target.value })}
            className="form-control"
            placeholder="7000"
          />
        </div>
        <div>
          <label htmlFor="nodes-tunnel-protocol" className="form-label">隧道协议</label>
          <select id="nodes-tunnel-protocol"
            value={formData.tunnelProtocol}
            onChange={(e) => setFormData({ ...formData, tunnelProtocol: e.target.value })}
            className="form-control"
          >
            <option value="quic">QUIC</option>
            <option value="kcp">KCP</option>
            <option value="tcp">TCP</option>
          </select>
        </div>
      </div>
    </>
  );

  const limitFields = (
    <>
      <div className="border-t border-border pt-4 mt-4">
        <h3 className="text-sm font-semibold text-foreground mb-3">节点限制配置</h3>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="nodes-max-proxies" className="form-label">最大隧道数</label>
          <input id="nodes-max-proxies"
            type="number"
            value={formData.maxProxyCount}
            onChange={(e) => setFormData({ ...formData, maxProxyCount: e.target.value })}
            className="form-control"
            placeholder="不限制"
            min="0"
          />
        </div>
        <div>
          <label htmlFor="nodes-speed-limit" className="form-label">速度限制 (MB/s)</label>
          <input id="nodes-speed-limit"
            type="number"
            value={formData.speedLimit}
            onChange={(e) => setFormData({ ...formData, speedLimit: e.target.value })}
            className="form-control"
            placeholder="不限制"
            min="0"
            step="0.1"
          />
        </div>
      </div>
      <div>
        <label htmlFor="nodes-port-range" className="form-label">允许端口范围</label>
        <input id="nodes-port-range"
          type="text"
          value={formData.allowedPortRange}
          onChange={(e) => setFormData({ ...formData, allowedPortRange: e.target.value })}
          className="form-control"
          placeholder="例如：1000-9999,20000-30000（留空不限制）"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="nodes-quota" className="form-label">流量配额 (GB)</label>
          <input id="nodes-quota"
            type="number"
            value={formData.trafficQuotaGb}
            onChange={(e) => setFormData({ ...formData, trafficQuotaGb: e.target.value })}
            className="form-control"
            placeholder="不限制"
            min="0"
            step="0.1"
          />
        </div>
        <div>
          <label htmlFor="nodes-reset-cycle" className="form-label">流量重置周期</label>
          <select id="nodes-reset-cycle"
            value={formData.trafficResetCycle}
            onChange={(e) => setFormData({ ...formData, trafficResetCycle: e.target.value })}
            className="form-control"
          >
            <option value="none">不重置</option>
            <option value="daily">每天</option>
            <option value="monthly">每月</option>
          </select>
        </div>
      </div>
    </>
  );

  const closeForm = () => {
    if (saving) return;
    setShowCreateModal(false);
    setEditingNode(null);
    resetForm();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="节点管理" description={isAdmin ? '查看节点连接状态，管理隧道和访问限制' : '查看共享节点和分配给你的独享节点'}>
        {isAdmin && nodes.some(node => node.isOnline && node.version) && (
          <BatchUpdateButton loading={batchUpdating} onClick={handleBatchUpdate} />
        )}
        {isAdmin && <Button onClick={() => setShowCreateModal(true)}><Plus className="size-4" />添加节点</Button>}
      </PageHeader>
      <ResourceTable rows={nodes} loading={loading} error={error} reload={loadNodes}
        columns={['节点', '连接状态', '公网 IP / 隧道地址', '协议', '版本', '创建时间', isAdmin ? '操作' : '可用范围']}
        placeholder="搜索名称、地区、IP 或端口" empty="暂无可用节点"
        statuses={['在线', '离线']} statusOf={node => node.isOnline ? '在线' : '离线'}
        searchFields={node => [node.name, node.description, node.region, node.publicIp, node.tunnelAddr, node.tunnelPort, node.tunnelProtocol, node.version, node.url]}>
        {node => {
          const busy = updatingNodeId === node.id ? '更新中…' : restartingNodeId === node.id ? '重启中…' : '';
          return (
            <TableRow key={node.id}>
              <TableCell>
                <div className="flex items-center gap-3">
                  <span className="resource-icon"><Server className="size-[18px]" /></span>
                  <div className="min-w-0">
                    <p className="font-semibold">{node.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[node.nodeType === 'dedicated' ? '独享' : '共享', node.region, node.description].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </div>
              </TableCell>
              <TableCell data-label="连接状态"><Connection online={node.isOnline} lastOnline={node.lastOnlineAt} /></TableCell>
              <TableCell data-label="公网 IP / 隧道地址" className="resource-wide">
                <div className="font-mono text-[13px]">{node.publicIp || '—'}</div>
                <div className="mt-1 font-mono text-xs text-muted-foreground">{node.tunnelAddr ? node.tunnelAddr + ':' + node.tunnelPort : node.url || '—'}</div>
              </TableCell>
              <TableCell data-label="协议"><span className="protocol">{node.tunnelProtocol || 'quic'}</span></TableCell>
              <TableCell data-label="版本"><Version value={node.version} latest={latestVersion} busy={busy} /></TableCell>
              <TableCell data-label="创建时间" className="resource-date">{formatDate(node.created_at)}</TableCell>
              {isAdmin ? (
                <TableCell className="resource-actions">
                  <DeviceActions name={node.name} online={node.isOnline} version={node.version} latest={latestVersion}
                    busy={!!busy || batchUpdating} onLogs={() => setLogsNode(node)} onCommand={() => setCommandNode(node)}
                    onRestart={() => handleNodeRestart(node.id)} onDelete={() => handleDeleteNode(node)}
                    onUpdate={() => setConfirmDialog({
                      open: true, title: '更新节点', message: '更新「' + node.name + '」后节点会自动重启，确定继续吗？',
                      onConfirm: () => handleNodeUpdate(node.id),
                    })}>
                    <Action icon={Pencil} onSelect={() => openEditModal(node)}>编辑节点</Action>
                    <Action icon={Activity} onSelect={() => handleTestConnection(node)} disabled={testingId === node.id}>
                      {testingId === node.id ? '测试中…' : '测试连接'}
                    </Action>
                  </DeviceActions>
                </TableCell>
              ) : (
                <TableCell data-label="可用范围">{node.nodeType === 'shared' ? '所有用户可用' : '已分配给你'}</TableCell>
              )}
            </TableRow>
          );
        }}
      </ResourceTable>

      {(showCreateModal || editingNode) && (
        <Modal icon={Server} title={editingNode ? '编辑节点' : '添加节点'} className="max-w-xl" onClose={closeForm}>
          <div className="space-y-4">
            <div>
              <label className="form-label" htmlFor="node-name">名称 *</label>
              <input id="node-name" className="form-control" value={formData.name} placeholder="例如 US-East-1"
                onChange={e => setFormData({ ...formData, name: e.target.value })} />
            </div>
            {editingNode && (
              <div>
                <label htmlFor="nodes-url" className="form-label">内部 API 地址</label>
                <input id="nodes-url"
                  type="text"
                  value={formData.url}
                  onChange={(e) => setFormData({ ...formData, url: e.target.value })}
                  className="form-control"
                />
              </div>
            )}
            <div>
              <label className="form-label" htmlFor="node-secret">节点密钥</label>
              <input id="node-secret" className="form-control" type="password" autoComplete="new-password" value={formData.secret}
                placeholder={editingNode ? '留空不修改' : '留空自动生成'} onChange={e => setFormData({ ...formData, secret: e.target.value })} />
            </div>
            <div>
              <label htmlFor="nodes-region" className="form-label">地区</label>
              <input id="nodes-region"
                type="text"
                value={formData.region}
                onChange={(e) => setFormData({ ...formData, region: e.target.value })}
                className="form-control"
                placeholder="例如：华东"
              />
            </div>
            <div>
              <label htmlFor="nodes-description" className="form-label">描述</label>
              <input id="nodes-description"
                type="text"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="form-control"
                placeholder="可选描述"
              />
            </div>
            <div>
              <label htmlFor="nodes-type" className="form-label">节点类型</label>
              <select id="nodes-type"
                value={formData.nodeType}
                onChange={(e) => setFormData({ ...formData, nodeType: e.target.value })}
                className="form-control"
              >
                <option value="shared">共享节点</option>
                <option value="dedicated">独享节点</option>
              </select>
              <p className="text-xs text-muted-foreground mt-1.5">共享节点可被多个用户使用，独享节点仅分配给特定用户</p>
            </div>
            {tunnelFields}
            {limitFields}
          </div>
          <div className="modal-actions">
            {invalidPort ? (
              <p role="alert" className="w-full text-[13px] text-destructive">隧道端口应为 1 到 65535 之间的整数。</p>
            ) : tunnelChanged && (
              <p role="status" className="w-full text-[13px] text-amber-800">
                隧道配置已更改，保存后连接可能短暂中断。请确认新端口已放行 {formData.tunnelProtocol === 'tcp' ? 'TCP' : 'UDP'}。
              </p>
            )}
            <Button variant="outline" disabled={saving} onClick={closeForm}>取消</Button>
            <Button disabled={saving || invalidPort} onClick={async () => {
              setSaving(true);
              try {
                if (editingNode) await handleEditNode();
                else await handleCreateNode();
              } finally {
                setSaving(false);
              }
            }}>{saving ? '提交中…' : editingNode ? '保存' : '创建'}</Button>
          </div>
        </Modal>
      )}
      {commandNode && <CommandDialog program="node" name={commandNode.name} token={commandNode.secret}
        created={commandNode.created} onClose={() => setCommandNode(null)} />}
      {logsNode && <LogDialog key={logsNode.id} source="node" target={logsNode} onClose={() => setLogsNode(null)} />}

      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        variant={confirmDialog.title === '删除节点' ? 'danger' : 'warning'}
        message={confirmDialog.message}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
}
