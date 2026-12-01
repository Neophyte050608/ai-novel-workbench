window.V = window.V || {};
window.U = {};

/* 工作台导航：与 workspaceNavigation.ts 一致，另加「记忆册」（待确认） */
V.nav = [
  { title: '执笔创作', items: [['info', '卷', '小说卷宗'], ['planning', '纲', '卷章规划'], ['chapters', '章', '章节执笔', () => D.chapters.length], ['scenes', '场', '场景工坊'], ['memory', '忆', '记忆册', null, 'new']] },
  { title: '世界脉络', items: [['characters', '人', '人物档案', () => D.characters.length], ['relationships', '络', '关系脉络', () => D.relationships.length], ['factions', '势', '势力关系'], ['locations', '地', '地点风物', () => D.locations.length], ['species', '物', '物种谱系']] },
  { title: '法度器物', items: [['rules', '界', '世界规则'], ['worldItems', '设', '通用设定'], ['assets', '器', '能力与道具']] },
];
V.navView = { info: 'dossier', chapters: 'chapter', characters: 'chars', relationships: 'rel', locations: 'locs', memory: 'memory' };

V.shell = (active, body, opts = {}) => `
<div class="wb">
  <aside class="wb-rail paper">
    <div class="wb-title"><span class="seal">雾</span><div><div class="serif">雾港书</div><div class="small muted">仙侠 · ${D.chapters.length} 章 · 34.8 万字</div></div></div>
    ${V.nav.map((g) => `
      <div class="wb-group"><div class="wb-group__t">${g.title}</div>
      ${g.items.map(([k, glyph, label, count, flag]) => `
        <button class="wb-item ${k === active ? 'on' : ''}" data-goto="${k}"><span class="glyph">${glyph}</span><span>${label}</span>${flag ? '<span class="tag light new-flag">新</span>' : count ? `<span class="wb-count">${count()}</span>` : ''}</button>`).join('')}
      </div>`).join('')}
    <div class="wb-spirit">
      <div class="spirit-ava" data-mood="${opts.mood || 'draft'}" data-count="${opts.count ?? 3}"><img src="../../../../apps/web/src/assets/book-spirit/optimized/book-spirit-character-avatar.png" alt=""></div>
      <div class="small"><div class="serif">书灵在侧</div><div class="muted">${opts.moodText || '3 份草案待你审阅'}</div></div>
    </div>
  </aside>
  <div class="wb-main">${body}</div>
</div>`;

V.moduleHead = (kicker, title, desc, actions = '', scale = '') => `
<header class="mod-head">
  <div><div class="kicker">${kicker}</div><h2>${title}</h2><p class="muted small">${desc}</p></div>
  <div class="mod-head__a">${actions}</div>
</header>${scale ? `<div class="scale-note"><b>规模策略</b>${scale}</div>` : ''}`;

/* ---------- 共用片段 ---------- */
U.esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
U.len = (s) => [...String(s ?? '')].length;
U.canon = (c, withText) => c === 'confirmed' ? `<span class="cmark cmark--seal" title="已确认">${withText ? '正史' : '印'}</span>` : c === 'archived' ? `<span class="cmark cmark--faded" title="已归档">${withText ? '归档' : '档'}</span>` : `<span class="cmark cmark--wet" title="草稿">${withText ? '草稿' : '稿'}</span>`;
U.ticks = (v, max = 10) => `<span class="ticks" title="重要度 ${v}">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</span>`;
U.danger = (d) => { const lv = { 安全: 0, 低: 1, 中: 2, 高: 3, 致命: 4 }[d] ?? 0; return `<span class="danger" title="危险等级：${d}">${Array.from({ length: 4 }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}<em>${d}</em></span>`; };
U.life = (l) => l === '存活' ? '' : `<span class="life life--${{ 已故: 'dead', 失踪: 'lost', 未知: 'unk' }[l]}">${{ 已故: '殁', 失踪: '踪', 未知: '?' }[l]}</span>`;

/* 长文本：超过阈值才折叠，永远给出全文入口与字数；绝不无出口省略 */
U.reading = (key, label, text, opts = {}) => {
  const n = U.len(text);
  if (!n) return `<div class="rd rd--empty" data-field="${key}"><span class="rd__label">${label}</span><span class="rd__empty">未落笔</span><span class="rd__ops"><button class="btn ghost sm">补写</button>${opts.ai !== false ? '<button class="btn ghost sm light-text" data-ask-ai>请书灵补全</button>' : ''}</span></div>`;
  const long = n > (opts.limit ?? 260);
  return `<section class="rd ${long ? 'rd--long is-folded' : ''}" data-field="${key}" id="${opts.idPrefix || 'f'}-${key}">
    <div class="rd__label">${label}<span class="rd__count">${n.toLocaleString()} 字</span></div>
    <div class="rd__body serif">${U.esc(text)}</div>
    ${long ? `<button class="rd__toggle" data-fold>展开全文 · ${n.toLocaleString()} 字</button>` : ''}
  </section>`;
};
U.emptyGroup = (items) => items.length ? `<details class="empty-fold"><summary>未填写 ${items.length} 项 · ${items.map((x) => x[1]).join('、')}</summary>${items.map(([k, l]) => U.reading(k, l, '')).join('')}</details>` : '';
