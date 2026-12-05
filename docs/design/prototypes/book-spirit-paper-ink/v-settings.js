/* 灵枢设置：对齐 SettingsPage + LlmProviderSettings（本机 Magpie 检测、模型选择、青玉连通状态、测试连接、未保存提醒） */
const ST = { dirty: false, detecting: false, testing: false, saving: false };

V.settings = () => {
  const p = D.provider;
  return `
  <div class="cr-head">
    <div style="display:flex;align-items:center;gap:12px">
      <button class="btn sm" type="button" data-view="shelf">← 返回书架</button>
      <div><div class="kicker">灵枢设置</div><h2 class="serif">灵枢模型接入</h2></div>
    </div>
    ${ST.dirty ? '<span class="ed-dirty">有未保存改动 · 离开将提醒</span>' : '<span class="st-jade"><i></i>已同步保存</span>'}
  </div>
  <div class="scale-note"><b>系统状态用青玉（Jade）</b>模型连通属于系统状态，使用青玉色而非灵光紫；修改地址或密钥会自动清除过期测试结果，保存期间锁定输入。</div>
  <div class="st-grid">
    <aside class="paper st-nav">
      <div class="kicker">设置目录</div>
      <div class="st-nav__item"><span>⚡</span>模型接入</div>
      <p class="small muted" style="margin:0">为书灵配置本机 Magpie 网关与默认模型，让新书构思、推演台与章节执笔有处落笔。</p>
    </aside>
    <section class="paper st-card" id="stForm">
      <div class="st-status">
        <div>
          ${p.connectionState === 'detected'
            ? `<span class="st-jade"><i></i>已检测到本机 Magpie（${U.esc(p.detectedVersion)}）</span>`
            : `<span class="st-fail"><i></i>未检测到本机 Magpie · 请确认网关已启动</span>`}
          <div class="small muted" style="margin-top:3px">
            ${p.lastTest ? (p.lastTest.ok ? `最近测试：连接成功 · ${p.lastTest.latencyMs}ms（${p.lastTest.at}）` : `最近测试失败：${U.esc(p.lastTest.error)}`) : '连接参数已变动，尚未重新测试'}
          </div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn sm" type="button" id="stDetect" ${ST.detecting ? 'disabled' : ''}>${ST.detecting ? '检测中…' : '自动检测 Magpie'}</button>
          <button class="btn sm" type="button" id="stTest" ${ST.testing ? 'disabled' : ''}>${ST.testing ? '测试中…' : '测试连接'}</button>
        </div>
      </div>

      <div class="f-grid">
        ${U.fInput('baseUrl', '网关地址（Base URL）', p.baseUrl, { req: true, span: true, placeholder: 'http://127.0.0.1:3425/v1' })}
        ${U.fInput('gatewayKey', 'Gateway Key（留空保留已存密钥）', p.gatewayKey, { type: 'password', placeholder: '••••••••••••（已安全保存）' })}
        ${U.fInput('timeoutMs', '请求超时（毫秒）', p.timeoutMs, { type: 'number', min: 10000, max: 600000 })}
        ${U.fSelect('model', '书灵默认模型', p.model, p.models.map((m) => [m.id, m.label]), { req: true, span: true })}
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--line);padding-top:14px">
        <span class="small muted">所有模型调用均经后端 Adapter 路由，前端不直连外部模型接口。</span>
        <button class="btn ink" type="button" id="stSave" ${ST.saving ? 'disabled' : ''}>${ST.saving ? '保存中…' : '保存模型配置'}</button>
      </div>
    </section>
  </div>`;
};

ST.rerender = () => { $('#view-settings').innerHTML = V.settings(); };
A.enter_settings = () => ST.rerender();

document.addEventListener('input', (e) => {
  if (!e.target.closest('#stForm')) return;
  const v = U.readForm($('#stForm'));
  if (v.baseUrl !== D.provider.baseUrl || v.gatewayKey !== D.provider.gatewayKey) D.provider.lastTest = null;
  Object.assign(D.provider, v);
  ST.dirty = true;
  ST.rerender();
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-settings')) return;
  if (e.target.id === 'stDetect') {
    ST.detecting = true; ST.rerender(); await wait(500);
    ST.detecting = false; D.provider.connectionState = 'detected'; D.provider.detectedVersion = 'Magpie 0.14.2';
    toast('已检测到本机 Magpie 0.14.2'); ST.rerender(); return;
  }
  if (e.target.id === 'stTest') {
    ST.testing = true; ST.rerender(); await wait(650);
    ST.testing = false;
    D.provider.lastTest = { ok: true, latencyMs: 520 + Math.floor(Math.random() * 240), at: '刚刚' };
    toast(`连接成功 · ${D.provider.lastTest.latencyMs}ms`); ST.rerender(); return;
  }
  if (e.target.id === 'stSave') {
    ST.saving = true; ST.rerender(); await wait(450);
    ST.saving = false; ST.dirty = false;
    toast('模型接入配置已保存'); ST.rerender();
  }
});
