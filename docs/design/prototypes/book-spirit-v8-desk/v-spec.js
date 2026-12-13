/* ==========================================================================
   视觉语言与 v8.2 架构规范视图（#spec · 完整恢复 v7.2 书灵立绘主视觉 + 材质=状态六卡 + 动效实验室）
   ========================================================================== */
window.V_SPEC = (() => {
  function render() {
    const swatches = [
      ['宣纸底 Canvas', 'var(--canvas)', '#f3eee5 / #191816', '全局桌面留白，单主滚动轴'],
      ['稿纸面 Paper', 'var(--paper)', '#fbf8f1 / #24211d', '正文与档案纸面，直接可写'],
      ['浓墨 Ink', 'var(--ink)', '#2b2a30 / #ece5d8', '作者原文与最终确认动作'],
      ['灵光 Light', 'var(--light)', '#7963b3 / #b6a2ee', '仅归 AI 待审灵稿与书灵活动'],
      ['朱印 Seal', 'var(--seal)', '#b5473a / #e27c6c', '已落印正史、铁律与冲突告警'],
      ['金线 Gold', 'var(--gold)', '#a58449 / #d4b170', '因果连线、L1 交接缝与伏笔弧'],
    ];

    const materials = [
      ['mat-card', '草稿 · 湿墨未印', '稿纸淡墨底、无朱印。表示作者手写草稿或已采纳但尚未落印为正史的候选版本。'],
      ['mat-card is-ghost', 'AI 候选 · 紫蓝灵光', '虚线紫蓝边框 + 淡紫纸光。一切由书灵生成的文本、戏牌、设定提案严格归此材质，绝不冒充作者墨迹。'],
      ['mat-card is-canon', '正史 / 铁律 · 朱砂落印', '左侧朱砂条 + 方印。代表已确认正史、作者 pinned 铁律或秘密防泄密红线，AI 严禁静默覆盖。'],
      ['mat-card is-gold', '因果与交接 · 金线牵引', '金线左饰与 SVG 弧线。用于沙盘因果、场景 L1 交接缝、人物跨章状态轴与伏笔弧。'],
      ['mat-card is-stale', '过期联动 · 微琥珀提醒', 'Track B 摘要/交接过期或旧章回改提示，温和告知但不弹窗打断执笔。'],
      ['mat-card', '已收束 / 封存 · 墨淡静置', '降低对比度、挂青玉「已收束」签，留档可查但自动退出写作上下文切片。'],
    ];

    return `<div class="realm-page">
      <section class="lang-hero">
        <div class="lang-hero__portrait">
          <img id="specPortraitImg" src="${U.resolvePortraitUrl()}" alt="书灵立绘">
        </div>
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <span class="proto-pill">纸上有灵 · 案头长卷 v8.2</span>
            <span class="tag light">完整忠实恢复 v7.2 纸墨形制 + 百人/多地点/96章大规模精修</span>
          </div>
          <h1 class="serif" style="font-size:28px;margin-bottom:8px">纸为底，墨为作者，紫蓝灵光专归书灵，朱印为正史铁律，金线牵因果交接。</h1>
          <p class="small" style="color:var(--ink-2);line-height:1.8;margin:0 0 14px">
            v8.2 在 4 空间结构下<strong>逐像素还原 v7.2 纸墨体系的器物形制与阅读韵律</strong>（人物名帖与4档折叠、递归地点舆图树、竖排朱砂方印、律令双底线代价卡、古法圆孔器物签、同心椭圆关系脉络、摊开双叶记忆册与非重叠水平泳道伏笔图、三栏金脊编年轴），并专为 <b>108 人物 / 42 地点 / 96 章</b> 长篇规模重做了沙盘锚点检索、真实卡间动态 SVG 金线与零截断目录。
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn sm ink" id="specBackDesk">回到执笔长卷 →</button>
            <button type="button" class="btn sm light-soft" id="specOpenSpirit">✦ 立即呼出 860px 宽幅书灵长案 (Alt+S)</button>
          </div>
        </div>
      </section>

      <section class="paper" style="padding:20px 24px;margin-bottom:16px">
        <h3 class="serif" style="margin-bottom:12px">一、色板与材质语义（支持右上角一键切换日/夜读验证对比度）</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;margin-bottom:18px">
          ${swatches.map(([name, cssVar, hex, desc]) => `<div style="border:1px solid var(--line);border-radius:6px;overflow:hidden;background:var(--paper)">
            <div style="height:48px;background:${cssVar};border-bottom:1px solid var(--line)"></div>
            <div style="padding:9px 11px">
              <div class="serif" style="font-weight:600;font-size:13.5px">${name}</div>
              <div class="mono xs muted">${hex}</div>
              <div class="xs" style="color:var(--ink-2);margin-top:3px">${desc}</div>
            </div>
          </div>`).join('')}
        </div>

        <h4 class="serif" style="margin:4px 0 10px;font-size:14.5px">材质 = 领域状态（6 态严格一一映射，绝不混用）</h4>
        <div class="mat-grid">
          ${materials.map(([cls, title, desc]) => `<div class="${cls}">
            <div class="serif" style="font-weight:600;font-size:13.5px;margin-bottom:4px">${title}</div>
            <div class="xs" style="color:var(--ink-2);line-height:1.6">${desc}</div>
          </div>`).join('')}
        </div>
      </section>

      <section class="paper" style="padding:20px 24px;margin-bottom:16px">
        <h3 class="serif" style="margin-bottom:12px">二、动效动词实验室（事件触发、一次播完；右上角可测减弱动效）</h3>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <button type="button" class="btn sm light-soft" data-motion-demo="settle">播放「落墨」settle</button>
          <button type="button" class="btn sm ghost" data-motion-demo="dissipate">播放「光散」dissipate</button>
          <button type="button" class="btn sm seal" data-motion-demo="stamp">播放「落印」stamp</button>
        </div>
        <div id="motionStage" class="ghost-ink-band" style="margin:0;display:flex;align-items:center;justify-content:space-between;gap:12px">
          <div class="serif" style="font-size:15.5px">「海雾漫过青石堤时，残章自行渗出了半行湿墨。」</div>
          <span class="seal-mark" id="motionSeal">朱印正史</span>
        </div>
      </section>

      <section class="paper" style="padding:20px 24px">
        <h3 class="serif" style="margin-bottom:12px">三、v8.1 架构与体验清单（100% 对齐 Schema + Track A/B/C + M3 MEM-5.1）</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;font-size:13px;line-height:1.7">
          <div style="padding:12px;border:1px solid var(--line);border-radius:6px">
            <b class="serif">1. 13 菜单 → 4 创作空间 + 全套纸墨形制</b>
            <p class="small muted" style="margin:4px 0 0">收拢导航入口的同时完整保留名帖/舆图/印信/律令/谱牒/器物签、SVG 金线沙盘与跨章伏笔弧。</p>
          </div>
          <div style="padding:12px;border:1px solid var(--line);border-radius:6px">
            <b class="serif">2. 860px 宽幅书灵指挥长案 + 拖拽施墨</b>
            <p class="small muted" style="margin:4px 0 0">告别 286px 窄框：底部悬浮 860px 宣纸长案（无黑遮罩），含 4 意图宽卡、多行输入框、M3 上下文芯片与全书灵稿匣；支持拖头像落到任意卡片施墨。</p>
          </div>
          <div style="padding:12px;border:1px solid var(--line);border-radius:6px">
            <b class="serif">3. 整章连续长卷 + 零弹卡片直改</b>
            <p class="small muted" style="margin:4px 0 0">左目录折叠已采用显式 grid-area 彻底修复；戏牌与金线交接缝原位折叠，支持一键切「单场专注」。</p>
          </div>
        </div>
      </section>
    </div>`;
  }

  function bind(root) {
    const pImg = U.$('#specPortraitImg', root);
    if (pImg) U.bindPortraitFallback(pImg);
    U.$('#specBackDesk', root)?.addEventListener('click', () => window.V8_APP.go('manuscript'));
    U.$('#specOpenSpirit', root)?.addEventListener('click', () => window.V_SPIRIT_STAGE?.open());
    U.$$('[data-motion-demo]', root).forEach((b) => b.addEventListener('click', () => {
      const stage = U.$('#motionStage', root);
      const seal = U.$('#motionSeal', root);
      if (!stage) return;
      stage.classList.remove('anim-settle', 'anim-dissipate');
      seal?.classList.remove('anim-stamp');
      void stage.offsetWidth;
      const act = b.dataset.motionDemo;
      if (act === 'settle') stage.classList.add('anim-settle');
      if (act === 'dissipate') {
        stage.classList.add('anim-dissipate');
        setTimeout(() => stage.classList.remove('anim-dissipate'), 700);
      }
      if (act === 'stamp') seal?.classList.add('anim-stamp');
    }));
  }

  return { render, bind };
})();
