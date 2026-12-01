/* 地点风物：层级树（Location.parentId）+ 档案；字段对齐 Location / LocationState / LocationRule / LocationFaction */
const LT = { q: '', open: new Set(), sel: null, tab: 'overview', danger: false, hidden: false, draft: false };
LT.glyph = { 区域: '区', 城: '城', 坊区: '坊', 宗门: '宗', 建筑: '建', 街巷: '巷', 秘境: '秘', 岛屿: '岛', 关隘: '关' };
LT.envFields = [['description', '描述'], ['environment', '环境'], ['atmosphere', '氛围'], ['terrain', '地形'], ['climate', '气候']];
LT.path = (id) => { const p = []; let n = D.locById[id]; while (n) { p.unshift(n); n = D.locById[n.parentId]; } return p; };
LT.descCount = (id) => D.locById[id].children.reduce((t, c) => t + 1 + LT.descCount(c), 0);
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
  const kids = l.children.map((c) => D.locById[c]);
  const open = keep ? true : LT.open.has(l.id);
  const hit = LT.filtering() && LT.match(l);
  const name = LT.q && l.name.includes(LT.q) ? l.name.replace(LT.q, `<mark>${LT.q}</mark>`) : l.name;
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
  const l = D.locById[LT.sel], path = LT.path(l.id), kids = l.children.map((c) => D.locById[c]);
  const tabs = [['overview', '概览'], ['states', `地点状态 ${l.stateCount}`], ['rules', `规则 ${l.ruleCount}`], ['factions', `势力 ${l.factionCount}`], ['relations', '关系记录']];
  let body;
  if (LT.tab === 'overview') {
    const filled = LT.envFields.filter(([k]) => l[k]), empty = LT.envFields.filter(([k]) => !l[k]);
    body = `${l.summary ? `<p class="lead serif">${U.esc(l.summary)}</p>` : ''}
      <div class="det-strip"><div><dt>危险等级</dt><dd>${U.danger(l.dangerLevel)}</dd></div><div><dt>存续状态</dt><dd>${l.lifecycleStatus}</dd></div><div><dt>可见性</dt><dd>${l.visibility}</dd></div>
        <div><dt>重要度</dt><dd>${U.ticks(l.importance)} ${l.importance}</dd></div><div><dt>正史</dt><dd>${U.canon(l.canonStatus, true)}</dd></div><div><dt>进入规则</dt><dd>${l.accessRule || '<span class="muted">—</span>'}</dd></div></div>
      <h4 class="det-g">环境与风物 <span class="muted small">已填 ${filled.length}/${LT.envFields.length}</span></h4>
      ${filled.map(([k, lb]) => U.reading(k, lb, l[k], { idPrefix: 'l' })).join('')}${U.emptyGroup(empty)}
      ${kids.length ? `<h4 class="det-g">下辖地点 <span class="muted small">${kids.length} 处直属 · 共 ${LT.descCount(l.id)} 处</span></h4>
      <div class="sub-locs">${kids.map((k) => `<button class="sub-loc" data-lid="${k.id}" data-ljump><span class="lt-g">${LT.glyph[k.locationType] || '地'}</span><b class="serif">${k.name}</b><span class="small muted">${k.locationType}${k.children.length ? ` · ${LT.descCount(k.id)} 处` : ''}</span>${U.danger(k.dangerLevel)}</button>`).join('')}</div>` : ''}`;
  } else if (LT.tab === 'states') {
    body = !l.stateCount ? '<div class="ro-empty"><b class="serif">还没有地点状态</b><span class="small muted">记录某章前后的控制者、危险度、环境变化。</span><button class="btn sm ink">新增状态</button></div>' : `<div class="tl">${Array.from({ length: l.stateCount }, (_, i) => `<div class="tl-i ${i === 0 ? 'cur' : ''}"><span class="tl-dot"></span><div class="tl-c"><div class="tl-h"><b class="serif">${['封阁', '雾起', '清雾令', '火后', '重开'][i]}</b><span class="tag">第 ${[72, 40, 23, 9, 1][i]} 章</span>${i === 0 ? '<span class="tag gold">当前</span>' : ''}</div><dl class="kv kv--inline"><div><dt>存续</dt><dd>${['封印', '存续', '存续', '被毁', '存续'][i]}</dd></div><div><dt>危险</dt><dd>${['致命', '高', '中', '高', '低'][i]}</dd></div><div><dt>控制情况</dt><dd>${['夜巡司', '天机阁', '夜巡司', '无人', '天机阁'][i]}</dd></div></dl><div class="small"><span class="muted">事件摘要 · </span>${U.esc(D.sent[(i * 5) % D.sent.length])}</div></div></div>`).join('')}</div>`;
  } else body = `<div class="ro-empty"><b class="serif">${tabs.find(([k]) => k === LT.tab)[1]}</b><span class="small muted">专用子资源保持现有表单结构，仅换为纸页样式。</span></div>`;
  return `<nav class="crumb">${path.map((p, i) => i < path.length - 1 ? `<button data-lid="${p.id}" data-ljump>${p.name}</button><i>/</i>` : `<b>${p.name}</b>`).join('')}</nav>
    <div class="det-h"><span class="det-glyph map">${LT.glyph[l.locationType] || '地'}</span><div class="grow"><h2>${l.name}</h2><div class="small muted">${l.locationType}${l.narrativeRole ? ` · ${l.narrativeRole}` : ''}${l.aliases.length ? ` · 又名 ${l.aliases.join('、')}` : ''}</div></div>${U.canon(l.canonStatus, true)}<button class="btn sm">编辑</button></div>
    <div class="det-tabs">${tabs.map(([k, lb]) => `<button class="${k === LT.tab ? 'on' : ''}" data-lttab="${k}">${lb}</button>`).join('')}</div>
    <div class="det-body">${body}</div>`;
};

V.locs = () => V.shell('locations', `
${V.moduleHead('世界脉络', '地点风物', '管理当前小说中的地点、环境、势力归属与相关规则。', '<button class="btn ink">新增地点</button>', '地点按「所属上级」组成舆图树：默认只展开主舞台，每个节点显示下辖总数。搜索与筛选会保留命中项的上级链路，未命中的上级以浅墨显示。档案顶部给面包屑，下辖地点在档案里可直接跳转。')}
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
  if (detail) { $('#ltDet').innerHTML = LT.detail(); replay($('#ltDet'), 'anim-page-turn'); }
};
A.enter_locs = () => {
  if (!LT.sel) { const lib = D.locations.find((l) => l.name === '藏书楼'); LT.sel = lib.id; LT.path(lib.id).forEach((p) => LT.open.add(p.id)); }
  LT.refresh();
};
document.addEventListener('input', (e) => { if (e.target.id === 'ltQ') { LT.q = e.target.value.trim(); LT.refresh(false); } });
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view-locs')) return;
  const tog = e.target.closest('[data-ltog]');
  if (tog) { const id = tog.dataset.ltog; LT.open.has(id) ? LT.open.delete(id) : LT.open.add(id); LT.refresh(false); return; }
  const n = e.target.closest('[data-lid]');
  if (n) { LT.sel = n.dataset.lid; if (n.dataset.ljump !== undefined) LT.path(LT.sel).forEach((p) => p.id !== LT.sel && LT.open.add(p.id)); LT.tab = 'overview'; LT.refresh(); $('#ltTree .lt-row.on')?.scrollIntoView({ block: 'nearest' }); }
  const f = e.target.closest('[data-ltf]'); if (f) { LT[f.dataset.ltf] = !LT[f.dataset.ltf]; f.classList.toggle('on'); LT.refresh(false); }
  const all = e.target.closest('[data-lt-all]'); if (all) { if (all.dataset.ltAll === '1') D.locations.forEach((l) => l.children.length && LT.open.add(l.id)); else { LT.open.clear(); LT.path(LT.sel).forEach((p) => LT.open.add(p.id)); } LT.refresh(false); }
  const t = e.target.closest('[data-lttab]'); if (t) { LT.tab = t.dataset.lttab; $('#ltDet').innerHTML = LT.detail(); }
  if (e.target.closest('[data-lt-clear]')) { Object.assign(LT, { q: '', danger: false, hidden: false, draft: false }); $('#view-locs').innerHTML = V.locs(); LT.refresh(); }
});
