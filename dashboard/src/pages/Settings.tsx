import { useState } from 'react';
import { Save, RotateCcw, Power, Server, Shield, Globe, Upload, X } from 'lucide-react';
import { useResource } from '@/hooks/useResource';
import { PageHeader } from '@/components/PageHeader';
import type { ConfigItem } from '@/lib/types';
import { TableSkeleton } from '@/components/Skeleton';
import { systemService } from '../lib/services';
import { useToast } from '../contexts/ToastContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';

const configLabels: Record<string, string> = {
  web_port: '管理端口', internal_port: '节点连接端口', enable_registration: '开放注册',
  default_traffic_quota_gb: '默认流量配额', default_max_port_count: '默认端口数量',
  default_max_node_count: '默认节点数量', default_max_client_count: '默认客户端数量',
  grpc_tls_enabled: '启用 gRPC TLS', grpc_domain: '服务器域名（SNI）',
  grpc_tls_cert_path: '证书路径', grpc_tls_key_path: '私钥路径',
  grpc_tls_cert_content: '证书文件', grpc_tls_key_content: '私钥文件',
  web_tls_enabled: '启用 HTTPS', web_tls_cert_path: '证书路径', web_tls_key_path: '私钥路径',
  web_tls_cert_content: '证书文件', web_tls_key_content: '私钥文件',
};

const configHints: Record<string, string> = {
  web_port: 'Web 管理界面的访问端口',
  internal_port: 'Node 和 Client 连接到 Controller 的 gRPC 端口',
  enable_registration: '开启后，任何人可以通过登录页面注册新账号',
  default_traffic_quota_gb: '创建新用户时自动分配的流量配额，0 表示不限制',
  default_max_port_count: '创建新用户时自动分配的最大端口数，0 表示不限制',
  default_max_node_count: '创建新用户时自动分配的最大节点数，0 表示不限制',
  default_max_client_count: '创建新用户时自动分配的最大客户端数，0 表示不限制',
  grpc_tls_enabled: '加密客户端和节点与 Controller 之间的连接',
  grpc_tls_cert_path: 'TLS 证书文件的绝对路径（PEM 格式）',
  grpc_tls_key_path: 'TLS 私钥文件的绝对路径（PEM 格式）',
  grpc_tls_cert_content: 'TLS 证书内容（PEM 格式，可直接上传证书文件）',
  grpc_tls_key_content: 'TLS 私钥内容（PEM 格式，可直接上传私钥文件）',
  grpc_domain: 'gRPC 服务器域名（可选，用于 SNI）',
  web_tls_enabled: '启用后 Web 管理界面将使用 HTTPS 加密访问',
  web_tls_cert_path: 'Web TLS 证书文件的绝对路径（PEM 格式）',
  web_tls_key_path: 'Web TLS 私钥文件的绝对路径（PEM 格式）',
  web_tls_cert_content: 'Web TLS 证书内容（PEM 格式，可直接上传证书文件）',
  web_tls_key_content: 'Web TLS 私钥内容（PEM 格式，可直接上传私钥文件）',
};

const generalKeys = ['web_port', 'internal_port', 'enable_registration', 'default_traffic_quota_gb',
  'default_max_port_count', 'default_max_node_count', 'default_max_client_count'];
const sections = [
  { id: 'grpc', icon: Shield, title: '节点连接加密', description: '客户端和节点的 gRPC TLS 设置', fields: ['grpc_tls_enabled', 'grpc_domain'] },
  { id: 'web', icon: Globe, title: '管理界面 HTTPS', description: '浏览器与管理端之间的加密连接', fields: ['web_tls_enabled'] },
];

type Mode = 'upload' | 'path';
type ConfigValue = ConfigItem['value'];

function certificateKeys(id: string, mode: Mode) {
  const suffix = mode === 'upload' ? '_content' : '_path';
  return [id + '_tls_cert' + suffix, id + '_tls_key' + suffix];
}

function normalize(value: ConfigValue, type: ConfigItem['valueType']) {
  if (type === 'boolean') return value === true || value === 'true';
  if (type === 'number') return Number(value);
  return value;
}

export default function Settings() {
  const { data, loading, error, reload } = useResource(systemService.getConfigs);
  const { showToast } = useToast();
  const [edits, setEdits] = useState<Record<string, ConfigValue>>({});
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [saving, setSaving] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);

  const configs = data?.configs || [];
  const configMap = new Map(configs.map(config => [config.key, config]));
  const enabledSections = sections.filter(section => configs.some(config => config.key.startsWith(section.id + '_tls_') || section.fields.includes(config.key)));
  const savedMode = (id: string): Mode => {
    const hasPath = certificateKeys(id, 'path').some(key => configMap.get(key)?.value);
    const hasContent = certificateKeys(id, 'upload').some(key => configMap.get(key)?.value);
    return hasPath && !hasContent ? 'path' : 'upload';
  };

  // Do not discard existing certificates or unsaved files when previewing the other mode.
  const changes = { ...edits };
  const clearing: string[] = [];
  for (const { id } of enabledSections) {
    const mode = modes[id] ?? savedMode(id);
    for (const key of certificateKeys(id, mode === 'path' ? 'upload' : 'path')) {
      delete changes[key];
      if (mode !== savedMode(id) && configMap.get(key)?.value) {
        changes[key] = '';
        clearing.push(key);
      }
    }
  }
  const updates = configs.flatMap(({ key, value, valueType }) => {
    if (!(key in changes)) return [];
    const next = normalize(changes[key], valueType);
    return normalize(value, valueType) === next ? [] : [{ key, value: next }];
  });

  function reset() {
    setModes({});
    setEdits({});
  }

  async function save() {
    if (!updates.length) return;
    setSaving(true);
    try {
      const result = await systemService.batchUpdateConfigs(updates);
      if (!result.success || !result.data) {
        showToast(result.message || '无法保存配置', 'error');
        return;
      }
      const saved = new Set(result.data.configs.map(config => config.key));
      if (updates.every(update => saved.has(update.key))) {
        showToast('已保存 ' + updates.length + ' 项配置，重启系统后生效', 'success');
        reset();
      } else {
        showToast('部分设置未保存，请核对后重试', 'error');
      }
      reload();
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function restart() {
    setRestarting(true);
    try {
      const response = await systemService.restart();
      if (response.success) {
        showToast('系统正在重启，请稍候…', 'success');
        window.setTimeout(() => window.location.reload(), 5000);
        return;
      }
      showToast(response.message || '重启失败', 'error');
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    }
    setRestarting(false);
  }

  const renderField = (key: string) => {
    const config = configMap.get(key);
    if (!config) return null;
    const value = edits[key] ?? config.value;
    const label = configLabels[key] || config.description;
    const edit = (next: ConfigValue) => setEdits(prev => ({ ...prev, [key]: next }));
    return (
      <div key={key} className="min-w-0 space-y-2">
        <Label htmlFor={key}>{label}</Label>
        {key.endsWith('_content') ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-accent focus-within:ring-2">
              <Upload className="size-4" />选择文件
              <input id={key} type="file" accept=".pem,.crt,.key" className="sr-only" onChange={async event => {
                const file = event.currentTarget.files?.[0];
                if (!file) return;
                event.currentTarget.value = '';
                try {
                  edit(btoa(await file.text()));
                  showToast(label + '已加载，请保存更改', 'success');
                } catch {
                  showToast('文件读取失败', 'error');
                }
              }} />
            </label>
            {value && (
              <Button variant="ghost" size="sm" className="gap-1.5 text-primary" onClick={() => edit('')}>
                {edits[key] ? '已选择' : '已配置'}<X className="size-3.5" />清除
              </Button>
            )}
          </div>
        ) : config.valueType === 'boolean' ? (
          <select id={key} value={String(normalize(value, 'boolean'))} onChange={event => edit(event.target.value)} className="form-control">
            <option value="true">启用</option>
            <option value="false">禁用</option>
          </select>
        ) : (
          <div className="flex items-center gap-2">
            <Input id={key} type={config.valueType === 'number' ? 'number' : 'text'} value={String(value ?? '')}
              className="bg-card" onChange={event => edit(event.target.value)} />
            {key === 'default_traffic_quota_gb' && <span className="text-sm text-muted-foreground">GB</span>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{configHints[key]}</p>
      </div>
    );
  };

  const disabled = saving || restarting || loading;
  if (loading && !data) return <TableSkeleton />;
  return (
    <div className="settings-page space-y-5">
      <PageHeader title="系统设置" description="管理 OxiProxy Controller 的运行参数">
        <Button variant="outline" className="bg-card text-destructive hover:bg-rose-50 hover:text-destructive" disabled={disabled}
          onClick={() => setConfirmRestart(true)}>
          <Power className="size-4" />{restarting ? '重启中…' : '重启系统'}
        </Button>
      </PageHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error} <Button variant="link" onClick={reload}>重试</Button></p>}
      {data && (
        <fieldset disabled={disabled} className="min-w-0 space-y-5">
          <nav aria-label="设置分区" className="settings-sections flex flex-wrap gap-2">
            <a href="#settings-general">基础配置</a>
            {enabledSections.map(section => <a key={section.id} href={'#settings-' + section.id}>{section.title}</a>)}
          </nav>
          <Card id="settings-general" className="scroll-mt-5">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <span className="resource-icon"><Server className="size-[18px]" /></span>
              <div>
                <CardTitle className="text-base">基础配置</CardTitle>
                <CardDescription className="mt-1 text-[13px]">服务端口、账号注册与新用户配额</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{generalKeys.map(renderField)}</CardContent>
          </Card>
          {enabledSections.map(({ id, title, icon: Icon, description, fields }) => {
            const mode = modes[id] ?? savedMode(id);
            const keys = certificateKeys(id, mode);
            return (
              <Card id={'settings-' + id} key={id} className="scroll-mt-5">
                <CardHeader className="flex-row items-center gap-3 space-y-0">
                  <span className="resource-icon"><Icon className="size-[18px]" /></span>
                  <div>
                    <CardTitle className="text-base">{title}</CardTitle>
                    <CardDescription className="mt-1 text-[13px]">{description}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid gap-5 md:grid-cols-2">{fields.map(renderField)}</div>
                  {(['upload', 'path'] as const).some(item => certificateKeys(id, item).some(key => configMap.has(key))) && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                        <span className="text-sm font-medium">证书配置方式</span>
                        <div className="flex rounded-lg bg-muted p-1">
                          {(['upload', 'path'] as const).map(item => (
                            <Button key={item} type="button" variant="ghost" size="sm" aria-pressed={mode === item}
                              className="h-8 px-2 text-[13px] aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs"
                              onClick={() => setModes(prev => ({ ...prev, [id]: item }))}>
                              {item === 'upload' ? '上传文件' : '指定路径'}
                            </Button>
                          ))}
                        </div>
                      </div>
                      {clearing.some(key => key.startsWith(id + '_')) && (
                        <p className="text-sm text-amber-800">保存后会清除原有的{mode === 'path' ? '证书文件和私钥内容' : '证书和私钥路径'}。</p>
                      )}
                      <div className="grid gap-5 md:grid-cols-2">{keys.map(renderField)}</div>
                    </>
                  )}
                </CardContent>
              </Card>
            );
          })}
          {(Object.keys(edits).length > 0 || Object.keys(modes).length > 0) && (
            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 shadow-lg">
              <span className="px-1 text-[13px] text-muted-foreground" role="status">{updates.length ? '有 ' + updates.length + ' 项更改，保存后重启生效' : '没有待保存的更改'}</span>
              <div className="flex gap-2">
                <Button variant="outline" onClick={reset}><RotateCcw className="size-4" />重置</Button>
                <Button disabled={!updates.length || disabled} onClick={save}><Save className="size-4" />{saving ? '保存中…' : '保存更改'}</Button>
              </div>
            </div>
          )}
        </fieldset>
      )}
      <ConfirmDialog open={confirmRestart} variant="warning" title="重启系统" confirmText="重启"
        message={(updates.length ? '未保存的更改将丢失。' : '') + '重启期间服务将暂时不可用，确定重启吗？'}
        onConfirm={restart} onCancel={() => setConfirmRestart(false)} />
    </div>
  );
}
