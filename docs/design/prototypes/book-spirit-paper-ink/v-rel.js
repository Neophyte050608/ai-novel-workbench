/* 关系脉络：聚焦一人的 1–2 度关系网，不画全量毛线团；字段对齐 Relationship */
const RG = { focus: 'c0', depth: 1, types: new Set(), confirmed: false, minImp: 0, pos: {}, hover: null };
RG.W = 860; RG.H = 600; RG.CX = 430; RG.CY = 300;
RG.edgesOf = (id) => D.relationships.filter((r) => (r.a === id || r.b === id) && (!RG.types.size || RG.types.has(r.type)) && (!RG.confirmed || r.canonStatus === 'confirmed'));
RG.other = (r, id) => (r.a === id ? r.b : r.a);
RG.layout = () => {
  const f = RG.focus, e1 = RG.edgesOf(f).filter((r) => D.charById[RG.other(r, f)].importance >= RG.minImp);
  e1.sort((x, y) => x.type.localeCompare(y.type, 'zh') || D.charById[RG.other(y, f)].importance - D.charById[RG.other(x, f)].importance);
  const ring1 = e1.map((r) => RG.other(r, f));
  const pos = { [f]: [RG.CX, RG.CY] };
  ring1.forEach((id, i) => { const a = (i / ring1.length) * Math.PI * 2 - Math.PI / 2; pos[id] = [RG.CX + Math.cos(a) * 185, RG.CY + Math.sin(a) * 170]; });
  let ring2 = [], hidden = 0;
  if (RG.depth === 2) {
    const cand = new Map();
    ring1.forEach((id) => RG.edgesOf(id).forEach((r) => { const o = RG.other(r, id); if (o !== f && !pos[o] && D.charById[o].importance >= RG.minImp) cand.set(o, id); }));
    const all = [...cand.keys()].sort((a, b) => D.charById[b].importance - D.charById[a].importance);
    ring2 = all.slice(0, 28); hidden = all.length - ring2.length;
    const ang = (id) => Math.atan2(pos[cand.get(id)][1] - RG.CY, pos[cand.get(id)][0] - RG.CX);
    ring2.sort((a, b) => ang(a) - ang(b)).forEach((id, i) => { const a = (i / ring2.length) * Math.PI * 2 - Math.PI / 2 + 0.08; pos[id] = [RG.CX + Math.cos(a) * 345, RG.CY + Math.sin(a) * 270]; });
  }
  const ids = new Set(Object.keys(pos));
  const inner = new Set([f, ...ring1]);
  const edges = D.relationships.filter((r) => ids.has(r.a) && ids.has(r.b) && (inner.has(r.a) || inner.has(r.b)) && (!RG.types.size || RG.types.has(r.type)) && (!RG.confirmed || r.canonStatus === 'confirmed'));
  return { pos, ring1, ring2, edges, hidden, e1 };
};
RG.svg = () => {
  const { pos, ring1, ring2, edges, hidden } = RG.layout();
  const old = RG.pos; RG.pos = pos;
  const tier = (id) => (id === RG.focus ? 0 : ring1.includes(id) ? 1 : 2);
  const es = edges.map((r) => {
    const [x1, y1] = pos[r.a], [x2, y2] = pos[r.b], core = r.a === RG.focus || r.b === RG.focus;
    const mx = (x1 + x2) / 2 + (y2 - y1) * 0.08, my = (y1 + y2) / 2 - (x2 - x1) * 0.08;
    return `<g class="rg-e ${core ? 'core' : 'far'} ${r.canonStatus === 'draft' ? 'draft' : ''}" data-a="${r.a}" data-b="${r.b}"><path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" style="stroke-width:${core ? 0.6 + r.strength * 0.22 : 0.8}"/>${core ? `<text x="${mx}" y="${my}">${r.type}</text>` : ''}</g>`;
  }).join('');
  const ns = Object.keys(pos).map((id) => {
    const c = D.charById[id], t = tier(id), [x, y] = pos[id], [ox, oy] = old[id] || [RG.CX, RG.CY];
    const w = t === 0 ? 96 : t === 1 ? 74 : 60, h = t === 0 ? 40 : t === 1 ? 30 : 24;
    return `<g class="rg-n t${t} ${c.canonStatus === 'draft' ? 'draft' : ''}" data-rid="${id}" data-x="${x}" data-y="${y}" style="transform:translate(${ox}px,${oy}px)"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="4"/><text y="${t === 0 ? 6 : 4}">${c.name}</text>${c.lifeStatus !== '存活' && t < 2 ? `<text class="rg-life" x="${w / 2 - 6}" y="${-h / 2 + 10}">${{ 已故: '殁', 失踪: '踪', 未知: '?' }[c.lifeStatus]}</text>` : ''}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${RG.W} ${RG.H}" id="rgSvg"><g class="rg-rings"><ellipse cx="${RG.CX}" cy="${RG.CY}" rx="185" ry="170"/>${RG.depth === 2 ? `<ellipse cx="${RG.CX}" cy="${RG.CY}" rx="345" ry="270"/>` : ''}</g><g class="rg-es">${es}</g><g class="rg-ns">${ns}</g></svg>
    <div class="rg-legend small muted"><span><i class="lg-solid"></i>已确认</span><span><i class="lg-dash"></i>草稿</span><span>线越粗关系越强</span>${hidden ? `<span class="tag">另有 ${hidden} 位二度人物未显示 · 提高重要度门槛或切换焦点</span>` : ''}</div>`;
};
RG.side = () => {
  const c = D.charById[RG.focus], { e1 } = RG.layout(), by = {};
  e1.forEach((r) => (by[r.type] ||= []).push(r));
  return `<div class="det-h"><span class="det-glyph">${c.name[0]}</span><div class="grow"><h3 class="serif">${c.name}${U.life(c.lifeStatus)}</h3><div class="small muted">${c.role} · ${c.kind} · ${c.relCount} 条关系</div></div>${U.canon(c.canonStatus)}</div>
    <div class="rel-groups">${Object.entries(by).map(([t, rs]) => `<div class="rel-g"><div class="rel-g__h serif">${t}<span class="muted small">${rs.length}</span></div>${rs.map((r) => { const o = D.charById[RG.other(r, c.id)]; return `<button class="rel-chip ${r.canonStatus === 'draft' ? 'wet' : ''}" data-rid="${o.id}" title="${r.isCurrent ? '当前有效' : '已结束'}">${o.name}<em>${r.strength}</em></button>`; }).join('')}</div>`).join('') || '<p class="small muted">当前筛选下没有关系。</p>'}</div>
    <p class="small muted">点任意名帖即可切换焦点；双击名帖打开人物档案。</p>`;
};
V.rel = () => V.shell('relationships', `
${V.moduleHead('世界脉络', '关系脉络', '全书人物与连线。', '<button class="btn ink">新增关系</button>', `全书 ${D.characters.length} 人、${D.relationships.length} 条关系，不一次性铺满画布。默认聚焦一人看一度关系，可切到二度（最多 28 位，按重要度取舍并告知未显示数量）。类型、正史、重要度门槛都能收窄；点名帖即换焦点，名帖会滑到新位置。`)}
<div class="rg-bar paper">
  <input class="ro-search" id="rgQ" list="rgNames" placeholder="输入人物名聚焦"><datalist id="rgNames">${D.characters.map((c) => `<option value="${c.name}">`).join('')}</datalist>
  <div class="seg"><button data-rgd="1" class="on">一度</button><button data-rgd="2">二度</button></div>
  <label class="small"><input type="checkbox" id="rgConf"> 只看已确认</label>
  <label class="small">重要度 ≥ <input type="range" id="rgImp" min="0" max="8" value="0"><b id="rgImpV">0</b></label>
  <span class="grow"></span>
  <div class="lt-chips">${D.relTypes.map((t) => `<button data-rgt="${t}">${t}</button>`).join('')}</div>
</div>
<div class="rg-layout"><div class="rg-canvas paper" id="rgCanvas"></div><aside class="rg-side paper" id="rgSide"></aside></div>`, { mood: 'idle', moodText: '候笔' });

RG.refresh = () => {
  $('#rgCanvas').innerHTML = RG.svg(); $('#rgSide').innerHTML = RG.side();
  requestAnimationFrame(() => requestAnimationFrame(() => $$('#rgSvg .rg-n').forEach((n) => (n.style.transform = `translate(${n.dataset.x}px,${n.dataset.y}px)`))));
};
A.enter_rel = () => RG.refresh();
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view-rel')) return;
  const n = e.target.closest('[data-rid]'); if (n && n.dataset.rid !== RG.focus) { RG.focus = n.dataset.rid; RG.refresh(); }
  const d = e.target.closest('[data-rgd]'); if (d) { RG.depth = +d.dataset.rgd; $$('[data-rgd]').forEach((b) => b.classList.toggle('on', b === d)); RG.refresh(); }
  const t = e.target.closest('[data-rgt]'); if (t) { RG.types.has(t.dataset.rgt) ? RG.types.delete(t.dataset.rgt) : RG.types.add(t.dataset.rgt); t.classList.toggle('on'); RG.refresh(); }
});
document.addEventListener('dblclick', (e) => { const n = e.target.closest('#view-rel [data-rid]'); if (n) { RO.sel = n.dataset.rid; go('chars'); } });
document.addEventListener('change', (e) => {
  if (e.target.id === 'rgConf') { RG.confirmed = e.target.checked; RG.refresh(); }
  if (e.target.id === 'rgQ') { const c = D.characters.find((x) => x.name === e.target.value.trim()); if (c) { RG.focus = c.id; RG.refresh(); e.target.value = ''; } }
});
document.addEventListener('input', (e) => { if (e.target.id === 'rgImp') { RG.minImp = +e.target.value; $('#rgImpV').textContent = RG.minImp; RG.refresh(); } });
document.addEventListener('mouseover', (e) => {
  const svg = $('#rgSvg'); if (!svg || !e.target.closest('#rgSvg')) return;
  const n = e.target.closest('.rg-n'); const id = n?.dataset.rid;
  if (id === RG.hover) return; RG.hover = id;
  svg.classList.toggle('hovering', !!id);
  $$('.rg-e', svg).forEach((g) => g.classList.toggle('hi', !!id && (g.dataset.a === id || g.dataset.b === id)));
  $$('.rg-n', svg).forEach((g) => g.classList.toggle('hi', !!id && (g.dataset.rid === id || $$(`.rg-e.hi[data-a="${g.dataset.rid}"], .rg-e.hi[data-b="${g.dataset.rid}"]`, svg).length > 0)));
});
