import { PageContainer, ProCard } from '@ant-design/pro-components';
import { Typography } from 'antd';
import { useAuth } from '../auth/AuthContext';

// 首页（框架阶段占位）：业务模块页面随用例落地后按权限点加入菜单。
export default function HomePage() {
  const { session } = useAuth();
  return (
    <PageContainer header={{ title: '首页' }}>
      <ProCard>
        <Typography.Paragraph>
          欢迎，{session?.accountId}。系统框架与登录鉴权已就绪，业务模块将按用例逐步接入。
        </Typography.Paragraph>
      </ProCard>
    </PageContainer>
  );
}