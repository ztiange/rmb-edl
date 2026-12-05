import { Button, type ButtonProps } from 'antd';

// 行内操作用链接按钮：保留链接观感，同时可聚焦、可键盘触发，也能按按钮角色被自动化定位。
// 表格行内、列表操作列的「修改 / 作废 / 查看」等一律用它，不再用裸 <a onClick>。
const STYLE = { padding: 0, height: 'auto' };

export default function LinkAction(props: ButtonProps) {
  return <Button type="link" size="small" {...props} style={{ ...STYLE, ...props.style }} />;
}
