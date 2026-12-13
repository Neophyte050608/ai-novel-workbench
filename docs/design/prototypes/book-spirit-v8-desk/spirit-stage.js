/* ==========================================================================
   v8.1 案头书灵宽幅指挥长案（Spacious Book Spirit Desk Stage）+ 拖灵施墨（Drag-to-Act）
   痛点革新：彻底告别旧版 286px 窄小局促浮框 —— 展开为 860px 底部悬浮宣纸长案（无黑遮罩），
   正文照常可读可滚；支持上下文 4 意图宽卡、舒展多行指令输入、M3 上下文开关、全书待审灵稿匣，
   以及按住头像直接拖到任意场景 / 卷宗 / 设定名帖上松手触发纸面原位流墨。
   ========================================================================== */
window.V_SPIRIT_STAGE = (() => {
  const D = window.V8_DATA;

  const S = {
    open: false,
    sealMode: false, // false = 案头徽章态 | true = 角落「灵」方印态
    prompt: '',
    ctxFlags: { l1: true, l2: true, l3: true, guard: true },
    targetHint: null, // 若通过拖拽或快捷入口指向特定对象
  };

  function getContext() {
    const realm = window.V8_APP?.getActiveRealm?.() || 'manuscript';
    const pendingSand = D.sandtableDrafts.filter((d) => d.status === 'pending');
    const pendingWrap = D.chapter3Wrapup.applied ? 0 : 1;
    const totalPending = pendingSand.length + pendingWrap;

    if (realm === 'manuscript') {
      const info = window.V_MANUSCRIPT?.getActiveContext?.() || { chN: 3, chTitle: '三响钟落青灯灭', sceneId: 'sc_3_2', sceneTitle: '旧名册库', sceneCount: 3 };
      return {
        realm,
        totalPending,
        pendingSand,
        locationText: info.sceneTitle
          ? `正在照看：执笔长卷 · 第 ${info.chN} 章《${info.chTitle}》/ ${info.sceneTitle}`
          : `正在照看：执笔长卷 · 第 ${info.chN} 章《${info.chTitle}》（尚未拆场）`,
        placeholder: `直接吩咐书灵（Ctrl/⌘ + Enter 立即在纸面原位流墨），例如：「紧接窗外风灯光柱，写沈砚不动声色撕下名册附页，强调潮气与心跳压迫感」…`,
        intents: [
          { id: 'ms_continue', icon: '✦', title: '光标处原位续写', desc: '按 L1 尾段与本场戏牌，在正文内直接流式长出淡紫灵光' },
          { id: 'ms_split', icon: '❖', title: '一步拆解空章场景', desc: '跳至第 4 章或当前空章，直接在长卷原位铺出 3 场灵光戏牌' },
          { id: 'ms_wrapup', icon: '印', title: '直达本章收工单', desc: '5 秒批处理摘要定稿 + M3 增量记忆提案（铁律冲突高亮）' },
          { id: 'ms_entity', icon: '＋', title: '顺手速建新人物', desc: '写到新角色不必切页，先落墨为草稿名帖稍后再补全' },
        ],
      };
    }
    if (realm === 'blueprint') {
      return {
        realm,
        totalPending,
        pendingSand,
        locationText: '正在照看：推演蓝图（书骨卷宗 · 7 类世界资产沙盘 · 卷章蓝图）',
        placeholder: '向书灵发出全局构思指令，例如：「围绕城南旧名册库，联动推演 1 个守库暗线势力 + 1 条不可违逆的抄名代价铁律」…',
        intents: [
          { id: 'bp_sand', icon: '✦', title: '7 类资产联动推演', desc: '切到推演沙盘，按因果金线原位生出一批可直改灵光提案' },
          { id: 'bp_dossier', icon: '✎', title: '润色卷宗核心卖点', desc: '在小说卷宗「一句话卖点」下方原位流墨，不弹表单卡' },
          { id: 'bp_outline', icon: '纲', title: '原位生长后续章纲', desc: '在第一卷末尾续推第 9、10 章灵光章纲并衔接伏笔' },
          { id: 'bp_apply_all', icon: '落', title: `批量落墨待审提案 (${pendingSand.length})`, desc: '按依赖顺序把沙盘中已勾选提案全部写入「设定集」' },
        ],
      };
    }
    if (realm === 'bible') {
      return {
        realm,
        totalPending,
        pendingSand,
        locationText: '正在照看：设定集（名帖 / 舆图 / 印信 / 律令 / 关系网）',
        placeholder: '吩咐书灵协助设定，例如：「为阿雾补全外貌与古钟耳鸣弱点，并检查是否与第 1 卷铁律冲突」…',
        intents: [
          { id: 'bi_complete', icon: '✦', title: '补全当前实体缺失项', desc: 'Track C 原位灵光补全空白字段，支持点紫字微调后落墨' },
          { id: 'bi_rel', icon: '线', title: '查看金线关系图谱', desc: '切至 1 度聚焦 SVG 图谱，审阅灵光候选暗线关系' },
          { id: 'bi_rules', icon: '律', title: '巡检世界铁律与代价', desc: '切至律令页核对硬规则的触发条件、代价与违背后果' },
          { id: 'bi_sand', icon: '❖', title: '去推演沙盘批量生设定', desc: '同时推演人物、地点、势力、器物与世界规则' },
        ],
      };
    }
    return {
      realm,
      totalPending,
      pendingSand,
      locationText: '正在照看：记忆册（M3 活账本 · 悬着伏笔 · 秘密防泄密 · 实体经历）',
      placeholder: '吩咐书灵梳理全书记忆，例如：「检查第 3 章末沈砚不知情的所有秘密，给出第 4 章防泄密写法规避建议」…',
      intents: [
        { id: 'me_threads', icon: '弧', title: '查看跨章伏笔弧线', desc: '按计划收束章临期排序，高亮即将到期的悬着伏笔' },
        { id: 'me_secrets', icon: '密', title: '核查秘密 POV 护栏', desc: '检查主角沈砚不知情的真相，一键增删 knows 知情人' },
        { id: 'me_wrapup', icon: '印', title: '去第 3 章审阅收工单', desc: '处理待确认的 6 条增量记忆提案（含 1 条铁律冲突）' },
        { id: 'me_ch1', icon: '防', title: '验证旧章防倒灌切片', desc: '切到第 1 章体验自动隔离后续章记忆 + 回改重提炼' },
      ],
    };
  }

  function renderDock() {
    const dock = U.$('#spiritDock');
    if (!dock) return;
    const ctx = getContext();
    const badgeHtml = ctx.totalPending ? `<span class="sp-medallion__badge">${ctx.totalPending}</span>` : '';

    if (S.sealMode) {
      dock.innerHTML = `<button type="button" class="sp-seal-btn" id="spSealOpenBtn" title="展开宽幅书灵指挥长案 (Alt+S)">
        灵${badgeHtml}
      </button>`;
      U.$('#spSealOpenBtn', dock)?.addEventListener('click', () => {
        S.sealMode = false;
        open();
      });
      return;
    }

    dock.innerHTML = `<div class="sp-medallion" id="spMedallion" title="点击展开宽幅书灵长案 (Alt+S)；按住拖到正文/卡片上直接施墨">
      <div class="sp-medallion__ava">
        <img class="js-sp-ava" src="${U.resolveAvatarUrl()}" alt="书灵">
        ${badgeHtml}
      </div>
      <div class="sp-medallion__text">
        <b>${S.open ? '收起书灵长案' : '书灵宽幅长案'}</b>
        <small>${ctx.totalPending ? `${ctx.totalPending} 项待审 · 可拖拽施墨` : 'Alt+S 呼出 · 拖拽施墨'}</small>
      </div>
      <button type="button" class="sp-medallion__seal-toggle" id="spToSealBtn" title="收成角落「灵」方印，不占纸角">隐</button>
    </div>`;

    U.$$('.js-sp-ava', dock).forEach(U.bindAvatarFallback);
    U.$('#spToSealBtn', dock)?.addEventListener('click', (e) => {
      e.stopPropagation();
      S.open = false;
      S.sealMode = true;
      renderAll();
      U.toast('书灵已化为角落「灵」方印，随时一点再展长案');
    });

    bindDragAndClick(U.$('#spMedallion', dock));
  }

  function renderStage() {
    const wrap = U.$('#spiritStageWrap');
    if (!wrap) return;
    if (!S.open) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    wrap.hidden = false;
    const ctx = getContext();

    const queueItems = [];
    if (!D.chapter3Wrapup.applied) {
      queueItems.push({ id: 'q_wrap3', label: '第 3 章收工单 · 6 条记忆待落印', cls: 'is-gold' });
    }
    ctx.pendingSand.forEach((d) => {
      queueItems.push({ id: `q_sand:${d.id}`, label: `沙盘灵稿 · ${d.name}`, cls: '' });
    });

    wrap.innerHTML = `<section class="sp-stage" role="region" aria-label="书灵宽幅指挥长案">
      <header class="sp-stage__head">
        <div class="sp-stage__ava"><img class="js-sp-ava" src="${U.resolveAvatarUrl()}" alt="书灵"></div>
        <div class="sp-stage__title grow">
          <b>书灵宽幅指挥长案 <span class="tag light">舒展长案 · 不遮稿纸</span></b>
          <small>${U.esc(S.targetHint || ctx.locationText)}</small>
        </div>
        <button type="button" class="btn xs ghost" id="spStageSealBtn" title="收成角落方印">隐为方印</button>
        <button type="button" class="btn xs" id="spStageCloseBtn">收起 (Esc)</button>
      </header>

      <div class="sp-stage__body">
        <div class="sp-intents">
          ${ctx.intents.map((it) => `<button type="button" class="sp-intent-card" data-sp-intent="${it.id}">
            <b><i>${it.icon}</i>${U.esc(it.title)}</b>
            <span>${U.esc(it.desc)}</span>
          </button>`).join('')}
        </div>

        <div class="sp-composer">
          <textarea id="spComposerInput" placeholder="${U.esc(ctx.placeholder)}">${U.esc(S.prompt)}</textarea>
          <div class="sp-composer__foot">
            <div class="sp-ctx-chips" title="勾选本次发送给书灵的 M3 上下文切片">
              <button type="button" class="sp-ctx-chip ${S.ctxFlags.l1 ? 'is-on' : ''}" data-sp-flag="l1">${S.ctxFlags.l1 ? '✓ ' : ''}L1 贴身尾段</button>
              <button type="button" class="sp-ctx-chip ${S.ctxFlags.l2 ? 'is-on' : ''}" data-sp-flag="l2">${S.ctxFlags.l2 ? '✓ ' : ''}L2 前情压缩</button>
              <button type="button" class="sp-ctx-chip ${S.ctxFlags.l3 ? 'is-on' : ''}" data-sp-flag="l3">${S.ctxFlags.l3 ? '✓ ' : ''}L3 活账本别名召回</button>
              <button type="button" class="sp-ctx-chip is-guard ${S.ctxFlags.guard ? 'is-on' : ''}" data-sp-flag="guard">${S.ctxFlags.guard ? '🛡 ' : ''}POV 防泄密护栏</button>
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <span class="xs muted">Ctrl/⌘ + Enter</span>
              <button type="button" class="btn sm light" id="spComposerSendBtn">✦ 原位流墨执行</button>
            </div>
          </div>
        </div>

        ${queueItems.length ? `<div class="sp-queue">
          <span class="sp-queue__label">全书待审灵稿匣 (${queueItems.length})：</span>
          ${queueItems.map((q) => `<button type="button" class="sp-queue-pill ${q.cls}" data-sp-queue="${q.id}">${U.esc(q.label)} →</button>`).join('')}
        </div>` : `<div class="xs muted">全书暂无数笔未审灵稿，案头清朗。</div>`}
      </div>
    </section>`;

    U.$$('.js-sp-ava', wrap).forEach(U.bindAvatarFallback);

    U.$('#spStageCloseBtn', wrap)?.addEventListener('click', close);
    U.$('#spStageSealBtn', wrap)?.addEventListener('click', () => {
      S.open = false;
      S.sealMode = true;
      renderAll();
    });

    const ta = U.$('#spComposerInput', wrap);
    ta?.addEventListener('input', (e) => { S.prompt = e.target.value; });
    ta?.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        executePrompt();
      }
    });

    U.$$('[data-sp-flag]', wrap).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.spFlag;
      S.ctxFlags[k] = !S.ctxFlags[k];
      renderStage();
    }));

    U.$$('[data-sp-intent]', wrap).forEach((b) => b.addEventListener('click', () => runIntent(b.dataset.spIntent)));
    U.$('#spComposerSendBtn', wrap)?.addEventListener('click', executePrompt);

    U.$$('[data-sp-queue]', wrap).forEach((b) => b.addEventListener('click', () => {
      const qid = b.dataset.spQueue;
      close();
      if (qid === 'q_wrap3') {
        window.V_MANUSCRIPT.openChapter(3);
        window.V8_APP.go('manuscript');
        setTimeout(() => U.$('#wrapupCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      } else if (qid.startsWith('q_sand:')) {
        window.V_BLUEPRINT.openSub('sandtable');
        window.V8_APP.go('blueprint');
      }
    }));
  }

  function runIntent(id) {
    close();
    if (id === 'ms_continue') {
      window.V8_APP.go('manuscript');
      window.V_MANUSCRIPT.startGhostStream(null, 'continue', S.prompt);
    } else if (id === 'ms_split') {
      window.V_MANUSCRIPT.openChapter(4);
      window.V8_APP.go('manuscript');
      setTimeout(() => U.$('#ch4SplitBtn')?.click(), 60);
    } else if (id === 'ms_wrapup') {
      window.V_MANUSCRIPT.openChapter(3);
      window.V8_APP.go('manuscript');
      setTimeout(() => U.$('#wrapupCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    } else if (id === 'ms_entity') {
      window.V_MANUSCRIPT.openQuickEntity();
      window.V8_APP.go('manuscript');
    } else if (id === 'bp_sand') {
      window.V_BLUEPRINT.openSub('sandtable');
      window.V8_APP.go('blueprint');
      setTimeout(() => U.$('#sandGenerateBtn')?.click(), 60);
    } else if (id === 'bp_dossier') {
      window.V_BLUEPRINT.openSub('dossier');
      window.V8_APP.go('blueprint');
      setTimeout(() => U.$('[data-dossier-ai="oneLinePitch"]')?.click(), 60);
    } else if (id === 'bp_outline') {
      window.V_BLUEPRINT.openSub('outline');
      window.V8_APP.go('blueprint');
      setTimeout(() => U.$('#outlineAiNextBtn')?.click(), 60);
    } else if (id === 'bp_apply_all') {
      window.V_BLUEPRINT.openSub('sandtable');
      window.V8_APP.go('blueprint');
      setTimeout(() => U.$('#sandBatchApplyBtn')?.click(), 60);
    } else if (id === 'bi_complete') {
      window.V_BIBLE.openEntity('characters', 'c_awu');
      window.V8_APP.go('bible');
      setTimeout(() => U.$('#bibleCompleteBtn')?.click(), 60);
    } else if (id === 'bi_rel') {
      window.V_BIBLE.openEntity('relationships', null);
      window.V8_APP.go('bible');
    } else if (id === 'bi_rules') {
      window.V_BIBLE.openEntity('rules', null);
      window.V8_APP.go('bible');
    } else if (id === 'bi_sand') {
      window.V_BLUEPRINT.openSub('sandtable');
      window.V8_APP.go('blueprint');
    } else if (id === 'me_threads') {
      window.V_MEMORY.openTab('threads');
      window.V8_APP.go('memory');
    } else if (id === 'me_secrets') {
      window.V_MEMORY.openTab('secrets');
      window.V8_APP.go('memory');
    } else if (id === 'me_wrapup') {
      window.V_MANUSCRIPT.openChapter(3);
      window.V8_APP.go('manuscript');
      setTimeout(() => U.$('#wrapupCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    } else if (id === 'me_ch1') {
      window.V_MANUSCRIPT.openChapter(1);
      window.V8_APP.go('manuscript');
    }
  }

  function executePrompt() {
    const promptText = S.prompt.trim();
    const realm = window.V8_APP?.getActiveRealm?.() || 'manuscript';
    const ctxSummary = [
      S.ctxFlags.l1 ? 'L1' : null,
      S.ctxFlags.l2 ? 'L2' : null,
      S.ctxFlags.l3 ? 'L3' : null,
      S.ctxFlags.guard ? 'POV护栏' : null,
    ].filter(Boolean).join('+');

    close();
    if (realm === 'manuscript') {
      window.V_MANUSCRIPT.startGhostStream(null, 'continue', promptText || `按 ${ctxSummary} 上下文原位续写`);
      U.toast(`书灵已携带 [${ctxSummary}] 在稿纸原位流墨`, 'light');
    } else if (realm === 'blueprint') {
      window.V_BLUEPRINT.openSub('sandtable');
      window.V8_APP.go('blueprint');
      setTimeout(() => {
        const inp = U.$('#sandPromptInput');
        if (inp && promptText) { inp.value = promptText; inp.dispatchEvent(new Event('input')); }
        U.$('#sandGenerateBtn')?.click();
      }, 60);
    } else if (realm === 'bible') {
      const btn = U.$('#bibleCompleteBtn');
      if (btn) btn.click();
      else U.toast(`书灵已按「${promptText || '当前实体'}」生成设定核查建议`, 'light');
    } else {
      U.toast(`书灵已扫描全书 32 条活账本记忆（携带 ${ctxSummary}），未发现越权泄密`, 'light');
    }
    S.prompt = '';
    S.targetHint = null;
  }

  /* ---------------- 拖拽书灵到任意卡片直接施墨（Drag-to-Act） ---------------- */
  function bindDragAndClick(el) {
    if (!el) return;
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let hotEl = null;

    const tip = U.$('#spiritDragTip');
    const tipText = U.$('#spiritDragTipText');

    const cleanup = () => {
      dragging = false;
      if (tip) tip.hidden = true;
      U.$$('[data-spirit-drop]').forEach((t) => t.classList.remove('is-drop-ready', 'is-drop-hot'));
      hotEl = null;
    };

    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#spToSealBtn')) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (!moved && dist > 8) {
        moved = true;
        U.$$('[data-spirit-drop]').forEach((t) => t.classList.add('is-drop-ready'));
        if (tip) tip.hidden = false;
      }
      if (!moved) return;
      if (tip) {
        tip.style.left = `${e.clientX}px`;
        tip.style.top = `${e.clientY}px`;
      }
      const under = document.elementsFromPoint(e.clientX, e.clientY).find((node) => node.hasAttribute && node.hasAttribute('data-spirit-drop'));
      if (hotEl && hotEl !== under) hotEl.classList.remove('is-drop-hot');
      hotEl = under || null;
      if (hotEl) {
        hotEl.classList.add('is-drop-hot');
        if (tipText) tipText.textContent = `松手施墨：${hotEl.dataset.spiritLabel || '此处原位生成灵光'}`;
      } else if (tipText) {
        tipText.textContent = '拖到正文场景 / 卷宗 / 设定名帖上松手施墨…';
      }
    });

    el.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      el.releasePointerCapture(e.pointerId);
      const dropTarget = hotEl;
      const wasDrag = moved;
      cleanup();

      if (!wasDrag) {
        toggle();
        return;
      }
      if (dropTarget) {
        const dropType = dropTarget.dataset.spiritDrop;
        const dropId = dropTarget.dataset.spiritId || '';
        const dropLabel = dropTarget.dataset.spiritLabel || '';
        if (dropType === 'scene' && dropId) {
          window.V_MANUSCRIPT.startGhostStream(dropId, 'continue', `拖灵直入「${dropLabel}」原位续写`);
          U.toast(`书灵落入「${dropLabel}」，纸面原位流墨中…`, 'light');
        } else if (dropType === 'dossier' && dropId) {
          U.$(`[data-dossier-ai="${dropId}"]`)?.click();
        } else if (dropType === 'entity') {
          const btn = U.$('#bibleCompleteBtn');
          if (btn) btn.click();
          else open(`已锁定设定对象：${dropLabel}`);
        } else {
          open(`已拖灵锁定：${dropLabel}`);
        }
      }
    });

    el.addEventListener('pointercancel', cleanup);
  }

  function open(targetHint = null) {
    S.sealMode = false;
    S.open = true;
    S.targetHint = targetHint;
    renderAll();
    setTimeout(() => U.$('#spComposerInput')?.focus(), 40);
  }
  function close() {
    if (!S.open) return;
    S.open = false;
    S.targetHint = null;
    renderAll();
  }
  function toggle() {
    if (S.open) close(); else open();
  }
  function renderAll() {
    renderDock();
    renderStage();
  }

  return { open, close, toggle, renderAll };
})();
