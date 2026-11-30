import DirectFilingEditorPage from './DirectFilingEditorPage';

// 备用金填报整页编辑器（UC-02-02 步骤 1–4、V11）：复用报销填报编辑器，
// 事由、归属与收款账户沿备用金申请定格，提交只启动报销审批。
export default function AdvanceFilingEditorPage() {
  return <DirectFilingEditorPage variant="advance" />;
}