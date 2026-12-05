/* 人物档案：128 位人物 + 原地单字段执笔 / 原地请书灵润色 / 整页原地执笔态（保留左侧名录） + 新增/子资源/删除用居中轻弹窗 */
const RO = {
  q: '', kind: '', life: '', imp: '', canon: '', sort: 'imp', view: 'list', sel: 'c0', tab: 'overview', fold: { 0: true },
  fullEdit: false, dirty: false, guardExit: false, editingKey: null, aiSuggest: null,
};
RO.tiers = [[8, 10, '核心'], [5, 7, '要角'], [1, 4, '配角'], [0, 0, '路人']];
RO.fieldsSetting = [['personality', '性格'], ['motivation', '动机'], ['background', '背景经历'], ['appearance', '外貌'], ['voiceStyle', '语言风格'], ['arc', '人物弧光']];
RO.roleTypeOptions = [['protagonist', '主角'], ['antagonist', '核心对手'], ['mentor', '导师/引路人'], ['supporting', '重要配角'], ['minor', '次要人物']];
RO.labelOf = (k) => RO.fieldsSetting.find(([x]) => x === k)?.[1] || k;

/* ---------- 新增人物：保留居中轻弹窗 ---------- */
RO.openCreateDialog = () => {
  U.dialog({
    title: '新增人物',
    subtitle: '新建空白对象用居中轻弹窗；已有档案直接在右侧纸页原地编辑',
    size: 'standard',
    body: `<div class="f-stack" id="roCreateForm">
      <div class="f-grid f-grid--3">
        ${U.fInput('name', '姓名', '', { req: true, placeholder: '例如：沈砚' })}
        ${U.fInput('aliases', '别名（顿号分隔）', '', { placeholder: '例如：柳七、阿砚' })}
        ${U.fSelect('roleType', '故事定位', 'supporting', RO.roleTypeOptions)}
        ${U.fInput('kind', '族群 / 类型', '人类')}
        ${U.fInput('role', '角色标签', '配角')}
        ${U.fSelect('lifeStatus', '生命状态', '存活', ['存活', '已故', '失踪', '未知'])}
        ${U.fSelect('canonStatus', '正史状态', 'draft', [['draft', '草稿'], ['confirmed', '已确认'], ['archived', '已归档']])}
        ${U.fRange('importance', '重要度（决定名录分层）', 5)}
      </div>
      <div class="f-grid">
        ${U.fText('personality', '性格', '', { rows: 2 })}
        ${U.fText('motivation', '动机', '', { rows: 2 })}
      </div>
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="roCreateSave">创建人物</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#roCreateSave', m).onclick = () => {
        const v = U.readForm($('#roCreateForm', m));
        if (!v.name?.trim()) { toast('请填写人物姓名'); return; }
        v.aliases = v.aliases ? v.aliases.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean) : [];
        const nc = { id: `c${D.characters.length}`, ...v, faction: '', currentState: null, identityCount: 0, stateCount: 0, identities: [], states: [], relCount: 0, updatedAt: '刚刚', firstChapter: 1 };
        D.characters.unshift(nc); D.charById[nc.id] = nc;
        RO.sel = nc.id; RO.tab = 'overview'; RO.fullEdit = false; RO.editingKey = null;
        U.dialog.close(); toast(`已创建人物「${v.name}」`); RO.refresh();
      };
    },
  });
};

RO.openIdentityDialog = (c, item) => {
  const isEdit = Boolean(item);
  U.dialog({
    title: isEdit ? `编辑身份 · ${c.name}` : `新增人物身份 · ${c.name}`,
    size: 'standard',
    body: `<div class="f-grid" id="roIdForm">
      ${U.fInput('title', '身份标题', item?.title || '', { req: true, span: true, placeholder: '例如：天机阁外门抄书人' })}
      ${U.fSelect('type', '身份类型', item?.type || '公开身份', ['公开身份', '隐秘身份', '化名', '旧职'])}
      ${U.fRange('importance', '重要度', item?.importance ?? 6)}
      ${U.fInput('startsAt', '起始章节/时间', item?.startsAt || '第 1 章')}
      ${U.fInput('endsAt', '结束章节/时间', item?.endsAt || '', { placeholder: '留空表示持续至今' })}
      ${U.fText('description', '身份说明', item?.description || '', { rows: 3 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="roIdSave">保存身份</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#roIdSave', m).onclick = () => {
        const v = U.readForm($('#roIdForm', m));
        if (!v.title?.trim()) { toast('请填写身份标题'); return; }
        v.isPublic = v.type === '公开身份';
        if (isEdit) Object.assign(item, v);
        else { (c.identities ||= []).unshift({ id: `id_${Date.now()}`, ...v }); c.identityCount = c.identities.length; }
        U.dialog.close(); toast('人物身份已保存'); RO.refresh();
      };
    },
  });
};

RO.openStateDialog = (c, item) => {
  const isEdit = Boolean(item);
  U.dialog({
    title: isEdit ? `编辑阶段状态 · ${c.name}` : `新增阶段状态 · ${c.name}`,
    size: 'standard',
    body: `<div class="f-grid" id="roStForm">
      ${U.fInput('stage', '阶段名称', item?.stage || '', { req: true, placeholder: '例如：入阁 / 负伤' })}
      ${U.fInput('chapter', '关联章号', item?.chapter ?? 3, { type: 'number', min: 1 })}
      ${U.fInput('location', '所在位置', item?.location || '雾港城·东市')}
      ${U.fInput('emotionalState', '情绪状态', item?.emotionalState || '警惕')}
      ${U.fInput('goal', '当前目标', item?.goal || '', { span: true })}
      ${U.fText('knownSecrets', '已知秘密 / 状态备注', item?.knownSecrets || '', { rows: 3 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="roStSave">保存状态</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#roStSave', m).onclick = () => {
        const v = U.readForm($('#roStForm', m));
        if (!v.stage?.trim()) { toast('请填写阶段名称'); return; }
        if (isEdit) Object.assign(item, v);
        else { (c.states ||= []).push({ id: `st_${Date.now()}`, ...v }); c.stateCount = c.states.length; }
        c.currentState = { 位置: v.location, 情绪: v.emotionalState, 目标: v.goal || '—' };
        U.dialog.close(); toast('阶段状态已保存'); RO.refresh();
      };
    },
  });
};

/* ---------- 整页原地执笔态（在右侧档案页内直接展开表单，左侧名录保持可见） ---------- */
RO.renderFullEdit = (c) => `
  ${U.inlineEditBar({ title: `人物档案 · ${c.name}`, dirty: RO.dirty, saveId: 'roFullSave', cancelId: 'roFullCancel', hint: '左侧 128 人名录保持可见，可随时核对同辈人物' })}
  <div class="in-guard-inline" id="roGuard" style="margin-bottom:12px" ${RO.guardExit ? '' : 'hidden'}>
    <b>有未保存改动</b><span>放弃后会还原当前人物档案，确认退出执笔态吗？</span><span class="grow"></span>
    <button class="btn sm" type="button" id="roGuardStay">继续执笔</button>
    <button class="btn sm seal" type="button" id="roGuardDrop">放弃并退出</button>
  </div>
  <form class="f-stack in-sheet" id="roFullForm" style="padding:0;border:0;box-shadow:none;background:transparent">
    <div class="f-group"><div class="f-group__h">基础信息</div>
      <div class="f-grid f-grid--3">
        ${U.fInput('name', '姓名', c.name, { req: true })}
        ${U.fInput('aliases', '别名（顿号分隔）', (c.aliases || []).join('、'))}
        ${U.fSelect('roleType', '故事定位', c.roleType || 'supporting', RO.roleTypeOptions)}
        ${U.fInput('kind', '族群 / 类型', c.kind || '人类')}
        ${U.fInput('role', '角色标签', c.role || '配角')}
        ${U.fSelect('lifeStatus', '生命状态', c.lifeStatus || '存活', ['存活', '已故', '失踪', '未知'])}
        ${U.fSelect('canonStatus', '正史状态', c.canonStatus || 'draft', [['draft', '草稿'], ['confirmed', '已确认'], ['archived', '已归档']])}
        ${U.fRange('importance', '重要度', c.importance ?? 5)}
      </div>
    </div>
    <div class="f-group"><div class="f-group__h">人物设定</div>
      <div class="f-grid">
        ${U.fText('personality', '性格', c.personality || '', { rows: 3 })}
        ${U.fText('motivation', '动机', c.motivation || '', { rows: 3 })}
        ${U.fText('background', '背景经历', c.background || '', { rows: 5, tall: true })}
        ${U.fText('appearance', '外貌', c.appearance || '', { rows: 3 })}
        ${U.fText('voiceStyle', '语言风格', c.voiceStyle || '', { rows: 2 })}
        ${U.fText('arc', '人物弧光', c.arc || '', { rows: 3 })}
      </div>
    </div>
  </form>`;

RO.filtered = () => {
  const q = RO.q.trim();
  const list = D.characters.filter((c) => (!q || c.name.includes(q) || (c.aliases || []).some((a) => a.includes(q)) || c.role.includes(q) || (c.faction || '').includes(q) || (c.personality || '').includes(q))
    && (!RO.kind || c.kind === RO.kind) && (!RO.life || c.lifeStatus === RO.life) && (!RO.canon || c.canonStatus === RO.canon)
    && (!RO.imp || (RO.imp === 'high' ? c.importance >= 7 : c.importance < 7)));
  const by = { imp: (a, b) => b.importance - a.importance || a.name.localeCompare(b.name, 'zh'), name: (a, b) => a.name.localeCompare(b.name, 'zh'), upd: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) };
  return list.sort(by[RO.sort]);
};
RO.mark = (s) => (RO.q && s.includes(RO.q) ? U.esc(s).replace(U.esc(RO.q), `<mark>${U.esc(RO.q)}</mark>`) : U.esc(s));
RO.row = (c) => `<button class="ro-row ${c.id === RO.sel ? 'on' : ''} ${c.canonStatus === 'archived' ? 'is-archived' : ''}" data-cid="${c.id}">
  <span class="ro-glyph ${c.importance >= 8 ? 'core' : ''}">${U.esc(c.name[0])}</span>
  <span class="ro-main"><span class="ro-name">${RO.mark(c.name)}${U.life(c.lifeStatus)}</span><span class="ro-meta">${U.esc(c.role)} · ${U.esc(c.kind)}</span></span>
  <span class="ro-side">${U.ticks(c.importance)}${U.canon(c.canonStatus)}</span></button>`;

RO.roster = () => {
  const list = RO.filtered();
  if (!list.length) return `<div class="ro-empty"><b class="serif">没有符合条件的人物</b><span class="small muted">调整搜索词或清除筛选条件后再试。</span><button class="btn sm" data-ro-clear>清除筛选</button></div>`;
  if (RO.view === 'grid') return `<div class="ro-grid">${list.map((c) => `<button class="ro-card paper ${c.id === RO.sel ? 'on' : ''}" data-cid="${c.id}"><span class="ro-card__top">${U.canon(c.canonStatus)}${U.ticks(c.importance)}</span><b class="serif">${RO.mark(c.name)}${U.life(c.lifeStatus)}</b><span class="small muted">${U.esc(c.role)} · ${U.esc(c.kind)}</span><span class="ro-card__p small">${U.esc(c.personality || c.motivation || '尚无性格与动机')}</span></button>`).join('')}</div>`;
  if (RO.sort !== 'imp') return `<div class="ro-list">${list.map(RO.row).join('')}</div>`;
  return RO.tiers.map(([lo, hi, name]) => {
    const items = list.filter((c) => c.importance >= lo && c.importance <= hi);
    if (!items.length) return '';
    const folded = RO.fold[lo] && !RO.q;
    return `<div class="ro-tier ${folded ? 'is-folded' : ''}"><button class="ro-tier__h" data-tier="${lo}"><span class="serif">${name}</span><span class="muted small">重要度 ${lo === hi ? lo : `${lo}–${hi}`} · ${items.length} 位</span><i class="chev"></i></button>
      ${folded ? '' : `<div class="ro-list">${items.map(RO.row).join('')}</div>`}</div>`;
  }).join('');
};

RO.detail = () => {
  const c = D.charById[RO.sel] || D.characters[0];
  if (!c) return '<div class="ro-empty"><b class="serif">暂无人物</b></div>';
  RO.sel = c.id;
  if (RO.fullEdit) return RO.renderFullEdit(c);
  const rels = D.relationships.filter((r) => r.a === c.id || r.b === c.id);
  const ids = c.identities || [], sts = c.states || [];
  const tabs = [['overview', '概览'], ['identities', `身份 ${ids.length}`], ['states', `阶段状态 ${sts.length}`], ['relations', `关系记录 ${rels.length}`]];
  let body = '';
  if (RO.tab === 'overview') {
    const filled = RO.fieldsSetting.filter(([k]) => c[k]), empty = RO.fieldsSetting.filter(([k]) => !c[k]);
    const roOpts = { idPrefix: 'c', editingKey: RO.editingKey, aiSuggest: RO.aiSuggest };
    const keepEmptyOpen = empty.some(([k]) => k === RO.editingKey || k === RO.aiSuggest?.key);
    body = `<div class="det-strip">
        <div><dt>类型</dt><dd>${U.esc(c.kind)}</dd></div><div><dt>定位</dt><dd>${U.esc(c.role)}</dd></div><div><dt>重要度</dt><dd>${U.ticks(c.importance)} ${c.importance}</dd></div>
        <div><dt>生命状态</dt><dd>${U.esc(c.lifeStatus)}</dd></div><div><dt>正史</dt><dd>${U.canon(c.canonStatus, true)}</dd></div><div><dt>别名</dt><dd>${(c.aliases || []).length ? U.esc(c.aliases.join('、')) : '<span class="muted">—</span>'}</dd></div></div>
      <h4 class="det-g">人物设定 <span class="muted small">已填 ${filled.length}/${RO.fieldsSetting.length} · 点字段「改」或「请书灵润色」即可原地执笔</span></h4>
      ${filled.map(([k, l]) => U.reading(k, l, c[k], roOpts)).join('')}
      ${U.emptyGroup(empty, { ...roOpts, open: keepEmptyOpen })}
      <h4 class="det-g">当前状态</h4>
      ${c.currentState ? `<dl class="kv">${Object.entries(c.currentState).map(([k, v]) => `<div><dt>${k}</dt><dd>${U.esc(v)}</dd></div>`).join('')}</dl><p class="small muted">来自最近一条阶段状态；完整变化见「阶段状态」。</p>` : '<p class="small muted">尚无当前状态。</p>'}`;
  } else if (RO.tab === 'states') {
    body = `<div style="display:flex;justify-content:flex-end;margin-bottom:10px"><button class="btn sm ink" type="button" id="roAddState">新增阶段状态</button></div>` + (!sts.length
      ? `<div class="ro-empty"><b class="serif">还没有阶段状态</b><span class="small muted">记录人物在某一章前后的位置、情绪与已知秘密，写作时书灵才能接得住。</span></div>`
      : `<div class="tl">${[...sts].reverse().map((s, idx) => `<div class="tl-i ${idx === 0 ? 'cur' : ''}"><span class="tl-dot"></span><div class="tl-c">
          <div class="tl-h"><b class="serif">${U.esc(s.stage)}</b><span class="tag">第 ${s.chapter} 章</span>${idx === 0 ? '<span class="tag gold">当前</span>' : ''}<span class="grow"></span><button class="btn ghost sm" type="button" data-ro-edit-st="${s.id}">编辑</button></div>
          <dl class="kv kv--inline"><div><dt>位置</dt><dd>${U.esc(s.location)}</dd></div><div><dt>情绪</dt><dd>${U.esc(s.emotionalState)}</dd></div><div><dt>目标</dt><dd>${U.esc(s.goal)}</dd></div></dl>
          ${s.knownSecrets ? `<div class="small"><span class="muted">已知秘密 · </span>${U.esc(s.knownSecrets)}</div>` : ''}</div></div>`).join('')}</div>`);
  } else if (RO.tab === 'identities') {
    body = `<div style="display:flex;justify-content:flex-end;margin-bottom:10px"><button class="btn sm ink" type="button" id="roAddIdentity">新增身份</button></div>` + (!ids.length
      ? `<div class="ro-empty"><b class="serif">没有登记身份</b><span class="small muted">公开身份、隐藏身份、化名都可以在这里登记。</span></div>`
      : `<div class="id-list">${ids.map((id) => `<div class="id-i paper"><div class="id-h"><b class="serif">${U.esc(id.title)}</b><span class="${id.isPublic ? 'tag gold' : 'tag'}">${U.esc(id.type)}</span><span class="grow"></span><button class="btn ghost sm" type="button" data-ro-edit-id="${id.id}">编辑</button></div><div class="small muted">${U.esc(id.startsAt)}${id.endsAt ? ` – ${U.esc(id.endsAt)}` : ' 起'} · 重要度 ${id.importance}</div>${id.description ? `<p class="small" style="margin:4px 0 0">${U.esc(id.description)}</p>` : ''}</div>`).join('')}</div>`);
  } else {
    const by = {};
    rels.forEach((r) => (by[r.type] ||= []).push(r));
    body = `<div class="rel-groups">${Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([t, rs]) => `<div class="rel-g"><div class="rel-g__h serif">${t}<span class="muted small">${rs.length}</span></div>${rs.map((r) => { const o = D.charById[r.a === c.id ? r.b : r.a]; return `<button class="rel-chip ${r.canonStatus === 'draft' ? 'wet' : ''}" data-cid="${o.id}">${U.esc(o.name)}<em>${r.strength}</em></button>`; }).join('')}</div>`).join('')}</div>
    <button class="btn sm" data-goto="relationships">在关系脉络中聚焦 ${U.esc(c.name)}</button>`;
  }
  return `<div class="det-h"><span class="det-glyph">${U.esc(c.name[0])}</span><div class="grow"><h2>${U.esc(c.name)}${U.life(c.lifeStatus)}</h2><div class="small muted">${U.esc(c.role)} · ${U.esc(c.kind)} · 更新于 ${c.updatedAt}</div></div>${U.canon(c.canonStatus, true)}<button class="btn sm" type="button" id="roEnterEdit">整页执笔态</button><button class="btn sm ghost" type="button" id="roDel">删除</button></div>
    <div class="det-tabs">${tabs.map(([k, l]) => `<button class="${k === RO.tab ? 'on' : ''}" data-rotab="${k}">${l}</button>`).join('')}</div>
    <div class="det-body">${body}</div>`;
};

V.chars = () => V.shell('characters', `
${V.moduleHead('世界脉络', '人物名录', '管理当前小说中的人物档案、设定、身份状态与关系。',
  '<button class="btn light" id="roToPrep">去推演台建人物</button><button class="btn" data-goto="relationships">全书关系脉络</button><button class="btn ink" id="roAdd">新增人物</button>',
  '右侧档案默认阅读态，支持单字段即点即改、原地请书灵补写/润色以及整页原地执笔态（不遮盖左侧 128 人名录）；仅新建人物、子资源条目与删除保留居中轻弹窗。')}
<div class="ro-bar paper">
  <input class="ro-search" id="roQ" placeholder="搜索名字、别名、定位或性格关键词" value="${U.esc(RO.q)}">
  <select id="roKind"><option value="">全部类型</option>${[...new Set(D.characters.map((c) => c.kind))].map((k) => `<option ${RO.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
  <select id="roLife"><option value="">生命状态</option>${['存活', '已故', '失踪', '未知'].map((k) => `<option ${RO.life === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
  <select id="roImp"><option value="">重要度</option><option value="high" ${RO.imp === 'high' ? 'selected' : ''}>7+</option><option value="low" ${RO.imp === 'low' ? 'selected' : ''}>0–6</option></select>
  <select id="roCanon"><option value="">正史状态</option><option value="confirmed" ${RO.canon === 'confirmed' ? 'selected' : ''}>已确认</option><option value="draft" ${RO.canon === 'draft' ? 'selected' : ''}>草稿</option><option value="archived" ${RO.canon === 'archived' ? 'selected' : ''}>已归档</option></select>
  <span class="grow"></span>
  <select id="roSort"><option value="imp">按重要度分层</option><option value="name">按名字</option><option value="upd">最近更新</option></select>
  <div class="seg"><button data-roview="list" class="${RO.view === 'list' ? 'on' : ''}">名录</button><button data-roview="grid" class="${RO.view === 'grid' ? 'on' : ''}">名帖</button></div>
</div>
<div class="ro-layout ${RO.view === 'grid' ? 'is-grid' : ''}">
  <div class="ro-col paper"><div class="ro-count small muted" id="roCount"></div><div class="ro-scroll" id="roList" tabindex="0"></div></div>
  <div class="ro-det paper" id="roDet"></div>
</div>`, { mood: 'idle', moodText: '候笔' });

RO.refresh = (detail = true) => {
  const n = RO.filtered().length;
  $('#roCount').innerHTML = `${D.characters.length} 位人物${n !== D.characters.length ? ` · 筛出 <b>${n}</b>` : ''}${RO.q || RO.kind || RO.life || RO.imp || RO.canon ? ' · <a data-ro-clear>清除</a>' : ''}`;
  $('#roList').innerHTML = RO.roster();
  if (detail) {
    $('#roDet').innerHTML = RO.detail();
    const f = $('#roFullForm'); if (f) U.bindCounters(f);
    replay($('#roDet'), 'anim-page-turn');
  }
};
A.enter_chars = () => RO.refresh();
document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-chars')) return;
  if (e.target.id === 'roQ') { RO.q = e.target.value; RO.refresh(false); return; }
  if (e.target.closest('#roFullForm') && !RO.dirty) { RO.dirty = true; $('#roDet .in-bar')?.classList.add('is-dirty'); }
  if (e.target.dataset.inInput) {
    const cnt = $(`#roDet [data-cnt-for="in_${e.target.dataset.inInput}"]`);
    if (cnt) cnt.textContent = `${U.len(e.target.value).toLocaleString()} 字`;
  }
});
document.addEventListener('change', (e) => {
  const m = { roKind: 'kind', roLife: 'life', roImp: 'imp', roCanon: 'canon', roSort: 'sort' }[e.target.id];
  if (m) { RO[m] = e.target.value; RO.refresh(false); }
});
document.addEventListener('dblclick', (e) => {
  const dbl = e.target.closest('#roDet [data-in-dbl]');
  if (dbl && !RO.fullEdit) { RO.editingKey = dbl.dataset.inDbl; $('#roDet').innerHTML = RO.detail(); $(`#roDet [data-in-input="${RO.editingKey}"]`)?.focus(); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-chars')) return;
  const c = D.charById[RO.sel];
  if (e.target.id === 'roToPrep') { PR.stage = 'cast'; PR.beat = 3; go('prep'); return; }
  if (e.target.id === 'roAdd') { RO.openCreateDialog(); return; }

  /* 单字段原地编辑与原地请书灵 */
  const ie = e.target.closest('[data-in-edit]');
  if (ie && c) { RO.editingKey = ie.dataset.inEdit; $('#roDet').innerHTML = RO.detail(); $(`#roDet [data-in-input="${RO.editingKey}"]`)?.focus(); return; }
  if (e.target.closest('[data-in-cancel]')) { RO.editingKey = null; $('#roDet').innerHTML = RO.detail(); return; }
  const isv = e.target.closest('[data-in-save]');
  if (isv && c) {
    const k = isv.dataset.inSave, el = $(`#roDet [data-in-input="${k}"]`);
    if (el) { c[k] = el.value; c.updatedAt = '刚刚'; }
    RO.editingKey = null; $('#roDet').innerHTML = RO.detail();
    const row = $(`#roDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast(`已原地落墨保存「${RO.labelOf(k)}」`); return;
  }
  const ia = e.target.closest('[data-in-ai]');
  if (ia && c) {
    const k = ia.dataset.inAi;
    RO.editingKey = null; RO.aiSuggest = { key: k, loading: true, text: '' };
    $('#roDet').innerHTML = RO.detail();
    await wait(480);
    RO.aiSuggest = { key: k, loading: false, text: U.aiDraftForField(RO.labelOf(k), c[k], c.name) };
    $('#roDet').innerHTML = RO.detail(); return;
  }
  const iap = e.target.closest('[data-in-ai-apply]');
  if (iap && c) {
    const k = iap.dataset.inAiApply, el = $(`#roDet [data-in-ai-text="${k}"]`);
    if (el) { c[k] = el.value; c.updatedAt = '刚刚'; }
    RO.aiSuggest = null; $('#roDet').innerHTML = RO.detail();
    const row = $(`#roDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast(`已落墨采用「${RO.labelOf(k)}」`); return;
  }
  if (e.target.closest('[data-in-ai-discard]')) { RO.aiSuggest = null; $('#roDet').innerHTML = RO.detail(); return; }

  /* 整页原地执笔态 */
  if (e.target.id === 'roEnterEdit' && c) { RO.fullEdit = true; RO.dirty = false; RO.guardExit = false; RO.editingKey = null; RO.aiSuggest = null; RO.refresh(true); return; }
  if (e.target.id === 'roFullSave' && c) {
    const v = U.readForm($('#roFullForm'));
    if (!v.name?.trim()) { toast('请填写人物姓名'); return; }
    v.aliases = v.aliases ? v.aliases.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean) : [];
    Object.assign(c, v, { updatedAt: '刚刚' });
    RO.fullEdit = false; RO.dirty = false; RO.guardExit = false;
    toast('人物档案已原地保存'); RO.refresh(); return;
  }
  if (e.target.id === 'roFullCancel') {
    if (RO.dirty) { RO.guardExit = true; const g = $('#roGuard'); if (g) g.hidden = false; return; }
    RO.fullEdit = false; $('#roDet').innerHTML = RO.detail(); return;
  }
  if (e.target.id === 'roGuardStay') { RO.guardExit = false; const g = $('#roGuard'); if (g) g.hidden = true; return; }
  if (e.target.id === 'roGuardDrop') { RO.fullEdit = false; RO.dirty = false; RO.guardExit = false; $('#roDet').innerHTML = RO.detail(); return; }

  /* 子资源与删除（居中轻弹窗） */
  if (e.target.id === 'roAddIdentity' && c) { RO.openIdentityDialog(c, null); return; }
  const eid = e.target.closest('[data-ro-edit-id]'); if (eid && c) { RO.openIdentityDialog(c, c.identities.find((x) => x.id === eid.dataset.roEditId)); return; }
  if (e.target.id === 'roAddState' && c) { RO.openStateDialog(c, null); return; }
  const est = e.target.closest('[data-ro-edit-st]'); if (est && c) { RO.openStateDialog(c, c.states.find((x) => x.id === est.dataset.roEditSt)); return; }
  if (e.target.id === 'roDel' && c) {
    U.confirmDanger(`确认删除人物「${c.name}」？`, '删除后将从人物名录移出（软删除）。', () => {
      const idx = D.characters.indexOf(c); if (idx >= 0) D.characters.splice(idx, 1);
      delete D.charById[c.id]; RO.sel = D.characters[0]?.id; RO.fullEdit = false; toast('已删除人物'); RO.refresh();
    });
    return;
  }
  const row = e.target.closest('[data-cid]');
  if (row) {
    RO.sel = row.dataset.cid; RO.fullEdit = false; RO.dirty = false; RO.editingKey = null; RO.aiSuggest = null;
    $$('#roList [data-cid]').forEach((r) => r.classList.toggle('on', r.dataset.cid === RO.sel));
    if (e.target.closest('.ro-det')) { RO.refresh(); $(`#roList [data-cid="${RO.sel}"]`)?.scrollIntoView({ block: 'nearest' }); }
    else { $('#roDet').innerHTML = RO.detail(); replay($('#roDet'), 'anim-page-turn'); }
    return;
  }
  const t = e.target.closest('[data-tier]'); if (t) { RO.fold[t.dataset.tier] = !RO.fold[t.dataset.tier]; RO.refresh(false); return; }
  const tab = e.target.closest('[data-rotab]'); if (tab) { RO.tab = tab.dataset.rotab; RO.editingKey = null; RO.aiSuggest = null; $('#roDet').innerHTML = RO.detail(); return; }
  const v = e.target.closest('[data-roview]'); if (v) { RO.view = v.dataset.roview; $$('[data-roview]').forEach((b) => b.classList.toggle('on', b === v)); $('#view-chars .ro-layout').classList.toggle('is-grid', RO.view === 'grid'); RO.refresh(false); return; }
  if (e.target.closest('[data-ro-clear]')) { Object.assign(RO, { q: '', kind: '', life: '', imp: '', canon: '' }); $('#view-chars').innerHTML = V.chars(); RO.refresh(); return; }
  const g = e.target.closest('[data-goto=relationships]'); if (g) RG.focus = RO.sel;
});
document.addEventListener('keydown', (e) => {
  if (!e.target.closest?.('#roList') || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const ids = $$('#roList [data-cid]').map((r) => r.dataset.cid), i = ids.indexOf(RO.sel);
  RO.sel = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))] ?? RO.sel;
  RO.fullEdit = false; RO.editingKey = null; RO.aiSuggest = null;
  $$('#roList [data-cid]').forEach((r) => r.classList.toggle('on', r.dataset.cid === RO.sel));
  $(`#roList [data-cid="${RO.sel}"]`)?.scrollIntoView({ block: 'nearest' });
  $('#roDet').innerHTML = RO.detail();
});
