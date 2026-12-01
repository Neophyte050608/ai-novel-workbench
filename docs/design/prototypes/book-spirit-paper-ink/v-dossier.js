/* 小说卷宗：20 个真实字段 + Genre/Tag + AI 补全审阅（use_ai / keep_current） */
const DZ = {
  head: ['title', 'subtitle'],
  meta: ['status', 'language', 'estimatedChapters', 'wordsPerChapter'],
  statusLabel: { planning: '构思中', active: '连载中', paused: '暂停', completed: '已完结', archived: '已归档' },
  fmt(k, v) {
    if (k === 'status') return DZ.statusLabel[v] ?? v;
    if (k === 'language') return { 'zh-CN': '简体中文' }[v] ?? v;
    if (k === 'estimatedChapters') return `${v} 章`;
    if (k === 'wordsPerChapter') return `${Number(v).toLocaleString()} 字`;
    return v;
  },
  filled: (k) => { const v = D.project[k]; return v !== '' && v !== null && v !== undefined; },
  all: () => D.projectGroups.flatMap((g) => g.fields),
  ai: {
    intro: '这是一本关于“被记住”的书。雾港城的雾会吞掉名字，而一个抄书人决定把每个消失的人重新写回世上——哪怕代价是他自己的名字。',
    storySeed: '一页不属于任何书的残章，上面写着一个尚未出生之人的名字。',
    tone: '清冷克制，悬疑之下有温度；雾是遮蔽，也是庇护。',
    logline: '在一座会吞掉名字的雾城里，一个只会抄书的少年，开始替被遗忘的人改写结局。',
    coreIdea: D.project.coreIdea,
    premise: D.project.premise.slice(0, 40) + '（灵稿改写）记录即存在，删改即抹杀；而书灵记得一切被删去的东西。',
  },
};
DZ.aiScope = ['intro', 'storySeed', 'tone', 'logline', 'coreIdea', 'premise'];

V.dossier = () => {
  const p = D.project, all = DZ.all(), filledN = all.filter(([k]) => DZ.filled(k)).length;
  const toc = D.projectGroups.map((g) => `
    <div class="toc-g"><div class="toc-g__t">${g.title}<span>${g.fields.filter(([k]) => DZ.filled(k)).length}/${g.fields.length}</span></div>
    ${g.fields.map(([k, l]) => `<a class="toc-f ${DZ.filled(k) ? 'is-filled' : ''}" data-jump="${DZ.head.includes(k) || DZ.meta.includes(k) ? 'dz-banner' : `f-${k}`}" data-toc="${k}"><i></i>${l}${DZ.filled(k) && !DZ.meta.includes(k) && !DZ.head.includes(k) ? `<em>${U.len(p[k]).toLocaleString()}</em>` : ''}</a>`).join('')}</div>`).join('');
  const groups = D.projectGroups.map((g) => {
    const fs = g.fields.filter(([k]) => !DZ.head.includes(k) && !DZ.meta.includes(k));
    if (!fs.length) return '';
    return `<section class="dz-group"><h3 class="dz-group__t">${g.title}<span class="muted small">已填 ${fs.filter(([k]) => DZ.filled(k)).length}/${fs.length}</span></h3>
      ${fs.map(([k, l, long]) => U.reading(k, l, p[k], { limit: long ? 260 : 400 })).join('')}</section>`;
  }).join('');
  return V.shell('info', `
${V.moduleHead('执笔创作', '小说卷宗', '查看、补全和审核这部小说的基础卷宗。', '<button class="btn light" id="dzAi">请书灵补全卷宗</button><button class="btn">编辑</button><button class="btn ghost">删除</button>', '20 个字段按「基础信息 / 创意设定 / 风格与篇幅」分组；左侧目录点灯表示已填，可跳转。长文超过约 8 行折叠并标注字数，「全部展开」可一次读完；空字段在原位以细行出现，不占卡片。')}
<div class="dz">
  <nav class="dz-toc paper">
    <div class="dz-toc__h"><span class="kicker">卷宗目录</span><span class="small muted">${filledN}/${all.length}</span></div>
    ${toc}
    <div class="dz-toc__ops"><button class="btn sm" id="dzExpandAll">全部展开</button><button class="btn sm ghost" id="dzFoldAll">折叠长文</button></div>
  </nav>
  <div class="dz-main">
    <header class="dz-banner paper" id="dz-banner">
      <div class="dz-banner__top"><span class="seal">${DZ.fmt('status', p.status)}</span><span class="dz-complete" title="卷宗完整度">${all.map(([k]) => `<i class="${DZ.filled(k) ? 'on' : ''}"></i>`).join('')}<b>完整度 ${filledN}/${all.length}</b></span></div>
      <h1>${p.title}<span class="dz-sub">${p.subtitle}</span></h1>
      <div class="dz-cats">${p.genres.map((g) => `<span class="${g.primary ? 'seal' : 'tag gold'}">${g.name}</span>`).join('')}<span class="dz-sep"></span>${p.tags.map((t) => `<span class="tag">${t}</span>`).join('')}</div>
      <dl class="dz-meta">${DZ.meta.map((k) => `<div><dt>${all.find(([x]) => x === k)[1]}</dt><dd class="serif">${DZ.fmt(k, p[k])}</dd></div>`).join('')}</dl>
    </header>
    ${groups}
  </div>
</div>
<div class="sheet-mask" id="dzMask"></div>
<aside class="dz-sheet paper" id="dzSheet"></aside>`, { mood: 'draft', count: 2, moodText: '卷宗有 2 份草案待审' });
};

V.dzSheet = (phase) => {
  const p = D.project, labelOf = (k) => DZ.all().find(([x]) => x === k)?.[1] ?? k;
  const scopeGroups = [['0 完整故事雏形', ['compressedStory']], ['A 基础识别', ['title', 'subtitle', 'logline', 'summary']], ['B 故事内核', ['premise', 'coreIdea', 'mainPlot', 'storySeed', 'intro']], ['C 世界与时代', ['worldview', 'eraBackground']], ['D 笔法与篇幅', ['protagonist', 'pov', 'tone', 'writingStyle', 'targetLength', 'estimatedChapters', 'wordsPerChapter']]];
  const lab = (k) => (k === 'compressedStory' ? '完整故事雏形' : labelOf(k));
  const head = `<div class="dz-sheet__h"><div><div class="kicker">AI 故事雏形与基础草案</div><h3>请书灵补全卷宗</h3></div>
    <div class="draft-tabs"><button class="on">草案 1 · 待审</button><button>草案 2 · 待审</button></div><button class="btn ghost sm" id="dzClose">关闭</button></div>`;
  if (phase === 'gen') return `${head}
    <div class="dz-sheet__body">
      <div class="dz-gen">
        <div class="dz-gen__l">
          <div class="field-l">补全范围 <span class="muted small">默认只选空白字段，可加选需要改写的字段</span></div>
          ${scopeGroups.map(([t, ks]) => `<div class="scope-g"><span class="small muted">${t}</span>${ks.map((k) => `<label class="scope ${DZ.aiScope.includes(k) ? 'on' : ''}"><input type="checkbox" ${DZ.aiScope.includes(k) ? 'checked' : ''}>${lab(k)}${k !== 'compressedStory' && !DZ.filled(k) ? '<em>空</em>' : ''}</label>`).join('')}</div>`).join('')}
          <div class="field-l">故事想法</div><textarea class="letter serif" rows="3">补全语调、介绍与故事种子，要贴合“雾”“名字消失”的意象；一句话梗概再锋利一点。</textarea>
          <div class="field-l">额外要求 <span class="muted small">可选</span></div><textarea class="letter serif" rows="2">不要出现“命运的齿轮”这类套话。</textarea>
        </div>
        <div class="dz-gen__r">
          <div class="condense" id="dzCondense"><div class="halo"></div><img src="../../../../apps/web/src/assets/book-spirit/optimized/book-spirit-character-empty.png" alt=""><span></span><span></span><span></span><span></span><span></span><div class="core"></div></div>
          <b class="serif" id="dzGenTitle">候笔</b><span class="small muted" id="dzGenDesc">生成结果只是候选；审阅并应用前，卷宗不会改动。</span>
          <div class="sources" id="dzSources"></div>
          <button class="btn light" id="dzGo">生成草案（${DZ.aiScope.length} 个字段）</button>
        </div>
      </div>
    </div>`;
  const cards = DZ.aiScope.map((k) => {
    const cur = String(p[k] ?? ''), ai = DZ.ai[k] ?? '', same = cur === ai;
    return `<div class="rv ${same ? 'rv--same' : ''}" data-k="${k}" data-d="${same ? 'keep_current' : 'use_ai'}">
      <div class="rv__h"><b class="serif">${lab(k)}</b>${same ? '<span class="small muted">与当前一致，无需处理</span>' : `<div class="seg"><button data-dec="use_ai" class="on">采用灵稿</button><button data-dec="keep_current">保留原文</button></div>`}</div>
      ${same ? '' : `<div class="rv__cols"><div class="rv__cur"><span class="small muted">当前${cur ? ` · ${U.len(cur)} 字` : ''}</span><div class="serif">${cur ? U.esc(cur) : '<span class="wet-text">（未填写）</span>'}</div></div>
      <div class="rv__ai light-card"><span class="small" style="color:var(--light)">灵稿 · ${U.len(ai)} 字 · 可直接修改</span><div class="serif" contenteditable="true">${U.esc(ai)}</div></div></div>`}
    </div>`;
  }).join('');
  return `${head}
    <div class="dz-sheet__body"><div class="rv-list">${cards}</div></div>
    <footer class="dz-sheet__f"><span class="small muted" id="dzSel"></span><span class="grow"></span><button class="btn ghost" id="dzDiscard">丢弃草稿</button><button class="btn">保存编辑</button><button class="btn ink" id="dzApply">应用选中字段到项目</button></footer>`;
};

U.dzCount = () => { const n = $$('#dzSheet .rv[data-d=use_ai]').length; const el = $('#dzSel'); if (el) el.textContent = `已选择 ${n} 个字段应用 AI 建议`; };

A.enter_dossier = () => {
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; const k = e.target.dataset.field || (e.target.id === 'dz-banner' ? 'title' : ''); $$('.toc-f').forEach((a) => a.classList.toggle('on', a.dataset.toc === k)); }), { rootMargin: '-30% 0px -60% 0px' });
  $$('#view-dossier .rd, #dz-banner').forEach((el) => io.observe(el));
};
document.addEventListener('click', async (e) => {
  const j = e.target.closest('[data-jump]'); if (j) { const t = document.getElementById(j.dataset.jump) || $(`#view-dossier [data-field=${j.dataset.toc}]`); t?.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (t) replay(t, 'just-inked'); }
  const f = e.target.closest('[data-fold]'); if (f) { const s = f.closest('.rd'); s.classList.toggle('is-folded'); f.textContent = s.classList.contains('is-folded') ? `展开全文 · ${U.len(s.querySelector('.rd__body').textContent).toLocaleString()} 字` : '收起'; }
  if (e.target.id === 'dzExpandAll' || e.target.id === 'dzFoldAll') { const fold = e.target.id === 'dzFoldAll'; $$('#view-dossier .rd--long').forEach((s) => { s.classList.toggle('is-folded', fold); s.querySelector('[data-fold]').textContent = fold ? `展开全文 · ${U.len(s.querySelector('.rd__body').textContent).toLocaleString()} 字` : '收起'; }); }
  if (e.target.id === 'dzAi' || (e.target.closest('[data-ask-ai]') && e.target.closest('#view-dossier'))) { $('#dzSheet').innerHTML = V.dzSheet('gen'); $('#dzSheet').classList.add('open'); $('#dzMask').classList.add('open'); }
  if (e.target.id === 'dzClose' || e.target.id === 'dzMask') { $('#dzSheet').classList.remove('open'); $('#dzMask').classList.remove('open'); }
  const sc = e.target.closest('.scope'); if (sc && e.target.tagName === 'INPUT') sc.classList.toggle('on', e.target.checked);
  if (e.target.id === 'dzGo') {
    e.target.disabled = true; $('#dzGenTitle').textContent = '翻阅'; $('#dzGenDesc').textContent = '她正从卷宗、人物与已确认的摘要里挑出相关的几页。';
    for (const [i, [g, t]] of [['卷', '现有卷宗 14 项'], ['人', '沈砚 · 阿雾 · 顾长庚'], ['章', '前 3 章已确认摘要'], ['界', '影随灯生 等 4 条规则']].entries()) { const el = document.createElement('span'); el.className = 'src-slip anim-riffle'; el.innerHTML = `<b>${g}</b>${t}`; $('#dzSources').appendChild(el); await wait(220 + i * 20); }
    $('#dzGenTitle').textContent = '凝墨中'; $('#dzGenDesc').textContent = '模型请求进行中。关闭此页也不会中断，结果会作为待审草案保留。'; $('#dzCondense').classList.add('running');
    await wait(2000);
    $('#dzSheet').innerHTML = V.dzSheet('review'); U.dzCount();
    $$('#dzSheet .rv').forEach((r, i) => { r.style.animationDelay = `${i * 90}ms`; r.classList.add('anim-drop-in'); });
  }
  const dec = e.target.closest('[data-dec]');
  if (dec) { const rv = dec.closest('.rv'); rv.dataset.d = dec.dataset.dec; $$('[data-dec]', rv).forEach((b) => b.classList.toggle('on', b === dec)); U.dzCount(); }
  if (e.target.id === 'dzDiscard') { const s = $('#dzSheet .dz-sheet__body'); motes(s, s, 16); s.classList.add('anim-dissipate'); await wait(500); $('#dzClose').click(); }
  if (e.target.id === 'dzApply') {
    const keys = $$('#dzSheet .rv[data-d=use_ai]').map((r) => { D.project[r.dataset.k] = $('.rv__ai [contenteditable]', r).textContent; return r.dataset.k; });
    $$('#dzSheet .rv[data-d=use_ai] .rv__ai').forEach((c) => { c.classList.add('ink-settled'); replay(c, 'anim-ink-settle'); });
    await wait(550); $('#dzClose').click(); await wait(200);
    $('#view-dossier').innerHTML = V.dossier(); A.enter_dossier();
    keys.forEach((k, i) => { const el = $(`#view-dossier [data-field=${k}]`); if (!el) return; setTimeout(() => { replay(el, 'just-inked'); const b = $('.rd__body', el); if (b && U.len(b.textContent) < 200) inkText(b, b.textContent); }, i * 160); });
    $(`#view-dossier [data-field=${keys[0]}]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
});
