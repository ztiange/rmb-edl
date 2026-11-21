import { InboxOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Space, Table, Tag, Upload, message } from 'antd';
import type { UploadFile } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../api/client';
import {
  statementImportApi,
  type StatementBatch,
  type StatementPreview,
  type StatementPreviewRow,
} from '../api/fundexecution';

const KIND_TAGS: Record<string, { color: string; text: string }> = {
  newRow: { color: 'green', text: '可入库' },
  duplicate: { color: 'gold', text: '重复不新增' },
  error: { color: 'red', text: '异常' },
};

const RESULT_TAGS: Record<string, { color: string; text: string }> = {
  stored: { color: 'green', text: '已入库' },
  rejected: { color: 'red', text: '整批拒绝' },
};

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-';
}

function formatMoney(value: number | null, currency: string | null): string {
  if (value === null || value === undefined) {
    return '-';
  }
  const amount = value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${amount} ${currency}` : amount;
}

// 银行流水批量导入（步骤 6，UC-13-01 步骤 1–4、V1、V3、V4、V5）：
// 出纳上传网银导出的单 sheet Excel → 逐行预览分类（可入库 / 重复 / 异常）→ 确认导入
// 整批入库或整批拒绝 → 批次留痕可查。文件格式与字段口径见 REV-EXP-43。
export default function StatementImportPage() {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [lastBatch, setLastBatch] = useState<StatementBatch | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['statement-batches'],
    queryFn: () => statementImportApi.batches(),
  });

  const previewMutation = useMutation({
    mutationFn: (target: File) => statementImportApi.preview(target),
    onSuccess: (data) => {
      setPreview(data);
      setLastBatch(null);
    },
    onError: (error) => {
      setPreview(null);
      message.error(errorText(error));
    },
  });

  const importMutation = useMutation({
    mutationFn: (target: File) => statementImportApi.importFile(target),
    onSuccess: async (batch) => {
      setLastBatch(batch);
      await queryClient.invalidateQueries({ queryKey: ['statement-batches'] });
      message.success(batch.result === 'stored' ? '整批流水已入库' : '文件存在异常行，本次整批拒绝');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const reset = () => {
    setFile(null);
    setFileList([]);
    setPreview(null);
  };

  return (
    <PageContainer
      header={{
        title: '流水导入',
        subTitle: '上传网银导出的银行流水文件，预览确认后整批入库或整批拒绝',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="文件口径"
          description="单 sheet Excel（.xls / .xlsx），抬头账号须为已登记的公司账户；明细行必须含交易日期、交易流水号、借方或贷方金额、对方户名与记录状态。借方金额表示企业付款，贷方金额表示企业收款。"
        />

        <Upload.Dragger
          accept=".xls,.xlsx"
          maxCount={1}
          fileList={fileList}
          showUploadList={false}
          beforeUpload={(target) => {
            // 交给预览接口判定文件形态与抬头账号；此处不做任何解析
            setFile(target);
            setFileList([{ uid: target.name, name: target.name, status: 'done' }]);
            setPreview(null);
            setLastBatch(null);
            previewMutation.mutate(target);
            return false;
          }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">点击或拖拽银行流水文件到此处</p>
          <p className="ant-upload-hint">上传后先预览分类，确认无误再导入；预览不落库</p>
        </Upload.Dragger>

        {preview && (
          <>
            <Alert
              type={preview.errorCount > 0 ? 'warning' : 'success'}
              showIcon
              message={`账号 ${preview.accountNo}${preview.accountName ? `（${preview.accountName}）` : ''}：共 ${preview.total} 行，可入库 ${preview.newCount}、重复 ${preview.duplicateCount}、异常 ${preview.errorCount}`}
              description={
                preview.errorCount > 0
                  ? '文件中存在异常行：确认导入将整批拒绝并留下批次记录，正常行同样不会入库。请修正文件后重新上传。'
                  : '预览与导入使用同一套判定；重复行不会新增流水，也不会导致整批拒绝。'
              }
            />
            <Table<StatementPreviewRow>
              rowKey={(record) => `${record.rowNo ?? '?'}-${record.bankRef ?? ''}`}
              size="small"
              dataSource={preview.items}
              pagination={false}
              locale={{ emptyText: <Empty description="文件中没有流水行" /> }}
              columns={[
                { title: '行号', dataIndex: 'rowNo', width: 80, render: (value: number | null) => value ?? '-' },
                { title: '交易流水号', dataIndex: 'bankRef', width: 200, render: (value: string | null) => value ?? '-' },
                {
                  title: '交易时间',
                  dataIndex: 'occurredAt',
                  width: 180,
                  render: (value: string | null) => formatDate(value),
                },
                {
                  title: '方向',
                  dataIndex: 'fundDirectionLabel',
                  width: 160,
                  render: (value: string | null) => value ?? '-',
                },
                {
                  title: '金额',
                  dataIndex: 'amount',
                  width: 160,
                  align: 'right',
                  render: (value: number | null, record) => formatMoney(value, record.currency),
                },
                {
                  title: '分类',
                  dataIndex: 'kind',
                  width: 140,
                  render: (value: string | null, record) => {
                    const tag = value ? KIND_TAGS[value] : undefined;
                    return tag ? <Tag color={tag.color}>{tag.text}</Tag> : (record.kindLabel ?? '-');
                  },
                },
                { title: '说明', dataIndex: 'reason', render: (value: string | null) => value ?? '-' },
              ]}
            />
          </>
        )}

        <Space>
          <Button
            type="primary"
            disabled={!file || preview === null}
            loading={importMutation.isPending}
            onClick={() => file && importMutation.mutate(file)}
          >
            确认导入
          </Button>
          <Button
            disabled={!file && preview === null}
            loading={previewMutation.isPending}
            onClick={reset}
          >
            清除
          </Button>
        </Space>

        {lastBatch && (
          <Alert
            type={lastBatch.result === 'stored' ? 'success' : 'error'}
            showIcon
            message={`本次导入：${lastBatch.resultLabel}（新增 ${lastBatch.newCount}、重复 ${lastBatch.duplicateCount}、异常 ${lastBatch.errorCount}）`}
            description={lastBatch.errorMessage ?? `文件 ${lastBatch.fileName}，账号 ${lastBatch.accountNo}`}
          />
        )}

        <Table<StatementBatch>
          rowKey="id"
          loading={batchesQuery.isLoading}
          dataSource={batchesQuery.data?.items ?? []}
          locale={{ emptyText: <Empty description="还没有导入批次" /> }}
          pagination={false}
          columns={[
            { title: '导入文件', dataIndex: 'fileName', ellipsis: true },
            { title: '公司账号', dataIndex: 'accountNo', width: 220 },
            {
              title: '结果',
              dataIndex: 'result',
              width: 120,
              render: (value: string, record) => {
                const tag = RESULT_TAGS[value];
                return tag ? <Tag color={tag.color}>{tag.text}</Tag> : (record.resultLabel ?? '-');
              },
            },
            { title: '新增', dataIndex: 'newCount', width: 80, align: 'right' },
            { title: '重复', dataIndex: 'duplicateCount', width: 80, align: 'right' },
            { title: '异常', dataIndex: 'errorCount', width: 80, align: 'right' },
            {
              title: '异常说明',
              dataIndex: 'errorMessage',
              ellipsis: true,
              render: (value: string | null) => value ?? '-',
            },
            { title: '导入人', dataIndex: 'importedBy', width: 120 },
            {
              title: '导入时间',
              dataIndex: 'importedAt',
              width: 180,
              render: (value: string | null) => formatDate(value),
            },
          ]}
        />
      </Space>
    </PageContainer>
  );
}