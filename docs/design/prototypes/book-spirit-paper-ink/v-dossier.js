/* 小说卷宗：默认阅读态 + 单字段即点即写 + 原地请书灵润色/补写 + 整页原地「执笔态」（保留左侧目录，零大弹窗遮屏） */
const DZ = {
  head: ['title', 'subtitle'],
  meta: ['status', 'language', 'estimatedChapters', 'wordsPerChapter'],
  statusLabel: { planning: '构思中', active: '连载中', paused: '暂停', completed: '已完结', archived: '已归档' },
  fullEdit: false,
  dirty: false,
  guardExit: false,
  editingKey: null,
  aiSuggest: null, // { key, loading, text }
  draftGenres: null,
  draftTags: null,
  fmt(k, v) {
    if (k === 'status') return DZ.statusLabel[v] ?? v;
    if (k === 'language') return { 'zh-CN': '简体中文', 'zh-TW': '繁体中文', en: 'English' }[v] ?? v;
    if (k === 'estimatedChapters') return v ? `${v} 章` : '未设定';
    if (k === 'wordsPerChapter') return v ? `${Number(v).toLocaleString()} 字` : '未设定';
    return v;
  },
  filled: (k) => { const v = D.project[k]; return v !== '' && v !== null && v !== undefined; },
  all: () => D.projectGroups.flatMap((g) => g.fields),
  labelOf: (k) => DZ.all().find(([x]) => x === k)?.[1] ?? k,
};

DZ.renderFullEdit = () => {
  const p = D.project;
  const gs = DZ.draftGenres || p.genres.map((g) => g.name);
  const ts = DZ.draftTags || [...p.tags];
  return `
  ${U.inlineEditBar({ title: '小说卷宗', dirty: DZ.dirty, saveId: 'dzFullSave', cancelId: 'dzFullCancel', hint: '左侧卷宗目录保持可点击跳转 · 修改后离开将提醒' })}
  <div class="in-guard-inline" id="dzGuard" style="margin-bottom:14px" ${DZ.guardExit ? '' : 'hidden'}>
    <b>有未保存改动</b><span>放弃后会还原卷宗，确认退出执笔态吗？</span>
    <span class="grow"></span>
    <button class="btn sm" type="button" id="dzGuardStay">继续执笔</button>
    <button class="btn sm seal" type="button" id="dzGuardDrop">放弃并退出</button>
  </div>
  <form class="paper in-sheet" id="dzFullForm">
    <div class="f-group" id="dz-banner">
      <div class="f-group__h">基础信息 · 书名、状态与分类标签</div>
      <div class="f-grid f-grid--3">
        ${U.fInput('title', '书名', p.title, { req: true })}
        ${U.fInput('subtitle', '副标题', p.subtitle)}
        ${U.fSelect('status', '连载状态', p.status, [['planning', '构思中'], ['active', '连载中'], ['paused', '暂停'], ['completed', '已完结'], ['archived', '已归档']])}
        ${U.fSelect('language', '作品语言', p.language, [['zh-CN', '简体中文'], ['zh-TW', '繁体中文'], ['en', 'English']])}
        ${U.fInput('estimatedChapters', '预计章节', p.estimatedChapters, { type: 'number', min: 1 })}
        ${U.fInput('wordsPerChapter', '单章字数', p.wordsPerChapter, { type: 'number', min: 500 })}
        <div class="f-field span"><label>作品类型（首位为主类型朱印）</label>
          <div class="f-chips">${D.taxonomy.genres.map((g) => {
            const idx = gs.indexOf(g);
            return `<button type="button" class="f-chip ${idx === 0 ? 'primary' : idx > 0 ? 'on' : ''}" data-dz-g="${g}">${idx === 0 ? '印 · ' : ''}${g}</button>`;
          }).join('')}</div>
        </div>
        <div class="f-field span"><label>题材标签</label>
          <div class="f-chips">${D.taxonomy.tags.map((t) => `<button type="button" class="f-chip ${ts.includes(t) ? 'on' : ''}" data-dz-t="${t}">${t}</button>`).join('')}</div>
        </div>
      </div>
      <div class="f-grid">
        ${U.fText('logline', '一句话梗概', p.logline, { rows: 2 })}
        ${U.fText('summary', '简介', p.summary, { rows: 4 })}
      </div>
    </div>
    <div class="f-group" data-field="premise">
      <div class="f-group__h">创意设定</div>
      <div class="f-grid">
        ${U.fText('premise', '故事前提', p.premise, { rows: 3 })}
        ${U.fText('coreIdea', '核心创意', p.coreIdea, { rows: 3 })}
        ${U.fText('mainPlot', '主线剧情', p.mainPlot, { rows: 6, tall: true })}
        ${U.fText('intro', '介绍', p.intro, { rows: 3 })}
        ${U.fText('storySeed', '故事种子', p.storySeed, { rows: 3 })}
        ${U.fText('worldview', '世界观', p.worldview, { rows: 4 })}
        ${U.fText('eraBackground', '时代背景', p.eraBackground, { rows: 3 })}
      </div>
    </div>
    <div class="f-group" data-field="writingStyle">
      <div class="f-group__h">风格与篇幅</div>
      <div class="f-grid">
        ${U.fInput('targetLength', '目标篇幅', p.targetLength, { span: true })}
        ${U.fText('writingStyle', '写作风格', p.writingStyle, { rows: 3 })}
        ${U.fInput('tone', '基调', p.tone)}
        ${U.fInput('pov', '视角', p.pov)}
        ${U.fText('protagonist', '主角', p.protagonist, { rows: 3 })}
      </div>
    </div>
  </form>`;
};

V.dossier = () => {
  const p = D.project, all = DZ.all(), filledN = all.filter(([k]) => DZ.filled(k)).length;
  const toc = D.projectGroups.map((g) => `<div class="toc-g"><div class="toc-g__t">${g.title}</div>${g.fields.map(([k, l]) => `<button class="toc-f ${DZ.filled(k) ? '' : 'is-empty'}" data-jump="${DZ.head.includes(k) || DZ.meta.includes(k) ? 'dz-banner' : `f-${k}`}" data-toc="${k}"><i></i><span>${l}</span>${DZ.filled(k) ? '' : '<em>空</em>'}</button>`).join('')}</div>`).join('');
  const groups = D.projectGroups.map((g) => {
    const fs = g.fields.filter(([k]) => !DZ.head.includes(k) && !DZ.meta.includes(k));
    const n = fs.filter(([k]) => DZ.filled(k)).length;
    return `<section class="paper dz-group"><header class="dz-group__h"><h3 class="serif">${g.title}</h3><span class="small muted">已填 ${n}/${fs.length}</span></header>${fs.map(([k, l]) => U.reading(k, l, p[k], { editingKey: DZ.editingKey, aiSuggest: DZ.aiSuggest })).join('')}</section>`;
  }).join('');

  return V.shell('info', `
${V.moduleHead(
  '执笔创作',
  '小说卷宗',
  '在宣纸阅读态上直接改字，或切入整页执笔态一次大修；每一项旁均可原地请书灵补写/润色。',
  `${DZ.fullEdit
    ? '<button class="btn ink" id="dzFullSaveTop">保存全部改动</button><button class="btn" id="dzFullCancelTop">退出执笔</button>'
    : '<button class="btn light" type="button" data-bs-l2="dossier-revise">请书灵修订卷宗</button><button class="btn ink" id="dzEnterEdit">整页执笔态</button><button class="btn ghost" id="dzDel">删除</button>'}`,
  'v7 入口收敛：顶栏仅留 1 个「请书灵修订卷宗」（打开 L2 880px 灵案双栏）与字段旁 L1 原位补写；批量推演世界/人物归由案头书灵或左侧「书灵推演台」进入。'
)}
<div class="dz">
  <nav class="dz-toc paper">
    <div class="dz-toc__h"><span class="kicker">卷宗目录</span><span class="small muted">${filledN}/${all.length}</span></div>
    ${toc}
    ${!DZ.fullEdit ? '<div class="dz-toc__ops"><button class="btn sm" id="dzExpandAll">全部展开</button><button class="btn sm ghost" id="dzFoldAll">折叠长文</button></div>' : ''}
  </nav>
  <div class="dz-main">
    ${DZ.fullEdit ? DZ.renderFullEdit() : `
      <header class="dz-banner paper" id="dz-banner">
        <div class="dz-banner__top"><span class="seal">${DZ.fmt('status', p.status)}</span><span class="dz-complete" title="卷宗完整度">${all.map(([k]) => `<i class="${DZ.filled(k) ? 'on' : ''}"></i>`).join('')}<b>完整度 ${filledN}/${all.length}</b></span></div>
        <h1>${U.esc(p.title)}<span class="dz-sub">${U.esc(p.subtitle)}</span></h1>
        <div class="dz-cats">${p.genres.map((g) => `<span class="${g.primary ? 'seal' : 'tag gold'}">${U.esc(g.name)}</span>`).join('')}<span class="dz-sep"></span>${p.tags.map((t) => `<span class="tag">${U.esc(t)}</span>`).join('')}</div>
        <dl class="dz-meta">${DZ.meta.map((k) => `<div><dt>${DZ.labelOf(k)}</dt><dd class="serif">${DZ.fmt(k, p[k])}</dd></div>`).join('')}</dl>
      </header>
      ${groups}`}
  </div>
</div>`, { mood: 'draft', count: PR.pendingCount('dossier'), moodText: `卷宗有 ${PR.pendingCount('dossier')} 项待推演` });
};

DZ.rerender = () => { $('#view-dossier').innerHTML = V.dossier(); A.enter_dossier(); };

A.enter_dossier = () => {
  const f = $('#dzFullForm'); if (f) U.bindCounters(f);
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; const k = e.target.dataset.field || (e.target.id === 'dz-banner' ? 'title' : ''); $$('.toc-f').forEach((a) => a.classList.toggle('on', a.dataset.toc === k)); }), { rootMargin: '-30% 0px -60% 0px' });
  $$('#view-dossier .rd, #dz-banner').forEach((el) => io.observe(el));
};

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-dossier')) return;
  if (e.target.closest('#dzFullForm') && !DZ.dirty) { DZ.dirty = true; $('.in-bar')?.classList.add('is-dirty'); }
  if (e.target.dataset.inInput) {
    const cnt = $(`#view-dossier [data-cnt-for="in_${e.target.dataset.inInput}"]`);
    if (cnt) cnt.textContent = `${U.len(e.target.value).toLocaleString()} 字`;
  }
});
document.addEventListener('dblclick', (e) => {
  const dbl = e.target.closest('#view-dossier [data-in-dbl]');
  if (dbl && !DZ.fullEdit) { DZ.editingKey = dbl.dataset.inDbl; DZ.rerender(); $(`#view-dossier [data-in-input="${DZ.editingKey}"]`)?.focus(); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-dossier')) return;
  const j = e.target.closest('[data-jump]');
  if (j) {
    const t = DZ.fullEdit
      ? $(`#dzFullForm [name="${j.dataset.toc}"]`) || document.getElementById(j.dataset.jump)
      : document.getElementById(j.dataset.jump) || $(`#view-dossier [data-field="${j.dataset.toc}"]`);
    t?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (t && !DZ.fullEdit) replay(t, 'just-inked');
    return;
  }
  const f = e.target.closest('[data-fold]');
  if (f) { const s = f.closest('.rd'); s.classList.toggle('is-folded'); f.textContent = s.classList.contains('is-folded') ? `展开全文 · ${U.len(s.querySelector('.rd__body').textContent).toLocaleString()} 字` : '收起'; return; }
  if (e.target.id === 'dzExpandAll' || e.target.id === 'dzFoldAll') {
    const fold = e.target.id === 'dzFoldAll';
    $$('#view-dossier .rd--long').forEach((s) => { s.classList.toggle('is-folded', fold); s.querySelector('[data-fold]').textContent = fold ? `展开全文 · ${U.len(s.querySelector('.rd__body').textContent).toLocaleString()} 字` : '收起'; });
    return;
  }

  /* 单字段原地编辑 */
  const ie = e.target.closest('[data-in-edit]');
  if (ie) { DZ.editingKey = ie.dataset.inEdit; DZ.rerender(); $(`#view-dossier [data-in-input="${DZ.editingKey}"]`)?.focus(); return; }
  const ic = e.target.closest('[data-in-cancel]');
  if (ic) { DZ.editingKey = null; DZ.rerender(); return; }
  const isv = e.target.closest('[data-in-save]');
  if (isv) {
    const k = isv.dataset.inSave, el = $(`#view-dossier [data-in-input="${k}"]`);
    if (el) D.project[k] = el.value;
    DZ.editingKey = null; DZ.rerender();
    const row = $(`#view-dossier [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast(`已原地落墨保存「${DZ.labelOf(k)}」`); return;
  }

  /* 单字段原地请书灵补写/润色 */
  const ia = e.target.closest('[data-in-ai]');
  if (ia) {
    const k = ia.dataset.inAi;
    DZ.editingKey = null;
    DZ.aiSuggest = { key: k, loading: true, text: '' };
    DZ.rerender();
    await wait(520);
    DZ.aiSuggest = { key: k, loading: false, text: U.aiDraftForField(DZ.labelOf(k), D.project[k], D.project.title) };
    DZ.rerender(); return;
  }
  const iap = e.target.closest('[data-in-ai-apply]');
  if (iap) {
    const k = iap.dataset.inAiApply, el = $(`#view-dossier [data-in-ai-text="${k}"]`);
    if (el) D.project[k] = el.value;
    DZ.aiSuggest = null; DZ.rerender();
    const row = $(`#view-dossier [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast(`已落墨采用「${DZ.labelOf(k)}」`); return;
  }
  if (e.target.closest('[data-in-ai-discard]')) { DZ.aiSuggest = null; DZ.rerender(); return; }

  /* 整页原地执笔态 */
  if (e.target.id === 'dzEnterEdit') {
    DZ.fullEdit = true; DZ.dirty = false; DZ.guardExit = false; DZ.editingKey = null; DZ.aiSuggest = null;
    DZ.draftGenres = D.project.genres.map((g) => g.name); DZ.draftTags = [...D.project.tags];
    DZ.rerender(); return;
  }
  const dg = e.target.closest('[data-dz-g]');
  if (dg && DZ.fullEdit) {
    const name = dg.dataset.dzG, i = DZ.draftGenres.indexOf(name);
    if (i >= 0) DZ.draftGenres.splice(i, 1); else DZ.draftGenres.push(name);
    DZ.dirty = true; $('.in-bar')?.classList.add('is-dirty');
    $$('#dzFullForm [data-dz-g]').forEach((b) => {
      const idx = DZ.draftGenres.indexOf(b.dataset.dzG);
      b.className = `f-chip ${idx === 0 ? 'primary' : idx > 0 ? 'on' : ''}`;
      b.textContent = `${idx === 0 ? '印 · ' : ''}${b.dataset.dzG}`;
    });
    return;
  }
  const dt = e.target.closest('[data-dz-t]');
  if (dt && DZ.fullEdit) {
    const name = dt.dataset.dzT, i = DZ.draftTags.indexOf(name);
    if (i >= 0) DZ.draftTags.splice(i, 1); else DZ.draftTags.push(name);
    DZ.dirty = true; $('.in-bar')?.classList.add('is-dirty');
    dt.classList.toggle('on', DZ.draftTags.includes(name));
    return;
  }
  if (e.target.id === 'dzFullSave' || e.target.id === 'dzFullSaveTop') {
    const v = U.readForm($('#dzFullForm'));
    if (!v.title?.trim()) { toast('书名不能为空'); return; }
    Object.assign(D.project, v);
    D.project.genres = (DZ.draftGenres || []).map((name, i) => ({ name, primary: i === 0 }));
    D.project.tags = [...(DZ.draftTags || [])];
    DZ.fullEdit = false; DZ.dirty = false; DZ.guardExit = false;
    toast('卷宗已原地保存'); DZ.rerender(); return;
  }
  if (e.target.id === 'dzFullCancel' || e.target.id === 'dzFullCancelTop') {
    if (DZ.dirty) { DZ.guardExit = true; const g = $('#dzGuard'); if (g) g.hidden = false; return; }
    DZ.fullEdit = false; DZ.rerender(); return;
  }
  if (e.target.id === 'dzGuardStay') { DZ.guardExit = false; const g = $('#dzGuard'); if (g) g.hidden = true; return; }
  if (e.target.id === 'dzGuardDrop') { DZ.fullEdit = false; DZ.dirty = false; DZ.guardExit = false; DZ.rerender(); return; }
  if (e.target.id === 'dzToStudio') { PR.stage = 'dossier'; PR.beat = 3; go('prep'); return; }
  if (e.target.id === 'dzDel') {
    U.confirmDanger(`确认删除小说《${D.project.title}》？`, '软删除后该作品将从书架移出，所有章节、人物与草稿不再展示。', () => { toast('已模拟软删除确认，返回书架'); go('shelf'); });
  }
});
