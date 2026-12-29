import { useRef, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

interface ModalProps {
  title: string;
  icon: LucideIcon;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  dismissOnOutsideClick?: boolean;
  children: ReactNode;
  onClose: () => void;
}

// Dialogs are mounted by their owning page, often from a row action rather than a Dialog.Trigger.
export function Modal({ title, icon: Icon, description, actions, className, bodyClassName, dismissOnOutsideClick, children, onClose }: ModalProps) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px]" />
        <Dialog.Content
          className={cn('console-theme fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-card text-foreground shadow-2xl outline-none sm:max-h-[calc(100dvh-3rem)]', className)}
          onOpenAutoFocus={event => {
            previousFocus.current = document.activeElement as HTMLElement;
            // Avoid opening a touch keyboard or jumping down a long form on entry.
            event.preventDefault();
            (event.target as HTMLElement).focus();
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            previousFocus.current?.focus({ preventScroll: true });
          }}
          onPointerDownOutside={event => { if (!dismissOnOutsideClick) event.preventDefault(); }}
        >
          <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3 sm:gap-3 sm:px-6 sm:py-4">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-primary">
              <Icon className="size-[18px]" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
              <Dialog.Description className={cn('truncate text-xs text-muted-foreground sm:text-[13px]', !description && 'sr-only')}>
                {description || title}
              </Dialog.Description>
            </div>
            {actions}
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭" className="size-9 shrink-0 text-muted-foreground">
                <X className="size-[18px]" />
              </Button>
            </Dialog.Close>
          </div>
          <div className={cn('modal-body min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6', bodyClassName)}>
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
