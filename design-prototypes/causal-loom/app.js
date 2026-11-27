const pages = {
  redesign: ['重设计地图', 'redesignTpl'],
  project: ['织机总览', 'projectTpl'],
  chapter: ['章节织幅', 'chapterTpl'],
  scene: ['场景铸梭', 'sceneTpl'],
  memory: ['记忆结库', 'memoryTpl'],
  tension: ['人物关系张力图', 'tensionTpl'],
  review: ['连续性审线', 'reviewTpl'],
  motion: ['动效实验室', 'motionTpl'],
};
const page = document.querySelector('#page');
const title = document.querySelector('#pageTitle');
function render(name, options = {}) {
  if (!pages[name]) name = 'redesign';
  const [t, tpl] = pages[name];
  title.textContent = t;
  page.innerHTML = document.querySelector(`#${tpl}`).innerHTML;
  document.querySelectorAll('.nav-thread').forEach(btn => btn.classList.toggle('active', btn.dataset.page === name));
  if (!options.silentHash && location.hash.slice(1) !== name) {
    history.replaceState(null, '', `#${name}`);
  }
  bindActions();
}
document.querySelectorAll('.nav-thread').forEach(btn => btn.addEventListener('click', () => render(btn.dataset.page)));
window.addEventListener('hashchange', () => render(location.hash.slice(1) || 'redesign', { silentHash: true }));
function stagger(items, cls, gap = 160) {
  items.forEach((el, i) => setTimeout(() => el.classList.add(cls), i * gap));
}
function bindActions() {
  page.querySelectorAll('[data-motion]').forEach(btn => btn.onclick = () => {
    const card = btn.closest('.motion-demo');
    card?.classList.remove('play');
    void card?.offsetWidth;
    card?.classList.add('play');
  });
  page.querySelectorAll('[data-action="motion-all"]').forEach(btn => btn.onclick = () => {
    const cards = [...page.querySelectorAll('.motion-demo')];
    cards.forEach(c => c.classList.remove('play'));
    cards.forEach((c,i) => setTimeout(() => c.classList.add('play'), i * 220));
  });
  page.querySelectorAll('[data-action="map-pulse"]')?.forEach(btn => btn.onclick = () => {
    const items = [...page.querySelectorAll('.redesign-map article')];
    items.forEach(i => i.classList.remove('lit'));
    stagger(items, 'lit', 120);
  });
  page.querySelectorAll('[data-action="weave-project"]').forEach(btn => btn.onclick = () => {
    const chapters = [...page.querySelectorAll('.woven-chapter')];
    chapters.forEach(c => c.classList.remove('weaving'));
    setTimeout(() => stagger(chapters, 'weaving', 120), 40);
  });
  page.querySelectorAll('[data-action="assemble-chapter"]').forEach(btn => btn.onclick = () => {
    const line = page.querySelector('.shuttle-line');
    line?.classList.add('full');
    stagger([...page.querySelectorAll('.scene-node')], 'focus', 210);
    const hint = page.querySelector('#chapterHint');
    if (hint) hint.textContent = '过梭到第 3 场停住：缺 SceneSummary，不能稳定装配 ChapterVersion。';
  });
  page.querySelectorAll('[data-focus-node]').forEach(btn => btn.onclick = () => {
    page.querySelectorAll('.scene-node').forEach(n => n.classList.remove('focus'));
    const node = page.querySelector(`[data-node="${btn.dataset.focusNode}"]`);
    node?.classList.add('focus');
  });
  page.querySelectorAll('[data-action="run-scene-flow"]').forEach(btn => btn.onclick = () => {
    const steps = [...page.querySelectorAll('.process-step')];
    steps.forEach(s => s.classList.remove('active'));
    steps.forEach((s, i) => setTimeout(() => s.classList.add('active'), i * 520));
    setTimeout(() => page.querySelector('#floatingDraft')?.classList.add('to-version'), 700);
    setTimeout(() => page.querySelector('#versionCloth')?.classList.add('woven'), 1300);
    setTimeout(() => page.querySelector('#handoffKnot')?.classList.add('tight'), 1900);
  });
  page.querySelectorAll('[data-action="tie-memory"]').forEach(btn => btn.onclick = () => {
    stagger([...page.querySelectorAll('.memory-knot')], 'tie', 140);
  });
  page.querySelectorAll('[data-action="reveal-tension"]').forEach(btn => btn.onclick = () => {
    stagger([...page.querySelectorAll('.rel-line')], 'reveal', 220);
  });
  page.querySelectorAll('[data-action="repair-thread"]').forEach(btn => btn.onclick = () => {
    page.querySelector('#brokenThread')?.classList.add('repaired');
    const panel = page.querySelector('#evidencePanel h3');
    if (panel) panel.textContent = '断线已接上';
  });
  page.querySelectorAll('[data-action="show-evidence"]').forEach(btn => btn.onclick = () => {
    page.querySelector('#evidencePanel')?.animate([{ transform: 'translateX(10px)' }, { transform: 'translateX(0)' }], { duration: 280, easing: 'cubic-bezier(.2,0,0,1)' });
  });
}

async function runTour() {
  const sequence = [
    ['redesign', '[data-action="map-pulse"]', 850],
    ['project', '[data-action="weave-project"]', 950],
    ['chapter', '[data-action="assemble-chapter"]', 1200],
    ['scene', '[data-action="run-scene-flow"]', 2400],
    ['memory', '[data-action="tie-memory"]', 900],
    ['tension', '[data-action="reveal-tension"]', 1300],
    ['review', '[data-action="repair-thread"]', 900],
    ['motion', '[data-action="motion-all"]', 1700],
  ];
  for (const [name, selector, wait] of sequence) {
    render(name);
    document.querySelector('.page-stage')?.classList.add('tour-flash');
    setTimeout(() => document.querySelector('.page-stage')?.classList.remove('tour-flash'), 650);
    await new Promise(r => setTimeout(r, 260));
    page.querySelector(selector)?.click();
    await new Promise(r => setTimeout(r, wait));
  }
}
document.querySelector('#tourBtn')?.addEventListener('click', runTour);
const command = document.querySelector('#threadCommand');
document.querySelector('.command-strip')?.addEventListener('click', () => command?.classList.add('open'));
document.querySelector('#closeCommand')?.addEventListener('click', () => command?.classList.remove('open'));
document.querySelectorAll('[data-cmd-page]').forEach(btn => btn.addEventListener('click', () => {
  command?.classList.remove('open');
  render(btn.dataset.cmdPage);
  document.querySelector('.page-stage')?.classList.add('tour-flash');
  setTimeout(() => document.querySelector('.page-stage')?.classList.remove('tour-flash'), 650);
}));
render(location.hash.slice(1) || 'redesign', { silentHash: true });
