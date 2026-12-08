window.V = window.V || {};
window.U = window.U || {};

U.img = (name) => {
  if (window.PROTO_IMG_BASE) return `${window.PROTO_IMG_BASE}/${name}.png`;
  if (typeof location !== 'undefined' && /^\/a\//.test(location.pathname)) return `img/${name}.png`;
  if (name === 'spirit') return '../../../../apps/web/public/live2d/book-spirit/fallback-portrait.png';
  return `../../../../apps/web/src/assets/book-spirit/optimized/book-spirit-character-${name}.png`;
};

/* 工作台导航：保留「书灵推演台」作为 L3 宽屏批量工坊与全书待审总站（方案 A） */
V.nav = [
  {
    title: '执笔创作',
    items: [
      ['info', '卷', '小说卷宗'],
      ['preparation', '灵', '书灵推演台', () => {
        if (window.BS?.allPendingDrafts) return BS.allPendingDrafts().length;
        const p1 = D.prepRounds.reduce((t, r) => t + r.drafts.filter((d) => d.status === 'pending').length, 0);
        const p2 = (D.studio?.worldBundleDrafts || []).filter((d) => d.status === 'pending').length;
        return p1 + p2;
      }],
      ['planning', '纲', '卷章规划', () => D.chapterPlans.filter((p) => p.status !== 'archived').length],
      ['chapters', '章', '章节执笔', () => D.chapters.length],
      ['scenes', '场', '场景工坊', () => D.scenes.length],
      ['memory', '忆', '记忆册', null, '规划'],
    ],
  },
  {
    title: '世界脉络',
    items: [
      ['characters', '人', '人物档案', () => D.characters.length],
      ['relationships', '络', '关系脉络', () => D.relationships.length],
      ['factions', '势', '势力关系', () => D.factions.length],
      ['locations', '地', '地点风物', () => D.locations.length],
      ['species', '物', '物种谱系', () => D.species.length],
    ],
  },
  {
    title: '法度器物',
    items: [
      ['rules', '界', '世界规则', () => D.rules.length],
      ['worldItems', '设', '通用设定', () => D.worldItems.length],
      ['assets', '器', '能力与道具', () => D.storyItems.length + D.abilities.length],
    ],
  },
];
V.navView = {
  info: 'dossier',
  preparation: 'prep',
  planning: 'planning',
  chapters: 'chapter',
  scenes: 'scenes',
  memory: 'memory',
  characters: 'chars',
  relationships: 'rel',
  locations: 'locs',
  factions: 'world:factions',
  species: 'world:species',
  rules: 'world:rules',
  worldItems: 'world:worldItems',
  assets: 'world:assets',
};

V.shell = (active, body, opts = {}) => {
  const pend1 = D.prepRounds.reduce((t, r) => t + r.drafts.filter((d) => d.status === 'pending').length, 0);
  const pend2 = (D.studio?.worldBundleDrafts || []).filter((d) => d.status === 'pending').length;
  const pend = pend1 + pend2;
  const mood = opts.mood || (pend > 0 ? 'draft' : 'idle');
  const count = opts.count ?? pend;
  const moodText = opts.moodText || (pend > 0 ? `推演台 ${pend} 份灵稿待审` : '候笔');
  return `
<div class="wb">
  <aside class="wb-rail paper">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px 6px">
      <button class="btn ghost sm" type="button" data-view="shelf">← 书架</button>
      <button class="btn ghost sm" type="button" data-view="settings">灵枢设置</button>
    </div>
    <div class="wb-title"><span class="seal">${U.esc((D.project.title || '书')[0])}</span><div><div class="serif">${U.esc(D.project.title)}</div><div class="small muted">${U.esc(D.project.genres[0]?.name || '未分类')} · ${D.chapters.length} 章 · 34.8 万字</div></div></div>
    ${V.nav.map((g) => `
      <div class="wb-group"><div class="wb-group__t">${g.title}</div>
      ${g.items.map(([k, glyph, label, cnt, flag]) => {
        const n = cnt ? cnt() : 0;
        return `<button class="wb-item ${k === active ? 'on' : ''}" data-goto="${k}"><span class="glyph">${glyph}</span><span>${label}</span>${flag ? `<span class="tag light new-flag">${flag}</span>` : n ? `<span class="wb-count">${n}</span>` : ''}</button>`;
      }).join('')}
      </div>`).join('')}
    <button type="button" class="wb-spirit-lite" data-bs-rail-toggle title="唤出 / 切换右下角 Live2D 案头书灵">
      <span class="wb-spirit-lite__dot"></span>
      <span class="wb-spirit-lite__copy">
        <b>案头书灵 · Ctrl+K</b>
        <span data-bs-rail-status>${pend > 0 ? `案头伴写中 · ${pend} 笺待审` : '案头伴写中 · 可任意拖拽'}</span>
      </span>
    </button>
  </aside>
  <div class="wb-main">${body}</div>
</div>`;
};

V.moduleHead = (kicker, title, desc, actions = '', scale = '') => `
<header class="mod-head">
  <div><div class="kicker">${kicker}</div><h2>${title}</h2><p class="muted small">${desc}</p></div>
  <div class="mod-head__a">${actions}</div>
</header>${scale ? `<div class="scale-note"><b>设计策略</b>${scale}</div>` : ''}`;

/* ---------- 共用片段 ---------- */
U.esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
U.len = (s) => [...String(s ?? '')].length;
U.canon = (c, withText) => c === 'confirmed' ? `<span class="cmark cmark--seal" title="已确认">${withText ? '正史' : '印'}</span>` : c === 'archived' ? `<span class="cmark cmark--faded" title="已归档">${withText ? '归档' : '档'}</span>` : `<span class="cmark cmark--wet" title="草稿">${withText ? '草稿' : '稿'}</span>`;
U.ticks = (v, max = 10) => `<span class="ticks" title="重要度 ${v}">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</span>`;
U.danger = (d) => { const lv = { 安全: 0, 低: 1, 中: 2, 高: 3, 致命: 4 }[d] ?? 0; return `<span class="danger" title="危险等级：${d}">${Array.from({ length: 4 }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}<em>${d}</em></span>`; };
U.life = (l) => l === '存活' ? '' : `<span class="life life--${{ 已故: 'dead', 失踪: 'lost', 未知: '?' }[l] || 'unk'}">${{ 已故: '殁', 失踪: '踪', 未知: '?' }[l] || '?'}</span>`;

/* 原地阅读块：支持单字段即点即写（data-in-edit）与原地请书灵补写/润色（data-in-ai） */
U.reading = (key, label, text, opts = {}) => {
  const n = U.len(text);
  const editing = opts.editingKey === key;
  const aiSug = opts.aiSuggest && opts.aiSuggest.key === key ? opts.aiSuggest : null;
  const aiBtn = opts.ai !== false ? `<button class="btn ghost sm light-text" type="button" data-in-ai="${key}">${n ? '请书灵润色' : '请书灵补写'}</button>` : '';

  if (editing) {
    return `<section class="rd is-editing" data-field="${key}" id="${opts.idPrefix || 'f'}-${key}">
      <div class="rd__label">${label}<span class="rd__count" data-cnt-for="in_${key}">${n.toLocaleString()} 字</span></div>
      <div class="rd__main in-field-ed">
        <textarea class="f-textarea ${n > 200 ? 'tall' : ''}" name="in_${key}" data-in-input="${key}" rows="${Math.min(10, Math.max(3, Math.ceil(n / 46)))}" placeholder="落笔于此……">${U.esc(text)}</textarea>
        <div class="in-field-ed__foot">
          <button class="btn sm ink" type="button" data-in-save="${key}">保存此项</button>
          <button class="btn sm" type="button" data-in-cancel="${key}">取消</button>
          ${aiBtn}
          <span class="grow"></span>
          <span class="small muted">原地单字段执笔 · 保存即回阅读态</span>
        </div>
      </div>
    </section>`;
  }

  const aiHtml = aiSug ? `<div class="in-ai-box">
    <div class="in-ai-box__h">
      <span class="tag light">灵 · 书灵建议</span>
      <span class="small muted">${aiSug.loading ? '正在结合上下文构思……' : '可直接修改灵稿后落墨采用，原文未被覆盖'}</span>
    </div>
    ${aiSug.loading
      ? `<p class="serif small muted" style="margin:0">正在翻阅卷宗与相关正史，组织「${label}」建议<i class="gen-cursor"></i></p>`
      : `<textarea class="in-ai-box__edit" data-in-ai-text="${key}">${U.esc(aiSug.text)}</textarea>
         <div class="in-field-ed__foot">
           <button class="btn sm ink" type="button" data-in-ai-apply="${key}">落墨采用</button>
           <button class="btn sm ghost" type="button" data-in-ai-discard="${key}">光散丢弃</button>
         </div>`}
  </div>` : '';

  if (!n) {
    return `<div class="rd rd--empty" data-field="${key}" id="${opts.idPrefix || 'f'}-${key}">
      <span class="rd__label">${label}</span>
      <span class="rd__empty" style="cursor:pointer" data-in-edit="${key}" title="点击原地补写">未落笔</span>
      <span class="rd__ops">
        <button class="btn ghost sm" type="button" data-in-edit="${key}">补写</button>
        ${aiBtn}
      </span>
      ${aiHtml ? `<div style="grid-column:2 / -1">${aiHtml}</div>` : ''}
    </div>`;
  }

  const long = n > (opts.limit ?? 260);
  return `<section class="rd ${long ? 'rd--long is-folded' : ''}" data-field="${key}" id="${opts.idPrefix || 'f'}-${key}">
    <div class="rd__label">${label}<span class="rd__count">${n.toLocaleString()} 字</span></div>
    <div class="rd__main">
      <div class="rd__top-line">
        <span class="small muted" style="font-size:11px">双击或点右侧可原地改字</span>
        <span class="rd__head-ops">
          <button class="btn ghost sm" type="button" data-in-edit="${key}">改</button>
          ${aiBtn}
        </span>
      </div>
      <div class="rd__body serif" data-in-dbl="${key}">${U.esc(text)}</div>
      ${long ? `<button class="rd__toggle" type="button" data-fold>展开全文 · ${n.toLocaleString()} 字</button>` : ''}
      ${aiHtml}
    </div>
  </section>`;
};

U.emptyGroup = (items, opts = {}) => items.length
  ? `<details class="empty-fold" ${opts.open ? 'open' : ''}><summary>未填写 ${items.length} 项 · ${items.map((x) => x[1]).join('、')}</summary>${items.map(([k, l]) => U.reading(k, l, '', opts)).join('')}</details>`
  : '';

/* 整页执笔态顶部保存条 */
U.inlineEditBar = ({ title, dirty = false, saveId, cancelId, hint = '当前页面已原地切换为执笔态，左侧目录与上下文保持可见' }) => `
<div class="in-bar ${dirty ? 'is-dirty' : ''}">
  <span class="in-bar__dot"></span>
  <b class="serif">${U.esc(title)} · 执笔态</b>
  <span class="small muted">${dirty ? '有未保存改动，离开将自动提醒' : hint}</span>
  <span class="grow"></span>
  <button class="btn sm" type="button" id="${cancelId}">退出执笔</button>
  <button class="btn sm ink" type="button" id="${saveId}">保存全部改动</button>
</div>`;

/* 生成贴合字段的示例书灵补全/润色文案 */
U.aiDraftForField = (label, current, subject = '雾港书') => {
  if (current) return `${current.slice(0, 90)}${current.length > 90 ? '……' : ''}\n（书灵润色：收紧节奏，突出「雾与名字褪去」的核心意象，让「${label}」与上游正史保持一致。）`;
  const presets = {
    介绍: '这是一本关于“被记住”的书。雾港城的雾会吞掉名字，而一个只会抄书的少年决定把每个消失的人重新写回世上——哪怕代价是他自己的名字。',
    故事种子: '一页不属于任何书的空白残章，每逢雾起便自行渗出半行湿墨，写着下一个即将被全城遗忘之人的名字。',
    基调: '清冷克制，悬疑之下保有人的温度；雾既是吞噬之灾，也是旧秘密的庇护。',
    外貌: '常穿洗旧的青灰布袍，袖口沾着经年洗不净的松烟墨痕，左手食指有一道握笔磨出的浅茧。',
    语言风格: '话不多，习惯先问细节再表态；越是紧绷时语调越平稳，偶尔不自觉背出旧志原句。',
    人物弧光: '从谨守规矩、只敢抄录不改一字的外门抄书人，逐步成长为敢替无名者落笔改命的执书人。',
    代价: '每动用一次，须在三日内承受记忆失焦或名字在他人记忆中变淡的反噬。',
  };
  return presets[label] || `围绕《${subject}》现有正史上下文补写「${label}」：与雾港城宵禁、名册与青灯主线形成呼应，并留出后续章节可回收的伏笔。`;
};
