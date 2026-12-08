/* 卷章规划：三栏纸页 + 右栏章节计划原地单字段/整页执笔态 + 分卷/新增/删除用居中轻弹窗 + 联动书灵推演台 */
const PL = { volId: 'v1', planId: 'pl3', includeArchived: false, fullEdit: false, dirty: false, guardExit: false, editingKey: null, aiSuggest: null };
const PL_STATUS = { planned: '规划中', confirmed: '已确认', archived: '已归档' };
const PL_FIELDS = [['goal', '本章目标'], ['outline', '章节大纲'], ['conflict', '核心冲突'], ['constraints', '写作约束 / 伏笔提醒']];

PL.filteredPlans = () => D.chapterPlans.filter((p) => {
  const volOk = PL.volId === '__none__' ? !p.volumeId : p.volumeId === PL.volId;
  return volOk && (PL.includeArchived || p.status !== 'archived');
}).sort((a, b) => a.orderIndex - b.orderIndex);

PL.openVolumeDialog = (vol) => {
  const isEdit = Boolean(vol);
  U.dialog({
    title: isEdit ? `编辑分卷 · ${vol.title}` : '新增分卷 / 故事单元',
    subtitle: '居中轻弹窗 · 离开未保存时自动提醒',
    size: 'standard',
    body: `<div class="f-grid" id="plVolForm">
      ${U.fInput('title', '分卷标题', vol?.title || '', { req: true, placeholder: '例如：卷五 · 归潮', span: true })}
      ${U.fInput('orderIndex', '分卷序号', vol?.orderIndex ?? D.volumes.length + 1, { type: 'number', min: 1 })}
      ${U.fSelect('status', '分卷状态', vol?.status || 'planned', [['planned', '规划中'], ['confirmed', '已确认'], ['archived', '已归档']])}
      ${U.fText('goal', '分卷目标', vol?.goal || '', { rows: 3 })}
      ${U.fText('summary', '卷纲简介', vol?.summary || '', { rows: 4 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="plVolSave">保存分卷</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#plVolSave', m).onclick = () => {
        const v = U.readForm($('#plVolForm', m));
        if (!v.title.trim()) { toast('请填写分卷标题'); return; }
        if (isEdit) Object.assign(vol, v);
        else { const nv = { id: `v${D.volumes.length + 1}`, from: 97, to: 110, ...v }; D.volumes.push(nv); PL.volId = nv.id; }
        U.dialog.close(); toast(isEdit ? '已保存分卷' : '已新增分卷'); PL.rerender();
      };
    },
  });
};

PL.openCreatePlanDialog = () => {
  const volOpts = [['', '未分卷计划'], ...D.volumes.map((v) => [v.id, v.title])];
  U.dialog({
    title: '新增章节计划',
    subtitle: '新建计划用居中轻弹窗；已有计划直接在右栏纸页原地编辑',
    size: 'standard',
    body: `<div class="f-stack" id="plCreateForm">
      <div class="f-grid f-grid--3">
        ${U.fInput('title', '计划标题', '', { req: true, placeholder: '例如：第 32 章 · 雾散之前', span: true })}
        ${U.fSelect('volumeId', '所属分卷', PL.volId === '__none__' ? '' : PL.volId, volOpts)}
        ${U.fInput('orderIndex', '计划序号', PL.filteredPlans().length + 1, { type: 'number', min: 1 })}
        ${U.fInput('estimatedWords', '预计字数', 3200, { type: 'number', min: 500 })}
      </div>
      ${U.fText('goal', '本章目标', '', { rows: 2 })}
      ${U.fText('outline', '章节大纲', '', { rows: 3 })}
    </div>`,
    footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn ink" type="button" id="plCreateSave">创建章节计划</button>`,
    onBind: (m) => {
      U.bindCounters(m);
      $('#plCreateSave', m).onclick = () => {
        const v = U.readForm($('#plCreateForm', m));
        if (!v.title.trim()) { toast('请填写计划标题'); return; }
        v.volumeId = v.volumeId || null;
        const np = { id: `pl_${Date.now()}`, status: 'planned', linkedChapterId: null, conflict: '', constraints: '', ...v };
        D.chapterPlans.push(np); PL.planId = np.id; PL.volId = np.volumeId || '__none__'; PL.fullEdit = false;
        U.dialog.close(); toast('已新增章节计划'); PL.rerender();
      };
    },
  });
};

V.planning = () => {
  const list = PL.filteredPlans();
  const sel = list.find((p) => p.id === PL.planId) || list[0];
  if (sel) PL.planId = sel.id;
  const vol = D.volumes.find((v) => v.id === PL.volId);
  const volOpts = [['', '未分卷计划'], ...D.volumes.map((v) => [v.id, v.title])];
  const roOpts = { idPrefix: 'pl', editingKey: PL.editingKey, aiSuggest: PL.aiSuggest };

  return V.shell('planning', `
  ${V.moduleHead('执笔创作', '卷章规划', '把故事铺成分卷与章节计划，原地修订大纲与约束，再一键创建为正式章节。',
    `<label class="small" style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" id="plArch" ${PL.includeArchived ? 'checked' : ''}> 显示归档计划</label><button class="btn light" type="button" data-bs-l2="planning-volumes">请书灵排卷 / 拆章</button><button class="btn ink" type="button" id="plAddPlan">新增章节计划</button>`,
    'v7 入口收敛：单次排卷拆章由唯一主按钮或案头书灵打开 L2 880px 灵案中幅框；单字段补写走 L1 原位；全卷批量批阅可从灵案或左侧进入 L3 推演台宽屏。')}
  <div class="pl-grid">
    <aside class="paper pl-col">
      <div class="pl-col__h"><b class="serif">分卷 / 故事单元</b><button class="btn sm" type="button" id="plAddVol">新增</button></div>
      <button type="button" class="pl-vol ${PL.volId === '__none__' ? 'on' : ''}" data-pl-vol="__none__">
        <b class="serif">未分卷计划</b>
        <span class="small muted">${D.chapterPlans.filter((p) => !p.volumeId && (PL.includeArchived || p.status !== 'archived')).length} 份 · 尚未归属故事单元</span>
      </button>
      ${D.volumes.map((v) => {
        const cnt = D.chapterPlans.filter((p) => p.volumeId === v.id && (PL.includeArchived || p.status !== 'archived')).length;
        return `<div style="display:grid;grid-template-columns:1fr auto;gap:4px;align-items:start">
          <button type="button" class="pl-vol ${PL.volId === v.id ? 'on' : ''}" data-pl-vol="${v.id}">
            <b class="serif">${U.esc(v.title)}</b>
            <div style="display:flex;gap:6px;align-items:center;margin-top:2px"><span class="tag">#${v.orderIndex}</span>${U.canon(v.status === 'confirmed' ? 'confirmed' : 'draft', true)}<span class="small muted">${cnt} 份</span></div>
          </button>
          <button class="btn ghost sm" type="button" data-pl-edit-vol="${v.id}" title="编辑分卷">编</button>
        </div>`;
      }).join('')}
    </aside>

    <section class="paper pl-col">
      <div class="pl-col__h"><b class="serif">${vol ? U.esc(vol.title) : '未分卷计划'}</b><span class="small muted">${list.length} 份</span></div>
      ${vol?.summary ? `<p class="small muted" style="margin:0;padding-bottom:8px;border-bottom:1px solid var(--line)">${U.esc(vol.summary)}</p>` : ''}
      ${list.length ? list.map((p) => `<button type="button" class="pl-item ${sel?.id === p.id ? 'on' : ''} ${p.status === 'archived' ? 'archived' : ''}" data-pl-id="${p.id}">
        <div style="display:flex;align-items:center;gap:6px"><span class="tag">#${p.orderIndex}</span><b class="serif grow" style="font-size:14px">${U.esc(p.title)}</b>${U.canon(p.status === 'confirmed' ? 'confirmed' : p.status === 'archived' ? 'archived' : 'draft')}</div>
        <span class="small muted">${U.esc((p.goal || '未填写本章目标').slice(0, 42))}${(p.goal || '').length > 42 ? '…' : ''}</span>
        <div style="display:flex;gap:6px;margin-top:2px">${p.linkedChapterId ? '<span class="tag gold">已创建正式章</span>' : '<span class="tag wet">未开章</span>'}<span class="small muted">约 ${(p.estimatedWords || 0).toLocaleString()} 字</span></div>
      </button>`).join('') : '<div class="ro-empty"><b class="serif">该分卷暂无计划</b><button class="btn sm ink" type="button" id="plAddPlanEmpty">新增章节计划</button></div>'}
    </section>

    <article class="paper pl-det" id="plDet">
      ${sel ? (PL.fullEdit ? `
        ${U.inlineEditBar({ title: `章节计划 · ${sel.title}`, dirty: PL.dirty, saveId: 'plFullSave', cancelId: 'plFullCancel' })}
        <div class="in-guard-inline" id="plGuard" style="margin-bottom:12px" ${PL.guardExit ? '' : 'hidden'}><b>有未保存改动</b><span>放弃并退出执笔态？</span><span class="grow"></span><button class="btn sm" type="button" id="plGuardStay">继续执笔</button><button class="btn sm seal" type="button" id="plGuardDrop">放弃退出</button></div>
        <form class="f-stack" id="plFullForm">
          <div class="f-grid f-grid--3">
            ${U.fInput('title', '计划标题', sel.title, { req: true, span: true })}
            ${U.fSelect('volumeId', '所属分卷', sel.volumeId || '', volOpts)}
            ${U.fInput('orderIndex', '计划序号', sel.orderIndex, { type: 'number', min: 1 })}
            ${U.fSelect('status', '计划状态', sel.status, [['planned', '规划中'], ['confirmed', '已确认'], ['archived', '已归档']])}
            ${U.fInput('estimatedWords', '预计字数', sel.estimatedWords ?? 3200, { type: 'number', min: 500 })}
          </div>
          <div class="f-grid">
            ${U.fText('goal', '本章目标', sel.goal || '', { rows: 2 })}
            ${U.fText('outline', '章节大纲', sel.outline || '', { rows: 4 })}
            ${U.fText('conflict', '核心冲突', sel.conflict || '', { rows: 3 })}
            ${U.fText('constraints', '写作约束 / 伏笔提醒', sel.constraints || '', { rows: 3 })}
          </div>
        </form>
      ` : `
        <div class="det-h">
          <div class="grow">
            <div class="kicker">章节计划 #${sel.orderIndex}</div>
            <h2>${U.esc(sel.title)}</h2>
            <div class="small muted">${vol ? U.esc(vol.title) : '未分卷'} · 预计 ${(sel.estimatedWords || 0).toLocaleString()} 字 · ${PL_STATUS[sel.status]}</div>
          </div>
          ${U.canon(sel.status === 'confirmed' ? 'confirmed' : sel.status === 'archived' ? 'archived' : 'draft', true)}
          <button class="btn sm" type="button" id="plEnterEdit">整页执笔态</button>
          <button class="btn sm ghost" type="button" id="plDelPlan">删除</button>
        </div>
        <div class="row-actions" style="margin-top:0">
          ${sel.status === 'planned' ? '<button class="btn sm seal" type="button" id="plConfirm">确认计划（落印）</button>' : ''}
          ${sel.linkedChapterId
            ? `<button class="btn sm ink" type="button" id="plOpenCh">进入对应正式章节</button>`
            : `<button class="btn sm ink" type="button" id="plPromote">从计划创建正式章节</button>`}
          ${sel.status !== 'archived' ? '<button class="btn sm ghost" type="button" id="plArchive">归档计划</button>' : '<button class="btn sm" type="button" id="plRestore">恢复为规划中</button>'}
        </div>
        ${PL_FIELDS.map(([k, l]) => U.reading(k, l, sel[k], roOpts)).join('')}
      `) : '<div class="ro-empty"><b class="serif">未选择章节计划</b><span class="small muted">从中间栏选择一份计划，或新增章节计划。</span></div>'}
    </article>
  </div>`);
};

PL.rerender = () => {
  $('#view-planning').innerHTML = V.planning();
  const f = $('#plFullForm'); if (f) U.bindCounters(f);
};
A.enter_planning = () => { PL.fullEdit = false; PL.editingKey = null; PL.aiSuggest = null; PL.rerender(); };

document.addEventListener('input', (e) => {
  if (!e.target.closest('#view-planning')) return;
  if (e.target.closest('#plFullForm') && !PL.dirty) { PL.dirty = true; $('#plDet .in-bar')?.classList.add('is-dirty'); }
  if (e.target.dataset.inInput) {
    const cnt = $(`#plDet [data-cnt-for="in_${e.target.dataset.inInput}"]`);
    if (cnt) cnt.textContent = `${U.len(e.target.value).toLocaleString()} 字`;
  }
});
document.addEventListener('change', (e) => { if (e.target.id === 'plArch') { PL.includeArchived = e.target.checked; PL.rerender(); } });
document.addEventListener('dblclick', (e) => {
  const dbl = e.target.closest('#plDet [data-in-dbl]');
  if (dbl && !PL.fullEdit) { PL.editingKey = dbl.dataset.inDbl; PL.rerender(); $(`#plDet [data-in-input="${PL.editingKey}"]`)?.focus(); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#view-planning')) return;
  if (e.target.id === 'plToStudio') { PR.stage = 'planning'; PR.beat = 3; go('prep'); return; }
  const v = e.target.closest('[data-pl-vol]'); if (v) { PL.volId = v.dataset.plVol; PL.fullEdit = false; PL.editingKey = null; PL.aiSuggest = null; PL.rerender(); return; }
  const ev = e.target.closest('[data-pl-edit-vol]'); if (ev) { PL.openVolumeDialog(D.volumes.find((x) => x.id === ev.dataset.plEditVol)); return; }
  const pi = e.target.closest('[data-pl-id]'); if (pi) { PL.planId = pi.dataset.plId; PL.fullEdit = false; PL.dirty = false; PL.editingKey = null; PL.aiSuggest = null; PL.rerender(); return; }
  if (e.target.id === 'plAddVol') { PL.openVolumeDialog(null); return; }
  if (e.target.id === 'plAddPlan' || e.target.id === 'plAddPlanEmpty') { PL.openCreatePlanDialog(); return; }
  const cur = D.chapterPlans.find((p) => p.id === PL.planId);
  if (!cur) return;

  const ie = e.target.closest('[data-in-edit]');
  if (ie) { PL.editingKey = ie.dataset.inEdit; PL.rerender(); $(`#plDet [data-in-input="${PL.editingKey}"]`)?.focus(); return; }
  if (e.target.closest('[data-in-cancel]')) { PL.editingKey = null; PL.rerender(); return; }
  const isv = e.target.closest('[data-in-save]');
  if (isv) {
    const k = isv.dataset.inSave, el = $(`#plDet [data-in-input="${k}"]`);
    if (el) cur[k] = el.value;
    PL.editingKey = null; PL.rerender();
    const row = $(`#plDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast('已原地落墨保存'); return;
  }
  const ia = e.target.closest('[data-in-ai]');
  if (ia) {
    const k = ia.dataset.inAi, lb = PL_FIELDS.find(([x]) => x === k)?.[1] || k;
    PL.editingKey = null; PL.aiSuggest = { key: k, loading: true, text: '' }; PL.rerender();
    await wait(460);
    PL.aiSuggest = { key: k, loading: false, text: U.aiDraftForField(lb, cur[k], cur.title) };
    PL.rerender(); return;
  }
  const iap = e.target.closest('[data-in-ai-apply]');
  if (iap) {
    const k = iap.dataset.inAiApply, el = $(`#plDet [data-in-ai-text="${k}"]`);
    if (el) cur[k] = el.value;
    PL.aiSuggest = null; PL.rerender();
    const row = $(`#plDet [data-field="${k}"]`); if (row) replay(row, 'just-inked');
    toast('已落墨采用灵稿'); return;
  }
  if (e.target.closest('[data-in-ai-discard]')) { PL.aiSuggest = null; PL.rerender(); return; }

  if (e.target.id === 'plEnterEdit') { PL.fullEdit = true; PL.dirty = false; PL.guardExit = false; PL.editingKey = null; PL.aiSuggest = null; PL.rerender(); return; }
  if (e.target.id === 'plFullSave') {
    const fv = U.readForm($('#plFullForm'));
    if (!fv.title.trim()) { toast('请填写计划标题'); return; }
    fv.volumeId = fv.volumeId || null;
    Object.assign(cur, fv); PL.volId = cur.volumeId || '__none__';
    PL.fullEdit = false; PL.dirty = false; PL.guardExit = false;
    toast('章节计划已原地保存'); PL.rerender(); return;
  }
  if (e.target.id === 'plFullCancel') {
    if (PL.dirty) { PL.guardExit = true; const g = $('#plGuard'); if (g) g.hidden = false; return; }
    PL.fullEdit = false; PL.rerender(); return;
  }
  if (e.target.id === 'plGuardStay') { PL.guardExit = false; const g = $('#plGuard'); if (g) g.hidden = true; return; }
  if (e.target.id === 'plGuardDrop') { PL.fullEdit = false; PL.dirty = false; PL.guardExit = false; PL.rerender(); return; }

  if (e.target.id === 'plConfirm') {
    cur.status = 'confirmed'; PL.rerender();
    const s = $('#plDet .cmark--seal'); if (s) stampOn(s);
    toast('计划已落印确认'); return;
  }
  if (e.target.id === 'plArchive') { cur.status = 'archived'; toast('已归档该计划'); PL.rerender(); return; }
  if (e.target.id === 'plRestore') { cur.status = 'planned'; toast('已恢复为规划中'); PL.rerender(); return; }
  if (e.target.id === 'plPromote') {
    const n = D.chapters.length + 1;
    const ch = { n, id: `ch${n}`, volumeId: cur.volumeId || D.volumes[0].id, title: cur.title.replace(/^第\s*\d+\s*章\s*·\s*/, ''), status: 'draft', sceneCount: 0, body: 0, sum: 0, hand: 0, hasCurrent: false, goal: cur.goal, outline: cur.outline, blocked: false, pendingDrafts: 0, words: 0 };
    D.chapters.push(ch); cur.linkedChapterId = ch.id; cur.status = 'confirmed';
    CH.sel = n; CH.vol[ch.volumeId] = true;
    toast(`已创建第 ${n} 章《${ch.title}》，前往章节执笔`);
    go('chapter'); return;
  }
  if (e.target.id === 'plOpenCh') {
    const ch = D.chapters.find((c) => c.id === cur.linkedChapterId);
    if (ch) { CH.sel = ch.n; CH.vol[ch.volumeId] = true; }
    go('chapter'); return;
  }
  if (e.target.id === 'plDelPlan') {
    U.confirmDanger('确认删除这份章节计划？', `「${cur.title}」将从规划列表中移除；已创建的正式章节不受影响。`, () => {
      const idx = D.chapterPlans.indexOf(cur); if (idx >= 0) D.chapterPlans.splice(idx, 1);
      PL.planId = null; PL.fullEdit = false; toast('已删除章节计划'); PL.rerender();
    });
  }
});
