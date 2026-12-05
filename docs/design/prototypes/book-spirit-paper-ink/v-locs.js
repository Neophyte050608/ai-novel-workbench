/* 地点风物：舆图树 + 右侧原地单字段编辑 / 原地请书灵 / 整页原地执笔态 + 新增/状态/删除居中轻弹窗 */
const LT = {
  q: '', open: new Set(), sel: null, tab: 'overview', danger: false, hidden: false, draft: false,
  fullEdit: false, dirty: false, guardExit: false, editingKey: null, aiSuggest: null,
};
LT.glyph = { 区域: '区', 城: '城', 坊区: '坊', 宗门: '宗', 建筑: '建', 街巷: '巷', 秘境: '秘', 岛屿: '岛', 关隘: '关' };
LT.envFields = [['summary', '简介'], ['description', '详细描述'], ['environment', '环境'], ['atmosphere', '氛围'], ['terrain', '地形'], ['climate', '气候']];
LT.labelOf = (k) => LT.envFields.find(([x]) => x === k)?.[1] || k;
LT.path = (id) => { const p = []; let n = D.locById[id]; while (n) { p.unshift(n); n = D.locById[n.parentId]; } return p; };
LT.descCount = (id) => D.locById[id].children.reduce((t, c) => t + 1 + LT.descCount(c), 0);
LT.rebuildChildren = () => D.locations.forEach((l) => { l.children = D.locations.filter((x) => x.parentId === l.id).map((x) => x.id); });

/* ---------- 新增地点：保留居中轻弹窗 ---------- */
LT.openCreateDialog = () => {
  const parentOpts = [['', '无上级（顶层区域）'], ...D.locations.map((x) => [x.id, `${x.name}（${x.locationType}）`])];
  U.dialog({
    title: '新增地点',
    subtitle: '新建地点用居中轻弹窗；已有地点直接在右侧纸页原地编辑并实时更新舆图树',
    size: 'standard',
    body: `<div class="f-stack" id="ltCreateForm">
      <div class="f-grid f-grid--3">
        ${U.fInput('name', '地点名称', '', { req: true })}
        ${U.fSelect('locationType', '地点类型', '建筑', ['区域', '城', '坊区', '宗门', '建筑', '街巷', '秘境', '岛屿', '关隘'])}
        ${U.fSelect('parentId', '所属上级', LT.sel || '', parentOpts)}
        ${U.fInput('aliases', '别名（顿号分隔）', '', { placeholder: '例如：旧港、无名城' })}
        ${U.fSelect('dangerLevel', '危险等级', '安全', ['安全', '低', '中', '高', '致命'])}
        ${U.fRange('importance', '重要度', 5)}
      </div>
      ${U.fText('summary', '简介', '', { rows: 2 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="ltCreateSave">创建地点</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#ltCreateSave', m).onclick = () => {
        const v = U.readForm($('#ltCreateForm', m));
        if (!v.name?.trim()) { toast('请填写地点名称'); return; }
        v.parentId = v.parentId || null;
        v.aliases = v.aliases ? v.aliases.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean) : [];
        const nl = { id: `l${D.locations.length}`, ...v, lifecycleStatus: '存续', visibility: '公开', canonStatus: 'draft', children: [], stateCount: 0, ruleCount: 0, factionCount: 0 };
        D.locations.push(nl); D.locById[nl.id] = nl; LT.sel = nl.id; LT.fullEdit = false;
        LT.rebuildChildren(); LT.path(LT.sel).forEach((p) => LT.open.add(p.id));
        U.dialog.close(); toast(`已新增地点「${v.name}」`); LT.refresh();
      };
    },
  });
};

LT.openStateDialog = (l) => {
  U.dialog({
    title: `新增地点状态 · ${l.name}`,
    subtitle: '记录某一章前后的控制者、危险度与环境变化',
    size: 'standard',
    body: `<div class="f-grid" id="ltStForm">
      ${U.fInput('stage', '阶段标题', '', { req: true, placeholder: '例如：封阁 / 雾起' })}
      ${U.fInput('chapter', '关联章号', 40, { type: 'number', min: 1 })}
      ${U.fSelect('lifecycleStatus', '存续状态', l.lifecycleStatus, ['存续', '废弃', '封印', '被毁'])}
      ${U.fSelect('dangerLevel', '危险等级', l.dangerLevel, ['安全', '低', '中', '高', '致命'])}
      ${U.fInput('controlSummary', '控制情况', '夜巡司', { span: true })}
      ${U.fText('eventSummary', '事件摘要', '', { rows: 3 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="ltStSave">保存状态</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#ltStSave', m).onclick = () => {
        const v = U.readForm($('#ltStForm', m));
        if (!v.stage?.trim()) { toast('请填写阶段标题'); return; }
        l.stateCount = (l.stateCount || 0) + 1;
        U.dialog.close(); toast('已新增地点状态'); LT.refresh();
      };
    },
  });
};

/* ---------- 整页原地执笔态 ---------- */
LT.renderFullEdit = (l) => {
  const parentOpts = [['', '无上级（顶层区域）'], ...D.locations.filter((x) => x.id !== l.id).map((x) => [x.id, `${x.name}（${x.locationType}）`])];
  return `
    ${U.inlineEditBar({ title: `地点档案 · ${l.name}`, dirty: LT.dirty, saveId: 'ltFullSave', cancelId: 'ltFullCancel', hint: '左侧舆图树保持可见 · 保存所属上级后即时重排层级' })}
    <div class="in-guard-inline" id="ltGuard" style="margin-bottom:12px" ${LT.guardExit ? '' : 'hidden'}>
      <b>有未保存改动</b><span>确认放弃当前地点修改并退出执笔态吗？</span><span class="grow"></span>
      <button class="btn sm" type="button" id="ltGuardStay">继续执笔</button>
      <button class="btn sm seal" type="button" id="ltGuardDrop">放弃并退出</button>
    </div>
    <form class="f-stack" id="ltFullForm">
      <div class="f-group"><div class="f-group__h">基础与层级</div>
        <div class="f-grid f-grid--3">
          ${U.fInput('name', '地点名称', l.name, { req: true })}
          ${U.fSelect('locationType', '地点类型', l.locationType || '建筑', ['区域', '城', '坊区', '宗门', '建筑', '街巷', '秘境', '岛屿', '关隘'])}
          ${U.fSelect('parentId', '所属上级', l.parentId || '', parentOpts)}
          ${U.fInput('aliases', '别名（顿号分隔）', (l.aliases || []).join('、'))}
          ${U.fInput('narrativeRole', '叙事定位', l.narrativeRole || '')}
          ${U.fRange('importance', '重要度', l.importance ?? 5)}
        </div>
      </div>
      <div class="f-group"><div class="f-group__h">规则与状态</div>
        <div class="f-grid f-grid--3">
          ${U.fSelect('dangerLevel', '危险等级', l.dangerLevel || '安全', ['安全', '低', '中', '高', '致命'])}
          ${U.fSelect('lifecycleStatus', '存续状态', l.lifecycleStatus || '存续', ['存续', '废弃', '封印', '被毁'])}
          ${U.fSelect('visibility', '可见性', l.visibility || '公开', ['公开', '隐秘', '传说'])}
          ${U.fSelect('canonStatus', '正史状态', l.canonStatus || 'draft', [['draft', '草稿'], ['confirmed', '已确认'], ['archived', '已归档']])}
          ${U.fInput('accessRule', '进入规则', l.accessRule || '', { span: true })}
        </div>
      </div>
      <div class="f-group"><div class="f-group__h">环境与风物</div>
        <div class="f-grid">
          ${U.fText('summary', '简介', l.summary || '', { rows: 2 })}
          ${U.fText('description', '详细描述', l.description || '', { rows: 4 })}
          ${U.fText('environment', '环境', l.environment || '', { rows: 2 })}
          ${U.fInput('atmosphere', '氛围', l.atmosphere || '')}
          ${U.fInput('terrain', '地形', l.terrain || '')}
          ${U.fInput('climate', '气候', l.climate || '', { span: true })}
        </div>
      </div>
    </form>`;
};

LT.match = (l) => (!LT.q || l.name.includes(LT.q) || l.aliases.some((a) => a.includes(LT.q)))
  && (!LT.danger || ['高', '致命'].includes(l.dangerLevel)) && (!LT.hidden || l.visibility !== '公开') && (!LT.draft || l.canonStatus === 'draft');
LT.filtering = () => LT.q || LT.danger || LT.hidden || LT.draft;
LT.visible = () => {
  if (!LT.filtering()) return null;
  const keep = new Set();
  D.locations.forEach((l) => { if (LT.match(l)) LT.path(l.id).forEach((x) => keep.add(x.id)); });
  return keep;
};
LT.node = (l, depth, keep) => {
  if (keep && !keep.has(l.id)) return '';
  const kids = l.children.map((c) => D.locById[c]).filter(Boolean);
  const open = keep ? true : LT.open.has(l.id);
  const hit = LT.filtering() && LT.match(l);
  const name = LT.q && l.name.includes(LT.q) ? l.name.replace(LT.q, `<mark>${LT.q}</mark>`) : U.esc(l.name);
  return `<div class="lt-n"><button class="lt-row ${l.id === LT.sel ? 'on' : ''} ${hit ? 'hit' : ''} ${keep && !hit ? 'ctx' : ''}" data-lid="${l.id}" style="--d:${depth}">
      ${kids.length ? `<i class="lt-chev ${open ? 'open' : ''}" data-ltog="${l.id}"></i>` : '<i class="lt-chev none"></i>'}
      <span class="lt-g">${LT.glyph[l.locationType] || '地'}</span><span class="lt-name">${name}</span>
      ${l.lifecycleStatus !== '存续' ? `<span class="lt-life">${l.lifecycleStatus}</span>` : ''}${l.canonStatus === 'draft' ? '<span class="cmark cmark--wet">稿</span>' : ''}
      ${kids.length ? `<span class="lt-cnt">${LT.descCount(l.id)}</span>` : ''}</button>
    ${kids.length && open ? `<div class="lt-kids">${kids.map((k) => LT.node(k, depth + 1, keep)).join('')}</div>` : ''}</div>`;
};
LT.tree = () => {
  const keep = LT.visible(), roots = D.locations.filter((l) => !l.parentId);
  const html = roots.map((r) => LT.node(r, 0, keep)).join('');
  return html || '<div class="ro-empty"><b class="serif">没有匹配的地点</b><button class="btn sm" data-lt-clear>清除筛选</button></div>';
};
LT.detail = () => {
  const l = D.locById[LT.sel] || D.locations[0];
  if (!l) return '<div class="ro-empty"><b class="serif">暂无地点</b></div>';
  LT.sel = l.id;
  if (LT.fullEdit) return LT.renderFullEdit(l);
  const path = LT.path(l.id), kids = l.children.map((c) => D.locById[c]).filter(Boolean);
  const tabs = [['overview', '概览'], ['states', `地点状态 ${l.stateCount}`], ['rules', `规则 ${l.ruleCount}`], ['factions', `势力 ${l.factionCount}`], ['relations', '关系记录']];
  let body;
  if (LT.tab === 'overview') {
    const filled = LT.envFields.filter(([k]) => l[k]), empty = LT.envFields.filter(([k]) => !l[k]);
    const roOpts = { idPrefix: 'l', editingKey: LT.editingKey, aiSuggest: LT.aiSuggest };
    const keepEmptyOpen = empty.some(([k]) => k === LT.editingKey || k === LT.aiSuggest?.key);
    body = `<div class="det-strip"><div><dt>危险等级</dt><dd>${U.danger(l.dangerLevel)}</dd></div><div><dt>存续状态</dt><dd>${U.esc(l.lifecycleStatus)}</dd></div><div><dt>可见性</dt><dd>${U.esc(l.visibility)}</dd></div>
        <div><dt>重要度</dt><dd>${U.ticks(l.importance)} ${l.importance}</dd></div><div><dt>正史</dt><dd>${U.canon(l.canonStatus, true)}</dd></div><div><dt>进入规则</dt><dd>${l.accessRule ? U.esc(l.accessRule) : '<span class="muted">—</span>'}</dd></div></div>
      <h4 class="det-g">环境与风物 <span class="muted small">已填 ${filled.length}/${LT.envFields.length} · 单字段原地改字或请书灵润色</span></h4>
      ${filled.map(([k, lb]) => U.reading(k, lb, l[k], roOpts)).join('')}
      ${U.emptyGroup(empty, { ...roOpts, open: keepEmptyOpen })}
      ${kids.length ? `<h4 class="det-g">下辖地点 <span class="muted small">${kids.length} 处直属 · 共 ${LT.descCount(l.id)} 处</span></h4>
      <div class="sub-locs">${kids.map((k) => `<button class="sub-loc" data-lid="${k.id}" data-ljump><span class="lt-g">${LT.glyph[k.locationType] || '地'}</span><b class="serif">${U.esc(k.name)}</b><span class="small muted">${k.locationType}${k.children.length ? ` · ${LT.descCount(k.id)} 处` : ''}</span>${U.danger(k.dangerLevel)}</button>`).join('')}</div>` : ''}`;
  } else if (LT.tab === 'states') {
    body = `<div style="display:flex;justify-content:flex-end;margin-bottom:10px"><button class="btn sm ink" type="button" id="ltAddState">新增地点状态</button></div>` + (!l.stateCount
      ? '<div class="ro-empty"><b class="serif">还没有地点状态</b><span class="small muted">记录某章前后的控制者、危险度、环境变化。</span></div>'
      : `<div class="tl">${Array.from({ length: l.stateCount }, (_, i) => `<div class="tl-i ${i === 0 ? 'cur' : ''}"><span class="tl-dot"></span><div class="tl-c"><div class="tl-h"><b class="serif">${['封阁', '雾起', '清雾令', '火后', '重开'][i % 5]}</b><span class="tag">第 ${[72, 40, 23, 9, 1][i % 5]} 章</span>${i === 0 ? '<span class="tag gold">当前</span>' : ''}</div><dl class="kv kv--inline"><div><dt>存续</dt><dd>${['封印', '存续', '存续', '被毁', '存续'][i % 5]}</dd></div><div><dt>危险</dt><dd>${['致命', '高', '中', '高', '低'][i % 5]}</dd></div><div><dt>控制情况</dt><dd>${['夜巡司', '天机阁', '夜巡司', '无人', '天机阁'][i % 5]}</dd></div></dl><div class="small"><span class="muted">事件摘要 · </span>${U.esc(D.sent[(i * 5) % D.sent.length])}</div></div></div>`).join('')}</div>`);
  } else body = `<div class="ro-empty"><b class="serif">${tabs.find(([k]) => k === LT.tab)[1]}</b><span class="small muted">关联势力、规则与地点关系可前往「书灵推演台」联动生成或直接关联。</span></div>`;
  return `<nav class="crumb">${path.map((p, i) => i < path.length - 1 ? `<button data-lid="${p.id}" data-ljump>${U.esc(p.name)}</button><i>/</i>` : `<b>${U.esc(p.name)}</b>`).join('')}</nav>
    <div class="det-h"><span class="det-glyph map">${LT.glyph[l.locationType] || '地'}</span><div class="grow"><h2>${U.esc(l.name)}</h2><div class="small muted">${l.locationType}${l.narrativeRole ? ` · ${U.esc(l.narrativeRole)}` : ''}${l.aliases.length ? ` · 又名 ${U.esc(l.aliases.join('、'))}` : ''}</div></div>${U.canon(l.canonStatus, true)}<button class="btn sm" type="button" id="ltEnterEdit">整页执笔态</button><button class="btn sm ghost" type="button" id="ltDel">删除</button></div>
    <div class="det-tabs">${tabs.map(([k, lb]) => `<button class="${k === LT.tab ? 'on' : ''}" data-lttab="${k}">${lb}</button>`).join('')}</div>
    <div class="det-body">${body}</div>`;
};

V.locs = () => V.shell('locations', `
${V.moduleHead('世界脉络', '地点风物', '管理当前小说中的地点、环境、势力归属与相关规则。',
  '<button class="btn light" id="ltToPrep">去推演台造地点</button><button class="btn ink" id="ltAdd">新增地点</button>',
  '左侧舆图树在编辑过程中始终保持可见；右侧详情默认阅读态，支持单字段即改、原地请书灵补写/润色，以及整页原地执笔态调整层级与别名。')}
<div class="lt-layout">
  <div class="lt-col paper">
    <input class="ro-search" id="ltQ" placeholder="搜索地点或别名" value="${U.esc(LT.q)}">
    <div class="lt-chips"><button data-ltf="danger" class="${LT.danger ? 'on' : ''}">危险 · 高</button><button data-ltf="hidden" class="${LT.hidden ? 'on' : ''}">隐秘 / 传说</button><button data-ltf="draft" class="${LT.draft ? 'on' : ''}">草稿</button></div>
    <div class="lt-tools small muted"><span id="ltCount"></span><span class="grow"></span><a data-lt-all="1">全部展开</a> · <a data-lt-all="0">收起</a></div>
    <div class="lt-tree" id="ltTree"></div>
  </div>
  <div class="ro-det paper" id="ltDet"></div>
</div>`, { mood: 'idle', moodText: '候笔' });

LT.refresh = (detail = true) => {
  const keep = LT.visible();
  $('#ltCount').textContent = keep ? `命中 ${D.locations.filter(LT.match).length} 处` : `${D.locations.length} 处地点 · ${D.locations.filter((l) => !l.parentId).length} 个区域`;
  $('#ltTree').innerHTML = LT.tree();
  if (detail) {
    $('#ltDet').innerHTML = LT.detail();
    const f = $('#ltFullForm'); if (f) U.bindCounters(f);
    replay($('#ltDet'), 'anim-page-turn');
  }
};
A.enter_locs = () => {
  if (!LT.sel) { const lib = D.locations.find((l) => l.name === '藏书楼') || D.locations[0]; LT.sel = lib.id; LT.path(lib.id).forEach((p) => LT.open.add(p.id)); }
  LT.refresh();
};
document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-locs')) return;
  if (e.target.id === 'ltQ') { LT.q = e.target.value.trim(); LT.refresh(false); return; }
  if (e.target.closest('#ltFullForm') && !LT.dirty) { LT.dirty = true; $('#ltDet .in-bar')?.classList.add('is-dirty'); }
  if (e.target.dataset.inInput) {
    const cnt = $(`#ltDet [data-cnt-for="in_${e.target.dataset.inInput}"]`);
    if (cnt) cnt.textContent = `${U.len(e.target.value).toLocaleString()} 字`;
  }
});
document.addEventListener('dblclick', (e) => {
  const dbl = e.target.closest('#ltDet [data-in-dbl]');
  if (dbl && !LT.fullEdit) { LT.editingKey = dbl.dataset.inDbl; $('#ltDet').innerHTML = LT.detail(); $(`#ltDet [data-in-input="${LT.editingKey}"]`)?.focus(); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-locs')) return;
  const cur = D.locById[LT.sel];
  if (e.target.id === 'ltToPrep') { PR.stage = 'world'; PR.beat = 3; go('prep'); return; }
  if (e.target.id === 'ltAdd') { LT.openCreateDialog(); return; }

  /* 单字段原地编辑与原地请书灵 */
  const ie = e.target.closest('[data-in-edit]');
  if (ie && cur) { LT.editingKey = ie.dataset.inEdit; $('#ltDet').innerHTML = LT.detail(); $(`#ltDet [data-in-input="${LT.editingKey}"]`)?.focus(); return; }
  if (e.target.closest('[data-in-cancel]')) { LT.editingKey = null; $('#ltDet').innerHTML = LT.detail(); return; }
  const isv = e.target.closest('[data-in-save]');
  if (isv && cur) {
    const k = isv.dataset.inSave, el = $(`#ltDet [data-in-input="${k}"]`);
    if (el) cur[k] = el.value;
    LT.editingKey = null; $('#ltDet').innerHTML = LT.detail();
    const row = $(`#ltDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast(`已原地落墨保存「${LT.labelOf(k)}」`); return;
  }
  const ia = e.target.closest('[data-in-ai]');
  if (ia && cur) {
    const k = ia.dataset.inAi;
    LT.editingKey = null; LT.aiSuggest = { key: k, loading: true, text: '' };
    $('#ltDet').innerHTML = LT.detail();
    await wait(480);
    LT.aiSuggest = { key: k, loading: false, text: U.aiDraftForField(LT.labelOf(k), cur[k], cur.name) };
    $('#ltDet').innerHTML = LT.detail(); return;
  }
  const iap = e.target.closest('[data-in-ai-apply]');
  if (iap && cur) {
    const k = iap.dataset.inAiApply, el = $(`#ltDet [data-in-ai-text="${k}"]`);
    if (el) cur[k] = el.value;
    LT.aiSuggest = null; $('#ltDet').innerHTML = LT.detail();
    const row = $(`#ltDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast(`已落墨采用「${LT.labelOf(k)}」`); return;
  }
  if (e.target.closest('[data-in-ai-discard]')) { LT.aiSuggest = null; $('#ltDet').innerHTML = LT.detail(); return; }

  /* 整页原地执笔态 */
  if (e.target.id === 'ltEnterEdit' && cur) { LT.fullEdit = true; LT.dirty = false; LT.guardExit = false; LT.editingKey = null; LT.aiSuggest = null; LT.refresh(true); return; }
  if (e.target.id === 'ltFullSave' && cur) {
    const v = U.readForm($('#ltFullForm'));
    if (!v.name?.trim()) { toast('请填写地点名称'); return; }
    v.parentId = v.parentId || null;
    v.aliases = v.aliases ? v.aliases.split(/[、,，\n]/).map((s) => s.trim()).filter(Boolean) : [];
    Object.assign(cur, v);
    LT.rebuildChildren(); LT.path(cur.id).forEach((p) => LT.open.add(p.id));
    LT.fullEdit = false; LT.dirty = false; LT.guardExit = false;
    toast('地点档案已原地保存'); LT.refresh(); return;
  }
  if (e.target.id === 'ltFullCancel') {
    if (LT.dirty) { LT.guardExit = true; const g = $('#ltGuard'); if (g) g.hidden = false; return; }
    LT.fullEdit = false; $('#ltDet').innerHTML = LT.detail(); return;
  }
  if (e.target.id === 'ltGuardStay') { LT.guardExit = false; const g = $('#ltGuard'); if (g) g.hidden = true; return; }
  if (e.target.id === 'ltGuardDrop') { LT.fullEdit = false; LT.dirty = false; LT.guardExit = false; $('#ltDet').innerHTML = LT.detail(); return; }

  if (e.target.id === 'ltAddState' && cur) { LT.openStateDialog(cur); return; }
  if (e.target.id === 'ltDel' && cur) {
    U.confirmDanger(`确认删除地点「${cur.name}」？`, '软删除后该地点将从舆图树中移出。', () => {
      const idx = D.locations.indexOf(cur); if (idx >= 0) D.locations.splice(idx, 1);
      delete D.locById[cur.id]; LT.rebuildChildren(); LT.sel = D.locations[0]?.id; LT.fullEdit = false; toast('已删除地点'); LT.refresh();
    });
    return;
  }
  const tog = e.target.closest('[data-ltog]');
  if (tog) { const id = tog.dataset.ltog; LT.open.has(id) ? LT.open.delete(id) : LT.open.add(id); LT.refresh(false); return; }
  const n = e.target.closest('[data-lid]');
  if (n) { LT.sel = n.dataset.lid; LT.fullEdit = false; LT.dirty = false; LT.editingKey = null; LT.aiSuggest = null; if (n.dataset.ljump !== undefined) LT.path(LT.sel).forEach((p) => p.id !== LT.sel && LT.open.add(p.id)); LT.tab = 'overview'; LT.refresh(); $('#ltTree .lt-row.on')?.scrollIntoView({ block: 'nearest' }); return; }
  const f = e.target.closest('[data-ltf]'); if (f) { LT[f.dataset.ltf] = !LT[f.dataset.ltf]; f.classList.toggle('on'); LT.refresh(false); return; }
  const all = e.target.closest('[data-lt-all]'); if (all) { if (all.dataset.ltAll === '1') D.locations.forEach((l) => l.children.length && LT.open.add(l.id)); else { LT.open.clear(); LT.path(LT.sel).forEach((p) => LT.open.add(p.id)); } LT.refresh(false); return; }
  const t = e.target.closest('[data-lttab]'); if (t) { LT.tab = t.dataset.lttab; LT.editingKey = null; LT.aiSuggest = null; $('#ltDet').innerHTML = LT.detail(); return; }
  if (e.target.closest('[data-lt-clear]')) { Object.assign(LT, { q: '', danger: false, hidden: false, draft: false }); $('#view-locs').innerHTML = V.locs(); LT.refresh(); }
});
