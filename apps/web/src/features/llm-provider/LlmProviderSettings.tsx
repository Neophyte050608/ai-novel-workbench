import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Input, Notification, Space, Spin, Tag, Typography } from '@douyinfe/semi-ui';
import {
  createLlmProvider,
  discoverMagpie,
  listLlmProviders,
  testMagpieConnection,
  testSavedProvider,
  updateLlmProvider,
} from './api';
import type { LlmProvider, TestConnectionResult } from './types';

const { Title, Text, Paragraph } = Typography;
const DEFAULT_BASE_URL = 'http://127.0.0.1:3425/v1';
const DEFAULT_GATEWAY_KEY = 'magpie-ai-novel-workbench';

type ConnectionState = 'idle' | 'detected' | 'failed';

function resultTitle(result: TestConnectionResult) {
  if (result.ok) return `连接成功 · ${result.latencyMs}ms`;
  return result.error?.message || result.message || '连接失败';
}

export function LlmProviderSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [providers, setProviders] = useState<LlmProvider[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [detectedVersion, setDetectedVersion] = useState<string>();
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [gatewayKey, setGatewayKey] = useState(DEFAULT_GATEWAY_KEY);
  const [model, setModel] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('30000');
  const [lastTest, setLastTest] = useState<TestConnectionResult>();
  const [loadError, setLoadError] = useState<string>();
  const [actionError, setActionError] = useState<string>();

  const magpieProvider = useMemo(() => providers.find((provider) => provider.type === 'magpie'), [providers]);
  const isConfigured = Boolean(magpieProvider);

  async function refreshProviders() {
    const data = await listLlmProviders();
    setProviders(data);
    setLoadError(undefined);
    const magpie = data.find((provider) => provider.type === 'magpie');
    if (magpie) {
      setBaseUrl(magpie.baseUrl || DEFAULT_BASE_URL);
      setModel(magpie.model || '');
      setTimeoutMs(String(magpie.config?.timeoutMs ?? 30000));
      setGatewayKey('');
    }
  }

  useEffect(() => {
    refreshProviders()
      .catch((error) => {
        const message = String((error as Error).message ?? error);
        setLoadError(`模型接入加载失败：${message}`);
        Notification.error({ title: '模型接入加载失败', content: message });
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleDiscover() {
    setActionError(undefined);
    setDetecting(true);
    try {
      const result = await discoverMagpie();
      if (result.baseUrl) setBaseUrl(result.baseUrl);
      setDetectedVersion(result.version);
      setConnectionState(result.found ? 'detected' : 'failed');
      if (result.found) {
        Notification.success({ title: '已检测到本机 Magpie' });
      } else {
        setActionError('未检测到本机 Magpie，请确认 Magpie 已启动，或检查本地端口。');
        Notification.warning({ title: '未检测到本机 Magpie', content: '请确认 Magpie 已启动，或检查本地端口。' });
      }
    } catch (error) {
      setConnectionState('failed');
      const message = String((error as Error).message ?? error);
      setActionError(`检测失败：${message}`);
      Notification.error({ title: '检测失败', content: message });
    } finally {
      setDetecting(false);
    }
  }

  async function handleTest() {
    setActionError(undefined);
    if (!model) {
      setActionError('请先填写 Magpie 中已启用的模型 ID。');
      Notification.warning({ title: '请先选择模型' });
      return;
    }
    setTesting(true);
    try {
      const result = magpieProvider && !gatewayKey
        ? await testSavedProvider(magpieProvider.id)
        : await testMagpieConnection({ baseUrl, gatewayKey: gatewayKey || undefined, model });
      setLastTest(result);
      if (result.ok) {
        Notification.success({ title: resultTitle(result) });
      } else {
        Notification.error({ title: '连接失败', content: resultTitle(result) });
      }
    } catch (error) {
      const message = String((error as Error).message ?? error);
      setActionError(`测试失败：${message}`);
      Notification.error({ title: '测试失败', content: message });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    setActionError(undefined);
    if (!model) {
      setActionError('请先填写 Magpie 中已启用的模型 ID。');
      Notification.warning({ title: '请先选择模型' });
      return;
    }

    const parsedTimeout = Number(timeoutMs);
    if (!Number.isFinite(parsedTimeout) || parsedTimeout <= 0) {
      setActionError('请求超时时间必须是正数，单位为毫秒。');
      Notification.warning({ title: '请求超时时间必须是正数' });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        baseUrl,
        model,
        gatewayKey: gatewayKey || undefined,
        config: { timeoutMs: parsedTimeout },
        isDefault: true,
        isEnabled: true,
      };
      if (magpieProvider) {
        await updateLlmProvider(magpieProvider.id, payload);
      } else {
        await createLlmProvider(payload);
      }
      Notification.success({ title: 'Magpie 接入已保存' });
      await refreshProviders();
    } catch (error) {
      const message = String((error as Error).message ?? error);
      setActionError(`保存失败：${message}`);
      Notification.error({ title: '保存失败', content: message });
    } finally {
      setSaving(false);
    }
  }

  const statusTag = connectionState === 'detected'
    ? <Tag color="green">已检测{detectedVersion ? ` v${detectedVersion}` : ''}</Tag>
    : connectionState === 'failed'
      ? <Tag color="red">未检测到</Tag>
      : isConfigured
        ? <Tag color="blue">已配置</Tag>
        : <Tag color="grey">未配置</Tag>;

  return (
    <div className="spirit-provider-gateway">
      <div className="spirit-provider-gateway__head">
        <div>
          <Title heading={4} style={{ margin: 0 }}>Magpie 本地灵枢</Title>
          <Text type="secondary" className="spirit-settings-note">模型配置保存在工作台，连接是否可用请以测试结果为准。</Text>
        </div>
        <Tag color={isConfigured ? 'green' : 'orange'}>{isConfigured ? '已配置' : '待配置'}</Tag>
      </div>
      {loadError ? <div className="spirit-settings-feedback spirit-settings-feedback--error" role="alert">{loadError}</div> : null}
      <Spin spinning={loading}>
        <div className="spirit-provider-grid">
          <Card className="spirit-settings-paper spirit-provider-index">
            <Title heading={5} style={{ marginTop: 0 }}>提供商</Title>
            <div aria-current="true" className="spirit-settings-current">
              <Text strong>Magpie</Text>
              {isConfigured ? <Tag color="green">已配置</Tag> : <Tag>待配置</Tag>}
            </div>
            <Paragraph type="secondary" className="spirit-settings-note">
              使用本机 Magpie 中已启用的模型。连接前请保持 Magpie 运行。
            </Paragraph>
          </Card>

          <Card className="spirit-settings-paper spirit-provider-form">
            <div className="spirit-provider-form__head">
              <div>
                <Space spacing={8} wrap>
                  <Title heading={3} style={{ margin: 0 }}>Magpie</Title>
                  {statusTag}
                </Space>
                <Paragraph type="secondary" className="spirit-settings-note">
                  通过 Magpie 本地网关使用你已经配置好的模型。模型请先在 Magpie 中启用，然后在这里填写模型 ID。
                </Paragraph>
              </div>
              <Button loading={detecting} onClick={handleDiscover}>检测本机 Magpie</Button>
            </div>

            <div className="spirit-provider-fields">
              <section>
                <label htmlFor="magpie-endpoint"><Text strong>API 代理端点</Text></label>
                <Input id="magpie-endpoint" value={baseUrl} onChange={setBaseUrl} placeholder={DEFAULT_BASE_URL} aria-label="API 代理端点" aria-describedby="magpie-endpoint-help" />
                <Text id="magpie-endpoint-help" type="secondary" size="small" className="spirit-settings-note">
                  仅支持本机 Magpie 地址，例如 http://127.0.0.1:3425/v1。
                </Text>
              </section>

              <section>
                <label htmlFor="magpie-key"><Text strong>Gateway Key</Text></label>
                <Input
                  id="magpie-key"
                  mode="password"
                  value={gatewayKey}
                  onChange={setGatewayKey}
                  placeholder={magpieProvider?.hasGatewayKey ? '已保存；留空表示不修改' : DEFAULT_GATEWAY_KEY}
                  aria-label="Gateway Key"
                  aria-describedby="magpie-key-help"
                />
                <Text id="magpie-key-help" type="secondary" size="small" className="spirit-settings-note">
                  本机连接可使用默认标识；保存后不会再次显示原文。已有密钥时，留空保留原配置。
                </Text>
              </section>

              <section>
                <label htmlFor="magpie-model"><Text strong>模型</Text></label>
                <Input
                  id="magpie-model"
                  value={model}
                  onChange={setModel}
                  placeholder="填写 Magpie 模型 ID"
                  aria-label="Magpie 模型"
                  aria-describedby="magpie-model-help"
                />
                <Text id="magpie-model-help" type="secondary" size="small" className="spirit-settings-note">
                  填写 Magpie 中已启用的模型 ID。
                </Text>
              </section>

              <section>
                <label htmlFor="magpie-timeout"><Text strong>高级设置</Text></label>
                <div className="spirit-provider-timeout">
                  <Input id="magpie-timeout" value={timeoutMs} onChange={setTimeoutMs} suffix="ms" aria-label="请求超时时间" aria-describedby="magpie-timeout-help" />
                </div>
                <Text id="magpie-timeout-help" type="secondary" size="small" className="spirit-settings-note">请求超时时间，单位为毫秒；须大于 0。</Text>
              </section>

              {actionError ? <div className="spirit-settings-feedback spirit-settings-feedback--error" role="alert">{actionError}</div> : null}
              <div aria-live="polite" aria-atomic="true">
                {lastTest ? (
                  <div className={`spirit-settings-feedback spirit-settings-feedback--${lastTest.ok ? 'success' : 'error'}`}>
                    <Text strong>{lastTest.ok ? '最近测试成功' : '最近测试失败'}</Text>
                    <Text className="spirit-settings-note">{resultTitle(lastTest)}</Text>
                  </div>
                ) : null}
              </div>

              <Space wrap className="spirit-provider-actions">
                <Button loading={testing} onClick={handleTest}>测试连接</Button>
                <Button theme="solid" type="primary" loading={saving} onClick={handleSave}>保存</Button>
              </Space>
            </div>
          </Card>
        </div>
      </Spin>
    </div>
  );
}
