/* 关系脉络 v6：三视角全域因果网（人物网 / 全域因果网 / 势力格局）+ 图谱/台账双视图
   + 点击金线原地执笔（含多阶段演进时间轴、证据回溯、原地请书灵补写）+ 灵光待审层 + 书灵诊脉 */
const RG = {
  focus: 'c0',
  _lastFocusChar: 'c0',
  focusKey: 'character:c0',
  mode: 'chars',       // 'chars' | 'omni' | 'factions'
  viewMode: 'graph',   // 'graph' | 'ledger'
  depth: 1,
  types: new Set(),
  entityFilter: new Set(['character', 'faction', 'location', 'story_item', 'world_rule']),
  confirmed: false,
  includePast: true,
  minImp: 0,
  showGhost: true,
  sel: null,           // null | { kind: 'edge', id } | { kind: 'ghost', id } | { kind: 'diag' }
  aiSuggest: null,     // { edgeId, loading, text }
  diagItems: null,
  pos: {},
  hover: null,
  W: 860,
  H: 590,
  CX: 430,
  CY: 295,
};

RG.ENT_META = {
  character:  { glyph: '人', label: '人物', cls: 'is-char' },
  faction:    { glyph: '势', label: '势力', cls: 'is-faction' },
  location:   { glyph: '地', label: '地点', cls: 'is-location' },
  story_item: { glyph: '器', label: '器物', cls: 'is-item' },
  world_rule: { glyph: '界', label: '规则', cls: 'is-rule' },
  ability:    { glyph: '术', label: '能力', cls: 'is-ability' },
};

RG.ALL_REL_TYPES = ['师徒', '同门', '敌对', '亲属', '盟友', '上下级', '爱慕', '利用', '债约', '旧识', '成员', '长老', '领袖', '据点', '控制', '持有', '受约束', '维护', '常驻', '出没'];

/* 透明专表路由规则（对齐后端 dedicatedRelationshipRoutes，自动归档不拦截作者） */
RG.storageFor = (tA, tB) => {
  const pair = [tA, tB].sort().join(':');
  if (pair === 'character:faction') return '势力成员';
  if (pair === 'faction:faction') return '势力关系';
  if (pair === 'faction:location') return '地点势力';
  if (pair === 'faction:world_rule') return '势力规则';
  return '通用关系';
};

RG.parseKey = (k) => {
  const i = String(k || '').indexOf(':');
  return i > 0 ? [k.slice(0, i), k.slice(i + 1)] : ['character', String(k || 'c0')];
};

RG.entity = (type, id) => {
  const m = RG.ENT_META[type] || RG.ENT_META.character;
  if (type === 'character') {
    const c = D.charById[id]; if (!c) return null;
    return { key: `character:${c.id}`, type, id: c.id, name: c.name, glyph: m.glyph, kindLabel: m.label, sub: `${c.role} · ${c.kind}`, importance: c.importance ?? 5, canonStatus: c.canonStatus, lifeStatus: c.lifeStatus, raw: c };
  }
  if (type === 'faction') {
    const f = D.factions.find((x) => x.id === id); if (!f) return null;
    return { key: `faction:${f.id}`, type, id: f.id, name: f.name, glyph: m.glyph, kindLabel: m.label, sub: `${f.factionType} · ${f.narrativeRole || f.status}`, importance: f.importance ?? 6, canonStatus: f.canonStatus, lifeStatus: '存活', raw: f };
  }
  if (type === 'location') {
    const l = D.locById[id] || D.locations.find((x) => x.id === id); if (!l) return null;
    return { key: `location:${l.id}`, type, id: l.id, name: l.name, glyph: m.glyph, kindLabel: m.label, sub: `${l.locationType} · 危险 ${l.dangerLevel}`, importance: l.importance ?? 5, canonStatus: l.canonStatus, lifeStatus: '存活', raw: l };
  }
  if (type === 'story_item') {
    const it = D.storyItems.find((x) => x.id === id); if (!it) return null;
    return { key: `story_item:${it.id}`, type, id: it.id, name: it.name, glyph: m.glyph, kindLabel: m.label, sub: `${it.itemType} · 持有：${it.owner || '无主'}`, importance: it.importance ?? 6, canonStatus: it.canonStatus, lifeStatus: '存活', raw: it };
  }
  if (type === 'world_rule') {
    const ru = D.rules.find((x) => x.id === id); if (!ru) return null;
    return { key: `world_rule:${ru.id}`, type, id: ru.id, name: ru.title, glyph: m.glyph, kindLabel: m.label, sub: `${ru.ruleType} · ${ru.priority}`, importance: ru.importance ?? 7, canonStatus: ru.canonStatus, lifeStatus: '存活', raw: ru };
  }
  if (type === 'ability') {
    const ab = D.abilities.find((x) => x.id === id); if (!ab) return null;
    return { key: `ability:${ab.id}`, type, id: ab.id, name: ab.name, glyph: m.glyph, kindLabel: m.label, sub: `${ab.abilityType}`, importance: ab.importance ?? 6, canonStatus: ab.canonStatus, lifeStatus: '存活', raw: ab };
  }
  return null;
};

RG.entityByKey = (k) => { const [t, id] = RG.parseKey(k); return RG.entity(t, id); };

RG.listEntitiesByType = (type) => {
  if (type === 'character') return D.characters.slice(0, 40).map((c) => RG.entity('character', c.id));
  if (type === 'faction') return D.factions.map((f) => RG.entity('faction', f.id));
  if (type === 'location') return D.locations.slice(0, 35).map((l) => RG.entity('location', l.id));
  if (type === 'story_item') return D.storyItems.map((it) => RG.entity('story_item', it.id));
  if (type === 'world_rule') return D.rules.map((ru) => RG.entity('world_rule', ru.id));
  if (type === 'ability') return D.abilities.map((ab) => RG.entity('ability', ab.id));
  return [];
};

RG.allSearchableEntities = () => [
  ...D.characters.slice(0, 40).map((c) => RG.entity('character', c.id)),
  ...D.factions.map((f) => RG.entity('faction', f.id)),
  ...D.locations.slice(0, 24).map((l) => RG.entity('location', l.id)),
  ...D.storyItems.map((it) => RG.entity('story_item', it.id)),
  ...D.rules.map((ru) => RG.entity('world_rule', ru.id)),
].filter(Boolean);

/* 归一化全量边池（同时覆盖 D.relationships 与 D.entityLinks） */
RG.allEdges = () => {
  const charEdges = D.relationships.map((r) => ({
    id: r.id, pool: 'char', ref: r,
    sourceType: 'character', sourceId: r.a, sourceKey: `character:${r.a}`,
    targetType: 'character', targetId: r.b, targetKey: `character:${r.b}`,
    type: r.type, label: r.label || '', direction: r.direction || 'bidirectional',
    strength: r.strength ?? 6, isCurrent: r.isCurrent !== false,
    startsAt: r.startsAt || '', endsAt: r.endsAt || '',
    canonStatus: r.canonStatus || 'confirmed', storage: r.storage || '通用关系',
    description: r.description || '',
    evidenceLabel: r.evidenceLabel || '', evidenceChapter: r.evidenceChapter || null, evidenceScene: r.evidenceScene || null,
  }));
  const entEdges = D.entityLinks.map((e) => ({
    id: e.id, pool: 'entity', ref: e,
    sourceType: e.sourceType, sourceId: e.sourceId, sourceKey: `${e.sourceType}:${e.sourceId}`,
    targetType: e.targetType, targetId: e.targetId, targetKey: `${e.targetType}:${e.targetId}`,
    type: e.type, label: e.label || '', direction: e.direction || 'directed',
    strength: e.strength ?? 7, isCurrent: e.isCurrent !== false,
    startsAt: e.startsAt || '', endsAt: e.endsAt || '',
    canonStatus: e.canonStatus || 'confirmed', storage: e.storage || RG.storageFor(e.sourceType, e.targetType),
    description: e.description || '',
    evidenceLabel: e.evidenceLabel || '', evidenceChapter: e.evidenceChapter || null, evidenceScene: e.evidenceScene || null,
  }));
  return [...charEdges, ...entEdges];
};

RG.edgeById = (id) => RG.allEdges().find((e) => e.id === id) || null;
RG.pairKey = (aKey, bKey) => (aKey < bKey ? `${aKey}||${bKey}` : `${bKey}||${aKey}`);
RG.otherKey = (e, k) => (e.sourceKey === k ? e.targetKey : e.sourceKey);
RG.pendingGhosts = () => (D.relDrafts || []).filter((d) => d.status === 'pending');

RG.edgePass = (e) => {
  if (RG.mode === 'chars' && e.pool !== 'char') return false;
  if (RG.mode === 'factions') {
    const okF = (e.sourceType === 'faction' && ['faction', 'location', 'world_rule'].includes(e.targetType))
      || (e.targetType === 'faction' && ['faction', 'location', 'world_rule'].includes(e.sourceType));
    if (!okF) return false;
  }
  if (RG.mode === 'omni' && (!RG.entityFilter.has(e.sourceType) || !RG.entityFilter.has(e.targetType))) return false;
  if (RG.types.size && !RG.types.has(e.type)) return false;
  if (RG.confirmed && e.canonStatus !== 'confirmed') return false;
  if (!RG.includePast && !e.isCurrent) return false;
  return true;
};

/* ---------- 轻量居中新增弹窗（支持跨实体 + 透明专表路由） ---------- */
RG.openRelDialog = (relOrPrefill) => {
  const isLegacyEdit = Boolean(relOrPrefill && relOrPrefill.id && (relOrPrefill.a || relOrPrefill.sourceId));
  const pre = relOrPrefill || {};
  const [fType, fId] = RG.parseKey(RG.focusKey);
  const initAType = pre.sourceType || (pre.a ? 'character' : fType);
  const initAId = pre.sourceId || pre.a || fId;
  const initBType = pre.targetType || (pre.b ? 'character' : (RG.mode === 'factions' ? 'faction' : 'character'));
  const initBId = pre.targetId || pre.b || (RG.listEntitiesByType(initBType).find((x) => !(x.type === initAType && x.id === initAId))?.id || '');
  const typeOpts = Object.entries(RG.ENT_META).map(([k, v]) => [k, `${v.glyph} · ${v.label}`]);
  const optsFor = (tp) => RG.listEntitiesByType(tp).map((x) => [x.id, `${x.name}（${x.sub.split(' · ')[0]}）`]);

  U.dialog({
    title: isLegacyEdit ? '编辑关系' : '新增关系连线',
    subtitle: '支持人物与全域实体互联；命中专用表（势力成员 / 势力关系 / 地点势力 / 势力规则）时自动归档',
    size: 'standard',
    body: `<div class="f-stack" id="rgRelForm">
      <div class="f-grid">
        ${U.fSelect('sourceType', '甲端类型', initAType, typeOpts)}
        ${U.fSelect('sourceId', '甲端实体', initAId, optsFor(initAType), { req: true })}
        ${U.fSelect('targetType', '乙端类型', initBType, typeOpts)}
        ${U.fSelect('targetId', '乙端实体', initBId, optsFor(initBType), { req: true })}
      </div>
      <div class="scale-note" id="rgStorageHint" style="margin:0"><b>自动存储归属：</b><span>${RG.storageFor(initAType, initBType)}</span> · 无需跳去其他模块手动新建。</div>
      <div class="f-grid">
        ${U.fSelect('type', '标准关系类型', pre.type || (initAType === 'character' && initBType === 'faction' ? '成员' : '盟友'), RG.ALL_REL_TYPES, { req: true })}
        ${U.fInput('label', '具体称谓 / 标签', pre.label || '', { placeholder: '例如：外门抄书人 / 昔日同窗' })}
        ${U.fSelect('direction', '关系方向', pre.direction || 'bidirectional', [['bidirectional', '双向（↔）'], ['directed', '单向（甲 → 乙）']])}
        ${U.fSelect('canonStatus', '正史状态', pre.canonStatus || 'draft', [['draft', '草稿（虚线）'], ['confirmed', '已确认（实线）']])}
        ${U.fRange('strength', '关系强度（决定连线粗细）', pre.strength ?? 7)}
        ${U.fInput('startsAt', '起始章节 / 时间', pre.startsAt || '第 1 章', { placeholder: '例如：第 3 章' })}
        ${U.fText('description', '关系说明', pre.description || '', { rows: 3, placeholder: '说明渊源、契约或核心冲突点…' })}
      </div>
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="rgRelSave">${isLegacyEdit ? '保存关系' : '建立金线'}</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      const syncOpts = (tSel, idSel) => {
        const list = optsFor(tSel.value);
        idSel.innerHTML = list.map(([v, l]) => `<option value="${U.esc(v)}">${U.esc(l)}</option>`).join('');
        $('#rgStorageHint span', m).textContent = RG.storageFor($('[name=sourceType]', m).value, $('[name=targetType]', m).value);
      };
      $('[name=sourceType]', m).addEventListener('change', () => syncOpts($('[name=sourceType]', m), $('[name=sourceId]', m)));
      $('[name=targetType]', m).addEventListener('change', () => syncOpts($('[name=targetType]', m), $('[name=targetId]', m)));
      $('#rgRelSave', m).onclick = () => {
        const v = U.readForm($('#rgRelForm', m));
        if (!v.sourceId || !v.targetId || (v.sourceType === v.targetType && v.sourceId === v.targetId)) {
          toast('关系两端不能是同一实体'); return;
        }
        const storage = RG.storageFor(v.sourceType, v.targetType);
        let newId;
        if (isLegacyEdit && relOrPrefill.a) {
          Object.assign(relOrPrefill, { a: v.sourceId, b: v.targetId, type: v.type, label: v.label, direction: v.direction, canonStatus: v.canonStatus, strength: v.strength, startsAt: v.startsAt, description: v.description });
          newId = relOrPrefill.id;
        } else if (v.sourceType === 'character' && v.targetType === 'character') {
          newId = `r_${Date.now()}`;
          D.relationships.unshift({ id: newId, a: v.sourceId, b: v.targetId, type: v.type, label: v.label, direction: v.direction, canonStatus: v.canonStatus, strength: v.strength, isCurrent: true, startsAt: v.startsAt, endsAt: '', description: v.description, storage: '通用关系' });
          if (D.charById[v.sourceId]) D.charById[v.sourceId].relCount++;
          if (D.charById[v.targetId]) D.charById[v.targetId].relCount++;
        } else {
          newId = `el_${Date.now()}`;
          D.entityLinks.unshift({ id: newId, sourceType: v.sourceType, sourceId: v.sourceId, targetType: v.targetType, targetId: v.targetId, type: v.type, label: v.label, direction: v.direction, canonStatus: v.canonStatus, strength: v.strength, isCurrent: true, startsAt: v.startsAt, endsAt: '', description: v.description, storage });
          if (RG.mode === 'chars') RG.mode = 'omni';
        }
        RG.focusKey = `${v.sourceType}:${v.sourceId}`;
        if (v.sourceType === 'character') { RG.focus = v.sourceId; RG._lastFocusChar = v.sourceId; }
        RG.sel = { kind: 'edge', id: newId };
        U.dialog.close();
        toast(`已建立关系（自动归档至·${storage}）`);
        RG.rerender();
      };
    },
  });
};

RG.placeOuterRing = (items, parentMap, pos, rx, ry) => {
  if (!items.length) return;
  const norm = (a) => ((a + Math.PI / 2) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const byParent = new Map();
  items.forEach((k) => {
    const pk = parentMap.get(k);
    (byParent.get(pk) || byParent.set(pk, []).get(pk)).push(k);
  });
  const nodes = [];
  byParent.forEach((children, pk) => {
    const [px, py] = pos[pk] || [RG.CX, RG.CY - 100];
    const base = norm(Math.atan2(py - RG.CY, px - RG.CX));
    const step = Math.min(0.18, 1.1 / Math.max(1, children.length));
    children.forEach((k, i) => {
      const off = (i - (children.length - 1) / 2) * step;
      nodes.push({ k, a: ((base + off) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) });
    });
  });
  nodes.sort((u, v) => u.a - v.a);
  /* 轻量角度防重叠松弛：既紧贴父节点外侧扇区，又保证外环卡片彼此不遮挡 */
  const minGap = (Math.PI * 2) / Math.max(nodes.length + 1, 18);
  for (let pass = 0; pass < 12; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      const next = (i + 1) % nodes.length;
      let diff = nodes[next].a - nodes[i].a;
      if (next === 0) diff += Math.PI * 2;
      if (diff < minGap) {
        const push = (minGap - diff) / 2;
        nodes[i].a = (nodes[i].a - push + Math.PI * 2) % (Math.PI * 2);
        nodes[next].a = (nodes[next].a + push) % (Math.PI * 2);
      }
    }
  }
  nodes.forEach(({ k, a }) => {
    const rad = a - Math.PI / 2;
    pos[k] = [RG.CX + Math.cos(rad) * rx, RG.CY + Math.sin(rad) * ry];
  });
};

/* ---------- 画布布局（支持三视角 + 扇区二度放射 + 多阶段同对合并 + 灵光候选叠加） ---------- */
RG.layout = () => {
  const edgesAll = RG.allEdges().filter(RG.edgePass);
  const pos = {};
  const ghostNodes = new Set();
  const r2Parent = new Map();
  let ring1 = [], ring2 = [], hidden = 0;

  if (RG.mode === 'factions') {
    const facs = D.factions.map((f) => RG.entity('faction', f.id)).filter(Boolean);
    facs.forEach((f, i) => {
      const a = (i / Math.max(1, facs.length)) * Math.PI * 2 - Math.PI / 2;
      pos[f.key] = [RG.CX + Math.cos(a) * 180, RG.CY + Math.sin(a) * 150];
      ring1.push(f.key);
    });
    const satParent = new Map();
    edgesAll.forEach((e) => {
      if (pos[e.sourceKey] && !pos[e.targetKey] && !satParent.has(e.targetKey)) satParent.set(e.targetKey, e.sourceKey);
      if (pos[e.targetKey] && !pos[e.sourceKey] && !satParent.has(e.sourceKey)) satParent.set(e.sourceKey, e.targetKey);
    });
    ring2 = [...satParent.keys()].slice(0, 14);
    ring2.forEach((k) => r2Parent.set(k, satParent.get(k)));
    RG.placeOuterRing(ring2, r2Parent, pos, 350, 255);
  } else {
    if (!RG.entityByKey(RG.focusKey)) RG.focusKey = 'character:c0';
    if (RG.mode === 'chars' && !RG.focusKey.startsWith('character:')) RG.focusKey = `character:${RG.focus || 'c0'}`;
    const f = RG.focusKey;
    pos[f] = [RG.CX, RG.CY];

    const directEdges = edgesAll.filter((e) => e.sourceKey === f || e.targetKey === f);
    const r1Map = new Map();
    directEdges.forEach((e) => {
      const o = RG.otherKey(e, f), ent = RG.entityByKey(o);
      if (!ent || ent.importance < RG.minImp) return;
      if (!r1Map.has(o)) r1Map.set(o, { key: o, ent, type: e.type });
    });
    const r1List = [...r1Map.values()].sort((a, b) => a.ent.type.localeCompare(b.ent.type) || b.ent.importance - a.ent.importance);
    ring1 = r1List.map((x) => x.key);
    ring1.forEach((k, i) => {
      const a = (i / Math.max(1, ring1.length)) * Math.PI * 2 - Math.PI / 2;
      pos[k] = [RG.CX + Math.cos(a) * 195, RG.CY + Math.sin(a) * 168];
    });

    if (RG.depth === 2 && ring1.length) {
      /* 按内环父节点均衡抽样二度节点（轮询各父节点取高重要度分支），避免单一核心节点挤占半圈导致斜向长穿线 */
      const buckets = new Map(ring1.map((k) => [k, []]));
      const seen2 = new Set();
      ring1.forEach((k) => {
        const list = [];
        edgesAll.filter((e) => e.sourceKey === k || e.targetKey === k).forEach((e) => {
          const o = RG.otherKey(e, k), ent = RG.entityByKey(o);
          if (o !== f && !pos[o] && ent && ent.importance >= RG.minImp) list.push({ o, imp: ent.importance });
        });
        list.sort((a, b) => b.imp - a.imp);
        buckets.set(k, list);
      });
      const picked = [];
      let totalUnique = 0;
      const allUnique = new Set();
      buckets.forEach((list) => list.forEach((x) => allUnique.add(x.o)));
      totalUnique = allUnique.size;
      for (let round = 0; picked.length < 28 && round < 28; round++) {
        let added = false;
        for (const k of ring1) {
          if (picked.length >= 28) break;
          const list = buckets.get(k);
          while (list.length && seen2.has(list[0].o)) list.shift();
          if (list.length) {
            const item = list.shift();
            seen2.add(item.o);
            picked.push(item.o);
            r2Parent.set(item.o, k);
            added = true;
          }
        }
        if (!added) break;
      }
      ring2 = picked;
      hidden = Math.max(0, totalUnique - ring2.length);
      RG.placeOuterRing(ring2, r2Parent, pos, 352, 266);
    }
  }

  /* 灵光待审层：聚焦模式下优先叠加与当前焦点直连（或当前选中）的灵光候选，避免跨中心乱穿线 */
  const ghosts = [];
  if (RG.showGhost) {
    let gSlot = 0;
    const selGhostId = RG.sel?.kind === 'ghost' ? RG.sel.id : null;
    RG.pendingGhosts().forEach((gd) => {
      const sk = `${gd.sourceType}:${gd.sourceId}`, tk = `${gd.targetType}:${gd.targetId}`;
      if (!RG.entityByKey(sk) || !RG.entityByKey(tk)) return;
      if (RG.mode === 'chars' && (gd.sourceType !== 'character' || gd.targetType !== 'character')) return;
      if (RG.mode === 'factions' && gd.sourceType !== 'faction' && gd.targetType !== 'faction') return;
      const isSelected = gd.id === selGhostId;
      const touchesFocus = sk === RG.focusKey || tk === RG.focusKey;
      if (RG.mode !== 'factions' && !touchesFocus && !isSelected) return;
      const hasS = Boolean(pos[sk]), hasT = Boolean(pos[tk]);
      if (!hasS && !hasT) return;
      if (!hasS) { const a = -0.45 + gSlot++ * 0.78; pos[sk] = [RG.CX + Math.cos(a) * 268, RG.CY + Math.sin(a) * 212]; ghostNodes.add(sk); }
      if (!hasT) { const a = 0.55 + gSlot++ * 0.78; pos[tk] = [RG.CX + Math.cos(a) * 268, RG.CY + Math.sin(a) * 212]; ghostNodes.add(tk); }
      ghosts.push({ ...gd, sourceKey: sk, targetKey: tk });
    });
  }

  const ids = new Set(Object.keys(pos));
  const selEdgeId = RG.sel?.kind === 'edge' ? RG.sel.id : null;
  const r1Set = new Set(ring1);
  const r2Set = new Set(ring2);
  const visibleEdges = edgesAll.filter((e) => {
    if (!ids.has(e.sourceKey) || !ids.has(e.targetKey)) return false;
    if (e.id === selEdgeId) return true;
    if (RG.mode === 'factions') return true;
    /* 一度直连永远展示 */
    if (e.sourceKey === RG.focusKey || e.targetKey === RG.focusKey) return true;
    /* 二度放射枝：仅保留每个外环节点连向其所属内环父节点的清晰放射线 */
    if (r2Set.has(e.sourceKey) && r2Parent.get(e.sourceKey) === e.targetKey) return true;
    if (r2Set.has(e.targetKey) && r2Parent.get(e.targetKey) === e.sourceKey) return true;
    /* 内环相邻节点之间的短弦保留（跳过跨越中心的大斜线，保持图面清朗） */
    if (r1Set.has(e.sourceKey) && r1Set.has(e.targetKey)) {
      const i1 = ring1.indexOf(e.sourceKey), i2 = ring1.indexOf(e.targetKey);
      const diff = Math.min(Math.abs(i1 - i2), ring1.length - Math.abs(i1 - i2));
      return diff <= 2;
    }
    return false;
  });

  /* 同一对实体的多阶段演进合并为一条画布连线 + ×N 角标 */
  const pairGroups = new Map();
  visibleEdges.forEach((e) => {
    const pk = RG.pairKey(e.sourceKey, e.targetKey);
    (pairGroups.get(pk) || pairGroups.set(pk, []).get(pk)).push(e);
  });
  const collapsed = [...pairGroups.values()].map((list) => {
    const sorted = [...list].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || (b.strength - a.strength));
    return { primary: sorted[0], stages: sorted };
  });

  const e1 = edgesAll.filter((e) => e.sourceKey === RG.focusKey || e.targetKey === RG.focusKey);
  return { pos, ring1, ring2, r2Parent, collapsed, visibleEdges, ghosts, ghostNodes, hidden, e1 };
};

RG.nodeSize = (tier) => (tier === 0 ? [114, 42] : tier === 1 ? [92, 32] : [76, 25]);

/* 将连线两端裁剪到节点卡片外沿 + 4px 呼吸留白，箭头精确落在纸边而不被卡片遮挡 */
RG.trimPoint = (ax, ay, bx, by, w, h, pad = 4) => {
  const dx = bx - ax, dy = by - ay;
  const hw = w / 2 + pad, hh = h / 2 + pad;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return [ax, ay];
  const tx = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty, 0.45);
  return [ax + dx * t, ay + dy * t];
};

RG.qPt = (x1, y1, cx, cy, x2, y2, t) => {
  const u = 1 - t;
  return [u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2];
};

RG.edgeCurve = (x1, y1, x2, y2, w1, h1, w2, h2, kind) => {
  const [sx, sy] = RG.trimPoint(x1, y1, x2, y2, w1, h1, 3);
  const [ex, ey] = RG.trimPoint(x2, y2, x1, y1, w2, h2, 5);
  const mx = (sx + ex) / 2, my = (sy + ey) / 2;
  let cx = mx, cy = my;
  if (kind === 'chord' || kind === 'factions') {
    /* 弦线顺着圆周向外微拱，彻底避开中心焦点节点 */
    const vx = mx - RG.CX, vy = my - RG.CY;
    const d = Math.hypot(vx, vy) || 1;
    const bow = kind === 'chord' ? 34 : 22;
    cx = mx + (vx / d) * bow;
    cy = my + (vy / d) * bow;
  } else if (kind === 'ghost') {
    cx = mx - (ey - sy) * 0.14;
    cy = my + (ex - sx) * 0.14;
  } else {
    /* 放射金线仅保留极克制的丝线弧度 */
    cx = mx + (ey - sy) * 0.035;
    cy = my - (ex - sx) * 0.035;
  }
  return { sx, sy, cx, cy, ex, ey, d: `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}` };
};

RG.pillSvg = (lx, ly, text, stageCount = 1) => {
  const tw = Math.max(30, text.length * 10.5 + 12);
  const multi = stageCount > 1
    ? `<g transform="translate(${(tw / 2 + 11).toFixed(1)},0)"><rect class="rg-multi-bg" x="-10" y="-7.5" width="20" height="15" rx="7.5"/><text class="rg-multi-tx" y="3">×${stageCount}</text></g>`
    : '';
  return `<g class="rg-lbl" transform="translate(${lx.toFixed(1)},${ly.toFixed(1)})">
    <rect class="rg-lbl-bg" x="${(-tw / 2).toFixed(1)}" y="-8.5" width="${tw.toFixed(1)}" height="17" rx="8.5"/>
    <text class="rg-lbl-tx" y="3.2">${U.esc(text)}</text>
    ${multi}
  </g>`;
};

RG.nodeShapeSvg = (ent, w, h) => {
  if (ent.type === 'faction') {
    return `<rect class="rg-shape" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="2"/><rect x="${-w / 2 + 3}" y="${-h / 2 + 3}" width="${w - 6}" height="${h - 6}" rx="1" fill="none" stroke="var(--seal)" stroke-opacity=".35" stroke-width=".8"/>`;
  }
  if (ent.type === 'location') {
    const hw = w / 2, hh = h / 2, c = 6;
    return `<polygon class="rg-shape" points="${-hw + c},${-hh} ${hw - c},${-hh} ${hw},${-hh + c} ${hw},${hh - c} ${hw - c},${hh} ${-hw + c},${hh} ${-hw},${hh - c} ${-hw},${-hh + c}"/>`;
  }
  if (ent.type === 'story_item' || ent.type === 'world_rule' || ent.type === 'ability') {
    return `<rect class="rg-shape" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="3"/><line x1="${-w / 2 + 5}" y1="${-h / 2 + 4}" x2="${-w / 2 + 5}" y2="${h / 2 - 4}" stroke="var(--gold)" stroke-width="2"/>`;
  }
  return `<rect class="rg-shape" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2 > 16 ? 8 : 5}"/>`;
};

RG.svg = () => {
  const { pos, ring1, collapsed, ghosts, ghostNodes, hidden } = RG.layout();
  const old = RG.pos; RG.pos = pos;
  const tier = (k) => (RG.mode !== 'factions' && k === RG.focusKey ? 0 : ring1.includes(k) ? 1 : 2);
  const selEdgeId = RG.sel?.kind === 'edge' ? RG.sel.id : null;
  const selGhostId = RG.sel?.kind === 'ghost' ? RG.sel.id : null;

  /* 先画外环/弦线，再画核心一度金线，最后画灵光候选线，保证视觉层次清爽 */
  const sortedEdges = [...collapsed].sort((a, b) => {
    const ca = a.primary.sourceKey === RG.focusKey || a.primary.targetKey === RG.focusKey ? 1 : 0;
    const cb = b.primary.sourceKey === RG.focusKey || b.primary.targetKey === RG.focusKey ? 1 : 0;
    return ca - cb;
  });

  const es = sortedEdges.map(({ primary: r, stages }) => {
    const [x1, y1] = pos[r.sourceKey], [x2, y2] = pos[r.targetKey];
    const t1 = tier(r.sourceKey), t2 = tier(r.targetKey);
    const [w1, h1] = RG.nodeSize(t1), [w2, h2] = RG.nodeSize(t2);
    const isCore = RG.mode === 'factions' ? (t1 === 1 && t2 === 1) : (r.sourceKey === RG.focusKey || r.targetKey === RG.focusKey);
    const isChord = RG.mode !== 'factions' && t1 === 1 && t2 === 1;
    const isSel = stages.some((st) => st.id === selEdgeId);
    const curveKind = RG.mode === 'factions' ? (isCore ? 'factions' : 'spoke') : (isChord ? 'chord' : 'spoke');
    const g = RG.edgeCurve(x1, y1, x2, y2, w1, h1, w2, h2, curveKind);
    const cls = ['rg-e', isCore ? 'core' : (isChord ? 'chord' : 'far'), r.canonStatus === 'draft' ? 'draft' : '', !r.isCurrent ? 'past' : '', isSel ? 'sel' : ''].filter(Boolean).join(' ');
    const sw = isSel ? Math.max(2.4, 1 + r.strength * 0.18) : (isCore ? 1.0 + r.strength * 0.14 : (isChord ? 0.85 : 0.95));
    const marker = r.direction === 'directed' ? ' marker-end="url(#rgArrGold)"' : '';

    /* 放射金线标签沿奇偶索引错落排布在 t=0.45 / 0.62，彻底避免中心附近文字重叠 */
    let lblSvg = '';
    if (isCore || isSel) {
      const otherK = r.sourceKey === RG.focusKey ? r.targetKey : r.sourceKey;
      const idx = Math.max(0, ring1.indexOf(otherK));
      const frac = isCore && RG.mode !== 'factions' ? (idx % 2 === 0 ? 0.46 : 0.63) : 0.5;
      const tVal = r.sourceKey === RG.focusKey ? frac : (1 - frac);
      const [lx, ly] = RG.qPt(g.sx, g.sy, g.cx, g.cy, g.ex, g.ey, tVal);
      const text = isSel && r.label ? `${r.type}·${r.label.slice(0, 5)}` : r.type;
      lblSvg = RG.pillSvg(lx, ly, text, stages.length);
    }

    return `<g class="${cls}" data-rg-edge="${r.id}" data-a="${r.sourceKey}" data-b="${r.targetKey}">
      <path class="rg-e__hit" d="${g.d}"/>
      <path class="rg-e__vis" d="${g.d}" style="stroke-width:${sw.toFixed(2)}"${marker}/>
      ${lblSvg}
    </g>`;
  }).join('');

  const gs = ghosts.map((gd) => {
    const [x1, y1] = pos[gd.sourceKey], [x2, y2] = pos[gd.targetKey];
    const [w1, h1] = RG.nodeSize(tier(gd.sourceKey)), [w2, h2] = RG.nodeSize(tier(gd.targetKey));
    const isSel = gd.id === selGhostId;
    const g = RG.edgeCurve(x1, y1, x2, y2, w1, h1, w2, h2, 'ghost');
    const [lx, ly] = RG.qPt(g.sx, g.sy, g.cx, g.cy, g.ex, g.ey, 0.52);
    const marker = gd.direction === 'directed' ? ' marker-end="url(#rgArrLight)"' : '';
    return `<g class="rg-e core ghost ${isSel ? 'sel' : ''}" data-rg-ghost="${gd.id}" data-a="${gd.sourceKey}" data-b="${gd.targetKey}">
      <path class="rg-e__hit" d="${g.d}"/>
      <path class="rg-e__vis" d="${g.d}" style="stroke-width:1.9"${marker}/>
      ${RG.pillSvg(lx, ly, `灵·${gd.type}`, 1)}
    </g>`;
  }).join('');

  const ns = Object.keys(pos).map((k) => {
    const ent = RG.entityByKey(k); if (!ent) return '';
    const t = tier(k), [x, y] = pos[k], [ox, oy] = old[k] || [RG.CX, RG.CY];
    const isGhostN = ghostNodes.has(k);
    const [w, h] = RG.nodeSize(t);
    const showGlyph = RG.mode !== 'chars' || isGhostN;
    return `<g class="rg-n t${t} ${RG.ENT_META[ent.type]?.cls || ''} ${ent.canonStatus === 'draft' ? 'draft' : ''} ${isGhostN ? 'is-ghost' : ''}" data-rkey="${k}" data-x="${x}" data-y="${y}" style="transform:translate(${ox}px,${oy}px)">
      ${RG.nodeShapeSvg(ent, w, h)}
      ${showGlyph ? `<text class="rg-glyph-tag" x="${-w / 2 + 8}" y="${t === 0 ? 4 : 3}">${ent.glyph}</text>` : ''}
      <text x="${showGlyph ? 6 : 0}" y="${t === 0 ? 5 : 4}">${U.esc(ent.name.length > 5 && t > 0 ? ent.name.slice(0, 5) + '…' : ent.name)}</text>
      ${ent.lifeStatus && ent.lifeStatus !== '存活' && t < 2 ? `<text class="rg-life" x="${w / 2 - 6}" y="${-h / 2 + 11}">${{ 已故: '殁', 失踪: '踪', 未知: '?' }[ent.lifeStatus] || ''}</text>` : ''}
    </g>`;
  }).join('');

  return `<svg viewBox="0 0 ${RG.W} ${RG.H}" id="rgSvg">
    <defs>
      <marker id="rgArrGold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--gold)"/></marker>
      <marker id="rgArrLight" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1.5 L8.5 5 L1 8.5 z" fill="var(--light)"/></marker>
    </defs>
    <g class="rg-rings"><ellipse cx="${RG.CX}" cy="${RG.CY}" rx="195" ry="168"/>${RG.depth === 2 || RG.mode === 'factions' ? `<ellipse cx="${RG.CX}" cy="${RG.CY}" rx="352" ry="266"/>` : ''}</g>
    <g class="rg-es">${es}${gs}</g>
    <g class="rg-ns">${ns}</g>
  </svg>
  <div class="rg-canvas-foot">
    <span><i class="lg-solid"></i>正史·当前</span>
    <span><i class="lg-dash"></i>草稿</span>
    <span><i class="lg-past"></i>过往演进</span>
    <span><i class="lg-ghost"></i>灵光待审</span>
    <span class="grow"></span>
    <span>当前 ${Object.keys(pos).length} 节点 · ${collapsed.length} 线${ghosts.length ? ` · <b style="color:var(--light)">${ghosts.length} 条灵光候选</b>` : ''}</span>
    ${hidden ? `<span class="tag">另有 ${hidden} 位二度未显</span>` : ''}
  </div>`;
};

/* ---------- 右侧原地检视与执笔栏（节点态 / 金线原地执笔态 / 灵光待审态 / 诊脉态） ---------- */
RG.renderEdgeInspector = (edge) => {
  const sEnt = RG.entityByKey(edge.sourceKey), tEnt = RG.entityByKey(edge.targetKey);
  if (!sEnt || !tEnt) return '';
  const pairStages = RG.allEdges()
    .filter((x) => RG.pairKey(x.sourceKey, x.targetKey) === RG.pairKey(edge.sourceKey, edge.targetKey))
    .sort((a, b) => Number(a.isCurrent) - Number(b.isCurrent));
  const ai = RG.aiSuggest && RG.aiSuggest.edgeId === edge.id ? RG.aiSuggest : null;
  const arrow = edge.direction === 'directed' ? '→' : '↔';
  return `<div class="rg-edge-card" id="rgEdgeInspector" data-edge-id="${edge.id}">
    <div style="display:flex;align-items:center;gap:6px">
      <button class="btn ghost sm" type="button" id="rgBackNode">← 返回节点</button>
      <span class="grow"></span>
      <span class="tag gold">存于·${U.esc(edge.storage)}</span>
      ${U.canon(edge.canonStatus, true)}
    </div>
    <div class="rg-edge-head">
      <div class="rg-endpoints">
        <button class="btn ghost sm" style="padding:2px 6px" type="button" data-rkey="${sEnt.key}"><span class="tag">${sEnt.glyph}</span> ${U.esc(sEnt.name)}</button>
        <span style="color:var(--gold)">${arrow}</span>
        <button class="btn ghost sm" style="padding:2px 6px" type="button" data-rkey="${tEnt.key}"><span class="tag">${tEnt.glyph}</span> ${U.esc(tEnt.name)}</button>
      </div>
    </div>

    ${pairStages.length > 1 ? `<div class="rg-stage-tl">
      <div style="display:flex;align-items:center;justify-content:space-between"><span class="small muted">关系阶段演进（${pairStages.length} 段）</span><button class="btn ghost sm" type="button" id="rgEvolve">+ 演进为新阶段</button></div>
      ${pairStages.map((st) => `<button type="button" class="rg-stage-item ${st.id === edge.id ? 'on' : ''} ${st.isCurrent ? '' : 'past'}" data-rg-edge="${st.id}">
        <span class="tag ${st.isCurrent ? 'gold' : ''}">${st.isCurrent ? '当前' : '过往'}</span>
        <b class="serif">${U.esc(st.type)}</b>
        <span class="small muted grow">${U.esc(st.startsAt || '起章未标')}${st.endsAt ? `–${U.esc(st.endsAt)}` : ''}</span>
      </button>`).join('')}
    </div>` : `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
      <span class="small muted">原地微调即时落墨生效</span>
      <button class="btn sm" type="button" id="rgEvolve">演进为新阶段</button>
    </div>`}

    <div class="rg-inline-form">
      <label>标准关系类型
        <select id="rgInType">${RG.ALL_REL_TYPES.map((t) => `<option value="${t}" ${t === edge.type ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </label>
      <label>方向
        <select id="rgInDir"><option value="bidirectional" ${edge.direction !== 'directed' ? 'selected' : ''}>双向（↔）</option><option value="directed" ${edge.direction === 'directed' ? 'selected' : ''}>单向（甲 → 乙）</option></select>
      </label>
      <label class="span">具体称谓 / 标签
        <input id="rgInLabel" value="${U.esc(edge.label)}" placeholder="例如：宵禁追捕 / 昔日同窗">
      </label>
      <label class="span">关系强度（实时映射线宽：<b id="rgInStrV">${edge.strength}</b> / 10）
        <input type="range" id="rgInStr" min="1" max="10" value="${edge.strength}">
      </label>
      <label>起始章节
        <input id="rgInStart" value="${U.esc(edge.startsAt)}" placeholder="第 1 章">
      </label>
      <label>结束章节
        <input id="rgInEnd" value="${U.esc(edge.endsAt)}" placeholder="留空表示持续">
      </label>
      <div class="span" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px">
        <button class="btn sm ${edge.isCurrent ? 'ink' : ''}" type="button" id="rgToggleCurrent">${edge.isCurrent ? '状态：当前有效（点击转过往）' : '状态：已成过往（点击恢复当前）'}</button>
        ${edge.canonStatus === 'draft'
          ? '<button class="btn sm seal" type="button" id="rgStampCanon">落印确认为正史</button>'
          : '<button class="btn sm ghost" type="button" id="rgBackDraft">退回草稿</button>'}
      </div>
      <div class="span">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
          <span class="small muted">关系说明与戏剧张力</span>
          <button class="btn ghost sm" style="color:var(--light)" type="button" id="rgEdgeAi">请书灵补写渊源</button>
        </div>
        <textarea id="rgInDesc" rows="3" style="width:100%" placeholder="记录这段关系的起源、秘密约定或不可调和的矛盾…">${U.esc(edge.description)}</textarea>
      </div>
    </div>

    ${ai ? `<div class="in-ai-box">
      <div class="in-ai-box__h"><span class="tag light">灵 · 渊源与张力建议</span><span class="small muted grow">${ai.loading ? '书灵正在结合正史补写…' : '可微调后落墨采用'}</span></div>
      ${ai.loading ? '<p class="small muted" style="margin:0">正在检索双方档案与已确认章纲…</p>' : `
        <textarea class="in-ai-box__edit" id="rgEdgeAiText" rows="3">${U.esc(ai.text)}</textarea>
        <div style="display:flex;gap:6px;justify-content:flex-end">
          <button class="btn sm ghost" type="button" id="rgEdgeAiDrop">光散丢弃</button>
          <button class="btn sm ink" type="button" id="rgEdgeAiApply">落墨采用</button>
        </div>`}
    </div>` : ''}

    ${edge.evidenceLabel ? `<button type="button" class="rg-ev-chip" data-rg-ev-ch="${edge.evidenceChapter || 3}" data-rg-ev-sc="${edge.evidenceScene || 3}">
      <b>证</b><span class="grow">来源金线 · ${U.esc(edge.evidenceLabel)}</span><span class="small muted">回跳场景 →</span>
    </button>` : ''}

    <div style="display:flex;gap:6px;padding-top:8px;border-top:1px solid var(--line)">
      <span class="small muted grow">所有修改均已即时保存</span>
      <button class="btn sm ghost" style="color:var(--seal)" type="button" id="rgDelEdge">删除此线</button>
    </div>
  </div>`;
};

RG.renderGhostInspector = (gd) => {
  const sEnt = RG.entity(gd.sourceType, gd.sourceId), tEnt = RG.entity(gd.targetType, gd.targetId);
  if (!sEnt || !tEnt) return '';
  return `<div class="rg-ghost-card" data-ghost-id="${gd.id}">
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      <button class="btn ghost sm" type="button" id="rgBackNode">← 返回</button>
      <span class="tag light">灵光待审候选</span>
      <span class="small muted grow">${U.esc(gd.source)}</span>
    </div>
    <div class="rg-endpoints">
      <span class="tag">${sEnt.glyph}</span> ${U.esc(sEnt.name)}
      <span style="color:var(--light)">${gd.direction === 'directed' ? '→' : '↔'}</span>
      <span class="tag">${tEnt.glyph}</span> ${U.esc(tEnt.name)}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <span class="tag light">${U.esc(gd.type)}</span>
      <span class="tag gold">将存入·${U.esc(gd.storage || RG.storageFor(gd.sourceType, gd.targetType))}</span>
      ${gd.startsAt ? `<span class="tag">${U.esc(gd.startsAt)} 起</span>` : ''}
      ${gd.isEvolution ? '<span class="tag seal">可作为新阶段演进</span>' : ''}
    </div>
    <div class="rg-inline-form">
      <label class="span">称谓 / 标签（落墨前可直改）<input id="rgGhostLabel" value="${U.esc(gd.label || '')}"></label>
      <label class="span">关系说明<textarea id="rgGhostDesc" rows="3">${U.esc(gd.description || '')}</textarea></label>
    </div>
    ${gd.evidenceLabel ? `<button type="button" class="rg-ev-chip" data-rg-ev-ch="${gd.evidenceChapter || 3}" data-rg-ev-sc="${gd.evidenceScene || 3}"><b>证</b><span class="grow">${U.esc(gd.evidenceLabel)}</span><span>回跳 →</span></button>` : ''}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px">
      <button class="btn sm ghost" type="button" data-rg-ghost-drop="${gd.id}">光散丢弃</button>
      <button class="btn sm ink" type="button" data-rg-ghost-adopt="${gd.id}">落墨采用</button>
    </div>
  </div>`;
};

RG.runDiag = () => {
  const items = [];
  /* 1. 正史逻辑矛盾：失踪/已故人物仍有未封止的当前有效关系 */
  const gu = D.charById.c2;
  const guEdge = RG.allEdges().find((e) => e.pool === 'char' && (e.sourceId === 'c2' || e.targetId === 'c2') && e.isCurrent && !e.endsAt);
  if (gu && gu.lifeStatus === '失踪' && guEdge) {
    items.push({ id: 'dg_contradict', kind: 'warn', badge: '正史矛盾', title: `「${gu.name}」生命状态为失踪，但「${guEdge.type}」仍标为当前有效且无止章`, desc: '建议标为过往（或注明止于第 1 章失窃之夜），避免后续章节上下文误判其仍在场。', actionLabel: '一键补止章并转过往', action: 'fix-gu', edgeId: guEdge.id });
  }
  /* 2. 孤岛人物检测 */
  const isoChar = D.characters.find((c) => c.importance >= 5 && D.relationships.filter((r) => r.a === c.id || r.b === c.id).length <= 1) || D.characters[7];
  if (isoChar) {
    items.push({ id: 'dg_iso', kind: 'iso', badge: '孤岛提醒', title: `「${isoChar.name}」（重要度 ${isoChar.importance}）与主角团连线偏薄`, desc: '高重要度角色若缺少双向因果锚点，后续推演章纲时容易被边缘化。', actionLabel: '为其拉一条线', action: 'link-iso', targetId: isoChar.id });
  }
  /* 3. 张力缺口检测 */
  const ac = D.factions.find((f) => f.name === '暗潮社');
  const pairLabel = ac ? '暗潮社 ↔ 天机阁' : '天机阁 ↔ 南溟商盟';
  items.push({ id: 'dg_gap', kind: 'gap', badge: '张力缺口', title: `${pairLabel} 尚无显式利益/对抗连线`, desc: '西港残页流向与古阁失窃案高度重合，补一条暗中竞逐线能显著增强第一卷中段张力。', actionLabel: '生成灵光候选线到画布', action: 'spawn-gap', factionA: ac ? ac.id : 'f1', factionB: ac ? 'f1' : 'f6' });

  RG.diagItems = items;
  RG.sel = { kind: 'diag' };
  RG.rerender();
};

RG.renderDiagPanel = () => `<div class="rg-diag">
  <div style="display:flex;align-items:center;gap:6px">
    <button class="btn ghost sm" type="button" id="rgBackNode">← 返回</button>
    <span class="tag light">灵 · 书灵诊脉（规划蓝图）</span>
    <span class="grow"></span>
    <button class="btn ghost sm" type="button" id="rgReDiag">重新扫描</button>
  </div>
  <p class="small muted" style="margin:0">基于当前实体档案与因果网扫描出的结构提醒，所有修改均由你拍板执行，绝不擅自改动正史。</p>
  ${(RG.diagItems || []).map((it) => `<div class="rg-diag-item ${it.kind}">
    <div style="display:flex;align-items:center;gap:6px"><span class="tag ${it.kind === 'warn' ? 'seal' : it.kind === 'gap' ? 'light' : 'gold'}">${it.badge}</span><b class="serif" style="font-size:13.5px">${U.esc(it.title)}</b></div>
    <p class="small muted" style="margin:0">${U.esc(it.desc)}</p>
    <div style="display:flex;gap:6px;justify-content:flex-end">
      ${it.fixed ? '<span class="seal">已处理</span>' : `<button class="btn sm ${it.kind === 'gap' ? 'light' : 'ink'}" type="button" data-rg-diag-act="${it.id}">${U.esc(it.actionLabel)}</button>`}
    </div>
  </div>`).join('')}
</div>`;

RG.side = () => {
  if (RG.sel?.kind === 'diag') return RG.renderDiagPanel();
  if (RG.sel?.kind === 'ghost') {
    const gd = D.relDrafts.find((x) => x.id === RG.sel.id && x.status === 'pending');
    if (gd) return RG.renderGhostInspector(gd);
    RG.sel = null;
  }
  if (RG.sel?.kind === 'edge') {
    const edge = RG.edgeById(RG.sel.id);
    if (edge) return RG.renderEdgeInspector(edge);
    RG.sel = null;
  }

  const ent = RG.entityByKey(RG.focusKey) || RG.entity('character', 'c0');
  const { e1 } = RG.layout();
  const by = {};
  e1.forEach((e) => {
    const o = RG.entityByKey(RG.otherKey(e, ent.key));
    const gName = RG.mode === 'chars' ? e.type : `${o?.kindLabel || '实体'} · ${e.type}`;
    (by[gName] ||= []).push(e);
  });
  const pendingHere = RG.pendingGhosts().filter((g) => `${g.sourceType}:${g.sourceId}` === ent.key || `${g.targetType}:${g.targetId}` === ent.key);

  return `<div class="det-h">
      <span class="det-glyph">${U.esc(ent.glyph === '人' ? ent.name[0] : ent.glyph)}</span>
      <div class="grow">
        <h3 class="serif">${U.esc(ent.name)}${ent.lifeStatus && ent.lifeStatus !== '存活' ? U.life(ent.lifeStatus) : ''}</h3>
        <div class="small muted">${U.esc(ent.kindLabel)} · ${U.esc(ent.sub)} · ${e1.length} 条可见关系</div>
      </div>
      ${U.canon(ent.canonStatus)}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn sm" type="button" id="rgOpenEntity">打开完整档案</button>
      <button class="btn sm ink" type="button" id="rgAddForFocus">为其拉一条线</button>
    </div>
    ${pendingHere.length ? `<div class="rg-ghost-card">
      <div style="display:flex;align-items:center;justify-content:space-between"><span class="tag light">涉及此焦点的灵光候选（${pendingHere.length}）</span></div>
      ${pendingHere.map((g) => {
        const ok = `${g.sourceType}:${g.sourceId}` === ent.key ? `${g.targetType}:${g.targetId}` : `${g.sourceType}:${g.sourceId}`;
        const oe = RG.entityByKey(ok);
        return `<button type="button" class="rg-stage-item" data-rg-ghost="${g.id}"><span class="tag light">${U.esc(g.type)}</span><b class="serif grow">${U.esc(oe?.name || ok)}</b><span class="small muted">审阅 →</span></button>`;
      }).join('')}
    </div>` : ''}
    <div class="rel-groups">
      ${Object.entries(by).map(([gTitle, rs]) => `<div class="rel-g">
        <div class="rel-g__h serif">${U.esc(gTitle)}<span class="muted small">${rs.length}</span></div>
        ${rs.map((r) => {
          const o = RG.entityByKey(RG.otherKey(r, ent.key)); if (!o) return '';
          return `<span style="display:inline-flex;align-items:center;gap:3px">
            <button class="rel-chip ${r.canonStatus === 'draft' ? 'wet' : ''} ${r.isCurrent ? '' : 'faded'}" data-rkey="${o.key}" title="点击切换焦点">${RG.mode !== 'chars' ? `<small style="opacity:.65">${o.glyph}</small>` : ''}${U.esc(o.name)}<em>${r.strength}</em></button>
            <button class="btn ghost sm" style="padding:1px 5px;font-size:11px" data-rg-edge="${r.id}" title="原地编辑此关系">线</button>
          </span>`;
        }).join('')}
      </div>`).join('') || '<p class="small muted">当前视角与筛选下暂无关系，可切换「全域因果网」或为其拉一条线。</p>'}
    </div>
    <p class="small muted" style="margin:0">点击画布任意<b>金线</b>即可在此原地修改强度、起止章、演进阶段与说明；双击节点直达实体档案。</p>`;
};

/* ---------- 台账视图（批量审阅草稿 / 跨实体检索 / 灵光候选直采） ---------- */
RG.ledger = () => {
  const rows = RG.allEdges().filter(RG.edgePass).slice(0, 60);
  const ghosts = RG.showGhost ? RG.pendingGhosts() : [];
  return `<div class="paper rg-ledger">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap">
      <b class="serif">关系台账 · 当前视角共 ${rows.length} 条（前 60 条）${ghosts.length ? ` + ${ghosts.length} 条灵光待审` : ''}</b>
      <span class="small muted">点「在图谱定位」可立即切回画布并打开该线的原地执笔卡</span>
    </div>
    <table class="rg-tbl">
      <thead><tr><th>甲端</th><th>关系与方向</th><th>乙端</th><th>生效期</th><th>存储归属</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>
        ${ghosts.map((g) => {
          const s = RG.entity(g.sourceType, g.sourceId), t = RG.entity(g.targetType, g.targetId);
          if (!s || !t) return '';
          return `<tr class="is-ghost">
            <td><span class="tag">${s.glyph}</span> <b class="serif">${U.esc(s.name)}</b></td>
            <td><span class="tag light">${U.esc(g.type)} ${g.direction === 'directed' ? '→' : '↔'}</span> <span class="small muted">${U.esc(g.label || '')}</span></td>
            <td><span class="tag">${t.glyph}</span> <b class="serif">${U.esc(t.name)}</b></td>
            <td class="small muted">${U.esc(g.startsAt || '—')}</td>
            <td><span class="tag gold">${U.esc(g.storage || RG.storageFor(g.sourceType, g.targetType))}</span></td>
            <td><span class="tag light">灵光待审</span></td>
            <td><div style="display:flex;gap:5px"><button class="btn sm ink" type="button" data-rg-ghost-adopt="${g.id}">落墨采用</button><button class="btn sm ghost" type="button" data-rg-ghost-drop="${g.id}">丢弃</button></div></td>
          </tr>`;
        }).join('')}
        ${rows.map((e) => {
          const s = RG.entityByKey(e.sourceKey), t = RG.entityByKey(e.targetKey);
          if (!s || !t) return '';
          return `<tr class="${e.isCurrent ? '' : 'is-past'}">
            <td><span class="tag">${s.glyph}</span> <b class="serif">${U.esc(s.name)}</b></td>
            <td><span class="tag">${U.esc(e.type)} ${e.direction === 'directed' ? '→' : '↔'}</span> <span class="small muted">${U.esc(e.label || '')}</span></td>
            <td><span class="tag">${t.glyph}</span> <b class="serif">${U.esc(t.name)}</b></td>
            <td class="small muted">${U.esc(e.startsAt || '—')}${e.endsAt ? ` – ${U.esc(e.endsAt)}` : ''} ${e.isCurrent ? '' : '(过往)'}</td>
            <td><span class="tag gold">${U.esc(e.storage)}</span></td>
            <td>${U.canon(e.canonStatus, true)}</td>
            <td><div style="display:flex;gap:5px">
              ${e.canonStatus === 'draft' ? `<button class="btn sm seal" type="button" data-rg-tbl-stamp="${e.id}">落印</button>` : ''}
              <button class="btn sm" type="button" data-rg-tbl-locate="${e.id}">图谱执笔</button>
            </div></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
  </div>`;
};

/* ---------- 主视图壳 ---------- */
V.rel = () => {
  const ghostsCount = RG.pendingGhosts().length;
  const searchPool = RG.allSearchableEntities();
  const modeDesc = {
    chars: '聚焦一位人物看 1–2 度关系网（二度上限 28 位），点任意金线即可在右栏原地执笔与演进阶段。',
    omni: '以任意实体（人/势/地/器/界）为焦点同屏查看全域因果网，自动汇集专表与推演台因果联动包。',
    factions: '全局战略视角：展示全书势力方印、核心据点与律令约束，一眼看清阵营对抗格局。',
  }[RG.mode];

  return V.shell('relationships', `
  ${V.moduleHead('世界脉络', '关系脉络', '全书人物与全域因果连线，支持点线原地执笔、阶段演进与灵光候选叠加审阅。',
    `<button class="rg-ghost-pill ${RG.showGhost ? 'on' : ''}" type="button" id="rgToggleGhost"><i></i>灵光待审层 · ${ghostsCount}</button>
     <button class="btn light" type="button" id="rgDiagBtn">请书灵诊脉</button>
     <button class="btn ink" type="button" id="rgAdd">新增关系</button>`,
    modeDesc)}

  <div class="rg-top-bar paper">
    <div class="seg">
      <button type="button" data-rgmode="chars" class="${RG.mode === 'chars' ? 'on' : ''}">人物关系网</button>
      <button type="button" data-rgmode="omni" class="${RG.mode === 'omni' ? 'on' : ''}">全域因果网</button>
      <button type="button" data-rgmode="factions" class="${RG.mode === 'factions' ? 'on' : ''}">势力格局</button>
    </div>
    <div class="seg">
      <button type="button" data-rgvm="graph" class="${RG.viewMode === 'graph' ? 'on' : ''}">图谱画布</button>
      <button type="button" data-rgvm="ledger" class="${RG.viewMode === 'ledger' ? 'on' : ''}">关系台账</button>
    </div>
    <span class="grow"></span>
    ${RG.mode === 'omni' ? `<div class="lt-chips">${Object.entries(RG.ENT_META).slice(0, 5).map(([k, v]) => `<button type="button" data-rgent="${k}" class="${RG.entityFilter.has(k) ? 'on' : ''}">${v.glyph}·${v.label}</button>`).join('')}</div>` : ''}
  </div>

  <div class="rg-bar paper">
    <input class="ro-search" id="rgQ" list="rgNames" placeholder="${RG.mode === 'chars' ? '输入人物名聚焦' : '输入人物 / 势力 / 地点 / 器物聚焦'}">
    <datalist id="rgNames">${searchPool.map((x) => `<option value="${U.esc(x.name)}">${x.kindLabel}</option>`).join('')}</datalist>
    ${RG.mode !== 'factions' ? `<div class="seg"><button data-rgd="1" class="${RG.depth === 1 ? 'on' : ''}">一度</button><button data-rgd="2" class="${RG.depth === 2 ? 'on' : ''}">二度</button></div>` : ''}
    <label class="small"><input type="checkbox" id="rgConf" ${RG.confirmed ? 'checked' : ''}> 只看正史</label>
    <label class="small"><input type="checkbox" id="rgPast" ${RG.includePast ? 'checked' : ''}> 含过往演进</label>
    ${RG.mode !== 'factions' ? `<label class="small">重要度 ≥ <input type="range" id="rgImp" min="0" max="8" value="${RG.minImp}"><b id="rgImpV">${RG.minImp}</b></label>` : ''}
    <span class="grow"></span>
    <div class="lt-chips">${D.relTypes.slice(0, 7).map((t) => `<button data-rgt="${t}" class="${RG.types.has(t) ? 'on' : ''}">${t}</button>`).join('')}</div>
  </div>

  ${RG.viewMode === 'ledger'
    ? `<div id="rgLedgerWrap">${RG.ledger()}</div>`
    : `<div class="rg-layout"><div class="rg-canvas paper" id="rgCanvas"></div><aside class="rg-side paper" id="rgSide"></aside></div>`}`,
  { mood: ghostsCount ? 'draft' : 'idle', moodText: ghostsCount ? `${ghostsCount} 线待审` : '候笔', count: ghostsCount });
};

RG.refresh = () => {
  if (RG.viewMode === 'ledger') {
    const w = $('#rgLedgerWrap'); if (w) w.innerHTML = RG.ledger();
    return;
  }
  const cv = $('#rgCanvas'), sd = $('#rgSide');
  if (!cv || !sd) return;
  cv.innerHTML = RG.svg();
  sd.innerHTML = RG.side();
  requestAnimationFrame(() => requestAnimationFrame(() => $$('#rgSvg .rg-n').forEach((n) => (n.style.transform = `translate(${n.dataset.x}px,${n.dataset.y}px)`))));
};

RG.rerender = () => {
  $('#view-rel').innerHTML = V.rel();
  RG.refresh();
};

A.enter_rel = () => {
  if (RG.focus && RG.focus !== RG._lastFocusChar) {
    RG._lastFocusChar = RG.focus;
    RG.focusKey = `character:${RG.focus}`;
  }
  RG.rerender();
};

/* ---------- 辅助操作：采用灵光候选 / 打开实体档案 ---------- */
RG.adoptGhost = (id) => {
  const gd = D.relDrafts.find((x) => x.id === id && x.status === 'pending');
  if (!gd) return;
  const lbl = $('#rgGhostLabel')?.value ?? gd.label;
  const desc = $('#rgGhostDesc')?.value ?? gd.description;
  gd.status = 'applied';
  let newId;
  if (gd.sourceType === 'character' && gd.targetType === 'character') {
    if (gd.isEvolution) {
      const old = D.relationships.find((r) => r.isCurrent && ((r.a === gd.sourceId && r.b === gd.targetId) || (r.a === gd.targetId && r.b === gd.sourceId)));
      if (old) { old.isCurrent = false; old.endsAt = old.endsAt || gd.startsAt || '第 3 章'; }
    }
    newId = `r_g_${Date.now()}`;
    D.relationships.unshift({ id: newId, a: gd.sourceId, b: gd.targetId, type: gd.type, label: lbl, direction: gd.direction || 'bidirectional', canonStatus: 'confirmed', strength: gd.strength || 7, isCurrent: true, startsAt: gd.startsAt || '', endsAt: '', description: desc, evidenceLabel: gd.evidenceLabel || '', evidenceChapter: gd.evidenceChapter || null, evidenceScene: gd.evidenceScene || null, storage: '通用关系' });
  } else {
    newId = `el_g_${Date.now()}`;
    D.entityLinks.unshift({ id: newId, sourceType: gd.sourceType, sourceId: gd.sourceId, targetType: gd.targetType, targetId: gd.targetId, type: gd.type, label: lbl, direction: gd.direction || 'directed', canonStatus: 'confirmed', strength: gd.strength || 7, isCurrent: true, startsAt: gd.startsAt || '', endsAt: '', description: desc, evidenceLabel: gd.evidenceLabel || '', evidenceChapter: gd.evidenceChapter || null, evidenceScene: gd.evidenceScene || null, storage: gd.storage || RG.storageFor(gd.sourceType, gd.targetType) });
  }
  RG.sel = { kind: 'edge', id: newId };
  toast(`已落墨采用「${gd.type}」（归档至·${gd.storage || RG.storageFor(gd.sourceType, gd.targetType)}）`);
  RG.rerender();
};

RG.openEntityArchive = (key) => {
  const [t, id] = RG.parseKey(key);
  if (t === 'character') { RO.sel = id; go('chars'); }
  else if (t === 'location') { LT.sel = id; go('locs'); }
  else if (t === 'faction') { WD.kind = 'factions'; WD.sel.factions = id; go('world'); }
  else if (t === 'world_rule') { WD.kind = 'rules'; WD.sel.rules = id; go('world'); }
  else if (t === 'story_item') { WD.kind = 'assets'; WD.assetTab = 'storyItems'; WD.sel.storyItems = id; go('world'); }
  else if (t === 'ability') { WD.kind = 'assets'; WD.assetTab = 'abilities'; WD.sel.abilities = id; go('world'); }
};

/* ---------- 事件委托 ---------- */
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-rel')) return;

  /* 顶部视角 / 视图 / 灵光开关 / 诊脉 / 新增 */
  const md = e.target.closest('[data-rgmode]');
  if (md) { RG.mode = md.dataset.rgmode; RG.sel = null; RG.rerender(); return; }
  const vm = e.target.closest('[data-rgvm]');
  if (vm) { RG.viewMode = vm.dataset.rgvm; RG.rerender(); return; }
  const ef = e.target.closest('[data-rgent]');
  if (ef) { const k = ef.dataset.rgent; RG.entityFilter.has(k) ? (RG.entityFilter.size > 1 && RG.entityFilter.delete(k)) : RG.entityFilter.add(k); RG.rerender(); return; }
  if (e.target.closest('#rgToggleGhost')) { RG.showGhost = !RG.showGhost; RG.rerender(); return; }
  if (e.target.id === 'rgDiagBtn' || e.target.id === 'rgReDiag') { RG.viewMode = 'graph'; RG.runDiag(); return; }
  if (e.target.id === 'rgAdd' || e.target.id === 'rgAddForFocus') { RG.openRelDialog(null); return; }
  if (e.target.id === 'rgBackNode') { RG.sel = null; RG.aiSuggest = null; RG.refresh(); return; }
  if (e.target.id === 'rgOpenEntity') { RG.openEntityArchive(RG.focusKey); return; }

  /* 证据回溯金线 → 直达章节场景 */
  const evc = e.target.closest('[data-rg-ev-ch]');
  if (evc) {
    CH.sel = Number(evc.dataset.rgEvCh) || 3;
    CH.scene = Number(evc.dataset.rgEvSc) || 3;
    CH.tab = 'flow'; CH.sceneTab = 'version';
    toast(`已沿证据金线跳至第 ${CH.sel} 章 #${CH.scene}`);
    go('chapter'); return;
  }

  /* 选中金线 / 灵光虚线 / 节点 */
  const ge = e.target.closest('[data-rg-ghost]');
  if (ge) { RG.sel = { kind: 'ghost', id: ge.dataset.rgGhost }; RG.refresh(); return; }
  const ga = e.target.closest('[data-rg-ghost-adopt]');
  if (ga) { RG.adoptGhost(ga.dataset.rgGhostAdopt); return; }
  const gd = e.target.closest('[data-rg-ghost-drop]');
  if (gd) {
    const it = D.relDrafts.find((x) => x.id === gd.dataset.rgGhostDrop);
    if (it) it.status = 'discarded';
    RG.sel = null; toast('灵光候选已光散丢弃'); RG.rerender(); return;
  }
  const ed = e.target.closest('[data-rg-edge]');
  if (ed) { RG.sel = { kind: 'edge', id: ed.dataset.rgEdge }; RG.aiSuggest = null; RG.refresh(); return; }
  const nd = e.target.closest('[data-rkey]');
  if (nd) {
    RG.focusKey = nd.dataset.rkey;
    if (RG.focusKey.startsWith('character:')) { RG.focus = RG.focusKey.slice(10); RG._lastFocusChar = RG.focus; }
    RG.sel = null; RG.refresh(); return;
  }

  /* 深度与类型筛选 */
  const d = e.target.closest('[data-rgd]');
  if (d) { RG.depth = +d.dataset.rgd; $$('[data-rgd]').forEach((b) => b.classList.toggle('on', b === d)); RG.refresh(); return; }
  const t = e.target.closest('[data-rgt]');
  if (t) { RG.types.has(t.dataset.rgt) ? RG.types.delete(t.dataset.rgt) : RG.types.add(t.dataset.rgt); t.classList.toggle('on'); RG.refresh(); return; }

  /* 连线原地执笔操作 */
  const curEdge = RG.sel?.kind === 'edge' ? RG.edgeById(RG.sel.id) : null;
  if (curEdge) {
    if (e.target.id === 'rgToggleCurrent') { curEdge.ref.isCurrent = !curEdge.isCurrent; toast(curEdge.ref.isCurrent ? '已恢复为当前有效' : '已转为过往历史关系'); RG.refresh(); return; }
    if (e.target.id === 'rgStampCanon') { curEdge.ref.canonStatus = 'confirmed'; toast('关系已落印确认为正史'); RG.refresh(); return; }
    if (e.target.id === 'rgBackDraft') { curEdge.ref.canonStatus = 'draft'; toast('已退回草稿状态'); RG.refresh(); return; }
    if (e.target.id === 'rgEvolve') {
      curEdge.ref.isCurrent = false;
      curEdge.ref.endsAt = curEdge.ref.endsAt || '第 30 章';
      let nextId;
      if (curEdge.pool === 'char') {
        nextId = `r_ev_${Date.now()}`;
        D.relationships.unshift({ id: nextId, a: curEdge.sourceId, b: curEdge.targetId, type: curEdge.type === '敌对' ? '盟友' : '敌对', label: '新阶段演进', direction: curEdge.direction, canonStatus: 'draft', strength: Math.min(10, curEdge.strength + 1), isCurrent: true, startsAt: '第 31 章', endsAt: '', description: `承接「${curEdge.type}」阶段后的关系转折。`, storage: '通用关系' });
      } else {
        nextId = `el_ev_${Date.now()}`;
        D.entityLinks.unshift({ id: nextId, sourceType: curEdge.sourceType, sourceId: curEdge.sourceId, targetType: curEdge.targetType, targetId: curEdge.targetId, type: curEdge.type, label: '新阶段演进', direction: curEdge.direction, canonStatus: 'draft', strength: curEdge.strength, isCurrent: true, startsAt: '第 31 章', endsAt: '', description: `承接旧阶段后的关系转折。`, storage: curEdge.storage });
      }
      RG.sel = { kind: 'edge', id: nextId };
      toast('已将旧阶段封为过往，并建立新演进阶段（草稿）');
      RG.refresh(); return;
    }
    if (e.target.id === 'rgEdgeAi') {
      const sN = RG.entityByKey(curEdge.sourceKey)?.name || '', tN = RG.entityByKey(curEdge.targetKey)?.name || '';
      RG.aiSuggest = { edgeId: curEdge.id, loading: true, text: '' }; RG.refresh();
      await wait(440);
      RG.aiSuggest = { edgeId: curEdge.id, loading: false, text: `${sN}与${tN}之间的「${curEdge.type}」并非一日形成：表面维系${curEdge.label || '旧日体面'}，实则各握一段关于封港旧案与名册真伪的筹码，一旦海雾起时立场的微小偏移便会引爆正面对撞。` };
      RG.refresh(); return;
    }
    if (e.target.id === 'rgEdgeAiApply') {
      const val = $('#rgEdgeAiText')?.value;
      if (val !== undefined) curEdge.ref.description = val;
      RG.aiSuggest = null; toast('渊源说明已落墨采用'); RG.refresh(); return;
    }
    if (e.target.id === 'rgEdgeAiDrop') { RG.aiSuggest = null; RG.refresh(); return; }
    if (e.target.id === 'rgDelEdge') {
      U.confirmDanger('确认删除这条关系连线？', '删除后将从当前关系脉络移除（软删除）。', () => {
        const arr = curEdge.pool === 'char' ? D.relationships : D.entityLinks;
        const idx = arr.indexOf(curEdge.ref); if (idx >= 0) arr.splice(idx, 1);
        RG.sel = null; toast('已删除关系连线'); RG.rerender();
      });
      return;
    }
  }

  /* 书灵诊脉快捷操作 */
  const da = e.target.closest('[data-rg-diag-act]');
  if (da && RG.diagItems) {
    const it = RG.diagItems.find((x) => x.id === da.dataset.rgDiagAct);
    if (!it) return;
    if (it.action === 'fix-gu') {
      const ed = RG.edgeById(it.edgeId);
      if (ed) { ed.ref.isCurrent = false; ed.ref.endsAt = '第 1 章（失踪）'; }
      it.fixed = true; toast('已将失踪师尊的旧关系标为过往并补足止章'); RG.refresh(); return;
    }
    if (it.action === 'link-iso') {
      RG.openRelDialog({ sourceType: 'character', sourceId: 'c0', targetType: 'character', targetId: it.targetId, type: '旧识', label: '港口线索交集' });
      it.fixed = true; return;
    }
    if (it.action === 'spawn-gap') {
      const gid = `rd_diag_${Date.now()}`;
      D.relDrafts.unshift({ id: gid, status: 'pending', source: '书灵诊脉 · 张力补全', sourceType: 'faction', sourceId: it.factionA, targetType: 'faction', targetId: it.factionB, type: '敌对', label: '残页流向暗战', direction: 'bidirectional', strength: 8, startsAt: '第 6 章', description: '围绕西港流出的《机枢之书》残页，两方暗中互派眼线争夺原页。', storage: '势力关系' });
      it.fixed = true; RG.mode = 'factions'; RG.showGhost = true; RG.sel = { kind: 'ghost', id: gid };
      toast('已生成灵光候选线并叠加到势力格局画布'); RG.rerender(); return;
    }
  }

  /* 台账行快捷操作 */
  const stBtn = e.target.closest('[data-rg-tbl-stamp]');
  if (stBtn) {
    const ed = RG.edgeById(stBtn.dataset.rgTblStamp);
    if (ed) { ed.ref.canonStatus = 'confirmed'; toast('已落印确认为正史'); RG.refresh(); }
    return;
  }
  const locBtn = e.target.closest('[data-rg-tbl-locate]');
  if (locBtn) {
    const ed = RG.edgeById(locBtn.dataset.rgTblLocate);
    if (ed) {
      RG.viewMode = 'graph';
      if (ed.pool === 'entity' && RG.mode === 'chars') RG.mode = 'omni';
      RG.focusKey = ed.sourceKey;
      RG.sel = { kind: 'edge', id: ed.id };
      RG.rerender();
    }
  }
});

document.addEventListener('dblclick', (e) => {
  const n = e.target.closest('#view-rel [data-rkey]');
  if (n) RG.openEntityArchive(n.dataset.rkey);
});

document.addEventListener('change', (e) => {
  if (!e.target.closest('#view-rel')) return;
  if (e.target.id === 'rgConf') { RG.confirmed = e.target.checked; RG.refresh(); return; }
  if (e.target.id === 'rgPast') { RG.includePast = e.target.checked; RG.refresh(); return; }
  if (e.target.id === 'rgQ') {
    const q = e.target.value.trim();
    const hit = RG.allSearchableEntities().find((x) => x.name === q);
    if (hit) {
      if (hit.type !== 'character' && RG.mode === 'chars') RG.mode = 'omni';
      RG.focusKey = hit.key;
      if (hit.type === 'character') { RG.focus = hit.id; RG._lastFocusChar = hit.id; }
      RG.sel = null; RG.rerender();
    }
    return;
  }
  const curEdge = RG.sel?.kind === 'edge' ? RG.edgeById(RG.sel.id) : null;
  if (!curEdge) return;
  if (e.target.id === 'rgInType') { curEdge.ref.type = e.target.value; RG.refresh(); }
  if (e.target.id === 'rgInDir') { curEdge.ref.direction = e.target.value; RG.refresh(); }
});

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-rel')) return;
  if (e.target.id === 'rgImp') { RG.minImp = +e.target.value; $('#rgImpV').textContent = RG.minImp; RG.refresh(); return; }
  const curEdge = RG.sel?.kind === 'edge' ? RG.edgeById(RG.sel.id) : null;
  if (!curEdge) return;
  if (e.target.id === 'rgInStr') {
    curEdge.ref.strength = +e.target.value;
    const sv = $('#rgInStrV'); if (sv) sv.textContent = curEdge.ref.strength;
    const cv = $('#rgCanvas'); if (cv) { cv.innerHTML = RG.svg(); $$('#rgSvg .rg-n').forEach((n) => (n.style.transform = `translate(${n.dataset.x}px,${n.dataset.y}px)`)); }
  }
  if (e.target.id === 'rgInLabel') { curEdge.ref.label = e.target.value; }
  if (e.target.id === 'rgInStart') { curEdge.ref.startsAt = e.target.value; }
  if (e.target.id === 'rgInEnd') { curEdge.ref.endsAt = e.target.value; }
  if (e.target.id === 'rgInDesc') { curEdge.ref.description = e.target.value; }
});

document.addEventListener('mouseover', (e) => {
  const svg = $('#rgSvg'); if (!svg || !e.target.closest('#rgSvg')) return;
  const n = e.target.closest('.rg-n'); const k = n?.dataset.rkey;
  if (k === RG.hover) return; RG.hover = k;
  svg.classList.toggle('hovering', !!k);
  $$('.rg-e', svg).forEach((g) => g.classList.toggle('hi', !!k && (g.dataset.a === k || g.dataset.b === k)));
  $$('.rg-n', svg).forEach((g) => g.classList.toggle('hi', !!k && (g.dataset.rkey === k || $$(`.rg-e.hi[data-a="${g.dataset.rkey}"], .rg-e.hi[data-b="${g.dataset.rkey}"]`, svg).length > 0)));
});
