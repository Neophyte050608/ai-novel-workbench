/* 世界档案统一视图：覆盖 势力关系 / 物种谱系 / 世界规则 / 通用设定 / 能力与道具
   v5：右侧档案默认阅读态，支持单字段原地改字/原地请书灵 + 整页原地执笔态；仅新增/删除用居中轻弹窗 */
const WD = {
  kind: 'factions', assetTab: 'storyItems', q: '', canon: '', sel: {},
  fullEdit: false, dirty: false, guardExit: false, editingKey: null, aiSuggest: null,
};

WD.configs = {
  factions: {
    nav: 'factions', kicker: '世界脉络', title: '势力关系', desc: '管理小说中的组织、宗门、官府机构及其理念、成员与冲突。',
    glyph: '势', band: 'sigil', bandLabel: '印信', addLabel: '新增势力', nameKey: 'name',
    list: () => D.factions,
    meta: (x) => `${x.factionType} · ${x.narrativeRole || x.status}`,
    strip: (x) => [['类型', x.factionType], ['叙事定位', x.narrativeRole], ['存续状态', x.status], ['可见性', x.visibility]],
    fields: [['summary', '简介'], ['ideology', '核心理念'], ['goal', '当前目标'], ['structure', '组织架构'], ['resources', '掌握资源']],
    sub: (x) => `<h4 class="det-g">关联成员与据点</h4><div class="sub-locs">${(x.members || []).map((m) => `<span class="tag">${U.esc(m)}</span>`).join('')}${(x.locations || []).map((l) => `<span class="tag gold">地 · ${U.esc(l)}</span>`).join('')}</div>`,
    form: (x) => [
      ['name', '势力名称', x?.name || '', 'input', { req: true }],
      ['factionType', '势力类型', x?.factionType || '宗门', 'input'],
      ['narrativeRole', '叙事定位', x?.narrativeRole || '', 'input'],
      ['status', '存续状态', x?.status || '存续', 'select', ['存续', '隐匿', '分裂', '覆灭']],
      ['visibility', '可见性', x?.visibility || '公开', 'select', ['公开', '隐秘', '传说']],
      ['importance', '重要度', x?.importance ?? 5, 'range'],
      ['canonStatus', '正史状态', x?.canonStatus || 'draft', 'select', [['draft', '草稿'], ['confirmed', '已确认'], ['archived', '已归档']]],
      ['summary', '简介', x?.summary || '', 'text'],
      ['ideology', '核心理念', x?.ideology || '', 'text'],
      ['goal', '当前目标', x?.goal || '', 'text'],
      ['structure', '组织架构', x?.structure || '', 'text'],
      ['resources', '掌握资源', x?.resources || '', 'text'],
    ],
  },
  species: {
    nav: 'species', kicker: '世界脉络', title: '物种谱系', desc: '管理族群、异种、灵物与造物的生态、特征与固有能力。',
    glyph: '物', band: 'lineage', bandLabel: '谱牒', addLabel: '新增物种', nameKey: 'name',
    list: () => D.species,
    meta: (x) => `${x.speciesType} · ${x.rarity}`,
    strip: (x) => [['物种类型', x.speciesType], ['稀有度', x.rarity], ['存续状态', x.status], ['可见性', x.visibility]],
    fields: [['summary', '简介'], ['appearance', '外貌特征'], ['lifespan', '寿元与周期'], ['socialStructure', '社会结构'], ['traits', '显著特质'], ['abilities', '固有能力']],
    form: (x) => [
      ['name', '物种名称', x?.name || '', 'input', { req: true }],
      ['speciesType', '物种类型', x?.speciesType || '异族血脉', 'input'],
      ['rarity', '稀有度', x?.rarity || '少见', 'select', ['常见', '少见', '罕见', '极稀', '传说']],
      ['status', '存续状态', x?.status || '存续', 'select', ['存续', '濒危', '灭绝']],
      ['visibility', '可见性', x?.visibility || '隐秘', 'select', ['公开', '隐秘', '传说']],
      ['importance', '重要度', x?.importance ?? 5, 'range'],
      ['canonStatus', '正史状态', x?.canonStatus || 'draft', 'select', [['draft', '草稿'], ['confirmed', '已确认']]],
      ['summary', '简介', x?.summary || '', 'text'],
      ['appearance', '外貌特征', x?.appearance || '', 'text'],
      ['lifespan', '寿元与周期', x?.lifespan || '', 'input', { span: true }],
      ['traits', '显著特质', x?.traits || '', 'text'],
      ['abilities', '固有能力', x?.abilities || '', 'text'],
    ],
  },
  rules: {
    nav: 'rules', kicker: '法度器物', title: '世界规则', desc: '维护硬规则、触发条件、代价、例外与违背后果，是书灵一致性检查的底线。',
    glyph: '界', band: 'law', bandLabel: '律令', addLabel: '新增规则', nameKey: 'title',
    list: () => D.rules,
    meta: (x) => `${x.ruleType} · ${x.priority}`,
    strip: (x) => [['规则类型', x.ruleType], ['分类', x.category], ['优先级', x.priority], ['可见性', x.visibility]],
    callout: (x) => `<div class="wd-rule-box">
      <div class="wd-callout"><b>规则代价（不可违逆）</b><span class="serif">${U.esc(x.cost || '未填写代价')}</span></div>
      <div class="wd-callout gold"><b>违背后果</b><span class="serif">${U.esc(x.violationConsequence || '未填写违背后果')}</span></div>
    </div>`,
    fields: [['summary', '律令摘要'], ['condition', '触发条件'], ['effect', '生效结果'], ['exception', '例外情形']],
    form: (x) => [
      ['title', '规则标题', x?.title || '', 'input', { req: true }],
      ['ruleType', '规则类型', x?.ruleType || '世界法则', 'input'],
      ['category', '规则分类', x?.category || '命名与存在', 'input'],
      ['priority', '优先级', x?.priority || '高', 'select', ['核心硬规则', '高', '中', '低']],
      ['visibility', '可见性', x?.visibility || '隐秘', 'select', ['公开', '隐秘', '传说']],
      ['importance', '重要度', x?.importance ?? 7, 'range'],
      ['canonStatus', '正史状态', x?.canonStatus || 'draft', 'select', [['draft', '草稿'], ['confirmed', '已确认']]],
      ['summary', '律令摘要', x?.summary || '', 'text'],
      ['condition', '触发条件', x?.condition || '', 'text'],
      ['effect', '生效结果', x?.effect || '', 'text'],
      ['cost', '代价', x?.cost || '', 'text'],
      ['exception', '例外情形', x?.exception || '', 'text'],
      ['violationConsequence', '违背后果', x?.violationConsequence || '', 'text'],
    ],
  },
  worldItems: {
    nav: 'worldItems', kicker: '法度器物', title: '通用设定', desc: '收录体系、历史、文化、概念与社会制度等世界素材。',
    glyph: '设', band: 'name', bandLabel: '杂记', addLabel: '新增设定', nameKey: 'name',
    list: () => D.worldItems,
    meta: (x) => `${{ system: '体系', history: '历史', culture: '文化', concept: '概念', social_system: '社会制度', custom: '自定义' }[x.type] || x.type} · ${x.visibility}`,
    strip: (x) => [['设定分类', { system: '体系', history: '历史', culture: '文化', concept: '概念', social_system: '社会制度', custom: '自定义' }[x.type] || x.type], ['可见性', x.visibility], ['标签', x.tags || '—'], ['重要度', `${x.importance} / 10`]],
    fields: [['summary', '概要'], ['content', '设定正文']],
    form: (x) => [
      ['name', '设定名称', x?.name || '', 'input', { req: true }],
      ['type', '设定分类', x?.type || 'system', 'select', [['system', '体系'], ['history', '历史'], ['culture', '文化'], ['concept', '概念'], ['social_system', '社会制度'], ['custom', '自定义']]],
      ['visibility', '可见性', x?.visibility || '公开', 'select', ['公开', '隐秘', '传说']],
      ['tags', '标签', x?.tags || '', 'input'],
      ['importance', '重要度', x?.importance ?? 6, 'range'],
      ['canonStatus', '正史状态', x?.canonStatus || 'draft', 'select', [['draft', '草稿'], ['confirmed', '已确认']]],
      ['summary', '概要', x?.summary || '', 'text'],
      ['content', '设定正文', x?.content || '', 'text'],
    ],
  },
  storyItems: {
    nav: 'assets', kicker: '法度器物', title: '能力与道具 · 关键道具', desc: '管理故事中的关键法器、信物、典籍及其代价、限制条件与归属。',
    glyph: '器', band: 'item', bandLabel: '器物签', addLabel: '新增道具', nameKey: 'name',
    list: () => D.storyItems,
    meta: (x) => `${x.itemType} · 持有：${x.owner || '无主'}`,
    strip: (x) => [['道具类型', x.itemType], ['持有者', x.owner || '—'], ['当前位置', x.location || '—'], ['可见性', x.visibility]],
    callout: (x) => `<div class="wd-rule-box">
      <div class="wd-callout"><b>使用代价</b><span class="serif">${U.esc(x.cost || '无')}</span></div>
      <div class="wd-callout gold"><b>限制条件</b><span class="serif">${U.esc(x.limitation || '无')}</span></div>
    </div>`,
    fields: [['summary', '简介'], ['origin', '来源与来历'], ['appearance', '形制外观'], ['function', '主要功能'], ['effect', '具体效果']],
    form: (x) => [
      ['name', '道具名称', x?.name || '', 'input', { req: true }],
      ['itemType', '道具类型', x?.itemType || '器物', 'input'],
      ['owner', '当前持有者', x?.owner || '', 'input'],
      ['location', '当前位置', x?.location || '', 'input'],
      ['visibility', '可见性', x?.visibility || '隐秘', 'select', ['公开', '隐秘', '传说']],
      ['importance', '重要度', x?.importance ?? 6, 'range'],
      ['canonStatus', '正史状态', x?.canonStatus || 'draft', 'select', [['draft', '草稿'], ['confirmed', '已确认']]],
      ['summary', '简介', x?.summary || '', 'text'],
      ['origin', '来源与来历', x?.origin || '', 'text'],
      ['appearance', '形制外观', x?.appearance || '', 'text'],
      ['function', '主要功能', x?.function || '', 'text'],
      ['cost', '使用代价', x?.cost || '', 'text'],
      ['limitation', '限制条件', x?.limitation || '', 'text'],
    ],
  },
  abilities: {
    nav: 'assets', kicker: '法度器物', title: '能力与道具 · 术法能力', desc: '维护人物术法、血脉异能、禁术的触发条件、代价、限制条件与克制手段。',
    glyph: '术', band: 'item', bandLabel: '能力签', addLabel: '新增能力', nameKey: 'name',
    list: () => D.abilities,
    meta: (x) => `${x.abilityType} · ${x.narrativeRole || ''}`,
    strip: (x) => [['能力类型', x.abilityType], ['叙事定位', x.narrativeRole || '—'], ['来源', x.source || '—'], ['可见性', x.visibility]],
    callout: (x) => `<div class="wd-rule-box">
      <div class="wd-callout"><b>施展代价</b><span class="serif">${U.esc(x.cost || '无')}</span></div>
      <div class="wd-callout gold"><b>限制条件</b><span class="serif">${U.esc(x.limitation || '无')}</span></div>
    </div>`,
    fields: [['summary', '简介'], ['condition', '触发条件'], ['effect', '生效效果'], ['progression', '进阶路线'], ['countermeasure', '克制与反制']],
    form: (x) => [
      ['name', '能力名称', x?.name || '', 'input', { req: true }],
      ['abilityType', '能力类型', x?.abilityType || '异能', 'input'],
      ['narrativeRole', '叙事定位', x?.narrativeRole || '', 'input'],
      ['source', '能力来源', x?.source || '', 'input'],
      ['visibility', '可见性', x?.visibility || '隐秘', 'select', ['公开', '隐秘', '传说']],
      ['importance', '重要度', x?.importance ?? 6, 'range'],
      ['canonStatus', '正史状态', x?.canonStatus || 'draft', 'select', [['draft', '草稿'], ['confirmed', '已确认']]],
      ['summary', '简介', x?.summary || '', 'text'],
      ['condition', '触发条件', x?.condition || '', 'text'],
      ['effect', '生效效果', x?.effect || '', 'text'],
      ['cost', '施展代价', x?.cost || '', 'text'],
      ['limitation', '限制条件', x?.limitation || '', 'text'],
      ['progression', '进阶路线', x?.progression || '', 'text'],
      ['countermeasure', '克制与反制', x?.countermeasure || '', 'text'],
    ],
  },
};

WD.cfg = () => WD.configs[WD.kind === 'assets' ? WD.assetTab : WD.kind] || WD.configs.factions;
WD.renderFields = (cfg, item) => cfg.form(item).map(([k, l, val, type, extra]) => {
  if (type === 'select') return U.fSelect(k, l, val, extra);
  if (type === 'range') return U.fRange(k, l, val);
  if (type === 'text') return U.fText(k, l, val, { rows: 3 });
  return U.fInput(k, l, val, extra || {});
}).join('');

/* 新增记录：保留居中轻弹窗 */
WD.openCreateDialog = () => {
  const cfg = WD.cfg();
  U.dialog({
    title: cfg.addLabel,
    subtitle: '新建档案用居中轻弹窗；已有档案直接在右侧纸页原地编辑',
    size: 'standard',
    body: `<div class="f-grid" id="wdForm">${WD.renderFields(cfg, null)}</div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="wdSave">创建记录</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#wdSave', m).onclick = () => {
        const v = U.readForm($('#wdForm', m));
        if (!(v[cfg.nameKey] || '').trim()) { toast('请填写名称/标题'); return; }
        const arr = cfg.list(), ni = { id: `wd_${Date.now()}`, ...v };
        arr.unshift(ni); WD.sel[WD.kind === 'assets' ? WD.assetTab : WD.kind] = ni.id; WD.fullEdit = false;
        U.dialog.close(); toast('已新增记录'); WD.rerender();
      };
    },
  });
};

V.world = () => {
  const cfg = WD.cfg();
  const key = WD.kind === 'assets' ? WD.assetTab : WD.kind;
  const all = cfg.list();
  const list = all.filter((x) => (!WD.q || String(x[cfg.nameKey] || '').includes(WD.q) || String(x.summary || '').includes(WD.q)) && (!WD.canon || x.canonStatus === WD.canon));
  const cur = list.find((x) => x.id === WD.sel[key]) || list[0];
  if (cur) WD.sel[key] = cur.id;
  const filled = cur ? cfg.fields.filter(([k]) => cur[k]) : [];
  const empty = cur ? cfg.fields.filter(([k]) => !cur[k]) : [];
  const roOpts = { idPrefix: 'w', editingKey: WD.editingKey, aiSuggest: WD.aiSuggest };
  const keepEmptyOpen = empty.some(([k]) => k === WD.editingKey || k === WD.aiSuggest?.key);

  return V.shell(cfg.nav, `
  ${V.moduleHead(cfg.kicker, cfg.title, cfg.desc, `<button class="btn light" type="button" id="wdToStudio">去推演台联动生成</button><button class="btn ink" type="button" id="wdAdd">${cfg.addLabel}</button>`, '所有世界实体共享同一套纸页与原地执笔机制：点任意字段即可原地改字或请书灵补写，大修点「整页执笔态」，不遮挡左侧档案目录。')}
  ${WD.kind === 'assets' ? `<div class="paper wd-switch">
    <div class="seg">
      <button type="button" class="${WD.assetTab === 'storyItems' ? 'on' : ''}" data-wd-asset="storyItems">关键道具（${D.storyItems.length}）</button>
      <button type="button" class="${WD.assetTab === 'abilities' ? 'on' : ''}" data-wd-asset="abilities">术法能力（${D.abilities.length}）</button>
    </div>
    <span class="small muted">对齐 AssetsModule 双切条</span>
  </div>` : ''}
  <div class="ro-bar paper">
    <input class="ro-search" id="wdQ" placeholder="搜索名称或摘要关键词" value="${U.esc(WD.q)}">
    <select id="wdCanon"><option value="">全部正史状态</option><option value="confirmed" ${WD.canon === 'confirmed' ? 'selected' : ''}>已确认</option><option value="draft" ${WD.canon === 'draft' ? 'selected' : ''}>草稿</option></select>
    <span class="grow"></span>
    <span class="small muted">共 ${list.length} 条</span>
  </div>
  <div class="ro-layout">
    <div class="ro-col paper"><div class="ro-list">
      ${list.length ? list.map((x) => `<button type="button" class="ro-row ${cur?.id === x.id ? 'on' : ''}" data-wd-id="${x.id}">
        <span class="ro-glyph ${x.importance >= 8 ? 'core' : ''}">${cfg.glyph}</span>
        <span class="ro-main"><span class="ro-name">${U.esc(x[cfg.nameKey])}</span><span class="ro-meta">${U.esc(cfg.meta(x))}</span></span>
        <span class="ro-side">${U.ticks(x.importance || 0)}${U.canon(x.canonStatus)}</span>
      </button>`).join('') : `<div class="ro-empty"><b class="serif">没有匹配记录</b><button class="btn sm ink" type="button" id="wdAddEmpty">${cfg.addLabel}</button></div>`}
    </div></div>
    <div class="ro-det paper" id="wdDet">
      ${cur ? (WD.fullEdit ? `
        ${U.inlineEditBar({ title: `${cfg.title.split(' · ').pop()} · ${cur[cfg.nameKey]}`, dirty: WD.dirty, saveId: 'wdFullSave', cancelId: 'wdFullCancel' })}
        <div class="in-guard-inline" id="wdGuard" style="margin-bottom:12px" ${WD.guardExit ? '' : 'hidden'}><b>有未保存改动</b><span>放弃修改并退出执笔态？</span><span class="grow"></span><button class="btn sm" type="button" id="wdGuardStay">继续执笔</button><button class="btn sm seal" type="button" id="wdGuardDrop">放弃退出</button></div>
        <form class="f-grid" id="wdFullForm">${WD.renderFields(cfg, cur)}</form>
      ` : `
        <div class="ent__band ${cfg.band}" style="margin:-18px -22px 14px"><span class="glyph">${cfg.glyph}</span>${cfg.bandLabel} · ${U.esc(cfg.title)}</div>
        <div class="det-h">
          <div class="grow"><h2>${U.esc(cur[cfg.nameKey])}</h2><div class="small muted">${U.esc(cfg.meta(cur))}</div></div>
          ${U.canon(cur.canonStatus, true)}
          <button class="btn sm" type="button" id="wdEnterEdit">整页执笔态</button>
          <button class="btn sm ghost" type="button" id="wdDel">删除</button>
        </div>
        <div class="det-strip">${cfg.strip(cur).map(([k, v]) => `<div><dt>${k}</dt><dd>${U.esc(v || '—')}</dd></div>`).join('')}</div>
        ${cfg.callout ? cfg.callout(cur) : ''}
        <h4 class="det-g">详细档案 <span class="muted small">已填 ${filled.length}/${cfg.fields.length}</span></h4>
        ${filled.map(([k, l]) => U.reading(k, l, cur[k], roOpts)).join('')}
        ${U.emptyGroup(empty, { ...roOpts, open: keepEmptyOpen })}
        ${cfg.sub ? cfg.sub(cur) : ''}
      `) : '<div class="ro-empty"><b class="serif">未选择记录</b></div>'}
    </div>
  </div>`);
};

WD.rerender = () => {
  $('#view-world').innerHTML = V.world();
  const f = $('#wdFullForm'); if (f) U.bindCounters(f);
};
A.enter_world = () => { WD.fullEdit = false; WD.editingKey = null; WD.aiSuggest = null; WD.rerender(); };

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-world')) return;
  if (e.target.id === 'wdQ') { WD.q = e.target.value.trim(); WD.rerender(); return; }
  if (e.target.closest('#wdFullForm') && !WD.dirty) { WD.dirty = true; $('#wdDet .in-bar')?.classList.add('is-dirty'); }
  if (e.target.dataset.inInput) {
    const cnt = $(`#wdDet [data-cnt-for="in_${e.target.dataset.inInput}"]`);
    if (cnt) cnt.textContent = `${U.len(e.target.value).toLocaleString()} 字`;
  }
});
document.addEventListener('change', (e) => { if (e.target.id === 'wdCanon') { WD.canon = e.target.value; WD.rerender(); } });
document.addEventListener('dblclick', (e) => {
  const dbl = e.target.closest('#wdDet [data-in-dbl]');
  if (dbl && !WD.fullEdit) { WD.editingKey = dbl.dataset.inDbl; WD.rerender(); $(`#wdDet [data-in-input="${WD.editingKey}"]`)?.focus(); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-world')) return;
  if (e.target.id === 'wdToStudio') { PR.stage = 'world'; PR.beat = 3; go('prep'); return; }
  const as = e.target.closest('[data-wd-asset]'); if (as) { WD.assetTab = as.dataset.wdAsset; WD.fullEdit = false; WD.editingKey = null; WD.aiSuggest = null; WD.rerender(); return; }
  const r = e.target.closest('[data-wd-id]'); if (r) { WD.sel[WD.kind === 'assets' ? WD.assetTab : WD.kind] = r.dataset.wdId; WD.fullEdit = false; WD.dirty = false; WD.editingKey = null; WD.aiSuggest = null; WD.rerender(); replay($('#wdDet'), 'anim-page-turn'); return; }
  if (e.target.id === 'wdAdd' || e.target.id === 'wdAddEmpty') { WD.openCreateDialog(); return; }
  const cfg = WD.cfg(), key = WD.kind === 'assets' ? WD.assetTab : WD.kind;
  const cur = cfg.list().find((x) => x.id === WD.sel[key]);
  if (!cur) return;

  const ie = e.target.closest('[data-in-edit]');
  if (ie) { WD.editingKey = ie.dataset.inEdit; WD.rerender(); $(`#wdDet [data-in-input="${WD.editingKey}"]`)?.focus(); return; }
  if (e.target.closest('[data-in-cancel]')) { WD.editingKey = null; WD.rerender(); return; }
  const isv = e.target.closest('[data-in-save]');
  if (isv) {
    const k = isv.dataset.inSave, el = $(`#wdDet [data-in-input="${k}"]`);
    if (el) cur[k] = el.value;
    WD.editingKey = null; WD.rerender();
    const row = $(`#wdDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast('已原地落墨保存'); return;
  }
  const ia = e.target.closest('[data-in-ai]');
  if (ia) {
    const k = ia.dataset.inAi, lb = cfg.fields.find(([x]) => x === k)?.[1] || k;
    WD.editingKey = null; WD.aiSuggest = { key: k, loading: true, text: '' }; WD.rerender();
    await wait(460);
    WD.aiSuggest = { key: k, loading: false, text: U.aiDraftForField(lb, cur[k], cur[cfg.nameKey]) };
    WD.rerender(); return;
  }
  const iap = e.target.closest('[data-in-ai-apply]');
  if (iap) {
    const k = iap.dataset.inAiApply, el = $(`#wdDet [data-in-ai-text="${k}"]`);
    if (el) cur[k] = el.value;
    WD.aiSuggest = null; WD.rerender();
    const row = $(`#wdDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast('已落墨采用灵稿'); return;
  }
  if (e.target.closest('[data-in-ai-discard]')) { WD.aiSuggest = null; WD.rerender(); return; }

  if (e.target.id === 'wdEnterEdit') { WD.fullEdit = true; WD.dirty = false; WD.guardExit = false; WD.editingKey = null; WD.aiSuggest = null; WD.rerender(); return; }
  if (e.target.id === 'wdFullSave') {
    const v = U.readForm($('#wdFullForm'));
    if (!(v[cfg.nameKey] || '').trim()) { toast('请填写名称/标题'); return; }
    Object.assign(cur, v); WD.fullEdit = false; WD.dirty = false; WD.guardExit = false;
    toast('已原地保存修改'); WD.rerender(); return;
  }
  if (e.target.id === 'wdFullCancel') {
    if (WD.dirty) { WD.guardExit = true; const g = $('#wdGuard'); if (g) g.hidden = false; return; }
    WD.fullEdit = false; WD.rerender(); return;
  }
  if (e.target.id === 'wdGuardStay') { WD.guardExit = false; const g = $('#wdGuard'); if (g) g.hidden = true; return; }
  if (e.target.id === 'wdGuardDrop') { WD.fullEdit = false; WD.dirty = false; WD.guardExit = false; WD.rerender(); return; }
  if (e.target.id === 'wdDel') {
    U.confirmDanger(`确认删除「${cur[cfg.nameKey]}」？`, '删除后该记录将从当前小说档案中软删除。', () => {
      const arr = cfg.list(), idx = arr.indexOf(cur);
      if (idx >= 0) arr.splice(idx, 1);
      WD.sel[key] = null; WD.fullEdit = false; toast('已删除记录'); WD.rerender();
    });
  }
});
