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

// 待办停留时长：从进入节点到现在的时长，按天/小时/分钟取最大单位，避免卡片上出现精确到秒的噪声。
// 时间缺失或晚于当前时间（时钟偏差）按「刚刚」处理，不显示负数。
export function formatElapsed(value: string | null | undefined, now: number = Date.now()): string {
  if (!value) {
    return '刚刚';
  }
  const started = new Date(value).getTime();
  if (Number.isNaN(started) || started >= now) {
    return '刚刚';
  }
  const minutes = Math.floor((now - started) / 60000);
  if (minutes < 1) {
    return '刚刚';
  }
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} 小时`;
  }
  return `${Math.floor(hours / 24)} 天`;
}