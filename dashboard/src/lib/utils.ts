import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

// 合并 Tailwind CSS 类名
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// 格式化字节大小
export function formatBytes(bytes: number | undefined | null): string {
  if (!bytes || bytes === 0 || isNaN(bytes)) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Controller stores naive UTC dates. Preserve explicit offsets in RFC 3339 logs.
export function parseTimestamp(value: string) {
  const utc = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value);
  return new Date(utc ? value.replace(' ', 'T') + 'Z' : value);
}

export function formatLogTime(value: string): string {
  const date = parseTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
  return day + ' ' + time + '.' + String(date.getMilliseconds()).padStart(3, '0');
}

// 格式化日期
export function formatDate(dateString: string): string {
  const date = parseTimestamp(dateString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// 格式化日期为短格式
export function formatShortDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

// 格式化相对时间
export function formatRelativeTime(dateString: string): string {
  const now = Date.now();
  const date = parseTimestamp(dateString).getTime();
  if (Number.isNaN(date)) return '—';
  const diff = now - date;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前`;
  const months = Math.floor(days / 30);
  return `${months}个月前`;
}

// 复制到剪贴板
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    // 优先使用现代 Clipboard API
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }

    // 降级方案：使用传统的 execCommand 方法
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    // Keep the fallback in the active dialog's focus scope.
    const parent = document.activeElement?.closest('[role="dialog"]') || document.body;
    const previous = document.activeElement;
    parent.appendChild(textArea);
    try {
      textArea.focus();
      textArea.select();
      return document.execCommand('copy');
    } finally {
      textArea.remove();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
  } catch (error) {
    console.error('复制失败:', error);
    return false;
  }
}

// 获取状态颜色
export function getStatusColor(enabled: boolean): string {
  return enabled ? 'text-green-600' : 'text-gray-400';
}

// 获取状态背景色
export function getStatusBgColor(enabled: boolean): string {
  return enabled ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800';
}

// 获取在线状态颜色
export function getOnlineStatusColor(isOnline: boolean): string {
  return isOnline ? 'bg-green-500' : 'bg-gray-400';
}
