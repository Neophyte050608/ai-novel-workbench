/* 章节执笔：原地编辑场景计划/正文/摘要/交接 + 完整 AI 闭环（流式按计划起草/润色正文 → 一键提炼摘要·交接·记忆碎片） */
const CH = {
  sel: 3, tab: 'flow', vol: { v1: true }, filter: 'all', q: '',
  scene: 3, sceneTab: 'version', sceneFilter: 'all',
  inlineEdit: null, // 'plan' | 'body' | 'summary' | 'handoff' | null
  aiStream: null,   // { mode: 'draft'|'polish', status, phase, elapsed, stopping, fields, resultText }
  aiTimer: null,
  extract: null,    // { sceneN, summary, handoff, frags: [{ id, kind, text, saved }] }
};

CH.ch = () => D.chapters[CH.sel - 1] || D.chapters[0];
CH.curScene = () => D.scenes.find((x) => x.n === CH.scene) || D.scenes[0];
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
  return `<div class="ch-vol ${open ? '' : 'is-folded'}"><button class="ch-vol__h" data-vol="${v.id}"><span class="serif">${U.esc(v.title)}</span><span class="small muted">第 ${v.from}–${v.to} 章 · 正文 ${done}/${cs.length}${blocked ? ` · <b class="seal-text">${blocked} 阻塞</b>` : ''}</span><span class="ch-vol__bar"><i style="width:${(done / Math.max(1, cs.length)) * 100}%"></i></span><i class="chev"></i></button>
    ${open ? shown.map((c) => `<button class="ch-row ${c.n === CH.sel ? 'on' : ''} ${c.blocked ? 'blocked' : ''}" data-chn="${c.n}"><span class="ch-n serif">${c.n}</span><span class="ch-t">${U.esc(c.title)}${c.pendingDrafts ? `<i class="ch-ai" title="${c.pendingDrafts} 份待审草稿"></i>` : ''}</span>${CH.dots(c)}</button>`).join('') : ''}</div>`;
}).join('') || '<div class="ro-empty"><b class="serif">当前筛选无结果</b><button class="btn sm" data-ch-clear>查看全部章节</button></div>';

CH.sceneLamps = (s) => `<span class="lamp ${s.plan ? 'lit' : ''}"><i></i>计划</span><span class="lamp ${s.body ? 'lit' : ''}"><i></i>正文</span><span class="lamp ${s.sum === 'confirmed' ? 'seal' : s.sum === 'draft' ? '' : 'miss'}"><i></i>摘要</span><span class="lamp ${s.hand === 'confirmed' ? 'seal' : s.hand === 'draft' ? '' : 'miss'}"><i></i>交接</span>`;
CH.planFields = [['goal', '场景目标'], ['outline', '大纲'], ['conflict', '冲突'], ['choice', '选择'], ['consequence', '后果'], ['readerPromise', '对读者的承诺'], ['readerPayoff', '兑现'], ['nextHook', '下一场钩子']];
CH.handFields = [
  ['readerKnows', '读者已知', '青灯老人消失；少女提着空灯笼。'],
  ['actualChanges', '实际变化', '沈砚的名字被夜巡司记录。'],
  ['openQuestions', '悬而未决', '少女为何不怕雾？'],
  ['promisesOpened', '开启的伏笔', '少女的影子比本人淡。'],
  ['promisesClosed', '收束的伏笔', ''],
  ['nextSceneMust', '下一场必须', '交代名册库的位置。'],
  ['riskNotes', '风险提示', '与「影随灯生」规则可能冲突。'],
];

/* 新增章节 / 编辑章节元信息：保留居中轻弹窗 */
CH.openChapterDialog = (c) => {
  const isEdit = Boolean(c);
  U.dialog({
    title: isEdit ? `编辑章节元信息 · 第 ${c.n} 章` : '新增章节',
    subtitle: '居中轻弹窗（standard · 720px）',
    size: 'standard',
    body: `<div class="f-grid" id="chMetaForm">
      ${U.fInput('title', '章节标题', c?.title || '', { req: true, span: true, placeholder: '例如：无名之灯' })}
      ${U.fSelect('volumeId', '所属分卷', c?.volumeId || D.volumes[0].id, D.volumes.map((v) => [v.id, v.title]))}
      ${U.fInput('n', '章号', c?.n ?? D.chapters.length + 1, { type: 'number', min: 1 })}
      ${U.fSelect('status', '章节状态', c?.status || 'draft', [['draft', '草稿'], ['reviewing', '审阅中'], ['done', '已完成'], ['archived', '已归档']])}
      ${U.fText('goal', '本章目标', c?.goal || '', { rows: 3 })}
      ${U.fText('outline', '章节大纲', c?.outline || '', { rows: 4 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="chMetaSave">${isEdit ? '保存元信息' : '创建章节'}</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#chMetaSave', m).onclick = () => {
        const v = U.readForm($('#chMetaForm', m));
        if (!v.title.trim()) { toast('请填写章节标题'); return; }
        if (isEdit) Object.assign(c, { title: v.title, volumeId: v.volumeId, status: v.status, goal: v.goal, outline: v.outline });
        else {
          const nc = { n: v.n || D.chapters.length + 1, id: `ch_${Date.now()}`, volumeId: v.volumeId, title: v.title, status: v.status, sceneCount: 0, body: 0, sum: 0, hand: 0, hasCurrent: false, goal: v.goal, outline: v.outline, blocked: false, pendingDrafts: 0, words: 0 };
          D.chapters.push(nc); CH.sel = nc.n; CH.vol[nc.volumeId] = true;
        }
        U.dialog.close(); toast(isEdit ? '已保存章节元信息' : '已新增章节'); CH.rerender();
      };
    },
  });
};

/* 供场景工坊复用的轻编辑接口 */
CH.openScenePlanDialog = (sc, onDone) => {
  const f = sc.planF || (sc.planF = {});
  U.dialog({
    title: `编辑场景计划 · #${sc.n} ${sc.title}`,
    subtitle: '场景工坊快速编辑',
    size: 'wide',
    body: `<div class="f-grid" id="chScPlanForm">${CH.planFields.map(([k, l]) => U.fText(k, l, f[k] || '', { rows: 2 })).join('')}</div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="chScPlanSave">保存计划</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#chScPlanSave', m).onclick = () => {
        Object.assign(f, U.readForm($('#chScPlanForm', m))); sc.plan = true;
        U.dialog.close(); toast('已保存场景计划'); onDone ? onDone() : CH.rerender();
      };
    },
  });
};
CH.openSceneBodyDialog = (sc, onDone) => {
  U.dialog({
    title: `编辑场景正文 · #${sc.n} ${sc.title}`,
    subtitle: '保存为新的场景正文版本；正文激活与摘要/正史确认独立',
    size: 'wide',
    body: `<div class="f-stack" id="chScBodyForm">
      ${U.fText('text', '场景正文', sc.text || D.sent.slice(0, 4).join('\n\n'), { rows: 10, tall: true })}
      <div class="f-grid">${U.fInput('note', '版本说明', '', { placeholder: '例如：补充名册库细节' })}<div class="f-field"><label>激活选项</label><label class="small" style="display:flex;align-items:center;gap:6px;padding-top:8px"><input type="checkbox" name="setCurrent" checked> 保存后设为当前场景正文</label></div></div>
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="chScBodySave">保存为新版本</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#chScBodySave', m).onclick = () => {
        const v = U.readForm($('#chScBodyForm', m));
        sc.text = v.text; sc.words = U.len(v.text); sc.body = sc.words > 0;
        U.dialog.close(); toast('已保存为新的场景正文版本'); onDone ? onDone() : CH.rerender();
      };
    },
  });
};

/* 流式起草 / 润色场景正文（严格遵守四阶段纸墨流式规范） */
CH.runSceneAi = async (mode) => {
  const s = CH.curScene();
  if (CH.aiTimer) clearInterval(CH.aiTimer);
  CH.inlineEdit = null;
  const draftBody = mode === 'polish'
    ? `子时刚过，名册库外廊的桐油灯被海雾压得只剩豆大一点。阿雾提着那盏无芯青灯停在门槛前，脚下的影子却比寻常人浅了一截。\n\n“别碰第七架。”她声音压得很低，指尖隔空点向最里侧的楠木书箱，“上头压着朱砂封条——你左手若现在摸上去，整条青灯巷的人明早都会忘了卖灯老人。”\n\n沈砚握紧袖中残页，果然感到纸面微微发烫。箱缝里飘出的不是陈年纸灰，而是淡淡的海盐气。`
    : `海雾顺着衙署后墙的排水孔往里灌，砖缝间全是潮气。沈砚借着阿雾掌心那点冷青微光，一步步贴着墙根摸到名册库第七架前。\n\n木架上的新册按坊区排开，唯独「青灯巷」那一匣露出一截空白书脊。沈砚用左手翻开首页，墨字竟在他眼皮底下慢慢变浅——卖灯老人的名字已褪得只剩半个偏旁。\n\n“来不及了，”阿雾忽然侧过头，望向漆黑的廊道尽头，“有人在里屋点朱笔。而且，那个人认得你的师尊。”`;
  CH.aiStream = { mode, status: 'pending', phase: 'preparing', elapsed: 0, stopping: false, fields: [], resultText: '' };
  CH.aiTimer = setInterval(() => { if (CH.aiStream) { CH.aiStream.elapsed++; CH.rerender(); } }, 1000);
  CH.rerender();
  await wait(420);
  if (!CH.aiStream || CH.aiStream.status !== 'pending') return;
  CH.aiStream.status = 'running'; CH.aiStream.phase = 'writing';
  const item = { label: mode === 'polish' ? `#${s.n} ${s.title} · 润色建议稿` : `#${s.n} ${s.title} · 场景正文初稿`, text: '' };
  CH.aiStream.fields.push(item);
  CH.rerender();
  const step = Math.max(12, Math.ceil(draftBody.length / 10));
  for (let i = step; i <= draftBody.length + step; i += step) {
    if (!CH.aiStream || CH.aiStream.status !== 'running') return;
    item.text = draftBody.slice(0, i);
    CH.rerender();
    await wait(140);
  }
  if (!CH.aiStream || CH.aiStream.status !== 'running') return;
  CH.aiStream.status = 'saving'; CH.aiStream.phase = 'saving'; CH.rerender();
  await wait(360);
  if (!CH.aiStream || CH.aiStream.status !== 'saving') return;
  clearInterval(CH.aiTimer); CH.aiTimer = null;
  CH.aiStream.status = 'succeeded'; CH.aiStream.phase = 'review';
  CH.aiStream.resultText = draftBody;
  CH.rerender();
};

/* 完稿后一键提炼：场景摘要草案 + 场景交接草案 + 待收记忆碎片 + 关系变动候选 */
CH.runExtract = async () => {
  const s = CH.curScene();
  toast('书灵正通读本场正文，提炼摘要、交接、记忆碎片与关系变动…');
  await wait(460);
  CH.extract = {
    sceneN: s.n,
    summary: `沈砚与阿雾潜入夜巡司名册库第七架，目睹青灯巷名册上的卖灯老人姓名正在自行褪色；里屋另有执朱笔之人，且疑似与顾长庚旧识。`,
    sumApplied: false,
    handoff: {
      readerKnows: '名册库第七架记录着失名进程；里屋有人在动用朱笔删名。',
      promisesOpened: '里屋执朱笔者认得顾长庚；残页靠近名册库会自行发烫。',
      nextSceneMust: '揭晓里屋之人身份（白衡），并给出沈砚如何脱身的代价选择。',
      riskNotes: '需核对「影随灯生」规则：此处青灯未灭，沈砚本人暂不会失名。',
    },
    handApplied: false,
    frags: [
      { id: 'ef1', kind: '事实 · 器物', text: '《机枢之书》残页靠近名册库第七架时会自行发烫。', saved: false },
      { id: 'ef2', kind: '人物状态 · 沈砚', text: '首次亲眼见证名字在原册上实时褪色，怀疑夜巡司有人主动删名。', saved: false },
    ],
    relShifts: [
      {
        id: 'er1', pushed: false, draftId: null,
        sourceType: 'character', sourceId: 'c0', targetType: 'character', targetId: 'c1',
        type: '盟友', label: '共闯名册库 · 互生疑忌', direction: 'bidirectional', strength: 9,
        startsAt: `第 ${CH.sel} 章`,
        description: `第 ${CH.sel} 章 #${s.n} 同潜名册库后，沈砚与阿雾结成更紧密的共谋，但也各自看穿对方有所隐瞒。`,
        evidenceLabel: `第 ${CH.sel} 章 #${s.n} ${s.title}`, evidenceChapter: CH.sel, evidenceScene: s.n,
      },
    ],
  };
  CH.rerender();
};

CH.renderExtractBox = () => {
  const ex = CH.extract;
  if (!ex || ex.sceneN !== CH.scene) return '';
  return `<section class="ch-extract">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span class="tag light">灵 · 本场完稿提炼（草稿，不自动改正史）</span>
      <span class="small muted grow">书灵已从本场正文拆出摘要、交接、2 片记忆碎片与 1 条关系变动候选，由你逐项决定是否采用或落印。</span>
      <button class="btn ghost sm" type="button" id="chCloseExtract">收起</button>
    </div>
    <div class="ch-extract__grid">
      <div class="ch-extract__box">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <b class="serif">提炼 · 场景摘要草案</b>
          ${ex.sumApplied ? '<span class="seal">已写入</span>' : '<div style="display:flex;gap:5px"><button class="btn sm" type="button" id="chAdoptExSumDraft">存为草稿</button><button class="btn sm seal" type="button" id="chAdoptExSumCanon">直接落印</button></div>'}
        </div>
        <p class="serif small" style="margin:0">${U.esc(ex.summary)}</p>
      </div>
      <div class="ch-extract__box">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <b class="serif">提炼 · 场景交接草案</b>
          ${ex.handApplied ? '<span class="seal">已写入</span>' : '<div style="display:flex;gap:5px"><button class="btn sm" type="button" id="chAdoptExHandDraft">存为草稿</button><button class="btn sm seal" type="button" id="chAdoptExHandCanon">直接落印</button></div>'}
        </div>
        <div class="small"><span class="muted">开启伏笔：</span>${U.esc(ex.handoff.promisesOpened)}</div>
        <div class="small"><span class="muted">下一场必须：</span>${U.esc(ex.handoff.nextSceneMust)}</div>
      </div>
    </div>
    <div class="ch-extract__frags">
      <span class="small muted">提炼的关系变动候选（作为紫蓝灵光虚线叠加至「关系脉络」待审，不直接改写正史）：</span>
      ${(ex.relShifts || []).map((rs) => `<div class="ch-extract__frag">
        <span class="tag light">关系变动 · ${U.esc(rs.type)}</span>
        <span class="serif grow"><b>${U.esc(D.charById[rs.sourceId]?.name || '')} ↔ ${U.esc(D.charById[rs.targetId]?.name || '')}</b>（${U.esc(rs.label)}）· ${U.esc(rs.description)}</span>
        ${rs.pushed
          ? `<button class="btn sm light" type="button" data-ex-rel-open="${rs.draftId}">去关系脉络审阅灵光虚线</button>`
          : `<button class="btn sm light" type="button" data-ex-rel="${rs.id}">送入关系脉络（灵光待审）</button>`}
      </div>`).join('')}
    </div>
    <div class="ch-extract__frags">
      <span class="small muted">提炼的待收记忆碎片（确认摘要不会自动写入事实，需在此或记忆册单独收录）：</span>
      ${ex.frags.map((f) => `<div class="ch-extract__frag">
        <span class="tag">${f.kind}</span>
        <span class="serif grow">${U.esc(f.text)}</span>
        ${f.saved ? '<span class="seal">已入记忆册</span>' : `<button class="btn sm seal" type="button" data-ex-frag="${f.id}">收录入册</button>`}
      </div>`).join('')}
    </div>
  </section>`;
};

CH.flow = () => {
  const ss = D.scenes.filter((s) => CH.sceneFilter === 'all' || (CH.sceneFilter === 'no-summary' && s.sum !== 'confirmed') || (CH.sceneFilter === 'no-handoff' && s.hand !== 'confirmed') || (CH.sceneFilter === 'no-body' && !s.body) || (CH.sceneFilter === 'blocked' && (s.sum !== 'confirmed' || s.hand !== 'confirmed')));
  const s = CH.curScene();
  const tabs = [['plan', '计划'], ['version', '正文（含 AI 起草）'], ['summary', '摘要'], ['handoff', '交接']];
  let body = '';

  if (CH.sceneTab === 'plan') {
    const f = s.planF || D.scenes[0].planF;
    body = CH.inlineEdit === 'plan'
      ? `<div class="f-stack" id="chInPlanForm">
          ${U.inlineEditBar({ title: `#${s.n} 场景计划`, dirty: true, saveId: 'chInPlanSave', cancelId: 'chInCancel' })}
          <div class="f-grid">${CH.planFields.map(([k, l]) => U.fText(k, l, f[k] || '', { rows: 2 })).join('')}</div>
        </div>`
      : `<div style="display:flex;justify-content:flex-end;margin-bottom:8px"><button class="btn sm" type="button" id="chInEditPlan">原地编辑计划</button></div>
         <div class="plan-grid">${CH.planFields.map(([k, l]) => `<div class="plan-f ${f[k] ? '' : 'empty'}"><span>${l}</span><p class="serif">${U.esc(f[k] || '未填写')}</p></div>`).join('')}</div>`;
  } else if (CH.sceneTab === 'version') {
    const streamHtml = CH.aiStream ? `
      ${U.genView({
        title: CH.aiStream.mode === 'polish' ? '润色场景正文' : '按场景计划起草正文',
        ...CH.aiStream,
        sources: [
          { id: 'cs1', name: `#${s.n} ${s.title} 场景计划`, kind: '当前计划', note: s.planF?.goal || '推进名册库主线冲突' },
          { id: 'cs2', name: '上一场已确认交接', kind: '正史交接', note: '必须交代名册库位置，保留影子伏笔' },
          { id: 'cs3', name: '规则 · 影随灯生', kind: '硬规则', note: '灯灭三日，名字始褪' },
          { id: 'cs4', name: '沈砚 / 阿雾 当前状态', kind: '人物状态', note: '携带残页与无芯青灯' },
        ],
        sourceDesc: '仅引用已确认正史与本场计划',
        onStopId: 'chAiStop',
        onReturnId: 'chAiDiscard',
        returnLabel: '收起',
      })}
      ${CH.aiStream.status === 'succeeded' ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0 14px">
        <button class="btn sm ink" type="button" id="chAiSaveCurrent">保存并设为当前正文</button>
        <button class="btn sm" type="button" id="chAiSaveVer">仅保存为新版本（不切换当前）</button>
        <button class="btn sm ghost" type="button" id="chAiDiscard">光散丢弃</button>
        <span class="small muted">设为当前正文仅更新写作文本，不会自动确认摘要或正史。</span>
      </div>` : ''}` : '';

    body = `
      <div class="ch-ai-bar">
        <span class="tag light">L1 / L2 协同</span>
        <span class="small muted grow">鼠标<b>划选下方正文任意句子</b>可唤出 L1 原位润色条；整场流式起草自动开 880px 灵案中幅，绝不憋屈。</span>
        <button class="btn sm light" type="button" data-bs-l2="chapter-draft">请书灵起草（L2 灵案）</button>
        <button class="btn sm" type="button" data-bs-l1="polish">体验划词递笺（L1）</button>
        <button class="btn sm ghost" type="button" id="chAiExtract">提炼摘要·交接</button>
      </div>
      ${streamHtml}
      ${CH.inlineEdit === 'body' ? `
        <div class="f-stack" id="chInBodyForm">
          ${U.inlineEditBar({ title: `#${s.n} 场景正文`, dirty: true, saveId: 'chInBodySave', cancelId: 'chInCancel' })}
          ${U.fText('text', '原地修改正文（保存将创建新版本）', s.text || D.sent.slice(0, 4).join('\n\n'), { rows: 10, tall: true })}
        </div>` : `
        <div class="ver ${s.aiCurrent ? 'from-ai' : ''} current">
          <span class="bookmark"></span>
          <div class="ver__h"><b class="serif">场景正文 · 当前</b><span class="src">${s.aiCurrent ? '灵' : '笔'}</span></div>
          <div class="small muted">${(s.words || 0).toLocaleString()} 字 · ${s.aiCurrent ? '书灵起草后由作者设为当前' : '作者手写'} · 划选文字即可触发 L1 轻灵微修</div>
          <p class="serif ch-prose-selectable" style="white-space:pre-wrap;line-height:1.95;margin:10px 0 0">${U.esc(s.text || D.sent.slice(0, 3).join('\n\n'))}</p>
          <div id="bsL1Host"></div>
          <div class="ver__a" style="margin-top:10px"><button class="btn sm" type="button" id="chInEditBody">原地改字并存新版本</button></div>
        </div>
        <div class="ver"><div class="ver__h"><b class="serif">更早版本</b><span class="src">笔</span></div><div class="small muted">${Math.max(0, (s.words || 800) - 210).toLocaleString()} 字</div><div class="ver__a"><button class="btn sm" type="button" data-ch-toast="已切换该历史版本为当前正文">设为当前正文</button></div></div>`}
      ${CH.renderExtractBox()}`;
  } else if (CH.sceneTab === 'summary') {
    body = CH.inlineEdit === 'summary'
      ? `<div class="f-stack" id="chInSumForm">
          ${U.inlineEditBar({ title: `#${s.n} 场景摘要`, dirty: true, saveId: 'chInSumSave', cancelId: 'chInCancel' })}
          ${U.fText('summaryText', '场景摘要正文', s.summaryText || D.sent[CH.scene + 2] || '', { rows: 4 })}
        </div>`
      : s.sum === 'none'
        ? `<div class="ro-empty"><b class="serif">还没有场景摘要</b><span class="small muted">可以手写，或让书灵从本场正文直接提炼摘要草案。</span>
            <div style="display:flex;gap:8px;margin-top:4px"><button class="btn sm ink" type="button" id="chInEditSum">原地撰写摘要</button><button class="btn sm light" type="button" id="chAiExtract">请书灵从正文提炼</button></div></div>${CH.renderExtractBox()}`
        : `<div class="paper sum-card ${s.sum === 'draft' ? 'wet' : ''}">
            ${s.sum === 'confirmed' ? '<span class="seal corner-seal">正史</span>' : '<span class="lamp" style="position:absolute;right:12px;top:12px"><i></i>草稿 · 不作为可靠上下文</span>'}
            <b class="serif">场景摘要</b><p class="serif">${U.esc(s.summaryText || D.sent[CH.scene + 2] || D.sent[0])}</p>
            <dl class="kv"><div><dt>关键事件</dt><dd>钟声第三响 · 名册翻动</dd></div><div><dt>人物变化</dt><dd>阿雾：暴露雾裔身份</dd></div><div><dt>新增事实</dt><dd>名册能自行增删名字</dd></div></dl>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">
              <button class="btn sm" type="button" id="chInEditSum">原地编辑</button>
              ${s.sum === 'draft' ? '<button class="btn seal sm" data-confirm-sum>确认为正史</button>' : ''}
            </div>
          </div>${CH.renderExtractBox()}`;
  } else {
    body = CH.inlineEdit === 'handoff'
      ? `<div class="f-stack" id="chInHandForm">
          ${U.inlineEditBar({ title: `#${s.n} 场景交接`, dirty: true, saveId: 'chInHandSave', cancelId: 'chInCancel' })}
          <div class="f-grid">${CH.handFields.map(([k, l, def]) => U.fText(k, l, s.handF?.[k] ?? def, { rows: 2 })).join('')}</div>
        </div>`
      : s.hand === 'none'
        ? `<div class="ro-empty"><b class="serif">还没有场景交接</b><span class="small muted">提醒下一场必须接住的变化、伏笔与风险。</span>
            <div style="display:flex;gap:8px;margin-top:4px"><button class="btn sm ink" type="button" id="chInEditHand">原地撰写交接</button><button class="btn sm light" type="button" id="chAiExtract">请书灵从正文提炼</button></div></div>${CH.renderExtractBox()}`
        : `<div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:8px">
            <button class="btn sm" type="button" id="chInEditHand">原地编辑交接</button>
            ${s.hand === 'draft' ? '<button class="btn seal sm" type="button" id="chConfirmHand">确认交接（落印）</button>' : ''}
          </div>
          <div class="hand-grid ${s.hand === 'draft' ? 'wet' : ''}">${CH.handFields.map(([k, l, def]) => {
            const val = s.handF?.[k] ?? def;
            return `<div class="plan-f ${val ? '' : 'empty'}"><span>${l}</span><p class="serif">${U.esc(val || '未填写')}</p></div>`;
          }).join('')}</div>${CH.renderExtractBox()}`;
  }

  return `<div class="sc-filter lt-chips">${[['all', '全部'], ['blocked', '有阻塞'], ['no-body', '缺正文'], ['no-summary', '缺摘要'], ['no-handoff', '缺交接']].map(([k, l]) => `<button data-scf="${k}" class="${CH.sceneFilter === k ? 'on' : ''}">${l}</button>`).join('')}<span class="grow"></span><button class="btn sm" type="button" id="chAddScene">新增场景</button></div>
    <div class="sc-strip">${ss.map((x, i) => `${i ? `<svg class="sc-thread ${ss[i - 1].hand === 'confirmed' ? '' : 'dash'}" viewBox="0 0 40 20"><path d="M0 10 C14 0,26 20,40 10"/></svg>` : ''}<button class="sc-slip paper ${x.n === CH.scene ? 'on' : ''}" data-scn="${x.n}"><span class="kicker">#${x.n} · ${U.esc(x.pov)}</span><b class="serif">${U.esc(x.title)}</b><span class="sc-lamps">${CH.sceneLamps(x)}</span></button>`).join('')}</div>
    <div class="sc-det">
      <div class="det-h"><div class="grow"><h3 class="serif">#${s.n} ${U.esc(s.title)}</h3><div class="info-tags"><span><i>POV</i>${U.esc(s.pov)}</span><span><i>地点</i>${U.esc(s.loc)}</span><span><i>故事时间</i>${U.esc(s.time)}</span><span><i>当前正文</i>${s.body ? `${s.words} 字` : '—'}</span></div></div><button class="btn sm" type="button" id="chEditSceneMeta">改基础项</button></div>
      <div class="det-tabs">${tabs.map(([k, l]) => `<button class="${k === CH.sceneTab ? 'on' : ''}" data-sct="${k}">${l}</button>`).join('')}</div>
      <div class="det-body">${body}</div>
    </div>`;
};

CH.bodyTab = () => `<article class="cw-paper paper"><div class="cw-meta small muted">当前章节正文 · 2,184 字 · <span class="src from-ai-src">灵</span> AI 润色后设为当前</div>
  <div class="cw-text" contenteditable="true" spellcheck="false">${D.sent.slice(0, 4).join('')}\n\n${D.sent.slice(4, 8).join('')}\n\n“你也听见了？”身后有人问。\n\n沈砚回头，看见一个提着空灯笼的少女。她的影子落在雾里，比她本人要淡一些。</div>
  <div class="cw-foot"><label class="small"><input type="checkbox" checked> 保存后设为当前正文</label><input class="cw-sum" placeholder="本次修改说明（可选）"><button class="btn ink" type="button" data-ch-toast="已保存为新的章节正文版本（v6）">保存为新版本</button></div></article>
  <div class="assemble paper"><b class="serif">从场景装配</b><span class="small muted">把 ${D.scenes.length} 个场景的当前正文装订成一个新的章节版本</span><label class="small"><input type="checkbox"> 含场景标题</label><label class="small"><input type="checkbox"> 装配后设为当前</label><span class="seal-text small">1 个硬阻塞未解决</span><button class="btn" disabled>装配</button></div>`;
CH.sumTab = () => `<div class="sum-list"><div class="paper sum-card"><span class="seal corner-seal">正史</span><b class="serif">章节摘要 · 当前</b><p class="serif">${D.sent[0]}${D.sent[3]}${D.sent[8]}</p><dl class="kv"><div><dt>关键事件</dt><dd>钟声三响；青灯熄灭；少女现身</dd></div><div><dt>人物变化</dt><dd>沈砚 → 寻名者</dd></div><div><dt>新增事实</dt><dd>3 条</dd></div></dl></div>
  <div class="paper sum-card wet"><span class="lamp" style="position:absolute;right:12px;top:12px"><i></i>草稿</span><b class="serif">由场景摘要汇总 · 11-30</b><p class="serif">${D.sent[2]}${D.sent[5]}</p><div style="text-align:right"><button class="btn seal sm" data-confirm-sum>确认为正史</button></div></div></div>
  <div class="row-actions"><button class="btn" type="button" data-ch-toast="已从已确认场景摘要汇总为新的章节摘要草稿">从场景摘要汇总</button><span class="small muted">汇总得到的是草稿；确认摘要不会自动写入事实或人物状态。</span></div>`;
CH.verTab = () => `<div class="ver-stack">${[['v5', '灵', 'AI 润色 · 11-30 23:10', 2184, 1], ['v4', '笔', '场景装配 · 11-30 20:02', 2051], ['v3', '笔', '手写修订 · 11-29', 1990], ['v2', '卷', '导入初稿 · 11-20', 1730]].map(([id, src, note, w, cur]) => `<div class="ver ${cur ? 'current' : ''} ${src === '灵' ? 'from-ai' : ''}">${cur ? '<span class="bookmark"></span>' : ''}<div class="ver__h"><b class="serif">${id}</b><span class="src">${src}</span></div><div class="small muted">${note} · ${w.toLocaleString()} 字</div><div class="ver__a">${cur ? '<span class="tag gold">当前正文</span>' : '<button class="btn sm" type="button" data-ch-toast="已设为当前章节正文">设为当前</button>'}</div></div>`).join('')}</div>`;
CH.overTab = (c) => `<dl class="kv kv--wide"><div><dt>章节标题</dt><dd>${U.esc(c.title)}</dd></div><div><dt>所属卷</dt><dd>${U.esc(D.volumes.find((v) => v.id === c.volumeId)?.title || '')}</dd></div><div><dt>排序</dt><dd>${c.n}</dd></div><div><dt>状态</dt><dd>${CH.statusText[c.status]}</dd></div><div><dt>字数</dt><dd>${c.words.toLocaleString()}</dd></div></dl>${U.reading('goal', '章节目标', c.goal || '', { ai: false })}`;

V.chapter = () => {
  const c = CH.ch();
  const tabs = [['flow', '写作流'], ['body', '章节正文'], ['summaries', '章节摘要'], ['versions', '版本记录'], ['overview', '概览']];
  const main = { flow: CH.flow, body: CH.bodyTab, summaries: CH.sumTab, versions: CH.verTab, overview: () => CH.overTab(c) }[CH.tab]();
  return V.shell('chapters', `
${V.moduleHead(
  '执笔创作 · 阶 ⑥ 闭环',
  '章节写作',
  '原地编辑场景计划/正文/摘要/交接；划选正文触发 L1 原位润色，整场/整章起草与体检统一走 L2 880px 灵案中幅。',
  '<button class="btn light" type="button" data-bs-l2="chapter-draft">请书灵起草正文</button><button class="btn ink" id="chAdd">新增章节</button>',
  'v7 入口收敛：正文段落支持鼠标划词唤出 L1 原位润色/扩写/续写条；整场流式起草、拆场与设定体检由唯一主按钮或案头书灵打开 L2 880px 灵案双栏，不挤小框、不乱铺按钮。'
)}
<div class="ch-layout">
  <aside class="ch-col paper">
    <input class="ro-search" id="chQ" placeholder="章号或标题，如 47" value="${U.esc(CH.q)}">
    <div class="lt-chips">${[['all', '全部'], ['blocked', '有阻塞'], ['writing', '未完成'], ['drafts', '有草稿']].map(([k, l]) => `<button data-chf="${k}" class="${CH.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="ch-legend small muted"><span class="ch-dots"><i class="canon"></i><i class="draft"></i><i class="blocked"></i><i class="empty"></i></span>正文·摘要·交接·当前</div>
    <div class="ch-list" id="chList">${CH.list()}</div>
  </aside>
  <section class="ch-main paper">
    <div class="det-h"><div class="grow"><h2>第 ${c.n} 章 · ${U.esc(c.title)}</h2>
      <div class="info-tags"><span><i>状态</i>${CH.statusText[c.status]}</span><span><i>当前正文</i>${c.hasCurrent ? 'v5' : '无'}</span><span><i>场景正文</i>${c.body}/${c.sceneCount}</span><span><i>已确认摘要</i>${c.sum}/${c.sceneCount}</span><span><i>交接</i>${c.hand}/${c.sceneCount}</span></div></div>
      <button class="btn sm" type="button" id="chEditMeta">改元信息</button><button class="btn sm ghost" type="button" id="chDel">删除</button></div>
    <div class="det-tabs big">${tabs.map(([k, l]) => `<button class="${k === CH.tab ? 'on' : ''}" data-cht="${k}">${l}</button>`).join('')}</div>
    <div class="ch-body page-turn" id="chBody">${main}</div>
  </section>
  <aside class="ch-side">
    <div class="paper pad note">
      <div class="kicker">书灵旁注</div>
      <b class="serif">本章目标</b><p class="small">${U.esc(c.goal) || '<span class="muted">未填写章节目标</span>'}</p>
      <b class="serif">装配硬阻塞</b>${c.blocked ? '<ul class="issues hard"><li data-goto-scene="4" data-st="summary">#4 天亮之前：缺场景摘要</li><li data-goto-scene="4" data-st="handoff">#4 天亮之前：缺交接</li></ul>' : '<p class="small muted">没有硬阻塞。</p>'}
      <b class="serif">软提醒</b><ul class="issues"><li data-goto-scene="3" data-st="summary">#3 雾中名册：摘要未确认，不会作为可靠上下文</li></ul>
      <b class="serif">下一步建议</b>
      <div class="next">
        <button class="btn sm light" type="button" id="chSideDraft">起草本场正文</button>
        <button class="btn sm" type="button" data-goto-scene="4" data-st="summary">为 #4 提炼摘要</button>
      </div>
    </div>
  </aside>
</div>`, { mood: CH.aiStream && !['succeeded', 'canceled'].includes(CH.aiStream.status) ? 'writing' : 'draft', count: c.pendingDrafts || 0, moodText: c.pendingDrafts ? `本章 ${c.pendingDrafts} 份待审` : '候笔' });
};

CH.rerender = (turn) => {
  $('#view-chapter').innerHTML = V.chapter();
  const f = $('#chInPlanForm, #chInBodyForm, #chInSumForm, #chInHandForm'); if (f) U.bindCounters(f);
  if (turn) { const b = $('#chBody'); replay(b, 'anim-page-turn'); const s = document.createElement('i'); s.className = 'page-sweep'; b.appendChild(s); setTimeout(() => s.remove(), 550); }
  $('#chList .ch-row.on')?.scrollIntoView({ block: 'nearest' });
  window.BS?.renderL1InChapter?.();
  window.BS?.renderDock?.();
};
A.enter_chapter = () => CH.rerender();

document.addEventListener('input', (e) => { if (e.target.id === 'chQ') { CH.q = e.target.value.trim(); $('#chList').innerHTML = CH.list(); const n = +CH.q; if (n >= 1 && n <= D.chapters.length) $(`#chList [data-chn="${n}"]`)?.scrollIntoView({ block: 'center' }); } });
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-chapter')) return;
  const c = CH.ch(), sc = CH.curScene();
  const v = e.target.closest('[data-vol]'); if (v) { CH.vol[v.dataset.vol] = !CH.vol[v.dataset.vol]; $('#chList').innerHTML = CH.list(); return; }
  const r = e.target.closest('[data-chn]'); if (r) { CH.sel = +r.dataset.chn; CH.vol[CH.ch().volumeId] = true; CH.inlineEdit = null; CH.rerender(true); return; }
  const f = e.target.closest('[data-chf]'); if (f) { CH.filter = f.dataset.chf; $$('[data-chf]').forEach((b) => b.classList.toggle('on', b === f)); $('#chList').innerHTML = CH.list(); return; }
  const t = e.target.closest('[data-cht]'); if (t) { CH.tab = t.dataset.cht; CH.inlineEdit = null; CH.rerender(true); return; }
  const sn = e.target.closest('[data-scn]'); if (sn) { CH.scene = +sn.dataset.scn; CH.inlineEdit = null; CH.aiStream = null; CH.rerender(); return; }
  const st = e.target.closest('[data-sct]'); if (st) { CH.sceneTab = st.dataset.sct; CH.inlineEdit = null; CH.rerender(); return; }
  const sf = e.target.closest('[data-scf]'); if (sf) { CH.sceneFilter = sf.dataset.scf; CH.rerender(); return; }
  const g = e.target.closest('[data-goto-scene]'); if (g) { CH.tab = 'flow'; CH.scene = +g.dataset.gotoScene; CH.sceneTab = g.dataset.st; CH.sceneFilter = 'all'; CH.inlineEdit = null; CH.rerender(true); $('.sc-det')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (e.target.closest('[data-ch-clear]')) { CH.filter = 'all'; CH.q = ''; CH.rerender(); return; }
  const tm = e.target.closest('[data-ch-toast]'); if (tm) { toast(tm.dataset.chToast); return; }
  if (e.target.id === 'chToStudio') { PR.stage = 'scenes'; PR.beat = 2; go('prep'); return; }
  if (e.target.id === 'chAdd') { CH.openChapterDialog(null); return; }
  if (e.target.id === 'chEditMeta') { CH.openChapterDialog(c); return; }
  if (e.target.id === 'chDel') { U.confirmDanger(`确认删除第 ${c.n} 章《${c.title}》？`, '软删除后该章节及其场景从目录移除。', () => toast('已模拟软删除章节')); return; }
  if (e.target.id === 'chAddScene') { SW.openDialog(null); return; }
  if (e.target.id === 'chEditSceneMeta') { SW.openDialog(sc); return; }

  /* 原地编辑场景计划/正文/摘要/交接 */
  if (e.target.id === 'chInEditPlan') { CH.inlineEdit = 'plan'; CH.rerender(); return; }
  if (e.target.id === 'chInEditBody') { CH.inlineEdit = 'body'; CH.rerender(); return; }
  if (e.target.id === 'chInEditSum') { CH.inlineEdit = 'summary'; CH.rerender(); return; }
  if (e.target.id === 'chInEditHand') { CH.inlineEdit = 'handoff'; CH.rerender(); return; }
  if (e.target.id === 'chInCancel') { CH.inlineEdit = null; CH.rerender(); return; }
  if (e.target.id === 'chInPlanSave') { Object.assign(sc.planF ||= {}, U.readForm($('#chInPlanForm'))); sc.plan = true; CH.inlineEdit = null; toast('场景计划已原地保存'); CH.rerender(); return; }
  if (e.target.id === 'chInBodySave') { const v = U.readForm($('#chInBodyForm')); sc.text = v.text; sc.words = U.len(v.text); sc.body = sc.words > 0; sc.aiCurrent = false; CH.inlineEdit = null; toast('已保存为新的场景正文版本'); CH.rerender(); return; }
  if (e.target.id === 'chInSumSave') { const v = U.readForm($('#chInSumForm')); sc.summaryText = v.summaryText; if (sc.sum === 'none') sc.sum = 'draft'; CH.inlineEdit = null; toast('场景摘要已原地保存（草稿）'); CH.rerender(); return; }
  if (e.target.id === 'chInHandSave') { sc.handF = U.readForm($('#chInHandForm')); if (sc.hand === 'none') sc.hand = 'draft'; CH.inlineEdit = null; toast('场景交接已原地保存（草稿）'); CH.rerender(); return; }
  if (e.target.id === 'chConfirmHand') { sc.hand = 'confirmed'; toast('场景交接已落印确认为正史'); CH.rerender(); return; }

  /* 章节内 AI 起草 / 润色 / 提炼 */
  if (e.target.id === 'chSideDraft') { window.BS?.openL2Modal?.('chapter-draft'); return; }
  if (e.target.id === 'chAiDraft') { CH.tab = 'flow'; CH.sceneTab = 'version'; CH.runSceneAi('draft'); return; }
  if (e.target.id === 'chAiPolish') { CH.runSceneAi('polish'); return; }
  if (e.target.id === 'chAiStop' && CH.aiStream && !CH.aiStream.stopping) {
    CH.aiStream.stopping = true; CH.rerender(); await wait(220);
    if (CH.aiTimer) { clearInterval(CH.aiTimer); CH.aiTimer = null; }
    CH.aiStream.stopping = false; CH.aiStream.status = 'canceled'; CH.rerender(); return;
  }
  if (e.target.id === 'chAiDiscard') { CH.aiStream = null; CH.rerender(); return; }
  if (e.target.id === 'chAiSaveCurrent' && CH.aiStream?.resultText) {
    sc.text = CH.aiStream.resultText; sc.words = U.len(sc.text); sc.body = true; sc.aiCurrent = true;
    CH.aiStream = null; toast('已保存并设为当前场景正文；可接着提炼摘要与记忆'); CH.rerender(); return;
  }
  if (e.target.id === 'chAiSaveVer' && CH.aiStream?.resultText) {
    CH.aiStream = null; toast('已存为历史候选版本（当前正文保持不变）'); CH.rerender(); return;
  }
  if (e.target.id === 'chAiExtract') { CH.runExtract(); return; }
  if (e.target.id === 'chCloseExtract') { CH.extract = null; CH.rerender(); return; }
  if (e.target.id === 'chAdoptExSumDraft' && CH.extract) { sc.summaryText = CH.extract.summary; sc.sum = 'draft'; CH.extract.sumApplied = true; toast('已存为场景摘要草稿'); CH.rerender(); return; }
  if (e.target.id === 'chAdoptExSumCanon' && CH.extract) { sc.summaryText = CH.extract.summary; sc.sum = 'confirmed'; CH.extract.sumApplied = true; toast('场景摘要已落印入正史'); CH.rerender(); return; }
  if (e.target.id === 'chAdoptExHandDraft' && CH.extract) { sc.handF = { ...(sc.handF || {}), ...CH.extract.handoff }; sc.hand = 'draft'; CH.extract.handApplied = true; toast('已存为场景交接草稿'); CH.rerender(); return; }
  if (e.target.id === 'chAdoptExHandCanon' && CH.extract) { sc.handF = { ...(sc.handF || {}), ...CH.extract.handoff }; sc.hand = 'confirmed'; CH.extract.handApplied = true; toast('场景交接已落印入正史'); CH.rerender(); return; }
  const er = e.target.closest('[data-ex-rel]');
  if (er && CH.extract) {
    const rs = (CH.extract.relShifts || []).find((x) => x.id === er.dataset.exRel);
    if (rs && !rs.pushed) {
      const id = `rd_ch_${Date.now()}`;
      D.relDrafts.unshift({ id, status: 'pending', source: `章节执笔 · 第 ${CH.sel} 章提炼`, sourceType: rs.sourceType, sourceId: rs.sourceId, targetType: rs.targetType, targetId: rs.targetId, type: rs.type, label: rs.label, direction: rs.direction, strength: rs.strength, startsAt: rs.startsAt, description: rs.description, evidenceLabel: rs.evidenceLabel, evidenceChapter: rs.evidenceChapter, evidenceScene: rs.evidenceScene, storage: '通用关系', isEvolution: true });
      rs.pushed = true; rs.draftId = id;
      toast('已送入「关系脉络」灵光待审层'); CH.rerender();
    }
    return;
  }
  const ero = e.target.closest('[data-ex-rel-open]');
  if (ero) {
    RG.mode = 'chars'; RG.viewMode = 'graph'; RG.showGhost = true; RG.focusKey = 'character:c0'; RG.sel = { kind: 'ghost', id: ero.dataset.exRelOpen };
    go('rel'); return;
  }
  const ef = e.target.closest('[data-ex-frag]');
  if (ef && CH.extract) {
    const fr = CH.extract.frags.find((x) => x.id === ef.dataset.exFrag);
    if (fr) { fr.saved = true; MM.frags?.unshift({ ft: 'plot', kind: fr.kind, text: fr.text, conf: 0.88, src: `#${sc.n} ${sc.title}` }); toast('已收录至记忆册正史'); CH.rerender(); }
    return;
  }
  const cs = e.target.closest('[data-confirm-sum]');
  if (cs) {
    const card = cs.closest('.sum-card'); card.classList.remove('wet'); $('.lamp', card)?.remove();
    const seal = document.createElement('span'); seal.className = 'seal corner-seal'; seal.textContent = '正史'; card.appendChild(seal); stampOn(seal);
    if (CH.tab === 'flow') sc.sum = 'confirmed';
    cs.parentElement.innerHTML = '<span class="small muted">已入正史。事实与人物状态仍需单独收录。</span>';
  }
});
