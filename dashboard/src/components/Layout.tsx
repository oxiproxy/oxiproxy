import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowLeftRight, BarChart3, ChevronRight, CreditCard, LayoutDashboard, LogOut, Menu,
  Monitor, Package, PanelLeftClose, PanelLeftOpen, Server, Settings, UserRoundCheck, Users, X,
  type LucideIcon,
} from 'lucide-react';
import { version } from '../../package.json';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';

interface NavigationItem {
  name: string;
  href: string;
  icon: LucideIcon;
}

const workspace: NavigationItem[] = [
  { name: '仪表板', href: '/', icon: LayoutDashboard },
  { name: '客户端', href: '/clients', icon: Monitor },
  { name: '代理', href: '/proxies', icon: ArrowLeftRight },
  { name: '节点', href: '/nodes', icon: Server },
  { name: '流量统计', href: '/traffic', icon: BarChart3 },
  { name: '我的订阅', href: '/my-subscription', icon: CreditCard },
];

const administration: NavigationItem[] = [
  { name: '用户管理', href: '/users', icon: Users },
  { name: '订阅套餐', href: '/subscriptions', icon: Package },
  { name: '用户订阅', href: '/user-subscriptions', icon: UserRoundCheck },
  { name: '系统设置', href: '/settings', icon: Settings },
];

function Sidebar({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { logout, isAdmin } = useAuth();
  const groups = [{ title: '工作区', items: workspace }];
  if (isAdmin) groups.push({ title: '管理', items: administration });

  return (
    <div className="console-sidebar flex h-full flex-col bg-card">
      <div className={cn('flex h-16 shrink-0 items-center justify-between border-b px-5', collapsed && 'justify-center px-0')}>
        <Link to="/" onClick={onNavigate} className="flex items-center gap-2.5" aria-label="OxiProxy 首页">
          <img src="/favicon.svg" className="size-9" alt="" />
          {!collapsed && <span className="text-lg font-semibold tracking-tight">OxiProxy</span>}
        </Link>
        {onNavigate && <Button variant="ghost" size="icon" aria-label="关闭导航菜单" onClick={onNavigate}><X className="size-5" /></Button>}
      </div>
      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="主导航">
        {groups.map(({ title, items }) => (
          <div key={title} className="space-y-1 border-t pt-5 first:border-t-0 first:pt-0">
            <p className={cn('mb-2 px-3 text-xs font-medium text-muted-foreground', collapsed && 'sr-only')}>{title}</p>
            {items.map(({ name, href, icon: Icon }) => (
              <NavLink key={href} to={href} end onClick={onNavigate} aria-label={name} title={collapsed ? name : undefined}
                className={cn('flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-300 transition-colors hover:bg-accent hover:text-white',
                  collapsed && 'justify-center px-0')}>
                <Icon className="size-[17px]" aria-hidden />
                {!collapsed && name}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="flex items-center justify-between border-t p-3">
        <Button variant="ghost" className={cn('gap-2.5 px-3 text-slate-300', collapsed && 'w-full px-0')}
          aria-label="退出登录" title="退出登录" onClick={logout}>
          <LogOut className="size-4" />{!collapsed && '退出登录'}
        </Button>
        {!collapsed && <span className="pr-2 font-mono text-xs text-muted-foreground">v{version}</span>}
      </div>
    </div>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const { user, isAdmin } = useAuth();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('oxiproxy.sidebar') === 'collapsed');
  const [mobileOpen, setMobileOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const adminItem = administration.find(item => item.href === pathname);
  const current = adminItem || workspace.find(item => item.href === pathname);

  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    document.title = (current?.name || '控制台') + ' · OxiProxy';
    return () => { document.title = 'OxiProxy - 反向代理管理面板'; };
  }, [current, pathname]);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 64rem)');
    const close = () => setMobileOpen(false);
    query.addEventListener('change', close);
    return () => query.removeEventListener('change', close);
  }, []);

  return (
    <div className="console-theme flex h-dvh overflow-hidden bg-background text-foreground">
      <aside className={cn('hidden shrink-0 lg:block', collapsed ? 'w-[72px]' : 'w-56 xl:w-60')}>
        <Sidebar collapsed={collapsed} />
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-card px-3 sm:h-16 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 text-sm sm:gap-3">
            <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
              <Dialog.Trigger asChild>
                <Button variant="ghost" size="icon" className="lg:hidden" aria-label="打开导航菜单"><Menu className="size-5" /></Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-30 bg-slate-950/45" />
                <Dialog.Content className="console-theme fixed inset-y-0 left-0 z-40 w-72 max-w-[90vw]" aria-describedby={undefined}>
                  <Dialog.Title className="sr-only">导航菜单</Dialog.Title>
                  <Sidebar onNavigate={() => setMobileOpen(false)} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <Button variant="ghost" size="icon" className="-ml-2 hidden size-9 text-muted-foreground lg:inline-flex"
              aria-label={collapsed ? '展开导航栏' : '收起导航栏'} aria-expanded={!collapsed}
              onClick={() => {
                setCollapsed(!collapsed);
                localStorage.setItem('oxiproxy.sidebar', collapsed ? 'expanded' : 'collapsed');
              }}>
              {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
            </Button>
            <span className="hidden h-4 w-px bg-border lg:block" />
            <span className="hidden text-muted-foreground sm:block">{adminItem ? '管理' : '工作区'}</span>
            <ChevronRight className="hidden size-3.5 text-muted-foreground sm:block" />
            <span className="truncate font-medium">{current?.name}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-full bg-accent text-sm font-semibold text-primary">
              {user?.username?.slice(0, 1).toUpperCase()}
            </span>
            <span className="max-w-24 truncate text-sm font-medium sm:max-w-48">{user?.username}</span>
            <span className="hidden rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground sm:inline">{isAdmin ? '管理员' : '普通用户'}</span>
          </div>
        </header>
        <main ref={main} className="console-main min-h-0 flex-1 overflow-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1440px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
