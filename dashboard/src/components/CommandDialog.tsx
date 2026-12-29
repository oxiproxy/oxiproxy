import { useEffect, useState } from 'react';
import { Copy, ExternalLink, Eye, EyeOff, Terminal } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { systemService } from '@/lib/services';
import { copyToClipboard } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Modal } from './ui/modal';

const platforms = { linux: 'Linux', windows: 'Windows', macos: 'macOS' };
type Platform = keyof typeof platforms;

interface CommandDialogProps {
  program: 'node' | 'client';
  name: string;
  token: string;
  created?: boolean;
  onClose: () => void;
}

export function CommandDialog({ program, name, token, created, onClose }: CommandDialogProps) {
  const { isAdmin } = useAuth();
  const { showToast } = useToast();
  const [platform, setPlatform] = useState<Platform>('linux');
  const [address, setAddress] = useState(window.location.hostname + ':3100');
  const [scheme, setScheme] = useState('');
  const [detecting, setDetecting] = useState(isAdmin);
  const [reveal, setReveal] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    systemService.getGrpcTlsStatus().then(result => {
      if (active) setScheme(result.enabled ? 'https' : 'http');
    }).catch(() => {
      if (active) showToast('无法获取 gRPC 配置，请手动选择连接协议', 'error');
    }).finally(() => { if (active) setDetecting(false); });
    return () => { active = false; };
  }, [isAdmin, showToast]);

  const windows = platform === 'windows';
  const service = windows && program === 'client';
  const binary = windows ? program + '.exe' : './' + program;
  const label = program === 'node' ? '节点' : '客户端';
  const host = address.trim() || window.location.hostname + ':3100';
  const commands = [
    { title: '前台运行', mode: 'start' },
    { title: service ? '安装 Windows 服务' : '后台运行', mode: service ? 'install-service' : 'daemon' },
  ];

  async function copy(command: string) {
    if (await copyToClipboard(command)) showToast('已复制包含密钥的完整命令', 'success');
    else showToast('复制失败，请展开密钥后手动复制', 'error');
  }

  return (
    <Modal icon={Terminal} title={(created ? '创建成功 · ' : '') + label + '启动命令'} description={name}
      className="max-w-2xl" onClose={onClose}>
      <div className="space-y-5 text-sm">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="操作系统">
          {(Object.keys(platforms) as Platform[]).map(key => (
            <Button key={key} size="sm" variant="ghost" className="px-1 aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs"
              aria-pressed={key === platform} onClick={() => setPlatform(key)}>{platforms[key]}</Button>
          ))}
        </div>
        <div className="space-y-2">
          <a className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
            href="https://github.com/oxiproxy/oxiproxy/releases/latest" target="_blank" rel="noopener noreferrer">
            下载{label}程序 <ExternalLink className="size-3.5" />
          </a>
          <p className="text-xs leading-5 text-muted-foreground">
            选择以 {program}- 开头、与设备架构匹配的 {windows ? 'windows-msvc.zip' : platform === 'linux' ? 'linux-gnu.tar.gz' : 'apple-darwin.tar.gz'} 压缩包，解压后进入程序目录。
            {!windows && <>如缺少执行权限，运行 <code>chmod +x {program}</code>。</>}
          </p>
        </div>
        <div className="space-y-2">
          <label className="font-medium" htmlFor="controller-address">Controller 地址</label>
          <div className="flex gap-2">
            <select value={scheme} aria-label="连接协议" disabled={detecting} onChange={event => setScheme(event.target.value)}
              className="max-w-28 rounded-lg border border-input bg-card px-2">
              <option value="" disabled>{detecting ? '检测中' : '选择协议'}</option>
              <option value="https">https://</option>
              <option value="http">http://</option>
            </select>
            <Input id="controller-address" value={address} onChange={event => setAddress(event.target.value)}
              className="min-w-0 bg-card font-mono" placeholder={window.location.hostname + ':3100'} />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">填写{label}可访问的主机名和 gRPC 端口。开启 gRPC TLS 时选择 https://。</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="text-xs text-muted-foreground">复制的命令包含密钥，请妥善保管。</p>
          <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setReveal(!reveal)}>
            {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}{reveal ? '隐藏密钥' : '显示密钥'}
          </Button>
        </div>
        {commands.map(({ title, mode }) => {
          const prefix = binary + ' ' + mode + ' --controller-url ' + scheme + '://' + host + ' --token ';
          return (
            <div key={mode} className="overflow-hidden rounded-lg bg-[#101827] text-slate-100">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-1.5">
                <h3 className="text-[13px] font-medium">{title}</h3>
                <Button size="sm" variant="ghost" onClick={() => copy(prefix + token)} disabled={!scheme || !token}
                  aria-label={'复制' + title + '命令'} className="h-8 px-2 text-xs text-sky-200 hover:bg-white/10 hover:text-white">
                  <Copy className="size-3.5" />复制
                </Button>
              </div>
              <pre className="select-text whitespace-pre-wrap break-all p-4 font-mono text-[13px] leading-6">
                {!scheme ? '请先确认连接协议' : !token ? '缺少密钥' : prefix + (reveal ? token : '••••••••')}
              </pre>
            </div>
          );
        })}
        <p className="text-xs leading-5 text-muted-foreground">
          选择一种方式运行后，刷新列表确认{label}已在线。如连接失败，请检查地址、协议和密钥。
          前台按 Ctrl+C 退出。{service ? <>使用 <code>sc query OxiProxyClient</code> 查看服务状态，<code>client.exe uninstall-service</code> 卸载服务。</> :
            <>后台日志默认在 <code>./logs</code>，运行 <code>{binary} stop</code> 停止进程。</>}
        </p>
      </div>
    </Modal>
  );
}
