import { ApiError } from '../api/client';

// 全站统一的展示格式化：金额千分位＋两位小数、本地时间、错误文案。
// 列表页共用，避免各页各自实现导致口径不一致。
export function formatMoney(value: number | null | undefined, currency?: string | null): string {
  if (value === null || value === undefined) {
    return '-';
  }
  const amount = value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${amount} ${currency}` : amount;
}

export function formatDate(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-';
}

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}