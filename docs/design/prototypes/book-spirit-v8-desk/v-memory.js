/* ==========================================================================
   SPACE 4：记忆册（v8.2 · 忠实恢复 v7.2 开本对页 / 单线泳道无重叠伏笔线 / 三栏金线编年年表
   + 无缝融合 M3 极简 2 表活账本：fact / thread / secret · 只存 knows · pinned 铁律）
   ========================================================================== */
window.V_MEMORY = (() => {
  const D = window.V8_DATA;

  const S = {
    sub: 'spread', // spread | ledger | secrets | entity | chronicle
    ch: 3,
    tocQuery: '',
    tocExpandedVols: { v1: false, v2: false, v3: false },
    ledgerFilter: 'all', // all | pinned | thread | fact | closed
    ledgerQuery: '',
    entityKind: 'character', // character | location | faction
    entityQuery: '',
    entityId: 'c_shenyan',
    chronicleOrder: 'story', // story | chapter
    chronicleEnt: 'all',
    hlThreadId: null,
  };

  function openSub(sub) {
    S.sub = sub;
  }

  function openTab(tab) {
    if (tab === 'threads') { S.sub = 'ledger'; S.ledgerFilter = 'thread'; }
    else if (tab === 'secrets') S.sub = 'secrets';
    else if (tab === 'byEntity' || tab === 'entity') S.sub = 'entity';
    else if (tab === 'chronicle') S.sub = 'chronicle';
    else S.sub = 'spread';
  }

  const OP_LABELS = {
    create: '新增记忆',
    update: '更新事实',
    close: '收束伏笔',
    supersede: '取代旧说',
    conflict: '铁律冲突',
  };

  /* ---------- 1. 单线独占水平泳道伏笔图 SVG（忠实 v7.2 错行排布 · 彻底消除文字重叠） ---------- */
  function renderLanesSvg(threads) {
    const show = threads.slice(0, 12);
    const W = 840;
    const laneH = 40;
    const topPad = 30;
    const H = Math.max(140, topPad + show.length * laneH + 18);
    const maxAxisCh = 12;
    const axisMarks = [1, 2, 3, 4, 6, 12];
    const chX = (ch) => {
      const clamped = Math.max(1, Math.min(maxAxisCh, ch || 1));
      return 64 + ((clamped - 1) / (maxAxisCh - 1)) * (W - 128);
    };

    const guideLines = axisMarks.map((c) => {
      const gx = chX(c);
      const isCur = c === 3;
      return `<line x1="${gx}" y1="12" x2="${gx}" y2="${H - 12}" stroke="${isCur ? 'var(--light)' : 'var(--line)'}" stroke-dasharray="${isCur ? '3 3' : '2 5'}" stroke-width="${isCur ? 1.2 : 1}" />`;
    }).join('');

    const lanes = show.map((t, i) => {
      const y = topPad + i * laneH;
      const startCh = t.originChapterOrder || 1;
      const x0 = chX(startCh);
      const isClosed = t.status === 'closed';
      const isUrgent = !isClosed && ((t.plannedPayoffChapter && t.plannedPayoffChapter <= 5) || t.trustState === 'pinned');
      const stroke = isClosed ? 'var(--jade)' : isUrgent ? 'var(--seal)' : 'var(--gold)';
      const isHl = S.hlThreadId === t.id;
      const op = S.hlThreadId && !isHl ? 0.24 : 1;
      const shortTitle = t.title.length > 22 ? `${t.title.slice(0, 22)}…` : t.title;
      const suffix = isClosed
        ? ' · 已收束'
        : t.plannedPayoffChapter
          ? ` · 拟第${t.plannedPayoffChapter}章收`
          : ' · 仍悬着';

      if (isClosed) {
        const endCh = Math.min(maxAxisCh, Math.max(startCh + 2, t.plannedPayoffChapter || 3));
        const x1 = chX(endCh);
        const mx = (x0 + x1) / 2;
        return `<g class="threads__lane" data-lane-id="${t.id}" style="opacity:${op}">
          <path d="M ${x0} ${y} C ${x0 + 36} ${y - 8}, ${x1 - 36} ${y - 8}, ${x1} ${y}" fill="none" stroke="${stroke}" stroke-width="${isHl ? 2.4 : 1.6}" />
          <circle cx="${x0}" cy="${y}" r="3.2" fill="${stroke}" />
          <circle cx="${x1}" cy="${y}" r="4.5" fill="var(--paper)" stroke="var(--seal)" stroke-width="1.6" />
          <text x="${Math.min(W - 220, Math.max(70, mx))}" y="${y - 10}" text-anchor="middle">${U.esc(shortTitle + suffix)}</text>
        </g>`;
      }

      const targetCh = t.plannedPayoffChapter ? Math.min(maxAxisCh, Math.max(startCh + 2, t.plannedPayoffChapter)) : Math.min(maxAxisCh, startCh + 5);
      const endX = Math.max(x0 + 180, chX(targetCh));
      const clampedEndX = Math.min(W - 36, endX);
      const labelX = Math.min(W - 260, x0 + 14);
      return `<g class="threads__lane" data-lane-id="${t.id}" style="opacity:${op}">
        <path d="M ${x0} ${y} C ${x0 + 90} ${y}, ${clampedEndX - 45} ${y + 2}, ${clampedEndX} ${y + 9}" fill="none" stroke="${stroke}" stroke-width="${isHl ? 2.5 : 1.7}" ${isUrgent ? '' : 'stroke-dasharray="5 4"'} />
        <circle cx="${x0}" cy="${y}" r="3.6" fill="${stroke}" />
        <circle cx="${clampedEndX}" cy="${y + 9}" r="3" fill="var(--paper)" stroke="${stroke}" stroke-width="1.5" />
        <text x="${labelX}" y="${y - 9}" text-anchor="start" style="fill:${isUrgent ? 'var(--seal)' : 'var(--ink)'}">${U.esc(shortTitle + suffix)}</text>
      </g>`;
    }).join('');

    return `<div class="threads paper">
      <div class="threads__h">
        <b class="serif" style="font-size:15px">伏笔线（单线独占水平泳道 · 绝不重叠）</b>
        <span class="xs muted">朱线＝临期催收 · 金虚线＝悬着蓄势 · 青线朱环＝已收束 · 点泳道定位对应条目</span>
        <span class="grow"></span>
        ${S.hlThreadId ? `<button type="button" class="btn xs ghost" id="clearLaneHlBtn">显示全部泳道</button>` : ''}
        <span class="xs muted">共 ${threads.length} 条伏笔（展示前 ${show.length} 条）</span>
      </div>
      <svg class="threads__svg" viewBox="0 0 ${W} ${H}" aria-label="跨章伏笔水平泳道图">
        ${guideLines}
        ${lanes}
      </svg>
      <div class="threads__axis">
        <span>第 1 章</span><span>第 2 章</span><span style="color:var(--light);font-weight:600">第 3 章（当前）</span><span>第 4 章</span><span>第 6 章</span><span>第 12 章+</span>
      </div>
    </div>`;
  }

  /* ---------- 2. 子视图一：按章翻阅（完整恢复 v7.2 三栏开本对页 .spread） ---------- */
  function renderSpread() {
    const chObj = D.chapters.find((c) => c.n === S.ch) || D.chapters[2];
    const tocQ = S.tocQuery.trim();
    const chMems = D.memoryEntries.filter((m) => m.originChapterOrder === S.ch);
    const activeThreads = D.memoryEntries.filter((m) => m.category === 'thread');

    const ops = D.chapter3Wrapup.operations || [];
    const pendingOps = ops.filter((op) => !op.collected && !op.shelved);
    const shelvedOps = ops.filter((op) => op.shelved && !op.collected);

    const tocHtml = D.volumes.map((v) => {
      const chs = D.chapters.filter((c) => c.volumeId === v.id && (!tocQ || c.title.includes(tocQ) || String(c.n) === tocQ));
      if (!chs.length) return '';
      const showAll = Boolean(tocQ) || S.tocExpandedVols[v.id];
      const displayChs = showAll ? chs : chs.slice(0, v.id === 'v1' ? 12 : 5);
      return `<div class="toc-vol">${U.esc(v.title)} <span class="xs muted" style="font-weight:400">(${chs.length}章)</span></div>
        ${displayChs.map((c) => {
          const isCh3Pend = c.n === 3 && pendingOps.length > 0;
          const dotCls = isCh3Pend ? 'light' : c.summaryCanon === 'confirmed' ? 'seal' : c.summary ? 'gold' : '';
          return `<button type="button" class="toc-ch ${c.n === S.ch ? 'on' : ''} ${c.n > 4 ? 'dim' : ''}" data-mmch="${c.n}">
            <span class="toc-dot ${dotCls}"></span>
            <em>${c.n}</em>
            <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(c.title)}</span>
            ${isCh3Pend ? `<span class="tag light" style="padding:0 5px">${pendingOps.length}</span>` : ''}
          </button>`;
        }).join('')}
        ${!tocQ && chs.length > displayChs.length ? `<button type="button" class="btn xs ghost" style="width:100%;justify-content:flex-start;margin:2px 0 4px;color:var(--gold)" data-toc-exp="${v.id}">展开本卷其余 ${chs.length - displayChs.length} 章 ▾</button>` : (!tocQ && S.tocExpandedVols[v.id] ? `<button type="button" class="btn xs ghost" style="width:100%;justify-content:flex-start;margin:2px 0 4px" data-toc-exp="${v.id}">收起本卷列表 ▴</button>` : '')}`;
    }).join('');

    const rightLeafOps = S.ch === 3 ? [...pendingOps, ...shelvedOps] : [];
    const totalCanon = D.memoryEntries.filter((m) => m.status === 'active' && m.trustState !== 'draft').length;
    const totalPending = pendingOps.length;
    const totalOpenThreads = activeThreads.filter((m) => m.status === 'active').length;

    return `<div class="mem-grid">
      <nav class="mem-toc paper" aria-label="记忆册章目">
        <div class="kicker">册目 · 全书 96 章</div>
        <input type="text" class="ro-search" id="memTocSearch" value="${U.esc(S.tocQuery)}" placeholder="搜章号或章名…" style="min-width:0;width:100%;padding:5px 8px;font-size:12px">
        <div class="mem-toc__list">${tocHtml}</div>
      </nav>

      <div style="min-width:0">
        <div class="spread">
          <!-- 左页：已入册正史（左页内折影） -->
          <section class="leaf leaf--l">
            <div class="leaf__h">
              <span class="kicker">已入册 · 第 ${chObj.n} 章正史</span>
              <h3>第 ${chObj.n} 章 · ${U.esc(chObj.title)}</h3>
            </div>

            <div class="mem-block canon">
              <span class="cmark ${chObj.summaryCanon === 'confirmed' ? 'cmark--seal' : chObj.summary ? 'cmark--wet' : 'cmark--faded'} corner-seal">${chObj.summaryCanon === 'confirmed' ? '正史' : chObj.summary ? '草稿' : '未写'}</span>
              <b class="serif">章节摘要 <span class="xs muted">（点字直改）</span></b>
              <p class="serif" contenteditable="true" data-ch-sum="${chObj.n}">${U.esc(chObj.summary || '本章尚未生成定稿摘要，可在执笔长卷章末一键收工汇总。')}</p>
            </div>

            ${chObj.scenes.length ? `<div class="mem-block">
              <b class="serif">场景记忆 <span class="xs muted">${chObj.scenes.filter((s) => s.summaryCanon === 'confirmed').length}/${chObj.scenes.length} 已确认</span></b>
              <ul class="ev">
                ${chObj.scenes.map((sc) => `<li>
                  <span class="src">#${sc.n}</span>
                  <span style="flex:1">${U.esc(sc.summary || sc.title + '（尚无摘要）')}</span>
                  ${sc.summaryCanon === 'confirmed' ? '<span class="cmark cmark--seal">正史</span>' : sc.summary ? '<span class="cmark cmark--wet">稿</span>' : '<span class="cmark cmark--faded">空</span>'}
                </li>`).join('')}
              </ul>
            </div>` : ''}

            <div class="mem-block">
              <b class="serif">本章入册的活账本条目 <span class="xs muted">(${chMems.length} 条)</span></b>
              ${chMems.length ? chMems.map((m) => `<div class="chg">
                <span class="glyph-s">${m.category === 'secret' ? '秘' : m.category === 'thread' ? '伏' : '事'}</span>
                <b class="serif" style="font-size:13px">${U.esc(m.title)}</b>
                ${m.trustState === 'pinned' ? '<span class="tag seal">铁律</span>' : ''}
                ${m.status === 'closed' ? '<span class="tag jade">已收束</span>' : ''}
                ${m.status === 'superseded' ? '<span class="tag amber">已取代</span>' : ''}
                <span class="xs muted" style="width:100%;padding-left:27px">${U.esc(m.content)}</span>
              </div>`).join('') : '<p class="xs muted">本章尚无独立入册的 M3 记忆条目。</p>'}
            </div>
          </section>

          <!-- 中缝：六道金线装订脊 -->
          <div class="gutter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>

          <!-- 右页：页边待收（M3 增量提案 · 收录入册 / 搁置 / 铁律冲突拦截） -->
          <section class="leaf leaf--r">
            <div class="leaf__h">
              <span class="kicker">页边待收 · M3 增量记忆提案</span>
              <span class="xs muted">来自本章收工提炼；落印收录＝写入活账本，触碰 pinned 铁律自动红标拦截</span>
            </div>

            <div class="frags">
              ${rightLeafOps.length ? rightLeafOps.map((op) => {
                const isConflict = op.action === 'conflict' || op.touchesPinned;
                return `<div class="frag ${isConflict ? 'is-conflict' : ''} ${op.shelved ? 'shelved' : ''}">
                  <div class="kind">
                    <span class="tag ${isConflict ? 'seal' : op.highRisk ? 'gold' : 'light'}">${U.esc(OP_LABELS[op.action] || op.action)}</span>
                    <span>${op.category === 'secret' ? '秘密' : op.category === 'thread' ? '伏笔' : '事实'}</span>
                    ${isConflict ? '<span class="cmark cmark--seal">触碰铁律</span>' : ''}
                  </div>
                  <b class="serif" style="font-size:14px">${U.esc(op.title)}</b>
                  <div class="txt">${U.esc(op.content)}</div>
                  <div class="foot">
                    <span class="xs muted">来源：第 ${S.ch} 章正文提炼</span>
                    <span class="grow"></span>
                    <button type="button" class="btn xs ghost" data-frag-shelve="${op.id}">${op.shelved ? '取回' : '搁置'}</button>
                    <button type="button" class="btn xs ${isConflict ? 'seal' : 'ink'}" data-frag-collect="${op.id}">${isConflict ? '确认覆写并收录' : '落印收录'}</button>
                  </div>
                </div>`;
              }).join('') : `<div class="mem-block" style="text-align:center;padding:34px 18px;border-style:dashed">
                <div class="serif" style="font-size:15px;margin-bottom:6px">${S.ch === 3 ? '本章待收碎片已全部落印入册 ✓' : `第 ${S.ch} 章暂无待收碎片`}</div>
                <p class="xs muted">切换到第 3 章可体验书灵从正文提炼出的 M3 增量提案（create / update / close / supersede / 铁律冲突拦截）。</p>
                ${S.ch !== 3 ? `<button type="button" class="btn xs light-soft" style="margin-top:8px" data-mmch="3">回到第 3 章开本</button>` : ''}
              </div>`}
            </div>
          </section>
        </div>

        ${renderLanesSvg(activeThreads)}
      </div>

      <!-- 右侧：书灵最近翻阅上下文快照 + 全书三项记忆统计 -->
      <aside class="mem-side paper">
        <div class="kicker">书灵最近翻阅</div>
        <p class="xs muted" style="margin:0 0 6px">每次生成前的 M3 L1/L2/L3 上下文切片快照（严格按章序防倒灌）。</p>
        <div class="snap"><b class="serif">第 3 章 #2 · 提灯的少女</b><span class="xs muted">L1 接续 + 6 条活记忆 · 铁律保护开</span></div>
        <div class="snap"><b class="serif">第 3 章 #3 · 雾中名册</b><span class="xs muted">命中别名「卖灯老陈」· 屏蔽 2 条秘密</span></div>
        <div class="snap"><b class="serif">沙盘 · 暗潮社联推</b><span class="xs muted">锚定 4 项世界设定</span></div>
        <hr class="gold-rule">
        <div class="kicker">全书活账本统计</div>
        <div class="mem-stats">
          <div><b>${totalCanon}</b><span>正史记忆</span></div>
          <div><b style="color:var(--light)">${totalPending}</b><span>页边待收</span></div>
          <div><b style="color:var(--gold)">${totalOpenThreads}</b><span>悬着伏笔</span></div>
        </div>
        <hr class="gold-rule">
        <button type="button" class="btn sm light-soft" id="goManuscriptFromMem" style="width:100%">回到执笔长卷第 ${S.ch} 章 →</button>
      </aside>
    </div>`;
  }

  /* ---------- 3. 子视图二：伏笔与事实账本（v7.2 .fact-types 计数卡 + .rd 纸面直改） ---------- */
  function renderLedger() {
    const q = S.ledgerQuery.trim();
    const threads = D.memoryEntries.filter((m) => m.category === 'thread');
    const counts = {
      all: D.memoryEntries.filter((m) => m.category !== 'secret').length,
      pinned: D.memoryEntries.filter((m) => m.trustState === 'pinned').length,
      thread: threads.filter((m) => m.status === 'active').length,
      fact: D.memoryEntries.filter((m) => m.category === 'fact' && m.status === 'active').length,
      closed: D.memoryEntries.filter((m) => m.status === 'closed' || m.status === 'superseded').length,
    };

    const list = D.memoryEntries.filter((m) => {
      if (m.category === 'secret' && S.ledgerFilter !== 'pinned') return false;
      if (S.ledgerFilter === 'pinned' && m.trustState !== 'pinned') return false;
      if (S.ledgerFilter === 'thread' && !(m.category === 'thread' && m.status === 'active')) return false;
      if (S.ledgerFilter === 'fact' && !(m.category === 'fact' && m.status === 'active')) return false;
      if (S.ledgerFilter === 'closed' && !(m.status === 'closed' || m.status === 'superseded')) return false;
      if (S.hlThreadId && m.id !== S.hlThreadId) return false;
      if (q && !m.title.includes(q) && !m.content.includes(q) && !(m.about || []).some((a) => a.name.includes(q))) return false;
      return true;
    });

    const tabs = [
      ['all', '全部', counts.all],
      ['pinned', '铁律 pinned', counts.pinned],
      ['thread', '悬着伏笔', counts.thread],
      ['fact', '正史事实', counts.fact],
      ['closed', '已收束/取代', counts.closed],
    ];

    return `
      ${renderLanesSvg(threads)}

      <div class="fact-head" style="margin-top:16px">
        <div class="fact-types">
          ${tabs.map(([k, l, n]) => `<button type="button" class="${S.ledgerFilter === k ? 'on' : ''}" data-lfilter="${k}"><b>${n}</b>${l}</button>`).join('')}
        </div>
        <input type="text" class="ro-search" id="ledgerSearch" value="${U.esc(S.ledgerQuery)}" placeholder="搜标题、内容或关联实体…" style="min-width:220px">
        <span class="grow"></span>
        <button type="button" class="btn sm ink" id="addMemFactBtn">＋ 手记一条活记忆</button>
      </div>

      <div class="paper" style="padding:8px 20px">
        ${list.length ? list.map((m) => `<div class="rd" data-mem-id="${m.id}">
          <div class="rd__label">
            <span>${m.category === 'thread' ? '伏笔' : m.category === 'secret' ? '秘密' : '事实'} · 第 ${m.originChapterOrder} 章</span>
            <span class="rd__count">${m.trustState === 'pinned' ? '朱印铁律' : m.status === 'closed' ? '已收束' : m.status === 'superseded' ? '已被取代' : '正史生效'}</span>
            ${m.plannedPayoffChapter && m.status === 'active' ? `<span class="rd__count" style="color:var(--gold)">拟第 ${m.plannedPayoffChapter} 章收</span>` : ''}
          </div>
          <div class="rd__main">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
              <b class="serif" style="font-size:15px" contenteditable="true" data-mem-title="${m.id}">${U.esc(m.title)}</b>
              ${m.trustState === 'pinned' ? '<span class="cmark cmark--seal">铁律</span>' : ''}
              ${m.category === 'thread' && m.status === 'active' && m.plannedPayoffChapter && m.plannedPayoffChapter <= 5 ? '<span class="tag seal">临期</span>' : ''}
              ${m.status === 'closed' ? '<span class="tag jade">已收束</span>' : ''}
              ${m.status === 'superseded' ? '<span class="tag amber">已取代</span>' : ''}
              ${(m.about || []).map((a) => `<span class="tag" style="font-size:11px">${U.esc(a.name)}</span>`).join('')}
              <span class="grow"></span>
              <button type="button" class="btn xs ghost" data-mem-pin="${m.id}">${m.trustState === 'pinned' ? '取消铁律' : '钉为铁律'}</button>
              <button type="button" class="btn xs ghost" data-mem-close="${m.id}">${m.status === 'closed' ? '重新悬起' : '标记收束'}</button>
              <button type="button" class="btn xs ghost" data-mem-jump="${m.originChapterOrder}">第 ${m.originChapterOrder} 章 →</button>
            </div>
            <div class="rd__body" contenteditable="true" data-mem-body="${m.id}">${U.esc(m.content)}</div>
          </div>
        </div>`).join('') : '<div style="padding:36px;text-align:center" class="muted">当前筛选下暂无记忆条目</div>'}
      </div>`;
  }

  /* ---------- 4. 子视图三：秘密账本（M3 仅存 knows · POV 防泄密护栏） ---------- */
  function renderSecrets() {
    const secrets = D.memoryEntries.filter((m) => m.category === 'secret');
    const coreCast = D.characters.slice(0, 6);
    return `<div class="paper" style="padding:18px 22px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px">
        <div>
          <h3 class="serif" style="font-size:17px">秘密账本与知情人矩阵（M3 防泄密护栏）</h3>
          <p class="xs muted" style="margin:3px 0 0">严格按 M3 架构：只记录「谁知道（knows）」，绝不存 N×M 的不知情关系；写作时若当前场景 POV 不在知情人集合中，书灵简报自动触发红线防剧透拦截。</p>
        </div>
        <button type="button" class="btn sm ink" id="addSecretBtn">＋ 新增一条秘密</button>
      </div>
      <div style="overflow-x:auto">
        <table class="secret-matrix">
          <thead>
            <tr>
              <th style="width:23%">秘密标题与铁律状态</th>
              <th style="width:31%">秘密内容（点击直接修改）</th>
              <th style="width:30%">当前知情人（knows · 点切换）</th>
              <th style="width:16%">读者 & 沈砚 POV</th>
            </tr>
          </thead>
          <tbody>
            ${secrets.map((sec) => {
              const knowsList = sec.knows || [];
              const knowsIds = new Set(knowsList.map((k) => k.id));
              const shenKnows = knowsIds.has('c_shenyan');
              const extraKnows = knowsList.filter((k) => !coreCast.some((c) => c.id === k.id));
              return `<tr>
                <td>
                  <div class="serif" style="font-weight:600;font-size:14px" contenteditable="true" data-mem-title="${sec.id}">${U.esc(sec.title)}</div>
                  <div style="display:flex;gap:5px;margin-top:5px;flex-wrap:wrap">
                    <span class="tag gold">第 ${sec.originChapterOrder} 章</span>
                    ${sec.trustState === 'pinned' ? '<span class="cmark cmark--seal">铁律</span>' : ''}
                  </div>
                </td>
                <td><div class="rd__body" style="font-size:13.5px;line-height:1.75" contenteditable="true" data-mem-body="${sec.id}">${U.esc(sec.content)}</div></td>
                <td>
                  <div>${coreCast.map((c) => {
                    const known = knowsIds.has(c.id);
                    return `<button type="button" class="know-chip ${known ? 'is-known' : ''}" data-sec-know="${sec.id}:${c.id}">${known ? '✓ ' : '＋ '}${U.esc(c.name)}</button>`;
                  }).join('')}${extraKnows.map((k) => `<button type="button" class="know-chip is-known" data-sec-know="${sec.id}:${k.id}">✓ ${U.esc(k.name)}</button>`).join('')}</div>
                  <div class="xs muted" style="margin-top:5px">未勾选者写 POV 时书灵将自动禁写该秘密</div>
                </td>
                <td>
                  <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start">
                    <button type="button" class="btn xs ${sec.readerKnows ? 'ink' : 'ghost'}" data-sec-reader="${sec.id}">
                      ${sec.readerKnows ? '读者已知' : '读者未知'}
                    </button>
                    ${shenKnows
                      ? '<span class="tag jade">沈砚已知 · 可直写</span>'
                      : '<span class="tag seal">⚠ 沈砚不知 · 触发护栏</span>'}
                  </div>
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  /* ---------- 5. 子视图四：按实体查经历（支持全量 108 人物 / 42 地点 / 14 势力即时检索） ---------- */
  function renderEntityView() {
    const q = S.entityQuery.trim();
    const pool = S.entityKind === 'character'
      ? D.characters.map((c) => ({ id: c.id, name: c.name, sub: `${c.narrativeRole} · ${c.faction || ''}`, aliases: c.aliases || [], glyph: c.name[0] }))
      : S.entityKind === 'location'
        ? D.locations.map((l) => ({ id: l.id, name: l.name, sub: `${l.locationType} · 危险:${l.dangerLevel || '中'}`, aliases: l.aliases || [], glyph: '舆' }))
        : D.factions.map((f) => ({ id: f.id, name: f.name, sub: f.factionType, aliases: f.aliases || [], glyph: '印' }));

    const filtered = pool.filter((x) => !q || x.name.includes(q) || x.sub.includes(q) || x.aliases.some((a) => a.includes(q)));
    const cur = pool.find((x) => x.id === S.entityId) || filtered[0] || pool[0];
    if (cur) S.entityId = cur.id;

    const aboutMems = D.memoryEntries.filter((m) => (m.about || []).some((a) => a.id === cur?.id));
    const knowsMems = D.memoryEntries.filter((m) => (m.knows || []).some((k) => k.id === cur?.id));

    return `<div class="ro-layout">
      <aside class="ro-col paper">
        <div style="padding:10px 10px 8px;border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:8px">
          <div class="seg" style="width:100%">
            <button type="button" style="flex:1" class="${S.entityKind === 'character' ? 'on' : ''}" data-ekind="character">人物 (${D.characters.length})</button>
            <button type="button" style="flex:1" class="${S.entityKind === 'location' ? 'on' : ''}" data-ekind="location">地点 (${D.locations.length})</button>
            <button type="button" style="flex:1" class="${S.entityKind === 'faction' ? 'on' : ''}" data-ekind="faction">势力 (${D.factions.length})</button>
          </div>
          <input type="text" class="ro-search" id="memEntSearch" value="${U.esc(S.entityQuery)}" placeholder="全量瞬搜 108 人物（含别名）/ 42 地点 / 14 势力…" style="min-width:0;width:100%">
        </div>
        <div class="ro-count"><span>显示 <b>${filtered.length}</b> / ${pool.length} 项（零截断）</span></div>
        <div class="ro-scroll">
          ${filtered.map((x) => {
            const cnt = D.memoryEntries.filter((m) => (m.about || []).some((a) => a.id === x.id) || (m.knows || []).some((k) => k.id === x.id)).length;
            return `<button type="button" class="ro-row ${x.id === cur?.id ? 'on' : ''}" data-mem-ent="${x.id}">
              <span class="ro-glyph ${cnt ? 'core' : ''}">${U.esc(x.glyph)}</span>
              <span class="ro-main">
                <span class="ro-name">${U.esc(x.name)}</span>
                <span class="ro-meta">${U.esc(x.sub)}</span>
              </span>
              <span class="ro-side">${cnt ? `<span class="tag gold">${cnt} 条</span>` : '<span class="xs muted">0</span>'}</span>
            </button>`;
          }).join('')}
        </div>
      </aside>

      <section class="ro-det paper">
        <div class="ent__band lineage">
          <span class="glyph">忆</span>
          <span>实体经历档案 · MemoryEntityLink 关联视图</span>
          <span class="grow"></span>
          <button type="button" class="btn xs ghost" id="jumpEntBibleBtn">去设定集看完整档案 →</button>
        </div>
        <div class="det-h" style="margin-bottom:14px">
          <div class="det-glyph">${U.esc(cur?.glyph || '记')}</div>
          <div>
            <h2>${U.esc(cur?.name || '')}</h2>
            <div class="xs muted">${U.esc(cur?.sub || '')}${cur?.aliases?.length ? ` · 别名：${cur.aliases.join('、')}` : ''}</div>
          </div>
        </div>

        <h4 class="det-g serif"><span>关于 TA 的正史事实与伏笔（about）</span><span class="xs muted">${aboutMems.length} 条</span></h4>
        ${aboutMems.length ? aboutMems.map((m) => `<div class="rd">
          <div class="rd__label"><span>${m.category === 'thread' ? '伏笔' : m.category === 'secret' ? '秘密' : '事实'}</span><span class="rd__count">第 ${m.originChapterOrder} 章</span></div>
          <div class="rd__main">
            <b class="serif">${U.esc(m.title)}</b>
            <div class="rd__body" contenteditable="true" data-mem-body="${m.id}">${U.esc(m.content)}</div>
          </div>
        </div>`).join('') : '<p class="xs muted" style="padding:12px 0">该实体目前尚未产生入册的活账本记忆。</p>'}

        ${S.entityKind === 'character' ? `
          <h4 class="det-g serif"><span>TA 明确知晓的秘密（knows）</span><span class="xs muted">${knowsMems.length} 条</span></h4>
          ${knowsMems.length ? knowsMems.map((m) => `<div class="rd">
            <div class="rd__label"><span>秘密知情</span><span class="rd__count">第 ${m.originChapterOrder} 章</span></div>
            <div class="rd__main">
              <b class="serif">${U.esc(m.title)}</b>
              <div class="rd__body">${U.esc(m.content)}</div>
            </div>
          </div>`).join('') : '<p class="xs muted" style="padding:12px 0">该人物当前未掌握任何机密（以其为 POV 写作时将受防泄密护栏保护）。</p>'}
        ` : ''}
      </section>
    </div>`;
  }

  /* ---------- 6. 子视图五：编年年表（完整恢复 v7.2 .mm-chr-row 三栏金线时间轴） ---------- */
  function renderChronicle() {
    const isStory = S.chronicleOrder === 'story';
    const filters = ['all', '沈砚', '阿雾', '顾长庚', '裴照', '天机阁'];
    const filtered = D.chronicle.filter((ev) => S.chronicleEnt === 'all' || (ev.entities || []).includes(S.chronicleEnt));
    const groups = isStory
      ? [
          { title: '开篇前史 · 书外大事（可手记微调顺序）', items: filtered.filter((e) => e.era === 'pre').sort((a, b) => a.storyOrder - b.storyOrder) },
          { title: '正文第一卷 · 雾港篇（由章纲、摘要与场景时间签自动汇总）', items: filtered.filter((e) => e.era !== 'pre').sort((a, b) => a.storyOrder - b.storyOrder) },
        ].filter((g) => g.items.length)
      : [
          { title: '按写作章序 · 读者阅读叙事轴（倒叙归回出场章号）', items: filtered.filter((e) => e.chOrder > 0).sort((a, b) => a.chOrder - b.chOrder) },
          { title: '尚未在正文正面揭晓的前史背景', items: filtered.filter((e) => e.chOrder === 0).sort((a, b) => a.storyOrder - b.storyOrder) },
        ].filter((g) => g.items.length);

    return `
      <div class="mm-chr-bar paper">
        <div class="seg">
          <button type="button" class="${isStory ? 'on' : ''}" data-chr-order="story">按故事时间（编年）</button>
          <button type="button" class="${!isStory ? 'on' : ''}" data-chr-order="chapter">按写作章序（叙事）</button>
        </div>
        <div class="lt-chips">
          ${filters.map((f) => `<button type="button" class="${S.chronicleEnt === f ? 'on' : ''}" data-chr-ent="${f}">${f === 'all' ? '全书' : `只看 ${f}`}</button>`).join('')}
        </div>
        <span class="grow"></span>
        <button type="button" class="btn sm ink" id="addChronicleBtn">＋ 记一条前史</button>
      </div>
      <div class="mm-chr-note">
        <span><b>零维护设计：</b>正文事件随写作自动从「章节摘要 / 场景时间签 / 关系转折」汇总；无需自建历法即可核对前史与倒叙先后顺序。</span>
      </div>
      <div class="mm-chr-wrap paper">
        ${groups.map((g) => `<div class="mm-chr-era">
          <div class="mm-chr-era__h"><b>${U.esc(g.title)}</b><span class="xs muted">${g.items.length} 条</span></div>
          ${g.items.map((ev) => `<div class="mm-chr-row ${ev.era === 'pre' && !ev.isFlashback ? 'is-manual' : ''}">
            <div class="mm-chr-time">
              <b>${U.esc(ev.timeLabel)}</b>
              <span>${U.esc(ev.source)}</span>
            </div>
            <div class="mm-chr-spine"><i class="mm-chr-dot"></i></div>
            <article class="mm-chr-card">
              <div class="mm-chr-card__top">
                <h4>${U.esc(ev.title)}</h4>
                ${ev.isFlashback ? '<span class="tag gold">倒叙 / 插叙</span>' : ''}
                <span class="tag ${ev.era === 'pre' ? '' : 'gold'}">${ev.era === 'pre' ? '前史手记' : '正文自动投影'}</span>
              </div>
              <p contenteditable="true" data-chr-sum="${ev.id}">${U.esc(ev.summary)}</p>
              <div class="mm-chr-card__foot">
                ${(ev.entities || []).map((en) => `<button type="button" class="btn xs ghost" data-chr-ent="${U.esc(en)}">${U.esc(en)}</button>`).join('')}
                <span class="grow"></span>
                ${ev.chOrder ? `<button type="button" class="btn xs ghost" data-chr-jump="${ev.chOrder}">回看第 ${ev.chOrder} 章 →</button>` : ''}
              </div>
            </article>
          </div>`).join('')}
        </div>`).join('')}
      </div>`;
  }

  function render() {
    const pendingCnt = (D.chapter3Wrapup.operations || []).filter((op) => !op.collected && !op.shelved).length;
    const threadCnt = D.memoryEntries.filter((m) => m.category === 'thread' && m.status === 'active').length;
    const secretCnt = D.memoryEntries.filter((m) => m.category === 'secret').length;

    return `<div class="realm-page" style="max-width:1320px">
      <header class="realm-header">
        <div>
          <h1 class="serif">记忆册 · 开本正史与 M3 活账本</h1>
          <div class="realm-sub">完整保留 v7.2 对页开本、单线水平泳道伏笔与三栏金线编年年表，同时底层直连 M3 极简 2 表（fact / thread / secret · 仅存 knows 防泄密）。</div>
        </div>
        <div class="seg" role="tablist">
          <button type="button" class="${S.sub === 'spread' ? 'on' : ''}" data-memsub="spread">按章翻阅${pendingCnt ? ` · ${pendingCnt}待收` : ''}</button>
          <button type="button" class="${S.sub === 'ledger' ? 'on' : ''}" data-memsub="ledger">伏笔与事实 (${threadCnt})</button>
          <button type="button" class="${S.sub === 'secrets' ? 'on' : ''}" data-memsub="secrets">秘密账本 (${secretCnt})</button>
          <button type="button" class="${S.sub === 'entity' ? 'on' : ''}" data-memsub="entity">按实体查经历</button>
          <button type="button" class="${S.sub === 'chronicle' ? 'on' : ''}" data-memsub="chronicle">编年年表</button>
        </div>
      </header>
      ${S.sub === 'spread' ? renderSpread() : S.sub === 'ledger' ? renderLedger() : S.sub === 'secrets' ? renderSecrets() : S.sub === 'entity' ? renderEntityView() : renderChronicle()}
    </div>`;
  }

  function bind(root) {
    U.$$('[data-memsub]', root).forEach((b) => b.addEventListener('click', () => {
      S.sub = b.dataset.memsub;
      S.hlThreadId = null;
      window.V8_APP.rerender();
    }));

    // 水平泳道伏笔点击聚焦
    U.$$('[data-lane-id]', root).forEach((g) => g.addEventListener('click', () => {
      const id = g.dataset.laneId;
      S.hlThreadId = S.hlThreadId === id ? null : id;
      if (S.sub === 'spread' && S.hlThreadId) {
        S.sub = 'ledger';
        S.ledgerFilter = 'all';
      }
      window.V8_APP.rerender();
    }));
    U.$('#clearLaneHlBtn', root)?.addEventListener('click', () => { S.hlThreadId = null; window.V8_APP.rerender(); });

    // 开本目录搜索、卷展开与切章
    U.$('#memTocSearch', root)?.addEventListener('input', (e) => {
      S.tocQuery = e.target.value;
      window.V8_APP.rerender();
      const el = U.$('#memTocSearch');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    });
    U.$$('[data-toc-exp]', root).forEach((b) => b.addEventListener('click', () => {
      const vid = b.dataset.tocExp;
      S.tocExpandedVols[vid] = !S.tocExpandedVols[vid];
      window.V8_APP.rerender();
    }));
    U.$$('[data-mmch]', root).forEach((b) => b.addEventListener('click', () => {
      S.ch = Number(b.dataset.mmch);
      window.V8_APP.rerender();
    }));
    U.$('#goManuscriptFromMem', root)?.addEventListener('click', () => {
      window.V_MANUSCRIPT.openChapter(S.ch);
      window.V8_APP.go('manuscript');
    });

    // 页边待收：收录 / 搁置（真正落入 D.memoryEntries）
    U.$$('[data-frag-shelve]', root).forEach((b) => b.addEventListener('click', () => {
      const op = (D.chapter3Wrapup.operations || []).find((x) => x.id === b.dataset.fragShelve);
      if (op) { op.shelved = !op.shelved; window.V8_APP.rerender(); }
    }));
    U.$$('[data-frag-collect]', root).forEach((b) => b.addEventListener('click', () => {
      const op = (D.chapter3Wrapup.operations || []).find((x) => x.id === b.dataset.fragCollect);
      if (!op) return;
      op.collected = true;
      if (op.action === 'close' && op.targetId) {
        const target = D.memoryEntries.find((m) => m.id === op.targetId);
        if (target) target.status = 'closed';
      } else if (op.action === 'supersede' && op.targetId) {
        const target = D.memoryEntries.find((m) => m.id === op.targetId);
        if (target) target.status = 'superseded';
        D.memoryEntries.unshift({
          id: `m_col_${Date.now()}`, category: op.category || 'fact', title: op.title, content: op.content,
          status: 'active', trustState: 'confirmed', originChapterOrder: S.ch, about: op.about || [], keywords: [],
        });
      } else if (op.action === 'update' && op.targetId) {
        const target = D.memoryEntries.find((m) => m.id === op.targetId);
        if (target) target.content = `${target.content} ${op.content}`;
      } else {
        D.memoryEntries.unshift({
          id: `m_col_${Date.now()}`, category: op.category || 'fact', title: op.title, content: op.content,
          status: 'active', trustState: op.touchesPinned ? 'pinned' : 'confirmed',
          originChapterOrder: S.ch, plannedPayoffChapter: op.plannedPayoffChapter,
          about: op.about || [{ type: 'character', id: 'c_shenyan', name: '沈砚' }], keywords: [],
        });
      }
      if ((D.chapter3Wrapup.operations || []).every((x) => x.collected)) D.chapter3Wrapup.applied = true;
      window.V8_APP.updateNavBadges();
      U.toast(`已落印收录「${op.title}」入正史活账本`, 'seal');
      window.V8_APP.rerender();
    }));

    // 伏笔与事实账本筛选、搜索、新增与直改
    U.$$('[data-lfilter]', root).forEach((b) => b.addEventListener('click', () => {
      S.ledgerFilter = b.dataset.lfilter;
      S.hlThreadId = null;
      window.V8_APP.rerender();
    }));
    U.$('#ledgerSearch', root)?.addEventListener('input', (e) => {
      S.ledgerQuery = e.target.value;
      window.V8_APP.rerender();
      const el = U.$('#ledgerSearch');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    });
    U.$('#addMemFactBtn', root)?.addEventListener('click', () => {
      D.memoryEntries.unshift({
        id: `m_u_${Date.now()}`, category: 'fact', title: '新记正史事实（点此直改标题）',
        content: '直接在此输入要让书灵长期铭记的事实或设定约束…',
        status: 'active', trustState: 'confirmed', originChapterOrder: S.ch, about: [], keywords: [],
      });
      S.ledgerFilter = 'all';
      window.V8_APP.updateNavBadges();
      U.toast('已新增一条活记忆，点击纸面文字即可直改');
      window.V8_APP.rerender();
    });
    U.$$('[data-mem-pin]', root).forEach((b) => b.addEventListener('click', () => {
      const m = D.memoryEntries.find((x) => x.id === b.dataset.memPin);
      if (m) {
        m.trustState = m.trustState === 'pinned' ? 'confirmed' : 'pinned';
        U.toast(m.trustState === 'pinned' ? '已置顶为作者铁律（AI 禁覆写）' : '已解除铁律置顶');
        window.V8_APP.rerender();
      }
    }));
    U.$$('[data-mem-close]', root).forEach((b) => b.addEventListener('click', () => {
      const m = D.memoryEntries.find((x) => x.id === b.dataset.memClose);
      if (m) {
        m.status = m.status === 'closed' ? 'active' : 'closed';
        window.V8_APP.updateNavBadges();
        U.toast(m.status === 'closed' ? '已标记收束并退出写作上下文' : '已重新悬起');
        window.V8_APP.rerender();
      }
    }));
    U.$$('[data-mem-jump]', root).forEach((b) => b.addEventListener('click', () => {
      window.V_MANUSCRIPT.openChapter(Number(b.dataset.memJump));
      window.V8_APP.go('manuscript');
    }));
    U.$$('[data-mem-title]', root).forEach((el) => el.addEventListener('blur', () => {
      const m = D.memoryEntries.find((x) => x.id === el.dataset.memTitle);
      if (m) m.title = el.innerText.trim();
    }));
    U.$$('[data-mem-body]', root).forEach((el) => el.addEventListener('blur', () => {
      const m = D.memoryEntries.find((x) => x.id === el.dataset.memBody);
      if (m) m.content = el.innerText.trim();
    }));

    // 秘密账本 knows 矩阵切换
    U.$$('[data-sec-know]', root).forEach((b) => b.addEventListener('click', () => {
      const [secId, charId] = b.dataset.secKnow.split(':');
      const sec = D.memoryEntries.find((x) => x.id === secId);
      const ch = D.characters.find((x) => x.id === charId);
      if (!sec) return;
      sec.knows = sec.knows || [];
      const idx = sec.knows.findIndex((k) => k.id === charId);
      if (idx >= 0) sec.knows.splice(idx, 1);
      else if (ch) sec.knows.push({ type: 'character', id: ch.id, name: ch.name });
      U.toast(`${ch ? ch.name : '知情人'} 已更新为「${idx >= 0 ? '不知情（POV 将防泄密）' : '知情'}」`);
      window.V8_APP.rerender();
    }));
    U.$$('[data-sec-reader]', root).forEach((b) => b.addEventListener('click', () => {
      const sec = D.memoryEntries.find((x) => x.id === b.dataset.secReader);
      if (sec) { sec.readerKnows = !sec.readerKnows; window.V8_APP.rerender(); }
    }));
    U.$('#addSecretBtn', root)?.addEventListener('click', () => {
      D.memoryEntries.unshift({
        id: `m_sec_${Date.now()}`, category: 'secret', title: '新埋暗线秘密（点标题或内容直改）',
        content: '写下只由少数角色知晓的幕后真相；未勾选知情人的 POV 写作将自动防泄密。',
        status: 'active', trustState: 'pinned', originChapterOrder: S.ch, readerKnows: false,
        about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }],
        knows: [{ type: 'character', id: 'c_guchanggeng', name: '顾长庚' }], keywords: [],
      });
      window.V8_APP.updateNavBadges();
      U.toast('已新增一条秘密并启用 POV 防泄密护栏', 'seal');
      window.V8_APP.rerender();
    });

    // 按实体查经历（108 人 / 42 地 / 14 势）
    U.$$('[data-ekind]', root).forEach((b) => b.addEventListener('click', () => {
      S.entityKind = b.dataset.ekind;
      S.entityQuery = '';
      window.V8_APP.rerender();
    }));
    U.$('#memEntSearch', root)?.addEventListener('input', (e) => {
      S.entityQuery = e.target.value;
      window.V8_APP.rerender();
      const el = U.$('#memEntSearch');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    });
    U.$$('[data-mem-ent]', root).forEach((b) => b.addEventListener('click', () => {
      S.entityId = b.dataset.memEnt;
      window.V8_APP.rerender();
    }));
    U.$('#jumpEntBibleBtn', root)?.addEventListener('click', () => {
      const cat = S.entityKind === 'character' ? 'characters' : S.entityKind === 'location' ? 'locations' : 'factions';
      window.V_BIBLE.openEntity(cat, S.entityId);
      window.V8_APP.go('bible');
    });

    // 编年年表交互
    U.$$('[data-chr-order]', root).forEach((b) => b.addEventListener('click', () => {
      S.chronicleOrder = b.dataset.chrOrder;
      window.V8_APP.rerender();
    }));
    U.$$('[data-chr-ent]', root).forEach((b) => b.addEventListener('click', () => {
      const val = b.dataset.chrEnt;
      S.chronicleEnt = S.chronicleEnt === val && val !== 'all' ? 'all' : val;
      window.V8_APP.rerender();
    }));
    U.$$('[data-chr-jump]', root).forEach((b) => b.addEventListener('click', () => {
      window.V_MANUSCRIPT.openChapter(Number(b.dataset.chrJump));
      window.V8_APP.go('manuscript');
    }));
    U.$('#addChronicleBtn', root)?.addEventListener('click', () => {
      D.chronicle.unshift({
        id: `ce_u_${Date.now()}`, era: 'pre', storyOrder: 15, chOrder: 0,
        timeLabel: '十年前 · 雾季', source: '前史手记',
        title: '新记前史节点（点下方内容直改）',
        summary: '补充一条书外关键前史事件，便于后续章节核对时间先后。',
        entities: ['沈砚'],
      });
      U.toast('已记入编年年表（前史手记）');
      window.V8_APP.rerender();
    });
    U.$$('[data-chr-sum]', root).forEach((el) => el.addEventListener('blur', () => {
      const ev = D.chronicle.find((x) => x.id === el.dataset.chrSum);
      if (ev) ev.summary = el.innerText.trim();
    }));
    U.$$('[data-ch-sum]', root).forEach((el) => el.addEventListener('blur', () => {
      const c = D.chapters.find((x) => x.n === Number(el.dataset.chSum));
      if (c) c.summary = el.innerText.trim();
    }));
  }

  return { render, bind, openSub, openTab };
})();
