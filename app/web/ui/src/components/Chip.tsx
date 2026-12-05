import type { ReactNode } from 'react';
import type { DirectFilingStatus } from '../api/reimbursement';

export type Tone = 'default' | 'brand' | 'warn' | 'danger' | 'ok' | 'info';

const TONE_CLASS: Record<Tone, string> = {
  default: '',
  brand: ' chip-brand',
  warn: ' chip-warn',
  danger: ' chip-danger',
  ok: ' chip-ok',
  info: ' chip-info',
};

// 方角标签：状态靠左色点与描边区分，不用满底胶囊；编号另用等宽字。
export function Chip(props: {
  tone?: Tone;
  plain?: boolean;
  mono?: boolean;
  title?: string;
  children: ReactNode;
}) {
  const { tone = 'default', plain = false, mono = false, title, children } = props;
  return (
    <span
      className={`chip${TONE_CLASS[tone]}${plain ? ' plain' : ''}${mono ? ' chip-mono' : ''}`}
      title={title}
    >
      {children}
    </span>
  );
}

// 报销单状态色板：文案以服务端 statusLabel 为准，这里只负责配色与兜底文案
export const FILING_STATUS_TONE: Record<DirectFilingStatus, Tone> = {
  draft: 'default',
  rejected: 'danger',
  submitted: 'info',
  effective: 'ok',
  settled: 'brand',
  abandoned: 'default',
};

export const FILING_STATUS_TEXT: Record<DirectFilingStatus, string> = {
  draft: '草稿',
  rejected: '已驳回',
  submitted: '待审批',
  effective: '已认账',
  settled: '已结清',
  abandoned: '已作废',
};

export function FilingStatusTag(props: { status: DirectFilingStatus; label?: string }) {
  const tone = FILING_STATUS_TONE[props.status] ?? 'default';
  return <Chip tone={tone}>{props.label ?? FILING_STATUS_TEXT[props.status] ?? props.status}</Chip>;
}
