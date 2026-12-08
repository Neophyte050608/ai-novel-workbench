/* ---------- 外壳 ---------- */
const VIEWS = ['lang', 'shelf', 'create', 'dossier', 'prep', 'planning', 'chapter', 'scenes', 'chars', 'locs', 'rel', 'world', 'settings', 'memory'];

function render() {
  const ava = $('#brandAva');
  if (ava) ava.src = U.img('avatar');
  $('#view-lang').innerHTML = V.lang();
  $('#view-shelf').innerHTML = V.shelf();
  VIEWS.slice(2).forEach((v) => {
    const el = $(`#view-${v}`);
    if (el && V[v]) el.innerHTML = V[v]();
  });
}

function go(view) {
  let target = view;
  if (view.startsWith('world:')) {
    WD.kind = view.split(':')[1];
    target = 'world';
  }
  if (!VIEWS.includes(target)) target = 'lang';
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === target));
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === `view-${target}`));
  if (target === 'shelf') $('#view-shelf').innerHTML = V.shelf();
  else if (target !== 'lang' && V[target]) $(`#view-${target}`).innerHTML = V[target]();
  history.replaceState(null, '', `${location.search}#${target}`);
  window.scrollTo({ top: 0 });
  A[`enter_${target}`]?.();
  window.BS?.onViewChange?.(target);
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-view]'); if (t) { go(t.dataset.view); return; }
  const g = e.target.closest('[data-goto]');
  if (g) {
    const v = V.navView[g.dataset.goto];
    v ? go(v) : toast('该模块沿用统一纸墨结构');
    return;
  }
  const r = e.target.closest('[data-replay]'); if (r) A[`demo_${r.dataset.replay}`]?.();
  if (e.target.closest('[data-action=new-book-ai]')) { CR.mode = 'ai'; go('create'); return; }
  if (e.target.closest('[data-action=new-book-manual]')) { CR.mode = 'manual'; go('create'); return; }
  const ld = e.target.closest('[data-lang-demo]');
  if (ld) {
    if (ld.dataset.langDemo === 'inline') { go('dossier'); DZ.fullEdit = true; DZ.dirty = false; DZ.rerender(); }
    else if (ld.dataset.langDemo === 'studio') { PR.stage = 'world'; PR.beat = 3; go('prep'); }
    else if (ld.dataset.langDemo === 'rel-omni') { RG.mode = 'omni'; RG.viewMode = 'graph'; RG.showGhost = true; RG.focusKey = 'character:c0'; RG.sel = null; go('rel'); }
    else if (ld.dataset.langDemo === 'chapter-ai') { CH.tab = 'flow'; CH.sceneTab = 'version'; go('chapter'); }
    else if (ld.dataset.langDemo === 'v7-slip') { if (window.BS) { BS.mode = 'desk'; BS.open = true; BS.renderDock(); } }
    else if (ld.dataset.langDemo === 'v7-whisper') { window.BS?.whisperMsg('第 3 章 #3 草案已成 · 点此铺开灵光夹页伴写', '夹页', () => BS.openSheet('chapter-draft')); }
    else if (ld.dataset.langDemo === 'v7-l1') { CH.tab = 'flow'; CH.sceneTab = 'version'; go('chapter'); setTimeout(() => BS.whisperMsg('按住我直接拖到下方正文上松手，或用鼠标划选任意句子', '拖放指读'), 180); }
    else if (ld.dataset.langDemo === 'v7-l2') { BS.openSheet('chapter-draft'); }
    else if (ld.dataset.langDemo === 'v7-l3') { PR.stage = 'world'; PR.mode = 'board'; PR.unfoldId = null; go('prep'); }
    else if (ld.dataset.langDemo === 'standard') RG.openRelDialog(D.relationships[0]);
    else if (ld.dataset.langDemo === 'danger') U.confirmDanger('确认删除记录？', '这是朱砂破坏性确认弹窗示例，用于删除小说、章节、实体或关系前的二次防误触。', () => toast('已演示破坏性操作确认'));
  }
});

$('#themeBtn').onclick = () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeBtn').textContent = dark ? '昼读' : '夜读';
};
$('#motionBtn').onclick = () => {
  const on = document.body.classList.toggle('reduce');
  $('#motionBtn').textContent = `减弱动效：${on ? '开' : '关'}`;
};

/* ---------- 动效词汇演示 ---------- */
A.demo_settle = async () => {
  const s = $('#mo-settle');
  s.innerHTML = '<div class="light-card mini serif">雾是遮蔽，也是庇护。</div>';
  await wait(700);
  const c = s.firstChild; c.classList.add('ink-settled'); replay(c, 'anim-ink-settle');
  const b = document.createElement('i'); b.className = 'ink-bloom'; c.appendChild(b);
};
A.demo_dissipate = async () => {
  const s = $('#mo-dissipate');
  s.innerHTML = '<div class="light-card mini serif">少女其实是师尊。</div>';
  await wait(600);
  motes(s, s.firstChild, 12); s.firstChild.classList.add('anim-dissipate');
};
A.demo_stamp = async () => {
  const s = $('#mo-stamp');
  s.innerHTML = '<div class="paper pad mini serif" style="position:relative">青灯老人消失<span class="seal corner-seal" style="opacity:0">正史</span></div>';
  await wait(400);
  const seal = $('.seal', s); seal.style.opacity = 1; stampOn(seal);
};
A.demo_lamp = async () => {
  const s = $('#mo-lamp');
  s.innerHTML = '<div style="display:flex;flex-direction:column;gap:10px"><span class="lamp"><i></i>人物档案 · 0</span><span class="lamp"><i></i>器物 · 0</span></div>';
  await wait(500);
  const l = $$('.lamp', s); l[0].classList.add('lit'); replay(l[0], 'anim-lamp'); l[0].lastChild.textContent = '人物档案 · 1';
  await wait(300); l[1].classList.add('lit'); replay(l[1], 'anim-lamp'); l[1].lastChild.textContent = '器物 · 1';
};
A.demo_turn = () => {
  const s = $('#mo-turn');
  const n = (A._turn = ((A._turn || 0) % 3) + 1);
  s.innerHTML = `<div class="paper pad mini page-turn serif anim-page-turn">第${'一二三'[n - 1]}章<br><span class="small muted">雾从海上来……</span><i class="page-sweep"></i></div>`;
};
A.demo_condense = () => {
  const s = $('#mo-condense');
  if (!s.firstChild) s.innerHTML = `<div class="condense"><div class="halo"></div><img src="${U.img('empty')}" alt=""><span></span><span></span><span></span><span></span><span></span><div class="core"></div></div>`;
  s.firstChild.classList.toggle('running');
};
A.demo_reveal = () => {
  const s = $('#mo-reveal');
  s.innerHTML = '<div class="light-card mini serif"></div>';
  inkText(s.firstChild, '被雾带走的人，\n名字会从所有书里褪去。');
};
A.demo_thread = () => {
  const s = $('#mo-thread');
  s.innerHTML = `<svg viewBox="0 0 180 110" style="width:100%;height:100%"><rect x="8" y="14" width="56" height="26" rx="3" fill="var(--paper)" stroke="var(--line-strong)"/><text x="36" y="31" font-size="11" text-anchor="middle" fill="var(--ink)">「沈砚」</text>
    <rect x="110" y="70" width="62" height="26" rx="3" fill="var(--paper)" stroke="var(--gold)"/><text x="141" y="87" font-size="11" text-anchor="middle" fill="var(--ink)">人物·阶段三</text>
    <path class="thread-path" style="--len:180" d="M64 27 C110 27,90 83,110 83" stroke="var(--gold)" stroke-width="1.5" fill="none"/></svg>`;
};
A.demo_snap = async () => {
  const s = $('#mo-snap');
  s.innerHTML = `<svg viewBox="0 0 180 60" style="width:86%"><path class="flow-line" d="M0 30 C40 10,70 50,90 30" stroke="var(--light)" stroke-width="2" fill="none"/><path class="flow-line" d="M90 30 C110 10,140 50,180 30" stroke="var(--light)" stroke-width="2" fill="none"/></svg>`;
  await wait(1100);
  const [l, r] = $$('path', s);
  [l, r].forEach((p) => { p.classList.remove('flow-line'); p.style.stroke = 'var(--seal)'; p.style.transformOrigin = '90px 30px'; });
  l.classList.add('snap-left'); r.classList.add('snap-right');
};
A.demo_riffle = () => {
  const s = $('#mo-riffle');
  s.innerHTML = '<div class="sources" style="padding:10px;justify-content:center"></div>';
  [['卷', '小说卷宗'], ['章', '第三章摘要'], ['人', '沈砚 · 阶段三'], ['地', '雾港城'], ['界', '影随灯生']].forEach(([g, t], i) => {
    const el = document.createElement('span');
    el.className = 'src-slip anim-riffle'; el.style.animationDelay = `${i * 140}ms`;
    el.innerHTML = `<b>${g}</b>${t}`; s.firstChild.appendChild(el);
  });
};
A.enter_lang = () => ['settle', 'dissipate', 'stamp', 'lamp', 'turn', 'reveal', 'thread', 'riffle'].forEach((k, i) => setTimeout(() => A[`demo_${k}`](), i * 120));

/* ---------- 书架 ---------- */
function selectBook(id) {
  const b = V.books.find((x) => x.id === id) || V.books[0];
  if (!b) return;
  $$('.spine').forEach((s) => s.classList.toggle('on', s.dataset.book === b.id));
  $('#flyleaf').innerHTML = `<article class="paper flyleaf anim-unfold">
    <div class="kicker">扉页 · ${U.esc(b.status)}</div>
    <h2>${U.esc(b.title)}${b.sub ? ` <span class="muted serif" style="font-size:15px;font-weight:400">${U.esc(b.sub)}</span>` : ''}</h2>
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="seal">${U.esc(b.genre)}</span>${b.tags.map((t) => `<span class="tag gold">${U.esc(t)}</span>`).join('')}</div>
    ${b.intro ? `<p class="intro">${U.esc(b.intro)}</p>` : '<p class="intro muted">这本书还是一张白纸。</p>'}
    <div class="stats"><div><b>${b.chapters}</b><span>章</span></div><div><b>${b.chars}</b><span>人物</span></div><div><b>${b.words}</b><span>字</span></div>${b.pending ? `<div><b style="color:var(--light)">${b.pending}</b><span>份草案待审</span></div>` : ''}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
      <button class="btn ink" data-view="dossier">打开卷宗</button>
      <button class="btn" data-view="chapter">章节执笔</button>
      <button class="btn light" data-view="prep">书灵推演台</button>
    </div>
  </article>`;
}
A.enter_shelf = () => {
  const rack = $('#rack');
  if (!rack) return;
  $('#rackCount').textContent = `${V.books.length} 部 · 点书脊抽出`;
  rack.innerHTML = V.books.map((b, i) => `<button class="spine" data-book="${b.id}" style="--sc:${b.color};height:${[250, 210, 262, 196, 180][i % 5]}px">${b.pending ? '<i class="pend"></i>' : ''}<span class="label">${U.esc(b.title)}</span><span class="seal">${U.esc(b.genre)}</span></button>`).join('');
  rack.onclick = (e) => { const s = e.target.closest('.spine'); if (s) selectBook(s.dataset.book); };
  selectBook($('.spine.on')?.dataset.book || V.books[0]?.id);
};

/* ---------- 启动 ---------- */
render();
if (location.search.includes('dark')) $('#themeBtn').click();
const start = location.hash.slice(1);
go(VIEWS.includes(start) ? start : 'lang');
/* 直达参数：?open=edit|review|prep  ?tab=…  ?depth=2  ?world=rules */
const QS = new URLSearchParams(location.search);
if (QS.get('world')) { WD.kind = QS.get('world'); go('world'); }
if (QS.get('tab')) { CH.tab = RO.tab = MM.mode = QS.get('tab'); go(start || 'chapter'); }
if (QS.get('depth')) { RG.depth = 2; go('rel'); }
if (QS.get('rel')) {
  const rm = QS.get('rel');
  if (rm === 'ledger') { RG.viewMode = 'ledger'; } else if (['chars', 'omni', 'factions'].includes(rm)) { RG.mode = rm; RG.viewMode = 'graph'; }
  go('rel');
}
if (QS.get('open') === 'edit') { go('dossier'); DZ.fullEdit = true; DZ.dirty = false; DZ.rerender(); }
if (QS.get('open') === 'review' || QS.get('open') === 'sheet' || QS.get('open') === 'prep') { go('prep'); }
