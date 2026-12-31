import { useState, Fragment } from 'react';
import { ArrowDownRight, ArrowLeftRight, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { proxyService, clientService, nodeService, userService } from '../lib/services';
import type { ApiResponse, Proxy, ProxyGroup, ProxyDisplayRow, User } from '../lib/types';
import { useToast } from '../contexts/ToastContext';
import { getStoredJson } from '../lib/api';
import ConfirmDialog from '../components/ConfirmDialog';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import { ResourceTable } from '@/components/ResourceTable';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { TableCell, TableRow } from '@/components/ui/table';
import { Status, Transfer } from '@/components/ResourceCells';

const domainProtocols = ['http', 'https'] as const;
const defaultEndpoints = {
  http: { remotePort: '80', localPort: '80', upstreamUrl: '' },
  https: { remotePort: '443', localPort: '443', upstreamUrl: '' },
};

function isSinglePort(value: string) {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;
}

async function fetchProxyData() {
  const authUser = getStoredJson<Partial<User>>('user', {});
  const [proxies, clients, nodes, quota] = await Promise.all([
    proxyService.getProxies(),
    clientService.getClients(),
    nodeService.getNodes(),
    !authUser.is_admin && authUser.id ? userService.getQuotaInfo(authUser.id).catch(() => null) : null,
  ]);
  if (!proxies.success || !clients.success || !nodes.success || !proxies.data || !clients.data || !nodes.data) {
    return { success: false, message: '加载代理、客户端或节点失败' };
  }
  return {
    success: true, message: '',
    data: { proxies: proxies.data, clients: clients.data, nodes: nodes.data, maxPortCount: quota?.data?.max_port_count ?? null },
  };
}

function proxyState(row: ProxyDisplayRow) {
  if (row.kind === 'standalone') return row.proxy.enabled ? '启用' : '禁用';
  if (row.group.enabled) return '启用';
  return row.group.proxies.some(proxy => proxy.enabled) ? '部分启用' : '禁用';
}

export default function Proxies() {
  const { showToast } = useToast();
  const { data, loading, error, reload: loadData } = useResource(fetchProxyData);
  const { proxies = [], clients = [], nodes = [], maxPortCount = null } = data || {};
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingProxy, setEditingProxy] = useState<Proxy | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{ open: boolean; title: string; message: string; onConfirm: () => void }>({ open: false, title: '', message: '', onConfirm: () => {} });
  const [nodeSearchQuery, setNodeSearchQuery] = useState('');
  const [nodeTypeFilter, setNodeTypeFilter] = useState<'all' | 'shared' | 'dedicated'>('all');
  const [nodeStatusFilter, setNodeStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const [clientStatusFilter, setClientStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [formData, setFormData] = useState({
    targetMode: 'client',
    upstreamUrl: '',
    client_id: '',
    node_id: '',
    name: '',
    type: 'tcp',
    domain: '',
    localIP: '127.0.0.1',
    localPort: '',
    remotePort: '',
    enabled: true,
  });
  const [endpoints, setEndpoints] = useState(defaultEndpoints);
  const [creating, setCreating] = useState(false);
  const dualProtocol = formData.type === 'http-https';
  const isDirect = formData.targetMode === 'direct';
  const isDomain = dualProtocol || formData.type === 'http' || formData.type === 'https';
  const availablePorts = maxPortCount === null ? null : Math.max(0, maxPortCount - proxies.length);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupPorts, setEditingGroupPorts] = useState<{ id: number; remotePort: string; localPort: string }[]>([]);
  const [originalGroupPortIds, setOriginalGroupPortIds] = useState<Set<number>>(new Set());
  const [nextTempPortId, setNextTempPortId] = useState<number>(-1);

  const resetForm = () => {
    setNodeSearchQuery('');
    setClientSearchQuery('');
    setNodeTypeFilter('all');
    setNodeStatusFilter('all');
    setClientStatusFilter('all');
    setEndpoints(defaultEndpoints);
    setFormData({
      targetMode: 'client',
      upstreamUrl: '',
      client_id: '',
      node_id: '',
      name: '',
      type: 'tcp',
      domain: '',
      localIP: '127.0.0.1',
      localPort: '',
      remotePort: '',
      enabled: true,
    });
    setEditingProxy(null);
    setEditingGroupId(null);
    setEditingGroupPorts([]);
    setOriginalGroupPortIds(new Set());
    setNextTempPortId(-1);
  };

  const handleProxyTypeChange = (type: string) => {
    const { type: previous, remotePort, localPort, upstreamUrl } = formData;
    // 新建时分别保留两种协议的配置，切换类型时只更新当前可见的字段。
    if (!editingProxy && (previous === 'http' || previous === 'https')) {
      setEndpoints({
        ...endpoints,
        [previous]: { ...endpoints[previous], remotePort, ...(isDirect ? { upstreamUrl } : { localPort }) },
      });
    }
    if (type === 'http' || type === 'https') {
      const port = defaultEndpoints[type].remotePort;
      const settings = editingProxy
        ? { remotePort: port, localPort: localPort || port }
        : endpoints[type];
      setFormData({ ...formData, type, ...settings });
    } else {
      setFormData({ ...formData, type });
    }
  };

  const submitCreate = async (request: () => Promise<ApiResponse<unknown>>, message: string) => {
    setCreating(true);
    try {
      const response = await request();
      if (response.success) {
        showToast(message, 'success');
        resetForm();
        setShowCreateModal(false);
        loadData();
      } else {
        showToast(response.message || '创建失败', 'error');
      }
    } catch {
      showToast('创建失败，请检查节点状态和代理配置', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateProxy = async () => {
    if (creating) return;
    const name = formData.name.trim();
    const domain = formData.domain.trim();
    const nodeId = Number(formData.node_id);
    if (!name || !nodeId || (isDomain && !domain) || (!isDirect && (!formData.client_id || !formData.localIP.trim()))) {
      showToast('请填写所有必填字段', 'error');
      return;
    }

    const client = { client_id: formData.client_id, localIP: formData.localIP.trim() };
    if (dualProtocol) {
      const { http, https } = endpoints;
      for (const protocol of domainProtocols) {
        const endpoint = endpoints[protocol];
        if (!isSinglePort(endpoint.remotePort) || (!isDirect && !isSinglePort(endpoint.localPort))) {
          showToast(`${protocol.toUpperCase()} 的端口必须是 1 到 65535 之间的整数`, 'error');
          return;
        }
        if (isDirect && !endpoint.upstreamUrl.trim()) {
          showToast(`请填写 ${protocol.toUpperCase()} 目标地址`, 'error');
          return;
        }
      }
      if (Number(http.remotePort) === Number(https.remotePort)) {
        showToast('HTTP 和 HTTPS 需要不同的节点端口', 'error');
        return;
      }
      if (isDirect && !/^https:\/\//i.test(https.upstreamUrl.trim())) {
        showToast('HTTPS 透传目标必须使用 https://', 'error');
        return;
      }
      if (availablePorts !== null && availablePorts < 2) {
        showToast(`端口配额不足，需要 2 个端口，剩余 ${availablePorts} 个`, 'error');
        return;
      }

      const endpoint = ({ remotePort, localPort, upstreamUrl }: typeof http) => ({
        remotePort: Number(remotePort),
        ...(isDirect ? { upstreamUrl: upstreamUrl.trim() } : { localPort: Number(localPort) }),
      });
      return submitCreate(() => proxyService.createHttpHttpsProxies({
        name, domain, nodeId, ...(isDirect ? {} : client),
        http: endpoint(http), https: endpoint(https),
      }), '已创建 HTTP 和 HTTPS 两条代理');
    }

    const { ports, error } = parsePortString(formData.remotePort);
    if (error || ports.length === 0) {
      showToast(error || '请输入有效的节点端口', 'error');
      return;
    }
    if (availablePorts !== null && ports.length > availablePorts) {
      showToast(`端口配额不足，需要 ${ports.length} 个端口，剩余 ${availablePorts} 个`, 'error');
      return;
    }

    const base = { name, type: formData.type, nodeId };
    if (isDirect) {
      const upstreamUrl = formData.upstreamUrl.trim();
      if (!upstreamUrl || ports.length !== 1) {
        showToast('请填写目标地址和一个有效的节点端口', 'error');
        return;
      }
      return submitCreate(() => proxyService.createProxy({
        ...base, domain, upstreamUrl, remotePort: ports[0],
      }), '公网直连代理已创建');
    }

    const { ports: localPorts, error: localError } = parsePortString(formData.localPort);
    if (localError || localPorts.length === 0) {
      showToast(localError || '请输入有效的本地端口', 'error');
      return;
    }
    if (isDomain) {
      if (ports.length !== 1 || localPorts.length !== 1) {
        showToast('域名代理需要一个节点端口和一个本地端口', 'error');
        return;
      }
      return submitCreate(() => proxyService.createProxy({
        ...base, ...client, domain, localPort: localPorts[0], remotePort: ports[0],
      }), '成功创建 1 个代理');
    }

    if (localPorts.length !== 1 && localPorts.length !== ports.length) {
      showToast(
        `本地端口数量（${localPorts.length}）与节点端口数量（${ports.length}）不匹配，请填写单个端口或与节点端口数量一致的范围`,
        'error'
      );
      return;
    }
    return submitCreate(() => proxyService.batchCreateProxies({
      ...base, ...client, localPorts, remotePorts: ports,
    }), `成功创建 ${ports.length} 个代理`);
  };

  const handleUpdateProxy = async () => {
    if (!editingProxy) return;
    const isGroupedProxy = Boolean(editingProxy.groupId);

    try {
      const response = await proxyService.updateProxy(editingProxy.id, {
        name: formData.name || undefined,
        type: formData.type || undefined,
        client_id: !isGroupedProxy && formData.targetMode === 'client' ? formData.client_id || null : undefined,
        nodeId: isGroupedProxy ? undefined : formData.node_id ? parseInt(formData.node_id) : null,
        upstreamUrl: formData.targetMode === 'direct' ? formData.upstreamUrl.trim() : undefined,
        domain: ['http', 'https'].includes(formData.type) ? formData.domain.trim() : '',
        localIP: formData.localIP || undefined,
        localPort: formData.localPort ? parseInt(formData.localPort) : undefined,
        remotePort: formData.remotePort ? parseInt(formData.remotePort) : undefined,
        enabled: formData.enabled,
      });
      if (response.success) {
        showToast('代理更新成功', 'success');
        resetForm();
        setEditingProxy(null);
        setShowCreateModal(false);
        loadData();
      } else {
        showToast(response.message || '更新失败', 'error');
      }
    } catch (error) {
      console.error('更新代理失败:', error);
      showToast('更新失败', 'error');
    }
  };

  const handleEdit = (proxy: Proxy) => {
    setEditingProxy(proxy);
    setFormData({
      targetMode: proxy.upstreamUrl ? 'direct' : 'client',
      upstreamUrl: proxy.upstreamUrl || '',
      client_id: proxy.client_id || '',
      node_id: proxy.nodeId ? proxy.nodeId.toString() : '',
      name: proxy.name,
      type: proxy.type,
      domain: proxy.domain || '',
      localIP: proxy.localIP,
      localPort: proxy.localPort.toString(),
      remotePort: proxy.remotePort.toString(),
      enabled: proxy.enabled,
    });
    setShowCreateModal(true);
  };

  const handleDelete = (id: number) => {
    setConfirmDialog({
      open: true,
      title: '删除代理',
      message: '确定要删除这个代理吗？',
      onConfirm: async () => {
        try {
          const response = await proxyService.deleteProxy(id);
          if (response.success) {
            showToast('代理删除成功', 'success');
            loadData();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch (error) {
          console.error('删除代理失败:', error);
          showToast('删除失败', 'error');
        }
      },
    });
  };

  const handleToggleEnabled = async (proxy: Proxy) => {
    try {
      const response = await proxyService.updateProxy(proxy.id, {
        enabled: !proxy.enabled,
      });
      if (response.success) {
        showToast(`代理已${proxy.enabled ? '禁用' : '启用'}`, 'success');
        loadData();
      } else {
        showToast(response.message || '操作失败', 'error');
      }
    } catch (error) {
      console.error('切换状态失败:', error);
      showToast('操作失败', 'error');
    }
  };

  const clientNames = new Map(clients.map(client => [String(client.id), client.name]));
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const getClientName = (id: string | null) => id ? clientNames.get(id) || id : '公网直连';
  const getNodeName = (id: number | null) => id ? nodeById.get(id)?.name || String(id) : '—';
  const getNodeIp = (id: number | null) => {
    const node = id && nodeById.get(id);
    return node ? node.tunnelAddr || node.publicIp : null;
  };

  // 解析端口字符串，支持范围和逗号分隔
  // 格式: "8000-8010" 或 "8000,8001,8002" 或 "8000-8002,8005,8010-8012"
  const parsePortString = (portStr: string): { ports: number[]; error: string } => {
    if (!portStr.trim()) {
      return { ports: [], error: '' };
    }

    const ports: number[] = [];
    const parts = portStr.split(',');

    try {
      for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;

        if (trimmed.includes('-')) {
          // 范围格式: "8000-8010"
          const rangeParts = trimmed.split('-');
          if (rangeParts.length !== 2) {
            return { ports: [], error: `无效的端口范围格式: ${trimmed}` };
          }

          const start = parseInt(rangeParts[0].trim());
          const end = parseInt(rangeParts[1].trim());

          if (isNaN(start) || isNaN(end)) {
            return { ports: [], error: `无效的端口号: ${trimmed}` };
          }

          if (start < 1 || start > 65535 || end < 1 || end > 65535) {
            return { ports: [], error: `端口号必须在 1-65535 之间: ${trimmed}` };
          }

          if (start > end) {
            return { ports: [], error: `起始端口不能大于结束端口: ${trimmed}` };
          }

          // 限制范围大小，避免生成过多端口
          if (end - start > 1000) {
            return { ports: [], error: `端口范围过大（最多1000个）: ${trimmed}` };
          }

          for (let port = start; port <= end; port++) {
            ports.push(port);
          }
        } else {
          // 单个端口: "8000"
          const port = parseInt(trimmed);
          if (isNaN(port)) {
            return { ports: [], error: `无效的端口号: ${trimmed}` };
          }

          if (port < 1 || port > 65535) {
            return { ports: [], error: `端口号必须在 1-65535 之间: ${trimmed}` };
          }

          ports.push(port);
        }
      }

      // 去重
      const uniquePorts = Array.from(new Set(ports)).sort((a, b) => a - b);
      return { ports: uniquePorts, error: '' };
    } catch {
      return { ports: [], error: '端口解析失败' };
    }
  };

  const { ports: parsedPorts, error: portParseError } = formData.remotePort
    ? parsePortString(formData.remotePort) : { ports: [], error: '' };

  // 筛选节点
  const getFilteredNodes = () => {
    return nodes.filter((node) => {
      // 搜索过滤
      if (nodeSearchQuery) {
        const query = nodeSearchQuery.toLowerCase();
        const matchName = node.name.toLowerCase().includes(query);
        const matchRegion = node.region?.toLowerCase().includes(query);
        if (!matchName && !matchRegion) return false;
      }

      // 类型过滤
      if (nodeTypeFilter !== 'all') {
        if (nodeTypeFilter === 'shared' && node.nodeType !== 'shared') return false;
        if (nodeTypeFilter === 'dedicated' && node.nodeType !== 'dedicated') return false;
      }

      // 状态过滤
      if (nodeStatusFilter !== 'all') {
        if (nodeStatusFilter === 'online' && !node.isOnline) return false;
        if (nodeStatusFilter === 'offline' && node.isOnline) return false;
      }

      return true;
    }).sort((a, b) => {
      // 在线节点排在前面
      if (a.isOnline && !b.isOnline) return -1;
      if (!a.isOnline && b.isOnline) return 1;
      return 0;
    });
  };

  // 筛选客户端
  const getFilteredClients = () => {
    return clients.filter((client) => {
      // 搜索过滤
      if (clientSearchQuery) {
        const query = clientSearchQuery.toLowerCase();
        const matchName = client.name.toLowerCase().includes(query);
        const matchId = client.id.toString().includes(query);
        if (!matchName && !matchId) return false;
      }

      // 状态过滤
      if (clientStatusFilter !== 'all') {
        if (clientStatusFilter === 'online' && !client.is_online) return false;
        if (clientStatusFilter === 'offline' && client.is_online) return false;
      }

      return true;
    });
  };

  // 将代理列表按 group_id 分组为显示行
  const getDisplayRows = (): ProxyDisplayRow[] => {
    const groups = new Map<string, Proxy[]>();
    const standalone: Proxy[] = [];

    for (const proxy of proxies) {
      if (proxy.groupId) {
        if (!groups.has(proxy.groupId)) {
          groups.set(proxy.groupId, []);
        }
        groups.get(proxy.groupId)!.push(proxy);
      } else {
        standalone.push(proxy);
      }
    }

    const rows: ProxyDisplayRow[] = [];

    for (const [groupId, groupProxies] of groups) {
      if (groupProxies.length === 1) {
        rows.push({ kind: 'standalone', proxy: groupProxies[0] });
      } else {
        const sorted = groupProxies.sort((a, b) => a.remotePort - b.remotePort);
        const first = sorted[0];
        const baseName = first.name.replace(/-\d+$/, '');
        rows.push({
          kind: 'group',
          group: {
            groupId,
            name: baseName,
            proxies: sorted,
            client_id: first.client_id || '',
            nodeId: first.nodeId,
            type: first.type,
            localIP: first.localIP,
            enabled: sorted.every(p => p.enabled),
            totalBytesSent: sorted.reduce((sum, p) => sum + p.totalBytesSent, 0),
            totalBytesReceived: sorted.reduce((sum, p) => sum + p.totalBytesReceived, 0),
          },
        });
      }
    }

    for (const proxy of standalone) {
      rows.push({ kind: 'standalone', proxy });
    }

    return rows;
  };

  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const handleDeleteGroup = (groupId: string, proxyCount: number) => {
    setConfirmDialog({
      open: true,
      title: '删除代理组',
      message: `确定要删除这个代理组（共 ${proxyCount} 个代理）吗？`,
      onConfirm: async () => {
        try {
          const response = await proxyService.deleteProxyGroup(groupId);
          if (response.success) {
            showToast('代理组删除成功', 'success');
            loadData();
          } else {
            showToast(response.message || '删除失败', 'error');
          }
        } catch {
          showToast('删除失败', 'error');
        }
      },
    });
  };

  const handleToggleGroupEnabled = async (groupId: string, currentlyEnabled: boolean) => {
    try {
      const response = await proxyService.toggleProxyGroup(groupId, !currentlyEnabled);
      if (response.success) {
        showToast(`代理组已${currentlyEnabled ? '禁用' : '启用'}`, 'success');
        loadData();
      } else {
        showToast(response.message || '操作失败', 'error');
      }
    } catch {
      showToast('操作失败', 'error');
    }
  };

  const handleEditGroup = (group: ProxyGroup) => {
    setEditingGroupId(group.groupId);
    setEditingProxy(null);
    setFormData({
      targetMode: 'client',
      upstreamUrl: '',
      client_id: group.client_id,
      node_id: group.nodeId ? group.nodeId.toString() : '',
      name: group.name,
      type: group.type,
      domain: '',
      localIP: group.localIP,
      localPort: '',
      remotePort: '',
      enabled: group.enabled,
    });
    const sorted = group.proxies.slice().sort((a, b) => a.remotePort - b.remotePort);
    setEditingGroupPorts(
      sorted.map(p => ({ id: p.id, remotePort: p.remotePort.toString(), localPort: p.localPort.toString() }))
    );
    setOriginalGroupPortIds(new Set(sorted.map(p => p.id)));
    setNextTempPortId(-1);
    setShowCreateModal(true);
  };

  const handleAddGroupPort = () => {
    // 用最后一行的 localPort 作为默认（或 80）
    const last = editingGroupPorts[editingGroupPorts.length - 1];
    const defaultLocal = last ? last.localPort : '80';
    setEditingGroupPorts([
      ...editingGroupPorts,
      { id: nextTempPortId, remotePort: '', localPort: defaultLocal },
    ]);
    setNextTempPortId(nextTempPortId - 1);
  };

  const handleRemoveGroupPort = (idx: number) => {
    if (editingGroupPorts.length <= 1) {
      showToast('代理组至少需要保留一个端口', 'error');
      return;
    }
    const next = editingGroupPorts.slice();
    next.splice(idx, 1);
    setEditingGroupPorts(next);
  };

  const handleUpdateGroup = async () => {
    if (!editingGroupId) return;

    // 校验所有端口
    for (const item of editingGroupPorts) {
      const rp = parseInt(item.remotePort);
      const lp = parseInt(item.localPort);
      if (isNaN(rp) || rp < 1 || rp > 65535) {
        showToast(`无效的节点端口: ${item.remotePort || '(空)'}`, 'error');
        return;
      }
      if (isNaN(lp) || lp < 1 || lp > 65535) {
        showToast(`无效的本地端口: ${item.localPort || '(空)'}`, 'error');
        return;
      }
    }

    // 检查组内节点端口重复
    const remotePorts = editingGroupPorts.map(p => parseInt(p.remotePort));
    const dup = remotePorts.find((p, i) => remotePorts.indexOf(p) !== i);
    if (dup !== undefined) {
      showToast(`组内节点端口 ${dup} 重复`, 'error');
      return;
    }

    try {
      // 1. 更新组共享属性
      const response = await proxyService.updateProxyGroup(editingGroupId, {
        name: formData.name || undefined,
        type: formData.type || undefined,
        localIP: formData.localIP || undefined,
      });
      if (!response.success) {
        showToast(response.message || '更新失败', 'error');
        return;
      }

      // 2. 计算 diff
      const currentIds = new Set(editingGroupPorts.filter(p => p.id > 0).map(p => p.id));
      const toDelete = Array.from(originalGroupPortIds).filter(id => !currentIds.has(id));
      const toUpdate = editingGroupPorts.filter(p => p.id > 0);
      const toAdd = editingGroupPorts.filter(p => p.id < 0);

      // 3. 删除移除的端口（先删，避免端口冲突）
      for (const id of toDelete) {
        const r = await proxyService.deleteProxy(id);
        if (!r.success) {
          showToast(r.message || `删除端口失败 (id=${id})`, 'error');
          return;
        }
      }

      // 4. 更新现有端口
      for (const item of toUpdate) {
        const remotePort = parseInt(item.remotePort);
        const localPort = parseInt(item.localPort);
        const r = await proxyService.updateProxy(item.id, { remotePort, localPort });
        if (!r.success) {
          showToast(r.message || `更新端口失败 (id=${item.id})`, 'error');
          return;
        }
      }

      // 5. 追加新端口
      if (toAdd.length > 0) {
        const r = await proxyService.addPortsToProxyGroup(editingGroupId, {
          remotePorts: toAdd.map(p => parseInt(p.remotePort)),
          localPorts: toAdd.map(p => parseInt(p.localPort)),
        });
        if (!r.success) {
          showToast(r.message || '追加端口失败', 'error');
          return;
        }
      }

      showToast('代理组更新成功', 'success');
      resetForm();
      setEditingGroupId(null);
      setEditingGroupPorts([]);
      setOriginalGroupPortIds(new Set());
      setShowCreateModal(false);
      loadData();
    } catch {
      showToast('更新失败', 'error');
    }
  };

  function summarizePorts(ports: number[]) {
    if (ports.length <= 3) return ports.join(', ');
    const last = ports[ports.length - 1];
    if (last - ports[0] === ports.length - 1) return ports[0] + '–' + last;
    return ports.slice(0, 3).join(', ') + ' 等 ' + ports.length + ' 个端口';
  }

  const formatPortRange = (items: Proxy[]) => {
    const ports = items.map(item => item.remotePort).sort((a, b) => a - b);
    return ':' + summarizePorts(ports);
  };

  const formatLocalPortRange = (items: Proxy[]) => {
    const localPorts = [...new Set(items.map(item => item.localPort))].sort((a, b) => a - b);
    return items[0].localIP + ':' + summarizePorts(localPorts);
  };

  const closeForm = () => {
    if (creating) return;
    setShowCreateModal(false);
    resetForm();
  };

  const rows = getDisplayRows();
  const statuses = ['启用', '禁用'];
  if (rows.some(row => proxyState(row) === '部分启用')) statuses.push('部分启用');

  const renderRow = (row: ProxyDisplayRow, child = false) => {
    const group = row.kind === 'group' ? row.group : null;
    const item = row.kind === 'group' ? row.group : row.proxy;
    const expanded = group && expandedGroups.has(group.groupId);
    const ip = getNodeIp(item.nodeId);
    const entry = row.kind === 'standalone'
      ? (row.proxy.domain || ip || '') + ':' + row.proxy.remotePort
      : (ip || '') + formatPortRange(row.group.proxies);
    const destination = row.kind === 'standalone'
      ? row.proxy.upstreamUrl || row.proxy.localIP + ':' + row.proxy.localPort
      : formatLocalPortRange(row.group.proxies);
    const toggle = group ? () => toggleGroupExpand(group.groupId) : undefined;
    const state = proxyState(row);
    return (
      <TableRow className={child ? 'bg-muted/40' : group ? 'cursor-pointer' : undefined} onClick={toggle}>
        <TableCell>
          <div className="flex items-center gap-2">
            {group && (
              <button type="button" aria-expanded={!!expanded} aria-label={(expanded ? '收起' : '展开') + group.name}
                className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-accent"
                onClick={event => { event.stopPropagation(); toggle?.(); }}>
                <ChevronRight className={expanded ? 'size-4 rotate-90' : 'size-4'} />
              </button>
            )}
            {child && <ArrowDownRight className="ml-2 size-4 shrink-0 text-muted-foreground" />}
            <div className="min-w-0">
              <p className={child ? 'text-[13px]' : 'font-semibold'}>{item.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {getClientName(item.client_id)}{group && ' · ' + group.proxies.length + ' 个端口'}
              </p>
            </div>
          </div>
        </TableCell>
        <TableCell data-label="节点">
          {getNodeName(item.nodeId)}
          {ip && <p className="mt-1 font-mono text-xs text-muted-foreground">{ip}</p>}
        </TableCell>
        <TableCell data-label="协议"><span className="protocol">{item.type || 'tcp'}</span></TableCell>
        <TableCell data-label="入口 / 目标" className="resource-wide max-w-72 font-mono text-[13px]">
          <p className="font-medium text-primary">{entry}</p>
          <div className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
            <ArrowDownRight className="size-3.5 shrink-0" /><span className="min-w-0">{destination}</span>
          </div>
        </TableCell>
        <TableCell data-label="状态"><Status active={item.enabled}>{state}</Status></TableCell>
        <TableCell data-label="流量"><Transfer sent={item.totalBytesSent} received={item.totalBytesReceived} /></TableCell>
        <TableCell className="resource-actions" onClick={event => event.stopPropagation()}>
          <div className="flex items-center justify-end">
            <Button variant="ghost" size="sm" className="px-2 text-primary"
              onClick={() => row.kind === 'group' ? handleEditGroup(row.group) : handleEdit(row.proxy)}>编辑</Button>
            {!child && (
              <Button variant="ghost" size="sm" className="px-2"
                onClick={() => row.kind === 'group' ? handleToggleGroupEnabled(row.group.groupId, row.group.enabled) : handleToggleEnabled(row.proxy)}>
                {item.enabled ? '禁用' : '启用'}
              </Button>
            )}
            <Button size="icon" variant="ghost" aria-label={'删除' + item.name} title="删除"
              className="size-8 text-muted-foreground hover:bg-rose-50 hover:text-destructive"
              onClick={() => row.kind === 'group' ? handleDeleteGroup(row.group.groupId, row.group.proxies.length) : handleDelete(row.proxy.id)}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader title="代理管理" description="管理域名、端口映射及代理组">
        <Button onClick={() => { resetForm(); setShowCreateModal(true); }}><Plus className="size-4" />新建代理</Button>
      </PageHeader>
      <ResourceTable rows={rows} loading={loading} error={error} reload={loadData}
        columns={['代理 / 客户端', '节点', '协议', '入口 / 目标', '状态', '流量', '操作']}
        placeholder="搜索名称、域名、IP 或端口" empty="暂无代理规则" statuses={statuses} statusOf={proxyState}
        searchFields={row => {
          const members = row.kind === 'group' ? row.group.proxies : [row.proxy];
          return members.flatMap(proxy => [proxy.name, proxy.type, getClientName(proxy.client_id), getNodeName(proxy.nodeId),
            getNodeIp(proxy.nodeId), proxy.domain, proxy.remotePort, proxy.localIP, proxy.localPort, proxy.upstreamUrl]);
        }}>
        {row => (
          <Fragment key={row.kind === 'group' ? 'group-' + row.group.groupId : row.proxy.id}>
            {renderRow(row)}
            {row.kind === 'group' && expandedGroups.has(row.group.groupId) && row.group.proxies.map(proxy => (
              <Fragment key={proxy.id}>{renderRow({ kind: 'standalone', proxy }, true)}</Fragment>
            ))}
          </Fragment>
        )}
      </ResourceTable>

      {showCreateModal && (
        <Modal icon={ArrowLeftRight} className="max-w-2xl" onClose={closeForm}
          title={editingGroupId ? '编辑代理组' : editingProxy ? '编辑代理' : '新建代理'}
          description={editingGroupId ? '修改代理组共享配置' : editingProxy ? editingProxy.name : '配置域名或端口映射规则'}>
          <fieldset disabled={creating} className="min-w-0 space-y-4">
            {!editingGroupId && (
              <div>
                <label htmlFor="proxy-mode" className="block text-sm font-semibold text-foreground mb-3">目标连接方式</label>
                <select id="proxy-mode" value={formData.targetMode} disabled={!!editingProxy}
                  onChange={(e) => setFormData({ ...formData, targetMode: e.target.value,
                    type: dualProtocol ? 'http-https' : e.target.value === 'direct' ? 'http' : 'tcp',
                    domain: dualProtocol ? formData.domain : '',
                    remotePort: e.target.value === 'direct' ? '80' : '', upstreamUrl: '' })}
                  className="w-full px-4 py-3 border border-border rounded-xl bg-muted/50 disabled:opacity-60">
                  <option value="client">内网 Client 隧道</option>
                  <option value="direct">公网直连（无需 Client）</option>
                </select>
                {isDirect && <p className="text-xs text-muted-foreground mt-2">节点直接连接目标服务，无需创建或安装 Client。</p>}
              </div>
            )}
            {/* 客户端选择 */}
            {formData.targetMode === 'client' && <div>
              <label className="block text-sm font-semibold text-foreground mb-3">选择客户端 *</label>
              {editingGroupId || editingProxy?.groupId ? (
                <div className="px-4 py-3 bg-muted rounded-xl text-muted-foreground text-sm">
                  {getClientName(formData.client_id)} (编辑时不可更改)
                </div>
              ) : (
                <>
                  {/* 搜索和筛选 */}
                  {clients.length > 3 && (
                    <div className="mb-3 space-y-2">
                      {/* 搜索框 */}
                      <div className="relative">
                        <input
                          type="text"
                          aria-label="搜索客户端" value={clientSearchQuery}
                          onChange={(e) => setClientSearchQuery(e.target.value)}
                          placeholder="搜索客户端名称或ID..."
                          className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent text-sm"
                        />
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                        </svg>
                      </div>

                      {/* 状态筛选器 */}
                      <select
                        aria-label="客户端在线状态" value={clientStatusFilter}
                        onChange={(e) => setClientStatusFilter(e.target.value as 'all' | 'online' | 'offline')}
                        className="w-full px-3 py-1.5 border border-border rounded-lg text-xs focus:ring-2 focus:ring-primary focus:border-transparent"
                      >
                        <option value="all">全部状态</option>
                        <option value="online">仅在线</option>
                        <option value="offline">仅离线</option>
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-1">
                    {clients.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground text-sm">
                        暂无可用客户端，请先创建客户端
                      </div>
                    ) : getFilteredClients().length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground text-sm">
                        没有符合条件的客户端
                      </div>
                    ) : (
                      getFilteredClients().map((client) => (
                      <button
                        key={client.id}
                        type="button"
                        onClick={() => setFormData({ ...formData, client_id: client.id.toString() })}
                        className={`relative flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left ${
                          formData.client_id === client.id.toString()
                            ? 'border-primary bg-muted shadow-sm'
                            : 'border-border hover:border-primary/50 hover:bg-accent'
                        }`}
                      >
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-primary-foreground font-semibold text-sm shadow-sm ${
                          formData.client_id === client.id.toString()
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted-foreground'
                        }`}>
                          {client.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground text-sm truncate">{client.name}</span>
                            {client.is_online && (
                              <span className="flex items-center gap-1 px-1.5 py-0.5 bg-green-100 text-green-700 text-xs font-medium rounded">
                                <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
                                在线
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">ID: {client.id}</p>
                        </div>
                        {formData.client_id === client.id.toString() && (
                          <div className="flex-shrink-0">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-5 h-5 text-primary">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                          </div>
                        )}
                      </button>
                    ))
                  )}
                </div>
                </>
              )}
            </div>}

            {/* 节点选择 */}
            <div>
              <label className="block text-sm font-semibold text-foreground mb-3">选择节点 *</label>
              {editingGroupId || editingProxy?.groupId ? (
                <div className="px-4 py-3 bg-muted rounded-xl text-muted-foreground text-sm">
                  {getNodeName(formData.node_id ? parseInt(formData.node_id) : null)} (代理组编辑时不可更改)
                </div>
              ) : (
                <>
                  {/* 搜索和筛选 */}
                  {nodes.length > 3 && (
                    <div className="mb-3 space-y-2">
                      {/* 搜索框 */}
                      <div className="relative">
                        <input
                          type="text"
                          aria-label="搜索节点" value={nodeSearchQuery}
                          onChange={(e) => setNodeSearchQuery(e.target.value)}
                          placeholder="搜索节点名称或地区..."
                          className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent text-sm"
                        />
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                        </svg>
                      </div>

                      {/* 筛选器 */}
                      <div className="flex gap-2">
                        <select
                          aria-label="节点类型" value={nodeTypeFilter}
                          onChange={(e) => setNodeTypeFilter(e.target.value as 'all' | 'shared' | 'dedicated')}
                          className="flex-1 px-3 py-1.5 border border-border rounded-lg text-xs focus:ring-2 focus:ring-primary focus:border-transparent"
                        >
                          <option value="all">全部类型</option>
                          <option value="shared">共享节点</option>
                          <option value="dedicated">独享节点</option>
                        </select>
                        <select
                          aria-label="节点在线状态" value={nodeStatusFilter}
                          onChange={(e) => setNodeStatusFilter(e.target.value as 'all' | 'online' | 'offline')}
                          className="flex-1 px-3 py-1.5 border border-border rounded-lg text-xs focus:ring-2 focus:ring-primary focus:border-transparent"
                        >
                          <option value="all">全部状态</option>
                          <option value="online">仅在线</option>
                          <option value="offline">仅离线</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-1">
                    {nodes.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground text-sm">
                        暂无可用节点
                      </div>
                    ) : getFilteredNodes().length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground text-sm">
                        没有符合条件的节点
                      </div>
                    ) : (
                      getFilteredNodes().map((node) => (
                        <button
                          key={node.id}
                          type="button"
                          disabled={!node.isOnline}
                          onClick={() => node.isOnline && setFormData({ ...formData, node_id: node.id.toString() })}
                          className={`relative flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left ${
                            !node.isOnline
                              ? 'border-border bg-muted/50 opacity-50 cursor-not-allowed'
                              : formData.node_id === node.id.toString()
                                ? 'border-primary bg-muted shadow-sm'
                                : 'border-border hover:border-primary/50 hover:bg-accent'
                          }`}
                        >
                          <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-primary-foreground font-semibold text-sm shadow-sm ${
                            !node.isOnline
                              ? 'bg-muted-foreground/50'
                              : formData.node_id === node.id.toString()
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted-foreground'
                          }`}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 14.25h13.5m-13.5 0a3 3 0 01-3-3m3 3a3 3 0 100 6h13.5a3 3 0 100-6m-16.5-3a3 3 0 013-3h13.5a3 3 0 013 3m-19.5 0a4.5 4.5 0 01.9-2.7L5.737 5.1a3.375 3.375 0 012.7-1.35h7.126c1.062 0 2.062.5 2.7 1.35l2.587 3.45a4.5 4.5 0 01.9 2.7m0 0a3 3 0 01-3 3m0 3h.008v.008h-.008v-.008zm0-6h.008v.008h-.008v-.008zm-3 6h.008v.008h-.008v-.008zm0-6h.008v.008h-.008v-.008z" />
                            </svg>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-foreground text-sm truncate">{node.name}</span>
                              {node.isOnline ? (
                                <span className="flex items-center gap-1 px-1.5 py-0.5 bg-green-100 text-green-700 text-xs font-medium rounded">
                                  <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
                                  在线
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 px-1.5 py-0.5 bg-red-100 text-red-600 text-xs font-medium rounded">
                                  <span className="w-1.5 h-1.5 bg-red-400 rounded-full"></span>
                                  离线
                                </span>
                              )}
                              <span className={`px-1.5 py-0.5 text-xs font-medium rounded ${
                                node.nodeType === 'shared'
                                  ? 'bg-muted text-primary'
                                  : 'bg-purple-100 text-purple-700'
                              }`}>
                                {node.nodeType === 'shared' ? '共享' : '独享'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              {node.region && (
                                <span className="text-xs text-muted-foreground flex items-center gap-1">
                                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3 h-3">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                                  </svg>
                                  {node.region}
                                </span>
                              )}
                            </div>
                          </div>
                          {formData.node_id === node.id.toString() && (
                            <div className="flex-shrink-0">
                              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-5 h-5 text-primary">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                              </svg>
                            </div>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2 flex items-start gap-1.5">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5 mt-0.5 flex-shrink-0">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                    </svg>
                    <span>共享节点对所有用户可用，独享节点仅限分配的用户使用。离线节点无法创建代理。</span>
                  </p>
                  {editingProxy && !editingProxy.groupId && <p className="text-xs text-amber-700 mt-2">
                    修改客户端或节点会短暂中断该代理，系统会自动停止旧监听、启动新监听并通知相关客户端。
                  </p>}
                </>
              )}
            </div>
            <div>
              <label htmlFor="proxy-name" className="form-label">代理名称 *</label>
              <input
                id="proxy-name"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="请输入代理名称"
                className="form-control"
              />
            </div>
            <div className={dualProtocol && isDirect ? '' : 'grid grid-cols-1 sm:grid-cols-2 gap-4'}>
              <div>
                <label htmlFor="proxy-type" className="form-label">代理类型 *</label>
                <select
                  id="proxy-type"
                  value={formData.type}
                  onChange={(e) => handleProxyTypeChange(e.target.value)}
                  className="form-control"
                >
                  {formData.targetMode === 'client' && <option value="tcp">TCP</option>}
                  {formData.targetMode === 'client' && <option value="udp">UDP</option>}
                  {!editingGroupId && !editingProxy?.groupId && <option value="http">HTTP（Host 分流）</option>}
                  {!editingGroupId && !editingProxy?.groupId && <option value="https">HTTPS（SNI 透传）</option>}
                  {!editingGroupId && !editingProxy && <option value="http-https">HTTP + HTTPS</option>}
                </select>
              </div>
              {(!dualProtocol || !isDirect) && <div>
                <label htmlFor="proxies-destination" className="form-label">{isDirect ? '目标地址 *' : '客户端本地 IP *'}</label>
                <input id="proxies-destination"
                  type="text"
                  value={isDirect ? formData.upstreamUrl : formData.localIP}
                  onChange={(e) => setFormData({ ...formData, [isDirect ? 'upstreamUrl' : 'localIP']: e.target.value })}
                  placeholder={isDirect ? 'https://origin.example.com:443' : '127.0.0.1'}
                  className="form-control"
                />
                {isDirect && <p className="text-xs text-muted-foreground mt-2">
                  HTTP 入口可连接 http:// 或 https:// 目标。HTTPS 透传需使用 https://。仅填写协议、主机和端口。
                </p>}
              </div>}
            </div>
            {isDomain && (
              <div>
                <label htmlFor="proxy-domain" className="form-label">域名 *</label>
                <input
                  id="proxy-domain"
                  value={formData.domain}
                  onChange={(e) => setFormData({ ...formData, domain: e.target.value })}
                  placeholder="app.example.com 或 *.example.com"
                  className="w-full px-4 py-3 border border-border rounded-xl bg-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                />
                <p className="text-xs text-muted-foreground mt-2">
                  将域名解析到节点 IP。支持 *.example.com，匹配一级及更深子域名，不含根域名。
                  {dualProtocol
                    ? 'HTTP 按 Host 分流。HTTPS 按 SNI 透传，目标网站需配置该域名的证书。'
                    : <>
                        同协议可共享节点端口，精确域名优先，其次匹配后缀最长的通配符。重复规则不可用。
                        {formData.type === 'https' ? ' HTTPS 证书由目标网站管理，按可见 SNI 透传，不支持 HTTP/3。' : ' 按 HTTP Host 分流，支持 WebSocket。'}
                      </>}
                </p>
              </div>
            )}
            {dualProtocol ? (
              <div className="space-y-2">
                <div className="rounded-xl border border-border divide-y divide-border">
                  {domainProtocols.map((protocol) => {
                    const endpoint = endpoints[protocol];
                    const label = protocol.toUpperCase();
                    const target = isDirect ? 'upstreamUrl' : 'localPort';
                    const update = (field: keyof typeof endpoint, value: string) =>
                      setEndpoints({ ...endpoints, [protocol]: { ...endpoint, [field]: value } });
                    return (
                      <div key={protocol} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3">
                        <span className="w-14 text-sm font-semibold text-foreground">{label}</span>
                        <div className={`grid w-full gap-3 sm:flex-1 ${isDirect ? 'grid-cols-[minmax(0,1fr)_6rem]' : 'grid-cols-2'}`}>
                          <label className="text-xs font-medium text-muted-foreground">
                            {isDirect ? '目标地址' : '客户端本地端口'} *
                            <input
                              aria-label={`${label} ${isDirect ? '目标地址' : '客户端本地端口'}`}
                              type={isDirect ? 'url' : 'text'}
                              inputMode={isDirect ? 'url' : 'numeric'}
                              value={endpoint[target]}
                              onChange={(e) => update(target, e.target.value)}
                              placeholder={isDirect ? `${protocol}://origin.example.com` : defaultEndpoints[protocol].localPort}
                              className="mt-1.5 w-full px-3 py-2 border border-border rounded-lg bg-muted/50 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                            />
                          </label>
                          <label className="text-xs font-medium text-muted-foreground">
                            节点端口 *
                            <input
                              aria-label={`${label} 节点端口`}
                              inputMode="numeric"
                              value={endpoint.remotePort}
                              onChange={(e) => update('remotePort', e.target.value)}
                              placeholder={defaultEndpoints[protocol].remotePort}
                              className="mt-1.5 w-full px-3 py-2 border border-border rounded-lg bg-muted/50 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className={`text-xs ${availablePorts !== null && availablePorts < 2 ? 'text-destructive' : 'text-muted-foreground'}`}>
                  将创建 2 条独立代理，占用 2 个端口配额。{availablePorts !== null && `当前剩余 ${availablePorts} 个。`}
                  {isDirect && 'HTTPS 目标地址须以 https:// 开头。'}
                </p>
              </div>
            ) : editingGroupId ? (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-foreground">端口映射 ({editingGroupPorts.length} 个)</label>
                <button
                  type="button"
                  onClick={handleAddGroupPort}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-primary hover:bg-accent rounded-lg transition-colors"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  添加端口
                </button>
              </div>
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="grid grid-cols-[1fr_auto_1fr_auto] gap-0 px-3 py-2 bg-muted/50 text-xs font-medium text-muted-foreground border-b border-border">
                  <span>节点端口</span>
                  <span className="px-3"></span>
                  <span>本地端口</span>
                  <span className="w-8"></span>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-border">
                  {editingGroupPorts.map((item, idx) => {
                    const isNew = item.id < 0;
                    return (
                    <div key={item.id} className={`grid grid-cols-[1fr_auto_1fr_auto] gap-0 items-center px-3 py-1.5 ${isNew ? 'bg-green-50/50' : ''}`}>
                      <div className="relative">
                        <input
                          type="number"
                          aria-label="节点端口" value={item.remotePort}
                          placeholder={isNew ? '新端口' : ''}
                          onChange={(e) => {
                            const next = [...editingGroupPorts];
                            next[idx] = { ...next[idx], remotePort: e.target.value };
                            setEditingGroupPorts(next);
                          }}
                          className="w-full px-2 py-1.5 border border-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-muted/50"
                        />
                        {isNew && (
                          <span className="absolute -top-1.5 -right-1.5 px-1 py-0.5 text-[9px] font-semibold text-green-700 bg-green-100 rounded">NEW</span>
                        )}
                      </div>
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 mx-2 text-muted-foreground flex-shrink-0">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                      </svg>
                      <input
                        type="number"
                        aria-label="本地端口" value={item.localPort}
                        onChange={(e) => {
                          const next = [...editingGroupPorts];
                          next[idx] = { ...next[idx], localPort: e.target.value };
                          setEditingGroupPorts(next);
                        }}
                        className="w-full px-2 py-1.5 border border-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary bg-muted/50"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveGroupPort(idx)}
                        disabled={editingGroupPorts.length <= 1}
                        title={editingGroupPorts.length <= 1 ? '至少保留一个端口' : '删除该端口'}
                        className="ml-2 p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                        </svg>
                      </button>
                    </div>
                  );
                  })}
                </div>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                新增的端口将自动加入此代理组（继承组的客户端、节点、协议、本地 IP）
              </p>
            </div>
            ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {formData.targetMode === 'client' && <div>
                <label htmlFor="proxies-local-port" className="form-label">客户端本地端口 *</label>
                <input id="proxies-local-port"
                  type="text"
                  value={formData.localPort}
                  onChange={(e) => setFormData({ ...formData, localPort: e.target.value })}
                  placeholder="如: 80 或 8080-9000"
                  className="form-control"
                />
                <p className="mt-1.5 text-xs text-muted-foreground">
                  填单个端口则所有代理共用，填范围则与节点端口一一对应
                </p>
              </div>}
              <div>
                <label htmlFor="proxies-remote-port" className="form-label">节点端口 *</label>
                <input id="proxies-remote-port"
                  type="text"
                  value={formData.remotePort}
                  onChange={(e) => setFormData({ ...formData, remotePort: e.target.value })}
                  placeholder="如: 8080 或 8000-8010 或 8000,8001,8002"
                  className="form-control"
                />

                {/* 端口解析结果显示 */}
                {!editingProxy && formData.remotePort && (
                  <div className="mt-2 space-y-2">
                    {portParseError ? (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
                        <div className="flex items-start gap-2">
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-red-600 mt-0.5 flex-shrink-0">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                          </svg>
                          <div className="text-xs text-red-700">
                            <p className="font-medium">{portParseError}</p>
                          </div>
                        </div>
                      </div>
                    ) : parsedPorts.length > 0 && (
                      <div className="space-y-2">
                        {/* 端口数量显示 */}
                        <div className="p-3 bg-muted border border-border rounded-lg">
                          <div className="flex items-start gap-2">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 text-primary mt-0.5 flex-shrink-0">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <div className="text-xs text-primary flex-1">
                              <p className="font-medium mb-1">
                                将创建 {parsedPorts.length} 个代理
                              </p>
                              {(() => {
                                const { ports: lPorts } = parsePortString(formData.localPort);
                                const isMapping = lPorts.length > 1 && lPorts.length === parsedPorts.length;
                                if (isMapping) {
                                  // 显示本地端口→节点端口映射
                                  const items = parsedPorts.slice(0, 5).map((rp, i) => `${lPorts[i]}→${rp}`);
                                  return (
                                    <p className="text-primary">
                                      映射: {items.join(', ')}{parsedPorts.length > 5 ? ` ... (共 ${parsedPorts.length} 个)` : ''}
                                    </p>
                                  );
                                } else {
                                  // 单个本地端口，只显示节点端口
                                  return parsedPorts.length <= 10 ? (
                                    <p className="text-primary">
                                      节点端口: {parsedPorts.join(', ')}
                                    </p>
                                  ) : (
                                    <p className="text-primary">
                                      节点端口: {parsedPorts.slice(0, 10).join(', ')} ... (共 {parsedPorts.length} 个)
                                    </p>
                                  );
                                }
                              })()}
                            </div>
                          </div>
                        </div>

                        {/* 端口配额验证 */}
                        {maxPortCount !== null && (
                          <div className={`p-3 border rounded-lg ${
                            parsedPorts.length + proxies.length > maxPortCount
                              ? 'bg-red-50 border-red-200'
                              : parsedPorts.length + proxies.length > maxPortCount * 0.8
                              ? 'bg-amber-50 border-amber-200'
                              : 'bg-green-50 border-green-200'
                          }`}>
                            <div className="flex items-start gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                                parsedPorts.length + proxies.length > maxPortCount
                                  ? 'text-red-600'
                                  : parsedPorts.length + proxies.length > maxPortCount * 0.8
                                  ? 'text-amber-600'
                                  : 'text-green-600'
                              }`}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                              </svg>
                              <div className={`text-xs flex-1 ${
                                parsedPorts.length + proxies.length > maxPortCount
                                  ? 'text-red-700'
                                  : parsedPorts.length + proxies.length > maxPortCount * 0.8
                                  ? 'text-amber-700'
                                  : 'text-green-700'
                              }`}>
                                <p className="font-medium mb-1">端口配额</p>
                                <div className="space-y-1">
                                  <p>当前已用: {proxies.length} / {maxPortCount}</p>
                                  <p>本次创建: {parsedPorts.length} 个</p>
                                  <p className="font-semibold">
                                    创建后: {proxies.length + parsedPorts.length} / {maxPortCount}
                                    {parsedPorts.length + proxies.length > maxPortCount && (
                                      <span className="text-red-600"> (超出配额 {parsedPorts.length + proxies.length - maxPortCount} 个)</span>
                                    )}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 端口格式说明 */}
                <p className="mt-2 text-xs text-muted-foreground flex items-start gap-1.5">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5 mt-0.5 flex-shrink-0">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                  </svg>
                  <span>支持单个端口（8080）、范围端口（8000-8010）或逗号分隔（8000,8001,8002）</span>
                </p>
              </div>
            </div>
            )}
            {editingProxy && (
              <div className="flex items-center gap-3 p-3 bg-muted rounded-xl">
                <input
                  type="checkbox"
                  id="enabled"
                  checked={formData.enabled}
                  onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
                  className="h-4 w-4 text-primary focus:ring-primary border-border rounded"
                />
                <label htmlFor="enabled" className="text-sm text-foreground font-medium">
                  启用代理
                </label>
              </div>
            )}
          </fieldset>
          <div className="modal-actions">
            <Button variant="outline" onClick={closeForm} disabled={creating}>取消</Button>
            <Button onClick={editingGroupId ? handleUpdateGroup : editingProxy ? handleUpdateProxy : handleCreateProxy} disabled={creating}>
              {creating ? '创建中…' : (editingProxy || editingGroupId) ? '更新' : dualProtocol ? '创建 2 条代理' : '创建'}
            </Button>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        variant="danger"
        confirmText="删除"
        onConfirm={() => {
          confirmDialog.onConfirm();
          setConfirmDialog(prev => ({ ...prev, open: false }));
        }}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
}
