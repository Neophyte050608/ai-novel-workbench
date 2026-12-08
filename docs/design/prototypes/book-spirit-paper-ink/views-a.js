window.V = window.V || {};

V.lang = () => `
<div class="lang-hero paper">
  <div class="lang-hero__copy">
    <div class="kicker">DESIGN DIRECTION · 纸上有灵 · v7.2 案头空间化交互</div>
    <h1>纸是底，墨是你，光是她，<br>印是定论，金线是因果。</h1>
    <p class="muted">告别传统后台表单与右下角客服方框。v7.2 让 <b>Live2D 案头书灵</b> 真正走进宣纸空间干活：<b>① 推演台升级为 100% 宣纸沙盘桌</b>（SVG 因果金线铺牌、点牌原位展卷、底部悬浮递笺）；<b>② 书灵改为无框环身灵签 + 拖放指读</b>（把她拖到任意正文/字段/纸牌上松手即原地微修）；<b>③ 长文生成改用硫酸描图纸「灵光夹页」</b>，书灵不被黑遮罩压死，自动滑停纸角伴写。</p>
    <div class="lang-hero__tags"><span class="tag">宣纸 · 沙盘案头</span><span class="tag">墨 · 正史</span><span class="tag gold">金线 · 因果</span><span class="tag light">灵光 · 唯一书灵域</span><span class="seal">朱印</span></div>
  </div>
  <img class="lang-hero__art" src="${U.img('portrait')}" alt="">
</div>

<div class="section-title"><h2>v7.2 三大空间交互创新（直接点开或拖着右下角书灵实测）</h2><span class="muted small">不堆横幅 · 不套聊天框 · 不挤小弹窗 · 守住宣纸水墨与草稿优先底色</span></div>
<div class="v7-matrix">
  <article class="paper v7-tier is-l3">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span class="bs-tier-badge t-l3">创新一 · 宣纸推演沙盘</span><span class="v7-tier__w">100% 整屏展案</span></div>
    <h3 class="serif">因果金线铺牌 · 原位展卷</h3>
    <ul>
      <li>彻底砍掉左栏固定表单与多层横幅，只留<b>顶缘极简墨尺 + 宽阔沙盘桌 + 底部悬浮递笺条</b>。</li>
      <li>联动实体横向铺牌并用真实 <b>SVG 金线</b> 相连，悬停高亮关联因果；骨架草图与灵光排阵同桌演化。</li>
      <li>点任意牌原位展开 <b>780px 宣纸长卷</b> 细审改字与盖印落墨。</li>
    </ul>
    <div class="v7-tier__foot">
      <button class="btn sm ink" type="button" data-lang-demo="v7-l3">进入宣纸推演沙盘</button>
    </div>
  </article>
  <article class="paper v7-tier is-spirit">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span class="tag light">创新二 · 环身灵签 + 拖放指读</span><span class="v7-tier__w">Live2D 空间交互</span></div>
    <h3 class="serif">轻点展灵签 · 拖到哪看哪</h3>
    <ul>
      <li>干掉 380px 客服方盒：轻点书灵，身侧阶梯浮出 <b>3 枚无框宣纸短签</b> + 一句话墨线交代条。</li>
      <li><b>拖放指读（Drag-to-Act）</b>：直接把右下角书灵拖到章节正文、卷宗/人物空字段或沙盘纸牌上松手，纸块感应发光并就地触发原位微修！</li>
    </ul>
    <div class="v7-tier__foot">
      <button class="btn sm light" type="button" data-lang-demo="v7-slip">展开环身灵签</button>
      <button class="btn sm" type="button" data-lang-demo="v7-l1">去正文试拖放 / 划词</button>
    </div>
  </article>
  <article class="paper v7-tier is-l2">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span class="bs-tier-badge t-l2">创新三 · 灵光夹页伴写</span><span class="v7-tier__w">硫酸描图纸 · 980px</span></div>
    <h3 class="serif">书灵滑停纸角 · 85% 沉浸稿面</h3>
    <ul>
      <li>取代传统黑遮罩双栏弹窗：抽出半透明宽幅宣纸夹页，支持一键切换「<b>对照原文</b>」。</li>
      <li><b>Live2D 书灵不被遮罩盖死</b>，自动滑停到夹页右下角执笔伴写，落墨后微笑致意并自动归位。</li>
    </ul>
    <div class="v7-tier__foot">
      <button class="btn sm light" type="button" data-lang-demo="v7-l2">铺开灵光夹页体验</button>
      <button class="btn sm ghost" type="button" data-lang-demo="v7-whisper">演示灵签轻语</button>
    </div>
  </article>
</div>

<div class="section-title"><h2>色板 · 取自书灵本身</h2><span class="muted small">点右上角「夜读」看深色：暖墨黑底，灵光成为唯一冷光</span></div>
<div class="swatches">
  <div class="sw" style="--c:var(--canvas)"><b>宣纸</b><span>canvas · 袍</span></div>
  <div class="sw" style="--c:var(--paper)"><b>纸面</b><span>paper · 正文</span></div>
  <div class="sw dark" style="--c:var(--ink)"><b>墨</b><span>ink · 腰封</span></div>
  <div class="sw" style="--c:var(--gold)"><b>金缮</b><span>线 · 不写正文</span></div>
  <div class="sw" style="--c:var(--seal)"><b>朱砂</b><span>印 · 极少</span></div>
  <div class="sw" style="--c:linear-gradient(135deg,var(--light),var(--light-2))"><b>灵光</b><span>仅 AI / 书灵</span></div>
  <div class="sw" style="--c:var(--jade)"><b>青玉</b><span>仅系统状态</span></div>
</div>

<div class="section-title"><h2>六种材质 = 六种真实状态</h2><span class="muted small">与草稿优先流程一一对应，不为状态另造颜色</span></div>
<div class="materials">
  <div class="mat"><div class="light-card"><div class="serif">沈砚的目标：寻回天机之书</div><div class="small muted">AI 候选 · 尚未保存</div></div><b>灵光</b><span>GeneratedDraft.pending · AI 候选 · 选用的 candidate</span></div>
  <div class="mat"><div class="paper pad"><div class="serif">沈砚的目标：寻回天机之书</div><div class="small muted">正式记录</div></div><b>墨</b><span>已应用记录 · 文本版本</span></div>
  <div class="mat"><div class="paper pad wet"><div class="serif">沈砚在雾港城失去了师尊的线索</div><div class="small muted"><span class="lamp"><i></i>草稿</span></div></div><b>未干墨</b><span>CanonStatus.draft · 草稿摘要</span></div>
  <div class="mat"><div class="paper pad"><div class="serif">沈砚在雾港城失去了师尊的线索</div><span class="seal corner-seal">正史</span></div><b>朱印</b><span>CanonStatus.confirmed</span></div>
  <div class="mat"><div class="paper pad thread-demo"><span class="tag">第二场</span><svg viewBox="0 0 120 20"><path d="M2 10 C40 0,80 20,118 10" stroke="var(--gold)" fill="none" stroke-width="1.4"/></svg><span class="tag">第三场</span></div><b>金线</b><span>Relationship · SceneHandoff · 来源引用</span></div>
  <div class="mat"><div class="paper pad faded"><div class="serif">旧版本：沈砚初入天机阁</div><div class="small muted">已被取代</div></div><b>褪墨</b><span>archived · discarded · superseded</span></div>
</div>

<div class="section-title"><h2>编辑态与推演台规范 · 点开体验</h2><span class="muted small">已有纸页原地执笔（不遮挡目录）· 新建与图谱关系保留居中轻弹窗 · 纸墨四阶段流式生成</span></div>
<div class="lang-edit-grid">
  <div class="paper pad" style="display:flex;flex-direction:column;gap:12px">
    <div class="kicker">INLINE PAPER EDITING · 纸面原地执笔</div>
    <b class="serif" style="font-size:16px">已有纸页原地执笔，新建与关系才用居中轻弹窗</b>
    <p class="small muted" style="margin:0">详情页既然已展示全部可编辑项，就不再用大弹窗遮屏：悬停任意字段点「改 / 补写」（或双击正文）即可原位改字，点「请书灵润色/补写」段下直接浮出灵光建议；大改时切入「整页执笔态」，左侧目录/名录/舆图树始终可见。全站依旧禁用 SideSheet / Drawer。</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn sm ink" type="button" data-lang-demo="inline">体验卷宗原地执笔</button>
      <button class="btn sm light" type="button" data-lang-demo="studio">体验书灵推演台 (6 阶)</button>
      <button class="btn sm" type="button" data-lang-demo="rel-omni">全域关系脉络与灵光层</button>
      <button class="btn sm" type="button" data-lang-demo="chapter-ai">章节 AI 起草与提炼</button>
      <button class="btn sm" type="button" data-lang-demo="standard">居中轻弹窗 (新增关系)</button>
      <button class="btn sm seal" type="button" data-lang-demo="danger">破坏性确认 (朱砂)</button>
    </div>
  </div>
  <div>
    ${U.genView({
      title: '书灵推演台 · 阶 ② 因果联动包',
      status: 'running',
      phase: 'writing',
      elapsed: 14,
      sources: [
        { name: '雾港书 · 小说卷宗', kind: '阶 ① 正史' },
        { name: '影随灯生 · 硬规则', kind: '阶 ② 律令' },
        { name: '沈砚 / 阿雾 / 裴照', kind: '已确认人物' },
      ],
      sourceDesc: '仅列出真实参考，不伪造百分比',
      fields: [{ label: '西港暗线联动包（势力 + 地点 + 规则）', text: '暗潮社盘踞沉船暗坞，凭「潮契不可背」暗中收买失名者旧物……' }],
      onStopId: 'langFakeStop',
    })}
  </div>
</div>

<div class="section-title"><h2>动效词汇表</h2><span class="muted small">全部由事件触发、一次播完；只有真实请求期间允许循环。点「重放」试看</span></div>
<div class="motions">
  <div class="mo paper"><div class="mo__stage" id="mo-settle"></div><div class="mo__meta"><b>落墨</b><span>应用 AI 候选：光收、墨显、落入正式区</span><button class="btn sm" data-replay="settle">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-dissipate"></div><div class="mo__meta"><b>光散</b><span>丢弃候选：化作光点淡出</span><button class="btn sm" data-replay="dissipate">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-stamp"></div><div class="mo__meta"><b>落印</b><span>确认正史：朱印压下、墨晕一圈</span><button class="btn sm" data-replay="stamp">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-lamp"></div><div class="mo__meta"><b>点灯</b><span>记录从空到有、导航选中</span><button class="btn sm" data-replay="lamp">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-turn"></div><div class="mo__meta"><b>翻页</b><span>切章 / 切版本：阴影扫过，不做 3D 翻书</span><button class="btn sm" data-replay="turn">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-condense"></div><div class="mo__meta"><b>凝墨</b><span>真实模型请求进行中（唯一循环）</span><button class="btn sm" data-replay="condense">开始 / 停止</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-reveal"></div><div class="mo__meta"><b>墨字显影</b><span>候选文字逐字由模糊到清晰</span><button class="btn sm" data-replay="reveal">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-thread"></div><div class="mo__meta"><b>牵线</b><span>悬停引用：金线连到来源</span><button class="btn sm" data-replay="thread">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-snap"></div><div class="mo__meta"><b>墨断</b><span>请求失败：流线断开成朱色短线</span><button class="btn sm" data-replay="snap">重放</button></div></div>
  <div class="mo paper"><div class="mo__stage" id="mo-riffle"></div><div class="mo__meta"><b>翻阅</b><span>构建上下文：来源纸签逐张翻出</span><button class="btn sm" data-replay="riffle">重放</button></div></div>
</div>

<div class="section-title"><h2>书灵的出场预算与情绪</h2><span class="muted small">情绪只绑定真实状态</span></div>
<div class="moods">
  <div class="paper pad mood"><div class="spirit-ava" data-mood="idle"><img src="${U.img('avatar')}" alt=""></div><b>候笔 idle</b><span>无待审</span></div>
  <div class="paper pad mood"><div class="spirit-ava" data-mood="draft" data-count="3"><img src="${U.img('avatar')}" alt=""></div><b>有待审 draft</b><span>pending 草案数</span></div>
  <div class="paper pad mood"><div class="spirit-ava" data-mood="writing"><img src="${U.img('avatar')}" alt=""></div><b>执笔 writing</b><span>仅真实模型请求</span></div>
  <div class="paper pad mood"><div class="spirit-ava" data-mood="alert"><img src="${U.img('avatar')}" alt=""></div><b>警觉 alert</b><span>失败 / 冲突</span></div>
  <div class="paper pad budget">
    <b class="serif">出场预算</b>
    <ul><li>书架欢迎区：大幅立绘（全站唯一大图位）</li><li>AI 创建 / 卷宗审阅：中幅仪式立绘或顶部小书灵</li><li>空状态：圆形头像 + 光环</li><li>工作台侧栏：小头像常驻，表达情绪</li><li><b>写作区：不出现</b>，最多一枚 16px「灵」字印</li></ul>
  </div>
</div>

<div class="section-title"><h2>规模原则 · 内容多的时候怎么办</h2><span class="muted small">按真实数据量设计：上百人物、上百地点、近百章、20 个卷宗字段、上千条事实</span></div>
<div class="scale-rules">
  <div class="paper pad"><b class="serif">名录先分层，再分页</b><p class="small">人物按重要度分为核心、要角、配角、路人四层，路人默认收起。每行 48px，只放判断用的信息。千人以上用虚拟滚动，不做每页 10 条的翻页。</p></div>
  <div class="paper pad"><b class="serif">长文折叠，不截断</b><p class="small">超过约 8 行的字段才折叠，折叠处标明总字数，可以一次全部展开。不允许只给省略号、没有展开入口。</p></div>
  <div class="paper pad"><b class="serif">空字段原位细行</b><p class="small">卷宗里的空字段在原位显示一行“未落笔”；实体档案里的空字段收进“未填写 N 项”。点「补写」或「请书灵补写」直接在原位展开编辑或浮出灵光建议，不再弹出大弹窗。</p></div>
  <div class="paper pad"><b class="serif">层级用树和面包屑</b><p class="small">地点、势力等有上级的实体用树展示，每个节点标出下级总数。搜索时保留命中项的上级链路，档案顶部显示面包屑。</p></div>
  <div class="paper pad"><b class="serif">关系聚焦 + 三视角 + 台账</b><p class="small">人物网默认一度，二度最多显示 28 人并注明未显数量；支持切换全域因果网（人/势/地/器/界）与势力格局、点击金线在右栏原地执笔与演进阶段，并可切「关系台账」批量落印。</p></div>
  <div class="paper pad"><b class="serif">进度用点，不用文字</b><p class="small">每章用四个小点表示正文、摘要、交接、当前版本的状态。章节按卷折叠，可输入章号直接跳到那一章。</p></div>
</div>

<div class="section-title"><h2>纸型 · 同一张纸，不同的题头</h2><span class="muted small">所有实体共用纸卡底，只用题头纹样和印字区分，不另外造配色</span></div>
<div class="ent-grid">
  <div class="ent paper stack"><div class="ent__band name"><span class="glyph">人</span>名帖</div><h3>沈砚</h3><div class="small muted">主角 · 人类</div><p class="serif small">“我只抄书，不改书。”</p><span class="seal corner-seal">正史</span></div>
  <div class="ent paper"><div class="ent__band map"><span class="glyph">地</span>舆图</div><h3>雾港城</h3><div class="small muted">城 · 第一卷主舞台 · 下辖 24 处</div></div>
  <div class="ent paper"><div class="ent__band sigil"><span class="glyph">势</span>印信</div><div class="faction-seal">天机</div><h3>天机阁</h3></div>
  <div class="ent paper"><div class="ent__band law"><span class="glyph">界</span>律令</div><h3>影随灯生</h3><div class="cost"><b>代价</b>灯灭三日，名字始褪。</div></div>
  <div class="ent paper"><div class="ent__band lineage"><span class="glyph">物</span>谱牒</div><h3>雾裔</h3><ul class="lineage-l small"><li>特征 · 无影</li><li class="i2">能力 · 隐名</li></ul></div>
  <div class="ent paper"><div class="ent__band item"><span class="glyph">器</span>器物签</div><div class="item-tag"><span></span>青灯</div></div>
</div>

<div class="section-title"><h2>避开的方向</h2></div>
<div class="avoid paper pad">
  <span>紫色铺满 / 毛玻璃 / 霓虹</span><span>侧边抽屉（SideSheet / Drawer）</span><span>祥云边框、竹简、书法正文</span><span>伪造生成进度百分比</span><span>常驻粒子、鼠标追光、卡片倾斜</span><span>写作区出现立绘</span><span>把「当前版本」画成「已确认」</span><span>米底浅金正文（对比度不足）</span><span>动画阻塞下一步操作</span>
</div>
`;

V.shelf = () => `
<div class="shelf-welcome paper">
  <div class="shelf-welcome__copy">
    <div class="kicker">书灵案头</div>
    <h1>今夜，写哪一本？</h1>
    <p class="muted">每一本书都在架上等你。书灵记得你写下的每一页，也记得那些还没收束的伏笔。</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">
      <button class="btn light" data-action="new-book-ai">与书灵开一本新书</button>
      <button class="btn" data-action="new-book-manual">手动立卷</button>
      <button class="btn ghost" data-view="settings">灵枢模型设置</button>
    </div>
  </div>
  <div class="shelf-welcome__art"><div class="hero-glow"></div><img src="${U.img('hero')}" alt=""></div>
</div>

<div class="shelf-body">
  <div class="shelf-rack paper">
    <div class="rack-head"><h3>书架</h3><span class="muted small" id="rackCount"></span></div>
    <div class="rack" id="rack"></div>
    <div class="rack-board"></div>
  </div>
  <div class="flyleaf-wrap" id="flyleaf"></div>
</div>
`;

V.books = [
  { id: 'wugang', title: '雾港书', sub: '天机阁旧事', genre: '仙侠', tags: ['悬疑', '群像'], chapters: 96, chars: 128, words: '34.8 万', pending: 3, color: '#3b3a40', intro: '天机阁的机枢之书失窃之夜，抄书人沈砚在雾港城醒来，手里握着一页不属于任何书的残章。师尊失踪，雾不散，而每翻过一页，城里就少一个人的名字。', status: '连载中' },
  { id: 'qingdeng', title: '青灯录', sub: '', genre: '志怪', tags: ['单元剧'], chapters: 9, chars: 7, words: '6.2 万', pending: 0, color: '#5b6b62', intro: '一盏青灯，照见九个不肯离去的旧魂。', status: '构思中' },
  { id: 'xingcha', title: '星槎', sub: '远航纪', genre: '科幻', tags: ['太空歌剧'], chapters: 41, chars: 26, words: '33 万', pending: 0, color: '#4a4f6b', intro: '最后一艘木制星舰，载着一座图书馆驶向银河边缘。', status: '连载中' },
  { id: 'chunshan', title: '春山不语', sub: '', genre: '言情', tags: ['古代', '慢热'], chapters: 4, chars: 5, words: '2.1 万', pending: 1, color: '#8a5a4f', intro: '她替哑巴兄长守了三年山，直到一位画师来借宿。', status: '构思中' },
  { id: 'empty', title: '未名', sub: '', genre: '奇幻', tags: [], chapters: 0, chars: 0, words: '0', pending: 0, color: '#9a8f7c', intro: '', status: '构思中' },
];
