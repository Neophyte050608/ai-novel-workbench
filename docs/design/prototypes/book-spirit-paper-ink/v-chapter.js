/* 章节执笔：结构对齐 ChapterWorkspace（章节切换 / 写作流·章节正文·章节摘要·版本记录·概览 / 书灵旁注） */
const CH = { sel: 3, tab: 'flow', vol: { v1: true }, filter: 'all', q: '', scene: 3, sceneTab: 'plan', sceneFilter: 'all' };
CH.ch = () => D.chapters[CH.sel - 1];
CH.dots = (c) => {
  const st = (n, tot) => (tot === 0 ? 'empty' : n >= tot ? 'canon' : n > 0 ? 'draft' : 'blocked');
  return `<span class="ch-dots" title="场景正文 ${c.body}/${c.sceneCount} · 摘要 ${c.sum}/${c.sceneCount} · 交接 ${c.hand}/${c.sceneCount} · 当前正文${c.hasCurrent ? '有' : '无'}"><i class="${st(c.body, c.sceneCount)}"></i><i class="${st(c.sum, c.sceneCount)}"></i><i class="${st(c.hand, c.sceneCount)}"></i><i class="${c.hasCurrent ? 'canon' : 'empty'}"></i></span>`;
};
CH.statusText = { done: '已完成', reviewing: '审阅中', draft: '草稿', generating: '生成中', archived: '归档' };
CH.pass = (c) => (CH.filter === 'all' || (CH.filter === 'blocked' && c.blocked) || (CH.filter === 'writing' && c.status !== 'done') || (CH.filter === 'drafts' && c.pendingDrafts))
  && (!CH.q || String(c.n) === CH.q || c.title.includes(CH.q));
CH.list = () => D.volumes.map((v) => {
  const cs = D.chapters.filter((c) => c.volumeId === v.id), shown = cs.filter(CH.pass);
  if (!shown.length) return '';
  const open = CH.vol[v.id] || CH.q || CH.filter !== 'all', done = cs.filter((c) => c.hasCurrent).length, blocked = cs.filter((c) => c.blocked).length;
  return `<div class="ch-vol ${open ? '' : 'is-folded'}"><button class="ch-vol__h" data-vol="${v.id}"><span class="serif">${v.title}</span><span class="small muted">第 ${v.from}–${v.to} 章 · 正文 ${done}/${cs.length}${blocked ? ` · <b class="seal-text">${blocked} 阻塞</b>` : ''}</span><span class="ch-vol__bar"><i style="width:${(done / cs.length) * 100}%"></i></span><i class="chev"></i></button>
    ${open ? shown.map((c) => `<button class="ch-row ${c.n === CH.sel ? 'on' : ''} ${c.blocked ? 'blocked' : ''}" data-chn="${c.n}"><span class="ch-n serif">${c.n}</span><span class="ch-t">${c.title}${c.pendingDrafts ? `<i class="ch-ai" title="${c.pendingDrafts} 份待审草稿"></i>` : ''}</span>${CH.dots(c)}</button>`).join('') : ''}</div>`;
}).join('') || '<div class="ro-empty"><b class="serif">当前筛选无结果</b><button class="btn sm" data-ch-clear>查看全部章节</button></div>';

CH.sceneLamps = (s) => `<span class="lamp ${s.plan ? 'lit' : ''}"><i></i>计划</span><span class="lamp ${s.body ? 'lit' : ''}"><i></i>正文</span><span class="lamp ${s.sum === 'confirmed' ? 'seal' : s.sum === 'draft' ? '' : 'miss'}"><i></i>摘要</span><span class="lamp ${s.hand === 'confirmed' ? 'seal' : s.hand === 'draft' ? '' : 'miss'}"><i></i>交接</span>`;
CH.planFields = [['goal', '场景目标'], ['outline', '大纲'], ['conflict', '冲突'], ['choice', '选择'], ['consequence', '后果'], ['readerPromise', '对读者的承诺'], ['readerPayoff', '兑现'], ['nextHook', '下一场钩子']];
CH.handFields = [['readerKnows', '读者已知', '青灯老人消失；少女提着空灯笼。'], ['actualChanges', '实际变化', '沈砚的名字被夜巡司记录。'], ['openQuestions', '悬而未决', '少女为何不怕雾？'], ['promisesOpened', '开启的伏笔', '少女的影子比本人淡。'], ['promisesClosed', '收束的伏笔', ''], ['nextSceneMust', '下一场必须', '交代名册库的位置。'], ['riskNotes', '风险提示', '与「影随灯生」规则可能冲突。']];

CH.flow = () => {
  const ss = D.scenes.filter((s) => CH.sceneFilter === 'all' || (CH.sceneFilter === 'no-summary' && s.sum !== 'confirmed') || (CH.sceneFilter === 'no-handoff' && s.hand !== 'confirmed') || (CH.sceneFilter === 'no-body' && !s.body) || (CH.sceneFilter === 'blocked' && (s.sum !== 'confirmed' || s.hand !== 'confirmed')));
  const s = D.scenes[CH.scene - 1];
  const tabs = [['plan', '计划'], ['version', '正文'], ['summary', '摘要'], ['handoff', '交接']];
  let body;
  if (CH.sceneTab === 'plan') { const f = s.planF || D.scenes[0].planF; body = `<div class="plan-grid">${CH.planFields.map(([k, l]) => `<div class="plan-f ${f[k] ? '' : 'empty'}"><span>${l}</span><p class="serif">${f[k] || '未填写'}</p></div>`).join('')}</div>`; }
  else if (CH.sceneTab === 'version') body = `<div class="ver ${s.aiCurrent ? 'from-ai' : ''} current"><span class="bookmark"></span><div class="ver__h"><b class="serif">场景正文 · 当前</b><span class="src">${s.aiCurrent ? '灵' : '笔'}</span></div><div class="small muted">${s.words.toLocaleString()} 字 · ${s.aiCurrent ? 'AI 润色后由作者设为当前' : '作者手写'}</div><p class="serif ver-prev">${D.sent.slice(0, 3).join('')}</p></div><div class="ver"><div class="ver__h"><b class="serif">更早版本</b><span class="src">笔</span></div><div class="small muted">${(s.words - 210).toLocaleString()} 字</div><div class="ver__a"><button class="btn sm">设为当前正文</button></div></div>`;
  else if (CH.sceneTab === 'summary') body = s.sum === 'none' ? '<div class="ro-empty"><b class="serif">还没有场景摘要</b><span class="small muted">确认摘要后，本章才能稳定汇总章节摘要。</span><button class="btn sm ink">新增摘要</button></div>' : `<div class="paper sum-card ${s.sum === 'draft' ? 'wet' : ''}">${s.sum === 'confirmed' ? '<span class="seal corner-seal">正史</span>' : '<span class="lamp" style="position:absolute;right:12px;top:12px"><i></i>草稿 · 不作为可靠上下文</span>'}<b class="serif">场景摘要</b><p class="serif">${D.sent[CH.scene + 2]}</p>
      <dl class="kv"><div><dt>关键事件</dt><dd>钟声第三响 · 名册翻动</dd></div><div><dt>人物变化</dt><dd>阿雾：暴露雾裔身份</dd></div><div><dt>地点变化</dt><dd>名册库：守卫换班</dd></div><div><dt>新增事实</dt><dd>名册能自行增删名字</dd></div><div><dt>读者可见信息</dt><dd>阿雾认得名册上的字</dd></div></dl>
      ${s.sum === 'draft' ? '<div style="text-align:right;margin-top:8px"><button class="btn seal sm" data-confirm-sum>确认为正史</button></div>' : ''}</div>`;
  else body = s.hand === 'none' ? '<div class="ro-empty"><b class="serif">还没有场景交接</b><span class="small muted">交接用于提醒下一场必须接住的变化、悬念和风险。</span><button class="btn sm ink">新增交接</button></div>' : `<div class="hand-grid ${s.hand === 'draft' ? 'wet' : ''}">${CH.handFields.map(([, l, v]) => `<div class="plan-f ${v ? '' : 'empty'}"><span>${l}</span><p class="serif">${v || '未填写'}</p></div>`).join('')}</div>`;
  return `<div class="sc-filter lt-chips">${[['all', '全部'], ['blocked', '有阻塞'], ['no-body', '缺正文'], ['no-summary', '缺摘要'], ['no-handoff', '缺交接']].map(([k, l]) => `<button data-scf="${k}" class="${CH.sceneFilter === k ? 'on' : ''}">${l}</button>`).join('')}<span class="grow"></span><button class="btn sm">新增场景</button></div>
    <div class="sc-strip">${ss.map((x, i) => `${i ? `<svg class="sc-thread ${ss[i - 1].hand === 'confirmed' ? '' : 'dash'}" viewBox="0 0 40 20"><path d="M0 10 C14 0,26 20,40 10"/></svg>` : ''}<button class="sc-slip paper ${x.n === CH.scene ? 'on' : ''}" data-scn="${x.n}"><span class="kicker">#${x.n} · ${x.pov}</span><b class="serif">${x.title}</b><span class="sc-lamps">${CH.sceneLamps(x)}</span></button>`).join('')}</div>
    <div class="sc-det">
      <div class="det-h"><div class="grow"><h3 class="serif">#${s.n} ${s.title}</h3><div class="info-tags"><span><i>POV</i>${s.pov}</span><span><i>地点</i>${s.loc}</span><span><i>故事时间</i>${s.time}</span><span><i>当前计划</i>${s.plan ? '计划 v1' : '—'}</span><span><i>当前正文</i>${s.body ? `${s.words} 字` : '—'}</span></div></div><button class="btn sm">编辑场景</button></div>
      <div class="det-tabs">${tabs.map(([k, l]) => `<button class="${k === CH.sceneTab ? 'on' : ''}" data-sct="${k}">${l}</button>`).join('')}</div>
      <div class="det-body">${body}</div>
    </div>`;
};
CH.bodyTab = () => `<article class="cw-paper paper"><div class="cw-meta small muted">当前章节正文 · 2,184 字 · <span class="src from-ai-src">灵</span> AI 润色后设为当前</div>
  <div class="cw-text" contenteditable="true" spellcheck="false">${D.sent.slice(0, 4).join('')}\n\n${D.sent.slice(4, 8).join('')}\n\n“你也听见了？”身后有人问。\n\n沈砚回头，看见一个提着空灯笼的少女。她的影子落在雾里，比她本人要淡一些。</div>
  <div class="cw-foot"><label class="small"><input type="checkbox" checked> 保存后设为当前正文</label><input class="cw-sum" placeholder="本次修改说明（可选）"><button class="btn ink">保存为新版本</button></div></article>
  <div class="assemble paper"><b class="serif">从场景装配</b><span class="small muted">把 4 个场景的当前正文装订成一个新的章节版本</span><label class="small"><input type="checkbox"> 含场景标题</label><label class="small"><input type="checkbox"> 装配后设为当前</label><span class="seal-text small">1 个硬阻塞未解决</span><button class="btn" disabled>装配</button></div>`;
CH.sumTab = () => `<div class="sum-list"><div class="paper sum-card"><span class="seal corner-seal">正史</span><b class="serif">章节摘要 · 当前</b><p class="serif">${D.sent[0]}${D.sent[3]}${D.sent[8]}</p><dl class="kv"><div><dt>关键事件</dt><dd>钟声三响；青灯熄灭；少女现身</dd></div><div><dt>人物变化</dt><dd>沈砚 → 寻名者</dd></div><div><dt>新增事实</dt><dd>3 条</dd></div></dl></div>
  <div class="paper sum-card wet"><span class="lamp" style="position:absolute;right:12px;top:12px"><i></i>草稿</span><b class="serif">由场景摘要汇总 · 11-30</b><p class="serif">${D.sent[2]}${D.sent[5]}</p><div style="text-align:right"><button class="btn seal sm" data-confirm-sum>确认为正史</button></div></div></div>
  <div class="row-actions"><button class="btn">从场景摘要汇总</button><button class="btn ghost">新增章节摘要</button><span class="small muted">汇总得到的是草稿；确认摘要不会自动写入事实或人物状态。</span></div>`;
CH.verTab = () => `<div class="ver-stack">${[['v5', '灵', 'AI 润色 · 11-30 23:10', 2184, 1], ['v4', '笔', '场景装配 · 11-30 20:02', 2051], ['v3', '笔', '手写修订 · 11-29', 1990], ['v2', '卷', '导入初稿 · 11-20', 1730]].map(([id, src, note, w, cur]) => `<div class="ver ${cur ? 'current' : ''} ${src === '灵' ? 'from-ai' : ''}">${cur ? '<span class="bookmark"></span>' : ''}<div class="ver__h"><b class="serif">${id}</b><span class="src">${src}</span></div><div class="small muted">${note} · ${w.toLocaleString()} 字</div><div class="ver__a">${cur ? '<span class="tag gold">当前正文</span>' : '<button class="btn sm">预览</button> <button class="btn sm">设为当前</button>'}</div></div>`).join('')}</div><p class="small muted">版本超过 10 个时按日期分段折叠。</p>`;
CH.overTab = (c) => `<dl class="kv kv--wide"><div><dt>章节标题</dt><dd>${c.title}</dd></div><div><dt>计划标题</dt><dd>${c.title}（计划）</dd></div><div><dt>所属卷</dt><dd>${D.volumes.find((v) => v.id === c.volumeId).title}</dd></div><div><dt>排序</dt><dd>${c.n}</dd></div><div><dt>状态</dt><dd>${CH.statusText[c.status]}</dd></div><div><dt>字数</dt><dd>${c.words.toLocaleString()}</dd></div></dl>${U.reading('goal', '章节目标', c.goal || '')}`;

V.chapter = () => {
  const c = CH.ch();
  const tabs = [['flow', '写作流'], ['body', '章节正文'], ['summaries', '章节摘要'], ['versions', '版本记录'], ['overview', '概览']];
  const main = { flow: CH.flow, body: CH.bodyTab, summaries: CH.sumTab, versions: CH.verTab, overview: () => CH.overTab(c) }[CH.tab]();
  return V.shell('chapters', `
${V.moduleHead('执笔创作', '章节写作', '在第 N 章内完成场景计划、场景正文、摘要交接、章节装配和章节摘要闭环。', '<button class="btn ink">新增章节</button>', `${D.chapters.length} 章按卷分组，默认只展开当前卷；每章一行，四个小点依次是「场景正文 / 摘要 / 交接 / 当前正文」（朱=齐全，墨=部分，空=无），阻塞章左侧有朱线，有待审草稿的章带一点紫光。可输入章号直达。`)}
<div class="ch-layout">
  <aside class="ch-col paper">
    <input class="ro-search" id="chQ" placeholder="章号或标题，如 47" value="${U.esc(CH.q)}">
    <div class="lt-chips">${[['all', '全部'], ['blocked', '有阻塞'], ['writing', '未完成'], ['drafts', '有草稿']].map(([k, l]) => `<button data-chf="${k}" class="${CH.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="ch-legend small muted"><span class="ch-dots"><i class="canon"></i><i class="draft"></i><i class="blocked"></i><i class="empty"></i></span>正文·摘要·交接·当前</div>
    <div class="ch-list" id="chList">${CH.list()}</div>
  </aside>
  <section class="ch-main paper">
    <div class="det-h"><div class="grow"><h2>第 ${c.n} 章 · ${c.title}</h2>
      <div class="info-tags"><span><i>状态</i>${CH.statusText[c.status]}</span><span><i>当前正文</i>${c.hasCurrent ? 'v5' : '无'}</span><span><i>场景正文</i>${c.body}/${c.sceneCount}</span><span><i>已确认摘要</i>${c.sum}/${c.sceneCount}</span><span><i>交接</i>${c.hand}/${c.sceneCount}</span></div></div>
      <button class="btn sm">编辑元信息</button><button class="btn sm ghost">删除</button></div>
    <div class="det-tabs big">${tabs.map(([k, l]) => `<button class="${k === CH.tab ? 'on' : ''}" data-cht="${k}">${l}</button>`).join('')}</div>
    <div class="ch-body page-turn" id="chBody">${main}</div>
  </section>
  <aside class="ch-side">
    <button class="light-card draft-entry"><b class="serif">待处理草稿 ${c.pendingDrafts || 0}</b><span class="small">${c.pendingDrafts ? '场景三正文润色 · 章节摘要汇总' : '暂无当前章节或场景的待审草稿'}</span></button>
    <div class="paper pad note">
      <div class="kicker">书灵旁注</div>
      <b class="serif">本章目标</b><p class="small">${c.goal || '<span class="muted">未填写章节目标</span>'}</p>
      <b class="serif">装配硬阻塞</b>${c.blocked ? '<ul class="issues hard"><li data-goto-scene="4" data-st="summary">#4 天亮之前：缺场景摘要</li><li data-goto-scene="4" data-st="handoff">#4 天亮之前：缺交接</li></ul>' : '<p class="small muted">没有硬阻塞。</p>'}
      <b class="serif">软提醒</b><ul class="issues"><li data-goto-scene="3" data-st="summary">#3 雾中名册：摘要未确认，不会作为可靠上下文</li></ul>
      <b class="serif">下一步建议</b><div class="next"><button class="btn sm" data-goto-scene="4" data-st="summary">为 #4 写摘要</button><button class="btn sm" data-goto-scene="3" data-st="summary">确认 #3 摘要</button></div>
    </div>
  </aside>
</div>`, { mood: 'draft', count: 2, moodText: '本章 2 份草稿待审' });
};
CH.rerender = (turn) => { $('#view-chapter').innerHTML = V.chapter(); if (turn) { const b = $('#chBody'); replay(b, 'anim-page-turn'); const s = document.createElement('i'); s.className = 'page-sweep'; b.appendChild(s); setTimeout(() => s.remove(), 550); } $('#chList .ch-row.on')?.scrollIntoView({ block: 'nearest' }); };
A.enter_chapter = () => CH.rerender();
document.addEventListener('input', (e) => { if (e.target.id === 'chQ') { CH.q = e.target.value.trim(); $('#chList').innerHTML = CH.list(); const n = +CH.q; if (n >= 1 && n <= D.chapters.length) $(`#chList [data-chn="${n}"]`)?.scrollIntoView({ block: 'center' }); } });
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view-chapter')) return;
  const v = e.target.closest('[data-vol]'); if (v) { CH.vol[v.dataset.vol] = !CH.vol[v.dataset.vol]; $('#chList').innerHTML = CH.list(); }
  const r = e.target.closest('[data-chn]'); if (r) { CH.sel = +r.dataset.chn; CH.vol[CH.ch().volumeId] = true; CH.rerender(true); }
  const f = e.target.closest('[data-chf]'); if (f) { CH.filter = f.dataset.chf; $$('[data-chf]').forEach((b) => b.classList.toggle('on', b === f)); $('#chList').innerHTML = CH.list(); }
  const t = e.target.closest('[data-cht]'); if (t) { CH.tab = t.dataset.cht; CH.rerender(true); }
  const sc = e.target.closest('[data-scn]'); if (sc) { CH.scene = +sc.dataset.scn; CH.rerender(); }
  const st = e.target.closest('[data-sct]'); if (st) { CH.sceneTab = st.dataset.sct; CH.rerender(); }
  const sf = e.target.closest('[data-scf]'); if (sf) { CH.sceneFilter = sf.dataset.scf; CH.rerender(); }
  const g = e.target.closest('[data-goto-scene]'); if (g) { CH.tab = 'flow'; CH.scene = +g.dataset.gotoScene; CH.sceneTab = g.dataset.st; CH.sceneFilter = 'all'; CH.rerender(true); const d = $('.sc-det'); d.scrollIntoView({ behavior: 'smooth', block: 'center' }); replay(d, 'just-inked'); }
  if (e.target.closest('[data-ch-clear]')) { CH.filter = 'all'; CH.q = ''; CH.rerender(); }
  const cs = e.target.closest('[data-confirm-sum]');
  if (cs) { const card = cs.closest('.sum-card'); card.classList.remove('wet'); $('.lamp', card)?.remove(); const seal = document.createElement('span'); seal.className = 'seal corner-seal'; seal.textContent = '正史'; card.appendChild(seal); stampOn(seal); cs.parentElement.innerHTML = '<span class="small muted">已入正史。事实与人物状态仍需在记忆册中单独收录。</span>'; }
});
