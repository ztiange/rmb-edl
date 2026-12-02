import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Card, Descriptions, Spin, Space, Tag, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { companyInfoApi } from '../api/evidence';
import { errorText } from '../utils/format';

// 公司开票信息（UC-16-01 §3）：抬头与纳税人识别号由部署配置初始化，本页只读。
// 员工开具发票时按此填写；收票与报销提交的主体校验也以同一份登记资料为准。
export default function CompanyInfoPage() {
  const query = useQuery({
    queryKey: ['company-info'],
    queryFn: companyInfoApi.get,
  });

  return (
    <PageContainer
      header={{
        title: '公司开票信息',
        subTitle: '抬头与纳税人识别号由部署配置维护，本页只读，供开票和收票核对',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {query.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(query.error)}
            action={
              <Button size="small" onClick={() => query.refetch()}>
                重试
              </Button>
            }
          />
        )}
        {query.data && !query.data.configured && (
          <Alert
            type="warning"
            showIcon
            message="公司开票信息尚未配置"
            description="缺少抬头或纳税人识别号时，收票校验与报销提交都会被拒绝。请联系系统部署人员配置后再办理。"
          />
        )}
        <Card
          title="开票抬头"
          extra={
            query.data?.configured ? (
              <Tag color="green">已配置</Tag>
            ) : query.isSuccess ? (
              <Tag>未配置</Tag>
            ) : null
          }
        >
          {query.isLoading ? (
            <Spin />
          ) : (
            <Descriptions column={1} bordered>
              <Descriptions.Item label="公司全称（发票抬头）">
                {query.data?.fullName ? (
                  <Typography.Text copyable>{query.data.fullName}</Typography.Text>
                ) : (
                  <Typography.Text type="secondary">未配置</Typography.Text>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="纳税人识别号">
                {query.data?.taxpayerNo ? (
                  <Typography.Text copyable>{query.data.taxpayerNo}</Typography.Text>
                ) : (
                  <Typography.Text type="secondary">未配置</Typography.Text>
                )}
              </Descriptions.Item>
            </Descriptions>
          )}
        </Card>
        <Typography.Text type="secondary">
          开具发票时请将以上信息提供给供应商；收到的发票购买方名称与税号须与登记资料逐字一致。
        </Typography.Text>
      </Space>
    </PageContainer>
  );
}
