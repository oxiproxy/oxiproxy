import { useCallback } from 'react';
import type { ReactNode } from 'react';
import { Toaster, toast } from 'sonner';
import { ToastContext } from './ToastContext';

export function ToastProvider({ children }: { children: ReactNode }) {
  const showToast = useCallback((message: string, type: 'success' | 'error') => {
    if (type === 'success') {
      toast.success(message);
    } else {
      toast.error(message);
    }
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <Toaster position="bottom-right" closeButton richColors theme="system" />
    </ToastContext.Provider>
  );
}
