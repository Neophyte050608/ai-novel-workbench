import { Card, Space, Typography } from '@douyinfe/semi-ui';
import { IconSetting, IconBolt } from '@douyinfe/semi-icons';
import { LlmProviderSettings } from '../llm-provider/LlmProviderSettings';
import './settingsPaper.css';

const { Title, Text, Paragraph } = Typography;

type SettingsSection = 'llm-provider';

interface SettingsPageProps {
  section?: SettingsSection;
}

export function SettingsPage({ section = 'llm-provider' }: SettingsPageProps) {
  return (
    <div className="spirit-settings-layout">
      <Card className="spirit-settings-paper spirit-settings-index">
        <Space spacing={8} className="spirit-settings-index__title">
          <IconSetting />
          <Title heading={5} style={{ margin: 0 }}>灵枢设置</Title>
        </Space>
        <div
          className="spirit-settings-current"
          aria-current={section === 'llm-provider' ? 'page' : undefined}
        >
          <IconBolt />
          <Text strong>模型接入</Text>
        </div>
        <Paragraph type="secondary" className="spirit-settings-note">
          为书灵配置模型连接，让故事构思有处落笔。
        </Paragraph>
      </Card>

      <main className="spirit-settings-main" aria-labelledby="spirit-settings-title">
        <header className="spirit-settings-heading">
          <Title id="spirit-settings-title" heading={3} style={{ margin: 0 }}>灵枢模型接入</Title>
          <Text type="secondary" className="spirit-settings-note">
            连接本机 Magpie，选择书灵使用的模型，并确认连接可用。
          </Text>
        </header>
        <LlmProviderSettings />
      </main>
    </div>
  );
}
