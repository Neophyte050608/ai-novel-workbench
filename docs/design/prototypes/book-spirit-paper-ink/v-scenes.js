/* 场景工坊：跨章节场景检索、就绪度诊断、右侧原地编辑（基础项 / 计划 / 正文）、跳回所属章节与推演台联动 */
const SW = { chapterId: 'ch3', selId: 'sc3', inlineEdit: null }; // 'meta' | 'plan' | 'body' | null

SW.list = () => D.scenes.filter((s) => !SW.chapterId || s.chapterId === SW.chapterId);
SW.openDialog = (sc) => {
  const isEdit = Boolean(sc);
  U.dialog({
    title: isEdit ? `编辑场景基础项 · #${sc.n} ${sc.title}` : '新增场景',
    subtitle: '居中轻弹窗（standard · 720px）',
    size: 'standard',
    body: `<div class="f-grid" id="swForm">
      ${U.fInput('title', '场景标题', sc?.title || '', { req: true, span: true, placeholder: '例如：雨夜渡口' })}
      ${U.fInput('n', '场景序号', sc?.n ?? SW.list().length + 1, { type: 'number', min: 1 })}
      ${U.fSelect('status', '场景状态', sc?.status || 'draft', [['planned', '规划中'], ['draft', '草稿'], ['reviewing', '审阅中'], ['done', '已完成']])}
      ${U.fInput('pov', '视角人物', sc?.pov || '沈砚')}
      ${U.fInput('loc', '发生地点', sc?.loc || '雾港城')}
      ${U.fInput('time', '故事时间标记', sc?.time || '第四夜·子时')}
      ${U.fSelect('canonStatus', '正史状态', sc?.canonStatus || 'draft', [['draft', '草稿'], ['confirmed', '已确认']])}
      ${U.fText('goal', '场景目标', sc?.planF?.goal || '', { rows: 3 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="swSave">保存场景</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#swSave', m).onclick = () => {
        const v = U.readForm($('#swForm', m));
        if (!v.title.trim()) { toast('请填写场景标题'); return; }
        if (isEdit) {
          Object.assign(sc, { title: v.title, n: v.n || sc.n, status: v.status, pov: v.pov, loc: v.loc, time: v.time, canonStatus: v.canonStatus });
          (sc.planF ||= {}).goal = v.goal;
        } else {
          const ns = { id: `sc_${Date.now()}`, chapterId: SW.chapterId || 'ch3', n: v.n || D.scenes.length + 1, title: v.title, pov: v.pov, loc: v.loc, time: v.time, status: v.status, canonStatus: v.canonStatus, plan: Boolean(v.goal), body: false, sum: 'none', hand: 'none', words: 0, text: '', planF: { goal: v.goal, outline: '', conflict: '', choice: '', consequence: '', readerPromise: '', readerPayoff: '', nextHook: '' } };
          D.scenes.push(ns); SW.selId = ns.id;
        }
        U.dialog.close(); toast(isEdit ? '已更新场景' : '已新增场景');
        if ($('#view-scenes.on')) SW.rerender();
        if ($('#view-chapter.on')) CH.rerender();
      };
    },
  });
};

V.scenes = () => {
  const list = SW.list();
  const sc = list.find((s) => s.id === SW.selId) || list[0];
  if (sc) SW.selId = sc.id;
  const chOpts = [['', '全部有场景章节'], ['ch3', '第 3 章 · 迷雾初起']];
  const warnings = sc ? [
    !sc.plan && '缺少场景计划',
    !sc.body && '尚未保存当前场景正文',
    sc.sum !== 'confirmed' && '尚无已确认的场景摘要，不会进入可靠上下文',
    sc.hand !== 'confirmed' && '尚无已确认的场景交接，下一场衔接存在缺口',
  ].filter(Boolean) : [];

  return V.shell('scenes', `
  ${V.moduleHead('执笔创作', '场景工坊', '跨章节查看并原地维护单个场景的规划、正文版本、摘要与交接就绪度。',
    `<button class="btn light" type="button" id="swToStudio">去推演台拆场景</button><button class="btn ink" type="button" id="swAdd">新增场景</button>`,
    '右侧场景的基础项、计划与正文全部支持原地编辑，无需切出当前上下文；新建场景与删除保留居中轻弹窗。')}
  <div class="paper sw-bar">
    <label class="small muted">所属章节：
      <select class="f-select" id="swChSel" style="width:auto;display:inline-block;padding:4px 10px">${chOpts.map(([v, l]) => `<option value="${v}" ${v === SW.chapterId ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </label>
    <span class="tag">共 ${list.length} 个场景</span>
    <span class="grow"></span>
    ${sc ? `<button class="btn sm" type="button" id="swJumpCh">在章节执笔中打开</button>` : ''}
  </div>
  <div class="sw-grid">
    <aside class="paper sw-list">
      ${list.length ? list.map((s) => `<button type="button" class="sw-row ${sc?.id === s.id ? 'on' : ''}" data-sw-id="${s.id}">
        <div style="display:flex;align-items:center;gap:6px"><span class="tag">#${s.n}</span><b class="serif grow">${U.esc(s.title)}</b>${U.canon(s.canonStatus)}</div>
        <span class="small muted">${U.esc(s.pov)} · ${U.esc(s.loc)} · ${U.esc(s.time)}</span>
        <div class="sc-lamps">${CH.sceneLamps(s)}</div>
      </button>`).join('') : '<div class="ro-empty"><b class="serif">暂无场景</b><button class="btn sm ink" type="button" id="swAddEmpty">新增场景</button></div>'}
    </aside>

    <article class="paper sw-det" id="swDet">
      ${sc ? `
        <div class="det-h">
          <div class="grow">
            <div class="kicker">场景 #${sc.n} · 所属第 3 章</div>
            <h2>${U.esc(sc.title)}</h2>
            <div class="info-tags"><span><i>POV</i>${U.esc(sc.pov)}</span><span><i>地点</i>${U.esc(sc.loc)}</span><span><i>故事时间</i>${U.esc(sc.time)}</span></div>
          </div>
          ${U.canon(sc.canonStatus, true)}
          <button class="btn sm" type="button" id="swInEditMeta">${SW.inlineEdit === 'meta' ? '收起编辑' : '原地改基础项'}</button>
          <button class="btn sm ghost" type="button" id="swDel">删除</button>
        </div>

        ${SW.inlineEdit === 'meta' ? `<section class="sw-child" id="swInMetaForm">
          ${U.inlineEditBar({ title: `场景基础项 · #${sc.n}`, dirty: true, saveId: 'swInMetaSave', cancelId: 'swInCancel' })}
          <div class="f-grid f-grid--3" style="margin-top:10px">
            ${U.fInput('title', '场景标题', sc.title, { req: true })}
            ${U.fInput('pov', '视角人物', sc.pov)}
            ${U.fInput('loc', '发生地点', sc.loc)}
            ${U.fInput('time', '故事时间标记', sc.time)}
            ${U.fSelect('status', '场景状态', sc.status || 'draft', [['planned', '规划中'], ['draft', '草稿'], ['reviewing', '审阅中'], ['done', '已完成']])}
            ${U.fSelect('canonStatus', '正史状态', sc.canonStatus || 'draft', [['draft', '草稿'], ['confirmed', '已确认']])}
          </div>
        </section>` : ''}

        <section class="sw-ready">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <b class="serif">场景就绪度与上下文检查</b>
            <span class="small muted">${warnings.length ? `${warnings.length} 项待补全` : '四项齐备，可安全装配进章节与上下文'}</span>
          </div>
          <div class="sw-ready__grid">
            <div class="sw-ready__cell"><span class="small muted">场景计划</span><b class="serif">${sc.plan ? '已建立' : '未填写'}</b></div>
            <div class="sw-ready__cell"><span class="small muted">正文版本</span><b class="serif">${sc.body ? `${sc.words} 字 · 当前` : '暂无正文'}</b></div>
            <div class="sw-ready__cell"><span class="small muted">场景摘要</span><b class="serif">${sc.sum === 'confirmed' ? '已确认正史' : sc.sum === 'draft' ? '草稿待确认' : '缺失'}</b></div>
            <div class="sw-ready__cell"><span class="small muted">场景交接</span><b class="serif">${sc.hand === 'confirmed' ? '已确认正史' : sc.hand === 'draft' ? '草稿待确认' : '缺失'}</b></div>
          </div>
          ${warnings.length ? `<ul class="issues hard">${warnings.map((w) => `<li>${U.esc(w)}</li>`).join('')}</ul>` : ''}
        </section>

        <section class="sw-child">
          <div class="sw-child__h"><b class="serif">场景计划</b><button class="btn sm" type="button" id="swInEditPlan">${SW.inlineEdit === 'plan' ? '收起' : '原地编辑计划'}</button></div>
          ${SW.inlineEdit === 'plan' ? `<div id="swInPlanForm" class="f-stack">
            ${U.inlineEditBar({ title: `#${sc.n} 场景计划`, dirty: true, saveId: 'swInPlanSave', cancelId: 'swInCancel' })}
            <div class="f-grid">${CH.planFields.map(([k, l]) => U.fText(k, l, (sc.planF || {})[k] || '', { rows: 2 })).join('')}</div>
          </div>` : `<div class="plan-grid">${CH.planFields.slice(0, 4).map(([k, l]) => `<div class="plan-f ${(sc.planF || {})[k] ? '' : 'empty'}"><span>${l}</span><p class="serif">${U.esc((sc.planF || {})[k] || '未填写')}</p></div>`).join('')}</div>`}
        </section>

        <section class="sw-child">
          <div class="sw-child__h"><b class="serif">当前场景正文</b><button class="btn sm" type="button" id="swInEditBody">${SW.inlineEdit === 'body' ? '收起' : '原地编辑并存新版本'}</button></div>
          ${SW.inlineEdit === 'body' ? `<div id="swInBodyForm" class="f-stack">
            ${U.inlineEditBar({ title: `#${sc.n} 场景正文`, dirty: true, saveId: 'swInBodySave', cancelId: 'swInCancel' })}
            ${U.fText('text', '场景正文', sc.text || D.sent.slice(0, 3).join('\\n\\n'), { rows: 8, tall: true })}
          </div>` : `<p class="serif" style="margin:0;white-space:pre-wrap;line-height:1.9">${U.esc(sc.text || '尚无正文。')}</p>`}
        </section>

        <section class="sw-child">
          <div class="sw-child__h"><b class="serif">场景摘要与交接</b>
            <div style="display:flex;gap:6px">
              ${sc.sum !== 'confirmed' ? '<button class="btn sm seal" type="button" id="swConfirmSum">确认摘要（落印）</button>' : '<span class="seal">摘要正史</span>'}
              ${sc.hand !== 'confirmed' ? '<button class="btn sm seal" type="button" id="swConfirmHand">确认交接（落印）</button>' : '<span class="seal">交接正史</span>'}
            </div>
          </div>
          <p class="small muted" style="margin:0">摘要确认与交接确认独立于正文激活；仅已确认项会进入后续章节的可靠上下文。</p>
        </section>
      ` : '<div class="ro-empty"><b class="serif">未选择场景</b></div>'}
    </article>
  </div>`);
};

SW.rerender = () => {
  $('#view-scenes').innerHTML = V.scenes();
  const f = $('#swInMetaForm, #swInPlanForm, #swInBodyForm'); if (f) U.bindCounters(f);
};
A.enter_scenes = () => { SW.inlineEdit = null; SW.rerender(); };

document.addEventListener('change', (e) => { if (e.target.id === 'swChSel') { SW.chapterId = e.target.value; SW.inlineEdit = null; SW.rerender(); } });
document.addEventListener('click', (e) => {
  if (!e.target.closest('#view-scenes')) return;
  if (e.target.id === 'swToStudio') { PR.stage = 'scenes'; PR.beat = 2; go('prep'); return; }
  const row = e.target.closest('[data-sw-id]'); if (row) { SW.selId = row.dataset.swId; SW.inlineEdit = null; SW.rerender(); return; }
  if (e.target.id === 'swAdd' || e.target.id === 'swAddEmpty') { SW.openDialog(null); return; }
  const sc = D.scenes.find((s) => s.id === SW.selId);
  if (!sc) return;
  if (e.target.id === 'swInEditMeta') { SW.inlineEdit = SW.inlineEdit === 'meta' ? null : 'meta'; SW.rerender(); return; }
  if (e.target.id === 'swInEditPlan') { SW.inlineEdit = SW.inlineEdit === 'plan' ? null : 'plan'; SW.rerender(); return; }
  if (e.target.id === 'swInEditBody') { SW.inlineEdit = SW.inlineEdit === 'body' ? null : 'body'; SW.rerender(); return; }
  if (e.target.id === 'swInCancel') { SW.inlineEdit = null; SW.rerender(); return; }
  if (e.target.id === 'swInMetaSave') {
    const v = U.readForm($('#swInMetaForm'));
    if (!v.title?.trim()) { toast('请填写场景标题'); return; }
    Object.assign(sc, v); SW.inlineEdit = null; toast('场景基础项已原地保存'); SW.rerender(); return;
  }
  if (e.target.id === 'swInPlanSave') {
    Object.assign(sc.planF ||= {}, U.readForm($('#swInPlanForm'))); sc.plan = true;
    SW.inlineEdit = null; toast('场景计划已原地保存'); SW.rerender(); return;
  }
  if (e.target.id === 'swInBodySave') {
    const v = U.readForm($('#swInBodyForm'));
    sc.text = v.text; sc.words = U.len(v.text); sc.body = sc.words > 0;
    SW.inlineEdit = null; toast('已保存为新的场景正文版本'); SW.rerender(); return;
  }
  if (e.target.id === 'swConfirmSum') { sc.sum = 'confirmed'; toast('场景摘要已落印确认'); SW.rerender(); return; }
  if (e.target.id === 'swConfirmHand') { sc.hand = 'confirmed'; toast('场景交接已落印确认'); SW.rerender(); return; }
  if (e.target.id === 'swJumpCh') { CH.sel = 3; CH.scene = sc.n; CH.tab = 'flow'; CH.sceneTab = 'version'; go('chapter'); return; }
  if (e.target.id === 'swDel') {
    U.confirmDanger('确认删除这个场景？', `场景「#${sc.n} ${sc.title}」将从当前章节列表移除。`, () => {
      const idx = D.scenes.indexOf(sc); if (idx >= 0) D.scenes.splice(idx, 1);
      SW.selId = null; SW.inlineEdit = null; toast('已删除场景'); SW.rerender();
    });
  }
});
