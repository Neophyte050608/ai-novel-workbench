/* 书灵推演台：串联全书六阶因果生长流（立意卷宗 → 世界法则与舆图 → 群像与关系网 → 卷纲与章纲 → 场景拆解 → 执笔与记忆闭环）
   统一三拍节奏：一·递纸笺（透明金线上下文） → 二·定骨架（轻排盘可直改） → 三·灵光落墨（实体纸型灵光卡 + 因果联动包 + 单卡重拟） */
const PR = {
  stage: 'world', // dossier | world | cast | planning | scenes | writing
  beat: 3,        // 1: 递纸笺 | 2: 定骨架 | 3: 灵光落墨
  intentIdx: 0,
  note: '',
  editing: new Set(),
  cardFeedback: {},
  stream: null,
  timer: null,
  dossierDrafts: [
    { id: 'dd_intro', targetType: 'dossier_field', fieldKey: 'intro', label: '介绍', status: 'pending', selected: true,
      payload: { name: '介绍（intro）', text: '这是一本关于“被记住”的书。雾港城的雾会吞掉名字，而一个只会抄书的少年决定把每个消失的人重新写回世上——哪怕代价是他自己的名字。' } },
    { id: 'dd_seed', targetType: 'dossier_field', fieldKey: 'storySeed', label: '故事种子', status: 'pending', selected: true,
      payload: { name: '故事种子（storySeed）', text: '一页不属于任何书的空白残章，每逢雾起便自行渗出半行湿墨，写着下一个即将被全城遗忘之人的名字。' } },
    { id: 'dd_tone', targetType: 'dossier_field', fieldKey: 'tone', label: '基调', status: 'pending', selected: true,
      payload: { name: '基调（tone）', text: '清冷克制，悬疑之下保有温度；雾既是吞噬名字的灾厄，也是旧秘密的庇护。' } },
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

PR.stageBadge = (s) => {
  const pend = PR.pendingCount(s.id);
  if (pend > 0) return `<span class="tag light">${pend} 份灵稿待审</span>`;
  if (s.id === 'dossier') return `<span>已填 ${D.projectGroups.flatMap((g) => g.fields).filter(([k]) => D.project[k]).length}/20</span>`;
  if (s.id === 'world') return `<span>${D.factions.length} 势 · ${D.locations.length} 地 · ${D.rules.length} 界</span>`;
  if (s.id === 'cast') return `<span>${D.characters.length} 人 · ${D.relationships.length} 络</span>`;
  if (s.id === 'planning') return `<span>${D.volumes.length} 卷 · ${D.chapterPlans.length} 纲</span>`;
  if (s.id === 'scenes') return `<span>${D.scenes.length} 场已排</span>`;
  return `<span>第 3 章执笔中</span>`;
};

PR.defaultNote = () => {
  const s = PR.stageObj();
  return s.intents[PR.intentIdx]?.[1] || '';
};

PR.kindMeta = (t) => ({
  dossier_field: { glyph: '卷', band: 'name', tag: '卷宗字段' },
  story_faction: { glyph: '势', band: 'sigil', tag: '势力 · 印信' },
  story_location: { glyph: '地', band: 'map', tag: '地点 · 舆图' },
  story_rule: { glyph: '界', band: 'law', tag: '规则 · 律令' },
  story_item: { glyph: '器', band: 'item', tag: '器物 · 器物签' },
  story_character: { glyph: '人', band: 'name', tag: '人物 · 名帖' },
  story_relationship: { glyph: '络', band: 'lineage', tag: '关系 · 金线' },
  chapter_plan: { glyph: '纲', band: 'map', tag: '章纲 · 节拍' },
  scene_plan: { glyph: '场', band: 'name', tag: '场景 · 戏牌' },
}[t] || { glyph: '灵', band: 'name', tag: '灵稿提案' });

PR.renderDraftCard = (d) => {
  const km = PR.kindMeta(d.targetType);
  const p = d.payload;
  const done = d.status !== 'pending';
  const edit = PR.editing.has(d.id);
  const title = d.targetType === 'story_relationship' ? `${p.relationType} · ${p.label || '人物关系'}` : (p.name || p.title || d.label);
  const statusTag = d.status === 'applied' ? '<span class="seal">已落墨</span>' : d.status === 'discarded' ? '<span class="cmark cmark--faded">已光散</span>' : '<span class="tag light">灵 · 待审</span>';

  let content = '';
  if (edit && !done) {
    if (d.targetType === 'dossier_field') {
      content = `<div class="f-grid" data-pr-form="${d.id}">${U.fText('text', d.label, p.text, { rows: 4 })}</div>`;
    } else if (d.targetType === 'story_rule') {
      content = `<div class="f-grid" data-pr-form="${d.id}">
        ${U.fInput('title', '规则标题', p.title, { span: true })}
        ${U.fInput('ruleType', '规则类型', p.ruleType || '')}${U.fInput('priority', '优先级', p.priority || '高')}
        ${U.fText('summary', '规则简介', p.summary || '', { rows: 2 })}
        ${U.fText('cost', '代价', p.cost || '', { rows: 2 })}
        ${U.fText('violationConsequence', '违背后果', p.violationConsequence || '', { rows: 2 })}
      </div>`;
    } else if (d.targetType === 'story_relationship') {
      content = `<div class="f-grid" data-pr-form="${d.id}">
        ${U.fSelect('relationType', '关系类型', p.relationType, D.relTypes)}
        ${U.fInput('label', '关系标签', p.label || '')}
        ${U.fText('description', '说明', p.description || '', { rows: 2 })}
      </div>`;
    } else {
      content = `<div class="f-grid" data-pr-form="${d.id}">
        ${U.fInput(p.title !== undefined && !p.name ? 'title' : 'name', '名称 / 标题', p.name || p.title || '', { span: true })}
        ${p.summary !== undefined ? U.fText('summary', '简介', p.summary, { rows: 2 }) : ''}
        ${p.personality !== undefined ? U.fText('personality', '性格', p.personality, { rows: 2 }) : ''}
        ${p.motivation !== undefined ? U.fText('motivation', '动机', p.motivation, { rows: 2 }) : ''}
        ${p.goal !== undefined ? U.fText('goal', '目标', p.goal, { rows: 2 }) : ''}
        ${p.outline !== undefined ? U.fText('outline', '大纲 / 剧情', p.outline, { rows: 3 }) : ''}
        ${p.conflict !== undefined ? U.fText('conflict', '核心冲突', p.conflict, { rows: 2 }) : ''}
        ${p.ideology !== undefined ? U.fText('ideology', '核心理念', p.ideology, { rows: 2 }) : ''}
        ${p.atmosphere !== undefined ? U.fText('atmosphere', '氛围 / 规则', p.atmosphere, { rows: 2 }) : ''}
      </div>`;
    }
  } else if (d.targetType === 'dossier_field') {
    const cur = D.project[d.fieldKey] || '';
    content = `<div class="pr-card__grid">
      <div class="plan-f"><span>当前卷宗</span><p class="serif ${cur ? '' : 'muted'}">${U.esc(cur || '（未落笔）')}</p></div>
      <div class="plan-f" style="border-color:color-mix(in srgb,var(--light) 35%,transparent)"><span>书灵提案</span><p class="serif">${U.esc(p.text)}</p></div>
    </div>`;
  } else if (d.targetType === 'story_rule') {
    content = `<p class="serif" style="margin:0;font-size:14.5px">${U.esc(p.summary)}</p>
      <div class="wd-rule-box">
        <div class="wd-callout"><b>代价</b><span class="small">${U.esc(p.cost)}</span></div>
        <div class="wd-callout gold"><b>违背后果</b><span class="small">${U.esc(p.violationConsequence)}</span></div>
      </div>
      <div class="pr-card__grid"><div class="plan-f"><span>触发条件</span><p>${U.esc(p.condition)}</p></div><div class="plan-f"><span>生效效果</span><p>${U.esc(p.effect)}</p></div></div>`;
  } else if (d.targetType === 'story_relationship') {
    const map = d.endpointMap || {};
    const epName = (k) => D.charById[k]?.name || PR.draftsOf('cast').find((x) => x.payload?.key === k)?.payload?.name || k;
    content = `<div class="pr-endpoint">
      <b>${U.esc(epName(p.sourceKey))}</b>
      <span class="tag gold">${U.esc(p.relationType)} · ${U.esc(p.label)}</span>
      <span>→ <b>${U.esc(epName(p.targetKey))}</b></span>
      <span class="grow"></span>
      <label class="small muted">源端点映射：
        <select class="f-select" style="width:auto;display:inline-block;padding:2px 8px;font-size:12px" data-pr-ep="${d.id}:${p.sourceKey}">
          <option value="">随本轮人物落墨自动绑定</option>
          ${D.characters.slice(0, 6).map((c) => `<option value="${c.id}" ${map[p.sourceKey] === c.id ? 'selected' : ''}>已有：${c.name}</option>`).join('')}
        </select>
      </label>
    </div>
    <p class="serif" style="margin:0;font-size:14px">${U.esc(p.description)}</p>`;
  } else {
    const pairs = [
      ['定位 / 类型', p.role || p.factionType || p.locationType || p.pov],
      ['核心简介', p.summary],
      ['性格 / 理念', p.personality || p.ideology],
      ['动机 / 目标', p.motivation || p.goal],
      ['大纲 / 背景', p.outline || p.background],
      ['冲突 / 氛围', p.conflict || p.atmosphere],
      ['进入规则 / 下场钩子', p.accessRule || p.nextHook || p.constraints],
    ].filter(([, v]) => v);
    content = `<div class="pr-card__grid">${pairs.map(([l, v]) => `<div class="plan-f"><span>${l}</span><p class="serif">${U.esc(v)}</p></div>`).join('')}</div>`;
  }

  return `<article class="pr-card ${done ? 'applied' : ''}" data-prd="${d.id}">
    <div class="ent__band ${km.band}" style="margin:-16px -18px 2px;padding:7px 16px">
      ${!done ? `<input type="checkbox" data-pr-sel="${d.id}" ${d.selected ? 'checked' : ''} style="margin-right:4px">` : ''}
      <span class="glyph">${km.glyph}</span>
      <span>${km.tag}</span>
      <b class="serif" style="font-size:15px;color:var(--ink);margin-left:4px">${U.esc(title)}</b>
      <span class="grow"></span>
      ${statusTag}
    </div>
    ${(d.links || []).length ? `<div class="td-links">${d.links.map((lk) => `<span class="td-link-tag">⟶ ${U.esc(lk)}</span>`).join('')}</div>` : ''}
    ${content}
    ${!done ? `
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button class="btn sm ink" type="button" data-pr-apply="${d.id}">落墨采用</button>
        ${edit
          ? `<button class="btn sm" type="button" data-pr-save="${d.id}">保存微调</button><button class="btn sm ghost" type="button" data-pr-edit="${d.id}">取消</button>`
          : `<button class="btn sm" type="button" data-pr-edit="${d.id}">原地微调</button>`}
        <button class="btn sm ghost" type="button" data-pr-discard="${d.id}">光散丢弃</button>
      </div>
      <div class="td-card-fb">
        <input data-pr-fb="${d.id}" value="${U.esc(PR.cardFeedback[d.id] || '')}" placeholder="对这一张不满意？写一句意见让书灵单独重拟（例：代价再重一点 / 性格更克制）">
        <button class="btn sm light-text" type="button" data-pr-rewrite="${d.id}">重拟这张</button>
      </div>` : ''}
  </article>`;
};

PR.renderWritingBridge = () => {
  const c = D.chapters[2];
  return `<div class="paper pad" style="display:flex;flex-direction:column;gap:14px">
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      <div class="grow">
        <div class="kicker">阶 ⑥ · 执笔与记忆闭环</div>
        <h3 class="serif">第 ${c.n} 章《${U.esc(c.title)}》· 4 场戏牌就绪</h3>
        <p class="small muted" style="margin:4px 0 0">章节执笔台内可直接按场景计划让书灵流式起草/润色正文，完稿后一键提炼「场景摘要 + 场景交接 + 待收记忆碎片」，全部以草稿浮在页边，等你落印确认。</p>
      </div>
      <button class="btn light" type="button" id="tdGoChapter">进入第 3 章执笔台（体验流式写正文）</button>
      <button class="btn" type="button" data-view="memory">打开记忆册</button>
    </div>
    <div class="td-skel-grid">
      ${D.scenes.map((sc) => `<div class="td-skel-card ${sc.sum === 'confirmed' && sc.hand === 'confirmed' ? '' : 'on'}">
        <div class="td-skel-card__h">
          <span class="tag">#${sc.n}</span>
          <b class="serif grow">${U.esc(sc.title)}</b>
          <span class="small muted">${sc.words} 字</span>
        </div>
        <div class="small muted">${U.esc(sc.pov)} · ${U.esc(sc.loc)} · ${U.esc(sc.time)}</div>
        <div class="sc-lamps">${CH.sceneLamps(sc)}</div>
        <div style="display:flex;gap:6px;margin-top:4px">
          <button class="btn sm" type="button" data-td-open-scene="${sc.n}:version">起草 / 润色正文</button>
          <button class="btn sm ghost light-text" type="button" data-td-open-scene="${sc.n}:summary">提炼摘要与交接</button>
        </div>
      </div>`).join('')}
    </div>
  </div>`;
};

V.prep = () => {
  const st = PR.stageObj();
  const drafts = PR.draftsOf();
  const pendList = drafts.filter((d) => d.status === 'pending');
  const selPend = pendList.filter((d) => d.selected).length;
  const noteVal = PR.note || PR.defaultNote();
  const skelSel = st.skeleton.filter((x) => x.selected).length;

  return V.shell('preparation', `
  ${V.moduleHead(
    '全书 AI 生成中枢',
    '书灵推演台',
    '按「立意 → 世界 → 群像 → 卷章 → 场景 → 执笔记忆」六阶因果脉络推演整本小说；每一阶统一走「递纸笺 → 定骨架 → 灵光落墨」。',
    `${st.roadmap ? `<span class="proto-note future">${st.roadmap}（后端待分批接入）</span>` : '<span class="tag gold">当前已有真实后端能力</span>'}`,
    '上游正史自动以「金线参考」流入下游，作者可随时勾选/剔除；支持同一轮产出「因果联动包」（同时建势力、地点、规则、人物与关系，按依赖顺序一键落墨）。'
  )}

  <nav class="paper td-rail" aria-label="六阶因果生长流">
    ${D.studio.stages.map((s) => {
      const pend = PR.pendingCount(s.id);
      return `<button type="button" class="td-stage ${s.id === PR.stage ? 'on' : ''} ${s.status === 'done' ? 'done' : ''} ${pend ? 'has-pending' : ''}" data-td-stage="${s.id}">
        <div class="td-stage__top">
          <span class="td-stage__num">${s.num}</span>
          <span class="td-stage__title">${s.title}</span>
        </div>
        <div class="td-stage__sub">${PR.stageBadge(s)}</div>
      </button>`;
    }).join('')}
  </nav>

  <section class="paper td-guide">
    <div class="spirit-ava" data-mood="${PR.stream && !['succeeded', 'canceled', 'failed'].includes(PR.stream.status) ? 'writing' : pendList.length ? 'draft' : 'idle'}" ${pendList.length ? `data-count="${pendList.length}"` : ''}><img src="${U.img('avatar')}" alt=""></div>
    <div class="td-guide__copy">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <b class="serif">书灵案头观察 · 阶 ${st.num}「${st.title}」</b>
        <span class="small muted">${st.desc}</span>
      </div>
      <p>${U.esc(st.diagnosis)}</p>
    </div>
    <button class="btn sm" type="button" id="tdNextStage">${st.id === 'writing' ? '去章节执笔台 →' : '推进下一阶 →'}</button>
  </section>

  ${st.id === 'writing' ? PR.renderWritingBridge() : `
    <div class="td-beats">
      <button type="button" class="td-beat ${PR.beat === 1 ? 'on' : PR.beat > 1 ? 'done' : ''}" data-td-beat="1"><i>一</i><div><b>递纸笺 · 定意图与参考</b><span>勾选上游金线正史，告诉书灵方向</span></div></button>
      <button type="button" class="td-beat ${PR.beat === 2 ? 'on' : PR.beat > 2 ? 'done' : ''}" data-td-beat="2"><i>二</i><div><b>定骨架 · 轻排盘先拍板</b><span>${st.skeleton.length} 项骨架 · 点字直改、增删低成本</span></div></button>
      <button type="button" class="td-beat ${PR.beat === 3 ? 'on' : ''}" data-td-beat="3"><i>三</i><div><b>灵光落墨 · 审阅入正史</b><span>${pendList.length ? `${pendList.length} 份灵稿待审` : drafts.length ? '本轮已全部落墨' : '展开骨架后在此审阅'}</span></div></button>
    </div>

    <div class="td-grid">
      <aside class="paper td-letter">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <div class="kicker">一 · 递给书灵的纸笺</div>
          <span class="small muted">阶 ${st.num} · ${st.title}</span>
        </div>
        <div class="td-intents">
          ${st.intents.map(([label], i) => `<button type="button" class="${i === PR.intentIdx ? 'on' : ''}" data-td-intent="${i}">${U.esc(label)}</button>`).join('')}
        </div>
        <div class="f-field">
          <label>你想让书灵怎么推演？</label>
          <textarea class="f-textarea" id="tdNote" rows="4" placeholder="用自然语言说明方向、冲突或避坑要求……">${U.esc(noteVal)}</textarea>
        </div>
        <div class="td-ctx">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <b class="serif small" style="color:var(--gold)">金线参考（本次带入的上游正史）</b>
            <span class="small muted">已选 ${st.contexts.filter((c) => c.on).length}/${st.contexts.length}</span>
          </div>
          <div class="td-ctx-chips">
            ${st.contexts.map((c) => `<button type="button" class="td-ctx-chip ${c.on ? 'on' : ''}" data-td-ctx="${c.id}"><b>${c.kind}</b>${U.esc(c.name)}</button>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ink grow" type="button" id="tdGenSkel">先拟骨架排盘</button>
          <button class="btn light grow" type="button" id="tdExpandNow">直接流式展开（${skelSel || st.skeleton.length} 项）</button>
        </div>
      </aside>

      <div class="td-stage-pane">
        ${PR.stream ? U.genView({
          title: `阶 ${st.num}「${st.title}」推演`,
          ...PR.stream,
          sources: st.contexts.filter((c) => c.on).map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
          sourceDesc: '仅读取左侧勾选的金线正史上下文',
          onStopId: 'tdStop',
          onReturnId: 'tdDismissStream',
          returnLabel: '收起进度，查看灵光提案卡',
        }) : ''}

        ${PR.beat === 2 || (!drafts.length && !PR.stream) ? `
          <section class="paper td-skel-box">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <div class="grow">
                <div class="kicker">二 · 轻骨架排盘（展开前随时改名、改方向或删去）</div>
                <h3 class="serif">${st.title} · 拟定骨架（已选 ${skelSel}/${st.skeleton.length}）</h3>
              </div>
              <button class="btn sm" type="button" id="tdAddSkel">+ 加一个空位</button>
              <button class="btn sm light" type="button" id="tdExpandSkel" ${skelSel ? '' : 'disabled'}>展开选中 ${skelSel} 项并流式生成 →</button>
            </div>
            <div class="td-skel-grid">
              ${st.skeleton.map((sk) => `<div class="td-skel-card ${sk.selected ? 'on' : 'off'}">
                <div class="td-skel-card__h">
                  <input type="checkbox" data-sk-sel="${sk.id}" ${sk.selected ? 'checked' : ''}>
                  <span class="tag">${sk.glyph} · ${U.esc(sk.kindLabel)}</span>
                  <input class="td-skel-card__in" data-sk-title="${sk.id}" value="${U.esc(sk.title)}">
                  <button class="btn ghost sm" type="button" data-sk-del="${sk.id}" title="移出骨架">×</button>
                </div>
                <div class="small muted">${U.esc(sk.role)}</div>
                <textarea class="td-skel-card__note" data-sk-note="${sk.id}" rows="2">${U.esc(sk.note)}</textarea>
                ${(sk.links || []).length ? `<div class="td-links">${sk.links.map((lk) => `<span class="td-link-tag">⟶ ${U.esc(lk)}</span>`).join('')}</div>` : ''}
              </div>`).join('')}
            </div>
          </section>` : ''}

        ${PR.beat === 3 && drafts.length ? `
          <div class="td-bundle-head">
            <div class="grow">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <b class="serif">${st.id === 'world' ? '因果联动包 · 西港暗线（势力 + 地点 + 规则）' : `${st.title} · 本轮灵光提案`}</b>
                <span class="tag light">待审 ${pendList.length} / 共 ${drafts.length}</span>
              </div>
              <span class="small muted">${st.id === 'world' ? '金线标出跨实体依赖；一键顺序落墨时先建势力与地点，再自动绑定规则关联。' : '提案直接呈现对应实体纸型，支持原地微调或对单卡提意见重拟，采用前不改正式档案。'}</span>
            </div>
            <button class="btn sm" type="button" data-td-beat="2">返回调骨架</button>
            ${pendList.length ? `<button class="btn sm ink" type="button" id="tdBatchApply">按依赖顺序一键落墨（${selPend}）</button>` : ''}
          </div>
          ${drafts.map(PR.renderDraftCard).join('')}` : ''}
      </div>
    </div>`}`);
};

PR.buildDraftFromSkel = (stageId, sk, idx) => {
  const id = `td_${stageId}_${Date.now()}_${idx}`;
  if (stageId === 'dossier') return { id, targetType: 'dossier_field', fieldKey: 'intro', label: sk.title, status: 'pending', selected: true, payload: { name: sk.title, text: sk.note + '（书灵结合核心创意扩写而成，可原地微调后落墨。）' } };
  if (stageId === 'world') {
    if (sk.kind === 'faction') return { id, targetType: 'story_faction', status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, factionType: '地下组织', narrativeRole: sk.role, status: '存续', visibility: '隐秘', importance: 7, summary: sk.note, ideology: '在雾中守住旧物与契约。', goal: '争夺失落的残页线索。' } };
    if (sk.kind === 'location') return { id, targetType: 'story_location', status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, aliases: [], locationType: '秘境', parentName: '西港', narrativeRole: sk.role, importance: 6, dangerLevel: '高', visibility: '隐秘', summary: sk.note, atmosphere: '海雾湿冷，灯火微弱。', accessRule: '须持信物入内。' } };
    if (sk.kind === 'rule') return { id, targetType: 'story_rule', status: 'pending', selected: true, links: sk.links || [], payload: { title: sk.title, ruleType: '硬规则', category: '契约禁忌', priority: '高', status: '生效', importance: 7, summary: sk.note, condition: '双方立契并留下姓名一字。', effect: '雾中互通讯息并避开宵禁巡查。', cost: '违约者将加速遗忘亲友姓名。', violationConsequence: '三夜之内彻底失名。' } };
    return { id, targetType: 'story_item', status: 'pending', selected: true, links: sk.links || [], payload: { name: sk.title, itemType: '秘器', narrativeRole: sk.role, importance: 6, summary: sk.note, cost: '使用后耳鸣失聪半日。' } };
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
  if (!chosen.length) { toast('请至少勾选一项骨架再展开'); return; }
  if (PR.timer) clearInterval(PR.timer);
  PR.beat = 3;
  PR.stream = { status: 'pending', phase: 'preparing', elapsed: 0, stopping: false, fields: [] };
  PR.timer = setInterval(() => { if (PR.stream) { PR.stream.elapsed++; PR.rerender(); } }, 1000);
  PR.rerender();
  await wait(420);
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
    for (let i = 10; i <= full.length + 10; i += 10) {
      if (!PR.stream || PR.stream.status !== 'running') return;
      item.text = full.slice(0, i);
      PR.rerender();
      await wait(120);
    }
  }
  if (!PR.stream || PR.stream.status !== 'running') return;
  PR.stream.status = 'saving'; PR.stream.phase = 'saving'; PR.rerender();
  await wait(420);
  if (!PR.stream || PR.stream.status !== 'saving') return;
  clearInterval(PR.timer); PR.timer = null;
  PR.stream.status = 'succeeded'; PR.stream.phase = 'review';
  if (st.id === 'dossier') PR.dossierDrafts = built;
  else if (st.id === 'world') D.studio.worldBundleDrafts = built;
  else if (st.id === 'cast') D.prepRounds.find((r) => r.id === 'round_2').drafts = built;
  else if (st.id === 'planning') D.studio.planDrafts = built;
  else if (st.id === 'scenes') D.studio.sceneDrafts = built;
  PR.rerender();
};

PR.rerender = () => { $('#view-prep').innerHTML = V.prep(); };
A.enter_prep = () => PR.rerender();

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-prep')) return;
  if (e.target.id === 'tdNote') { PR.note = e.target.value; return; }
  const st = PR.stageObj();
  if (e.target.dataset.skTitle) { const sk = st.skeleton.find((x) => x.id === e.target.dataset.skTitle); if (sk) sk.title = e.target.value; }
  if (e.target.dataset.skNote) { const sk = st.skeleton.find((x) => x.id === e.target.dataset.skNote); if (sk) sk.note = e.target.value; }
  if (e.target.dataset.prFb) { PR.cardFeedback[e.target.dataset.prFb] = e.target.value; }
});
document.addEventListener('change', (e) => {
  if (!e.target.closest('#view-prep')) return;
  const skSel = e.target.closest('[data-sk-sel]');
  if (skSel) { const sk = PR.stageObj().skeleton.find((x) => x.id === skSel.dataset.skSel); if (sk) sk.selected = skSel.checked; PR.rerender(); return; }
  const sel = e.target.closest('[data-pr-sel]');
  if (sel) { const d = PR.draftsOf().find((x) => x.id === sel.dataset.prSel); if (d) d.selected = sel.checked; PR.rerender(); return; }
  const ep = e.target.closest('[data-pr-ep]');
  if (ep) { const [did, key] = ep.dataset.prEp.split(':'); const d = PR.draftsOf().find((x) => x.id === did); if (d) (d.endpointMap ||= {})[key] = ep.value; }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-prep')) return;
  const sg = e.target.closest('[data-td-stage]');
  if (sg) {
    PR.stage = sg.dataset.tdStage; PR.intentIdx = 0; PR.note = ''; PR.stream = null;
    PR.beat = PR.draftsOf(PR.stage).length ? 3 : 2;
    PR.rerender(); return;
  }
  const bt = e.target.closest('[data-td-beat]');
  if (bt) { PR.beat = Number(bt.dataset.tdBeat); PR.rerender(); return; }
  const it = e.target.closest('[data-td-intent]');
  if (it) { PR.intentIdx = Number(it.dataset.tdIntent); PR.note = ''; PR.rerender(); return; }
  const ctx = e.target.closest('[data-td-ctx]');
  if (ctx) { const c = PR.stageObj().contexts.find((x) => x.id === ctx.dataset.tdCtx); if (c) c.on = !c.on; PR.rerender(); return; }
  if (e.target.id === 'tdNextStage') {
    const idx = D.studio.stages.findIndex((s) => s.id === PR.stage);
    if (idx === D.studio.stages.length - 1) { go('chapter'); return; }
    PR.stage = D.studio.stages[idx + 1].id; PR.intentIdx = 0; PR.note = ''; PR.stream = null;
    PR.beat = PR.draftsOf(PR.stage).length ? 3 : 2; PR.rerender(); return;
  }
  if (e.target.id === 'tdGoChapter') { go('chapter'); return; }
  const os = e.target.closest('[data-td-open-scene]');
  if (os) { const [n, tab] = os.dataset.tdOpenScene.split(':'); CH.sel = 3; CH.tab = 'flow'; CH.scene = Number(n); CH.sceneTab = tab; go('chapter'); return; }
  if (e.target.id === 'tdGenSkel') { PR.beat = 2; PR.rerender(); toast('已按纸笺与金线正史拟定轻骨架，可直接改名或增删'); return; }
  if (e.target.id === 'tdAddSkel') {
    const st = PR.stageObj();
    st.skeleton.push({ id: `sk_${Date.now()}`, kind: st.skeleton[0]?.kind || 'character', kindLabel: st.skeleton[0]?.kindLabel || '新增项', glyph: st.skeleton[0]?.glyph || '灵', title: '未命名新条目', role: '点击此处或下方备注补充定位', note: '输入你想让书灵围绕展开的方向……', selected: true });
    PR.beat = 2; PR.rerender(); return;
  }
  const delSk = e.target.closest('[data-sk-del]');
  if (delSk) { const arr = PR.stageObj().skeleton; const i = arr.findIndex((x) => x.id === delSk.dataset.skDel); if (i >= 0) arr.splice(i, 1); PR.rerender(); return; }
  if (e.target.id === 'tdExpandNow' || e.target.id === 'tdExpandSkel') { PR.runStream(); return; }
  if (e.target.id === 'tdStop' && PR.stream && !PR.stream.stopping) {
    PR.stream.stopping = true; PR.rerender(); await wait(240);
    if (PR.timer) { clearInterval(PR.timer); PR.timer = null; }
    PR.stream.stopping = false; PR.stream.status = 'canceled'; PR.rerender(); return;
  }
  if (e.target.id === 'tdDismissStream') { PR.stream = null; PR.rerender(); return; }
  const ed = e.target.closest('[data-pr-edit]');
  if (ed) { PR.editing.has(ed.dataset.prEdit) ? PR.editing.delete(ed.dataset.prEdit) : PR.editing.add(ed.dataset.prEdit); PR.rerender(); return; }
  const sv = e.target.closest('[data-pr-save]');
  if (sv) {
    const id = sv.dataset.prSave, d = PR.draftsOf().find((x) => x.id === id);
    const form = $(`[data-pr-form="${id}"]`);
    if (d && form) Object.assign(d.payload, U.readForm(form));
    PR.editing.delete(id); toast('已保存卡片微调'); PR.rerender(); return;
  }
  const rw = e.target.closest('[data-pr-rewrite]');
  if (rw) {
    const id = rw.dataset.prRewrite, d = PR.draftsOf().find((x) => x.id === id);
    const fb = (PR.cardFeedback[id] || '').trim() || '语言更克制、冲突更锋利';
    if (!d) return;
    toast(`书灵正按「${fb}」单独重拟这一张…`);
    await wait(380);
    const targetKey = d.payload.text !== undefined ? 'text' : d.payload.summary !== undefined ? 'summary' : d.payload.personality !== undefined ? 'personality' : d.payload.outline !== undefined ? 'outline' : 'description';
    if (d.payload[targetKey] !== undefined) d.payload[targetKey] = `${d.payload[targetKey]}\n（已按反馈「${fb}」重拟收紧。）`;
    PR.cardFeedback[id] = '';
    PR.rerender();
    const card = $(`[data-prd="${id}"]`); if (card) replay(card, 'just-inked');
    return;
  }
  const ap = e.target.closest('[data-pr-apply]');
  if (ap) {
    const id = ap.dataset.prApply, card = $(`[data-prd="${id}"]`), d = PR.draftsOf().find((x) => x.id === id);
    if (!d) return;
    if (card) { card.classList.add('ink-settled'); replay(card, 'anim-ink-settle'); await wait(380); }
    PR.applyOne(d);
    toast(`已落墨写入正式档案：${d.payload.name || d.payload.title || d.label}`);
    PR.rerender(); return;
  }
  const dc = e.target.closest('[data-pr-discard]');
  if (dc) {
    const id = dc.dataset.prDiscard, card = $(`[data-prd="${id}"]`), d = PR.draftsOf().find((x) => x.id === id);
    if (!d) return;
    if (card) { motes(card.parentElement, card, 12); card.classList.add('anim-dissipate'); await wait(420); }
    d.status = 'discarded'; PR.rerender(); return;
  }
  if (e.target.id === 'tdBatchApply') {
    const list = PR.draftsOf().filter((d) => d.status === 'pending' && d.selected);
    list.forEach(PR.applyOne);
    toast(`已按依赖顺序落墨 ${list.length} 项至正式模块`);
    PR.rerender();
  }
});
