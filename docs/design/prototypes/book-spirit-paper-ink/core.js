const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const wait = (ms) => new Promise((r) => setTimeout(r, document.body.classList.contains('reduce') ? 0 : ms));
const A = {};

function replay(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function inkText(el, text) {
  el.classList.add('ink-reveal');
  el.innerHTML = [...text].map((c, i) => `<span style="animation-delay:${Math.min(i, 80) * 24}ms">${c === '\n' ? '<br>' : U.esc(c)}</span>`).join('');
}
function motes(host, from, n = 9) {
  const hr = host.getBoundingClientRect(), fr = from.getBoundingClientRect();
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  for (let i = 0; i < n; i++) {
    const m = document.createElement('i');
    m.className = 'mote';
    m.style.left = `${fr.left - hr.left + Math.random() * fr.width}px`;
    m.style.top = `${fr.top - hr.top + Math.random() * fr.height}px`;
    m.style.setProperty('--dx', `${(Math.random() - .5) * 80}px`);
    m.style.setProperty('--dy', `${-20 - Math.random() * 50}px`);
    host.appendChild(m);
    setTimeout(() => m.remove(), 950);
  }
}
function stampOn(el) {
  replay(el, 'anim-stamp');
  const host = el.offsetParent || el.parentElement;
  const ring = document.createElement('i');
  ring.className = 'stamp-ring';
  Object.assign(ring.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px` });
  host.appendChild(ring);
  setTimeout(() => ring.remove(), 650);
}
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast paper'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), 1800); setTimeout(() => t.remove(), 2300);
}
