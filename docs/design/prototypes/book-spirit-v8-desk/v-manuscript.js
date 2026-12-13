/* ==========================================================================
   SPACE 1：执笔长卷（Manuscript Desk）
   - 默认「整章连续长卷」（戏牌计划 & 金线交接缝原地折叠）+ 一键切「单场专注」
   - 零弹卡片纸面直改 + 选区浮条 + 纸面原位灵光流墨（零 980px 黑遮罩弹窗）
   - 右侧常驻书灵伴案：本场记忆简报（M3 L1/L2/L3 别名实时命中 + 单次排除）| 统一 AI 共创指挥台
   - 章末「本章收工单（M3 批处理）」：常规默认勾选，冲突/收束/铁律高亮，一键落印入册
   ========================================================================== */
window.V_MANUSCRIPT = (() => {
  const D = window.V8_DATA;

  const S = {
    chN: 3,                 // 当前章号（默认第 3 章；可切第 1 章测防倒灌，切第 4 章测一站式 AI 拆场起草）
    mode: 'scroll',         // 'scroll' (整章连续长卷) | 'focus' (单场专注)
    focusSceneId: 'sc_3_2', // 当前聚焦场景（同时驱动右侧记忆简报与单场专注）
    treeOpen: true,
    companionOpen: true,
    companionTab: 'brief',  // 'brief' (本场记忆简报) | 'spirit' (统一 AI 共创台)
    treeFilter: 'all',      // 'all' | 'writing' | 'stale' | 'wrapup'
    treeQuery: '',
    openVols: { v1: true, v2: false, v3: false },
    openPlans: { sc_3_2: false },
    openHandoffs: {},
    excludedMemories: new Set(),
    wrapupOpen: true,
    pinnedOverrideConfirm: false,
    // 纸面原位灵光流墨（非弹窗！）
    // { sceneId, kind: 'continue'|'polish'|'draft', status: 'streaming'|'ready', stageIdx, text, origText, showDiff, instruction, timer }
    ghost: null,
    // 灵光拆场景（用于第 4 章空章，原位在长卷里长出 3 张灵光场景槽）
    ghostScenes: null,
    // 伴案速建新人物灵光卡（写文中顺手造人，不离开稿纸）
    quickEntityGhost: null,
    spiritPrompt: '',
    lastSelText: '',
    lastSelSceneId: null,
  };

  function curChapter() { return D.chapters.find((c) => c.n === S.chN) || D.chapters[2]; }
  function curScene(ch = curChapter()) {
    if (!ch.scenes.length) return null;
    return ch.scenes.find((s) => s.id === S.focusSceneId) || ch.scenes[0];
  }
  function wordCount(str) { return String(str || '').replace(/\s+/g, '').length; }
  function chapterWordCount(ch) { return ch.scenes.reduce((sum, s) => sum + wordCount(s.body), 0); }

  /* ---------------- 左侧书脊目录（96 章按卷折叠 + 秒搜） ---------------- */
  function renderTree(ch) {
    const q = S.treeQuery.trim();
    const pass = (c) => {
      if (q && !c.title.includes(q) && String(c.n) !== q) return false;
      if (S.treeFilter === 'writing') return c.status === 'writing' || c.status === 'planned';
      if (S.treeFilter === 'stale') return c.summaryStale || c.scenes.some((s) => s.staleSummary || s.staleHandoff);
      if (S.treeFilter === 'wrapup') return c.hasPendingWrapup || c.reExtractHint;
      return true;
    };

    const volsHtml = D.volumes.map((v) => {
      const list = D.chapters.filter((c) => c.volumeId === v.id && pass(c));
      if (!list.length) return '';
      const isOpen = S.openVols[v.id] || Boolean(q) || S.treeFilter !== 'all';
      const doneCnt = D.chapters.filter((c) => c.volumeId === v.id && c.status === 'done').length;
      return `<div class="vol-group ${isOpen ? 'is-open' : ''}">
        <button type="button" class="vol-group__head" data-vol-toggle="${v.id}">
          <span class="vol-group__chev">▸</span>
          <span class="vol-group__title">${U.esc(v.title)}</span>
          <span class="xs muted">${doneCnt}/${v.to - v.from + 1}</span>
        </button>
        ${isOpen ? list.map((c) => {
          const isCur = c.n === ch.n;
          const hasStale = c.summaryStale || c.scenes.some((s) => s.staleSummary);
          return `<div>
            <button type="button" class="ch-item ${isCur ? 'is-active' : ''}" data-pick-ch="${c.n}">
              <span class="ch-item__n">${c.n}</span>
              <span class="ch-item__t">${U.esc(c.title)}</span>
              <span class="ch-dots" title="${hasStale ? '存在过期摘要(Track B)' : c.hasPendingWrapup ? '待收工入册(M3)' : '章节进度'}">
                <i class="${c.scenes.length ? 'ok' : ''}"></i>
                <i class="${c.summaryCanon === 'confirmed' ? 'canon' : hasStale ? 'stale' : c.summary ? 'ok' : ''}"></i>
                ${c.hasPendingWrapup ? '<i class="light"></i>' : ''}
              </span>
            </button>
            ${isCur && c.scenes.length ? `<div class="ch-scene-sublist">
              ${c.scenes.map((s) => `<button type="button" class="ch-scene-sub ${S.focusSceneId === s.id ? 'is-active' : ''}" data-jump-scene="${s.id}">
                <span>#${s.n}</span><span class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(s.title)}</span>
                ${s.staleSummary ? '<span class="xs" style="color:var(--amber)">过期</span>' : ''}
              </button>`).join('')}
            </div>` : ''}
          </div>`;
        }).join('') : ''}
      </div>`;
    }).join('') || '<p class="small muted" style="padding:12px">无匹配章节</p>';

    return `<aside class="desk-tree" aria-label="全书卷章目录">
      <div class="desk-tree__top">
        <input type="text" class="search-box" id="treeSearchInput" value="${U.esc(S.treeQuery)}" placeholder="搜 96 章（章号或标题）…">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${S.treeFilter === 'all' ? 'is-on' : ''}" data-tree-filter="all">全部 96</button>
          <button type="button" class="filter-pill ${S.treeFilter === 'writing' ? 'is-on' : ''}" data-tree-filter="writing">待写/在写</button>
          <button type="button" class="filter-pill ${S.treeFilter === 'stale' ? 'is-on' : ''}" data-tree-filter="stale">摘要过期</button>
          <button type="button" class="filter-pill ${S.treeFilter === 'wrapup' ? 'is-on' : ''}" data-tree-filter="wrapup">待收工</button>
        </div>
        <div class="xs muted" style="line-height:1.45">
          快捷体验：点 <a href="javascript:void(0)" data-pick-ch="1" style="color:var(--gold)">第1章</a> 测旧章防倒灌 · <a href="javascript:void(0)" data-pick-ch="4" style="color:var(--light)">第4章</a> 测一站式 AI 拆场起草
        </div>
      </div>
      ${volsHtml}
    </aside>`;
  }

  /* ---------------- 纸面原位灵光流墨条（零弹窗核心！） ---------------- */
  function renderGhostInkBand(scene) {
    const g = S.ghost;
    if (!g || g.sceneId !== scene.id) return '';
    const stages = ['整理本场简报（L1/L2/L3）', '校验 POV 秘密护栏', '纸面凝墨流式生成中…', '灵光已落纸 · 可直接点字微调'];
    const kindLabel = g.kind === 'polish' ? '选区灵光润色' : g.kind === 'draft' ? '按计划起草本场正文' : '灵光续写本场';
    return `<div class="ghost-ink-band" id="ghostInkBand">
      <div class="ghost-ink-band__head">
        <span class="ghost-ink-band__badge">${g.status === 'streaming' ? '<i class="stream-dot"></i>' : '✦'} ${kindLabel}</span>
        <span class="ghost-ink-band__stage">${stages[g.stageIdx] || stages[3]}</span>
        <span class="grow"></span>
        ${g.origText ? `<button type="button" class="btn xs ghost" id="ghostDiffToggle">${g.showDiff ? '收起对照' : '对照原文'}</button>` : ''}
        ${g.status === 'streaming' ? '<button type="button" class="btn xs" id="ghostStopBtn">停止凝墨</button>' : '<span class="xs muted">可直接点进紫字微调再落墨</span>'}
      </div>
      ${g.showDiff && g.origText ? `<div class="ghost-ink-band__diff">
        <div class="ghost-ink-band__diff-col"><h5>当前原文</h5><div class="serif small">${U.esc(g.origText)}</div></div>
        <div class="ghost-ink-band__diff-col" style="border-color:color-mix(in srgb,var(--light) 40%,transparent)"><h5 style="color:var(--light)">书灵建议（可直改）</h5><textarea class="ghost-ink-band__editor" id="ghostTextEditor" style="font-size:13.5px;line-height:1.8">${U.esc(g.text)}</textarea></div>
      </div>` : `<textarea class="ghost-ink-band__editor" id="ghostTextEditor" placeholder="书灵正在凝墨…">${U.esc(g.text)}</textarea>`}
      <div class="ghost-ink-band__fb">
        <input type="text" id="ghostFbInput" value="${U.esc(g.instruction || '')}" placeholder="不满意？直接写一句批注原位重拟（如：雾气寒意再重一点、削减对白）…">
        <button type="button" class="btn xs light-soft" id="ghostRewriteBtn" ${g.status === 'streaming' ? 'disabled' : ''}>按批注重拟</button>
      </div>
      <div class="ghost-ink-band__foot">
        <span class="xs muted">遵守草稿铁律：采纳后将落墨写入新版本（不静默覆写已确认正史摘要）</span>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn sm ghost" id="ghostDiscardBtn">光散丢弃</button>
          <button type="button" class="btn sm ink" id="ghostApplyBtn" ${g.status === 'streaming' ? 'disabled' : ''}>落墨采用</button>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 单个场景块（在长卷中无缝衔接，也可切单场专注） ---------------- */
  function renderSceneBlock(ch, s, idx) {
    const pov = M3.charById(s.povId);
    const loc = M3.locById(s.locationId);
    const planOpen = Boolean(S.openPlans[s.id]);
    const handOpen = Boolean(S.openHandoffs[s.id]);
    const isFocused = S.focusSceneId === s.id;
    const planFields = [
      ['goal', '场景目标', true], ['outline', '情节节拍', true],
      ['conflict', '核心冲突', false], ['choice', '主角抉择', false],
      ['consequence', '直接后果', false], ['nextHook', '下场钩子', false],
      ['readerPromise', '读者承诺', false], ['readerPayoff', '前文兑现', false],
    ];

    const handoffSeam = (idx < ch.scenes.length - 1 || ch.n === 3) ? `<div class="handoff-seam" data-scene-click="${s.id}">
      <div class="handoff-seam__head">
        <span class="tag gold">金线交接缝 · #${s.n} 承下</span>
        <span class="small grow" style="color:var(--ink-2)">
          ${U.esc(s.handoff?.nextSceneMust || '尚未填写下一场必交代项（点右侧展开原地直填）')}
        </span>
        ${s.handoff?.promisesOpened ? `<span class="tag light">伏笔：${U.esc(s.handoff.promisesOpened.slice(0, 14))}</span>` : ''}
        <button type="button" class="btn xs ghost" data-toggle-handoff="${s.id}">${handOpen ? '收起交接 ▴' : '展开直改 ▾'}</button>
      </div>
      ${handOpen ? `<div class="handoff-seam__body">
        ${[
          ['nextSceneMust', '下一场必须交代'],
          ['promisesOpened', '开启伏笔'],
          ['actualChanges', '本场实际变化'],
          ['readerKnows', '读者此时已知'],
          ['openQuestions', '悬而未决'],
          ['riskNotes', '连续性风险提示'],
        ].map(([k, lbl]) => `<div class="plan-cell">
          <label>${lbl}</label>
          <textarea class="paper-prose is-meta-prose" data-handoff-field="${s.id}:${k}" rows="1" placeholder="点此原位填写…">${U.esc(s.handoff?.[k] || '')}</textarea>
        </div>`).join('')}
      </div>` : ''}
    </div>` : '';

    return `<section class="scene-block ${isFocused ? 'is-focused-scene' : ''}" id="scene-${s.id}" data-scene-click="${s.id}" data-spirit-drop="scene" data-spirit-id="${s.id}" data-spirit-label="#${s.n} ${U.esc(s.title)}">
      <div class="scene-head">
        <span class="scene-head__num">#${s.n} 场</span>
        <input type="text" class="paper-input scene-head__title" data-scene-title="${s.id}" value="${U.esc(s.title)}" aria-label="场景标题">
        <button type="button" class="meta-pill" data-anchor-trigger data-pick-pov="${s.id}" title="点击原位切换本场 POV 视角人物">POV <strong>${U.esc(pov?.name || '未定')}</strong> ▾</button>
        <button type="button" class="meta-pill" data-anchor-trigger data-pick-loc="${s.id}" title="点击原位切换本场地点">地 <strong>${U.esc(loc?.name || '未定')}</strong> ▾</button>
        <input type="text" class="paper-input xs muted" style="width:128px" data-scene-time="${s.id}" value="${U.esc(s.timeLabel || '')}" placeholder="时间签…">
        <div class="scene-head__right">
          <span class="lamp ${s.plan?.goal ? 'lit' : ''}" title="场景计划"><i></i>计</span>
          <span class="lamp ${s.body ? 'lit' : ''}" title="场景正文"><i></i>文</span>
          <span class="lamp ${s.staleSummary ? 'stale' : s.summaryCanon === 'confirmed' ? 'canon' : s.summary ? 'lit' : ''}" title="${s.staleSummary ? '正文已更新，摘要过期' : '场景摘要'}"><i></i>${s.staleSummary ? '摘过期' : '摘'}</span>
          <span class="lamp ${s.handoffCanon === 'confirmed' ? 'canon' : s.handoff?.nextSceneMust ? 'lit' : ''}" title="场景交接"><i></i>交</span>
          <button type="button" class="btn xs ${planOpen ? 'ink' : 'ghost'}" data-toggle-plan="${s.id}">${planOpen ? '收起戏牌 ▴' : '戏牌计划 ▾'}</button>
        </div>
      </div>

      ${s.staleSummary ? `<div class="notice-strip is-amber" style="margin:0 0 12px;padding:6px 10px">
        <span><b>Track B 过期提醒：</b>#${s.n} 场正文已改动，当前场景摘要仍基于旧版。</span>
        <span class="grow"></span>
        <button type="button" class="btn xs" data-refresh-scene-stale="${s.id}">✦ 一键刷新本场摘要</button>
      </div>` : ''}

      ${planOpen ? `<div class="scene-plan-fold">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <span class="xs muted serif">戏牌计划（全字段点字即改 · 零弹窗）</span>
          <button type="button" class="btn xs light-soft" data-ai-fill-plan="${s.id}">✦ 书灵补全空缺戏牌</button>
        </div>
        <div class="scene-plan-grid">
          ${planFields.map(([k, lbl, wide]) => `<div class="plan-cell ${wide ? 'is-wide' : ''}">
            <label>${lbl}</label>
            <textarea class="paper-prose is-meta-prose" data-plan-field="${s.id}:${k}" rows="1" placeholder="点击直接输入${lbl}…">${U.esc(s.plan?.[k] || '')}</textarea>
          </div>`).join('')}
        </div>
      </div>` : ''}

      <div class="manuscript-editor" contenteditable="true" spellcheck="false"
           data-scene-body="${s.id}"
           data-placeholder="直接落笔写作…（提示：试着输入「青灯老鬼」或「顾师」，看右侧 M3 记忆简报实时别名命中；或选中任意一句唤出灵光润色）">${U.esc(s.body)}</div>

      ${renderGhostInkBand(s)}

      <div class="scene-foot-actions">
        <span class="xs muted">${wordCount(s.body)} 字</span>
        <button type="button" class="btn xs light-soft" data-ai-scene="continue:${s.id}">✦ 灵光续写</button>
        <button type="button" class="btn xs ghost" data-ai-scene="draft:${s.id}">✦ 按戏牌重写本场</button>
        ${S.mode === 'scroll' ? `<button type="button" class="btn xs ghost" data-enter-focus="${s.id}">单场专注</button>` : ''}
      </div>
    </section>
    ${S.mode === 'scroll' ? handoffSeam : ''}`;
  }

  /* ---------------- 本章收工单（M3-4 / M3-5 批处理核心闭环） ---------------- */
  function renderWrapupCard(ch) {
    if (ch.n !== 3) return '';
    const w = D.chapter3Wrapup;
    const checkedCnt = w.operations.filter((o) => o.checked).length;

    if (w.applied) {
      return `<section class="wrapup-card" id="wrapupCard">
        <div class="wrapup-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px">
              <h3 class="serif">第 3 章已落印收工</h3>
              <span class="seal-mark anim-stamp">已入活账本</span>
            </div>
            <p class="small muted" style="margin:4px 0 0">摘要已确认，所选记忆变更已单事务写入「记忆册」（触碰铁律的冲突项已按你的决定保留/处理）。</p>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn sm" data-goto-realm="memory">去记忆册查验 →</button>
            <button type="button" class="btn sm ink" data-pick-ch="4">开启第 4 章（自动带入 L1 接续）→</button>
          </div>
        </div>
      </section>`;
    }

    const opTag = (op) => {
      if (op.action === 'create') return `<span class="tag jade">新增 ${op.category === 'thread' ? '伏笔' : '事实'}</span>`;
      if (op.action === 'update') return '<span class="tag">更新</span>';
      if (op.action === 'close') return '<span class="tag gold">伏笔收束</span>';
      if (op.action === 'supersede') return '<span class="tag amber">取代旧事实</span>';
      return '<span class="tag seal">⚠ 冲突 · 触碰铁律</span>';
    };

    return `<section class="wrapup-card" id="wrapupCard">
      <div class="wrapup-head">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h3 class="serif">本章收工单 · 第 3 章</h3>
            <span class="tag light">M3 半自动提炼 · 6 项提案</span>
            <span class="tag seal">1 项触碰铁律</span>
          </div>
          <p class="small muted" style="margin:4px 0 0">每章只收工 1 次（约 5 秒）：常规新增默认勾选，冲突 / 伏笔收束 / 铁律改动高亮提醒，绝不静默覆写。</p>
        </div>
        <button type="button" class="btn sm ghost" id="wrapupFoldBtn">${S.wrapupOpen ? '暂时收起 ▴' : '展开收工单 ▾'}</button>
      </div>

      ${S.wrapupOpen ? `
        <div class="wrapup-section">
          <h4>一、本章正史摘要（可原地微调，落印后供后续 L2 压缩使用）</h4>
          <textarea class="paper-prose is-meta-prose" id="wrapupSummaryInput" rows="2">${U.esc(w.summaryDraft)}</textarea>
        </div>
        <div class="wrapup-section">
          <h4>二、长期记忆增量提案（单事务批量写入 MemoryEntry / MemoryEntityLink）</h4>
          ${w.operations.map((op) => `
            <label class="proposal-row ${op.touchesPinned ? 'is-danger' : op.highRisk ? 'is-highlight' : ''}">
              <input type="checkbox" data-wrapup-op="${op.id}" ${op.checked ? 'checked' : ''}>
              <div class="proposal-row__body">
                <div class="proposal-row__top">
                  ${opTag(op)}
                  <strong class="serif" style="font-size:13px">${U.esc(op.title)}</strong>
                  ${op.plannedPayoffChapter ? `<span class="xs muted">计划第 ${op.plannedPayoffChapter} 章收束</span>` : ''}
                </div>
                <div class="proposal-row__desc">${U.esc(op.content)}</div>
                ${op.touchesPinned ? `<div class="proposal-row__warn">
                  铁律保护：目标条目「夜钟三响后不可点灯」已被作者钉死（pinned），默认不勾选；仅在显式勾选后才允许追加说明。
                </div>` : ''}
              </div>
            </label>
          `).join('')}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:14px">
          <span class="small muted">已勾选 <b>${checkedCnt}</b> / ${w.operations.length} 项 · 暂不收工也不阻塞继续写第 4 章</span>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn sm ghost" id="wrapupLaterBtn">稍后处理</button>
            <button type="button" class="btn sm ink" id="wrapupCommitBtn">落印收工（写入记忆册）</button>
          </div>
        </div>
      ` : ''}
    </section>`;
  }

  /* ---------------- 空章（第 4 章）灵光拆场景区（一站式 AI 流水线体验） ---------------- */
  function renderEmptyChapterPipeline(ch) {
    if (ch.scenes.length) return '';
    if (S.ghostScenes && S.ghostScenes.chapterN === ch.n) {
      const gs = S.ghostScenes;
      return `<div style="margin-top:18px">
        <div class="notice-strip is-light">
          <span class="tag light">✦ 书灵已按章纲 + 第 3 章尾段 L1 接续拆出 3 场戏</span>
          <span class="small muted">每张戏牌均可直接点字修改，勾选后一键落墨入章，无需弹窗！</span>
          <span class="grow"></span>
          <button type="button" class="btn sm ghost" id="discardGhostScenesBtn">光散</button>
          <button type="button" class="btn sm ink" id="applyGhostScenesBtn">落墨采纳所选场景</button>
        </div>
        ${gs.items.map((item, idx) => `<div class="ghost-scene-slot">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
            <input type="checkbox" data-gs-check="${idx}" ${item.checked ? 'checked' : ''} style="accent-color:var(--light)">
            <span class="scene-head__num">#${idx + 1} 场</span>
            <input type="text" class="paper-input serif" style="font-weight:600;font-size:15px" data-gs-title="${idx}" value="${U.esc(item.title)}">
            <span class="tag">POV · ${U.esc(M3.charById(item.povId)?.name || '沈砚')}</span>
            <span class="tag gold">${U.esc(M3.locById(item.locationId)?.name || '')}</span>
          </div>
          <textarea class="paper-prose is-meta-prose" data-gs-goal="${idx}" rows="2">${U.esc(item.goal)}</textarea>
        </div>`).join('')}
      </div>`;
    }

    return `<div class="notice-strip is-light" style="margin-top:20px;padding:18px 20px;flex-direction:column;align-items:flex-start;gap:10px">
      <div style="display:flex;align-items:center;gap:8px">
        <span class="tag light">第 ${ch.n} 章尚无场景 · 一站式 AI 创作入口</span>
        <span class="small muted">已自动挂载第 ${ch.n - 1} 章尾段原文 + 交接卡（L1 接续）与第 ${ch.n} 章临期伏笔</span>
      </div>
      <div class="serif" style="font-size:14.5px">章纲目标：${U.esc(ch.planGoal)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn light" id="aiSplitChapterBtn">✦ 一步拆解本章场景（原位长出戏牌）</button>
        <button type="button" class="btn" id="manualAddSceneBtn">＋ 手动新建空白场景</button>
      </div>
    </div>`;
  }

  /* ---------------- 右侧常驻书灵伴案（记忆简报 | 统一 AI 指挥台） ---------------- */
  function renderCompanion(ch, scene) {
    const sIdx = scene ? ch.scenes.findIndex((x) => x.id === scene.id) : 0;
    const l1 = M3.getL1Bridge(ch.n, Math.max(0, sIdx));
    const l2 = M3.getL2Digest(ch.n);
    const l3 = M3.retrieveL3(ch.n, scene, scene?.body || '');

    let bodyHtml = '';
    if (S.companionTab === 'brief') {
      const renderMemCard = (m, extraClass = '') => {
        const isEx = S.excludedMemories.has(m.id);
        return `<div class="brief-card ${extraClass} ${m.isLiveAliasHit ? 'is-live-hit' : ''} ${isEx ? 'is-excluded' : ''}">
          <div class="brief-card__top">
            <span class="brief-card__title">${U.esc(m.title)}</span>
            <button type="button" class="brief-card__toggle" data-toggle-exclude="${m.id}" title="仅对本次生成跳过，不修改正史">
              ${isEx ? '恢复注入' : '本次跳过'}
            </button>
          </div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px">
            <span class="tag ${m.isLiveAliasHit ? 'gold' : m.urgent ? 'amber' : m.category === 'secret' && !m.povKnows ? 'seal' : m.trustState === 'pinned' ? '' : 'wet'}">${U.esc(m.reason)}</span>
            <span class="xs muted">第 ${m.originChapterOrder} 章</span>
          </div>
          <div class="xs" style="color:var(--ink-2)">${U.esc(m.content)}</div>
        </div>`;
      };

      bodyHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <span class="xs muted">所见即所喂 · 聚焦 <b>${scene ? `#${scene.n} ${U.esc(scene.title)}` : `第 ${ch.n} 章`}</b></span>
          ${S.excludedMemories.size ? `<button type="button" class="btn xs ghost" id="clearExcludesBtn">恢复 ${S.excludedMemories.size} 项排除</button>` : ''}
        </div>
        ${l3.futureBlockedCount > 0 ? `<div class="notice-strip is-gold" style="margin:0 0 12px;padding:7px 9px;font-size:11.5px">
          <span><b>防倒灌生效：</b>按章序 ≤ 第 ${ch.n} 章切片，已自动隔离后续 <b>${l3.futureBlockedCount}</b> 条未来记忆。</span>
        </div>` : ''}

        <div class="brief-layer">
          <div class="brief-layer__head"><b>L1 贴身接续</b><span class="tag jade">0 审核自动接续</span></div>
          ${l1 ? `<div class="l1-quote">
            <div class="xs" style="color:var(--gold);margin-bottom:4px">${U.esc(l1.sourceLabel)}</div>
            <div>……${U.esc(l1.tailText)}</div>
            ${l1.handoff?.nextSceneMust ? `<div class="xs" style="margin-top:6px;padding-top:5px;border-top:1px dashed var(--line);color:var(--ink)"><b>交接必写：</b>${U.esc(l1.handoff.nextSceneMust)}</div>` : ''}
          </div>` : '<div class="xs muted">全书开篇首场，无前场接续。</div>'}
        </div>

        <div class="brief-layer">
          <div class="brief-layer__head"><b>L3 秘密与防泄密护栏</b><span>${l3.secrets.length} 条</span></div>
          ${l3.secrets.map((m) => renderMemCard(m, m.povKnows ? '' : 'is-secret-guard')).join('') || '<div class="xs muted">本场无敏感秘密边界</div>'}
        </div>

        <div class="brief-layer">
          <div class="brief-layer__head"><b>L3 悬着伏笔（临期优先）</b><span>${l3.threads.length} 条</span></div>
          ${l3.threads.map((m) => renderMemCard(m, m.urgent ? 'is-thread-urgent' : '')).join('') || '<div class="xs muted">本场无临期伏笔</div>'}
        </div>

        <div class="brief-layer">
          <div class="brief-layer__head"><b>L3 铁律与实体记忆（实时别名扫描）</b><span>${l3.facts.length} 条</span></div>
          ${l3.facts.map((m) => renderMemCard(m, m.trustState === 'pinned' ? 'is-pinned' : '')).join('') || '<div class="xs muted">在正文输入人物别名（如“青灯老鬼”）即刻触发</div>'}
        </div>

        <div class="brief-layer">
          <div class="brief-layer__head"><b>L2 近期前情压缩</b><span>${l2.recent.length} 章</span></div>
          ${l2.recent.map((r) => `<div class="brief-card">
            <div class="brief-card__top"><span class="brief-card__title">第 ${r.n} 章 · ${U.esc(r.title)}</span>${r.canon === 'confirmed' ? '<span class="seal-mark">正史</span>' : '<span class="tag wet">草稿</span>'}</div>
            <div class="xs" style="color:var(--ink-2)">${U.esc(r.summary)}</div>
          </div>`).join('') || '<div class="xs muted">开篇第一章暂无前章压缩。</div>'}
        </div>
      `;
    } else {
      // 统一 AI 共创指挥台（一入口覆盖所有动作！）
      bodyHtml = `
        <div class="spirit-desk-box">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <b class="serif" style="font-size:13.5px;color:var(--light)">✦ 书灵统一共创条</b>
            <span class="xs muted">零弹窗 · 原位落纸</span>
          </div>
          <textarea id="spiritCmdText" placeholder="告诉书灵你想推进哪一步（例如：紧接窗外风灯光柱，写沈砚和阿雾从地窖暗门脱身，保持清冷压迫感）…">${U.esc(S.spiritPrompt)}</textarea>
          <div class="quick-intents">
            <button type="button" class="intent-chip" data-quick-ai="continue">✦ 续写当前场景</button>
            <button type="button" class="intent-chip" data-quick-ai="polish">✦ 润色冷峻氛围</button>
            <button type="button" class="intent-chip" data-quick-ai="split">✦ 拆解本章场景</button>
            <button type="button" class="intent-chip" data-quick-ai="newchar">✦ 速建出场新人物</button>
            <button type="button" class="intent-chip" data-quick-ai="wrapup">✦ 跳转本章收工单</button>
          </div>
          <button type="button" class="btn light" style="width:100%;justify-content:center" id="spiritSendBtn">✦ 原位凝墨执行</button>
          <button type="button" class="btn sm ghost" style="width:100%;justify-content:center;margin-top:6px" id="openWideSpiritStageBtn">⤢ 展开 860px 宽幅书灵指挥长案 (Alt+S)</button>
        </div>

        ${S.quickEntityGhost ? `<div class="ghost-ink-band" style="margin:0 0 12px;padding:12px">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
            <span class="tag light">灵光名帖 · 写文中速建</span>
            <span class="xs muted">不离稿纸</span>
          </div>
          <input type="text" class="paper-input serif" id="qeName" style="font-weight:600;font-size:14px;margin-bottom:4px" value="${U.esc(S.quickEntityGhost.name)}">
          <input type="text" class="paper-input xs muted" id="qeRole" style="margin-bottom:6px" value="${U.esc(S.quickEntityGhost.role)}">
          <textarea class="paper-prose is-meta-prose" id="qeSummary" rows="3" style="font-size:12px">${U.esc(S.quickEntityGhost.summary)}</textarea>
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:8px">
            <button type="button" class="btn xs ghost" id="qeDiscardBtn">光散</button>
            <button type="button" class="btn xs ink" id="qeApplyBtn">落墨入设定集</button>
          </div>
        </div>` : ''}

        <div class="brief-layer">
          <div class="brief-layer__head"><b>本次将自动喂给书灵的上下文</b></div>
          <div class="brief-card">
            <div class="xs" style="color:var(--ink-2);line-height:1.7">
              • L1 接续：${l1 ? U.esc(l1.sourceLabel) : '无'}<br>
              • L2 前情：近期 ${l2.recent.length} 章已确认摘要<br>
              • L3 活账本：${l3.facts.length} 事实 · ${l3.threads.length} 伏笔 · ${l3.secrets.length} 秘密护栏
              ${S.excludedMemories.size ? `<span style="color:var(--amber)">（已单次跳过 ${S.excludedMemories.size} 条）</span>` : ''}
            </div>
          </div>
        </div>
      `;
    }

    const mood = S.ghost?.status === 'streaming' ? 'writing' : ch.hasPendingWrapup ? 'draft' : 'idle';
    return `<aside class="desk-companion" aria-label="书灵伴案">
      <div class="companion-tabs">
        <button type="button" class="companion-tab ${S.companionTab === 'brief' ? 'is-on' : ''}" data-comp-tab="brief">本场记忆简报</button>
        <button type="button" class="companion-tab ${S.companionTab === 'spirit' ? 'is-on' : ''}" data-comp-tab="spirit">✦ 书灵共创</button>
      </div>
      <div class="companion-scroll" id="companionScroll">${bodyHtml}</div>
      <div class="companion-foot">
        <span class="spirit-ava" data-mood="${mood}" data-count="${D.chapter3Wrapup.applied ? 0 : 6}">
          <img class="js-spirit-ava" src="${U.resolveAvatarUrl()}" alt="书灵">
        </span>
        <div class="grow" style="min-width:0">
          <div class="serif" style="font-size:12.5px;font-weight:600">${mood === 'writing' ? '书灵正在纸面凝墨…' : '书灵守案待命'}</div>
          <div class="xs muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">选中正文任意一句可唤起原位润色</div>
        </div>
      </div>
    </aside>`;
  }

  /* ---------------- 主渲染 ---------------- */
  function render() {
    const ch = curChapter();
    if (ch.scenes.length && !ch.scenes.some((s) => s.id === S.focusSceneId)) {
      S.focusSceneId = ch.scenes[0].id;
    }
    const scene = curScene(ch);
    const vol = D.volumes.find((v) => v.id === ch.volumeId);
    const visibleScenes = S.mode === 'focus' && scene ? [scene] : ch.scenes;

    // 计算统一管线进度（让每章都知道下一步一键点啥）
    const stepHasScenes = ch.scenes.length > 0;
    const stepHasBody = ch.scenes.some((s) => wordCount(s.body) > 40);
    const stepDoneWrap = ch.n === 3 ? D.chapter3Wrapup.applied : ch.summaryCanon === 'confirmed';

    const html = `<div class="desk-layout ${S.treeOpen ? '' : 'is-tree-hidden'} ${S.companionOpen ? '' : 'is-companion-hidden'}">
      ${renderTree(ch)}

      <div class="desk-paper-wrap">
        <div class="desk-toolbar">
          <button type="button" class="btn sm ghost" id="toggleTreeBtn">${S.treeOpen ? '⇤ 目录' : '⇥ 目录'}</button>
          <div class="seg-switch" role="tablist" aria-label="写作视图模式">
            <button type="button" class="${S.mode === 'scroll' ? 'is-on' : ''}" data-write-mode="scroll">整章连续长卷</button>
            <button type="button" class="${S.mode === 'focus' ? 'is-on' : ''}" data-write-mode="focus">单场专注</button>
          </div>
          ${S.mode === 'focus' && ch.scenes.length ? `<div style="display:flex;gap:4px">
            ${ch.scenes.map((s) => `<button type="button" class="chip-btn ${s.id === scene?.id ? 'is-on' : ''}" data-focus-pick="${s.id}">#${s.n} ${U.esc(s.title)}</button>`).join('')}
          </div>` : ''}
          <span class="grow"></span>
          <span class="ink-status" id="deskInkStatus"><i></i>已落墨 · ${chapterWordCount(ch)} 字</span>
          <button type="button" class="btn sm light-soft" id="topAiContinueBtn">✦ 书灵续写</button>
          <button type="button" class="btn sm ghost" id="toggleCompanionBtn">${S.companionOpen ? '伴案 ⇥' : '⇤ 伴案'}</button>
        </div>

        <article class="chapter-sheet">
          <div class="chapter-sheet__kicker">
            <span>${U.esc(vol?.title || '')}</span>
            <span>·</span>
            <span>第 ${ch.n} 章</span>
            ${ch.currentVersion ? `<button type="button" class="meta-pill" data-anchor-trigger id="verPickBtn">${U.esc(ch.currentVersion)} ▾</button>` : '<span class="tag wet">尚无定稿版本</span>'}
            <button type="button" class="btn xs ghost" data-goto-blueprint-ch="${ch.n}">回蓝图看章纲 →</button>
          </div>

          <input type="text" class="paper-input chapter-sheet__title" id="chTitleInput" value="${U.esc(ch.title)}" aria-label="章节标题">

          <div class="chapter-sheet__meta-row">
            <span class="xs muted">章纲目标：</span>
            <input type="text" class="paper-input small grow" id="chGoalInput" value="${U.esc(ch.planGoal)}" placeholder="点击直接修改本章目标…">
          </div>

          <!-- 统一 AI 管线引导条（全流程一入口） -->
          <div class="pipeline-bar">
            <span class="pipe-step is-done">✓ 章纲已定</span>
            <span class="pipe-arrow">→</span>
            <span class="pipe-step ${stepHasScenes ? 'is-done' : 'is-next'}">${stepHasScenes ? `✓ 已拆 ${ch.scenes.length} 场` : '② 拆解场景'}</span>
            <span class="pipe-arrow">→</span>
            <span class="pipe-step ${stepHasBody ? 'is-done' : stepHasScenes ? 'is-next' : ''}">${stepHasBody ? '✓ 正文执笔中' : '③ 原位起草正文'}</span>
            <span class="pipe-arrow">→</span>
            <span class="pipe-step ${stepDoneWrap ? 'is-done' : stepHasBody ? 'is-next' : ''}">${stepDoneWrap ? '✓ 已落印收工' : '④ 本章收工入册'}</span>
            <span class="grow"></span>
            ${!stepHasScenes ? `<button type="button" class="btn xs light" id="pipeNextSplitBtn">✦ 一键拆解场景</button>`
              : ch.n === 3 && !D.chapter3Wrapup.applied ? `<button type="button" class="btn xs seal" id="pipeJumpWrapupBtn">去收工入册 ↓</button>`
              : `<button type="button" class="btn xs light-soft" id="pipeNextDraftBtn">✦ 续写当前场景</button>`}
          </div>

          ${ch.summaryStale ? `<div class="notice-strip is-amber">
            <span><b>Track B 过期联动：</b>本章已激活新版正文（${U.esc(ch.currentVersion)}），但章节摘要仍停留在旧版本。</span>
            <span class="grow"></span>
            <button type="button" class="btn xs" id="refreshChSummaryBtn">✦ 同步刷新章节摘要</button>
          </div>` : ''}

          ${ch.reExtractHint ? `<div class="notice-strip is-light">
            <span><b>M3 旧章回改提示：</b>第 ${ch.n} 章正文已变更，该章派生有 3 条正史记忆（当前已自动按章序隔离未来记忆防倒灌）。</span>
            <span class="grow"></span>
            <button type="button" class="btn xs light-soft" id="reExtractChBtn">✦ 重新提炼本章记忆</button>
          </div>` : ''}

          ${renderEmptyChapterPipeline(ch)}
          ${visibleScenes.map((s, idx) => renderSceneBlock(ch, s, idx)).join('')}

          ${ch.scenes.length ? `<div style="margin-top:16px;padding-top:12px;border-top:1px dashed var(--line);display:flex;gap:8px;align-items:center">
            <button type="button" class="btn sm ghost" id="addSceneTailBtn">＋ 在章末追加一场</button>
            <span class="xs muted">长卷内直接连续写作，所有修改实时落墨，无需弹出表单卡片</span>
          </div>` : ''}
        </article>

        ${renderWrapupCard(ch)}
      </div>

      ${renderCompanion(ch, scene)}
    </div>`;

    return html;
  }

  /* ---------------- 流式灵光生成模拟（原位生长在纸面，绝不遮屏） ---------------- */
  function startGhostStream(sceneId, kind, instruction = '', origText = '') {
    if (S.ghost?.timer) clearInterval(S.ghost.timer);
    const ch = curChapter();
    const sc = ch.scenes.find((x) => x.id === sceneId) || curScene(ch);
    if (!sc) return;

    const samples = {
      continue: `沈砚没有出声，指尖却稳稳按住册页边角，借着黄铜风灯扫过窗棂前的那半息暗影，一把将桌案上的青皮册合拢塞进袖里。“走暗门。”他压低嗓音，手背因沾了旧盐仓的寒气微微发僵。\n\n阿雾反手提起无芯空灯笼，淡得近乎透明的影子贴着湿冷砖墙一掠而过：“西港的潮快落了，暗潮社的湿墨堂只在退潮两刻钟内开门——你若慢半步，今夜就得留在这里等裴照的人来点名。”`,
      polish: origText
        ? `${origText.slice(0, 18)}……海雾在青石缝间低声起伏，像一砚化不开的陈年冷墨。${instruction ? `（按批注「${instruction}」收紧节奏）` : ''}沈砚垂眸按住发烫的残页，指节微微发白——窗外风灯的光柱正贴着窗纸缓慢移近。`
        : `海雾无声漫过废盐仓石阶，陈年纸墨与咸湿潮气缠在一起。窗外那束黄铜风灯光柱贴着窗纸缓缓扫过，将案头那行正在渗出青雾的“沈砚”二字映得忽明忽暗。`,
      draft: `地窖暗门外的风比城南长街更冷。沈砚刚踏出半步，袖中那半枚焦黑云纹灯牌便贴着肋骨灼了一下，仿佛在替他辨认雾墙深处的旧路。\n\n阿雾提着空灯笼走在三步之外，脚下浅淡的影子几乎融进潮湿的青石板里。“前面就是西港旧栈道，”她偏过头，声音被海风吹得有些发散，“暗潮社的人只认湿墨不认人。待会儿无论账房问什么，别把你的真名说出口。”`,
    };
    const fullText = samples[kind] || samples.continue;

    S.focusSceneId = sc.id;
    S.ghost = {
      sceneId: sc.id,
      kind,
      status: 'streaming',
      stageIdx: 0,
      text: '',
      origText,
      showDiff: Boolean(origText),
      instruction,
      timer: null,
    };
    window.V8_APP.rerender();

    let pos = 0;
    let tick = 0;
    S.ghost.timer = setInterval(() => {
      if (!S.ghost) return;
      tick++;
      if (tick === 2) S.ghost.stageIdx = 1;
      if (tick === 4) S.ghost.stageIdx = 2;
      if (tick >= 4) {
        pos = Math.min(fullText.length, pos + 14);
        S.ghost.text = fullText.slice(0, pos);
        const ta = U.$('#ghostTextEditor');
        if (ta) {
          ta.value = S.ghost.text;
          U.autoSizeAll(ta.parentElement);
        }
        const stageEl = U.$('.ghost-ink-band__stage');
        if (stageEl) stageEl.textContent = '纸面凝墨流式生成中…';
      }
      if (pos >= fullText.length) {
        clearInterval(S.ghost.timer);
        S.ghost.status = 'ready';
        S.ghost.stageIdx = 3;
        window.V8_APP.rerender();
      }
    }, 90);
  }

  function triggerQuickSplitChapter(ch) {
    S.ghostScenes = {
      chapterN: ch.n,
      items: [
        { checked: true, title: '暗门脱身', povId: 'c_shenyan', locationId: 'l_registry', goal: '紧接第3章窗外风灯扫过，沈砚护住残页随阿雾由废盐仓暗门避开夜巡司巡哨，确认灯牌持续发烫。' },
        { checked: true, title: '退潮栈桥', povId: 'c_shenyan', locationId: 'l_westport', goal: '趁退潮两刻钟踏上嵌满失名者铁钉的潮汐桥，阿雾立下规矩：进入湿墨堂绝不可报真名。' },
        { checked: true, title: '湿墨验名', povId: 'c_shenyan', locationId: 'l_westport', goal: '初见暗潮社掌舵人沈娘子；沈娘子一眼认出阿雾手中无芯空灯笼，抛出“潮契不可背”的交换条件。' },
      ],
    };
    U.toast('书灵已按章纲与第 3 章尾段 L1 接续拆出 3 场戏牌', 'light');
    window.V8_APP.rerender();
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind(root) {
    const ch = curChapter();
    U.autoSizeAll(root);
    U.$$('.js-spirit-ava', root).forEach(U.bindAvatarFallback);

    // 目录折叠/搜索/筛选/选章
    U.$('#treeSearchInput', root)?.addEventListener('input', (e) => {
      S.treeQuery = e.target.value;
      window.V8_APP.rerender();
      const inp = U.$('#treeSearchInput');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    U.$$('[data-tree-filter]', root).forEach((b) => b.addEventListener('click', () => {
      S.treeFilter = b.dataset.treeFilter;
      window.V8_APP.rerender();
    }));
    U.$$('[data-vol-toggle]', root).forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.volToggle;
      S.openVols[id] = !S.openVols[id];
      window.V8_APP.rerender();
    }));
    U.$$('[data-pick-ch]', root).forEach((b) => b.addEventListener('click', () => {
      S.chN = Number(b.dataset.pickCh);
      const nextCh = curChapter();
      S.focusSceneId = nextCh.scenes[0]?.id || null;
      S.ghost = null;
      window.V8_APP.rerender();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    U.$$('[data-jump-scene]', root).forEach((b) => b.addEventListener('click', () => {
      S.focusSceneId = b.dataset.jumpScene;
      window.V8_APP.rerender();
      U.$(`#scene-${S.focusSceneId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));

    // 顶栏视图模式 & 面板开关
    U.$('#toggleTreeBtn', root)?.addEventListener('click', () => { S.treeOpen = !S.treeOpen; window.V8_APP.rerender(); });
    U.$('#toggleCompanionBtn', root)?.addEventListener('click', () => { S.companionOpen = !S.companionOpen; window.V8_APP.rerender(); });
    U.$$('[data-write-mode]', root).forEach((b) => b.addEventListener('click', () => {
      S.mode = b.dataset.writeMode;
      window.V8_APP.rerender();
    }));
    U.$$('[data-focus-pick]', root).forEach((b) => b.addEventListener('click', () => {
      S.focusSceneId = b.dataset.focusPick;
      window.V8_APP.rerender();
    }));
    U.$$('[data-enter-focus]', root).forEach((b) => b.addEventListener('click', () => {
      S.focusSceneId = b.dataset.enterFocus;
      S.mode = 'focus';
      window.V8_APP.rerender();
    }));

    // 章节标题与目标直改
    U.$('#chTitleInput', root)?.addEventListener('input', (e) => {
      ch.title = e.target.value;
      U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`);
    });
    U.$('#chGoalInput', root)?.addEventListener('input', (e) => {
      ch.planGoal = e.target.value;
      U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`);
    });

    // 版本切换锚定浮卡
    U.$('#verPickBtn', root)?.addEventListener('click', (e) => {
      const html = `<div class="xs muted" style="padding:4px 8px">章节正文版本（切换不自动改写正史）</div>` +
        ch.versions.map((v) => `<button type="button" class="anchor-opt ${v.active ? 'is-on' : ''}" data-set-ver="${v.id}">
          <span>${U.esc(v.label)}</span><span class="xs muted">${v.wordCount}字</span>
        </button>`).join('');
      U.openAnchorPop(e.currentTarget, html, (pop) => {
        U.$$('[data-set-ver]', pop).forEach((btn) => btn.addEventListener('click', () => {
          ch.versions.forEach((v) => { v.active = v.id === btn.dataset.setVer; });
          const chosen = ch.versions.find((v) => v.active);
          ch.currentVersion = chosen ? chosen.label.split(' ')[0] : ch.currentVersion;
          U.closeAnchorPop();
          U.toast(`已切换当前正文版本为 ${chosen.label}`);
          window.V8_APP.rerender();
        }));
      });
    });

    // 跳蓝图看章纲
    U.$$('[data-goto-blueprint-ch]', root).forEach((b) => b.addEventListener('click', () => {
      window.V_BLUEPRINT.openSub('outline');
      window.V8_APP.go('blueprint');
    }));
    U.$$('[data-goto-realm]', root).forEach((b) => b.addEventListener('click', () => {
      window.V8_APP.go(b.dataset.gotoRealm);
    }));

    // 场景点击切换右侧记忆简报焦点（不重渲染正文导致失焦）
    U.$$('[data-scene-click]', root).forEach((sec) => sec.addEventListener('mousedown', () => {
      const sid = sec.dataset.sceneClick;
      if (sid && S.focusSceneId !== sid) {
        S.focusSceneId = sid;
        // 仅局部刷新右侧伴案简报，绝不打断光标输入！
        refreshCompanionOnly();
      }
    }));

    // 场景标题 / 时间签 / 戏牌计划 / 交接缝 原位直改
    U.$$('[data-scene-title]', root).forEach((inp) => inp.addEventListener('input', (e) => {
      const s = ch.scenes.find((x) => x.id === inp.dataset.sceneTitle);
      if (s) { s.title = e.target.value; U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`); }
    }));
    U.$$('[data-scene-time]', root).forEach((inp) => inp.addEventListener('input', (e) => {
      const s = ch.scenes.find((x) => x.id === inp.dataset.sceneTime);
      if (s) { s.timeLabel = e.target.value; U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`); }
    }));
    U.$$('[data-plan-field]', root).forEach((ta) => ta.addEventListener('input', (e) => {
      const [sid, key] = ta.dataset.planField.split(':');
      const s = ch.scenes.find((x) => x.id === sid);
      if (s) {
        s.plan[key] = e.target.value;
        U.autoSizeAll(ta.parentElement);
        U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`);
      }
    }));
    U.$$('[data-handoff-field]', root).forEach((ta) => ta.addEventListener('input', (e) => {
      const [sid, key] = ta.dataset.handoffField.split(':');
      const s = ch.scenes.find((x) => x.id === sid);
      if (s) {
        s.handoff[key] = e.target.value;
        U.autoSizeAll(ta.parentElement);
        U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`);
      }
    }));

    // POV / 地点胶囊原位切换（轻量锚定浮卡）
    U.$$('[data-pick-pov]', root).forEach((btn) => btn.addEventListener('click', (e) => {
      const s = ch.scenes.find((x) => x.id === btn.dataset.pickPov);
      if (!s) return;
      const html = `<div class="xs muted" style="padding:4px 8px">选择本场 POV 视角（联动 M3 秘密护栏）</div>` +
        D.characters.slice(0, 6).map((c) => `<button type="button" class="anchor-opt ${s.povId === c.id ? 'is-on' : ''}" data-set-pov="${c.id}">
          <span>${U.esc(c.name)}</span><span class="xs muted">${U.esc(c.narrativeRole.split('·')[0])}</span>
        </button>`).join('');
      U.openAnchorPop(e.currentTarget, html, (pop) => {
        U.$$('[data-set-pov]', pop).forEach((o) => o.addEventListener('click', () => {
          s.povId = o.dataset.setPov;
          S.focusSceneId = s.id;
          U.closeAnchorPop();
          U.toast(`POV 已切换为 ${M3.charById(s.povId)?.name}，右侧秘密护栏已同步刷新`);
          window.V8_APP.rerender();
        }));
      });
    }));

    U.$$('[data-pick-loc]', root).forEach((btn) => btn.addEventListener('click', (e) => {
      const s = ch.scenes.find((x) => x.id === btn.dataset.pickLoc);
      if (!s) return;
      const html = `<div class="xs muted" style="padding:4px 8px">选择本场发生地点</div>` +
        D.locations.slice(0, 8).map((l) => `<button type="button" class="anchor-opt ${s.locationId === l.id ? 'is-on' : ''}" data-set-loc="${l.id}">
          <span>${U.esc(l.name)}</span><span class="xs muted">${U.esc(l.locationType.split('·')[0])}</span>
        </button>`).join('');
      U.openAnchorPop(e.currentTarget, html, (pop) => {
        U.$$('[data-set-loc]', pop).forEach((o) => o.addEventListener('click', () => {
          s.locationId = o.dataset.setLoc;
          U.closeAnchorPop();
          window.V8_APP.rerender();
        }));
      });
    }));

    // 戏牌计划 / 交接缝 原位折叠切换
    U.$$('[data-toggle-plan]', root).forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.togglePlan;
      S.openPlans[id] = !S.openPlans[id];
      window.V8_APP.rerender();
    }));
    U.$$('[data-toggle-handoff]', root).forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.toggleHandoff;
      S.openHandoffs[id] = !S.openHandoffs[id];
      window.V8_APP.rerender();
    }));

    // 正文纸面直改（实时扫描别名触发右侧 M3 简报 + 旧章回改提示）
    let aliasDebounce = null;
    U.$$('[data-scene-body]', root).forEach((ed) => {
      ed.addEventListener('input', () => {
        const sid = ed.dataset.sceneBody;
        const s = ch.scenes.find((x) => x.id === sid);
        if (!s) return;
        s.body = ed.innerText;
        U.flashInkStatus(U.$('#deskInkStatus'), `已落墨 · ${chapterWordCount(ch)} 字`);
        // 若在已完结旧章（如第 1/2 章）改正文，点亮 M3 旧章回改温和提示
        if (ch.n <= 2 && !ch.reExtractHint) {
          ch.reExtractHint = true;
          U.toast(`第 ${ch.n} 章正文已变更，顶栏已提示可复核派生记忆`);
          refreshReExtractNotice(ch);
        }
        clearTimeout(aliasDebounce);
        aliasDebounce = setTimeout(() => {
          S.focusSceneId = sid;
          refreshCompanionOnly();
        }, 280);
      });

      // 选区呼出轻浮条
      ed.addEventListener('mouseup', () => handleSelection(ed.dataset.sceneBody));
      ed.addEventListener('keyup', () => handleSelection(ed.dataset.sceneBody));
    });

    // Track B 过期摘要一键刷新
    U.$$('[data-refresh-scene-stale]', root).forEach((b) => b.addEventListener('click', () => {
      const s = ch.scenes.find((x) => x.id === b.dataset.refreshSceneStale);
      if (!s) return;
      s.staleSummary = false;
      s.summary = `（已同步最新正文）${s.summary || '失名少女阿雾拾起空灯笼与沈砚约定夜探旧名册库。'}`;
      U.toast(`#${s.n} 场摘要已同步刷新（保持草稿态，需显式落印）`, 'light');
      window.V8_APP.rerender();
    }));
    U.$('#refreshChSummaryBtn', root)?.addEventListener('click', () => {
      ch.summaryStale = false;
      U.toast('章节摘要已对齐至 v3 正文（草稿态，可在章末收工单一同落印）', 'light');
      window.V8_APP.rerender();
    });
    U.$('#reExtractChBtn', root)?.addEventListener('click', () => {
      ch.reExtractHint = false;
      U.toast(`已发起第 ${ch.n} 章增量记忆重提炼（不会覆盖已钉死铁律）`, 'light');
      window.V8_APP.rerender();
    });

    // AI 原位动作入口
    U.$('#topAiContinueBtn', root)?.addEventListener('click', () => {
      const sc = curScene(ch);
      if (sc) startGhostStream(sc.id, 'continue');
      else triggerQuickSplitChapter(ch);
    });
    U.$('#pipeNextDraftBtn', root)?.addEventListener('click', () => {
      const sc = curScene(ch);
      if (sc) startGhostStream(sc.id, 'continue');
    });
    U.$('#pipeNextSplitBtn', root)?.addEventListener('click', () => triggerQuickSplitChapter(ch));
    U.$('#aiSplitChapterBtn', root)?.addEventListener('click', () => triggerQuickSplitChapter(ch));
    U.$('#pipeJumpWrapupBtn', root)?.addEventListener('click', () => {
      S.wrapupOpen = true;
      window.V8_APP.rerender();
      U.$('#wrapupCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    U.$$('[data-ai-scene]', root).forEach((b) => b.addEventListener('click', () => {
      const [kind, sid] = b.dataset.aiScene.split(':');
      startGhostStream(sid, kind);
    }));
    U.$$('[data-ai-fill-plan]', root).forEach((b) => b.addEventListener('click', () => {
      const s = ch.scenes.find((x) => x.id === b.dataset.aiFillPlan);
      if (!s) return;
      if (!s.plan.readerPayoff) s.plan.readerPayoff = '回收第 1 章「卖灯铺失名」伏笔，令读者确信规则真实不可违。';
      if (!s.plan.consequence) s.plan.consequence = '人物间形成带条件制约的脆弱同盟。';
      U.toast(`已由书灵原位补全 #${s.n} 场空缺戏牌字段`, 'light');
      window.V8_APP.rerender();
    }));

    // 灵光流墨条内交互
    U.$('#ghostTextEditor', root)?.addEventListener('input', (e) => {
      if (S.ghost) S.ghost.text = e.target.value;
      U.autoSizeAll(e.target.parentElement);
    });
    U.$('#ghostDiffToggle', root)?.addEventListener('click', () => {
      if (S.ghost) { S.ghost.showDiff = !S.ghost.showDiff; window.V8_APP.rerender(); }
    });
    U.$('#ghostStopBtn', root)?.addEventListener('click', () => {
      if (S.ghost?.timer) clearInterval(S.ghost.timer);
      if (S.ghost) { S.ghost.status = 'ready'; S.ghost.stageIdx = 3; window.V8_APP.rerender(); }
    });
    U.$('#ghostRewriteBtn', root)?.addEventListener('click', () => {
      const fb = U.$('#ghostFbInput', root)?.value.trim() || '氛围更冷峻克制';
      if (S.ghost) startGhostStream(S.ghost.sceneId, S.ghost.kind, fb, S.ghost.origText);
    });
    U.$('#ghostDiscardBtn', root)?.addEventListener('click', () => {
      const band = U.$('#ghostInkBand', root);
      if (band) band.classList.add('anim-dissipate');
      setTimeout(() => { S.ghost = null; window.V8_APP.rerender(); U.toast('灵光已散，正文原封未动'); }, 300);
    });
    U.$('#ghostApplyBtn', root)?.addEventListener('click', () => {
      if (!S.ghost) return;
      const sc = ch.scenes.find((x) => x.id === S.ghost.sceneId);
      if (sc) {
        if (S.ghost.kind === 'draft') sc.body = S.ghost.text;
        else if (S.ghost.kind === 'polish' && S.ghost.origText && sc.body.includes(S.ghost.origText)) {
          sc.body = sc.body.replace(S.ghost.origText, S.ghost.text);
        } else {
          sc.body = (sc.body ? sc.body.trimEnd() + '\n\n' : '') + S.ghost.text;
        }
        sc.staleSummary = Boolean(sc.summary); // 真实模拟 Track B：改了正文后摘要变过期
      }
      const appliedSid = S.ghost.sceneId;
      S.ghost = null;
      window.V8_APP.rerender();
      const ed = U.$(`[data-scene-body="${appliedSid}"]`);
      if (ed) ed.classList.add('anim-settle');
      U.toast('已落墨入卷（写入新版场景正文）', 'light');
    });

    // 空章拆场景采纳/丢弃
    U.$$('[data-gs-check]', root).forEach((cb) => cb.addEventListener('change', () => {
      if (S.ghostScenes) S.ghostScenes.items[Number(cb.dataset.gsCheck)].checked = cb.checked;
    }));
    U.$$('[data-gs-title]', root).forEach((inp) => inp.addEventListener('input', () => {
      if (S.ghostScenes) S.ghostScenes.items[Number(inp.dataset.gsTitle)].title = inp.value;
    }));
    U.$$('[data-gs-goal]', root).forEach((ta) => ta.addEventListener('input', () => {
      if (S.ghostScenes) S.ghostScenes.items[Number(ta.dataset.gsGoal)].goal = ta.value;
    }));
    U.$('#discardGhostScenesBtn', root)?.addEventListener('click', () => { S.ghostScenes = null; window.V8_APP.rerender(); });
    U.$('#applyGhostScenesBtn', root)?.addEventListener('click', () => {
      if (!S.ghostScenes) return;
      const picked = S.ghostScenes.items.filter((x) => x.checked);
      picked.forEach((it, idx) => {
        ch.scenes.push({
          id: `sc_${ch.n}_${idx + 1}`, n: idx + 1, title: it.title, povId: it.povId, locationId: it.locationId, timeLabel: `第 ${ch.n} 章`,
          plan: { goal: it.goal, outline: it.goal, conflict: '', choice: '', consequence: '', readerPromise: '', readerPayoff: '', nextHook: '' },
          body: '', summary: '', summaryCanon: null,
          handoff: { readerKnows: '', actualChanges: '', openQuestions: '', promisesOpened: '', promisesClosed: '', nextSceneMust: '', riskNotes: '' },
          handoffCanon: null, staleSummary: false, staleHandoff: false,
        });
      });
      ch.sceneCount = ch.scenes.length;
      S.focusSceneId = ch.scenes[0]?.id || null;
      S.ghostScenes = null;
      window.V8_APP.rerender();
      U.toast(`已落墨采纳 ${picked.length} 场戏！点「✦ 续写当前场景」即可自动带入第 3 章尾段起草正文`, 'light');
    });

    // 手动追加场景
    const addBlankScene = () => {
      const n = ch.scenes.length + 1;
      const ns = {
        id: `sc_${ch.n}_${Date.now()}`, n, title: `新场景 #${n}`, povId: 'c_shenyan', locationId: 'l_wugang', timeLabel: '',
        plan: { goal: '', outline: '', conflict: '', choice: '', consequence: '', readerPromise: '', readerPayoff: '', nextHook: '' },
        body: '', summary: '', summaryCanon: null,
        handoff: { readerKnows: '', actualChanges: '', openQuestions: '', promisesOpened: '', promisesClosed: '', nextSceneMust: '', riskNotes: '' },
        handoffCanon: null, staleSummary: false, staleHandoff: false,
      };
      ch.scenes.push(ns);
      S.focusSceneId = ns.id;
      S.openPlans[ns.id] = true;
      window.V8_APP.rerender();
    };
    U.$('#manualAddSceneBtn', root)?.addEventListener('click', addBlankScene);
    U.$('#addSceneTailBtn', root)?.addEventListener('click', addBlankScene);

    // 本章收工单（M3）
    U.$('#wrapupFoldBtn', root)?.addEventListener('click', () => { S.wrapupOpen = !S.wrapupOpen; window.V8_APP.rerender(); });
    U.$('#wrapupLaterBtn', root)?.addEventListener('click', () => { S.wrapupOpen = false; window.V8_APP.rerender(); U.toast('已暂存收工单，不阻塞继续写作'); });
    U.$('#wrapupSummaryInput', root)?.addEventListener('input', (e) => { D.chapter3Wrapup.summaryDraft = e.target.value; });
    U.$$('[data-wrapup-op]', root).forEach((cb) => cb.addEventListener('change', () => {
      const op = D.chapter3Wrapup.operations.find((x) => x.id === cb.dataset.wrapupOp);
      if (op) op.checked = cb.checked;
      window.V8_APP.rerender();
    }));
    U.$('#wrapupCommitBtn', root)?.addEventListener('click', () => {
      const w = D.chapter3Wrapup;
      let appliedOps = 0;
      w.operations.filter((o) => o.checked).forEach((op) => {
        appliedOps++;
        if (op.action === 'create') {
          D.memoryEntries.unshift({
            id: `m_new_${Date.now()}_${appliedOps}`, category: op.category, title: op.title, content: op.content,
            status: 'active', trustState: 'confirmed', originChapterOrder: 3, plannedPayoffChapter: op.plannedPayoffChapter,
            about: op.about || [], keywords: [],
          });
        } else if (op.action === 'close' && op.targetId) {
          const target = D.memoryEntries.find((m) => m.id === op.targetId);
          if (target) target.status = 'closed';
        } else if (op.action === 'supersede' && op.targetId) {
          const old = D.memoryEntries.find((m) => m.id === op.targetId);
          if (old) old.status = 'superseded';
          D.memoryEntries.unshift({
            id: `m_sup_${Date.now()}`, category: 'fact', title: op.title.replace('取代旧判断 · ', ''), content: op.content,
            status: 'active', trustState: 'confirmed', originChapterOrder: 3, about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }], keywords: ['沈砚'],
          });
        } else if (op.action === 'update' && op.targetId) {
          const t = D.memoryEntries.find((m) => m.id === op.targetId);
          if (t) t.content += ' ' + op.content;
        }
      });
      ch.summary = w.summaryDraft;
      ch.summaryCanon = 'confirmed';
      ch.summaryStale = false;
      ch.hasPendingWrapup = false;
      w.applied = true;
      window.V8_APP.updateNavBadges();
      window.V8_APP.rerender();
      U.toast(`第 3 章已落印收工！${appliedOps} 项记忆变更已事务写入「记忆册」`, 'seal');
    });

    bindCompanion(root);
  }

  function bindCompanion(root) {
    const ch = curChapter();
    U.$$('[data-comp-tab]', root).forEach((b) => b.addEventListener('click', () => {
      S.companionTab = b.dataset.compTab;
      window.V8_APP.rerender();
    }));
    U.$$('[data-toggle-exclude]', root).forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.toggleExclude;
      if (S.excludedMemories.has(id)) S.excludedMemories.delete(id);
      else S.excludedMemories.add(id);
      refreshCompanionOnly();
    }));
    U.$('#clearExcludesBtn', root)?.addEventListener('click', () => {
      S.excludedMemories.clear();
      refreshCompanionOnly();
    });
    U.$('#spiritCmdText', root)?.addEventListener('input', (e) => { S.spiritPrompt = e.target.value; });
    U.$$('[data-quick-ai]', root).forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.quickAi;
      const sc = curScene(ch);
      if (act === 'continue' && sc) startGhostStream(sc.id, 'continue', S.spiritPrompt);
      else if (act === 'polish' && sc) startGhostStream(sc.id, 'polish', S.spiritPrompt || '冷峻压迫感');
      else if (act === 'split') triggerQuickSplitChapter(ch);
      else if (act === 'wrapup') {
        if (ch.n !== 3) { S.chN = 3; }
        S.wrapupOpen = true;
        window.V8_APP.rerender();
        U.$('#wrapupCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (act === 'newchar') {
        S.quickEntityGhost = {
          name: '周账房（湿墨堂老吏）',
          role: '配角 · 暗潮社掌秤人',
          summary: '原城南旧名册库革职老吏，左眼微翳，能凭墨气嗅出残页真伪；只认银钱与旧潮契，却暗中留着顾长庚当年的一封未拆信。',
        };
        window.V8_APP.rerender();
      }
    }));
    U.$('#spiritSendBtn', root)?.addEventListener('click', () => {
      const sc = curScene(ch);
      if (sc) startGhostStream(sc.id, 'continue', S.spiritPrompt);
      else triggerQuickSplitChapter(ch);
    });
    U.$('#openWideSpiritStageBtn', root)?.addEventListener('click', () => {
      window.V_SPIRIT_STAGE?.open();
    });
    U.$('#qeDiscardBtn', root)?.addEventListener('click', () => { S.quickEntityGhost = null; window.V8_APP.rerender(); });
    U.$('#qeApplyBtn', root)?.addEventListener('click', () => {
      const name = U.$('#qeName', root)?.value.trim() || '无名新角色';
      const role = U.$('#qeRole', root)?.value.trim() || '配角';
      const summary = U.$('#qeSummary', root)?.value.trim() || '';
      D.characters.unshift({
        id: `c_quick_${Date.now()}`, name, aliases: [], tier: 'major', narrativeRole: role,
        canonStatus: 'draft', visibility: 'public', importance: 72, summary,
        personality: '', motivation: '', background: '', currentState: `第 ${ch.n} 章新入场`, missingFields: ['personality', 'background'],
      });
      S.quickEntityGhost = null;
      window.V8_APP.rerender();
      U.toast(`「${name}」已落墨入设定集（草稿态），未离开当前稿纸！`, 'light');
    });
  }

  function refreshCompanionOnly() {
    const ch = curChapter();
    const sc = curScene(ch);
    const oldEl = U.$('.desk-companion');
    if (!oldEl) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = renderCompanion(ch, sc);
    const nextEl = wrap.firstElementChild;
    oldEl.replaceWith(nextEl);
    U.$$('.js-spirit-ava', nextEl).forEach(U.bindAvatarFallback);
    bindCompanion(nextEl.parentElement);
  }

  function refreshReExtractNotice(ch) {
    if (U.$('#reExtractChBtn')) return;
    const pipe = U.$('.pipeline-bar');
    if (!pipe) return;
    const div = document.createElement('div');
    div.className = 'notice-strip is-light';
    div.innerHTML = `<span><b>M3 旧章回改提示：</b>第 ${ch.n} 章正文已变更，该章派生有 3 条正史记忆（当前已自动按章序隔离未来记忆防倒灌）。</span><span class="grow"></span><button type="button" class="btn xs light-soft" id="reExtractChBtn">✦ 重新提炼本章记忆</button>`;
    pipe.insertAdjacentElement('afterend', div);
    U.$('#reExtractChBtn')?.addEventListener('click', () => {
      ch.reExtractHint = false;
      div.remove();
      U.toast(`已发起第 ${ch.n} 章增量记忆重提炼`, 'light');
    });
  }

  function handleSelection(sceneId) {
    const sel = window.getSelection();
    const bar = U.$('#selToolbar');
    if (!bar) return;
    const txt = sel ? sel.toString().trim() : '';
    if (!txt || txt.length < 2) {
      bar.hidden = true;
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect.width) { bar.hidden = true; return; }
    S.lastSelText = txt;
    S.lastSelSceneId = sceneId;
    bar.hidden = false;
    bar.style.top = `${Math.max(44, rect.top - 42)}px`;
    bar.style.left = `${Math.min(window.innerWidth - 320, Math.max(12, rect.left + rect.width / 2 - 140))}px`;
  }

  function handleSelectionAction(act) {
    const bar = U.$('#selToolbar');
    if (bar) bar.hidden = true;
    const sid = S.lastSelSceneId || curScene()?.id;
    if (act === 'entity') {
      S.companionOpen = true;
      S.companionTab = 'spirit';
      S.quickEntityGhost = {
        name: S.lastSelText.slice(0, 12),
        role: '从正文选中速建的实体',
        summary: `源自正文片段「${S.lastSelText.slice(0, 40)}」，由书灵根据上下文补全初稿。`,
      };
      window.V8_APP.rerender();
      return;
    }
    const labelMap = { polish: '润色冷峻感与节奏', expand: '扩写感官与动作细节', tighten: '删繁就简收紧节奏' };
    if (sid) startGhostStream(sid, 'polish', labelMap[act] || '', S.lastSelText);
  }

  function openChapter(n) {
    S.chN = n;
    const ch = curChapter();
    S.focusSceneId = ch.scenes[0]?.id || null;
    S.ghost = null;
  }

  function openSpiritTab() {
    S.companionOpen = true;
    S.companionTab = 'spirit';
  }

  function openQuickEntity() {
    S.companionOpen = true;
    S.companionTab = 'spirit';
    S.quickEntityGhost = {
      name: '周墨生',
      role: '西港旧书商 · 暗潮社线人',
      summary: '原城南旧名册库革职老吏，左眼微翳，能凭墨气嗅出残页真伪；只认银钱与旧潮契，却暗中留着顾长庚当年的一封未拆信。',
    };
  }

  function getActiveContext() {
    const ch = curChapter();
    const sc = curScene(ch);
    return {
      chN: ch.n,
      chTitle: ch.title,
      sceneId: sc?.id || null,
      sceneTitle: sc ? `#${sc.n} ${sc.title}` : null,
      sceneCount: ch.scenes.length,
    };
  }

  return { render, bind, handleSelectionAction, openChapter, openSpiritTab, openQuickEntity, getActiveContext, startGhostStream };
})();
