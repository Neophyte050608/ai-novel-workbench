/* 共用居中弹窗（EditorDialog）、未保存保护、破坏性确认、纸墨表单构建器与流式生成面板 */
(() => {
  const mask = document.createElement('div');
  mask.className = 'ed-mask';
  mask.id = 'edMask';
  mask.setAttribute('role', 'dialog');
  mask.setAttribute('aria-modal', 'true');
  document.body.appendChild(mask);

  let state = { open: false, dirty: false, guardShown: false, onClose: null };

  function closeNow() {
    mask.classList.remove('open');
    state.open = false;
    state.dirty = false;
    state.guardShown = false;
    const cb = state.onClose;
    state.onClose = null;
    cb?.();
  }

  function requestClose() {
    if (!state.open) return;
    if (state.dirty && !state.guardShown) {
      state.guardShown = true;
      const g = $('.ed-guard', mask);
      if (g) g.hidden = false;
      return;
    }
    closeNow();
  }

  U.dialog = ({ title, subtitle = '', size = 'standard', spiritEdge = false, body = '', footer = '', onBind, onClose }) => {
    state = { open: true, dirty: false, guardShown: false, onClose: onClose || null };
    mask.innerHTML = `
      <div class="ed-modal ed-modal--${size} ${spiritEdge ? 'ed-modal--spirit' : ''}">
        <header class="ed-head">
          <div class="ed-head__copy">
            <div style="display:flex;align-items:center;gap:8px">
              <h3 class="serif">${title}</h3>
              <span class="ed-dirty" id="edDirtyBadge" hidden>未保存改动</span>
            </div>
            ${subtitle ? `<p class="small muted">${subtitle}</p>` : ''}
          </div>
          <button class="btn ghost sm" type="button" data-ed-close>关闭</button>
        </header>
        <div class="ed-body" id="edBody">${body}</div>
        <div class="ed-guard" hidden>
          <b>当前有未保存改动</b>
          <span>关闭后刚才填写的内容不会写入档案，确认放弃吗？</span>
          <span class="grow"></span>
          <button class="btn sm" type="button" data-ed-stay>继续编辑</button>
          <button class="btn sm seal" type="button" data-ed-discard>放弃并关闭</button>
        </div>
        ${footer ? `<footer class="ed-foot" id="edFoot">${footer}</footer>` : ''}
      </div>`;
    mask.classList.add('open');
    const modal = $('.ed-modal', mask);
    modal.addEventListener('input', () => U.dialog.markDirty());
    modal.addEventListener('change', () => U.dialog.markDirty());
    onBind?.(modal);
  };

  U.dialog.markDirty = () => {
    if (!state.open || state.dirty) return;
    state.dirty = true;
    const b = $('#edDirtyBadge');
    if (b) b.hidden = false;
  };
  U.dialog.resetDirty = () => {
    state.dirty = false;
    state.guardShown = false;
    const b = $('#edDirtyBadge');
    if (b) b.hidden = true;
    const g = $('.ed-guard', mask);
    if (g) g.hidden = true;
  };
  U.dialog.close = closeNow;
  U.dialog.requestClose = requestClose;

  mask.addEventListener('click', (e) => {
    if (e.target.closest('[data-ed-close]')) requestClose();
    if (e.target.closest('[data-ed-stay]')) { state.guardShown = false; $('.ed-guard', mask).hidden = true; }
    if (e.target.closest('[data-ed-discard]')) closeNow();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) requestClose(); });

  /* 破坏性操作确认（朱砂确认） */
  U.confirmDanger = (title, desc, onConfirm) => {
    U.dialog({
      title,
      subtitle: '破坏性操作确认',
      size: 'standard',
      body: `<div class="wd-callout"><b>请再次确认</b><p class="small" style="margin:4px 0 0">${U.esc(desc)}</p></div>`,
      footer: `<span class="grow"></span><button class="btn" type="button" data-ed-close>取消</button><button class="btn seal" type="button" id="edDangerGo">确认执行</button>`,
      onBind: (m) => { $('#edDangerGo', m).onclick = () => { closeNow(); onConfirm(); }; },
    });
  };

  /* 纸墨表单字段构建器 */
  U.fInput = (name, label, value = '', opts = {}) => `<div class="f-field ${opts.span ? 'span' : ''}">
    <label class="${opts.req ? 'f-req' : ''}">${label}${opts.hint ? `<em>${opts.hint}</em>` : ''}</label>
    <input class="f-input" name="${name}" type="${opts.type || 'text'}" value="${U.esc(value)}" placeholder="${U.esc(opts.placeholder || '')}" ${opts.min != null ? `min="${opts.min}"` : ''} ${opts.max != null ? `max="${opts.max}"` : ''}>
  </div>`;

  U.fSelect = (name, label, value, options, opts = {}) => `<div class="f-field ${opts.span ? 'span' : ''}">
    <label class="${opts.req ? 'f-req' : ''}">${label}${opts.hint ? `<em>${opts.hint}</em>` : ''}</label>
    <select class="f-select" name="${name}">${options.map((o) => {
      const [v, l] = Array.isArray(o) ? o : [o, o];
      return `<option value="${U.esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${U.esc(l)}</option>`;
    }).join('')}</select>
  </div>`;

  U.fText = (name, label, value = '', opts = {}) => `<div class="f-field span">
    <label class="${opts.req ? 'f-req' : ''}">${label}<em data-cnt-for="${name}">${U.len(value).toLocaleString()} 字</em></label>
    <textarea class="f-textarea ${opts.tall ? 'tall' : ''}" name="${name}" rows="${opts.rows || 4}" placeholder="${U.esc(opts.placeholder || '落笔于此……')}">${U.esc(value)}</textarea>
  </div>`;

  U.fRange = (name, label, value = 5, max = 10) => `<div class="f-field">
    <label>${label}<em data-rv-for="${name}">${value} / ${max}</em></label>
    <div class="f-range"><input type="range" name="${name}" min="0" max="${max}" value="${value}"></div>
  </div>`;

  U.bindCounters = (root) => {
    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.tagName === 'TEXTAREA') {
        const c = root.querySelector(`[data-cnt-for="${el.name}"]`);
        if (c) c.textContent = `${U.len(el.value).toLocaleString()} 字`;
      }
      if (el.type === 'range') {
        const c = root.querySelector(`[data-rv-for="${el.name}"]`);
        if (c) c.textContent = `${el.value} / ${el.max}`;
      }
    });
  };

  U.readForm = (root) => {
    const out = {};
    root.querySelectorAll('[name]').forEach((el) => {
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else if (el.type === 'number' || el.type === 'range') out[el.name] = el.value === '' ? null : Number(el.value);
      else out[el.name] = el.value;
    });
    return out;
  };

  /* ---------- 共用流式生成展示（严格遵循 generation-display-paper-ink-2026-12-05.md） ---------- */
  const PHASES = [['preparing', '准备资料'], ['writing', '构思生成'], ['saving', '校验保存'], ['review', '待审阅']];
  U.genView = ({ title, status, phase, elapsed = 0, sources = [], sourceDesc = '', fields = [], stopping = false, onStopId = 'genStop', onReturnId = 'genReturn', returnLabel = '返回构思' }) => {
    const terminal = ['succeeded', 'failed', 'canceled'].includes(status);
    const failed = status === 'failed';
    const mood = terminal ? (failed ? 'alert' : 'idle') : 'writing';
    const labelMap = {
      pending: '正在准备资料', running: '正在构思与落笔', saving: '正在校验并保存',
      succeeded: '生成完成 · 待审阅', failed: '生成失败', canceled: '已停止生成',
    };
    const descMap = {
      pending: '正在整理本次参考资料，不伪造进度百分比。',
      running: '文字随生成逐步展开，完成后由你审阅与采用。',
      saving: '正在检查结构与必填字段，保存为待审建议。',
      succeeded: '建议已保存，审阅后再决定采用或丢弃，不自动写入正史。',
      failed: '已收到的文字保留在下方，尚不能采用。',
      canceled: '已收到的文字保留为未完成预览，可随时重新构思。',
    };
    const pIdx = PHASES.findIndex(([k]) => k === phase);
    const totalChars = fields.reduce((t, f) => t + U.len(f.text), 0);
    return `<div class="gen-box ${terminal ? 'terminal' : ''} ${failed ? 'failed' : ''}">
      <div class="gen-top">
        <div class="spirit-ava" data-mood="${mood}"><img src="${U.img('avatar')}" alt=""></div>
        <div class="grow">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <b class="serif" style="font-size:15px">${U.esc(title)} · ${labelMap[status] || status}</b>
            <span class="small muted">已用时 ${elapsed} 秒 · 已收到 ${fields.filter((f) => f.text).length} 项 / ${totalChars.toLocaleString()} 字</span>
          </div>
          <div class="small muted">${descMap[status] || ''}</div>
        </div>
        ${!terminal ? `<button class="btn sm seal" type="button" id="${onStopId}" ${stopping ? 'disabled' : ''}>${stopping ? '正在停止…' : '停止生成'}</button>`
          : `<button class="btn sm" type="button" id="${onReturnId}">${U.esc(returnLabel)}</button>`}
      </div>
      <div class="gen-phases">${PHASES.map(([k, l], i) => `<div class="gen-step ${i < pIdx ? 'done' : i === pIdx ? 'now' : ''}"><i></i>${l}</div>`).join('')}</div>
      ${sources.length ? `<details class="gen-sources"><summary>本次参考资料（${sources.length} 项）${sourceDesc ? ` · ${U.esc(sourceDesc)}` : ''}</summary>
        <div class="gen-src-list">${sources.map((s) => `<div class="gen-src-item"><div><b>${U.esc(s.name)}</b> <span class="tag">${U.esc(s.kind)}</span></div>${s.note ? `<div class="muted" style="margin-top:2px">${U.esc(s.note)}</div>` : ''}</div>`).join('')}</div>
      </details>` : ''}
      ${fields.length ? `<div class="gen-stream">${fields.map((f, i) => `<div class="gen-stream__f"><span>${U.esc(f.label)}</span><p class="serif">${U.esc(f.text)}${!terminal && status === 'running' && i === fields.length - 1 ? '<i class="gen-cursor"></i>' : ''}</p></div>`).join('')}</div>` : ''}
    </div>`;
  };
})();
