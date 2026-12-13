/* ==========================================================================
   纸上有灵 v8 · 核心原语 + M3 位置敏感召回引擎（别名扫描 / 防倒灌 / L1-L3）
   ========================================================================== */
window.U = (() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  function toast(msg, tone = '') {
    const host = $('#toastStack');
    if (!host) return;
    const el = document.createElement('div');
    el.className = `toast ${tone ? 'is-' + tone : ''}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(4px)';
      el.style.transition = 'opacity .25s, transform .25s';
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  // 自动撑开所有 textarea，严禁内部小框滚动条（遵守规范 1）
  function autoSizeAll(root = document) {
    $$('textarea.paper-prose, textarea.ghost-ink-band__editor', root).forEach((ta) => {
      ta.style.height = 'auto';
      ta.style.height = Math.max(ta.scrollHeight, 26) + 'px';
    });
  }

  let inkTimer = null;
  function flashInkStatus(el, textDone = '已落墨') {
    if (!el) return;
    el.classList.add('is-writing');
    el.innerHTML = '<i></i>执笔中…';
    clearTimeout(inkTimer);
    inkTimer = setTimeout(() => {
      el.classList.remove('is-writing');
      el.innerHTML = `<i></i>${esc(textDone)}`;
    }, 520);
  }

  // 轻量锚定浮卡（元信息选择 / 文中实体速查，绝不弹大 Modal）
  function openAnchorPop(anchorEl, html, onBind) {
    const pop = $('#anchorPop');
    if (!pop) return;
    pop.innerHTML = html;
    pop.hidden = false;
    const r = anchorEl.getBoundingClientRect();
    const top = Math.min(window.innerHeight - 240, r.bottom + 6);
    const left = Math.min(window.innerWidth - 310, Math.max(12, r.left));
    pop.style.top = `${Math.max(46, top)}px`;
    pop.style.left = `${left}px`;
    if (onBind) onBind(pop);
  }
  function closeAnchorPop() {
    const pop = $('#anchorPop');
    if (pop) pop.hidden = true;
  }

  document.addEventListener('click', (e) => {
    const pop = $('#anchorPop');
    if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-anchor-trigger]')) {
      closeAnchorPop();
    }
  });

  // 头像与立绘路径便携兜底（同时兼容本地仓库直开与 Magpie 发布）
  function resolveAvatarUrl() {
    return 'avatar.png';
  }
  function resolvePortraitUrl() {
    return 'portrait.png';
  }

  function bindAvatarFallback(img) {
    if (!img) return;
    img.addEventListener('error', function onErr() {
      if (img.dataset.triedRepo) {
        img.removeEventListener('error', onErr);
        img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="#efe7d8"/><text x="32" y="40" text-anchor="middle" font-family="serif" font-size="26" fill="#7963b3">灵</text></svg>');
        return;
      }
      img.dataset.triedRepo = '1';
      img.src = '../../../../apps/web/src/assets/book-spirit/optimized/book-spirit-character-avatar.png';
    });
  }

  function bindPortraitFallback(img) {
    if (!img) return;
    img.addEventListener('error', function onErr() {
      if (img.dataset.triedRepo) {
        img.removeEventListener('error', onErr);
        img.src = resolveAvatarUrl();
        bindAvatarFallback(img);
        return;
      }
      img.dataset.triedRepo = '1';
      img.src = '../../../../apps/web/src/assets/book-spirit/optimized/book-spirit-character-portrait.png';
    });
  }

  return { $, $$, esc, toast, autoSizeAll, flashInkStatus, openAnchorPop, closeAnchorPop, resolveAvatarUrl, resolvePortraitUrl, bindAvatarFallback, bindPortraitFallback };
})();

/* ==========================================================================
   M3 连贯性上下文引擎（L1 贴身接续 + L2 卷章压缩 + L3 活账本按章切片与别名触发）
   ========================================================================== */
window.M3 = (() => {
  const D = window.V8_DATA;

  function charById(id) { return D.characters.find((c) => c.id === id); }
  function locById(id) { return D.locations.find((l) => l.id === id); }

  // L1：自动获取上一场（或跨章上一章最后一场）的尾段原文 + SceneHandoff
  function getL1Bridge(chapterN, sceneIndex) {
    const ch = D.chapters.find((c) => c.n === chapterN);
    if (!ch) return null;
    if (sceneIndex > 0 && ch.scenes[sceneIndex - 1]) {
      const prev = ch.scenes[sceneIndex - 1];
      return {
        crossChapter: false,
        sourceLabel: `本章 #${prev.n} ${prev.title}`,
        tailText: prev.body.slice(-220),
        handoff: prev.handoff,
      };
    }
    const prevCh = D.chapters.find((c) => c.n === chapterN - 1);
    if (prevCh && prevCh.scenes.length) {
      const last = prevCh.scenes[prevCh.scenes.length - 1];
      return {
        crossChapter: true,
        sourceLabel: `跨章接续 · 第 ${prevCh.n} 章 #${last.n} ${last.title}`,
        tailText: last.body.slice(-240),
        handoff: last.handoff,
      };
    }
    return null;
  }

  // L2：前几章已确认摘要 + 前卷卷摘
  function getL2Digest(chapterN) {
    const recent = D.chapters
      .filter((c) => c.n < chapterN && c.n >= Math.max(1, chapterN - 3) && c.summary)
      .map((c) => ({ n: c.n, title: c.title, summary: c.summary, canon: c.summaryCanon, stale: c.summaryStale }));
    const curCh = D.chapters.find((c) => c.n === chapterN);
    const curVol = curCh ? D.volumes.find((v) => v.id === curCh.volumeId) : null;
    const prevVols = curVol ? D.volumes.filter((v) => v.order < curVol.order) : [];
    return { recent, prevVols };
  }

  // L3：按当前章序防倒灌切片 + POV/地点/别名零成本扫描 + 秘密防泄密护栏
  function retrieveL3(chapterN, scene, liveText = '') {
    const allActive = D.memoryEntries.filter((m) => m.status === 'active');
    const inScope = allActive.filter((m) => (m.originChapterOrder ?? 0) <= chapterN);
    const futureBlockedCount = allActive.length - inScope.length;

    const povId = scene?.povId || 'c_shenyan';
    const locId = scene?.locationId || '';
    const scanBlob = [
      scene?.title || '',
      scene?.plan?.goal || '',
      scene?.plan?.outline || '',
      scene?.handoff?.nextSceneMust || '',
      scene?.body || '',
      liveText || '',
    ].join('\n');

    // 扫描所有人物/器物/势力的 name 与 aliases（零成本字符串命中）
    const matchedEntities = [];
    const hitByEntityId = new Map();
    const addHit = (type, id, name, matchedBy, term) => {
      if (!hitByEntityId.has(id)) {
        hitByEntityId.set(id, { type, id, name, matchedBy, term });
        matchedEntities.push({ type, id, name, matchedBy, term });
      }
    };

    const povChar = charById(povId);
    if (povChar) addHit('character', povChar.id, povChar.name, 'pov', povChar.name);
    const loc = locById(locId);
    if (loc) addHit('location', loc.id, loc.name, 'location', loc.name);

    const scanList = [
      ...D.characters.slice(0, 20).map((c) => ({ type: 'character', id: c.id, name: c.name, aliases: c.aliases || [] })),
      ...D.factions.slice(0, 6).map((f) => ({ type: 'faction', id: f.id, name: f.name, aliases: f.aliases || [] })),
      ...D.assets.slice(0, 8).map((a) => ({ type: 'story_item', id: a.id, name: a.name, aliases: a.aliases || [] })),
    ];
    for (const item of scanList) {
      if (scanBlob.includes(item.name)) {
        addHit(item.type, item.id, item.name, 'name', item.name);
      } else {
        const aliasHit = item.aliases.find((al) => al && scanBlob.includes(al));
        if (aliasHit) addHit(item.type, item.id, item.name, 'alias', aliasHit);
      }
    }

    const facts = [];
    const threads = [];
    const secrets = [];

    for (const m of inScope) {
      let reason = '';
      let isLiveAliasHit = false;
      const aboutIds = (m.about || []).map((a) => a.id);

      // 铁律优先
      if (m.trustState === 'pinned' && m.category === 'fact') {
        reason = '作者铁律';
      }
      // 别名 / 实体命中
      for (const aid of aboutIds) {
        const hit = hitByEntityId.get(aid);
        if (hit) {
          if (hit.matchedBy === 'alias') {
            reason = `别名命中·「${hit.term}」`;
            isLiveAliasHit = true;
            break;
          }
          if (!reason) {
            reason = hit.matchedBy === 'pov' ? `本场POV·${hit.name}` : hit.matchedBy === 'location' ? `本场地点·${hit.name}` : `文中提及·${hit.name}`;
          }
        }
      }
      // 关键词补命中
      if (!reason && (m.keywords || []).length) {
        const kw = m.keywords.find((k) => k && scanBlob.includes(k));
        if (kw) {
          reason = `正文提及·「${kw}」`;
          isLiveAliasHit = true;
        }
      }

      if (m.category === 'thread') {
        const urgent = m.plannedPayoffChapter && m.plannedPayoffChapter <= chapterN + 2;
        if (urgent) reason = `临期伏笔·计划第${m.plannedPayoffChapter}章收束`;
        if (reason || urgent) {
          threads.push({ ...m, reason: reason || '关联伏笔', urgent, isLiveAliasHit });
        }
      } else if (m.category === 'secret') {
        const povKnows = (m.knows || []).some((k) => k.id === povId);
        const related = Boolean(reason) || m.trustState === 'pinned';
        if (related) {
          secrets.push({
            ...m,
            povKnows,
            povName: povChar?.name || '当前POV',
            reason: povKnows ? `${povChar?.name}已知` : `防泄密护栏·${povChar?.name}不知`,
            isLiveAliasHit,
          });
        }
      } else if (reason) {
        facts.push({ ...m, reason, isLiveAliasHit });
      }
    }

    // 排序：铁律与实时别名命中置顶
    facts.sort((a, b) => (b.trustState === 'pinned') - (a.trustState === 'pinned') || (b.isLiveAliasHit ? 1 : 0) - (a.isLiveAliasHit ? 1 : 0));
    threads.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || (a.plannedPayoffChapter || 999) - (b.plannedPayoffChapter || 999));

    return {
      futureBlockedCount,
      matchedEntities,
      facts: facts.slice(0, 7),
      threads: threads.slice(0, 5),
      secrets: secrets.slice(0, 5),
    };
  }

  return { charById, locById, getL1Bridge, getL2Digest, retrieveL3 };
})();
