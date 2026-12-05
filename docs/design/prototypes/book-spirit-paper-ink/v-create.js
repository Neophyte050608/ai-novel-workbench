/* 新建小说页：对齐 ProjectCreatePage + ProjectProfileAiCreatePanel + StreamingPreview */
const CR = {
  mode: 'ai',
  manual: { title: '', subtitle: '', status: 'planning', estimatedChapters: 60, wordsPerChapter: 3000, genres: ['奇幻'], tags: ['群像'], logline: '', summary: '', premise: '' },
  aiIdea: '一座终年不散的海雾港城，名字会被雾吞掉；一名只能用左手写字的抄书少年，在藏书楼里捡到一页不属于任何典籍的空白残页。',
  aiGuidance: '基调克制悬疑，不要爽文套路；主角通过选择与代价推进剧情。',
  params: { targetLength: '中长篇', estimatedChapters: 80, wordsPerChapter: 3200 },
  scopes: new Set(['story', 'world', 'style']),
  genres: ['仙侠', '悬疑'],
  tags: ['群像', '慢热'],
  stream: null, // { status, phase, elapsed, stopping, fields }
  timer: null,
  candidate: null,
};

CR.sampleCandidate = () => ({
  title: '潮雾抄书录',
  subtitle: '无名港旧档',
  logline: '在会吞噬姓名的海雾港城里，一名左手抄书的少年，替被遗忘的人重新落墨续名。',
  summary: '海禁初开之年，雾港城每逢钟声三响便须全城熄灯。外门抄书人沈砚在师尊失踪当夜捡到一页无字残章，凡是被雾抹去姓名之人，残页上便会渗出半行湿墨。',
  premise: '“被记录”才等于“存在”。掌握名册的人掌握遗忘，而手握残页的人必须为每一次改写付出一段自身记忆。',
  coreIdea: '书写即契约，删改即抹杀；用温柔而克制的代价体系驱动长篇悬疑。',
  mainPlot: '第一卷单城破局：卖灯老人失踪引出夜巡司名册库；第二卷赴临川与帝京追查三十年前封港旧案；第三卷北境断灯，揭开雾裔与天机阁的百年旧约。',
  worldview: '沿海诸城受海雾所困，官府夜巡司以宵禁与名册控城，隐世天机阁以抄录维系因果，民间青灯会暗中守护将逝之名。',
  writingStyle: '冷峻细节与克制温度并存，重环境气味、灯影与人物对话潜台词。',
  tone: '清冷悬疑、克制有光',
  pov: '第三人称有限视角，主跟沈砚，卷末切阿雾视角。',
});

CR.renderTaxonomy = (prefix, genres, tags) => `
  <div class="f-field span"><label>主副类型（首位为印）</label>
    <div class="f-chips">${D.taxonomy.genres.map((g) => {
      const idx = genres.indexOf(g);
      return `<button type="button" class="f-chip ${idx === 0 ? 'primary' : idx > 0 ? 'on' : ''}" data-cr-genre="${prefix}:${g}">${idx === 0 ? '印 · ' : ''}${g}</button>`;
    }).join('')}</div>
  </div>
  <div class="f-field span"><label>作品标签</label>
    <div class="f-chips">${D.taxonomy.tags.map((t) => `<button type="button" class="f-chip ${tags.includes(t) ? 'on' : ''}" data-cr-tag="${prefix}:${t}">${t}</button>`).join('')}</div>
  </div>`;

CR.renderManual = () => `<form class="paper cr-manual f-stack" id="crManualForm">
  <div class="f-group">
    <div class="f-group__h">基础信息 <span class="small muted">切换至 AI 构思时保留此处输入，不丢失内容</span></div>
    <div class="f-grid">
      ${U.fInput('title', '书名', CR.manual.title, { req: true, placeholder: '例如：雾港书' })}
      ${U.fInput('subtitle', '副标题', CR.manual.subtitle, { placeholder: '可选，如：天机阁旧事' })}
      ${U.fSelect('status', '初始状态', CR.manual.status, [['planning', '构思中'], ['active', '连载中']])}
      ${U.fInput('estimatedChapters', '预计章节', CR.manual.estimatedChapters, { type: 'number', min: 1, max: 2000 })}
      ${U.fInput('wordsPerChapter', '单章字数', CR.manual.wordsPerChapter, { type: 'number', min: 500, max: 20000 })}
      ${CR.renderTaxonomy('manual', CR.manual.genres, CR.manual.tags)}
    </div>
  </div>
  <div class="f-group">
    <div class="f-group__h">故事起点</div>
    <div class="f-grid">
      ${U.fText('logline', '一句话梗概', CR.manual.logline, { rows: 2, placeholder: '用一两句话概括核心人物、冲突与世界钩子' })}
      ${U.fText('summary', '简介', CR.manual.summary, { rows: 4 })}
      ${U.fText('premise', '故事前提', CR.manual.premise, { rows: 3 })}
    </div>
  </div>
  <div style="display:flex;justify-content:flex-end;gap:10px;border-top:1px solid var(--line);padding-top:14px">
    <button class="btn" type="button" data-view="shelf">取消并返回书架</button>
    <button class="btn ink" type="button" id="crManualSubmit">立卷建书</button>
  </div>
</form>`;

CR.renderAi = () => {
  const busy = CR.stream && !['succeeded', 'failed', 'canceled'].includes(CR.stream.status);
  let right = '';
  if (CR.stream) {
    const sources = [
      CR.aiIdea.trim() && { id: 'idea', name: '故事想法', kind: '创作输入', note: CR.aiIdea.trim().slice(0, 60) + '…' },
      CR.aiGuidance.trim() && { id: 'guide', name: '补充要求', kind: '创作输入', note: CR.aiGuidance.trim() },
    ].filter(Boolean);
    right = U.genView({
      title: '新书方案', status: CR.stream.status, phase: CR.stream.phase, elapsed: CR.stream.elapsed,
      sources, sourceDesc: '依据你填写的故事想法与补充要求构思',
      fields: CR.stream.fields, stopping: CR.stream.stopping,
      onStopId: 'crStop', onReturnId: 'crBackReview', returnLabel: CR.candidate ? '进入方案审阅' : '返回构思',
    });
  } else if (CR.candidate) {
    const c = CR.candidate;
    const fields = [['title', '书名'], ['subtitle', '副标题'], ['logline', '一句话梗概', 1], ['summary', '简介', 1], ['premise', '故事前提', 1], ['coreIdea', '核心创意', 1], ['mainPlot', '主线剧情', 1], ['worldview', '世界观', 1], ['writingStyle', '写作风格', 1], ['tone', '基调'], ['pov', '视角']];
    right = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:12px">
        <div><span class="tag light">灵稿候选 · 尚未入库</span><h3 class="serif" style="margin-top:4px">${U.esc(c.title)}</h3><span class="small muted">所有字段均可直接改写；点击「以此方案创建小说」后才写入书架并可直达书灵推演台。</span></div>
        <div style="display:flex;gap:8px"><button class="btn sm" type="button" id="crReRun">重新构思</button><button class="btn ink" type="button" id="crApplyCreate">以此方案创建小说</button></div>
      </div>
      <div class="f-grid" id="crCandForm">
        ${fields.map(([k, l, long]) => long ? U.fText(k, l, c[k] || '', { rows: k === 'mainPlot' ? 4 : 3 }) : U.fInput(k, l, c[k] || '')).join('')}
      </div>`;
  } else {
    right = `<div class="empty-demo" style="min-height:420px">
      <div class="empty-crest"><div class="empty-halo"></div><img src="${U.img('empty')}" alt=""></div>
      <h3 class="serif">把故事想法交给书灵</h3>
      <p class="small muted" style="max-width:420px">书灵会按「准备资料 → 构思生成 → 校验保存 → 待审阅」四阶段流式铺开新书方案。生成的是独立候选，不自动保存，审阅改写后再建书。</p>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn light" type="button" id="crStartDemo">体验流式构思新书</button>
        <button class="btn sm" type="button" id="crLoadDirect">直接看已生成方案</button>
      </div>
    </div>`;
  }

  return `<div class="cr-ai-grid">
    <section class="paper cr-console">
      <div><div class="kicker">构思新书</div><h3 class="serif">与书灵起草方案</h3><p class="small muted" style="margin:2px 0 0">输入都会本地保留；切换到手动建卷不会清空。</p></div>
      <div class="f-field"><label class="f-req">故事想法</label><textarea class="f-textarea" id="crIdea" rows="5" ${busy ? 'disabled' : ''}>${U.esc(CR.aiIdea)}</textarea></div>
      <div class="f-field"><label>补充要求</label><textarea class="f-textarea" id="crGuide" rows="3" ${busy ? 'disabled' : ''}>${U.esc(CR.aiGuidance)}</textarea></div>
      <details><summary>篇幅与方案重点</summary>
        <div class="f-grid" style="margin-top:10px">
          ${U.fSelect('targetLength', '目标篇幅', CR.params.targetLength, ['短篇', '中篇', '中长篇', '长篇连载'])}
          ${U.fInput('estimatedChapters', '预计章节', CR.params.estimatedChapters, { type: 'number' })}
          ${U.fInput('wordsPerChapter', '单章字数', CR.params.wordsPerChapter, { type: 'number' })}
        </div>
        <div class="dz-ai-checks" style="margin-top:10px">
          ${[['story', '完整故事雏形'], ['world', '世界观与背景'], ['style', '风格与视角']].map(([k, l]) => `<label class="${CR.scopes.has(k) ? 'on' : ''}"><input type="checkbox" data-cr-scope="${k}" ${CR.scopes.has(k) ? 'checked' : ''}>${l}</label>`).join('')}
        </div>
      </details>
      <details><summary>类型与标签（${CR.genres.length} 类 · ${CR.tags.length} 签）</summary>
        <div class="f-grid" style="margin-top:10px">${CR.renderTaxonomy('ai', CR.genres, CR.tags)}</div>
      </details>
      <button class="btn light" type="button" id="crStart" ${busy ? 'disabled' : ''}>${busy ? '构思生成中…' : '生成新书方案'}</button>
    </section>
    <section class="paper cr-review" id="crReview">${right}</section>
  </div>`;
};

V.create = () => `
  <div class="cr-head">
    <div style="display:flex;align-items:center;gap:12px">
      <button class="btn sm" type="button" data-view="shelf">← 返回书架</button>
      <div><div class="kicker">开卷立书</div><h2 class="serif">新建小说</h2></div>
    </div>
    <div class="cr-mode">
      <button type="button" class="${CR.mode === 'manual' ? 'on' : ''}" data-cr-mode="manual">手动建卷</button>
      <button type="button" class="ai ${CR.mode === 'ai' ? 'on' : ''}" data-cr-mode="ai">请书灵构思新书</button>
    </div>
  </div>
  <div class="scale-note"><b>流式与防丢失策略</b>模式切换不卸载另一侧输入；流式生成严格展示四阶段（准备资料 / 构思生成 / 校验保存 / 待审阅），不伪造百分比与剩余时间；停止提交期间按钮锁定，保留已收到文字作为未完成预览。</div>
  ${CR.mode === 'manual' ? CR.renderManual() : CR.renderAi()}`;

CR.rerender = () => {
  $('#view-create').innerHTML = V.create();
  const mf = $('#crManualForm'); if (mf) U.bindCounters(mf);
  const cf = $('#crCandForm'); if (cf) U.bindCounters(cf);
};
A.enter_create = () => CR.rerender();

CR.stopTimer = () => { if (CR.timer) { clearInterval(CR.timer); CR.timer = null; } };
CR.runStream = async () => {
  CR.stopTimer();
  const sample = CR.sampleCandidate();
  const order = [['title', '书名'], ['logline', '一句话梗概'], ['summary', '简介'], ['premise', '故事前提'], ['mainPlot', '主线剧情'], ['worldview', '世界观']];
  CR.stream = { status: 'pending', phase: 'preparing', elapsed: 0, stopping: false, fields: [] };
  CR.rerender();
  CR.timer = setInterval(() => {
    if (!CR.stream || ['succeeded', 'failed', 'canceled'].includes(CR.stream.status)) return CR.stopTimer();
    CR.stream.elapsed += 1;
    CR.rerender();
  }, 1000);
  await wait(700);
  if (!CR.stream || CR.stream.status !== 'pending') return;
  CR.stream.status = 'running'; CR.stream.phase = 'writing'; CR.rerender();
  for (const [k, label] of order) {
    if (!CR.stream || CR.stream.status !== 'running') return;
    const full = sample[k], item = { label, text: '' };
    CR.stream.fields.push(item);
    const step = Math.max(6, Math.ceil(full.length / 5));
    for (let i = step; i <= full.length + step; i += step) {
      if (!CR.stream || CR.stream.status !== 'running') return;
      item.text = full.slice(0, i);
      CR.rerender();
      await wait(160);
    }
  }
  if (!CR.stream || CR.stream.status !== 'running') return;
  CR.stream.status = 'saving'; CR.stream.phase = 'saving'; CR.rerender();
  await wait(550);
  if (!CR.stream || CR.stream.status !== 'saving') return;
  CR.stopTimer();
  CR.candidate = sample;
  CR.stream.status = 'succeeded'; CR.stream.phase = 'review'; CR.rerender();
};

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-create')) return;
  if (e.target.id === 'crIdea') CR.aiIdea = e.target.value;
  if (e.target.id === 'crGuide') CR.aiGuidance = e.target.value;
  if (e.target.closest('#crManualForm')) Object.assign(CR.manual, U.readForm($('#crManualForm')));
  if (e.target.closest('#crCandForm') && CR.candidate) Object.assign(CR.candidate, U.readForm($('#crCandForm')));
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-create')) return;
  const m = e.target.closest('[data-cr-mode]');
  if (m) { CR.mode = m.dataset.crMode; CR.rerender(); return; }
  const g = e.target.closest('[data-cr-genre]');
  if (g) {
    const [p, name] = g.dataset.crGenre.split(':');
    const arr = p === 'manual' ? CR.manual.genres : CR.genres;
    const idx = arr.indexOf(name);
    if (idx >= 0) arr.splice(idx, 1); else arr.push(name);
    CR.rerender(); return;
  }
  const t = e.target.closest('[data-cr-tag]');
  if (t) {
    const [p, name] = t.dataset.crTag.split(':');
    const arr = p === 'manual' ? CR.manual.tags : CR.tags;
    const idx = arr.indexOf(name);
    if (idx >= 0) arr.splice(idx, 1); else arr.push(name);
    CR.rerender(); return;
  }
  const sc = e.target.closest('[data-cr-scope]');
  if (sc) { CR.scopes.has(sc.dataset.crScope) ? CR.scopes.delete(sc.dataset.crScope) : CR.scopes.add(sc.dataset.crScope); CR.rerender(); return; }
  if (e.target.id === 'crStart' || e.target.id === 'crStartDemo' || e.target.id === 'crReRun') { CR.runStream(); return; }
  if (e.target.id === 'crLoadDirect') { CR.candidate = CR.sampleCandidate(); CR.stream = null; CR.rerender(); return; }
  if (e.target.id === 'crStop' && CR.stream && !CR.stream.stopping) {
    CR.stream.stopping = true; CR.rerender();
    await wait(280);
    CR.stopTimer();
    CR.stream.stopping = false; CR.stream.status = 'canceled'; CR.rerender(); return;
  }
  if (e.target.id === 'crBackReview') { CR.stream = null; CR.rerender(); return; }
  if (e.target.id === 'crManualSubmit') {
    if (!CR.manual.title.trim()) { toast('请先填写书名'); return; }
    V.books.unshift({ id: `b_${Date.now()}`, title: CR.manual.title.trim(), sub: CR.manual.subtitle, genre: CR.manual.genres[0] || '奇幻', tags: [...CR.manual.tags], chapters: 0, chars: 0, words: '0', pending: 0, color: '#4d5d56', intro: CR.manual.summary || CR.manual.logline, status: '构思中' });
    toast(`已立卷《${CR.manual.title.trim()}》，返回书架查看`);
    go('shelf'); return;
  }
  if (e.target.id === 'crApplyCreate' && CR.candidate) {
    const c = CR.candidate;
    V.books.unshift({ id: `b_${Date.now()}`, title: c.title, sub: c.subtitle, genre: CR.genres[0] || '仙侠', tags: [...CR.tags], chapters: 0, chars: 0, words: '0', pending: 1, color: '#3b3a40', intro: c.summary, status: '构思中' });
    toast(`已按方案创建《${c.title}》，进入书灵推演台`);
    go('prep');
  }
});
