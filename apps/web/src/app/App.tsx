import { Button, Layout, Typography } from '@douyinfe/semi-ui';
import { IconSetting } from '@douyinfe/semi-icons';
import { lazy, Suspense, useState } from 'react';
import { useSystemTheme } from '../shared/hooks/useSystemTheme';
import { useProjectNavigation } from '../features/projects/workspace/useProjectNavigation';
import { NovelWorkspacePage } from '../pages/NovelWorkspacePage';
import { t } from '../shared/i18n';
import { AppQueryProvider } from '../shared/query/client';

const { Header, Content } = Layout;
const { Text } = Typography;
const SettingsRoutePage = lazy(() => import('../pages/SettingsRoutePage').then((module) => ({ default: module.SettingsRoutePage })));

export function App() {
  const navigation = useProjectNavigation();
  const theme = useSystemTheme();
  const inSettings = navigation.location.app === 'settings';
  const [skipLinkFocused, setSkipLinkFocused] = useState(false);

  function toggleSettings() {
    if (inSettings) navigation.openShelf();
    else navigation.navigate({ app: 'settings', view: 'shelf', projectId: undefined }, 'replace');
  }

  return (
    <AppQueryProvider>
    <Layout className="book-spirit-app" data-spirit-theme={theme} style={{ minHeight: '100vh' }}>
      <a
        href="#app-main-content"
        onFocus={() => setSkipLinkFocused(true)}
        onBlur={() => setSkipLinkFocused(false)}
        style={{
          position: 'absolute',
          left: 12,
          top: skipLinkFocused ? 8 : -48,
          zIndex: 1000,
          padding: '8px 12px',
          borderRadius: 8,
          background: 'var(--semi-color-bg-0)',
          color: 'var(--semi-color-primary)',
          boxShadow: 'var(--semi-shadow-elevated)',
        }}
      >
        跳到主内容
      </a>
      <Header className="book-spirit-header">
        <button type="button" onClick={() => { if (inSettings) navigation.openShelf(); }} className="book-spirit-brand">
          <span className="book-spirit-brand__seal">灵</span>
          <Text strong className="book-spirit-brand__name">{t('app.name')}</Text>
        </button>
        <Button
          icon={<IconSetting />}
          theme={inSettings ? 'light' : 'borderless'}
          aria-label={t('actions.settings')}
          onClick={toggleSettings}
        >
          {t('actions.settings')}
        </Button>
      </Header>
      <Content className="book-spirit-content">
        <main id="app-main-content" role="main" tabIndex={-1}>
          <Suspense fallback={<div role="status" style={{ padding: 32 }}>正在打开设置……</div>}>
            {inSettings ? <SettingsRoutePage /> : <NovelWorkspacePage {...navigation} />}
          </Suspense>
        </main>
      </Content>
    </Layout>
    </AppQueryProvider>
  );
}
