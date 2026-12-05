import type { ReactNode } from 'react';

export interface Fact {
  label: string;
  value: ReactNode;
  span?: boolean;
}

// 凭证式字段表：标签在上/左、细线分隔；金额等值由调用方决定加粗。
// 空值统一显示为「-」，避免各页面各写一份兜底。
export default function Facts(props: { items: Array<Fact | null | false>; columns?: 1 | 2 }) {
  const items = props.items.filter((item): item is Fact => Boolean(item));
  return (
    <dl className={`facts${props.columns === 1 ? ' one' : ''}`}>
      {items.map((item) => (
        <div key={item.label} className={`fact${item.span ? ' span-2' : ''}`}>
          <dt>{item.label}</dt>
          <dd>{item.value ?? '-'}</dd>
        </div>
      ))}
    </dl>
  );
}
