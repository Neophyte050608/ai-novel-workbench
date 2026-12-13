/* ==========================================================================
   SPACE 2：推演蓝图（Blueprint · v8.2 完整忠实恢复 v7.2 卷宗形制 + 百人/多地点沙盘锚点与真实卡间SVG金线 + 96章全量蓝图）
   - ① 小说卷宗（.dz + .dz-toc + .dz-banner/.dz-complete + .dz-group + .rd双栏直改/长文折叠/空项收拢）
   - ② 推演沙盘（108人/42地/14势/18律瞬搜锚点栏 + .sb-desk点阵纸 + #sbSvg真实卡间动态金线 + Track C 7类资产直改落墨）
   - ③ 卷章蓝图（96章零截断全量检索/状态筛选 + 紧凑名录/详卡编排双视图 + 卷进度条与4点完备度 + 原位续推灵光章纲）
   ========================================================================== */
window.V_BLUEPRINT = (() => {
  const D = window.V8_DATA;

  const S = {
    sub: 'sandtable', // 'dossier' | 'sandtable' | 'outline'
    // 卷宗状态
    unfoldedLongs: new Set(),
    dossierGhost: null, // { key, text }
    // 沙盘状态（支持从 108 人物 / 42 地点 / 14 势力 / 18 规则中瞬搜钉选已有实体作为因果锚点）
    sandKind: 'all',
    sandPrompt: '',
    anchorQuery: '',
    anchors: [
      { kind: 'character', id: 'c_shenyan', name: '沈砚', sub: '主角 · 外门抄书' },
      { kind: 'location', id: 'l_westport', name: '西港沉船暗坞', sub: '高危秘境 · 隶属雾港城' },
      { kind: 'faction', id: 'f_anchao', name: '暗潮社', sub: '地下行会' },
      { kind: 'rule', id: 'r_tidepact', name: '潮契不可背', sub: '硬规则' },
    ],
    // 96 章蓝图状态
    olQuery: '',
    olStatus: 'all', // all | done | writing | planned | outline
    olView: 'compact', // compact | cards
    openOutlineVols: { v1: true, v2: false, v3: false },
    ghostChapters: [],
  };

  const DOSSIER_GROUPS = [
    {
      id: 'g_basic', title: '书目与核心定位',
      fields: [
        ['title', '书名', false],
        ['subtitle', '副题 / 题记', false],
        ['primaryGenre', '主题材', false],
        ['oneLinePitch', '一句话卖点（Pitch）', true],
        ['intro', '作品简介（Intro）', true],
      ],
    },
    {
      id: 'g_story', title: '核心叙事与人物弧线',
      fields: [
        ['storySeed', '故事种子', true],
        ['tone', '基调与气质', true],
        ['coreConflict', '核心冲突', true],
        ['narrativePov', '叙事视角', false],
        ['protagonistArc', '主角成长弧', true],
      ],
    },
    {
      id: 'g_world', title: '世界钩子与读者承诺',
      fields: [
        ['worldHook', '世界观核心钩子', true],
        ['readerPromise', '读者核心承诺', true],
        ['endingDirection', '结局方向', true],
        ['commercialHook', '商业化钩子', true],
      ],
    },
    {
      id: 'g_rules', title: '写作守则与铁律禁区',
      fields: [
        ['writingStyleNotes', '文风与笔法备忘', true],
        ['tabooRules', '绝对禁区（喂给 AI 的铁律）', false],
        ['authorMemo', '作者私记', false],
      ],
    },
  ];

  const SAND_KINDS = [
    ['all', '全部联动'],
    ['characters', '人物'],
    ['locations', '地点'],
    ['factions', '势力'],
    ['world_rules', '世界规则'],
    ['species', '物种'],
    ['abilities', '能力'],
    ['story_items', '道具'],
  ];

  let sbResizeHandler = null;

  /* ---------------- 子页 1：小说卷宗（忠实 v7.2 .dz / .dz-toc / .dz-banner / .rd） ---------------- */
  function renderDossier() {
    const p = D.project;
    const allFields = DOSSIER_GROUPS.flatMap((g) => g.fields);
    const filledCount = allFields.filter(([k]) => Boolean(String(p[k] || '').trim())).length;
    const totalCount = allFields.length;
    const pctFields = Math.round((filledCount / totalCount) * 100);
    const wordPct = Math.min(100, Math.round((284000 / p.targetWordCount) * 100));

    const tocHtml = `<aside class="dz-toc paper" aria-label="卷宗字段目录">
      <div class="kicker" style="margin-bottom:8px">卷宗目录 · ${filledCount}/${totalCount} 已填</div>
      ${DOSSIER_GROUPS.map((g) => `<div class="toc-g">
        <div class="toc-g__t">${g.title}</div>
        ${g.fields.map(([k, lbl]) => {
          const isFilled = Boolean(String(p[k] || '').trim());
          return `<button type="button" class="toc-f ${isFilled ? 'is-filled' : ''}" data-scroll-g="${g.id}">
            <i></i><span>${lbl}</span>
          </button>`;
        }).join('')}
      </div>`).join('')}
    </aside>`;

    const bannerHtml = `<section class="dz-banner paper">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="cmark cmark--seal">连载正稿</span>
            <span class="tag gold">${U.esc(p.primaryGenre)}</span>
            <span class="ink-status" id="dossierInkStatus"><i></i>宣纸直改 · 自动落墨</span>
          </div>
          <h2 class="serif" style="font-size:24px;margin:8px 0 4px">${U.esc(p.title)}</h2>
          <div class="small muted">${U.esc(p.subtitle)}</div>
        </div>
        <div style="min-width:210px">
          <div class="xs muted" style="display:flex;justify-content:space-between">
            <span>卷宗完备度</span><b style="color:var(--ink)">${filledCount} / ${totalCount} (${pctFields}%)</b>
          </div>
          <div class="dz-complete"><i style="width:${pctFields}%"></i></div>
          <div class="xs muted" style="display:flex;justify-content:space-between;margin-top:8px">
            <span>全书字数进度</span><b style="color:var(--ink)">28.4 万 / ${(p.targetWordCount / 10000).toFixed(0)} 万 (${wordPct}%)</b>
          </div>
          <div class="dz-complete"><i style="width:${wordPct}%;background:var(--gold)"></i></div>
        </div>
      </div>
      <div class="dz-meta">
        <span>规划 <b>${p.plannedChapterCount}</b> 章（当前骨架 <b>${D.chapters.length}</b> 章）</span>
        <span>·</span>
        <span>人物 <b>${D.characters.length}</b> 位</span>
        <span>·</span>
        <span>地点 <b>${D.locations.length}</b> 处</span>
        <span>·</span>
        <span>M3 记忆 <b>${D.memoryEntries.length}</b> 条</span>
        <span class="grow"></span>
        ${p.tags.map((t) => `<span class="tag">${U.esc(t)}</span>`).join('')}
      </div>
    </section>`;

    const groupsHtml = DOSSIER_GROUPS.map((g) => {
      const filled = [];
      const empty = [];
      g.fields.forEach(([k, label, allowAi]) => {
        const val = String(p[k] || '').trim();
        if (val) filled.push({ k, label, allowAi, val });
        else empty.push({ k, label, allowAi });
      });
      const firstAi = filled.find((x) => x.allowAi)?.k || empty.find((x) => x.allowAi)?.k || 'oneLinePitch';

      return `<section class="dz-group paper" id="${g.id}" data-spirit-drop="dossier" data-spirit-id="${firstAi}" data-spirit-label="卷宗 · ${g.title}">
        <div class="dz-group__h">
          <h3 class="serif">${g.title}</h3>
          <span class="xs muted">${filled.length} / ${g.fields.length} 已填</span>
          <span class="grow"></span>
          <span class="xs muted">拖右下角书灵到此组可润色</span>
        </div>

        ${filled.map((f) => {
          const isLong = f.val.length > 140;
          const isFolded = isLong && !S.unfoldedLongs.has(f.k);
          const hasGhost = S.dossierGhost && S.dossierGhost.key === f.k;
          return `<div class="rd ${isLong ? 'rd--long' : ''} ${isFolded ? 'is-folded' : ''}">
            <div class="rd__label">
              <span>${f.label}</span>
              <span class="rd__count">${f.val.length} 字</span>
              ${f.allowAi ? `<button type="button" class="btn xs light-soft" style="margin-top:4px;align-self:flex-start" data-dossier-ai="${f.k}">✦ 灵光润色</button>` : ''}
            </div>
            <div class="rd__main">
              <div class="rd__body" contenteditable="true" data-dossier-edit="${f.k}">${U.esc(f.val)}</div>
              ${isLong ? `<button type="button" class="rd__toggle" data-dz-fold="${f.k}">${isFolded ? `展开全文 · ${f.val.length} 字` : '收起长文'}</button>` : ''}
              ${hasGhost ? `<div class="ghost-ink-band" style="margin-top:10px">
                <div class="ghost-ink-band__head">
                  <span class="ghost-ink-band__badge">✦ 书灵原位提案（${f.label}）</span>
                  <span class="xs muted">点紫字可直接修改后落墨覆盖</span>
                </div>
                <textarea class="ghost-ink-band__editor" style="font-size:14px;line-height:1.75" id="dzGhostEditor">${U.esc(S.dossierGhost.text)}</textarea>
                <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:8px">
                  <button type="button" class="btn xs ghost" id="dzGhostDrop">光散丢弃</button>
                  <button type="button" class="btn xs ink" id="dzGhostApply">落墨写入卷宗</button>
                </div>
              </div>` : ''}
            </div>
          </div>`;
        }).join('')}

        ${empty.length ? `<details class="empty-fold">
          <summary>${empty.length} 项尚未填写（${empty.map((e) => e.label).join(' / ')}）· 点击展开直接落笔或请书灵补写</summary>
          ${empty.map((f) => `<div class="rd rd--empty">
            <div class="rd__label">
              <span>${f.label}</span>
              ${f.allowAi ? `<button type="button" class="btn xs light-soft" style="margin-top:4px;align-self:flex-start" data-dossier-ai="${f.k}">✦ 书灵拟稿</button>` : ''}
            </div>
            <div class="rd__main">
              <div class="rd__body" contenteditable="true" data-dossier-edit="${f.k}" style="min-height:26px" data-placeholder="点此直接填写${f.label}…"></div>
              ${S.dossierGhost && S.dossierGhost.key === f.k ? `<div class="ghost-ink-band" style="margin-top:8px">
                <div class="ghost-ink-band__head"><span class="ghost-ink-band__badge">✦ 书灵拟稿</span></div>
                <textarea class="ghost-ink-band__editor" style="font-size:14px;line-height:1.75" id="dzGhostEditor">${U.esc(S.dossierGhost.text)}</textarea>
                <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:6px">
                  <button type="button" class="btn xs ghost" id="dzGhostDrop">光散</button>
                  <button type="button" class="btn xs ink" id="dzGhostApply">落墨填入</button>
                </div>
              </div>` : ''}
            </div>
          </div>`).join('')}
        </details>` : ''}
      </section>`;
    }).join('');

    return `<div class="dz">
      ${tocHtml}
      <div style="min-width:0">${bannerHtml}${groupsHtml}</div>
    </div>`;
  }

  /* ---------------- 子页 2：推演沙盘（108人/42地瞬搜因果锚点 + 真实卡间动态 SVG 金线） ---------------- */
  function searchAnchorPool(q) {
    const query = q.trim();
    if (!query) return [];
    const results = [];
    const locById = new Map(D.locations.map((l) => [l.id, l]));
    D.characters.forEach((c) => {
      if (c.name.includes(query) || (c.aliases || []).some((a) => a.includes(query)) || (c.faction || '').includes(query)) {
        results.push({ kind: 'character', glyph: '人', id: c.id, name: c.name, sub: `${c.narrativeRole}${c.faction ? ` · ${c.faction}` : ''}` });
      }
    });
    D.locations.forEach((l) => {
      if (l.name.includes(query) || (l.locationType || '').includes(query)) {
        const par = l.parentId ? locById.get(l.parentId)?.name : '';
        results.push({ kind: 'location', glyph: '地', id: l.id, name: l.name, sub: `${l.locationType || '地域'}${par ? ` · 隶属${par}` : ''}` });
      }
    });
    D.factions.forEach((f) => {
      if (f.name.includes(query) || (f.factionType || '').includes(query)) {
        results.push({ kind: 'faction', glyph: '势', id: f.id, name: f.name, sub: f.factionType || '势力' });
      }
    });
    D.worldRules.forEach((r) => {
      if (r.title.includes(query)) {
        results.push({ kind: 'rule', glyph: '律', id: r.id, name: r.title, sub: r.isHardRule ? '硬铁律' : '软规则' });
      }
    });
    return results.slice(0, 12);
  }

  // 解析沙盘中所有卡与卡之间的真实因果边（基于 links 文本命中目标卡片 name）
  function computeSandEdges(cards) {
    const edges = [];
    cards.forEach((src) => {
      (src.links || []).forEach((lnk) => {
        const parts = lnk.split('→').map((s) => s.trim());
        const relLabel = parts.length > 1 ? parts[0] : '关联';
        const targetHint = parts.length > 1 ? parts[1] : lnk;
        const dst = cards.find((c) => c.id !== src.id && (c.name === targetHint || c.name.includes(targetHint) || targetHint.includes(c.name)));
        if (dst) {
          edges.push({ id: `${src.id}__${dst.id}`, srcId: src.id, dstId: dst.id, label: relLabel });
        }
      });
    });
    return edges;
  }

  function renderSandtable() {
    const visibleDrafts = D.sandtableDrafts.filter((d) => S.sandKind === 'all' || d.kind === S.sandKind);
    const pendingChecked = visibleDrafts.filter((d) => d.status === 'pending' && d.checked);
    const searchHits = searchAnchorPool(S.anchorQuery);

    return `
      <!-- 大规模设定锚点栏：面对 108 人物 / 42 地点 / 14 势力 / 18 规则，瞬搜即钉选 -->
      <section class="sb-anchor-bar paper">
        <div class="sb-anchor-bar__row">
          <span class="kicker">推演锚点上下文</span>
          <span class="xs muted">已钉选 <b>${S.anchors.length}</b> 项（从全书 ${D.characters.length} 人物 / ${D.locations.length} 地点 / ${D.factions.length} 势力 / ${D.worldRules.length} 规则中瞬搜挂载，避免推演脱节或撞名）</span>
        </div>
        <div class="sb-anchor-bar__row">
          ${S.anchors.map((a) => `<span class="sb-anchor-chip" data-kind="${a.kind}">
            <b>${U.esc(a.name)}</b>
            <small>${U.esc(a.sub)}</small>
            <button type="button" data-anchor-rm="${a.id}" title="移出本次推演锚点">×</button>
          </span>`).join('')}
          <div style="position:relative;flex:1;min-width:220px">
            <input type="text" class="ro-search" id="sbAnchorSearch" value="${U.esc(S.anchorQuery)}" placeholder="＋ 搜全书 108 人物（含别名）/ 42 地点 / 势力 / 规则钉选为锚点…" style="width:100%;min-width:0">
            ${S.anchorQuery.trim() ? `<div class="paper" style="position:absolute;top:calc(100% + 4px);left:0;right:0;z-index:25;max-height:240px;overflow:auto;padding:4px;box-shadow:var(--shadow-md)">
              ${searchHits.length ? searchHits.map((h) => {
                const added = S.anchors.some((x) => x.id === h.id);
                return `<button type="button" class="ro-row" style="padding:6px 8px" data-anchor-add='${U.esc(JSON.stringify(h))}'>
                  <span class="ro-glyph" style="width:22px;height:22px;font-size:11px">${h.glyph}</span>
                  <span class="ro-main">
                    <span class="ro-name" style="font-size:13px">${U.esc(h.name)}</span>
                    <span class="ro-meta">${U.esc(h.sub)}</span>
                  </span>
                  <span class="xs ${added ? 'muted' : ''}" style="${added ? '' : 'color:var(--light)'}">${added ? '已钉选' : '＋ 钉选'}</span>
                </button>`;
              }).join('') : '<div class="xs muted" style="padding:10px;text-align:center">未找到匹配实体</div>'}
            </div>` : ''}
          </div>
        </div>
      </section>

      <!-- 推演指令栏 -->
      <section class="paper" style="padding:14px 18px;margin-bottom:14px">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <input type="text" class="ro-search" id="sandPromptInput" value="${U.esc(S.sandPrompt)}" style="flex:1;min-width:260px" placeholder="基于上方钉选锚点输入推演念头，例：围绕西港沉船暗坞再生成 1 个暗潮社反派与 1 件克制残章的器物…">
          <button type="button" class="btn md light" id="sandGenerateBtn">✦ 书灵联动推演</button>
          <button type="button" class="btn md ink" id="sandBatchApplyBtn" ${pendingChecked.length ? '' : 'disabled'}>批量落墨入设定集 (${pendingChecked.length})</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center">
          ${SAND_KINDS.map(([k, lbl]) => {
            const cnt = k === 'all' ? D.sandtableDrafts.length : D.sandtableDrafts.filter((d) => d.kind === k).length;
            return `<button type="button" class="sub-tab ${S.sandKind === k ? 'is-on' : ''}" style="padding:4px 10px;font-size:12px" data-sand-kind="${k}">${lbl} <span class="xs" style="opacity:.7">${cnt}</span></button>`;
          }).join('')}
          <span class="grow"></span>
          <span class="xs muted">点阵宣纸沙盘：悬停任意提案卡高亮其真实金色因果连线；卡片上直接改字，满意即按依赖序落墨</span>
        </div>
      </section>

      <!-- 点阵宣纸沙盘 + 真实卡间动态 SVG 金线 -->
      <section class="sb-desk">
        <div class="sb-board" id="sbBoard">
          <svg id="sbSvg" class="sb-svg" aria-hidden="true"></svg>
          ${visibleDrafts.map((d) => `<article class="sb-card ${d.status === 'pending' ? 'is-pending' : 'is-applied'}" data-sb-card="${d.id}">
            <div class="sb-card__head">
              ${d.status === 'pending' ? `<input type="checkbox" data-sand-chk="${d.id}" ${d.checked ? 'checked' : ''} style="accent-color:var(--light);width:15px;height:15px">` : '<span class="cmark cmark--seal">已落墨</span>'}
              <span class="ro-glyph ${d.status === 'applied' ? 'core' : ''}" style="width:24px;height:24px;font-size:12px">${U.esc(d.glyph)}</span>
              <span class="tag ${d.status === 'pending' ? 'light' : 'gold'}">${U.esc(d.tag)}</span>
              <span class="grow"></span>
              <span class="xs muted">${U.esc(d.role)}</span>
            </div>

            <input type="text" class="paper-input serif" style="font-size:16.5px;font-weight:700;margin-bottom:6px" data-sand-f="${d.id}:name" value="${U.esc(d.name)}">
            <textarea class="paper-prose is-meta-prose" data-sand-f="${d.id}:summary" rows="3">${U.esc(d.summary)}</textarea>

            ${d.extraLabel ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">
              <div class="xs muted" style="margin-bottom:3px">${U.esc(d.extraLabel)}</div>
              <textarea class="paper-prose is-meta-prose" data-sand-f="${d.id}:extra" rows="2">${U.esc(d.extra || '')}</textarea>
            </div>` : ''}

            ${(d.links || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:10px">
              ${d.links.map((l) => `<span class="tag gold" style="font-size:11px">⟜ ${U.esc(l)}</span>`).join('')}
            </div>` : ''}

            <div class="sb-card__foot">
              <span class="xs muted">${d.status === 'pending' ? '紫蓝灵光 · 未落墨' : '已写入设定集（草稿态）'}</span>
              <div style="display:flex;gap:6px">
                ${d.status === 'pending' ? `<button type="button" class="btn xs ghost" data-sand-drop="${d.id}">光散</button><button type="button" class="btn xs ink" data-sand-apply="${d.id}">单项落墨</button>` : `<button type="button" class="btn xs ghost" data-sand-goto-bible="${d.kind}">去设定集查看 →</button>`}
              </div>
            </div>
          </article>`).join('')}
        </div>
      </section>`;
  }

  /* 真实计算卡片 DOM 坐标并绘制非重叠 SVG 金线 */
  function drawSandtableSvg(root) {
    const board = U.$('#sbBoard', root);
    const svg = U.$('#sbSvg', root);
    if (!board || !svg) return;

    const visibleDrafts = D.sandtableDrafts.filter((d) => S.sandKind === 'all' || d.kind === S.sandKind);
    const edges = computeSandEdges(visibleDrafts);
    const br = board.getBoundingClientRect();
    const w = Math.max(board.scrollWidth, br.width);
    const h = Math.max(board.scrollHeight, br.height);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const cardRects = new Map();
    U.$$('[data-sb-card]', board).forEach((el) => {
      const r = el.getBoundingClientRect();
      cardRects.set(el.dataset.sbCard, {
        x: r.left - br.left,
        y: r.top - br.top,
        w: r.width,
        h: r.height,
        cx: r.left - br.left + r.width / 2,
        cy: r.top - br.top + r.height / 2,
      });
    });

    const defs = `<defs>
      <marker id="sbGoldArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--gold)" />
      </marker>
    </defs>`;

    const edgeHtml = edges.map((e, idx) => {
      const a = cardRects.get(e.srcId);
      const b = cardRects.get(e.dstId);
      if (!a || !b) return '';
      // 选择最近边缘锚点而非中心点，避免线条穿过正文文字
      const sameRow = Math.abs(a.cy - b.cy) < 90;
      let x1, y1, x2, y2, c1x, c1y, c2x, c2y;
      if (sameRow) {
        const leftToRight = a.cx < b.cx;
        x1 = leftToRight ? a.x + a.w : a.x;
        y1 = a.cy + (idx % 2 === 0 ? -18 : 18);
        x2 = leftToRight ? b.x : b.x + b.w;
        y2 = b.cy + (idx % 2 === 0 ? -18 : 18);
        const midX = (x1 + x2) / 2;
        c1x = midX; c1y = y1; c2x = midX; c2y = y2;
      } else {
        const topToBottom = a.cy < b.cy;
        x1 = a.cx + (idx % 2 === 0 ? -36 : 36);
        y1 = topToBottom ? a.y + a.h : a.y;
        x2 = b.cx + (idx % 2 === 0 ? 36 : -36);
        y2 = topToBottom ? b.y : b.y + b.h;
        const midY = (y1 + y2) / 2;
        c1x = x1; c1y = midY; c2x = x2; c2y = midY;
      }
      const lx = (x1 + 3 * c1x + 3 * c2x + x2) / 8;
      const ly = (y1 + 3 * c1y + 3 * c2y + y2) / 8;
      const pillW = Math.max(44, e.label.length * 12 + 16);
      return `<g data-sb-edge="${e.id}" data-src="${e.srcId}" data-dst="${e.dstId}">
        <path class="sb-thread" d="M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}" marker-end="url(#sbGoldArrow)" />
        <rect class="sb-thread-bg" x="${lx - pillW / 2}" y="${ly - 10}" width="${pillW}" height="20" rx="10" />
        <text class="sb-thread-pill" x="${lx}" y="${ly + 3.5}" text-anchor="middle">${U.esc(e.label)}</text>
      </g>`;
    }).join('');

    svg.innerHTML = defs + edgeHtml;
  }

  /* ---------------- 子页 3：96 章全量卷章蓝图（零截断检索 / 紧凑名录 & 详卡双视图） ---------------- */
  function renderOutline() {
    const q = S.olQuery.trim();
    const filtering = Boolean(q || S.olStatus !== 'all');
    const matchesCh = (c) => {
      if (S.olStatus !== 'all' && c.status !== S.olStatus) return false;
      if (q) {
        return String(c.n) === q
          || `第${c.n}章`.includes(q)
          || (c.title || '').includes(q)
          || (c.planGoal || '').includes(q)
          || (c.planHook || '').includes(q)
          || (c.summary || '').includes(q);
      }
      return true;
    };

    const allMatched = D.chapters.filter(matchesCh);
    const statusLabel = { done: '已成稿', writing: '执笔中', planned: '已规划', outline: '大纲骨架' };
    const allOpen = D.volumes.every((v) => S.openOutlineVols[v.id]);

    const barHtml = `<div class="ro-bar paper">
      <input type="text" class="ro-search" id="olSearchInput" value="${U.esc(S.olQuery)}" placeholder="全量检索 96 章（章号 / 标题 / 目标 / 钩子 / 摘要）…">
      <select id="olStatusSel" aria-label="按章节进度筛选">
        <option value="all" ${S.olStatus === 'all' ? 'selected' : ''}>全部状态 (${D.chapters.length} 章)</option>
        <option value="done" ${S.olStatus === 'done' ? 'selected' : ''}>已成稿 (${D.chapters.filter((c) => c.status === 'done').length})</option>
        <option value="writing" ${S.olStatus === 'writing' ? 'selected' : ''}>执笔中 (${D.chapters.filter((c) => c.status === 'writing').length})</option>
        <option value="planned" ${S.olStatus === 'planned' ? 'selected' : ''}>已规划 (${D.chapters.filter((c) => c.status === 'planned').length})</option>
        <option value="outline" ${S.olStatus === 'outline' ? 'selected' : ''}>大纲骨架 (${D.chapters.filter((c) => c.status === 'outline').length})</option>
      </select>
      <button type="button" class="btn sm ghost" id="olToggleAllVolsBtn">${allOpen ? '收起全部卷' : '展开全部 96 章'}</button>
      <span class="grow"></span>
      <span class="xs muted">匹配 <b>${allMatched.length}</b> / ${D.chapters.length} 章（零截断）</span>
      <div class="seg" role="group" aria-label="章纲视图">
        <button type="button" class="${S.olView === 'compact' ? 'on' : ''}" data-ol-view="compact">紧凑名录</button>
        <button type="button" class="${S.olView === 'cards' ? 'on' : ''}" data-ol-view="cards">详卡编排</button>
      </div>
      <button type="button" class="btn sm light-soft" id="outlineAiNextBtn">✦ 书灵续推 2 章</button>
    </div>`;

    const ghostHtml = S.ghostChapters.length ? `<div class="ghost-ink-band" style="margin:0 0 14px">
      <div class="ghost-ink-band__head">
        <span class="ghost-ink-band__badge">✦ 书灵原位续推章纲（${S.ghostChapters.length} 章待落墨）</span>
        <span class="xs muted">可直接修改紫字后落墨覆盖对应章节大纲</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px;margin-top:8px">
        ${S.ghostChapters.map((gc, idx) => `<div class="paper" style="padding:12px;border-style:dashed;border-color:var(--light-line)">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
            <span class="tag light">第 ${gc.n} 章</span>
            <input type="text" class="paper-input serif" style="font-weight:700" data-ol-gc-f="${idx}:title" value="${U.esc(gc.title)}">
          </div>
          <textarea class="paper-prose is-meta-prose" data-ol-gc-f="${idx}:planGoal" rows="2">${U.esc(gc.planGoal)}</textarea>
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:8px">
            <button type="button" class="btn xs ghost" data-ol-gc-drop="${idx}">光散</button>
            <button type="button" class="btn xs ink" data-ol-gc-apply="${idx}">落墨化章</button>
          </div>
        </div>`).join('')}
      </div>
    </div>` : '';

    const volsHtml = D.volumes.map((v) => {
      const volAllChs = D.chapters.filter((c) => c.volumeId === v.id);
      const volChs = volAllChs.filter(matchesCh);
      if (filtering && !volChs.length) return '';
      const doneCnt = volAllChs.filter((c) => c.status === 'done' || c.status === 'writing').length;
      const pct = Math.round((doneCnt / Math.max(1, volAllChs.length)) * 100);
      const isOpen = filtering || Boolean(S.openOutlineVols[v.id]);

      const bodyHtml = !isOpen ? '' : (S.olView === 'compact'
        ? `<div class="bp-ch-table">
            <div style="padding:10px 18px;border-bottom:1px solid var(--line);background:var(--canvas);display:flex;gap:12px;align-items:center">
              <span class="xs muted" style="flex-shrink:0">卷纲摘要</span>
              <input type="text" class="paper-input small" data-ol-vol-sum="${v.id}" value="${U.esc(v.summary)}">
              <span class="xs muted" style="flex-shrink:0">四点图例：场纲 · 正文 · 摘要 · 记忆正史</span>
            </div>
            ${volChs.map((c) => {
              const hasPlan = Boolean(c.planGoal);
              const hasText = Boolean(c.currentVersion);
              const hasSum = Boolean(c.summary);
              const hasCanon = c.summaryCanon === 'confirmed';
              return `<div class="bp-ch-row">
                <span class="mono xs muted">第 ${String(c.n).padStart(2, '0')} 章</span>
                <div style="min-width:0">
                  <div style="display:flex;align-items:center;gap:6px">
                    <input type="text" class="paper-input serif" style="font-size:14px;font-weight:600;width:auto;min-width:120px;max-width:220px" data-ol-ch="${c.n}:title" value="${U.esc(c.title)}">
                    <span class="tag ${c.status === 'writing' ? 'gold' : c.status === 'done' ? 'jade' : ''}" style="font-size:10.5px">${statusLabel[c.status] || c.status}</span>
                    ${c.hasPendingWrapup ? '<span class="tag light" style="font-size:10.5px">待收工</span>' : ''}
                  </div>
                  <input type="text" class="paper-input small" style="color:var(--ink-2);font-size:12.5px" data-ol-ch="${c.n}:planGoal" value="${U.esc(c.planGoal)}">
                </div>
                <span class="xs muted" style="white-space:nowrap">${c.sceneCount || 0} 场</span>
                <span class="bp-ch-dots" title="四维完备度：场纲 / 正文 / 摘要 / 正史落印">
                  <i class="${hasPlan ? 'on' : ''}" title="章纲规划"></i>
                  <i class="${hasText ? 'on' : ''}" title="正文版本 ${c.currentVersion || '无'}"></i>
                  <i class="${hasSum ? (c.summaryStale ? 'warn' : 'on') : ''}" title="${c.summaryStale ? '摘要已过期' : hasSum ? '已有摘要' : '未写摘要'}"></i>
                  <i class="${hasCanon ? 'canon' : ''}" title="${hasCanon ? '已落朱印正史' : '未落正史'}"></i>
                </span>
                <button type="button" class="btn xs ${c.status === 'writing' ? 'ink' : 'ghost'}" data-jump-write="${c.n}">执笔 →</button>
              </div>`;
            }).join('')}
          </div>`
        : `<div style="padding:14px 18px;display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px">
            ${volChs.map((c) => `<article class="paper" style="padding:12px 14px;border-color:${c.status === 'writing' ? 'var(--gold)' : 'var(--line)'}">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
                <span class="mono xs muted">第 ${c.n} 章</span>
                <span class="tag ${c.status === 'writing' ? 'gold' : c.status === 'done' ? 'jade' : ''}">${statusLabel[c.status] || c.status}</span>
                <span class="grow"></span>
                <button type="button" class="btn xs ghost" data-jump-write="${c.n}">执笔 →</button>
              </div>
              <input type="text" class="paper-input serif" style="font-size:15px;font-weight:700;margin-bottom:4px" data-ol-ch="${c.n}:title" value="${U.esc(c.title)}">
              <div class="xs muted" style="margin-top:4px">本章推进目标</div>
              <textarea class="paper-prose is-meta-prose" data-ol-ch="${c.n}:planGoal" rows="2">${U.esc(c.planGoal)}</textarea>
              <div class="xs muted" style="margin-top:6px">章末钩子</div>
              <input type="text" class="paper-input small" style="color:var(--gold)" data-ol-ch="${c.n}:planHook" value="${U.esc(c.planHook || '')}">
            </article>`).join('')}
          </div>`);

      return `<section class="bp-vol paper">
        <div class="bp-vol__h" data-ol-vol="${v.id}">
          <span class="glyph-s">${v.order}</span>
          <div style="min-width:0;flex:1">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <input type="text" class="paper-input serif" style="font-size:16px;font-weight:700;width:auto;min-width:190px" data-ol-vol-title="${v.id}" value="${U.esc(v.title)}" onclick="event.stopPropagation()">
              <span class="cmark ${v.canonStatus === 'confirmed' ? 'cmark--seal' : 'cmark--wet'}">${v.canonStatus === 'confirmed' ? '正史卷' : '规划卷'}</span>
              <span class="xs muted">第 ${v.from}–${v.to} 章 · 显示 ${volChs.length} / ${volAllChs.length} 章</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="xs muted">${doneCnt}/${volAllChs.length} 成稿</span>
            <div class="bp-vol__bar"><i style="width:${pct}%"></i></div>
            <span class="xs muted">${isOpen ? '▾ 收起' : '▸ 展开全部'}</span>
          </div>
        </div>
        ${bodyHtml}
      </section>`;
    }).join('');

    return `${barHtml}${ghostHtml}${volsHtml || '<div class="paper" style="padding:36px;text-align:center" class="muted">无匹配章节</div>'}`;
  }

  function render() {
    const subs = [
      ['dossier', '小说卷宗 · 20 字段'],
      ['sandtable', `推演沙盘 · 因果金线 (${D.sandtableDrafts.filter((d) => d.status === 'pending').length})`],
      ['outline', `卷章蓝图 · ${D.chapters.length} 章全量`],
    ];
    return `<div class="realm-page" style="max-width:1320px">
      <header class="realm-header">
        <div>
          <h1 class="serif">推演蓝图 · 卷宗、沙盘与长篇卷章纲</h1>
          <div class="realm-sub">恢复 v7.2 卷宗双栏直改与空项收拢；沙盘支持从 108 人物 / 42 地点中瞬搜钉选锚点，并以真实卡间 SVG 金线织出因果；卷章蓝图支持 96 章全量零截断检阅。</div>
        </div>
        <div class="sub-tabs">
          ${subs.map(([k, lbl]) => `<button type="button" class="sub-tab ${S.sub === k ? 'is-on' : ''}" data-bp-sub="${k}">${lbl}</button>`).join('')}
        </div>
      </header>
      ${S.sub === 'dossier' ? renderDossier() : S.sub === 'sandtable' ? renderSandtable() : renderOutline()}
    </div>`;
  }

  function bind(root) {
    U.autoSizeAll(root);
    if (sbResizeHandler) {
      window.removeEventListener('resize', sbResizeHandler);
      sbResizeHandler = null;
    }

    U.$$('[data-bp-sub]', root).forEach((b) => b.addEventListener('click', () => {
      S.sub = b.dataset.bpSub;
      window.V8_APP.rerender();
    }));

    // ---------- 卷宗绑定 ----------
    U.$$('[data-scroll-g]', root).forEach((b) => b.addEventListener('click', () => {
      const target = U.$(`#${b.dataset.scrollG}`, root);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    U.$$('[data-dz-fold]', root).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.dzFold;
      if (S.unfoldedLongs.has(k)) S.unfoldedLongs.delete(k);
      else S.unfoldedLongs.add(k);
      window.V8_APP.rerender();
    }));
    U.$$('[data-dossier-edit]', root).forEach((el) => el.addEventListener('blur', () => {
      const k = el.dataset.dossierEdit;
      D.project[k] = el.innerText.trim();
      U.flashInkStatus(U.$('#dossierInkStatus'), '已落墨');
    }));
    U.$$('[data-dossier-ai]', root).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.dossierAi;
      const samples = {
        oneLinePitch: '秋雾吞尽人名之夜，弃徒沈砚凭一页自渗湿墨的残章，与失名少女阿雾反向改写整座雾港城被抹去的历史。',
        endingDirection: '终局双抉择：沈砚以自身底册之名为引重铸古钟，换回三十年来所有失名者的记忆，唯独全城唯独忘了执笔人自己——阿雾提着重新燃起的青灯，在第一页空白名册上重新写下他的名字。',
        commercialHook: '“规则怪谈级压迫感 × 东方志怪温情”：每卷以一件具体失名奇案切入，前十章快节奏兑现“底册先褪墨”核心机制，适合连载日更追读。',
      };
      S.dossierGhost = { key: k, text: samples[k] || `【书灵精修稿】${D.project[k] || '围绕雾港“失名与铭记”的规则冲突进一步收束张力，突出代价与人物执念。'}` };
      window.V8_APP.rerender();
      U.toast('书灵已在字段原位生成紫蓝灵光提案', 'light');
    }));
    U.$('#dzGhostDrop', root)?.addEventListener('click', () => { S.dossierGhost = null; window.V8_APP.rerender(); });
    U.$('#dzGhostApply', root)?.addEventListener('click', () => {
      const ed = U.$('#dzGhostEditor', root);
      if (S.dossierGhost && ed) {
        D.project[S.dossierGhost.key] = ed.value.trim();
        U.toast('卷宗字段已落墨更新', 'light');
      }
      S.dossierGhost = null;
      window.V8_APP.rerender();
    });

    // ---------- 沙盘绑定（锚点瞬搜 + 真实卡间 SVG 金线 + 悬停聚光 + 落墨） ----------
    U.$('#sbAnchorSearch', root)?.addEventListener('input', (e) => {
      S.anchorQuery = e.target.value;
      const pos = e.target.selectionStart;
      window.V8_APP.rerender();
      const inp = U.$('#sbAnchorSearch');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    });
    U.$$('[data-anchor-add]', root).forEach((b) => b.addEventListener('click', () => {
      try {
        const item = JSON.parse(b.dataset.anchorAdd);
        if (!S.anchors.some((a) => a.id === item.id)) {
          S.anchors.push(item);
          U.toast(`已将「${item.name}」钉选为本次沙盘推演锚点`, 'light');
        }
        S.anchorQuery = '';
        window.V8_APP.rerender();
      } catch (_) {}
    }));
    U.$$('[data-anchor-rm]', root).forEach((b) => b.addEventListener('click', () => {
      S.anchors = S.anchors.filter((a) => a.id !== b.dataset.anchorRm);
      window.V8_APP.rerender();
    }));

    U.$('#sandPromptInput', root)?.addEventListener('input', (e) => { S.sandPrompt = e.target.value; });
    U.$$('[data-sand-kind]', root).forEach((b) => b.addEventListener('click', () => { S.sandKind = b.dataset.sandKind; window.V8_APP.rerender(); }));
    U.$('#sandGenerateBtn', root)?.addEventListener('click', () => {
      const id = `sd_gen_${Date.now()}`;
      const anchorNames = S.anchors.slice(0, 2).map((a) => a.name).join('、') || '暗潮社 · 湿墨堂';
      const targetName = D.sandtableDrafts[0]?.name || '暗潮社 · 湿墨堂';
      D.sandtableDrafts.unshift({
        id, kind: 'characters', glyph: '人', tag: '人物 · 锚点联动推演', status: 'pending', checked: true,
        name: '温老七（湿墨账房掌柜）', role: '中段反派 · 契约验墨人',
        summary: `基于锚点「${anchorNames}」联动生出：常年戴着半截青铜指套的沉船老账房，凭气味即可分辨《机枢之书》残页真伪。`,
        extraLabel: '与锚点纠葛', extra: S.sandPrompt.trim() || '三年前曾替顾长庚誊抄过半卷旧约，如今受暗潮社所托盯紧沈砚与阿雾。',
        links: [`效命 → ${targetName}`, '持有 → 湿墨印泥盒'],
      });
      S.sandKind = 'all';
      window.V8_APP.updateNavBadges();
      window.V8_APP.rerender();
      U.toast(`已结合 ${S.anchors.length} 个锚点生成新联动提案并连上金色因果线`, 'light');
    });

    U.$$('[data-sand-chk]', root).forEach((chk) => chk.addEventListener('change', (e) => {
      const item = D.sandtableDrafts.find((x) => x.id === chk.dataset.sandChk);
      if (item) item.checked = e.target.checked;
      window.V8_APP.rerender();
    }));
    U.$$('[data-sand-f]', root).forEach((el) => el.addEventListener('input', (e) => {
      const [id, k] = el.dataset.sandF.split(':');
      const item = D.sandtableDrafts.find((x) => x.id === id);
      if (item) item[k] = e.target.value;
      U.autoSizeAll(el.parentElement);
      requestAnimationFrame(() => drawSandtableSvg(root));
    }));

    const applyOneSand = (d) => {
      d.status = 'applied';
      if (d.kind === 'characters') {
        D.characters.unshift({
          id: `c_${d.id}`, tier: 'major', name: d.name, aliases: [], kind: '人类',
          narrativeRole: d.role, faction: '暗潮社', lifeStatus: '存活', importance: 74,
          canonStatus: 'draft', visibility: 'public', summary: d.summary,
          personality: '', motivation: d.extra || '', background: '', currentState: '刚由推演沙盘落墨。',
          missingFields: [], states: [{ stage: '初入名册', ch: '第 4 章', location: '西港沉船暗坞', emotion: '审视', note: d.summary, current: true }],
        });
      } else if (d.kind === 'factions') {
        D.factions.unshift({ id: `f_${d.id}`, name: d.name, aliases: [], factionType: d.role, canonStatus: 'draft', summary: d.summary, ideology: '', conflict: d.extra });
      } else if (d.kind === 'world_rules') {
        D.worldRules.unshift({ id: `r_${d.id}`, title: d.name, ruleType: d.role, isHardRule: true, canonStatus: 'draft', summary: d.summary, condition: '', effect: '', cost: '', violationConsequence: d.extra });
      } else if (d.kind === 'locations') {
        D.locations.unshift({ id: `l_${d.id}`, parentId: 'l_westport', name: d.name, aliases: [], locationType: d.role, dangerLevel: '高', visibility: '隐秘', lifecycleStatus: '存续', canonStatus: 'draft', summary: d.summary, atmosphere: '', accessRule: d.extra });
      } else if (d.kind === 'species') {
        D.species.unshift({ id: `sp_${d.id}`, name: d.name, canonStatus: 'draft', summary: d.summary });
      } else {
        D.assets.unshift({ id: `it_${d.id}`, kind: d.kind === 'abilities' ? '能力' : '道具', name: d.name, aliases: [], canonStatus: 'draft', summary: d.summary });
      }
    };

    U.$$('[data-sand-apply]', root).forEach((b) => b.addEventListener('click', () => {
      const item = D.sandtableDrafts.find((x) => x.id === b.dataset.sandApply);
      if (item) { applyOneSand(item); window.V8_APP.updateNavBadges(); window.V8_APP.rerender(); U.toast(`「${item.name}」已落墨写入设定集（草稿态）`, 'light'); }
    }));
    U.$$('[data-sand-drop]', root).forEach((b) => b.addEventListener('click', () => {
      const idx = D.sandtableDrafts.findIndex((x) => x.id === b.dataset.sandDrop);
      if (idx >= 0) D.sandtableDrafts.splice(idx, 1);
      window.V8_APP.updateNavBadges();
      window.V8_APP.rerender();
      U.toast('灵光提案已光散');
    }));
    U.$$('[data-sand-goto-bible]', root).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.sandGotoBible;
      const cat = k === 'world_rules' ? 'rules' : (k === 'story_items' || k === 'abilities') ? 'assets' : k;
      window.V_BIBLE.openEntity(cat, null);
      window.V8_APP.go('bible');
    }));
    U.$('#sandBatchApplyBtn', root)?.addEventListener('click', () => {
      const list = D.sandtableDrafts.filter((d) => d.status === 'pending' && d.checked && (S.sandKind === 'all' || d.kind === S.sandKind));
      list.forEach(applyOneSand);
      window.V8_APP.updateNavBadges();
      window.V8_APP.rerender();
      U.toast(`已按依赖顺序批量落墨 ${list.length} 项至「设定集」`, 'light');
    });

    // 绘制真实卡间 SVG 金线 + 悬停联动聚光
    if (S.sub === 'sandtable') {
      requestAnimationFrame(() => drawSandtableSvg(root));
      sbResizeHandler = () => drawSandtableSvg(root);
      window.addEventListener('resize', sbResizeHandler);

      const board = U.$('#sbBoard', root);
      const svg = U.$('#sbSvg', root);
      if (board && svg) {
        U.$$('[data-sb-card]', board).forEach((card) => {
          card.addEventListener('mouseenter', () => {
            const cid = card.dataset.sbCard;
            const linkedIds = new Set([cid]);
            U.$$('[data-sb-edge]', svg).forEach((eg) => {
              const hit = eg.dataset.src === cid || eg.dataset.dst === cid;
              eg.querySelector('.sb-thread')?.classList.toggle('is-hot', hit);
              eg.querySelector('.sb-thread')?.classList.toggle('is-dim', !hit);
              if (hit) { linkedIds.add(eg.dataset.src); linkedIds.add(eg.dataset.dst); }
            });
            U.$$('[data-sb-card]', board).forEach((c) => {
              const id = c.dataset.sbCard;
              c.classList.toggle('is-hot', id !== cid && linkedIds.has(id));
              c.classList.toggle('is-dim', !linkedIds.has(id));
            });
          });
          card.addEventListener('mouseleave', () => {
            U.$$('.sb-thread', svg).forEach((p) => p.classList.remove('is-hot', 'is-dim'));
            U.$$('[data-sb-card]', board).forEach((c) => c.classList.remove('is-hot', 'is-dim'));
          });
        });
      }
    }

    // ---------- 96 章卷章蓝图绑定 ----------
    U.$('#olSearchInput', root)?.addEventListener('input', (e) => {
      S.olQuery = e.target.value;
      const pos = e.target.selectionStart;
      window.V8_APP.rerender();
      const inp = U.$('#olSearchInput');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    });
    U.$('#olStatusSel', root)?.addEventListener('change', (e) => { S.olStatus = e.target.value; window.V8_APP.rerender(); });
    U.$$('[data-ol-view]', root).forEach((b) => b.addEventListener('click', () => { S.olView = b.dataset.olView; window.V8_APP.rerender(); }));
    U.$('#olToggleAllVolsBtn', root)?.addEventListener('click', () => {
      const openAll = !D.volumes.every((v) => S.openOutlineVols[v.id]);
      D.volumes.forEach((v) => { S.openOutlineVols[v.id] = openAll; });
      window.V8_APP.rerender();
    });
    U.$$('[data-ol-vol]', root).forEach((b) => b.addEventListener('click', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const id = b.dataset.olVol;
      S.openOutlineVols[id] = !S.openOutlineVols[id];
      window.V8_APP.rerender();
    }));
    U.$$('[data-ol-vol-title]', root).forEach((inp) => inp.addEventListener('input', (e) => {
      const v = D.volumes.find((x) => x.id === inp.dataset.olVolTitle);
      if (v) v.title = e.target.value;
    }));
    U.$$('[data-ol-vol-sum]', root).forEach((inp) => inp.addEventListener('input', (e) => {
      const v = D.volumes.find((x) => x.id === inp.dataset.olVolSum);
      if (v) v.summary = e.target.value;
    }));
    U.$$('[data-ol-ch]', root).forEach((el) => el.addEventListener('input', (e) => {
      const [n, k] = el.dataset.olCh.split(':');
      const c = D.chapters.find((x) => x.n === Number(n));
      if (c) c[k] = e.target.value;
      U.autoSizeAll(el.parentElement);
    }));
    U.$$('[data-jump-write]', root).forEach((b) => b.addEventListener('click', () => {
      window.V_MANUSCRIPT.openChapter(Number(b.dataset.jumpWrite));
      window.V8_APP.go('manuscript');
    }));
    U.$('#outlineAiNextBtn', root)?.addEventListener('click', () => {
      S.openOutlineVols.v1 = true;
      S.ghostChapters = [
        { n: 9, title: '湿墨债主', planGoal: '沈砚与阿雾查到借名潮契背后的真正买家竟是天机阁内门执事，裴照提前一步截断码头退路。' },
        { n: 10, title: '淡影归名', planGoal: '收回第 3 章「沈砚名字渗雾」伏笔：沈砚被迫动用残章“以墨留名”，代价是遗忘一段童年记忆。' },
      ];
      window.V8_APP.rerender();
      U.toast('已在卷章蓝图顶部原位生出 2 章灵光章纲（改字后落墨化章）', 'light');
    });
    U.$$('[data-ol-gc-f]', root).forEach((el) => el.addEventListener('input', (e) => {
      const [idx, k] = el.dataset.olGcF.split(':');
      if (S.ghostChapters[Number(idx)]) S.ghostChapters[Number(idx)][k] = e.target.value;
    }));
    U.$$('[data-ol-gc-drop]', root).forEach((b) => b.addEventListener('click', () => {
      S.ghostChapters.splice(Number(b.dataset.olGcDrop), 1);
      window.V8_APP.rerender();
    }));
    U.$$('[data-ol-gc-apply]', root).forEach((b) => b.addEventListener('click', () => {
      const gc = S.ghostChapters.splice(Number(b.dataset.olGcApply), 1)[0];
      if (gc) {
        const target = D.chapters.find((c) => c.n === gc.n);
        if (target) { target.title = gc.title; target.planGoal = gc.planGoal; target.status = 'planned'; }
        U.toast(`第 ${gc.n} 章「${gc.title}」已落墨写入卷纲`, 'light');
      }
      window.V8_APP.rerender();
    }));
  }

  function openSub(sub) { S.sub = sub; }

  return { render, bind, openSub };
})();
