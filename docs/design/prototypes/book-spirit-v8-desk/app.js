/* ==========================================================================
   纸上有灵 · 案头长卷 v8 — 路由器、全局 ⌘K 书灵指挥与直搜、主题/动效控制
   ========================================================================== */
window.V8_APP = (() => {
  const D = window.V8_DATA;
  const REALMS = {
    manuscript: window.V_MANUSCRIPT,
    blueprint: window.V_BLUEPRINT,
    bible: window.V_BIBLE,
    memory: window.V_MEMORY,
    spec: window.V_SPEC,
  };

  let activeRealm = 'manuscript';

  function updateNavBadges() {
    const mBadge = U.$('#navManuscriptBadge');
    if (mBadge) {
      mBadge.style.display = D.chapter3Wrapup.applied ? 'none' : 'grid';
    }
    const pendingSand = D.sandtableDrafts.filter((d) => d.status === 'pending').length;
    const bpBadge = U.$('#navBlueprintBadge');
    if (bpBadge) {
      bpBadge.textContent = String(pendingSand);
      bpBadge.style.display = pendingSand ? 'grid' : 'none';
    }
    const memCnt = U.$('#navMemoryCount');
    if (memCnt) memCnt.textContent = String(D.memoryEntries.filter((m) => m.status === 'active').length);
    const hint = U.$('#railSpiritHint');
    if (hint) {
      hint.textContent = `${D.chapter3Wrapup.applied ? '第 3 章已收工' : '第 3 章待收工'} · ${pendingSand} 灵稿`;
    }
    const ava = U.$('#railSpiritAva');
    if (ava) {
      ava.dataset.count = String(pendingSand + (D.chapter3Wrapup.applied ? 0 : 1));
    }
  }

  function rerender() {
    const stage = U.$('#realmStage');
    const mod = REALMS[activeRealm] || REALMS.manuscript;
    if (!stage || !mod) return;
    stage.innerHTML = mod.render();
    mod.bind(stage);
    U.$$('#realmNav .rail-item').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.realm === activeRealm);
    });
    const specBtn = U.$('#specToggleBtn');
    if (specBtn) specBtn.classList.toggle('is-on', activeRealm === 'spec');
    updateNavBadges();
    window.V_SPIRIT_STAGE?.renderAll();
  }

  function go(realm) {
    if (!REALMS[realm]) realm = 'manuscript';
    activeRealm = realm;
    if (location.hash !== `#${realm}`) {
      history.replaceState(null, '', `#${realm}`);
    }
    rerender();
    window.scrollTo({ top: 0 });
  }

  /* ---------------- 全局 ⌘K 书灵指挥 & 跨类直搜 ---------------- */
  function openCmd() {
    const bd = U.$('#cmdBackdrop');
    const inp = U.$('#cmdInput');
    if (!bd || !inp) return;
    bd.hidden = false;
    inp.value = '';
    renderCmdResults('');
    setTimeout(() => inp.focus(), 20);
  }
  function closeCmd() {
    const bd = U.$('#cmdBackdrop');
    if (bd) bd.hidden = true;
  }

  function renderCmdResults(q) {
    const box = U.$('#cmdResults');
    if (!box) return;
    const kw = q.trim();

    const aiActions = [
      { id: 'ai:continue', title: '✦ 灵光续写当前场景（纸面原位流墨）', sub: '执笔长卷' },
      { id: 'ai:ch4', title: '✦ 去第 4 章体验「一站式 AI 拆场景 → 接续起草」', sub: '全流程示范' },
      { id: 'ai:ch1', title: '✦ 去第 1 章体验「旧章防倒灌 + 回改记忆复核」', sub: 'M3 边界示范' },
      { id: 'ai:sand', title: '✦ 打开 7 类世界资产推演沙盘（Track C）', sub: '推演蓝图' },
      { id: 'ai:secrets', title: '✦ 核对全书秘密账本与 POV 防泄密矩阵', sub: '记忆册' },
    ].filter((a) => !kw || a.title.includes(kw) || a.sub.includes(kw));

    const chMatches = D.chapters
      .filter((c) => kw ? (c.title.includes(kw) || String(c.n) === kw) : c.n <= 4)
      .slice(0, 6);

    const charMatches = D.characters
      .filter((c) => kw ? (c.name.includes(kw) || (c.aliases || []).some((a) => a.includes(kw))) : c.tier === 'core')
      .slice(0, 6);

    const memMatches = D.memoryEntries
      .filter((m) => kw ? (m.title.includes(kw) || m.content.includes(kw)) : m.trustState === 'pinned')
      .slice(0, 4);

    box.innerHTML = `
      ${aiActions.length ? `<div class="cmd-group-title">书灵快捷指令</div>
        ${aiActions.map((a) => `<button type="button" class="cmd-item" data-cmd="${a.id}">
          <span class="tag light">灵</span><span>${U.esc(a.title)}</span><small>${a.sub}</small>
        </button>`).join('')}` : ''}
      ${chMatches.length ? `<div class="cmd-group-title">直达章节（全书 96 章）</div>
        ${chMatches.map((c) => `<button type="button" class="cmd-item" data-cmd="ch:${c.n}">
          <span class="tag gold">第${c.n}章</span><span class="serif">${U.esc(c.title)}</span><small>${c.scenes.length} 场</small>
        </button>`).join('')}` : ''}
      ${charMatches.length ? `<div class="cmd-group-title">设定集 · 人物（108 位，支持别名搜索）</div>
        ${charMatches.map((c) => `<button type="button" class="cmd-item" data-cmd="char:${c.id}">
          <span class="tag">人</span><span class="serif">${U.esc(c.name)}</span><small>${U.esc((c.aliases || []).slice(0, 2).join(' / ') || c.narrativeRole)}</small>
        </button>`).join('')}` : ''}
      ${memMatches.length ? `<div class="cmd-group-title">记忆册 · 铁律与活账本</div>
        ${memMatches.map((m) => `<button type="button" class="cmd-item" data-cmd="mem:${m.id}">
          <span class="tag seal">${m.trustState === 'pinned' ? '铁律' : m.category}</span><span>${U.esc(m.title)}</span><small>第 ${m.originChapterOrder} 章</small>
        </button>`).join('')}` : ''}
    `;

    U.$$('[data-cmd]', box).forEach((b) => b.addEventListener('click', () => {
      const cmd = b.dataset.cmd;
      closeCmd();
      if (cmd === 'ai:continue') { go('manuscript'); window.V_MANUSCRIPT.startGhostStream(null, 'continue'); }
      else if (cmd === 'ai:ch4') { window.V_MANUSCRIPT.openChapter(4); go('manuscript'); }
      else if (cmd === 'ai:ch1') { window.V_MANUSCRIPT.openChapter(1); go('manuscript'); }
      else if (cmd === 'ai:sand') { window.V_BLUEPRINT.openSub('sandtable'); go('blueprint'); }
      else if (cmd === 'ai:secrets') { go('memory'); }
      else if (cmd.startsWith('ch:')) { window.V_MANUSCRIPT.openChapter(Number(cmd.split(':')[1])); go('manuscript'); }
      else if (cmd.startsWith('char:')) { window.V_BIBLE.openEntity('characters', cmd.split(':')[1]); go('bible'); }
      else if (cmd.startsWith('mem:')) { go('memory'); }
    }));
  }

  function init() {
    // 书灵头像兜底
    const railImg = U.$('#railSpiritImg');
    if (railImg) {
      railImg.src = U.resolveAvatarUrl();
      U.bindAvatarFallback(railImg);
    }

    // 左侧 4 空间导航
    U.$$('[data-realm]').forEach((b) => b.addEventListener('click', () => go(b.dataset.realm)));
    U.$('#bookSwitchBtn')?.addEventListener('click', () => U.toast('当前正在《雾港失名录》工作台（正式产品点击此处返回书架）'));
    U.$('#railSpiritBtn')?.addEventListener('click', () => {
      window.V_SPIRIT_STAGE?.toggle();
    });
    U.$('#toggleRailFoldBtn')?.addEventListener('click', (e) => {
      const shell = U.$('#appShell');
      const folded = shell.classList.toggle('is-rail-folded');
      e.currentTarget.textContent = folded ? '⇥' : '⇤ 收起栏';
    });

    // 原型工具栏：夜读 / 减弱动效 / 规范 / ⌘K
    const themeBtn = U.$('#themeBtn');
    const setTheme = (dark) => {
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      if (themeBtn) {
        themeBtn.textContent = dark ? '日读' : '夜读';
        themeBtn.classList.toggle('is-on', dark);
      }
    };
    if (location.search.includes('dark')) setTheme(true);
    themeBtn?.addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));

    const motionBtn = U.$('#motionBtn');
    motionBtn?.addEventListener('click', () => {
      const off = document.body.classList.toggle('reduce-motion');
      motionBtn.textContent = off ? '动效：减弱' : '动效：开';
      motionBtn.classList.toggle('is-on', off);
    });
    U.$('#specToggleBtn')?.addEventListener('click', () => go(activeRealm === 'spec' ? 'manuscript' : 'spec'));
    U.$('#cmdTriggerBtn')?.addEventListener('click', openCmd);

    // ⌘K / Alt+S / Esc 快捷键
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const bd = U.$('#cmdBackdrop');
        if (bd?.hidden) openCmd(); else closeCmd();
      } else if (e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        window.V_SPIRIT_STAGE?.toggle();
      } else if (e.key === 'Escape') {
        closeCmd();
        window.V_SPIRIT_STAGE?.close();
        U.closeAnchorPop();
        const bar = U.$('#selToolbar');
        if (bar) bar.hidden = true;
      }
    });
    U.$('#cmdBackdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'cmdBackdrop') closeCmd();
    });
    U.$('#cmdInput')?.addEventListener('input', (e) => renderCmdResults(e.target.value));

    // 正文选区浮条点击
    U.$$('#selToolbar [data-sel-act]').forEach((b) => {
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => window.V_MANUSCRIPT.handleSelectionAction(b.dataset.selAct));
    });

    // 读取初始 hash
    const hashRealm = location.hash.replace('#', '');
    activeRealm = REALMS[hashRealm] ? hashRealm : 'manuscript';
    rerender();
  }

  document.addEventListener('DOMContentLoaded', init);
  return { go, rerender, updateNavBadges, openCmd, getActiveRealm: () => activeRealm };
})();
