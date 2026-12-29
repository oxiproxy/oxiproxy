import type { ReactNode } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Ellipsis, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';

export function RowActions({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <Button variant="outline" size="icon" className="size-8 bg-card text-muted-foreground"
          title="更多操作" aria-label={name + ' 的更多操作'}>
          <Ellipsis className="size-4" />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={5} collisionPadding={8}
          className="console-theme z-40 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-40 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
          {children}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

interface ActionProps {
  icon: LucideIcon;
  children: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export function Action({ icon: Icon, children, danger, ...props }: ActionProps) {
  return (
    <Menu.Item {...props} className={cn(
      'flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-sm outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      danger ? 'text-destructive data-[highlighted]:bg-rose-50' : 'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
    )}>
      <Icon className="size-4" aria-hidden />{children}
    </Menu.Item>
  );
}
