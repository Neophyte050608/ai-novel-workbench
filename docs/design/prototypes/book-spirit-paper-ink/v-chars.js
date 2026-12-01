/* 人物档案：128 位人物；字段对齐 Character / CharacterIdentity / CharacterState / Relationship */
const RO = { q: '', kind: '', life: '', imp: '', canon: '', sort: 'imp', view: 'list', sel: 'c0', tab: 'overview', fold: { 0: true } };
RO.tiers = [[8, 10, '核心'], [5, 7, '要角'], [1, 4, '配角'], [0, 0, '路人']];
RO.fieldsSetting = [['personality', '性格'], ['motivation', '动机'], ['background', '背景经历'], ['appearance', '外貌'], ['voiceStyle', '语言风格'], ['arc', '人物弧光']];

RO.filtered = () => {
  const q = RO.q.trim();
  let list = D.characters.filter((c) => (!q || c.name.includes(q) || c.role.includes(q) || (c.faction || '').includes(q) || c.personality.includes(q))
    && (!RO.kind || c.kind === RO.kind) && (!RO.life || c.lifeStatus === RO.life) && (!RO.canon || c.canonStatus === RO.canon)
    && (!RO.imp || (RO.imp === 'high' ? c.importance >= 7 : c.importance < 7)));
  const by = { imp: (a, b) => b.importance - a.importance || a.name.localeCompare(b.name, 'zh'), name: (a, b) => a.name.localeCompare(b.name, 'zh'), upd: (a, b) => b.updatedAt.localeCompare(a.updatedAt) };
  return list.sort(by[RO.sort]);
};
RO.mark = (s) => (RO.q && s.includes(RO.q) ? U.esc(s).replace(U.esc(RO.q), `<mark>${U.esc(RO.q)}</mark>`) : U.esc(s));
RO.row = (c) => `<button class="ro-row ${c.id === RO.sel ? 'on' : ''} ${c.canonStatus === 'archived' ? 'is-archived' : ''}" data-cid="${c.id}">
  <span class="ro-glyph ${c.importance >= 8 ? 'core' : ''}">${c.name[0]}</span>
  <span class="ro-main"><span class="ro-name">${RO.mark(c.name)}${U.life(c.lifeStatus)}</span><span class="ro-meta">${c.role} · ${c.kind}${c.faction ? ` · ${RO.mark(c.faction)}` : ''}</span></span>
  <span class="ro-side">${U.ticks(c.importance)}${U.canon(c.canonStatus)}</span></button>`;

RO.roster = () => {
  const list = RO.filtered();
  if (!list.length) return `<div class="ro-empty"><b class="serif">没有符合条件的人物</b><span class="small muted">调整搜索词或清除筛选条件后再试。</span><button class="btn sm" data-ro-clear>清除筛选</button></div>`;
  if (RO.view === 'grid') return `<div class="ro-grid">${list.map((c) => `<button class="ro-card paper ${c.id === RO.sel ? 'on' : ''}" data-cid="${c.id}"><span class="ro-card__top">${U.canon(c.canonStatus)}${U.ticks(c.importance)}</span><b class="serif">${RO.mark(c.name)}${U.life(c.lifeStatus)}</b><span class="small muted">${c.role} · ${c.kind}</span><span class="ro-card__p small">${U.esc(c.personality || c.motivation || '尚无性格与动机')}</span></button>`).join('')}</div>`;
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
  const c = D.charById[RO.sel];
  const rels = D.relationships.filter((r) => r.a === c.id || r.b === c.id);
  const tabs = [['overview', '概览'], ['identities', `身份 ${c.identityCount}`], ['states', `阶段状态 ${c.stateCount}`], ['relations', `关系记录 ${rels.length}`]];
  let body = '';
  if (RO.tab === 'overview') {
    const filled = RO.fieldsSetting.filter(([k]) => c[k]), empty = RO.fieldsSetting.filter(([k]) => !c[k]);
    body = `<div class="det-strip">
        <div><dt>类型</dt><dd>${c.kind}</dd></div><div><dt>定位</dt><dd>${c.role}</dd></div><div><dt>重要度</dt><dd>${U.ticks(c.importance)} ${c.importance}</dd></div>
        <div><dt>生命状态</dt><dd>${c.lifeStatus}</dd></div><div><dt>正史</dt><dd>${U.canon(c.canonStatus, true)}</dd></div><div><dt>所属势力</dt><dd>${c.faction || '<span class="muted">—</span>'}</dd></div></div>
      <h4 class="det-g">人物设定 <span class="muted small">已填 ${filled.length}/${RO.fieldsSetting.length}</span></h4>
      ${filled.map(([k, l]) => U.reading(k, l, c[k], { idPrefix: 'c' })).join('')}${U.emptyGroup(empty)}
      <h4 class="det-g">当前状态</h4>
      ${c.currentState ? `<dl class="kv">${Object.entries(c.currentState).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><p class="small muted">来自最近一条阶段状态；完整变化见「阶段状态」。</p>` : '<p class="small muted">尚无当前状态。</p>'}`;
  } else if (RO.tab === 'states') {
    const n = c.stateCount;
    body = !n ? `<div class="ro-empty"><b class="serif">还没有阶段状态</b><span class="small muted">记录人物在某一章前后的位置、情绪与已知秘密，写作时书灵才能接得住。</span><button class="btn sm ink">新增状态</button></div>` : `<div class="tl">${Array.from({ length: n }, (_, i) => {
      const ch = Math.max(1, Math.round(((i + 1) / n) * 84));
      return `<div class="tl-i ${i === n - 1 ? 'cur' : ''}"><span class="tl-dot"></span><div class="tl-c"><div class="tl-h"><b class="serif">${['初入', '失师', '寻名', '入阁', '名册', '负伤', '反目', '北行', '雪夜', '归港', '对峙', '断灯', '无名', '终章'][i % 14]}</b><span class="tag">第 ${ch} 章</span>${i === n - 1 ? '<span class="tag gold">当前</span>' : ''}</div>
        <dl class="kv kv--inline"><div><dt>位置</dt><dd>${D.pick(['雾港城·东市', '天机阁·藏书楼', '西港·七号码头', '帝京·西坊', '霜原'])}</dd></div><div><dt>情绪</dt><dd>${D.pick(['警惕', '疲惫', '愤怒', '平静', '动摇'])}</dd></div><div><dt>目标</dt><dd>${D.pick(['寻找师尊', '追查残页', '保护阿雾', '隐藏身份'])}</dd></div></dl>
        ${i % 3 === 1 ? `<div class="small"><span class="muted">已知秘密 · </span>${U.esc(D.pick(D.sent))}</div>` : ''}</div></div>`;
    }).reverse().join('')}</div><p class="small muted">按排序倒序显示，最新在上；超过 20 条时按卷分段折叠。</p>`;
  } else if (RO.tab === 'identities') {
    body = !c.identityCount ? `<div class="ro-empty"><b class="serif">没有登记身份</b><span class="small muted">公开身份、隐藏身份、化名都可以在这里登记。</span><button class="btn sm ink">新增身份</button></div>` : `<div class="id-list">${Array.from({ length: c.identityCount }, (_, i) => `<div class="id-i paper"><div class="id-h"><b class="serif">${['天机阁外门抄书人', '夜巡司在册“清雾人”', '雾裔遗族后人', '临川书院旁听生', '化名“柳七”'][i % 5]}</b><span class="${i % 2 ? 'tag' : 'tag gold'}">${i % 2 ? '隐秘' : '公开'}</span></div><div class="small muted">${['第 1 章 起', '第 12 章 – 第 40 章', '第 63 章 揭示', '第 31 章 起', '第 70 章 – 第 72 章'][i % 5]} · 重要度 ${9 - i}</div></div>`).join('')}</div>`;
  } else {
    const by = {};
    rels.forEach((r) => (by[r.type] ||= []).push(r));
    body = `<div class="rel-groups">${Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([t, rs]) => `<div class="rel-g"><div class="rel-g__h serif">${t}<span class="muted small">${rs.length}</span></div>${rs.map((r) => { const o = D.charById[r.a === c.id ? r.b : r.a]; return `<button class="rel-chip ${r.canonStatus === 'draft' ? 'wet' : ''}" data-cid="${o.id}">${o.name}<em>${r.strength}</em></button>`; }).join('')}</div>`).join('')}</div>
    <button class="btn sm" data-goto="relationships">在关系脉络中聚焦 ${c.name}</button>`;
  }
  return `<div class="det-h"><span class="det-glyph">${c.name[0]}</span><div class="grow"><h2>${c.name}${U.life(c.lifeStatus)}</h2><div class="small muted">${c.role} · ${c.kind}${c.faction ? ` · ${c.faction}` : ''} · 更新于 ${c.updatedAt}</div></div>${U.canon(c.canonStatus, true)}<button class="btn sm">编辑</button></div>
    <div class="det-tabs">${tabs.map(([k, l]) => `<button class="${k === RO.tab ? 'on' : ''}" data-rotab="${k}">${l}</button>`).join('')}</div>
    <div class="det-body">${body}</div>`;
};

V.chars = () => V.shell('characters', `
${V.moduleHead('世界脉络', '人物名录', '管理当前小说中的人物档案、设定、身份状态与关系。', '<button class="btn" data-goto="relationships">全书关系脉络</button><button class="btn ink">新增人物</button>', '按重要度分层：核心 / 要角 / 配角 / 路人，路人默认收起；每行 48px 只放名字、定位、重要度刻度、生命与正史标记。搜索会同时匹配名字、定位、势力与性格，并展开所有层。实际实现用虚拟滚动，千人也不卡。')}
<div class="ro-bar paper">
  <input class="ro-search" id="roQ" placeholder="搜索名字、定位、势力或性格关键词" value="${U.esc(RO.q)}">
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
  if (detail) { $('#roDet').innerHTML = RO.detail(); replay($('#roDet'), 'anim-page-turn'); }
};
A.enter_chars = () => RO.refresh();
document.addEventListener('input', (e) => { if (e.target.id === 'roQ') { RO.q = e.target.value; RO.refresh(false); } });
document.addEventListener('change', (e) => {
  const m = { roKind: 'kind', roLife: 'life', roImp: 'imp', roCanon: 'canon', roSort: 'sort' }[e.target.id];
  if (m) { RO[m] = e.target.value; RO.refresh(false); }
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view-chars')) return;
  const row = e.target.closest('[data-cid]');
  if (row) { RO.sel = row.dataset.cid; $$('#roList [data-cid]').forEach((r) => r.classList.toggle('on', r.dataset.cid === RO.sel)); if (e.target.closest('.ro-det')) { RO.refresh(); $(`#roList [data-cid=${RO.sel}]`)?.scrollIntoView({ block: 'nearest' }); } else { $('#roDet').innerHTML = RO.detail(); replay($('#roDet'), 'anim-page-turn'); } }
  const t = e.target.closest('[data-tier]'); if (t) { RO.fold[t.dataset.tier] = !RO.fold[t.dataset.tier]; RO.refresh(false); }
  const tab = e.target.closest('[data-rotab]'); if (tab) { RO.tab = tab.dataset.rotab; $('#roDet').innerHTML = RO.detail(); }
  const v = e.target.closest('[data-roview]'); if (v) { RO.view = v.dataset.roview; $$('[data-roview]').forEach((b) => b.classList.toggle('on', b === v)); $('#view-chars .ro-layout').classList.toggle('is-grid', RO.view === 'grid'); RO.refresh(false); }
  if (e.target.closest('[data-ro-clear]')) { Object.assign(RO, { q: '', kind: '', life: '', imp: '', canon: '' }); $('#view-chars').innerHTML = V.chars(); RO.refresh(); }
  const g = e.target.closest('[data-goto=relationships]'); if (g) RG.focus = RO.sel;
});
document.addEventListener('keydown', (e) => {
  if (!e.target.closest?.('#roList') || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const ids = $$('#roList [data-cid]').map((r) => r.dataset.cid), i = ids.indexOf(RO.sel);
  RO.sel = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))] ?? RO.sel;
  $$('#roList [data-cid]').forEach((r) => r.classList.toggle('on', r.dataset.cid === RO.sel));
  $(`#roList [data-cid=${RO.sel}]`)?.scrollIntoView({ block: 'nearest' });
  $('#roDet').innerHTML = RO.detail();
});
