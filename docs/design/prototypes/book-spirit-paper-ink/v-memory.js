/* 记忆册（新页面，待确认导航位置）：只读汇总 SceneSummary / ChapterSummary / SceneHandoff / Fact / *State / ContextSnapshot */
const MM = { mode: 'chapter', ch: 3, ft: 'all', shown: 20 };
MM.ftLabel = { plot: '情节', character: '人物', world: '世界', relationship: '关系', item: '器物', location: '地点', custom: '自定义' };
MM.frags = [
  { ft: 'plot', kind: '事实 · 情节', text: '被雾带走的人，名字会从所有书里褪去。', conf: 0.92, src: '#3 雾中名册' },
  { ft: 'character', kind: '人物状态 · 阿雾', text: '影子比本人淡，惧怕钟声。', conf: 0.78, src: '#2 提灯的少女' },
  { ft: 'world', kind: '事实 · 世界', text: '雾港的钟每夜只响三下，第三下之后不可点灯。', conf: 0.64, src: '#1 钟声与青灯' },
  { ft: 'relationship', kind: '关系', text: '沈砚 ↔ 阿雾：互不信任的同行者。', conf: 0.55, src: '#3 雾中名册' },
];
MM.promises = [{ from: 0, to: 2, label: '残页上多出的字', closed: true }, { from: 1, to: null, label: '机枢之书的下落' }, { from: 2, to: null, label: '少女的影子' }, { from: 2, to: 3, label: '青灯为何不灭', planned: true }];
MM.toc = () => D.volumes.map((v) => `<div class="toc-vol serif">${v.title}</div>${D.chapters.filter((c) => c.volumeId === v.id).map((c) => {
  const lamp = c.n === 3 ? 'light' : c.sum >= c.sceneCount && c.sceneCount ? 'seal' : c.sum ? '' : 'none';
  return `<button class="toc-ch ${c.n === MM.ch ? 'on' : ''} ${lamp === 'none' ? 'dim' : ''}" data-mmch="${c.n}"><span class="lamp ${lamp === 'none' ? '' : lamp}"><i></i></span><em>${c.n}</em>${c.title}${c.n === 3 ? '<span class="tag light">4</span>' : ''}</button>`;
}).join('')}`).join('');
MM.spread = () => `<div class="spread">
  <section class="leaf leaf--l" id="leafL">
    <div class="leaf__h"><span class="kicker">已入册</span><h3>第 ${MM.ch} 章 · ${D.chapters[MM.ch - 1].title}</h3></div>
    <div class="mem-block canon"><span class="seal corner-seal">正史</span><b class="serif">章节摘要</b><p class="serif">雾港钟响三声，青灯老人消失；沈砚遇见提空灯笼的少女，得知“被雾带走的人，名字会从所有书里褪去”。</p></div>
    <div class="mem-block"><b class="serif">场景记忆 <span class="muted small">2/4 已确认</span></b>
      <ul class="ev"><li><span class="src">#1</span>钟声第三响，青灯熄灭 <span class="seal">正史</span></li><li><span class="src">#2</span>少女提空灯笼出现 <span class="seal">正史</span></li><li class="wet-text"><span class="src">#3</span>名册能自行增删名字 <span class="cmark cmark--wet">稿</span></li><li class="muted"><span class="src">#4</span>尚无摘要</li></ul></div>
    <div class="mem-block"><b class="serif">变化</b>
      <div class="chg" data-ft="character"><span class="glyph-s">人</span>沈砚 <span class="muted">阶段二 · 抄书人</span> → <b>阶段三 · 寻名者</b></div>
      <div class="chg" data-ft="location"><span class="glyph-s">地</span>雾港城 <span class="muted">危险 中</span> → <b>危险 高</b></div>
      <div class="chg" data-ft="world"><span class="glyph-s">界</span>影随灯生 <span class="muted">未揭示</span> → <b>部分揭示</b></div></div>
    <div class="mem-block"><b class="serif">读者可见信息</b><p class="small">青灯老人是第一个“被雾带走”的人；阿雾认得名册上的字。</p></div>
    <div id="collected"></div>
  </section>
  <div class="gutter"><i></i><i></i><i></i><i></i><i></i><i></i></div>
  <section class="leaf leaf--r">
    <div class="leaf__h"><span class="kicker">页边待收</span><span class="small muted">来自本章草稿摘要与草稿事实；收录 = 确认为正史</span></div>
    <div class="frags" id="frags">${MM.frags.map((f, i) => `<div class="frag drift" data-ft="${f.ft}" data-i="${i}" style="--conf:${f.conf}"><div class="kind">${f.kind} · 来自 ${f.src}</div><div class="txt">${f.text}</div><div class="foot"><span>可信</span><span class="conf"><i></i></span><span>${Math.round(f.conf * 100)}%</span><span class="acts"><button class="btn ghost sm" data-frag="shelve">搁置</button><button class="btn seal sm" data-frag="collect">收录</button></span></div></div>`).join('')}</div>
  </section>
</div>
<div class="threads paper"><div class="threads__h"><b class="serif">伏笔线</b><span class="small muted">来自 SceneHandoff 的「开启的伏笔 / 收束的伏笔」；系上的已收束，垂下的仍悬着</span></div><svg class="threads__svg" id="threadsSvg" viewBox="0 0 800 200"></svg><div class="threads__axis"><span>第 1 章</span><span>第 2 章</span><span>第 3 章</span><span>第 4 章</span><span>第 5 章</span></div></div>`;
MM.index = () => {
  const facts = Array.from({ length: 60 }, (_, i) => ({ ft: Object.keys(MM.ftLabel)[i % 7], ch: 1 + ((i * 13) % 81), text: D.sent[i % D.sent.length], canon: i % 9 === 4 ? 'draft' : 'confirmed', conf: 0.5 + ((i * 7) % 50) / 100 })).filter((f) => MM.ft === 'all' || f.ft === MM.ft);
  const total = MM.ft === 'all' ? Object.values(D.factCounts).reduce((a, b) => a + b, 0) : D.factCounts[MM.ft];
  return `<div class="fact-head"><div class="fact-types">${[['all', '全部', Object.values(D.factCounts).reduce((a, b) => a + b, 0)], ...Object.entries(D.factCounts).map(([k, n]) => [k, MM.ftLabel[k], n])].map(([k, l, n]) => `<button class="${MM.ft === k ? 'on' : ''}" data-mmft="${k}"><b>${n}</b>${l}</button>`).join('')}</div><input class="ro-search" placeholder="搜索事实内容或涉及实体"></div>
    <div class="fact-list paper">${facts.slice(0, MM.shown).map((f) => `<div class="fact-row ${f.canon === 'draft' ? 'wet-text' : ''}"><span class="glyph-s">${MM.ftLabel[f.ft][0]}</span><span class="serif grow">${f.text}</span><span class="tag">第 ${f.ch} 章</span>${U.canon(f.canon)}</div>`).join('')}</div>
    <div class="row-actions"><span class="small muted">共 ${total.toLocaleString()} 条 · 已显示 ${Math.min(MM.shown, facts.length)} 条</span><button class="btn sm" data-mmmore>再显示 20 条</button></div>`;
};
V.memory = () => V.shell('memory', `
${V.moduleHead('执笔创作 · 新页面', '记忆册', '书灵记得的一切：已确认的摘要、变化、事实与伏笔，以及等你收录的碎片。', '<div class="seg"><button data-mmmode="chapter" class="' + (MM.mode === 'chapter' ? 'on' : '') + '">按章翻阅</button><button data-mmmode="index" class="' + (MM.mode === 'index' ? 'on' : '') + '">事实索引</button></div>', `${D.chapters.length} 章的册目按卷分组，点灯表示状态（朱=本章摘要已入正史，紫=有待收碎片，空=尚无）。「事实索引」按 Fact.type 计数，${Object.values(D.factCounts).reduce((a, b) => a + b, 0).toLocaleString()} 条事实分批显示。<span class="proto-note future">原型 · 导航位置待确认</span>`)}
<div class="mem-grid ${MM.mode === 'index' ? 'is-index' : ''}">
  <nav class="mem-toc paper"><div class="kicker">册目</div><div class="mem-toc__list">${MM.toc()}</div></nav>
  <div class="mem-book">${MM.mode === 'chapter' ? MM.spread() : MM.index()}</div>
  <aside class="mem-side paper">
    <div class="kicker">书灵最近翻阅</div><p class="small muted">每次生成前的上下文快照，悬停可看她读了哪几页。</p>
    <div class="snap"><b class="serif">第 3 章 · 场景上下文</b><span class="small muted">11-30 23:08 · 引用 6 页</span></div>
    <div class="snap"><b class="serif">卷宗补全</b><span class="small muted">11-30 21:40 · 引用 5 页</span></div>
    <hr class="gold-rule"><div class="kicker">记忆统计</div>
    <div class="mem-stats"><div><b id="mmCanon">1,046</b><span>正史事实</span></div><div><b id="mmPend">4</b><span>待收碎片</span></div><div><b>11</b><span>悬着的伏笔</span></div></div>
  </aside>
</div>`, { mood: 'draft', count: 4, moodText: '4 片记忆待收' });

MM.threads = () => {
  const svg = $('#threadsSvg'); if (!svg) return; const x = (i) => 80 + i * 160;
  svg.innerHTML = MM.promises.map((p, i) => {
    const y = 40 + i * 40, x0 = x(p.from);
    if (p.to != null) { const x1 = x(p.to); return `<path class="${p.closed ? 'thread-path' : ''}" style="--len:400;animation-delay:${i * 150}ms" d="M${x0} ${y} C${x0 + 40} ${y - 12},${x1 - 40} ${y - 12},${x1} ${y}" stroke="var(--gold)" fill="none" stroke-width="1.4" ${p.closed ? '' : 'stroke-dasharray="4 5"'}/><circle cx="${x0}" cy="${y}" r="3" fill="var(--gold)"/>${p.closed ? `<circle cx="${x1}" cy="${y}" r="4" fill="none" stroke="var(--seal)" stroke-width="1.5"/>` : `<circle cx="${x1}" cy="${y}" r="3" fill="none" stroke="var(--gold)"/>`}<text x="${(x0 + x1) / 2}" y="${y - 20}" text-anchor="middle">${p.label}${p.closed ? ' · 已收束' : ' · 计划在此收束'}</text>`; }
    return `<path class="thread-path" style="--len:400;animation-delay:${i * 150}ms" d="M${x0} ${y} C${x0 + 120} ${y},${x0 + 200} ${y + 4},${x0 + 250} ${y + 14}" stroke="var(--gold)" fill="none" stroke-width="1.4"/><circle cx="${x0}" cy="${y}" r="3" fill="var(--gold)"/><text x="${x0 + 10}" y="${y - 7}">${p.label} · 仍悬着</text>`;
  }).join('');
};
A.enter_memory = () => { MM.threads(); $('#view-memory .toc-ch.on')?.scrollIntoView({ block: 'center' }); };
MM.re = () => { $('#view-memory').innerHTML = V.memory(); A.enter_memory(); };
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-memory')) return;
  const m = e.target.closest('[data-mmmode]'); if (m) { MM.mode = m.dataset.mmmode; MM.re(); }
  const ft = e.target.closest('[data-mmft]'); if (ft) { MM.ft = ft.dataset.mmft; MM.shown = 20; MM.re(); }
  if (e.target.closest('[data-mmmore]')) { MM.shown += 20; MM.re(); }
  const ch = e.target.closest('[data-mmch]'); if (ch) { MM.ch = +ch.dataset.mmch; MM.mode = 'chapter'; MM.re(); replay($('.spread'), 'anim-page-turn'); }
  const fb = e.target.closest('[data-frag]'); if (!fb) return;
  const frag = fb.closest('.frag'), f = MM.frags[frag.dataset.i];
  if (fb.dataset.frag === 'shelve') { frag.classList.toggle('shelved'); fb.textContent = frag.classList.contains('shelved') ? '取回' : '搁置'; return; }
  const target = $('#collected'), fr = frag.getBoundingClientRect(), tr = target.getBoundingClientRect();
  frag.classList.remove('drift'); frag.style.setProperty('--tx', `${tr.left - fr.left}px`); frag.style.setProperty('--ty', `${tr.top - fr.top}px`);
  frag.classList.add('anim-collect'); await wait(650); frag.remove();
  const block = document.createElement('div'); block.className = 'mem-block anim-drop-in';
  block.innerHTML = `<b class="serif">${f.kind}</b><p class="serif small">${f.text}</p><span class="seal corner-seal">正史</span>`;
  target.appendChild(block); await wait(380); stampOn($('.seal', block));
  $('#mmCanon').textContent = (parseInt($('#mmCanon').textContent.replace(/,/g, '')) + 1).toLocaleString(); $('#mmPend').textContent = Math.max(0, +$('#mmPend').textContent - 1);
});
document.addEventListener('mouseover', (e) => {
  if (!e.target.closest('#view-memory')) return;
  const snap = e.target.closest('.snap');
  $$('#view-memory .ref-hi').forEach((el) => el.classList.remove('ref-hi'));
  if (snap) { $$('#leafL .mem-block').slice(0, 2).forEach((el) => el.classList.add('ref-hi')); $('#frags .frag')?.classList.add('ref-hi'); }
});
