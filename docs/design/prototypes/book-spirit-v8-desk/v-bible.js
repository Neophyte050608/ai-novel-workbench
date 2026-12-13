/* ==========================================================================
   SPACE 3：设定集（Story Bible · v8.2 完整忠实恢复 v7.2 纸墨形制 + 百人/多级地名规模支持）
   - 人物 · 名帖：多维度筛选栏(.ro-bar) + 列表/方格双视图(.seg) + 4档粘性折叠(零截断108人)
                  + 朱砂名帖头带(.ent__band.name) + 圆形印章头像(.det-glyph) + 3标签(.det-tabs)
                  + 6格属性带(.det-strip) + 10格刻尺(.ticks) + .rd双栏直改(长文折叠/空项收拢)
                  + 金线跨章状态轴(.tl) + 分组关系胶囊(.rel-groups) + Track C原位补全
   - 地点 · 舆图：递归可折叠42地点树(.lt-layout/.lt-tree) + 子树计数(.lt-cnt) + 搜索保祖先路径
                  + 斜纹金线头带(.ent__band.map) + 面包屑(.crumb) + 五菱危险度(.danger) + 下辖地点格(.sub-locs)
   - 势力 · 印信：竖排朱砂方印(.faction-seal) + 双联理念/冲突卡(.wd-rule-box) + 隶属人物列表
   - 世界规则 · 律令：双底线典章头带(.ent__band.law) + 条件→效果 + 朱砂代价/金线违背(.wd-callout)
   - 物种/器物/通用：谱牒金带 + 古法圆孔金圈签牌(.item-tag)
   - 关系网 · 脉络：1度/2度聚焦同心椭圆SVG图谱(#rgSvg + 悬停聚焦隔离) + 全量台账(.rg-tbl)双视图
   ========================================================================== */
window.V_BIBLE = (() => {
  const D = window.V8_DATA;

  const S = {
    cat: 'characters', // characters | locations | factions | relationships | rules | species | assets | worldItems
    q: '',
    selId: 'c_shenyan',
    // 人物多维筛选与状态
    charView: 'list', // list | grid
    charFaction: 'all',
    charCanon: 'all', // all | confirmed | draft | archived
    charLife: 'all', // all | 存活 | 失踪 | 已故
    charSort: 'imp', // imp | name
    charTab: 'profile', // profile | states | links
    foldedTiers: { core: false, major: false, minor: true, passer: true },
    unfoldedLongs: new Set(),
    completionGhost: null,
    // 地点树状态
    locDanger: 'all', // all | 致命 | 高 | 隐秘 | 非存续
    locExpanded: new Set(['l_wugang', 'l_dock']),
    // 关系网状态
    relMode: 'graph', // graph | ledger
    relFocusId: 'c_shenyan',
    relDepth: 1, // 1 | 2
    relFilter: 'all', // all | current | ghost
    relSelId: 'rel_1',
    relQuery: '',
  };

  const CATS = () => [
    ['characters', '人物 · 名帖', D.characters.length],
    ['locations', '地点 · 舆图', D.locations.length],
    ['factions', '势力 · 印信', D.factions.length],
    ['relationships', '关系脉络', D.relationships.length],
    ['rules', '世界规则 · 律令', D.worldRules.length],
    ['species', '物种 · 谱牒', D.species.length],
    ['assets', '器物能力 · 签牌', D.assets.length],
    ['worldItems', '风物考据', D.worldItems.length],
  ];

  function openEntity(cat, id) {
    S.cat = cat || 'characters';
    if (id) S.selId = id;
    if (cat === 'characters' && id) {
      const ch = D.characters.find((c) => c.id === id);
      if (ch) S.foldedTiers[ch.tier] = false;
    }
    if (cat === 'locations' && id) {
      expandAncestors(id);
    }
  }

  function lookupEntity(id) {
    const c = D.characters.find((x) => x.id === id);
    if (c) return { id: c.id, name: c.name, kind: 'character', glyph: c.name[0] };
    const f = D.factions.find((x) => x.id === id);
    if (f) return { id: f.id, name: f.name, kind: 'faction', glyph: '印' };
    const l = D.locations.find((x) => x.id === id);
    if (l) return { id: l.id, name: l.name, kind: 'location', glyph: '舆' };
    return { id, name: id, kind: 'other', glyph: '录' };
  }

  function hiText(text, q) {
    const s = U.esc(text || '');
    if (!q) return s;
    const eq = U.esc(q);
    return s.split(eq).join(`<mark>${eq}</mark>`);
  }

  function renderCanonMark(status) {
    if (status === 'confirmed') return '<span class="cmark cmark--seal">正史</span>';
    if (status === 'archived') return '<span class="cmark cmark--faded">归档</span>';
    return '<span class="cmark cmark--wet">稿</span>';
  }

  function renderLifeBadge(lifeStatus) {
    if (lifeStatus === '已故') return '<span class="life life--dead" title="已故">亡</span>';
    if (lifeStatus === '失踪') return '<span class="life life--miss" title="失踪 / 下落不明">失</span>';
    return '';
  }

  function renderTicks(importance = 60) {
    const filled = Math.max(1, Math.min(10, Math.round(importance / 10)));
    let html = `<span class="ticks" title="重要度 ${importance}/100">`;
    for (let i = 1; i <= 10; i++) {
      html += `<i class="${i <= filled ? (filled >= 9 && i >= 9 ? 'top' : 'on') : ''}"></i>`;
    }
    return html + '</span>';
  }

  const DANGER_SCORE = { '安全': 1, '低': 2, '中': 3, '高': 4, '致命': 5 };
  function renderDanger(levelLabel = '中') {
    const score = DANGER_SCORE[levelLabel] || 3;
    let html = `<span class="danger" title="危险度：${U.esc(levelLabel)} (${score}/5)">`;
    for (let i = 1; i <= 5; i++) html += `<i class="${i <= score ? 'on' : ''}"></i>`;
    return `${html}<em>${U.esc(levelLabel)}</em></span>`;
  }

  /* 通用 .rd 双栏直改字段组（含 140 字以上 6.5 行淡出折叠 + 空字段自动收进 .empty-fold） */
  function renderRdFieldGroup(entityScope, entityId, obj, fieldDefs) {
    const filled = [];
    const empty = [];
    fieldDefs.forEach((f) => {
      const val = String(obj[f.key] || '').trim();
      if (val) filled.push({ ...f, val });
      else empty.push(f);
    });

    const filledHtml = filled.map((f) => {
      const foldKey = `${entityScope}:${entityId}:${f.key}`;
      const isLong = f.val.length > 140;
      const isFolded = isLong && !S.unfoldedLongs.has(foldKey);
      return `<div class="rd ${isLong ? 'rd--long' : ''} ${isFolded ? 'is-folded' : ''}">
        <div class="rd__label">
          <span>${U.esc(f.label)}</span>
          <span class="rd__count">${f.val.length} 字</span>
        </div>
        <div class="rd__main">
          <div class="rd__body" contenteditable="true" data-rd-edit="${entityScope}:${entityId}:${f.key}">${U.esc(f.val)}</div>
          ${isLong ? `<button type="button" class="rd__toggle" data-rd-fold="${foldKey}">${isFolded ? `展开全文 · ${f.val.length} 字` : '收起长文'}</button>` : ''}
        </div>
      </div>`;
    }).join('');

    const emptyHtml = empty.length ? `<details class="empty-fold">
      <summary>${empty.length} 项尚未填写（${empty.map((e) => e.label).join(' / ')}）· 点击展开直接落笔</summary>
      ${empty.map((f) => `<div class="rd rd--empty">
        <div class="rd__label"><span>${U.esc(f.label)}</span></div>
        <div class="rd__body" contenteditable="true" data-rd-edit="${entityScope}:${entityId}:${f.key}" data-placeholder="点此直接补充${U.esc(f.label)}…" style="min-height:24px;color:var(--ink-wet)"></div>
        <div class="rd__ops"><span class="xs muted">点字即写</span></div>
      </div>`).join('')}
    </details>` : '';

    return filledHtml + emptyHtml;
  }

  /* ---------------- 1. 人物 · 名帖（忠实 v7.2 .ro-* + 108人零截断全量可检索） ---------------- */
  function renderCharacterView() {
    const q = S.q.trim();
    const factions = Array.from(new Set(D.characters.map((c) => c.faction).filter(Boolean)));

    const filtered = D.characters.filter((c) => {
      if (S.charFaction !== 'all' && c.faction !== S.charFaction) return false;
      if (S.charCanon !== 'all' && c.canonStatus !== S.charCanon) return false;
      if (S.charLife !== 'all' && c.lifeStatus !== S.charLife) return false;
      if (q) {
        const hit = c.name.includes(q)
          || (c.aliases || []).some((a) => a.includes(q))
          || (c.narrativeRole || '').includes(q)
          || (c.faction || '').includes(q)
          || (c.summary || '').includes(q);
        if (!hit) return false;
      }
      return true;
    }).sort((a, b) => S.charSort === 'name' ? a.name.localeCompare(b.name, 'zh') : (b.importance || 0) - (a.importance || 0));

    const cur = D.characters.find((c) => c.id === S.selId) || filtered[0] || D.characters[0];
    if (cur) S.selId = cur.id;

    const hasActiveFilter = Boolean(q || S.charFaction !== 'all' || S.charCanon !== 'all' || S.charLife !== 'all');
    const tiers = [
      ['core', '核心人物', '主线驱动'],
      ['major', '重要配角', '关键支线'],
      ['minor', '次要群像', '港城众生'],
      ['passer', '过场路人', '风物点缀'],
    ].map(([k, title, sub]) => ({ key: k, title, sub, items: filtered.filter((c) => c.tier === k) }))
     .filter((t) => t.items.length > 0);

    const barHtml = `<div class="ro-bar paper">
      <input type="text" class="ro-search" id="bibleSearch" value="${U.esc(S.q)}" placeholder="全量瞬搜 108 人物（姓名 / 别名如「青灯老鬼」/ 阵营 / 定位）…">
      <select id="charFactionSel" aria-label="按阵营筛选">
        <option value="all">全部阵营 (${D.characters.length})</option>
        ${factions.map((f) => `<option value="${U.esc(f)}" ${S.charFaction === f ? 'selected' : ''}>${U.esc(f)}</option>`).join('')}
      </select>
      <select id="charCanonSel" aria-label="按正史态筛选">
        <option value="all" ${S.charCanon === 'all' ? 'selected' : ''}>全部状态</option>
        <option value="confirmed" ${S.charCanon === 'confirmed' ? 'selected' : ''}>正史落印</option>
        <option value="draft" ${S.charCanon === 'draft' ? 'selected' : ''}>草稿未印</option>
        <option value="archived" ${S.charCanon === 'archived' ? 'selected' : ''}>已归档</option>
      </select>
      <select id="charLifeSel" aria-label="按生死状态筛选">
        <option value="all" ${S.charLife === 'all' ? 'selected' : ''}>生死不限</option>
        <option value="存活" ${S.charLife === '存活' ? 'selected' : ''}>存活</option>
        <option value="失踪" ${S.charLife === '失踪' ? 'selected' : ''}>失踪</option>
        <option value="已故" ${S.charLife === '已故' ? 'selected' : ''}>已故</option>
      </select>
      <select id="charSortSel" aria-label="排序方式">
        <option value="imp" ${S.charSort === 'imp' ? 'selected' : ''}>按戏份重要度</option>
        <option value="name" ${S.charSort === 'name' ? 'selected' : ''}>按姓名拼音</option>
      </select>
      <span class="grow"></span>
      <div class="seg" role="group" aria-label="人物视图切换">
        <button type="button" class="${S.charView === 'list' ? 'on' : ''}" data-cview="list">紧凑名录</button>
        <button type="button" class="${S.charView === 'grid' ? 'on' : ''}" data-cview="grid">名帖方格</button>
      </div>
    </div>`;

    const allExpanded = !S.foldedTiers.minor && !S.foldedTiers.passer;
    const listColHtml = `<aside class="ro-col paper">
      <div class="ro-count">
        <span>匹配 <b>${filtered.length}</b> / ${D.characters.length} 位（全量零截断）</span>
        <span class="grow"></span>
        ${hasActiveFilter ? `<button type="button" class="link-gold" id="charResetFilter">清空筛选</button>` : ''}
        <button type="button" class="link-gold" id="charToggleAllTiers">${allExpanded ? '收拢群像/路人' : '展开全部 108 人'}</button>
      </div>
      <div class="ro-scroll" tabindex="0">
        ${tiers.length ? tiers.map((t) => {
          const isFolded = !hasActiveFilter && Boolean(S.foldedTiers[t.key]);
          const bodyHtml = isFolded ? '' : (S.charView === 'grid'
            ? `<div class="ro-grid">${t.items.map((c) => `<button type="button" class="ro-card ${c.id === cur?.id ? 'on' : ''}" data-ent-pick="${c.id}">
                <div class="ro-card__top">
                  <span class="ro-glyph ${c.tier === 'core' ? 'core' : ''}">${U.esc(c.name[0])}</span>
                  <div style="display:flex;align-items:center;gap:5px">${renderTicks(c.importance)}${renderCanonMark(c.canonStatus)}</div>
                </div>
                <div class="ro-name">${hiText(c.name, q)}${renderLifeBadge(c.lifeStatus)}</div>
                <div class="ro-meta">${hiText(c.narrativeRole, q)}</div>
                <div class="ro-card__p">${hiText(c.summary || '尚未填写小传', q)}</div>
              </button>`).join('')}</div>`
            : `<div class="ro-list">${t.items.map((c) => `<button type="button" class="ro-row ${c.id === cur?.id ? 'on' : ''} ${c.canonStatus === 'archived' ? 'is-archived' : ''}" data-ent-pick="${c.id}">
                <span class="ro-glyph ${c.tier === 'core' ? 'core' : ''}">${U.esc(c.name[0])}</span>
                <span class="ro-main">
                  <span class="ro-name">${hiText(c.name, q)}${renderLifeBadge(c.lifeStatus)}</span>
                  <span class="ro-meta">${hiText(c.narrativeRole, q)}${c.faction ? ` · ${hiText(c.faction, q)}` : ''}${c.aliases?.length ? ` · 别称:${hiText(c.aliases[0], q)}` : ''}</span>
                </span>
                <span class="ro-side">
                  ${renderTicks(c.importance)}
                  ${renderCanonMark(c.canonStatus)}
                </span>
              </button>`).join('')}</div>`);
          return `<div class="ro-tier ${isFolded ? 'is-folded' : ''}">
            <button type="button" class="ro-tier__h" data-tier-toggle="${t.key}">
              <span class="serif">${t.title}</span>
              <span class="xs muted">${t.items.length} 位 · ${t.sub}</span>
              <span class="chev"></span>
            </button>
            ${bodyHtml}
          </div>`;
        }).join('') : '<div style="padding:36px;text-align:center" class="muted">无匹配人物，尝试清除筛选条件或搜别名</div>'}
      </div>
    </aside>`;

    // 右侧：v7.2 原味人物名帖详情
    const charRels = cur ? D.relationships.filter((r) => r.sourceId === cur.id || r.targetId === cur.id) : [];
    const charMems = cur ? D.memoryEntries.filter((m) => (m.about || []).some((a) => a.id === cur.id) || (m.knows || []).some((k) => k.id === cur.id)) : [];

    // 按关系类型分组
    const relGroups = new Map();
    charRels.forEach((r) => {
      const k = r.type || '其他';
      if (!relGroups.has(k)) relGroups.set(k, []);
      relGroups.get(k).push(r);
    });

    const detailHtml = cur ? `<article class="ro-det paper" data-spirit-drop="entity" data-spirit-id="${cur.id}" data-spirit-label="人物名帖 · ${U.esc(cur.name)}">
      <div class="ent__band name">
        <span class="glyph">名</span>
        <span>人物名帖 · ${cur.tier === 'core' ? '核心人物' : cur.tier === 'major' ? '重要配角' : cur.tier === 'minor' ? '次要群像' : '过场路人'}</span>
        ${renderCanonMark(cur.canonStatus)}
        <span class="grow"></span>
        <span class="ink-status" id="bibleInkStatus"><i></i>宣纸直改 · 自动落墨</span>
      </div>

      <header class="det-h">
        <div class="det-glyph">${U.esc(cur.name[0])}</div>
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h2 class="serif" contenteditable="true" data-rd-edit="characters:${cur.id}:name">${U.esc(cur.name)}</h2>
            ${renderLifeBadge(cur.lifeStatus)}
            <span class="tag">${U.esc(cur.kind || '人类')}</span>
            ${cur.faction ? `<span class="tag gold">${U.esc(cur.faction)}</span>` : ''}
          </div>
          <div class="xs muted" style="margin-top:3px">
            ${U.esc(cur.narrativeRole)}${cur.aliases?.length ? ` · 别名（M3 实时召回词）：${cur.aliases.join('、')}` : ''}
          </div>
        </div>
        <button type="button" class="btn xs ${cur.canonStatus === 'confirmed' ? 'seal' : 'ink'}" data-char-canon="${cur.id}">
          ${cur.canonStatus === 'confirmed' ? '朱印正史 · 点击改草稿' : '草稿 · 落朱印定正史'}
        </button>
      </header>

      <nav class="det-tabs" role="tablist">
        <button type="button" class="${S.charTab === 'profile' ? 'on' : ''}" data-ctab="profile">名帖档案</button>
        <button type="button" class="${S.charTab === 'states' ? 'on' : ''}" data-ctab="states">跨章状态轴 (${(cur.states || []).length})</button>
        <button type="button" class="${S.charTab === 'links' ? 'on' : ''}" data-ctab="links">羁绊与记忆 (${charRels.length + charMems.length})</button>
      </nav>

      ${S.charTab === 'profile' ? `
        <dl class="det-strip">
          <div><dt>叙事定位</dt><dd><input type="text" class="paper-input small" data-char-f="${cur.id}:narrativeRole" value="${U.esc(cur.narrativeRole)}"></dd></div>
          <div><dt>所属阵营 / 势力</dt><dd><input type="text" class="paper-input small" data-char-f="${cur.id}:faction" value="${U.esc(cur.faction || '')}" placeholder="无门无派"></dd></div>
          <div><dt>戏份重要度（${cur.importance}/100）</dt><dd>${renderTicks(cur.importance)}</dd></div>
          <div><dt>生死状态</dt><dd>
            <select class="paper-input small" style="padding:0" data-char-f="${cur.id}:lifeStatus">
              ${['存活', '失踪', '已故'].map((v) => `<option value="${v}" ${cur.lifeStatus === v ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </dd></div>
          <div><dt>别名 / 称号（顿号隔开）</dt><dd><input type="text" class="paper-input small" style="color:var(--gold)" data-char-aliases="${cur.id}" value="${U.esc((cur.aliases || []).join('、'))}" placeholder="如：提灯少女、无名少女"></dd></div>
          <div><dt>可见性 / 归类</dt><dd>${U.esc(cur.kind || '人类')} · ${cur.visibility === 'public' ? '公开' : '隐秘'}</dd></div>
        </dl>

        ${(cur.missingFields || []).length ? `<div class="notice-strip is-light" style="margin:12px 0">
          <span><b>Track C 缺失字段侦测：</b>该名帖尚缺 <code>${cur.missingFields.join(' / ')}</code>（点按钮或拖右下角书灵落到名帖即可原位补全）。</span>
          <span class="grow"></span>
          <button type="button" class="btn xs light" id="bibleCompleteBtn">✦ 书灵原位补全</button>
        </div>` : ''}

        ${S.completionGhost && S.completionGhost.entId === cur.id ? `<div class="ghost-ink-band" style="margin:0 0 12px">
          <div class="ghost-ink-band__head">
            <span class="ghost-ink-band__badge">✦ 书灵原位补全候选</span>
            <span class="xs muted">点紫字可直接修改，采纳后合入名帖正文</span>
          </div>
          ${S.completionGhost.fields.map((f, i) => `<div style="margin-bottom:8px">
            <div class="xs" style="color:var(--light);margin-bottom:2px;font-family:var(--serif)">${U.esc(f.label)}</div>
            <textarea class="ghost-ink-band__editor" style="font-size:14px;line-height:1.75" data-cg-idx="${i}">${U.esc(f.text)}</textarea>
          </div>`).join('')}
          <div style="display:flex;justify-content:flex-end;gap:6px">
            <button type="button" class="btn xs ghost" id="cgDropBtn">光散丢弃</button>
            <button type="button" class="btn xs ink" id="cgApplyBtn">落墨写入名帖</button>
          </div>
        </div>` : ''}

        ${renderRdFieldGroup('characters', cur.id, cur, [
          { key: 'summary', label: '小传概要' },
          { key: 'personality', label: '性格底色' },
          { key: 'motivation', label: '核心执念' },
          { key: 'background', label: '出身过往' },
          { key: 'currentState', label: '当前章节状态' },
        ])}
      ` : S.charTab === 'states' ? `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <span class="xs muted">记录该角色在不同卷章节点的状态迁移（地点 / 情绪 / 关键变化）</span>
          <button type="button" class="btn xs ink" id="addCharStateBtn">＋ 记一笔新状态</button>
        </div>
        <div class="tl">
          ${(cur.states || []).length ? cur.states.map((st, idx) => `<div class="tl-i ${st.current || idx === cur.states.length - 1 ? 'cur' : ''}">
            <span class="tl-dot"></span>
            <div class="tl-c">
              <div class="tl-h">
                <b class="serif" style="font-size:14px">${U.esc(st.stage)}</b>
                <span class="tag gold">${U.esc(st.ch)}</span>
                ${st.location ? `<span class="tag">${U.esc(st.location)}</span>` : ''}
                ${st.emotion ? `<span class="xs muted">心境：${U.esc(st.emotion)}</span>` : ''}
              </div>
              <p class="small" style="margin:6px 0 0;color:var(--ink-2);line-height:1.7">${U.esc(st.note)}</p>
            </div>
          </div>`).join('') : `<div class="tl-i cur"><span class="tl-dot"></span><div class="tl-c"><div class="tl-h"><b class="serif">初始状态</b></div><p class="small muted" style="margin:4px 0 0">${U.esc(cur.currentState || '尚未记录跨章状态变化。')}</p></div></div>`}
        </div>
      ` : `
        <h4 class="det-g serif"><span>羁绊关系网（点击胶囊在关系脉络中聚焦）</span><span class="xs muted">${charRels.length} 条</span></h4>
        ${charRels.length ? `<div class="rel-groups">
          ${Array.from(relGroups.entries()).map(([type, arr]) => `<div class="rel-g">
            <span class="rel-g__h">${U.esc(type)}</span>
            ${arr.map((r) => {
              const other = lookupEntity(r.sourceId === cur.id ? r.targetId : r.sourceId);
              return `<button type="button" class="rel-chip ${r.isGhost ? 'wet' : ''}" data-char-goto-rel="${cur.id}:${r.id}">
                <span>${U.esc(other.name)}</span>
                <em>${r.isGhost ? '灵光待审' : `强度 ${r.strength}`}</em>
              </button>`;
            }).join('')}
          </div>`).join('')}
        </div>` : '<p class="xs muted">暂无已建立的关系线，可前往「关系脉络」或「推演沙盘」生成。</p>'}

        <h4 class="det-g serif"><span>关联 M3 活账本记忆</span><span class="xs muted">${charMems.length} 条</span></h4>
        ${charMems.length ? charMems.map((m) => `<div class="rd">
          <div class="rd__label"><span>${m.category === 'secret' ? '秘密' : m.category === 'thread' ? '伏笔' : '事实'}</span><span class="rd__count">第 ${m.originChapterOrder} 章</span></div>
          <div class="rd__main">
            <b class="serif" style="font-size:14px">${U.esc(m.title)}</b>
            <div class="small" style="color:var(--ink-2)">${U.esc(m.content)}</div>
          </div>
        </div>`).join('') : '<p class="xs muted">暂未关联 M3 长期记忆条目。</p>'}
      `}
    </article>` : '';

    return `${barHtml}<div class="ro-layout ${S.charView === 'grid' ? 'is-grid' : ''}">${listColHtml}${detailHtml}</div>`;
  }

  /* ---------------- 2. 地点 · 舆图树（忠实 v7.2 .lt-layout 递归树 + 搜索保祖先路径 + 42地点全量） ---------------- */
  function buildLocIndex() {
    const byId = new Map();
    const childrenMap = new Map();
    D.locations.forEach((l) => { byId.set(l.id, l); childrenMap.set(l.id, []); });
    const roots = [];
    D.locations.forEach((l) => {
      if (l.parentId && childrenMap.has(l.parentId)) childrenMap.get(l.parentId).push(l);
      else roots.push(l);
    });
    const descCount = new Map();
    const calc = (id) => {
      const ch = childrenMap.get(id) || [];
      let total = ch.length;
      ch.forEach((c) => { total += calc(c.id); });
      descCount.set(id, total);
      return total;
    };
    roots.forEach((r) => calc(r.id));
    return { byId, childrenMap, roots, descCount };
  }

  function expandAncestors(locId) {
    let cur = D.locations.find((l) => l.id === locId);
    let guard = 0;
    while (cur && cur.parentId && guard++ < 8) {
      S.locExpanded.add(cur.parentId);
      cur = D.locations.find((l) => l.id === cur.parentId);
    }
  }

  function renderLocationView() {
    const { byId, childrenMap, roots, descCount } = buildLocIndex();
    const q = S.q.trim();
    const filtering = Boolean(q || S.locDanger !== 'all');

    const matchesNode = (l) => {
      if (S.locDanger === '致命' && l.dangerLevel !== '致命') return false;
      if (S.locDanger === '高' && l.dangerLevel !== '高' && l.dangerLevel !== '致命') return false;
      if (S.locDanger === '隐秘' && l.visibility !== '隐秘') return false;
      if (S.locDanger === '非存续' && l.lifecycleStatus === '存续') return false;
      if (q) {
        return l.name.includes(q)
          || (l.aliases || []).some((a) => a.includes(q))
          || (l.locationType || '').includes(q)
          || (l.summary || '').includes(q);
      }
      return true;
    };

    const hitIds = new Set();
    const keepIds = new Set();
    D.locations.forEach((l) => {
      if (matchesNode(l)) {
        hitIds.add(l.id);
        let cur = l;
        let guard = 0;
        while (cur && guard++ < 8) {
          keepIds.add(cur.id);
          cur = cur.parentId ? byId.get(cur.parentId) : null;
        }
      }
    });

    const rows = [];
    const walk = (node, depth) => {
      if (filtering && !keepIds.has(node.id)) return;
      const kids = childrenMap.get(node.id) || [];
      const visibleKids = filtering ? kids.filter((k) => keepIds.has(k.id)) : kids;
      const hasKids = visibleKids.length > 0;
      const isOpen = filtering || S.locExpanded.has(node.id);
      rows.push({ node, depth, hasKids, isOpen, subTotal: descCount.get(node.id) || 0, isHit: hitIds.has(node.id) });
      if (hasKids && isOpen) {
        visibleKids.forEach((k) => walk(k, depth + 1));
      }
    };
    roots.forEach((r) => walk(r, 0));

    const cur = byId.get(S.selId) || (rows.find((r) => r.isHit)?.node) || D.locations[0];
    if (cur) S.selId = cur.id;

    // 面包屑链
    const crumbs = [];
    let p = cur;
    let g = 0;
    while (p && g++ < 8) { crumbs.unshift(p); p = p.parentId ? byId.get(p.parentId) : null; }
    const directChildren = cur ? (childrenMap.get(cur.id) || []) : [];

    const chips = [
      ['all', `全部 (${D.locations.length})`],
      ['致命', '致命禁区'],
      ['高', '高危以上'],
      ['隐秘', '隐秘地点'],
      ['非存续', '封印/废弃'],
    ];

    const leftHtml = `<aside class="lt-col paper">
      <input type="text" class="ro-search" id="bibleSearch" value="${U.esc(S.q)}" placeholder="搜 42 处地点（保留上下级路径）…">
      <div class="lt-chips">
        ${chips.map(([k, lbl]) => `<button type="button" class="${S.locDanger === k ? 'on' : ''}" data-loc-chip="${k}">${lbl}</button>`).join('')}
      </div>
      <div class="lt-tools">
        <span>命中 <b>${hitIds.size}</b> / ${D.locations.length} 处</span>
        <span class="grow"></span>
        <button type="button" id="locExpandAllBtn">全部展开</button>
        <span>·</span>
        <button type="button" id="locCollapseAllBtn">只留顶层</button>
      </div>
      <div class="lt-tree">
        ${rows.length ? rows.map((r) => `<div class="lt-row ${r.node.id === cur?.id ? 'on' : ''} ${filtering ? (r.isHit ? 'hit' : 'ctx') : ''}" style="--d:${r.depth}" data-depth="${r.depth}" data-ent-pick="${r.node.id}">
          <span class="lt-chev ${r.hasKids ? (r.isOpen ? 'open' : '') : 'none'}" data-loc-chev="${r.node.id}" title="${r.isOpen ? '折叠下级' : '展开下级'}"></span>
          <span class="lt-g">${U.esc((r.node.locationType || '地')[0])}</span>
          <span class="lt-name">${hiText(r.node.name, q)}</span>
          ${r.node.lifecycleStatus && r.node.lifecycleStatus !== '存续' ? `<span class="lt-life">${U.esc(r.node.lifecycleStatus)}</span>` : ''}
          ${r.subTotal ? `<span class="lt-cnt">${r.subTotal}</span>` : ''}
        </div>`).join('') : '<div style="padding:28px;text-align:center" class="muted xs">无匹配地点</div>'}
      </div>
    </aside>`;

    const detailHtml = cur ? `<article class="ro-det paper" data-spirit-drop="entity" data-spirit-id="${cur.id}" data-spirit-label="舆图 · ${U.esc(cur.name)}">
      <div class="ent__band map">
        <span class="glyph">舆</span>
        <span>舆图志 · ${U.esc(cur.locationType || '地域')}</span>
        ${renderCanonMark(cur.canonStatus)}
        <span class="grow"></span>
        <span class="ink-status" id="bibleInkStatus"><i></i>宣纸直改</span>
      </div>

      <nav class="crumb" aria-label="地点层级路径">
        ${crumbs.map((c, idx) => `${idx > 0 ? '<span>›</span>' : ''}${idx === crumbs.length - 1 ? `<b>${U.esc(c.name)}</b>` : `<button type="button" data-ent-pick="${c.id}">${U.esc(c.name)}</button>`}`).join('')}
      </nav>

      <header class="det-h" style="margin-bottom:12px">
        <div class="det-glyph map">${U.esc((cur.locationType || '舆')[0])}</div>
        <div style="flex:1;min-width:0">
          <h2 class="serif" contenteditable="true" data-rd-edit="locations:${cur.id}:name">${U.esc(cur.name)}</h2>
          <div style="display:flex;align-items:center;gap:10px;margin-top:4px;flex-wrap:wrap">
            ${renderDanger(cur.dangerLevel || '中')}
            <span class="tag">${U.esc(cur.visibility || '公开')}</span>
            <span class="tag ${cur.lifecycleStatus === '存续' ? 'jade' : 'seal'}">${U.esc(cur.lifecycleStatus || '存续')}</span>
          </div>
        </div>
        <button type="button" class="btn xs light-soft" id="gotoSandBtn">去沙盘联推子地点 →</button>
      </header>

      <dl class="det-strip">
        <div><dt>地域形制</dt><dd><input type="text" class="paper-input small" data-gen-f="locations:${cur.id}:locationType" value="${U.esc(cur.locationType || '')}"></dd></div>
        <div><dt>危险等级</dt><dd>
          <select class="paper-input small" style="padding:0" data-gen-f="locations:${cur.id}:dangerLevel">
            ${['安全', '低', '中', '高', '致命'].map((v) => `<option value="${v}" ${cur.dangerLevel === v ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </dd></div>
        <div><dt>下辖子地点</dt><dd>${directChildren.length} 处直属 · 共 ${descCount.get(cur.id) || 0} 处子孙</dd></div>
      </dl>

      <div class="lead" contenteditable="true" data-rd-edit="locations:${cur.id}:summary">${U.esc(cur.summary || '')}</div>

      ${renderRdFieldGroup('locations', cur.id, cur, [
        { key: 'atmosphere', label: '感官与氛围' },
        { key: 'accessRule', label: '通行与禁令' },
      ])}

      ${directChildren.length ? `
        <h4 class="det-g serif"><span>下辖子地点（点击进入下一级舆图）</span><span class="xs muted">${directChildren.length} 处</span></h4>
        <div class="sub-locs">
          ${directChildren.map((ch) => `<button type="button" class="sub-loc" data-ent-pick="${ch.id}">
            <span class="lt-g">${U.esc((ch.locationType || '地')[0])}</span>
            <span style="min-width:0">
              <div class="serif" style="font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${U.esc(ch.name)}</div>
              <div class="xs muted">${U.esc(ch.dangerLevel || '中')}危 · ${U.esc(ch.lifecycleStatus || '存续')}</div>
            </span>
          </button>`).join('')}
        </div>
      ` : ''}
    </article>` : '';

    return `<div class="lt-layout">${leftHtml}${detailHtml}</div>`;
  }

  /* ---------------- 3. 关系脉络（v7.2 同心椭圆 SVG 聚焦图谱 + 全量台账双模式） ---------------- */
  function renderRelationshipsView() {
    const allNodes = [
      ...D.characters.slice(0, 12).map((c) => ({ id: c.id, name: c.name, kind: 'character' })),
      ...D.factions.slice(0, 4).map((f) => ({ id: f.id, name: f.name, kind: 'faction' })),
      ...D.locations.slice(0, 6).map((l) => ({ id: l.id, name: l.name, kind: 'location' })),
    ];
    const center = lookupEntity(S.relFocusId);
    const q = S.relQuery.trim();

    const baseRels = D.relationships.filter((r) => {
      if (S.relFilter === 'current' && !r.isCurrent) return false;
      if (S.relFilter === 'ghost' && !r.isGhost) return false;
      if (q) {
        const a = lookupEntity(r.sourceId).name;
        const b = lookupEntity(r.targetId).name;
        if (!a.includes(q) && !b.includes(q) && !r.type.includes(q) && !r.label.includes(q)) return false;
      }
      return true;
    });

    const barHtml = `<div class="rg-bar paper">
      <span class="xs muted">聚焦中心</span>
      <select id="relCenterSel" aria-label="选择图谱中心">
        ${allNodes.map((n) => `<option value="${n.id}" ${n.id === S.relFocusId ? 'selected' : ''}>${n.kind === 'faction' ? '[势] ' : n.kind === 'location' ? '[地] ' : ''}${U.esc(n.name)}</option>`).join('')}
      </select>
      <div class="seg">
        <button type="button" class="${S.relDepth === 1 ? 'on' : ''}" data-rdepth="1">1 度直连</button>
        <button type="button" class="${S.relDepth === 2 ? 'on' : ''}" data-rdepth="2">2 度外环</button>
      </div>
      <div class="lt-chips">
        <button type="button" class="${S.relFilter === 'all' ? 'on' : ''}" data-rfilter="all">全部 (${D.relationships.length})</button>
        <button type="button" class="${S.relFilter === 'current' ? 'on' : ''}" data-rfilter="current">当前存续</button>
        <button type="button" class="${S.relFilter === 'ghost' ? 'on' : ''}" data-rfilter="ghost">灵光待审 (${D.relationships.filter((r) => r.isGhost).length})</button>
      </div>
      <span class="grow"></span>
      <div class="seg">
        <button type="button" class="${S.relMode === 'graph' ? 'on' : ''}" data-rmode="graph">脉络图谱</button>
        <button type="button" class="${S.relMode === 'ledger' ? 'on' : ''}" data-rmode="ledger">全量台账</button>
      </div>
    </div>`;

    if (S.relMode === 'ledger') {
      return `${barHtml}
      <div class="rg-ledger paper">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap">
          <input type="text" class="ro-search" id="relSearchInput" value="${U.esc(S.relQuery)}" placeholder="搜角色、势力、关系类型或概括…">
          <span class="xs muted">共 ${baseRels.length} 条关系（点击任意行在图谱中聚焦）</span>
          <span class="grow"></span>
          <button type="button" class="btn sm ink" id="addRelBtn">＋ 记一条新关系</button>
        </div>
        <table class="rg-tbl">
          <thead><tr><th>甲方</th><th>关系类型</th><th>乙方</th><th>强度</th><th>起始</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            ${baseRels.map((r) => {
              const a = lookupEntity(r.sourceId), b = lookupEntity(r.targetId);
              return `<tr class="${r.isGhost ? 'is-ghost' : ''}">
                <td class="serif" style="font-weight:600">${U.esc(a.name)}</td>
                <td><span class="tag ${r.isGhost ? 'light' : 'gold'}">${U.esc(r.type)}</span></td>
                <td class="serif" style="font-weight:600">${U.esc(b.name)}</td>
                <td>${renderTicks(r.strength)} <span class="xs muted">${r.strength}</span></td>
                <td class="xs muted">${U.esc(r.startsAt || `第 ${r.evidenceCh} 章`)}</td>
                <td>${r.isGhost ? '<span class="tag light">灵光待审</span>' : r.isCurrent ? '<span class="cmark cmark--seal">正史</span>' : '<span class="cmark cmark--faded">旧约</span>'}</td>
                <td style="white-space:nowrap">
                  ${r.isGhost ? `<button type="button" class="btn xs ink" data-rel-adopt="${r.id}">采用</button> ` : ''}
                  <button type="button" class="btn xs ghost" data-rel-focus-row="${r.sourceId}:${r.id}">图谱聚焦</button>
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    }

    // 计算 1 度 / 2 度同心椭圆节点与边
    const ring1Rels = baseRels.filter((r) => r.sourceId === center.id || r.targetId === center.id);
    const ring1Ids = Array.from(new Set(ring1Rels.map((r) => r.sourceId === center.id ? r.targetId : r.sourceId)));
    const ring1Set = new Set([center.id, ...ring1Ids]);

    const ring2Rels = S.relDepth === 2
      ? baseRels.filter((r) => !ring1Rels.includes(r) && (ring1Set.has(r.sourceId) || ring1Set.has(r.targetId)))
      : [];
    const ring2Ids = Array.from(new Set(ring2Rels.flatMap((r) => [r.sourceId, r.targetId]).filter((id) => !ring1Set.has(id))));

    const visRels = [...ring1Rels, ...ring2Rels];
    const selRel = visRels.find((r) => r.id === S.relSelId) || visRels[0] || D.relationships[0];
    if (selRel) S.relSelId = selRel.id;

    const W = 760, H = 480, cx = W / 2, cy = H / 2;
    const pos = new Map();
    pos.set(center.id, { ...center, x: cx, y: cy, ring: 0 });
    ring1Ids.forEach((id, i) => {
      const a = (Math.PI * 2 * i) / Math.max(1, ring1Ids.length) - Math.PI / 2;
      pos.set(id, { ...lookupEntity(id), x: cx + Math.cos(a) * 185, y: cy + Math.sin(a) * 136, ring: 1 });
    });
    ring2Ids.forEach((id, i) => {
      const a = (Math.PI * 2 * i) / Math.max(1, ring2Ids.length) - Math.PI / 3;
      pos.set(id, { ...lookupEntity(id), x: cx + Math.cos(a) * 315, y: cy + Math.sin(a) * 204, ring: 2 });
    });

    const edgesSvg = visRels.map((r, idx) => {
      const a = pos.get(r.sourceId), b = pos.get(r.targetId);
      if (!a || !b) return '';
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const bend = (idx % 2 === 0 ? 1 : -1) * 18;
      const cpx = mx - (dy / len) * bend;
      const cpy = my + (dx / len) * bend;
      const lx = (a.x + 2 * cpx + b.x) / 4;
      const ly = (a.y + 2 * cpy + b.y) / 4;
      const sw = Math.max(1.4, Math.min(3.6, r.strength / 28));
      const isFar = a.ring === 2 || b.ring === 2;
      const cls = ['rg-e', isFar ? 'far' : '', !r.isCurrent ? 'past' : '', r.isGhost ? 'ghost' : '', selRel?.id === r.id ? 'sel' : ''].filter(Boolean).join(' ');
      return `<g class="${cls}" data-rel-pick="${r.id}" data-src="${r.sourceId}" data-dst="${r.targetId}">
        <path d="M ${a.x} ${a.y} Q ${cpx} ${cpy} ${b.x} ${b.y}" fill="none" stroke="transparent" stroke-width="14" />
        <path class="rg-e__vis" d="M ${a.x} ${a.y} Q ${cpx} ${cpy} ${b.x} ${b.y}" stroke-width="${sw}" />
        <text x="${lx}" y="${ly + 3}">${U.esc(r.type)}</text>
      </g>`;
    }).join('');

    const nodesSvg = Array.from(pos.values()).map((n) => {
      const w = Math.max(76, n.name.length * 15 + 24);
      const h = n.ring === 0 ? 36 : 30;
      const cls = ['rg-n', `t${n.ring}`, n.kind === 'faction' ? 'is-faction' : '', n.kind === 'location' ? 'is-location' : ''].filter(Boolean).join(' ');
      return `<g class="${cls}" data-rel-center="${n.id}" data-nid="${n.id}" transform="translate(${n.x - w / 2}, ${n.y - h / 2})">
        <rect width="${w}" height="${h}" rx="${h / 2}"></rect>
        <text x="${w / 2}" y="${h / 2 + 5}">${U.esc(n.name)}</text>
      </g>`;
    }).join('');

    return `${barHtml}
    <div class="rg-layout">
      <div class="rg-canvas paper">
        <svg id="rgSvg" viewBox="0 0 ${W} ${H}" aria-label="人物与势力关系脉络图">
          <g class="rg-rings">
            <ellipse cx="${cx}" cy="${cy}" rx="185" ry="136" />
            ${S.relDepth === 2 ? `<ellipse cx="${cx}" cy="${cy}" rx="315" ry="204" />` : ''}
          </g>
          ${edgesSvg}
          ${nodesSvg}
        </svg>
        <div class="rg-legend">
          <span><i class="lg-solid"></i> 当前正史金线（粗细＝羁绊强度）</span>
          <span><i class="lg-dash"></i> 已成往事</span>
          <span><i class="lg-ghost"></i> 书灵推演待审</span>
          <span class="grow"></span>
          <span>悬停任意节点或连线自动聚焦隔离 · 点击外环节点切换中心</span>
        </div>
      </div>

      <aside class="rg-side paper">
        ${selRel ? `
          <div class="kicker">关系档案 · 原位直改</div>
          <h3 class="serif" style="font-size:17px;margin:4px 0 8px">${U.esc(lookupEntity(selRel.sourceId).name)} ↔ ${U.esc(lookupEntity(selRel.targetId).name)}</h3>
          <div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap">
            ${selRel.isGhost ? '<span class="tag light">灵光待审线</span>' : '<span class="cmark cmark--seal">正史</span>'}
            <span class="tag gold">${selRel.isCurrent ? '当前存续' : '已成往事'}</span>
          </div>
          <div class="field-row"><div class="field-row__label"><span>关系类型</span></div><input type="text" class="paper-input small" data-rel-f="${selRel.id}:type" value="${U.esc(selRel.type)}"></div>
          <div class="field-row"><div class="field-row__label"><span>称谓 / 概括</span></div><input type="text" class="paper-input small" data-rel-f="${selRel.id}:label" value="${U.esc(selRel.label)}"></div>
          <div class="field-row"><div class="field-row__label"><span>羁绊强度（实时调线宽）：<b>${selRel.strength}</b></span></div><input type="range" min="10" max="100" value="${selRel.strength}" data-rel-str="${selRel.id}" style="width:100%;accent-color:var(--gold)"></div>
          <div class="field-row"><div class="field-row__label"><span>渊源说明</span></div><textarea class="paper-prose is-meta-prose" data-rel-f="${selRel.id}:desc" rows="3">${U.esc(selRel.desc)}</textarea></div>
          <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
            ${selRel.isGhost ? `<button type="button" class="btn sm ink" data-rel-adopt="${selRel.id}">落墨采用此线</button>` : ''}
            <button type="button" class="btn sm ghost" data-rel-jump-ch="${selRel.evidenceCh}">溯源第 ${selRel.evidenceCh} 章 →</button>
          </div>
        ` : '<p class="xs muted">点击左侧任意连线查看与编辑</p>'}
      </aside>
    </div>`;
  }

  /* ---------------- 4. 其余五大世界资产（势力印信 / 世界律令 / 物种谱牒 / 器物签牌 / 风物） ---------------- */
  function renderWorldCategory(cat) {
    const map = {
      factions: { arr: D.factions, nameKey: 'name', glyph: '印', title: '势力印信', band: 'name' },
      rules: { arr: D.worldRules, nameKey: 'title', glyph: '律', title: '世界律令', band: 'law' },
      species: { arr: D.species, nameKey: 'name', glyph: '谱', title: '物种谱牒', band: 'lineage' },
      assets: { arr: D.assets, nameKey: 'name', glyph: '器', title: '器物与能力签牌', band: 'lineage' },
      worldItems: { arr: D.worldItems, nameKey: 'name', glyph: '物', title: '风物考据', band: 'lineage' },
    };
    const cfg = map[cat];
    const q = S.q.trim();
    const list = cfg.arr.filter((x) => !q || String(x[cfg.nameKey] || '').includes(q) || String(x.summary || '').includes(q) || (x.aliases || []).some((a) => a.includes(q)));
    const cur = list.find((x) => x.id === S.selId) || list[0];
    if (cur) S.selId = cur.id;

    const listColHtml = `<aside class="ro-col paper">
      <div style="padding:10px;border-bottom:1px solid var(--line)">
        <input type="text" class="ro-search" id="bibleSearch" value="${U.esc(S.q)}" placeholder="搜索${cfg.title}（共 ${cfg.arr.length} 项）…" style="min-width:0;width:100%">
      </div>
      <div class="ro-count"><span>显示 <b>${list.length}</b> / ${cfg.arr.length} 项（全量零截断）</span></div>
      <div class="ro-scroll">
        ${list.map((x) => `<button type="button" class="ro-row ${x.id === cur?.id ? 'on' : ''}" data-ent-pick="${x.id}">
          <span class="ro-glyph ${x.isHardRule || x.canonStatus === 'confirmed' ? 'core' : ''}">${cfg.glyph}</span>
          <span class="ro-main">
            <span class="ro-name">${hiText(x[cfg.nameKey], q)}</span>
            <span class="ro-meta">${U.esc(x.factionType || x.ruleType || x.kind || (x.summary || '').slice(0, 18))}</span>
          </span>
          <span class="ro-side">
            ${cat === 'rules' && x.isHardRule ? '<span class="tag seal" style="padding:0 5px">铁律</span>' : ''}
            ${renderCanonMark(x.canonStatus)}
          </span>
        </button>`).join('')}
      </div>
    </aside>`;

    if (!cur) return `<div class="ro-layout">${listColHtml}<div class="ro-det paper" style="padding-top:28px"><p class="muted">无匹配条目</p></div></div>`;

    let inner = '';
    if (cat === 'factions') {
      const members = D.characters.filter((c) => (c.faction || '').includes(cur.name));
      inner = `
        <header class="det-h" style="margin-bottom:14px">
          <div class="faction-seal" aria-hidden="true">${U.esc((cur.name || '势力').slice(0, 4))}</div>
          <div style="flex:1;min-width:0">
            <h2 class="serif" contenteditable="true" data-rd-edit="factions:${cur.id}:name">${U.esc(cur.name)}</h2>
            <div class="xs muted" style="margin-top:4px">${U.esc(cur.factionType || '势力')}${(cur.aliases || []).length ? ` · 别称：${cur.aliases.join('、')}` : ''}</div>
          </div>
          <button type="button" class="btn xs light-soft" id="gotoSandBtn">去沙盘联推对立势力 →</button>
        </header>
        <div class="wd-rule-box">
          <div class="wd-callout gold">
            <b>核心理念与立身之本（ideology）</b>
            <div class="rd__body" style="font-size:13.5px" contenteditable="true" data-rd-edit="factions:${cur.id}:ideology">${U.esc(cur.ideology || '点此补充该势力的核心信条…')}</div>
          </div>
          <div class="wd-callout">
            <b>外部死敌与内部裂隙（conflict）</b>
            <div class="rd__body" style="font-size:13.5px" contenteditable="true" data-rd-edit="factions:${cur.id}:conflict">${U.esc(cur.conflict || '点此补充该势力的外部矛盾…')}</div>
          </div>
        </div>
        ${renderRdFieldGroup('factions', cur.id, cur, [{ key: 'summary', label: '势力总述' }])}
        <h4 class="det-g serif"><span>旗下关联人物（从 108 人物库实时索引）</span><span class="xs muted">${members.length} 位</span></h4>
        <div class="rel-g">
          ${members.slice(0, 18).map((m) => `<button type="button" class="rel-chip" data-jump-char="${m.id}"><span>${U.esc(m.name)}</span><em>${U.esc(m.narrativeRole)}</em></button>`).join('') || '<span class="xs muted">暂无隶属人物</span>'}
          ${members.length > 18 ? `<span class="xs muted">等共 ${members.length} 位</span>` : ''}
        </div>`;
    } else if (cat === 'rules') {
      inner = `
        <header class="det-h" style="margin-bottom:14px">
          <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
              ${cur.isHardRule ? '<span class="tag seal">硬铁律 · 严禁无代价破坏</span>' : '<span class="tag">软规则 / 民俗</span>'}
              <span class="xs muted">${U.esc(cur.ruleType || '世界法则')}</span>
            </div>
            <h2 class="serif" contenteditable="true" data-rd-edit="rules:${cur.id}:title">${U.esc(cur.title)}</h2>
          </div>
          <button type="button" class="btn xs light-soft" id="gotoSandBtn">去沙盘推演派生规则 →</button>
        </header>
        <div class="lead" contenteditable="true" data-rd-edit="rules:${cur.id}:summary">${U.esc(cur.summary || '')}</div>
        <div class="wd-rule-box">
          <div class="wd-callout">
            <b>施行代价（cost · 朱砂警戒）</b>
            <div class="rd__body" style="font-size:13.5px" contenteditable="true" data-rd-edit="rules:${cur.id}:cost">${U.esc(cur.cost || '点此补充必须付出的代价…')}</div>
          </div>
          <div class="wd-callout gold">
            <b>违背后果（violation · 金线因果）</b>
            <div class="rd__body" style="font-size:13.5px" contenteditable="true" data-rd-edit="rules:${cur.id}:violationConsequence">${U.esc(cur.violationConsequence || '点此补充违背律令后的反噬…')}</div>
          </div>
        </div>
        ${renderRdFieldGroup('rules', cur.id, cur, [
          { key: 'condition', label: '触发条件' },
          { key: 'effect', label: '必然效果' },
        ])}`;
    } else if (cat === 'assets') {
      inner = `
        <header class="det-h" style="margin-bottom:14px">
          <div class="item-tag">
            <span class="eyelet" aria-hidden="true"></span>
            <span class="tag gold" style="font-size:11px">${U.esc(cur.kind || '器物')}</span>
            <span contenteditable="true" data-rd-edit="assets:${cur.id}:name">${U.esc(cur.name)}</span>
          </div>
          <span class="grow"></span>
          <button type="button" class="btn xs light-soft" id="gotoSandBtn">去沙盘推演器物 →</button>
        </header>
        ${(cur.aliases || []).length ? `<div class="xs muted" style="margin-bottom:10px">M3 别名召回词：<span class="tag gold">${U.esc(cur.aliases.join(' / '))}</span></div>` : ''}
        ${renderRdFieldGroup('assets', cur.id, cur, [{ key: 'summary', label: '形制与异能' }])}`;
    } else {
      inner = `
        <header class="det-h" style="margin-bottom:14px">
          <div class="det-glyph">${cfg.glyph}</div>
          <div style="flex:1;min-width:0">
            <h2 class="serif" contenteditable="true" data-rd-edit="${cat}:${cur.id}:${cfg.nameKey}">${U.esc(cur[cfg.nameKey])}</h2>
          </div>
          <button type="button" class="btn xs light-soft" id="gotoSandBtn">去沙盘推演 →</button>
        </header>
        ${renderRdFieldGroup(cat, cur.id, cur, [{ key: 'summary', label: '设定详述' }])}`;
    }

    const detailHtml = `<article class="ro-det paper" data-spirit-drop="entity" data-spirit-id="${cur.id}" data-spirit-label="${cfg.title} · ${U.esc(cur[cfg.nameKey])}">
      <div class="ent__band ${cfg.band}">
        <span class="glyph">${cfg.glyph}</span>
        <span>${cfg.title}</span>
        ${renderCanonMark(cur.canonStatus)}
        <span class="grow"></span>
        <span class="ink-status" id="bibleInkStatus"><i></i>宣纸直改</span>
      </div>
      ${inner}
    </article>`;

    return `<div class="ro-layout">${listColHtml}${detailHtml}</div>`;
  }

  function render() {
    return `<div class="realm-page" style="max-width:1320px">
      <header class="realm-header">
        <div>
          <h1 class="serif">设定集 · 纸墨名录与世界典籍</h1>
          <div class="realm-sub">忠实保留 v7.2「名帖 / 舆图树 / 竖排方印 / 律令双底线 / 圆孔器物签 / 同心脉络图」全套形制，专为 108 人物与 42 地点大规模检索与直改打磨。</div>
        </div>
        <div class="sub-tabs">
          ${CATS().map(([k, lbl, cnt]) => `<button type="button" class="sub-tab ${S.cat === k ? 'is-on' : ''}" data-bible-cat="${k}">${lbl} <span class="xs" style="opacity:.7">${cnt}</span></button>`).join('')}
        </div>
      </header>
      ${S.cat === 'characters' ? renderCharacterView() : S.cat === 'locations' ? renderLocationView() : S.cat === 'relationships' ? renderRelationshipsView() : renderWorldCategory(S.cat)}
    </div>`;
  }

  function bind(root) {
    U.autoSizeAll(root);
    U.$$('[data-bible-cat]', root).forEach((b) => b.addEventListener('click', () => {
      S.cat = b.dataset.bibleCat;
      S.q = '';
      S.selId = null;
      S.completionGhost = null;
      window.V8_APP.rerender();
    }));

    U.$('#bibleSearch', root)?.addEventListener('input', (e) => {
      S.q = e.target.value;
      const pos = e.target.selectionStart;
      window.V8_APP.rerender();
      const inp = U.$('#bibleSearch');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    });

    // 人物筛选与视图
    U.$('#charFactionSel', root)?.addEventListener('change', (e) => { S.charFaction = e.target.value; window.V8_APP.rerender(); });
    U.$('#charCanonSel', root)?.addEventListener('change', (e) => { S.charCanon = e.target.value; window.V8_APP.rerender(); });
    U.$('#charLifeSel', root)?.addEventListener('change', (e) => { S.charLife = e.target.value; window.V8_APP.rerender(); });
    U.$('#charSortSel', root)?.addEventListener('change', (e) => { S.charSort = e.target.value; window.V8_APP.rerender(); });
    U.$$('[data-cview]', root).forEach((b) => b.addEventListener('click', () => { S.charView = b.dataset.cview; window.V8_APP.rerender(); }));
    U.$$('[data-ctab]', root).forEach((b) => b.addEventListener('click', () => { S.charTab = b.dataset.ctab; window.V8_APP.rerender(); }));
    U.$('#charResetFilter', root)?.addEventListener('click', () => {
      S.q = ''; S.charFaction = 'all'; S.charCanon = 'all'; S.charLife = 'all';
      window.V8_APP.rerender();
    });
    U.$('#charToggleAllTiers', root)?.addEventListener('click', () => {
      const openAll = S.foldedTiers.minor || S.foldedTiers.passer;
      S.foldedTiers = { core: false, major: false, minor: !openAll, passer: !openAll };
      window.V8_APP.rerender();
    });
    U.$$('[data-tier-toggle]', root).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.tierToggle;
      S.foldedTiers[k] = !S.foldedTiers[k];
      window.V8_APP.rerender();
    }));

    U.$$('[data-ent-pick]', root).forEach((el) => el.addEventListener('click', (e) => {
      if (e.target.closest('[data-loc-chev]')) return;
      S.selId = el.dataset.entPick;
      S.completionGhost = null;
      if (S.cat === 'locations') expandAncestors(S.selId);
      window.V8_APP.rerender();
    }));

    // 地点树折叠/筛选
    U.$$('[data-loc-chev]', root).forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = el.dataset.locChev;
      if (S.locExpanded.has(id)) S.locExpanded.delete(id);
      else S.locExpanded.add(id);
      window.V8_APP.rerender();
    }));
    U.$$('[data-loc-chip]', root).forEach((b) => b.addEventListener('click', () => {
      S.locDanger = b.dataset.locChip;
      window.V8_APP.rerender();
    }));
    U.$('#locExpandAllBtn', root)?.addEventListener('click', () => {
      D.locations.forEach((l) => S.locExpanded.add(l.id));
      window.V8_APP.rerender();
    });
    U.$('#locCollapseAllBtn', root)?.addEventListener('click', () => {
      S.locExpanded = new Set(['l_wugang']);
      window.V8_APP.rerender();
    });

    // 长文折叠与 .rd 直改
    U.$$('[data-rd-fold]', root).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.rdFold;
      if (S.unfoldedLongs.has(k)) S.unfoldedLongs.delete(k);
      else S.unfoldedLongs.add(k);
      window.V8_APP.rerender();
    }));
    const poolMap = {
      characters: D.characters, locations: D.locations, factions: D.factions,
      rules: D.worldRules, species: D.species, assets: D.assets, worldItems: D.worldItems,
    };
    U.$$('[data-rd-edit]', root).forEach((el) => el.addEventListener('blur', () => {
      const [scope, id, field] = el.dataset.rdEdit.split(':');
      const item = poolMap[scope]?.find((x) => x.id === id);
      if (item) {
        item[field] = el.innerText.trim();
        U.flashInkStatus(U.$('#bibleInkStatus'), '已落墨');
      }
    }));

    // 人物直改 / 别名 / 正史 / 新增状态 / 跳转
    U.$$('[data-char-f]', root).forEach((el) => {
      const evName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evName, (e) => {
        const [id, k] = el.dataset.charF.split(':');
        const c = D.characters.find((x) => x.id === id);
        if (c) {
          c[k] = e.target.value;
          U.flashInkStatus(U.$('#bibleInkStatus'), '已落墨');
          if (evName === 'change') window.V8_APP.rerender();
        }
      });
    });
    U.$$('[data-char-aliases]', root).forEach((el) => el.addEventListener('input', (e) => {
      const c = D.characters.find((x) => x.id === el.dataset.charAliases);
      if (c) {
        c.aliases = e.target.value.split(/[、,，\s]+/).filter(Boolean);
        U.flashInkStatus(U.$('#bibleInkStatus'), '别名已同步至 M3 召回');
      }
    }));
    U.$$('[data-char-canon]', root).forEach((b) => b.addEventListener('click', () => {
      const c = D.characters.find((x) => x.id === b.dataset.charCanon);
      if (c) {
        c.canonStatus = c.canonStatus === 'confirmed' ? 'draft' : 'confirmed';
        U.toast(c.canonStatus === 'confirmed' ? `「${c.name}」已落朱印确认为正史` : `「${c.name}」已切回草稿态`, c.canonStatus === 'confirmed' ? 'seal' : '');
        window.V8_APP.rerender();
      }
    }));
    U.$('#addCharStateBtn', root)?.addEventListener('click', () => {
      const c = D.characters.find((x) => x.id === S.selId);
      if (!c) return;
      c.states = c.states || [];
      c.states.forEach((s) => { s.current = false; });
      c.states.push({ stage: '新章迁移 · 待补述', ch: '第 4 章', location: '西港沉船暗坞', emotion: '警觉', note: '由作者手记新增的跨章状态迁移节点。', current: true });
      U.toast('已新增一条跨章状态节点');
      window.V8_APP.rerender();
    });
    U.$$('[data-char-goto-rel]', root).forEach((b) => b.addEventListener('click', () => {
      const [cid, rid] = b.dataset.charGotoRel.split(':');
      S.cat = 'relationships'; S.relMode = 'graph'; S.relFocusId = cid; S.relSelId = rid;
      window.V8_APP.rerender();
    }));
    U.$$('[data-jump-char]', root).forEach((b) => b.addEventListener('click', () => {
      openEntity('characters', b.dataset.jumpChar);
      window.V8_APP.rerender();
    }));

    // Track C 补全缺失字段
    U.$('#bibleCompleteBtn', root)?.addEventListener('click', () => {
      const c = D.characters.find((x) => x.id === S.selId);
      if (!c) return;
      S.completionGhost = {
        entId: c.id,
        fields: [
          { key: 'background', label: '出身过往（书灵补全）', text: '三十年前封港之夜侥幸存留的守钟人后裔；去年雾季名字彻底褪尽后，只凭本能守在旧渡口等待能抄回名字的人。' },
          { key: 'personality', label: '性格弱点补写', text: '听见铜钟连响会产生剧烈耳鸣，极力避免直视镜面与水面倒影。' },
        ],
      };
      window.V8_APP.rerender();
    });
    U.$('#cgDropBtn', root)?.addEventListener('click', () => { S.completionGhost = null; window.V8_APP.rerender(); });
    U.$('#cgApplyBtn', root)?.addEventListener('click', () => {
      const c = D.characters.find((x) => x.id === S.completionGhost?.entId);
      if (c) {
        U.$$('[data-cg-idx]', root).forEach((ta) => {
          const f = S.completionGhost.fields[Number(ta.dataset.cgIdx)];
          if (f) c[f.key] = (c[f.key] ? c[f.key] + '\n' : '') + ta.value;
        });
        c.missingFields = [];
        U.toast(`已原位补全「${c.name}」缺失字段`, 'light');
      }
      S.completionGhost = null;
      window.V8_APP.rerender();
    });

    // 通用字段输入
    U.$$('[data-gen-f]', root).forEach((el) => {
      const evName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evName, (e) => {
        const [scope, id, k] = el.dataset.genF.split(':');
        const item = poolMap[scope]?.find((x) => x.id === id);
        if (item) {
          item[k] = e.target.value;
          U.flashInkStatus(U.$('#bibleInkStatus'), '已落墨');
          if (evName === 'change') window.V8_APP.rerender();
        }
      });
    });
    U.$('#gotoSandBtn', root)?.addEventListener('click', () => {
      window.V_BLUEPRINT.openSub('sandtable');
      window.V8_APP.go('blueprint');
    });

    // 关系脉络图谱与台账交互（含 v7.2 悬停聚焦隔离）
    U.$('#relCenterSel', root)?.addEventListener('change', (e) => { S.relFocusId = e.target.value; window.V8_APP.rerender(); });
    U.$$('[data-rdepth]', root).forEach((b) => b.addEventListener('click', () => { S.relDepth = Number(b.dataset.rdepth); window.V8_APP.rerender(); }));
    U.$$('[data-rfilter]', root).forEach((b) => b.addEventListener('click', () => { S.relFilter = b.dataset.rfilter; window.V8_APP.rerender(); }));
    U.$$('[data-rmode]', root).forEach((b) => b.addEventListener('click', () => { S.relMode = b.dataset.rmode; window.V8_APP.rerender(); }));
    U.$('#relSearchInput', root)?.addEventListener('input', (e) => {
      S.relQuery = e.target.value;
      window.V8_APP.rerender();
      const el = U.$('#relSearchInput');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    });
    U.$('#addRelBtn', root)?.addEventListener('click', () => {
      const id = `rel_u_${Date.now()}`;
      D.relationships.unshift({
        id, sourceId: 'c_shenyan', targetId: 'c_anchao_boss', type: '试探交易',
        label: '新记关系（点图谱侧栏直改）', strength: 60, isCurrent: true,
        canonStatus: 'draft', isGhost: false, startsAt: '第 4 章', desc: '待补述双方渊源。', evidenceCh: 4,
      });
      S.relSelId = id;
      U.toast('已新增一条关系记录');
      window.V8_APP.rerender();
    });
    U.$$('[data-rel-focus-row]', root).forEach((b) => b.addEventListener('click', () => {
      const [src, rid] = b.dataset.relFocusRow.split(':');
      S.relFocusId = src; S.relSelId = rid; S.relMode = 'graph';
      window.V8_APP.rerender();
    }));

    const svg = U.$('#rgSvg', root);
    if (svg) {
      const clearHover = () => {
        svg.classList.remove('hovering');
        U.$$('.hi', svg).forEach((x) => x.classList.remove('hi'));
      };
      U.$$('.rg-n', svg).forEach((nEl) => {
        nEl.addEventListener('mouseenter', () => {
          const nid = nEl.dataset.nid;
          svg.classList.add('hovering');
          nEl.classList.add('hi');
          U.$$('.rg-e', svg).forEach((eEl) => {
            if (eEl.dataset.src === nid || eEl.dataset.dst === nid) {
              eEl.classList.add('hi');
              U.$(`.rg-n[data-nid="${eEl.dataset.src}"]`, svg)?.classList.add('hi');
              U.$(`.rg-n[data-nid="${eEl.dataset.dst}"]`, svg)?.classList.add('hi');
            }
          });
        });
        nEl.addEventListener('mouseleave', clearHover);
        nEl.addEventListener('click', () => {
          S.relFocusId = nEl.dataset.relCenter;
          window.V8_APP.rerender();
        });
      });
      U.$$('.rg-e', svg).forEach((eEl) => {
        eEl.addEventListener('mouseenter', () => {
          svg.classList.add('hovering');
          eEl.classList.add('hi');
          U.$(`.rg-n[data-nid="${eEl.dataset.src}"]`, svg)?.classList.add('hi');
          U.$(`.rg-n[data-nid="${eEl.dataset.dst}"]`, svg)?.classList.add('hi');
        });
        eEl.addEventListener('mouseleave', clearHover);
        eEl.addEventListener('click', () => {
          S.relSelId = eEl.dataset.relPick;
          window.V8_APP.rerender();
        });
      });
    }

    U.$$('[data-rel-f]', root).forEach((el) => el.addEventListener('input', (e) => {
      const [id, k] = el.dataset.relF.split(':');
      const r = D.relationships.find((x) => x.id === id);
      if (r) { r[k] = e.target.value; U.autoSizeAll(el.parentElement); }
    }));
    U.$$('[data-rel-str]', root).forEach((el) => el.addEventListener('input', (e) => {
      const r = D.relationships.find((x) => x.id === el.dataset.relStr);
      if (r) { r.strength = Number(e.target.value); window.V8_APP.rerender(); }
    }));
    U.$$('[data-rel-adopt]', root).forEach((b) => b.addEventListener('click', () => {
      const r = D.relationships.find((x) => x.id === b.dataset.relAdopt);
      if (r) { r.isGhost = false; r.canonStatus = 'draft'; U.toast('灵光关系线已落墨采用（草稿态）', 'light'); window.V8_APP.rerender(); }
    }));
    U.$$('[data-rel-jump-ch]', root).forEach((b) => b.addEventListener('click', () => {
      window.V_MANUSCRIPT.openChapter(Number(b.dataset.relJumpCh));
      window.V8_APP.go('manuscript');
    }));
  }

  return { render, bind, openEntity };
})();
