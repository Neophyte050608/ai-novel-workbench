/* 书灵推演台（v7.2 · 宣纸推演沙盘）：
   顶缘极简墨尺 + 100% 宣纸沙盘桌（SVG 因果金线铺牌 + 点牌 780px 原位展卷细审 + 骨架/灵光同桌演化） + 底部悬浮宣纸递笺条 */
const PR = {
  stage: 'world', // dossier | world | cast | planning | scenes | writing
  mode: 'board',  // 'board' (灵光排阵) | 'skeleton' (骨架草图)
  beat: 3,        // 保留兼容旧链接与快捷跳转
  intentIdx: 0,
  note: '',
  ctxOpen: false,
  unfoldId: null,
  hoverId: null,
  editing: new Set(),
  cardFeedback: {},
  stream: null,
  timer: null,
  dossierDrafts: [
    { id: 'dd_intro', targetType: 'dossier_field', fieldKey: 'intro', label: '介绍', status: 'pending', selected: true, links: ['承接 → [本轮] 故事种子'],
      payload: { name: '介绍（intro）', role: '面向读者的核心钩子', text: '这是一本关于“被记住”的书。雾港城的雾会吞掉名字，而一个只会抄书的少年决定把每个消失的人重新写回世上——哪怕代价是他自己的名字。' } },
    { id: 'dd_seed', targetType: 'dossier_field', fieldKey: 'storySeed', label: '故事种子', status: 'pending', selected: true, links: ['定调 → [本轮] 基调'],
      payload: { name: '故事种子（storySeed）', role: '开篇意象起点', text: '一页不属于任何书的空白残章，每逢雾起便自行渗出半行湿墨，写着下一个即将被全城遗忘之人的名字。' } },
    { id: 'dd_tone', targetType: 'dossier_field', fieldKey: 'tone', label: '基调', status: 'pending', selected: true, links: [],
      payload: { name: '基调（tone）', role: '全书情绪温度', text: '清冷克制，悬疑之下保有温度；雾既是吞噬名字的灾厄，也是旧秘密的庇护。' } },
  ],
};

PR.stageObj = () => D.studio.stages.find((s) => s.id === PR.stage) || D.studio.stages[0];

PR.draftsOf = (stageId = PR.stage) => {
  if (stageId === 'dossier') return PR.dossierDrafts;
  if (stageId === 'world') return D.studio.worldBundleDrafts;
  if (stageId === 'cast') return D.prepRounds.find((r) => r.id === 'round_2')?.drafts || [];
  if (stageId === 'planning') return D.studio.planDrafts;
  if (stageId === 'scenes') return D.studio.sceneDrafts;
  return [];
};

PR.pendingCount = (stageId) => PR.draftsOf(stageId).filter((d) => d.status === 'pending').length;

PR.defaultNote = () => {
  const s = PR.stageObj();
  return s.intents[PR.intentIdx]?.[1] || '';
};

PR.kindMeta = (t) => ({
  dossier_field: { glyph: '卷', tag: '卷宗字段' },
  story_faction: { glyph: '势', tag: '势力 · 印信' },
  story_location: { glyph: '地', tag: '地点 · 舆图' },
  story_rule: { glyph: '界', tag: '规则 · 律令' },
  story_item: { glyph: '器', tag: '器物 · 器物签' },
  story_character: { glyph: '人', tag: '人物 · 名帖' },
  story_relationship: { glyph: '络', tag: '关系 · 金线' },
  chapter_plan: { glyph: '纲', tag: '章纲 · 节拍' },
  scene_plan: { glyph: '场', tag: '场景 · 戏牌' },
}[t] || { glyph: '灵', tag: '灵稿提案' });

PR.cardTitle = (d) => {
  const p = d.payload || {};
  return d.targetType === 'story_relationship'
    ? `${p.relationType || '关系'} · ${p.label || '人物脉络'}`
    : (p.name || p.title || d.label || '未命名提案');
};

PR.cardRole = (d) => {
  const p = d.payload || {};
  return p.role || p.narrativeRole || p.factionType || p.locationType || p.ruleType || p.pov || PR.kindMeta(d.targetType).tag;
};

PR.cardExcerpt = (d) => {
  const p = d.payload || {};
  return p.text || p.summary || p.description || p.personality || p.goal || p.outline || p.ideology || '点击展卷查看完整字段并审阅落墨。';
};

/* ---------- 计算沙盘卡片之间的因果金线（纯前端解析 links / 因果顺序） ---------- */
PR.computeEdges = (items, isSkel) => {
  const edges = [];
  const seen = new Set();
  const norm = (s) => String(s || '').replace(/（.*?）/g, '').trim();
  const titleOf = (x) => norm(isSkel ? x.title : PR.cardTitle(x));

  items.forEach((src) => {
    const links = src.links || [];
    links.forEach((raw) => {
      const m = String(raw).match(/^([^→]+?)→\s*(?:\[本轮\]\s*)?(.+)$/);
      const label = m ? m[1].trim() : '因果';
      const targetName = norm(m ? m[2] : raw);
      const dst = items.find((x) => x.id !== src.id && (titleOf(x).includes(targetName) || targetName.includes(titleOf(x))));
      if (dst) {
        const pairKey = [src.id, dst.id].sort().join('::');
        if (!seen.has(pairKey)) {
          seen.add(pairKey);
          edges.push({ from: src.id, to: dst.id, label });
        }
      }
    });
  });

  /* 若没有显式内部连线（如章纲/场景顺承或人物群像），自动拉出秩序金线 */
  if (!edges.length && items.length >= 2) {
    for (let i = 0; i < items.length - 1; i++) {
      const label = PR.stage === 'planning' ? '续章' : PR.stage === 'scenes' ? '交接' : PR.stage === 'cast' ? '同卷群像' : '承接';
      edges.push({ from: items[i].id, to: items[i + 1].id, label });
    }
  }
  return edges;
};

/* ---------- 渲染单张沙盘纸牌（极简 3 行精要，绝不拥挤） ---------- */
PR.renderSandCard = (d) => {
  const km = PR.kindMeta(d.targetType);
  const title = PR.cardTitle(d);
  const role = PR.cardRole(d);
  const excerpt = PR.cardExcerpt(d);
  const done = d.status !== 'pending';
  const statusTag = d.status === 'applied'
    ? '<span class="seal">已落墨</span>'
    : d.status === 'discarded'
      ? '<span class="cmark cmark--faded">已光散</span>'
      : '<span class="tag light">灵 · 待审</span>';

  return `<article class="sb-card ${d.status === 'applied' ? 'is-applied' : d.status === 'discarded' ? 'is-discarded' : ''}" data-sb-id="${d.id}" data-prd="${d.id}">
    <div class="sb-card__top">
      <span class="sb-card__glyph">${km.glyph}</span>
      <h4 class="sb-card__title">${U.esc(title)}</h4>
      ${statusTag}
    </div>
    <div class="sb-card__role">${U.esc(role)}</div>
    <p class="sb-card__excerpt">${U.esc(excerpt)}</p>
    ${(d.links || []).length ? `<div class="sb-card__links">${d.links.slice(0, 2).map((lk) => `<span class="sb-card__link">${U.esc(lk.replace(/\[本轮\]\s*/g, ''))}</span>`).join('')}</div>` : ''}
    <div class="sb-card__ops">
      <button class="btn sm ghost" type="button" data-sb-unfold="${d.id}">展卷细审</button>
      <span class="grow"></span>
      ${!done ? `
        <button class="btn sm ghost" type="button" data-pr-discard="${d.id}">光散</button>
        <button class="btn sm ink" type="button" data-pr-apply="${d.id}">落墨</button>
      ` : '<span class="small muted">点卡片可回看</span>'}
    </div>
  </article>`;
};

PR.renderSkelCard = (sk) => `
  <article class="sb-card is-skel ${sk.selected ? '' : 'is-off'}" data-sb-id="${sk.id}">
    <div class="sb-card__top">
      <input type="checkbox" data-sk-sel="${sk.id}" ${sk.selected ? 'checked' : ''} title="勾选以展开">
      <span class="sb-card__glyph">${sk.glyph}</span>
      <input class="sb-skel-in" data-sk-title="${sk.id}" value="${U.esc(sk.title)}">
      <button class="btn ghost sm" type="button" data-sk-del="${sk.id}" title="移出草图">×</button>
    </div>
    <div class="sb-card__role">${U.esc(sk.role)}</div>
    <textarea class="sb-skel-note" data-sk-note="${sk.id}" rows="3">${U.esc(sk.note)}</textarea>
    ${(sk.links || []).length ? `<div class="sb-card__links">${sk.links.slice(0, 2).map((lk) => `<span class="sb-card__link">${U.esc(lk.replace(/\[本轮\]\s*/g, ''))}</span>`).join('')}</div>` : ''}
  </article>`;

/* ---------- 点牌原位「展卷细审」（780px 宽幅宣纸阅读与编辑面板） ---------- */
PR.renderUnfold = (drafts) => {
  if (!PR.unfoldId) return '';
  const idx = drafts.findIndex((x) => x.id === PR.unfoldId);
  const d = drafts[idx];
  if (!d) return '';
  const km = PR.kindMeta(d.targetType);
  const p = d.payload || {};
  const done = d.status !== 'pending';
  const edit = PR.editing.has(d.id);
  const title = PR.cardTitle(d);
  const prev = idx > 0 ? drafts[idx - 1] : null;
  const next = idx < drafts.length - 1 ? drafts[idx + 1] : null;

  let detailHtml = '';
  if (edit && !done) {
    if (d.targetType === 'dossier_field') {
      detailHtml = `<div class="f-grid" data-pr-form="${d.id}">${U.fText('text', d.label, p.text, { rows: 5 })}</div>`;
    } else if (d.targetType === 'story_rule') {
      detailHtml = `<div class="f-grid" data-pr-form="${d.id}">
        ${U.fInput('title', '规则标题', p.title, { span: true })}
        ${U.fInput('ruleType', '规则类型', p.ruleType || '')}${U.fInput('priority', '优先级', p.priority || '高')}
        ${U.fText('summary', '规则简介', p.summary || '', { rows: 3 })}
        ${U.fText('cost', '代价', p.cost || '', { rows: 2 })}
        ${U.fText('violationConsequence', '违背后果', p.violationConsequence || '', { rows: 2 })}
      </div>`;
    } else if (d.targetType === 'story_relationship') {
      detailHtml = `<div class="f-grid" data-pr-form="${d.id}">
        ${U.fSelect('relationType', '关系类型', p.relationType, D.relTypes)}
        ${U.fInput('label', '关系标签', p.label || '')}
        ${U.fText('description', '关系说明', p.description || '', { rows: 3 })}
      </div>`;
    } else {
      detailHtml = `<div class="f-grid" data-pr-form="${d.id}">
        ${U.fInput(p.title !== undefined && !p.name ? 'title' : 'name', '名称 / 标题', p.name || p.title || '', { span: true })}
        ${p.summary !== undefined ? U.fText('summary', '核心简介', p.summary, { rows: 3 }) : ''}
        ${p.personality !== undefined ? U.fText('personality', '性格', p.personality, { rows: 2 }) : ''}
        ${p.motivation !== undefined ? U.fText('motivation', '动机', p.motivation, { rows: 2 }) : ''}
        ${p.goal !== undefined ? U.fText('goal', '目标', p.goal, { rows: 2 }) : ''}
        ${p.outline !== undefined ? U.fText('outline', '大纲 / 背景', p.outline, { rows: 4 }) : ''}
        ${p.conflict !== undefined ? U.fText('conflict', '核心冲突', p.conflict, { rows: 2 }) : ''}
        ${p.ideology !== undefined ? U.fText('ideology', '核心理念', p.ideology, { rows: 2 }) : ''}
        ${p.atmosphere !== undefined ? U.fText('atmosphere', '氛围 / 规则', p.atmosphere, { rows: 2 }) : ''}
      </div>`;
    }
  } else if (d.targetType === 'dossier_field') {
    const cur = D.project[d.fieldKey] || '';
    detailHtml = `<div class="pr-card__grid">
      <div class="plan-f"><span>当前卷宗</span><p class="serif ${cur ? '' : 'muted'}">${U.esc(cur || '（未落笔）')}</p></div>
      <div class="plan-f" style="border-color:color-mix(in srgb,var(--light) 42%,transparent)"><span>书灵提案</span><p class="serif">${U.esc(p.text)}</p></div>
    </div>`;
  } else if (d.targetType === 'story_rule') {
    detailHtml = `<p class="serif" style="margin:0;font-size:15.5px;line-height:1.9">${U.esc(p.summary)}</p>
      <div class="wd-rule-box">
        <div class="wd-callout"><b>代价</b><span class="small">${U.esc(p.cost)}</span></div>
        <div class="wd-callout gold"><b>违背后果</b><span class="small">${U.esc(p.violationConsequence)}</span></div>
      </div>
      <div class="pr-card__grid"><div class="plan-f"><span>触发条件</span><p>${U.esc(p.condition)}</p></div><div class="plan-f"><span>生效效果</span><p>${U.esc(p.effect)}</p></div></div>`;
  } else {
    const pairs = [
      ['定位 / 类型', p.role || p.narrativeRole || p.factionType || p.locationType || p.pov],
      ['核心简介', p.summary || p.description],
      ['性格 / 理念', p.personality || p.ideology],
      ['动机 / 目标', p.motivation || p.goal],
      ['大纲 / 背景', p.outline || p.background],
      ['冲突 / 氛围', p.conflict || p.atmosphere],
      ['规则 / 钩子', p.accessRule || p.nextHook || p.constraints],
    ].filter(([, v]) => v);
    detailHtml = `<div class="pr-card__grid">${pairs.map(([k, v]) => `<div class="plan-f"><span>${k}</span><p class="serif">${U.esc(v)}</p></div>`).join('')}</div>`;
  }

  return `<div class="sb-unfold-mask" id="sbUnfoldMask">
    <section class="sb-unfold">
      <header class="sb-unfold__head">
        <span class="sb-card__glyph">${km.glyph}</span>
        <div class="grow">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <h3 class="serif" style="font-size:18px;margin:0">${U.esc(title)}</h3>
            <span class="tag">${km.tag}</span>
            ${d.status === 'applied' ? '<span class="seal">已落墨入正史</span>' : d.status === 'discarded' ? '<span class="cmark cmark--faded">已光散</span>' : '<span class="tag light">灵 · 待审</span>'}
          </div>
          ${(d.links || []).length ? `<div class="sb-card__links" style="margin-top:5px">${d.links.map((lk) => `<span class="sb-card__link">${U.esc(lk)}</span>`).join('')}</div>` : ''}
        </div>
        <button class="btn sm ghost" type="button" data-sb-nav="${prev ? prev.id : ''}" ${prev ? '' : 'disabled'}>← 上一张</button>
        <span class="small muted">${idx + 1}/${drafts.length}</span>
        <button class="btn sm ghost" type="button" data-sb-nav="${next ? next.id : ''}" ${next ? '' : 'disabled'}>下一张 →</button>
        <button class="btn sm ghost" type="button" id="sbUnfoldClose">收卷</button>
      </header>

      <div class="sb-unfold__body">
        ${detailHtml}
        ${!done && !edit ? `<div class="td-card-fb">
          <input type="text" data-pr-fb="${d.id}" value="${U.esc(PR.cardFeedback[d.id] || '')}" placeholder="对这张提案提一句批注（如：冲突更冷峻、和夜巡司纠葛更深）…">
          <button class="btn sm light" type="button" data-pr-rewrite="${d.id}">按批注重拟</button>
        </div>` : ''}
      </div>

      <footer class="sb-unfold__foot">
        <span class="small muted">采用前不会写入正式档案</span>
        <span class="grow"></span>
        ${!done ? (edit
          ? `<button class="btn sm" type="button" data-pr-edit="${d.id}">取消修改</button><button class="btn sm ink" type="button" data-pr-save="${d.id}">保存微调</button>`
          : `<button class="btn sm" type="button" data-pr-edit="${d.id}">原地改字</button><button class="btn sm ghost" type="button" data-pr-discard="${d.id}">光散丢弃</button><button class="btn sm ink" type="button" data-pr-apply="${d.id}">落墨入正史</button>`)
          : `<button class="btn sm" type="button" id="sbUnfoldClose2">返回沙盘</button>`}
      </footer>
    </section>
  </div>`;
};

/* ---------- 阶 ⑥ 执笔闭环沙盘视图 ---------- */
PR.renderWritingDesk = () => `
  <div class="sb-board">
    ${D.scenes.map((sc) => `
      <article class="sb-card ${sc.sum === 'confirmed' && sc.hand === 'confirmed' ? 'is-applied' : ''}" data-sb-id="sc_${sc.n}">
        <div class="sb-card__top">
          <span class="sb-card__glyph">场</span>
          <h4 class="sb-card__title">#${sc.n} ${U.esc(sc.title)}</h4>
          <span class="small muted">${sc.words} 字</span>
        </div>
        <div class="sb-card__role">${U.esc(sc.pov)} · ${U.esc(sc.loc)} · ${U.esc(sc.time)}</div>
        <div class="sc-lamps">${CH.sceneLamps(sc)}</div>
        <div class="sb-card__ops">
          <button class="btn sm light" type="button" data-td-open-scene="${sc.n}:version">铺夹页起草</button>
          <span class="grow"></span>
          <button class="btn sm ghost" type="button" data-td-open-scene="${sc.n}:summary">提炼摘要 →</button>
        </div>
      </article>`).join('')}
  </div>`;

/* ---------- 主渲染：仅「顶缘墨尺 + 100% 宣纸沙盘桌 + 底部悬浮递笺条」 ---------- */
V.prep = () => {
  const st = PR.stageObj();
  const drafts = PR.draftsOf();
  const pendList = drafts.filter((d) => d.status === 'pending');
  const selPend = pendList.filter((d) => d.selected).length || pendList.length;
  const noteVal = PR.note || PR.defaultNote();
  const skelSel = st.skeleton.filter((x) => x.selected).length;
  const relPend = (D.relDrafts || []).filter((x) => x.status === 'pending').length;
  const isSkel = PR.mode === 'skeleton' || (!drafts.length && st.id !== 'writing');
  const activeCtx = st.contexts.filter((c) => c.on).length;
  const boardItems = isSkel ? st.skeleton : drafts;
  const isTriad = boardItems.length === 3;

  return V.shell('preparation', `
  <div class="sb-wrap">
    <nav class="sb-ruler" aria-label="六阶推演墨尺">
      ${D.studio.stages.map((s) => {
        const pend = PR.pendingCount(s.id);
        return `<button type="button" class="sb-ruler__tab ${s.id === PR.stage ? 'on' : ''}" data-td-stage="${s.id}">
          <span class="sb-ruler__num">${s.num}</span>
          <span>${s.title}</span>
          ${pend ? `<span class="sb-ruler__dot">${pend}</span>` : ''}
        </button>`;
      }).join('')}

      <div class="sb-ruler__right">
        ${st.id !== 'writing' ? `
          <div class="sb-mode-seg" role="tablist">
            <button type="button" class="${!isSkel ? 'on' : ''}" data-sb-mode="board">灵光排阵 · ${drafts.length}</button>
            <button type="button" class="${isSkel ? 'on' : ''}" data-sb-mode="skeleton">骨架草图 · ${st.skeleton.length}</button>
          </div>
          ${!isSkel && pendList.length ? `<button class="btn sm ink" type="button" id="tdBatchApply">按金线顺序一键落墨（${selPend}）</button>` : ''}
          ${isSkel ? `<button class="btn sm" type="button" id="tdAddSkel">+ 添一空位</button>` : ''}
        ` : `<button class="btn sm light" type="button" id="tdGoChapter">前往章节执笔 →</button>`}
      </div>
    </nav>

    <section class="sb-desk" id="sbDesk">
      <div class="sb-desk__whisper">
        <span><b>书灵案头观察</b>${U.esc(st.diagnosis)}</span>
        <div style="display:flex;align-items:center;gap:10px">
          ${relPend ? `<button type="button" class="btn sm ghost light-text" data-view="rel">关系灵光层 · ${relPend} 条待审 →</button>` : ''}
          ${st.roadmap ? `<span class="proto-note future">${st.roadmap}</span>` : ''}
        </div>
      </div>

      ${PR.stream ? `<div class="sb-stream-bar">
        <span class="bs-tier-badge t-l2">${PR.stream.status === 'succeeded' ? '显墨完成' : '凝墨推演中'}</span>
        <span class="sb-stream-bar__txt">${U.esc(PR.stream.fields[PR.stream.fields.length - 1]?.label || '正在翻阅金线正史…')} · ${U.esc((PR.stream.fields[PR.stream.fields.length - 1]?.text || '').slice(-46))}</span>
        <span class="small muted">${PR.stream.elapsed}s</span>
        ${!['succeeded', 'canceled'].includes(PR.stream.status)
          ? `<button class="btn sm seal" type="button" id="tdStop">停止</button>`
          : `<button class="btn sm ghost" type="button" id="tdDismissStream">收起</button>`}
      </div>` : ''}

      ${st.id === 'writing' ? PR.renderWritingDesk() : `
        <div class="sb-board ${isTriad ? 'is-triad' : ''}" id="sbBoard">
          <svg class="sb-svg" id="sbSvg" aria-hidden="true"></svg>
          ${isSkel
            ? st.skeleton.map(PR.renderSkelCard).join('')
            : drafts.map(PR.renderSandCard).join('')}
        </div>

        ${!isSkel ? PR.renderUnfold(drafts) : ''}

        <div class="sb-dock-bar">
          <div class="sb-dock-bar__top">
            ${st.intents.map(([label], i) => `<button type="button" class="sb-intent-chip ${i === PR.intentIdx ? 'on' : ''}" data-td-intent="${i}">${U.esc(label)}</button>`).join('')}
            <div class="sb-ctx-pop-wrap">
              <button type="button" class="btn sm ghost" id="sbCtxToggle" style="color:var(--gold)">金线参考 ${activeCtx}/${st.contexts.length} ▴</button>
              ${PR.ctxOpen ? `<div class="sb-ctx-pop">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <b class="serif small" style="color:var(--gold)">本次带入的上游正史（透明勾选）</b>
                  <button class="btn ghost sm" type="button" id="sbCtxClose">收起</button>
                </div>
                <div class="td-ctx-chips">
                  ${st.contexts.map((c) => `<button type="button" class="td-ctx-chip ${c.on ? 'on' : ''}" data-td-ctx="${c.id}"><b>${c.kind}</b>${U.esc(c.name)}</button>`).join('')}
                </div>
              </div>` : ''}
            </div>
          </div>
          <div class="sb-dock-bar__row">
            <input class="sb-dock-bar__in" id="tdNote" type="text" value="${U.esc(noteVal)}" placeholder="递给书灵一句推演要求（回车即在沙盘上铺牌显墨）…">
            <button class="btn sm" type="button" id="tdGenSkel">拟骨架草图</button>
            <button class="btn sm light" type="button" id="tdExpandNow">请书灵推演（${skelSel || st.skeleton.length}）</button>
          </div>
        </div>
      `}
    </section>
  </div>`);
};

/* ---------- 动态绘制沙盘纸牌间的真实 SVG 因果金线 ---------- */
PR.drawThreads = () => {
  const board = $('#sbBoard');
  const svg = $('#sbSvg');
  if (!board || !svg) return;
  const st = PR.stageObj();
  if (st.id === 'writing') return;
  const drafts = PR.draftsOf();
  const isSkel = PR.mode === 'skeleton' || !drafts.length;
  const items = isSkel ? st.skeleton : drafts;
  const edges = PR.computeEdges(items, isSkel);
  const bRect = board.getBoundingClientRect();
  if (!bRect.width || !bRect.height) return;

  svg.setAttribute('viewBox', `0 0 ${Math.round(bRect.width)} ${Math.round(bRect.height)}`);
  const hot = PR.hoverId;

  const html = edges.map((ed) => {
    const elA = board.querySelector(`[data-sb-id="${ed.from}"]`);
    const elB = board.querySelector(`[data-sb-id="${ed.to}"]`);
    if (!elA || !elB) return '';
    const rA = elA.getBoundingClientRect();
    const rB = elB.getBoundingClientRect();
    const ax = rA.left - bRect.left + rA.width / 2;
    const ay = rA.top - bRect.top + rA.height / 2;
    const bx = rB.left - bRect.left + rB.width / 2;
    const by = rB.top - bRect.top + rB.height / 2;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2 - (Math.abs(ay - by) < 40 ? 28 : 0);
    const cls = !hot ? '' : (ed.from === hot || ed.to === hot) ? 'is-hot' : 'is-dim';
    const labelW = Math.max(38, ed.label.length * 13 + 14);
    return `
      <path class="sb-thread ${cls}" d="M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}" />
      <rect class="sb-thread-bg ${cls}" x="${(mx - labelW / 2).toFixed(1)}" y="${(my - 10).toFixed(1)}" width="${labelW}" height="20" />
      <text class="sb-thread-pill ${cls}" x="${mx.toFixed(1)}" y="${(my + 4).toFixed(1)}" text-anchor="middle">${U.esc(ed.label)}</text>`;
  }).join('');

  svg.innerHTML = html;

  /* 悬停某张纸牌时柔化非关联牌 */
  const linkedIds = new Set(hot ? [hot] : []);
  if (hot) edges.forEach((e) => { if (e.from === hot) linkedIds.add(e.to); if (e.to === hot) linkedIds.add(e.from); });
  board.querySelectorAll('.sb-card[data-sb-id]').forEach((c) => {
    c.classList.toggle('is-dim', Boolean(hot) && !linkedIds.has(c.dataset.sbId));
  });
};

PR.buildDraftFromSkel = (stageId, sk, idx) => {
  const id = `td_${stageId}_${Date.now()}_${idx}`;
  if (stageId === 'dossier') return { id, targetType: 'dossier_field', fieldKey: 'intro', label: sk.title, status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, role: sk.role, text: sk.note + '（书灵结合核心创意扩写而成，可展卷微调后落墨。）' } };
  if (stageId === 'world') {
    if (sk.kind === 'faction') return { id, targetType: 'story_faction', status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, factionType: '地下组织', narrativeRole: sk.role, status: '存续', visibility: '隐秘', importance: 7, summary: sk.note, ideology: '在雾中守住旧物与契约。', goal: '争夺失落的残页线索。' } };
    if (sk.kind === 'location') return { id, targetType: 'story_location', status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, aliases: [], locationType: '秘境', parentName: '西港', narrativeRole: sk.role, importance: 6, dangerLevel: '高', visibility: '隐秘', summary: sk.note, atmosphere: '海雾湿冷，灯火微弱。', accessRule: '须持信物入内。' } };
    if (sk.kind === 'rule') return { id, targetType: 'story_rule', status: 'pending', selected: true, links: sk.links || [], payload: { title: sk.title, ruleType: '契约法则', priority: '高', summary: sk.note, condition: '在沉船暗坞以旧物立契', effect: '契约生效且无法抵赖', cost: '抵押一段真实记忆', violationConsequence: '大雾之夜最先听见自己名字被念出' } };
    return { id, targetType: 'story_item', status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, itemType: '灵器', summary: sk.note, narrativeRole: sk.role, cost: '听雾后失聪半日' } };
  }
  if (stageId === 'cast') {
    if (sk.kind === 'relationship') return { id, targetType: 'story_relationship', status: 'pending', selected: true, links: sk.links || [], endpointMap: {}, payload: { sourceKey: 'c0', targetKey: 'c3', relationType: '对手', label: sk.title, description: sk.note } };
    return { id, targetType: 'story_character', status: 'pending', selected: true, links: sk.links || [], payload: { key: `k_${idx}`, name: sk.title, aliases: [], role: sk.role, kind: '人类', importance: 7, personality: sk.note, motivation: '在雾港城封锁升级前保住自己守护的秘密。', background: '与天机阁或夜巡司存在未了旧账。' } };
  }
  if (stageId === 'planning') {
    return { id, targetType: 'chapter_plan', status: 'pending', selected: true, links: sk.links || [], payload: { title: sk.title, volumeId: 'v1', orderIndex: 4 + idx, estimatedWords: 3600, goal: sk.role, outline: sk.note, conflict: '主角行动触发夜巡司与暗潮社双重警觉。', constraints: '保留阿雾影子的悬念，不提前揭底。' } };
  }
  return { id, targetType: 'scene_plan', status: 'pending', selected: true, links: sk.links || [], payload: { title: sk.title, pov: sk.role.includes('阿雾') ? '阿雾' : '沈砚', loc: '夜巡司衙署 / 名册库', time: '第四夜·子时', goal: sk.role, outline: sk.note, conflict: '时间紧迫且不可熄灭手中青灯。', nextHook: '远处钟声忽然提前响起。' } };
};

PR.applyOne = (d) => {
  const p = d.payload;
  d.status = 'applied';
  if (d.targetType === 'dossier_field' && d.fieldKey) { D.project[d.fieldKey] = p.text; }
  else if (d.targetType === 'story_faction') {
    const nf = { id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, ...p, canonStatus: 'confirmed', structure: '密网分堂', resources: '残页与旧船坞', members: [], locations: [] };
    D.factions.unshift(nf);
    if (p.name === '暗潮社') {
      D.entityLinks.unshift({ id: `el_b_${Date.now()}`, sourceType: 'faction', sourceId: nf.id, targetType: 'faction', targetId: 'f2', type: '利用', label: '西港暗通款曲', direction: 'bidirectional', strength: 7, isCurrent: true, startsAt: '第 6 章', endsAt: '', canonStatus: 'draft', storage: '势力关系', description: '暗潮社暗中向夜巡司通报散客动向，以换取沉船暗坞半夜不被清查。' });
    }
  } else if (d.targetType === 'story_location') {
    const parent = D.locations.find((l) => l.name === p.parentName);
    const nl = { id: `l_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, parentId: parent?.id || null, ...p, aliases: p.aliases || [], lifecycleStatus: '存续', canonStatus: 'confirmed', description: p.summary, environment: '', terrain: '', climate: '', stateCount: 0, ruleCount: 0, factionCount: 0, children: [] };
    D.locations.push(nl); D.locById[nl.id] = nl; LT.rebuildChildren?.();
    const ac = D.factions.find((f) => f.name === '暗潮社');
    if (ac && p.name === '沉船暗坞') {
      ac.locations.push(nl.name);
      D.entityLinks.unshift({ id: `el_bl_${Date.now()}`, sourceType: 'faction', sourceId: ac.id, targetType: 'location', targetId: nl.id, type: '据点', label: '西港地下黑市', direction: 'directed', strength: 9, isCurrent: true, startsAt: '第 6 章', endsAt: '', canonStatus: 'confirmed', storage: '地点势力', description: '暗潮社借沉船龙骨腹地设立的地下残页拍卖暗坞。' });
    }
  } else if (d.targetType === 'story_rule') {
    const nr = { id: `ru_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, ...p, canonStatus: 'confirmed', exception: '尚无已知例外', visibility: '隐秘' };
    D.rules.unshift(nr);
    const ac = D.factions.find((f) => f.name === '暗潮社');
    if (ac && p.title === '潮契不可背') {
      D.entityLinks.unshift({ id: `el_br_${Date.now()}`, sourceType: 'faction', sourceId: ac.id, targetType: 'world_rule', targetId: nr.id, type: '维护', label: '暗坞立契铁律', direction: 'directed', strength: 9, isCurrent: true, startsAt: '第 6 章', endsAt: '', canonStatus: 'confirmed', storage: '势力规则', description: '暗潮社所有旧物与残页交易皆以潮契约束，违约者雾夜听名。' });
    }
  } else if (d.targetType === 'story_item') { D.storyItems.unshift({ id: `it_${Date.now()}`, ...p, canonStatus: 'confirmed', origin: '西港暗潮社', appearance: '灰白海螺壳', function: p.summary, effect: '听雾辨位', limitation: '受强光干扰', owner: '暗潮社', location: '西港', lifecycleStatus: '存续', visibility: '隐秘' }); }
  else if (d.targetType === 'story_character') {
    const nc = { id: `c${D.characters.length}`, ...p, aliases: p.aliases || [], lifeStatus: '存活', canonStatus: 'confirmed', identityCount: 0, stateCount: 0, identities: [], states: [], relCount: 0, updatedAt: '刚刚' };
    D.characters.unshift(nc); D.charById[nc.id] = nc;
  } else if (d.targetType === 'story_relationship') {
    const a = D.charById[p.sourceKey] ? p.sourceKey : D.characters[0].id;
    const b = D.charById[p.targetKey] ? p.targetKey : D.characters[1].id;
    D.relationships.unshift({ id: `r_${Date.now()}`, a, b, type: p.relationType, label: p.label || '', direction: p.direction || 'bidirectional', canonStatus: 'confirmed', strength: p.importance || 7, isCurrent: true, startsAt: '第 4 章', endsAt: '', description: p.description, storage: '通用关系' });
  } else if (d.targetType === 'chapter_plan') {
    D.chapterPlans.push({ id: `pl_${Date.now()}`, status: 'planned', linkedChapterId: null, ...p });
  } else if (d.targetType === 'scene_plan') {
    D.scenes.push({ id: `sc_${Date.now()}`, chapterId: 'ch3', n: D.scenes.length + 1, title: p.title, pov: p.pov, loc: p.loc, time: p.time, status: 'planned', canonStatus: 'draft', plan: true, body: false, sum: 'none', hand: 'none', words: 0, text: '', planF: { goal: p.goal, outline: p.outline, conflict: p.conflict, choice: '', consequence: '', readerPromise: '', readerPayoff: '', nextHook: p.nextHook || '' } });
  }
};

PR.runStream = async () => {
  const st = PR.stageObj();
  const chosen = st.skeleton.filter((x) => x.selected);
  if (!chosen.length) { toast('请至少在骨架草图中勾选一项'); return; }
  if (PR.timer) clearInterval(PR.timer);
  PR.mode = 'board';
  PR.unfoldId = null;
  PR.ctxOpen = false;
  PR.stream = { status: 'pending', phase: 'preparing', elapsed: 0, stopping: false, fields: [] };
  window.BS?.setStreaming?.(true);
  PR.timer = setInterval(() => { if (PR.stream) { PR.stream.elapsed++; PR.rerender(); } }, 1000);
  PR.rerender();
  await wait(320);
  if (!PR.stream || PR.stream.status !== 'pending') return;
  PR.stream.status = 'running'; PR.stream.phase = 'writing'; PR.rerender();
  const built = [];
  for (let idx = 0; idx < chosen.length; idx++) {
    if (!PR.stream || PR.stream.status !== 'running') return;
    const sk = chosen[idx];
    const d = PR.buildDraftFromSkel(st.id, sk, idx);
    built.push(d);
    const full = `${sk.role} —— ${sk.note}`;
    const item = { label: `${sk.kindLabel} · ${sk.title}`, text: '' };
    PR.stream.fields.push(item);
    for (let i = 14; i <= full.length + 14; i += 14) {
      if (!PR.stream || PR.stream.status !== 'running') return;
      item.text = full.slice(0, i);
      PR.rerender();
      await wait(90);
    }
  }
  if (!PR.stream || PR.stream.status !== 'running') return;
  PR.stream.status = 'saving'; PR.rerender();
  await wait(240);
  if (!PR.stream || PR.stream.status !== 'saving') return;
  clearInterval(PR.timer); PR.timer = null;
  PR.stream.status = 'succeeded';
  if (st.id === 'dossier') PR.dossierDrafts = built;
  else if (st.id === 'world') D.studio.worldBundleDrafts = built;
  else if (st.id === 'cast') D.prepRounds.find((r) => r.id === 'round_2').drafts = built;
  else if (st.id === 'planning') D.studio.planDrafts = built;
  else if (st.id === 'scenes') D.studio.sceneDrafts = built;
  window.BS?.setStreaming?.(false);
  PR.rerender();
  window.BS?.whisperMsg?.(`宣纸沙盘已铺出 ${built.length} 张灵光牌，点任意牌可展卷细审`, '沙盘');
};

PR.rerender = () => {
  $('#view-prep').innerHTML = V.prep();
  requestAnimationFrame(() => PR.drawThreads());
  window.BS?.renderDock?.();
};
A.enter_prep = () => PR.rerender();
window.addEventListener('resize', () => { if ($('#view-prep.on')) PR.drawThreads(); });

/* 悬停沙盘纸牌高亮关联金线 */
document.addEventListener('mouseover', (e) => {
  if (!e.target.closest('#sbBoard')) return;
  const c = e.target.closest('.sb-card[data-sb-id]');
  const next = c ? c.dataset.sbId : null;
  if (next !== PR.hoverId) { PR.hoverId = next; PR.drawThreads(); }
});
document.addEventListener('mouseout', (e) => {
  if (!e.target.closest('#sbBoard')) return;
  if (!e.relatedTarget || !e.relatedTarget.closest('#sbBoard')) {
    if (PR.hoverId) { PR.hoverId = null; PR.drawThreads(); }
  }
});

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-prep')) return;
  if (e.target.id === 'tdNote') { PR.note = e.target.value; return; }
  const st = PR.stageObj();
  if (e.target.dataset.skTitle) { const sk = st.skeleton.find((x) => x.id === e.target.dataset.skTitle); if (sk) sk.title = e.target.value; }
  if (e.target.dataset.skNote) { const sk = st.skeleton.find((x) => x.id === e.target.dataset.skNote); if (sk) sk.note = e.target.value; }
  if (e.target.dataset.prFb) { PR.cardFeedback[e.target.dataset.prFb] = e.target.value; }
});
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'tdNote' && e.key === 'Enter') { e.preventDefault(); PR.runStream(); }
});
document.addEventListener('change', (e) => {
  if (!e.target.closest('#view-prep')) return;
  const skSel = e.target.closest('[data-sk-sel]');
  if (skSel) { const sk = PR.stageObj().skeleton.find((x) => x.id === skSel.dataset.skSel); if (sk) sk.selected = skSel.checked; PR.rerender(); return; }
});

document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-prep')) return;
  const sg = e.target.closest('[data-td-stage]');
  if (sg) {
    PR.stage = sg.dataset.tdStage; PR.intentIdx = 0; PR.note = ''; PR.stream = null; PR.unfoldId = null; PR.ctxOpen = false;
    PR.mode = PR.draftsOf(PR.stage).length ? 'board' : 'skeleton';
    PR.rerender(); return;
  }
  const md = e.target.closest('[data-sb-mode]');
  if (md) { PR.mode = md.dataset.sbMode; PR.unfoldId = null; PR.rerender(); return; }
  const it = e.target.closest('[data-td-intent]');
  if (it) { PR.intentIdx = Number(it.dataset.tdIntent); PR.note = ''; PR.rerender(); return; }
  if (e.target.id === 'sbCtxToggle') { PR.ctxOpen = !PR.ctxOpen; PR.rerender(); return; }
  if (e.target.id === 'sbCtxClose') { PR.ctxOpen = false; PR.rerender(); return; }
  const ctx = e.target.closest('[data-td-ctx]');
  if (ctx) { const c = PR.stageObj().contexts.find((x) => x.id === ctx.dataset.tdCtx); if (c) c.on = !c.on; PR.rerender(); return; }
  if (e.target.id === 'tdGoChapter') { go('chapter'); return; }
  const os = e.target.closest('[data-td-open-scene]');
  if (os) { const [n, tab] = os.dataset.tdOpenScene.split(':'); CH.sel = 3; CH.tab = 'flow'; CH.scene = Number(n); CH.sceneTab = tab; go('chapter'); return; }
  if (e.target.id === 'tdGenSkel') { PR.mode = 'skeleton'; PR.unfoldId = null; PR.rerender(); toast('已切换至骨架草图，可直接改名增删再一键展开'); return; }
  if (e.target.id === 'tdAddSkel') {
    const st = PR.stageObj();
    st.skeleton.push({ id: `sk_${Date.now()}`, kind: st.skeleton[0]?.kind || 'character', kindLabel: st.skeleton[0]?.kindLabel || '新增项', glyph: st.skeleton[0]?.glyph || '灵', title: '未命名新条目', role: '点击补充定位', note: '输入你想让书灵围绕展开的方向……', selected: true, links: [] });
    PR.mode = 'skeleton'; PR.rerender(); return;
  }
  const delSk = e.target.closest('[data-sk-del]');
  if (delSk) { const arr = PR.stageObj().skeleton; const i = arr.findIndex((x) => x.id === delSk.dataset.skDel); if (i >= 0) arr.splice(i, 1); PR.rerender(); return; }
  if (e.target.id === 'tdExpandNow') { PR.runStream(); return; }
  if (e.target.id === 'tdStop' && PR.stream && !PR.stream.stopping) {
    PR.stream.stopping = true; PR.rerender(); await wait(200);
    if (PR.timer) { clearInterval(PR.timer); PR.timer = null; }
    PR.stream.stopping = false; PR.stream.status = 'canceled';
    window.BS?.setStreaming?.(false); PR.rerender(); return;
  }
  if (e.target.id === 'tdDismissStream') { PR.stream = null; PR.rerender(); return; }

  /* 展卷细审打开 / 翻页 / 收卷 */
  const uf = e.target.closest('[data-sb-unfold]');
  if (uf) { PR.unfoldId = uf.dataset.sbUnfold; PR.rerender(); return; }
  const nav = e.target.closest('[data-sb-nav]');
  if (nav && nav.dataset.sbNav) { PR.unfoldId = nav.dataset.sbNav; PR.rerender(); return; }
  if (e.target.id === 'sbUnfoldClose' || e.target.id === 'sbUnfoldClose2' || e.target.id === 'sbUnfoldMask') {
    PR.unfoldId = null; PR.rerender(); return;
  }

  /* 卡片微调 / 重拟 / 落墨 / 光散 */
  const ed = e.target.closest('[data-pr-edit]');
  if (ed) { PR.editing.has(ed.dataset.prEdit) ? PR.editing.delete(ed.dataset.prEdit) : PR.editing.add(ed.dataset.prEdit); PR.rerender(); return; }
  const sv = e.target.closest('[data-pr-save]');
  if (sv) {
    const id = sv.dataset.prSave, d = PR.draftsOf().find((x) => x.id === id);
    const form = $(`[data-pr-form="${id}"]`);
    if (d && form) Object.assign(d.payload, U.readForm(form));
    PR.editing.delete(id); toast('已保存展卷微调'); PR.rerender(); return;
  }
  const rw = e.target.closest('[data-pr-rewrite]');
  if (rw) {
    const id = rw.dataset.prRewrite, d = PR.draftsOf().find((x) => x.id === id);
    const fb = (PR.cardFeedback[id] || '').trim() || '语言更克制、冲突更锋利';
    if (!d) return;
    window.BS?.setStreaming?.(true);
    toast(`书灵正按「${fb}」重拟这一张…`);
    await wait(380);
    const targetKey = d.payload.text !== undefined ? 'text' : d.payload.summary !== undefined ? 'summary' : d.payload.personality !== undefined ? 'personality' : d.payload.outline !== undefined ? 'outline' : 'description';
    if (d.payload[targetKey] !== undefined) d.payload[targetKey] = `${d.payload[targetKey]}\n（已按批注「${fb}」重拟收紧。）`;
    PR.cardFeedback[id] = '';
    window.BS?.setStreaming?.(false);
    PR.rerender(); return;
  }
  const ap = e.target.closest('[data-pr-apply]');
  if (ap) {
    const id = ap.dataset.prApply, card = $(`[data-prd="${id}"]`), d = PR.draftsOf().find((x) => x.id === id);
    if (!d) return;
    if (card) { card.classList.add('ink-settled'); replay(card, 'anim-ink-settle'); await wait(340); }
    PR.applyOne(d);
    window.BS?.celebrate?.(`已落墨写入正史：${PR.cardTitle(d)}`);
    if (PR.unfoldId === id) PR.unfoldId = null;
    PR.rerender(); return;
  }
  const dc = e.target.closest('[data-pr-discard]');
  if (dc) {
    const id = dc.dataset.prDiscard, card = $(`[data-prd="${id}"]`), d = PR.draftsOf().find((x) => x.id === id);
    if (!d) return;
    if (card) { motes(card.parentElement, card, 12); card.classList.add('anim-dissipate'); await wait(380); }
    d.status = 'discarded';
    if (PR.unfoldId === id) PR.unfoldId = null;
    PR.rerender(); return;
  }
  if (e.target.id === 'tdBatchApply') {
    const list = PR.draftsOf().filter((d) => d.status === 'pending');
    list.forEach(PR.applyOne);
    window.BS?.celebrate?.(`已按因果金线顺序一键落墨 ${list.length} 项`);
    PR.unfoldId = null;
    PR.rerender(); return;
  }

  /* 点击沙盘纸牌本身也可直接展卷细审 */
  const cardEl = e.target.closest('.sb-card[data-sb-id]');
  if (cardEl && !cardEl.classList.contains('is-skel') && !e.target.closest('button, input, textarea, select')) {
    PR.unfoldId = cardEl.dataset.sbId;
    PR.rerender();
  }
});
