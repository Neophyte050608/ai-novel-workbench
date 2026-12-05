/* 记忆册（新页面，待确认导航位置）：只读汇总 SceneSummary / ChapterSummary / SceneHandoff / Fact / *State / ContextSnapshot + 轻量化「编年年表」 */
const MM = { mode: 'chapter', ch: 3, ft: 'all', shown: 20, chrSort: 'story', chrEnt: 'all' };
MM.ftLabel = { plot: '情节', character: '人物', world: '世界', relationship: '关系', item: '器物', location: '地点', custom: '自定义' };
MM.frags = [
  { ft: 'plot', kind: '事实 · 情节', text: '被雾带走的人，名字会从所有书里褪去。', conf: 0.92, src: '#3 雾中名册' },
  { ft: 'character', kind: '人物状态 · 阿雾', text: '影子比本人淡，惧怕钟声。', conf: 0.78, src: '#2 提灯的少女' },
  { ft: 'world', kind: '事实 · 世界', text: '雾港的钟每夜只响三下，第三下之后不可点灯。', conf: 0.64, src: '#1 钟声与青灯' },
  { ft: 'relationship', kind: '关系', text: '沈砚 ↔ 阿雾：互不信任的同行者。', conf: 0.55, src: '#3 雾中名册' },
];
MM.promises = [{ from: 0, to: 2, label: '残页上多出的字', closed: true }, { from: 1, to: null, label: '机枢之书的下落' }, { from: 2, to: null, label: '少女的影子' }, { from: 2, to: 3, label: '青灯为何不灭', planned: true }];

/* 轻量化编年年表数据：90% 来自正文摘要/状态/关系自动投影，仅书外前史可手记微调顺序 */
MM.chronicleEvents = [
  { id: 'ce_pre1', era: 'pre', storyOrder: 10, chOrder: 0, kind: 'manual', timeLabel: '三十年前 · 深秋', sourceLabel: '前史手记', title: '雾港初封，古钟立三响之禁', summary: '无名海雾连续七夜笼罩雾港，第一批失名者出现；天机阁与港口旧宗合力铸钟定规：夜钟三响后不可点灯。', entities: [{ type: 'location', id: 'l0', name: '雾港城' }, { type: 'faction', id: 'f1', name: '天机阁' }], canonStatus: 'confirmed' },
  { id: 'ce_pre2', era: 'pre', storyOrder: 20, chOrder: 12, kind: 'auto', isFlashback: true, timeLabel: '三十年前 · 封港次夜', sourceLabel: '倒叙 · 第 12 章 #2', ch: 12, sc: 2, title: '顾长庚与卖灯老人立下灯影旧约', summary: '第 12 章回忆插叙：年轻的顾长庚曾将半页《机枢之书》托付给卖灯老人看守，约定若灯灭则名册自改。', entities: [{ type: 'character', id: 'c2', name: '顾长庚' }, { type: 'character', id: 'c4', name: '卖灯老人' }], canonStatus: 'confirmed' },
  { id: 'ce_pre3', era: 'pre', storyOrder: 30, chOrder: 0, kind: 'manual', timeLabel: '三年前 · 霜降夜', sourceLabel: '前史手记', title: '《机枢之书》失窃，顾长庚失踪', summary: '藏书阁古卷失窃当夜大雾再起，师尊顾长庚留下半枚玉钥后音讯全无；沈砚自此被贬外门抄书。', entities: [{ type: 'character', id: 'c2', name: '顾长庚' }, { type: 'character', id: 'c0', name: '沈砚' }, { type: 'faction', id: 'f1', name: '天机阁' }], canonStatus: 'confirmed' },
  { id: 'ce_g1', era: 'pre', storyOrder: 35, chOrder: 3, kind: 'ghost', timeLabel: '一年前 · 雾季（口述推算）', sourceLabel: '灵光提炼 · 第 3 章对白', ch: 3, sc: 2, title: '阿雾首次在雾港失去本名与半缕影子', summary: '书灵从第 3 章阿雾的台词中捕捉到的前史线索：她并非本土居民，而是在去年雾季之后才提着空灯笼滞留城中。', entities: [{ type: 'character', id: 'c1', name: '阿雾' }, { type: 'location', id: 'l0', name: '雾港城' }], canonStatus: 'draft' },
  { id: 'ce_ch1', era: 'main', storyOrder: 110, chOrder: 1, kind: 'auto', timeLabel: '雾历廿年秋 · 第一夜', sourceLabel: '自动聚合 · 第 1 章', ch: 1, sc: 1, title: '沈砚在雾港醒来，掌中多出一页无主残章', summary: '全书开篇：大雾封港，沈砚发现残页字迹随潮声浮动，与天机阁旧藏笔迹完全一致。', entities: [{ type: 'character', id: 'c0', name: '沈砚' }, { type: 'location', id: 'l0', name: '雾港城' }], canonStatus: 'confirmed' },
  { id: 'ce_ch2', era: 'main', storyOrder: 120, chOrder: 2, kind: 'auto', timeLabel: '雾历廿年秋 · 第二日暮', sourceLabel: '自动聚合 · 第 2 章', ch: 2, sc: 2, title: '裴照带夜巡司封锁旧码头，旧同门正面对峙', summary: '关系转折：沈砚与裴照由「同门」正式转为「敌对」；裴照出示搜捕令，明令三日内缴回残章。', entities: [{ type: 'character', id: 'c0', name: '沈砚' }, { type: 'character', id: 'c3', name: '裴照' }, { type: 'faction', id: 'f2', name: '夜巡司' }], canonStatus: 'confirmed', relJump: true },
  { id: 'ce_ch3', era: 'main', storyOrder: 130, chOrder: 3, kind: 'auto', timeLabel: '雾历廿年秋 · 第三夜子时', sourceLabel: '自动聚合 · 第 3 章 #1–#3', ch: 3, sc: 3, title: '三响钟落青灯灭，沈砚遇阿雾并发现名册自改', summary: '青灯老人消失，城中所有名册同步抹去其名；沈砚状态由「抄书人」进阶为「寻名者」，「影随灯生」硬规则部分揭示。', entities: [{ type: 'character', id: 'c0', name: '沈砚' }, { type: 'character', id: 'c1', name: '阿雾' }, { type: 'character', id: 'c4', name: '卖灯老人' }], canonStatus: 'confirmed' },
  { id: 'ce_ch4', era: 'main', storyOrder: 140, chOrder: 4, kind: 'auto', timeLabel: '雾历廿年秋 · 第四日拂晓', sourceLabel: '草稿聚合 · 第 4 章规划', ch: 4, sc: 1, title: '循雾夜线索潜入旧钟楼，查验失名者底册', summary: '来自卷章规划与交接草案：二人趁黎明雾薄前潜入钟楼暗库，拟比对三年前失窃当夜的当值名录。', entities: [{ type: 'character', id: 'c0', name: '沈砚' }, { type: 'character', id: 'c1', name: '阿雾' }], canonStatus: 'draft' },
];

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

MM.entGlyph = { character: '人', location: '地', faction: '势', world_rule: '界', story_item: '器' };

MM.chronicleRow = (ev, idx, arr) => {
  const rowCls = ev.kind === 'ghost' ? 'is-ghost' : ev.kind === 'manual' ? 'is-manual' : '';
  const canMove = MM.chrSort === 'story' && ev.kind === 'manual';
  const prevManual = canMove && idx > 0 && arr[idx - 1].kind === 'manual';
  const nextManual = canMove && idx < arr.length - 1 && arr[idx + 1].kind === 'manual';
  return `<div class="mm-chr-row ${rowCls}" data-chr-id="${ev.id}">
    <div class="mm-chr-time">
      <b>${U.esc(ev.timeLabel)}</b>
      <span>${U.esc(ev.sourceLabel)}</span>
    </div>
    <div class="mm-chr-spine"><i class="mm-chr-dot"></i></div>
    <article class="mm-chr-card">
      <div class="mm-chr-card__top">
        <h4>${U.esc(ev.title)}</h4>
        ${ev.isFlashback ? '<span class="tag gold">倒叙 / 插叙</span>' : ''}
        ${ev.kind === 'ghost' ? '<span class="tag light">灵光待审前史</span>' : (ev.kind === 'manual' ? '<span class="tag">前史手记</span>' : '<span class="tag gold">正文自动汇总</span>')}
        <span class="grow"></span>
        ${canMove ? `<span class="mm-chr-move">
          <button class="btn ghost sm" style="padding:1px 5px" type="button" data-chr-move="${ev.id}:-1" ${prevManual ? '' : 'disabled'} title="往前排">↑</button>
          <button class="btn ghost sm" style="padding:1px 5px" type="button" data-chr-move="${ev.id}:1" ${nextManual ? '' : 'disabled'} title="往后排">↓</button>
        </span>` : ''}
        ${ev.kind === 'ghost' ? '' : U.canon(ev.canonStatus, true)}
      </div>
      <p>${U.esc(ev.summary)}</p>
      <div class="mm-chr-card__foot">
        ${(ev.entities || []).map((en) => `<button type="button" class="btn ghost sm" style="padding:1px 7px;font-size:11.5px" data-chrent="${en.id}"><span style="color:var(--gold);margin-right:3px">${MM.entGlyph[en.type] || '记'}</span>${U.esc(en.name)}</button>`).join('')}
        <span class="grow"></span>
        ${ev.kind === 'ghost'
          ? `<button class="btn ghost sm" type="button" data-chr-drop="${ev.id}">丢弃</button><button class="btn ink sm" type="button" data-chr-adopt="${ev.id}">落墨入年表</button>`
          : `${ev.ch ? `<button class="btn ghost sm" type="button" data-chr-jump="${ev.ch}:${ev.sc || 1}">回看第 ${ev.ch} 章 →</button>` : ''}${ev.relJump ? '<button class="btn ghost sm" type="button" data-view="rel">看关系脉络 →</button>' : ''}`}
      </div>
    </article>
  </div>`;
};

MM.chronicle = () => {
  const filters = [['all', '全书'], ['c0', '只看沈砚'], ['c1', '只看阿雾'], ['c2', '只看顾长庚'], ['f1', '只看天机阁']];
  const filtered = MM.chronicleEvents.filter((ev) => !ev.discarded && (MM.chrEnt === 'all' || (ev.entities || []).some((en) => en.id === MM.chrEnt)));
  const isStory = MM.chrSort === 'story';
  let groups;
  if (isStory) {
    const pre = filtered.filter((e) => e.era === 'pre').sort((a, b) => a.storyOrder - b.storyOrder);
    const main = filtered.filter((e) => e.era !== 'pre').sort((a, b) => a.storyOrder - b.storyOrder);
    groups = [
      { title: '开篇前史 · 书外大事（可手记或由书灵从对白提炼）', items: pre },
      { title: '正文第一卷 · 雾港篇（由章纲、场景时间签与状态变更自动汇总）', items: main },
    ].filter((g) => g.items.length);
  } else {
    const preOnly = filtered.filter((e) => e.chOrder === 0).sort((a, b) => a.storyOrder - b.storyOrder);
    const byCh = filtered.filter((e) => e.chOrder > 0).sort((a, b) => a.chOrder - b.chOrder || a.storyOrder - b.storyOrder);
    groups = [
      { title: '按读者阅读顺序 · 正文叙事轴（倒叙事件自动归回出场章号）', items: byCh },
      { title: '尚未在正文正面揭晓的前史背景', items: preOnly },
    ].filter((g) => g.items.length);
  }

  return `<div class="mm-chr-bar paper">
    <div class="seg">
      <button type="button" data-chrsort="story" class="${isStory ? 'on' : ''}">按故事时间（编年）</button>
      <button type="button" data-chrsort="narrative" class="${!isStory ? 'on' : ''}">按写作章序（叙事）</button>
    </div>
    <div class="lt-chips">
      ${filters.map(([k, l]) => `<button type="button" data-chrent="${k}" class="${MM.chrEnt === k ? 'on' : ''}">${l}</button>`).join('')}
    </div>
    <span class="grow"></span>
    <button class="btn sm ink" type="button" id="mmChrAdd">+ 记一条前史</button>
  </div>
  <div class="mm-chr-note">
    <span><b>零维护设计：</b>正文事件随写作自动从「章节摘要 / 场景时间签 / 关系转折」汇总；无需建历法或算日期，仅需记开篇前史或切「叙事序」核对倒叙。</span>
  </div>
  <div class="paper mm-chr-wrap">
    ${groups.map((g) => `<section class="mm-chr-era">
      <div class="mm-chr-era__h"><b>${U.esc(g.title)}</b><span class="small muted">${g.items.length} 条</span></div>
      ${g.items.map((ev, i, arr) => MM.chronicleRow(ev, i, arr)).join('')}
    </section>`).join('') || '<p class="small muted">当前筛选条件下暂无年表事件。</p>'}
  </div>`;
};

MM.openAddChronicle = () => {
  U.dialog({
    title: '记一条前史 / 年表节点',
    subtitle: '不需要配置历法或精确日期，直接写自由时间签即可；保存后可在年表内微调前后顺序',
    size: 'standard',
    body: `<div class="f-stack" id="mmChrForm">
      <div class="f-grid">
        ${U.fInput('title', '事件标题', '', { req: true, placeholder: '例如：西港灯塔熄灭旧案' })}
        ${U.fInput('timeLabel', '自由时间签', '', { req: true, placeholder: '例如：五年前冬 / 雾历十五年' })}
        ${U.fSelect('era', '归属阶段', 'pre', [['pre', '开篇前史（书外背景）'], ['main', '正文期间（补充节点）']])}
        ${U.fSelect('entId', '主要涉及（可选）', 'c0', [['', '不指定'], ['c0', '人 · 沈砚'], ['c1', '人 · 阿雾'], ['c2', '人 · 顾长庚'], ['c3', '人 · 裴照'], ['f1', '势 · 天机阁'], ['l0', '地 · 雾港城']])}
        ${U.fText('summary', '一句话纪要', '', { rows: 3, placeholder: '简述发生了什么，以及它对后来正文的因果影响…' })}
      </div>
    </div>`,
    footer: '<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="mmChrSave">记入年表</button>',
    onBind: (m) => {
      U.bindCounters(m);
      $('#mmChrSave', m).onclick = () => {
        const v = U.readForm($('#mmChrForm', m));
        if (!v.title.trim() || !v.timeLabel.trim()) { toast('请填写事件标题与时间签'); return; }
        const entMap = { c0: { type: 'character', id: 'c0', name: '沈砚' }, c1: { type: 'character', id: 'c1', name: '阿雾' }, c2: { type: 'character', id: 'c2', name: '顾长庚' }, c3: { type: 'character', id: 'c3', name: '裴照' }, f1: { type: 'faction', id: 'f1', name: '天机阁' }, l0: { type: 'location', id: 'l0', name: '雾港城' } };
        MM.chronicleEvents.push({
          id: `ce_u_${Date.now()}`,
          era: v.era,
          storyOrder: v.era === 'pre' ? 25 : 135,
          chOrder: v.era === 'pre' ? 0 : 3,
          kind: 'manual',
          timeLabel: v.timeLabel.trim(),
          sourceLabel: '前史手记',
          title: v.title.trim(),
          summary: v.summary.trim() || '作者补充的年表节点，供后续章节与书灵核对先后顺序。',
          entities: v.entId && entMap[v.entId] ? [entMap[v.entId]] : [],
          canonStatus: 'draft',
        });
        U.dialog.close();
        toast('已记入编年年表（草稿）');
        MM.re();
      };
    },
  });
};

V.memory = () => {
  const pendChr = MM.chronicleEvents.filter((e) => !e.discarded && e.kind === 'ghost').length;
  return V.shell('memory', `
${V.moduleHead('执笔创作 · 新页面', '记忆册', '书灵记得的一切：已确认的摘要、变化、事实、伏笔与轻量编年年表。',
  `<div class="seg">
    <button data-mmmode="chapter" class="${MM.mode === 'chapter' ? 'on' : ''}">按章翻阅</button>
    <button data-mmmode="index" class="${MM.mode === 'index' ? 'on' : ''}">事实索引</button>
    <button data-mmmode="chronicle" class="${MM.mode === 'chronicle' ? 'on' : ''}">编年年表${pendChr ? ` · ${pendChr}` : ''}</button>
  </div>`,
  `${D.chapters.length} 章的册目按卷分组，点灯表示状态（朱=本章摘要已入正史，紫=有待收碎片，空=尚无）。「编年年表」自动聚合正文事件与开篇前史，支持按故事时间/写作章序双轨核对，无需维护复杂历法。<span class="proto-note future">原型 · 导航位置待确认</span>`)}
<div class="mem-grid ${MM.mode === 'index' ? 'is-index' : ''} ${MM.mode === 'chronicle' ? 'is-chronicle' : ''}">
  <nav class="mem-toc paper"><div class="kicker">册目</div><div class="mem-toc__list">${MM.toc()}</div></nav>
  <div class="mem-book">${MM.mode === 'chapter' ? MM.spread() : MM.mode === 'chronicle' ? MM.chronicle() : MM.index()}</div>
  <aside class="mem-side paper">
    <div class="kicker">书灵最近翻阅</div><p class="small muted">每次生成前的上下文快照，悬停可看她读了哪几页。</p>
    <div class="snap"><b class="serif">第 3 章 · 场景上下文</b><span class="small muted">11-30 23:08 · 引用 6 页</span></div>
    <div class="snap"><b class="serif">卷宗补全</b><span class="small muted">11-30 21:40 · 引用 5 页</span></div>
    <hr class="gold-rule"><div class="kicker">记忆统计</div>
    <div class="mem-stats"><div><b id="mmCanon">1,046</b><span>正史事实</span></div><div><b id="mmPend">4</b><span>待收碎片</span></div><div><b>${MM.chronicleEvents.filter((e) => !e.discarded).length}</b><span>年表节点</span></div></div>
  </aside>
</div>`, { mood: 'draft', count: 4 + pendChr, moodText: `${4 + pendChr} 项待收` });
};

MM.threads = () => {
  const svg = $('#threadsSvg'); if (!svg) return; const x = (i) => 80 + i * 160;
  svg.innerHTML = MM.promises.map((p, i) => {
    const y = 40 + i * 40, x0 = x(p.from);
    if (p.to != null) { const x1 = x(p.to); return `<path class="${p.closed ? 'thread-path' : ''}" style="--len:400;animation-delay:${i * 150}ms" d="M${x0} ${y} C${x0 + 40} ${y - 12},${x1 - 40} ${y - 12},${x1} ${y}" stroke="var(--gold)" fill="none" stroke-width="1.4" ${p.closed ? '' : 'stroke-dasharray="4 5"'}/><circle cx="${x0}" cy="${y}" r="3" fill="var(--gold)"/>${p.closed ? `<circle cx="${x1}" cy="${y}" r="4" fill="none" stroke="var(--seal)" stroke-width="1.5"/>` : `<circle cx="${x1}" cy="${y}" r="3" fill="var(--gold)"/>`}<text x="${(x0 + x1) / 2}" y="${y - 20}" text-anchor="middle">${p.label}${p.closed ? ' · 已收束' : ' · 计划在此收束'}</text>`; }
    return `<path class="thread-path" style="--len:400;animation-delay:${i * 150}ms" d="M${x0} ${y} C${x0 + 120} ${y},${x0 + 200} ${y + 4},${x0 + 250} ${y + 14}" stroke="var(--gold)" fill="none" stroke-width="1.4"/><circle cx="${x0}" cy="${y}" r="3" fill="var(--gold)"/><text x="${x0 + 10}" y="${y - 7}">${p.label} · 仍悬着</text>`;
  }).join('');
};
A.enter_memory = () => { MM.threads(); $('#view-memory .toc-ch.on')?.scrollIntoView({ block: 'center' }); };
MM.re = () => { $('#view-memory').innerHTML = V.memory(); A.enter_memory(); };

document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-memory')) return;
  const m = e.target.closest('[data-mmmode]'); if (m) { MM.mode = m.dataset.mmmode; MM.re(); return; }
  const ft = e.target.closest('[data-mmft]'); if (ft) { MM.ft = ft.dataset.mmft; MM.shown = 20; MM.re(); return; }
  if (e.target.closest('[data-mmmore]')) { MM.shown += 20; MM.re(); return; }
  const ch = e.target.closest('[data-mmch]'); if (ch) { MM.ch = +ch.dataset.mmch; MM.mode = 'chapter'; MM.re(); replay($('.spread'), 'anim-page-turn'); return; }

  /* 编年年表交互 */
  const cs = e.target.closest('[data-chrsort]'); if (cs) { MM.chrSort = cs.dataset.chrsort; MM.re(); return; }
  const ce = e.target.closest('[data-chrent]'); if (ce) { MM.chrEnt = MM.chrEnt === ce.dataset.chrent && ce.dataset.chrent !== 'all' ? 'all' : ce.dataset.chrent; MM.re(); return; }
  if (e.target.id === 'mmChrAdd') { MM.openAddChronicle(); return; }
  const cm = e.target.closest('[data-chr-move]');
  if (cm) {
    const [id, dirStr] = cm.dataset.chrMove.split(':'), dir = Number(dirStr);
    const pre = MM.chronicleEvents.filter((x) => !x.discarded && x.era === 'pre').sort((a, b) => a.storyOrder - b.storyOrder);
    const i = pre.findIndex((x) => x.id === id);
    if (i >= 0 && pre[i + dir]) {
      const tmp = pre[i].storyOrder; pre[i].storyOrder = pre[i + dir].storyOrder; pre[i + dir].storyOrder = tmp;
      toast('已调整前史先后顺序'); MM.re();
    }
    return;
  }
  const ca = e.target.closest('[data-chr-adopt]');
  if (ca) {
    const ev = MM.chronicleEvents.find((x) => x.id === ca.dataset.chrAdopt);
    if (ev) { ev.kind = 'manual'; ev.sourceLabel = '书灵提炼 · 已入册'; ev.canonStatus = 'confirmed'; toast('前史线索已落墨入年表'); MM.re(); }
    return;
  }
  const cd = e.target.closest('[data-chr-drop]');
  if (cd) {
    const ev = MM.chronicleEvents.find((x) => x.id === cd.dataset.chrDrop);
    if (ev) { ev.discarded = true; toast('已丢弃该条灵光候选'); MM.re(); }
    return;
  }
  const cj = e.target.closest('[data-chr-jump]');
  if (cj) {
    const [cNum, sNum] = cj.dataset.chrJump.split(':').map(Number);
    CH.sel = Math.min(D.chapters.length, cNum || 3); CH.scene = sNum || 1; CH.tab = 'flow'; CH.sceneTab = 'version';
    toast(`已跳至第 ${CH.sel} 章 #${CH.scene}`); go('chapter'); return;
  }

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
