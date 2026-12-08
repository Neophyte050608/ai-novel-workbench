/* ======== v7.2：Live2D 案头书灵空间交互（环身灵签 + 拖放指读 Drag-to-Act + 硫酸描图纸灵光夹页伴写 + L1 划词递笺） ======== */
(() => {
  const STORAGE_KEY = 'book-spirit-proto-v72.dock';

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { mode: 'desk', side: 'right', pos: null };
      const p = JSON.parse(raw);
      return {
        mode: p.mode === 'seal' ? 'seal' : 'desk',
        side: p.side === 'left' ? 'left' : 'right',
        pos: p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y) ? { x: Math.round(p.pos.x), y: Math.round(p.pos.y) } : null,
      };
    } catch {
      return { mode: 'desk', side: 'right', pos: null };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode: BS.mode, side: BS.side, pos: BS.pos }));
    } catch { /* ignore storage errors */ }
  }

  const init = loadPrefs();
  const BS = (window.BS = {
    mode: init.mode,        // 'desk' | 'seal'
    side: init.side,        // 'right' | 'left'
    pos: init.pos,          // { x, y } | null
    open: false,
    pendingOpen: false,
    coWriting: false,       // 打开灵光夹页时书灵自动滑停至夹页右下角伴写
    savedPosBeforeCo: null,
    manualMood: null,       // null | 'idle' | 'writing' | 'draft' | 'happy'
    streaming: false,
    happyUntil: 0,
    whisper: null,          // { text, badge, onClick } | null
    whisperTimer: null,
    happyTimer: null,
    currentView: 'lang',
    sheetTimer: null,
    l1Card: null,           // { op, quote, status, text }
    l1Timer: null,
    suppressClick: false,
  });

  /* ---------- 1. 聚合全书待审灵稿 ---------- */
  BS.allPendingDrafts = () => {
    const out = [];
    (window.PR?.dossierDrafts || []).forEach((d) => {
      if (d.status === 'pending') out.push({ id: d.id, cat: '卷宗', title: `卷宗 · ${d.label}`, tier: '沙盘', go: () => { PR.stage = 'dossier'; PR.mode = 'board'; PR.unfoldId = d.id; go('prep'); } });
    });
    (D.studio?.worldBundleDrafts || []).forEach((d) => {
      if (d.status === 'pending') out.push({ id: d.id, cat: '世界', title: d.payload?.name || d.payload?.title || '世界草案', tier: '沙盘', go: () => { PR.stage = 'world'; PR.mode = 'board'; PR.unfoldId = d.id; go('prep'); } });
    });
    (D.prepRounds || []).forEach((r) => {
      r.drafts.forEach((d) => {
        if (d.status === 'pending') out.push({ id: d.id, cat: d.targetType === 'story_relationship' ? '关系' : '人物', title: d.payload?.name || d.payload?.label || '人物提案', tier: '沙盘', go: () => { PR.stage = 'cast'; PR.mode = 'board'; PR.unfoldId = d.id; go('prep'); } });
      });
    });
    (D.studio?.planDrafts || []).forEach((d) => {
      if (d.status === 'pending') out.push({ id: d.id, cat: '卷章', title: d.payload?.title || '章纲草案', tier: '沙盘', go: () => { PR.stage = 'planning'; PR.mode = 'board'; PR.unfoldId = d.id; go('prep'); } });
    });
    (D.studio?.sceneDrafts || []).forEach((d) => {
      if (d.status === 'pending') out.push({ id: d.id, cat: '场景', title: d.payload?.title || '场景计划草案', tier: '沙盘', go: () => { PR.stage = 'scenes'; PR.mode = 'board'; PR.unfoldId = d.id; go('prep'); } });
    });
    (D.relDrafts || []).forEach((d) => {
      if (d.status === 'pending') {
        const s = D.charById[d.sourceId]?.name || d.sourceId;
        const t = D.charById[d.targetId]?.name || d.targetId;
        out.push({ id: d.id, cat: '脉络', title: `${s} ↔ ${t} · ${d.label}`, tier: '原位', go: () => { RG.showGhost = true; RG.viewMode = 'graph'; RG.sel = { kind: 'ghost', id: d.id }; go('rel'); } });
      }
    });
    return out;
  };

  BS.effectiveMood = () => {
    if (BS.manualMood) return BS.manualMood;
    if (BS.streaming) return 'writing';
    if (Date.now() < BS.happyUntil) return 'happy';
    return BS.allPendingDrafts().length > 0 ? 'draft' : 'idle';
  };

  /* ---------- 2. 环身 3 枚宣纸短签（按当前页面动态浮现） ---------- */
  BS.getOrbitSlips = () => {
    const v = BS.currentView;
    if (v === 'chapter') {
      return [
        { id: 'ch-sheet', title: '铺开夹页起草本场', hint: '硫酸描图纸伴写 · 支持与原文对照', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('chapter-draft') },
        { id: 'ch-l1', title: '原位润色当前段落', hint: '也可直接把我拖到正文上松手', tier: '原位', tierCls: 't-l1', run: () => BS.triggerChapterL1Demo('polish') },
        { id: 'ch-check', title: '核查本章设定冲突', hint: '对照硬规则「影随灯生」与交接', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('chapter-check') },
      ];
    }
    if (v === 'planning') {
      return [
        { id: 'pl-sheet', title: '铺开夹页排卷拆章', hint: '依卷宗与硬规则续排下一段章纲', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('planning-volumes') },
        { id: 'pl-one', title: '细化当前章节计划', hint: '或把我拖到右侧章纲字段上松手', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('planning-plan') },
        { id: 'pl-sand', title: '进入推演沙盘排全卷', hint: '宽屏铺牌 · 因果金线一览', tier: '沙盘', tierCls: 't-l3', run: () => { PR.stage = 'planning'; PR.mode = 'board'; go('prep'); } },
      ];
    }
    if (v === 'dossier') {
      return [
        { id: 'dz-sheet', title: '铺开夹页精修卷宗', hint: '硫酸描图纸对照改写核心创意', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('dossier-revise') },
        { id: 'dz-drag', title: '帮我补齐空白卷宗项', hint: '也可直接把我拖到任意「未落笔」行上', tier: '原位', tierCls: 't-l1', run: () => { const btn = $('#view-dossier .rd--empty [data-in-ai]'); if (btn) { btn.scrollIntoView({ behavior: 'smooth', block: 'center' }); btn.click(); } else BS.openSheet('dossier-revise'); } },
        { id: 'dz-sand', title: '推演世界与群像沙盘', hint: '一轮生成互相咬合的势力与地点', tier: '沙盘', tierCls: 't-l3', run: () => { PR.stage = 'world'; PR.mode = 'board'; go('prep'); } },
      ];
    }
    if (v === 'prep') {
      const pend = PR.draftsOf().filter((d) => d.status === 'pending').length;
      return [
        { id: 'pr-expand', title: '立刻流式展开沙盘', hint: '将当前骨架草图在桌上显墨成牌', tier: '沙盘', tierCls: 't-l3', run: () => PR.runStream() },
        { id: 'pr-unfold', title: pend ? `展卷细审首张待审牌` : '切换骨架草图排阵', hint: '780px 宣纸长卷逐张批阅落印', tier: '展卷', tierCls: 't-l2', run: () => { const first = PR.draftsOf().find((d) => d.status === 'pending') || PR.draftsOf()[0]; if (first) { PR.mode = 'board'; PR.unfoldId = first.id; PR.rerender(); } else { PR.mode = 'skeleton'; PR.rerender(); } } },
        { id: 'pr-ch', title: '去章节执笔铺夹页写正文', hint: '把已落墨的设定带进第 3 章', tier: '夹页', tierCls: 't-l2', run: () => { go('chapter'); setTimeout(() => BS.openSheet('chapter-draft'), 120); } },
      ];
    }
    return [
      { id: 'any-sand', title: '打开宣纸推演沙盘', hint: '100% 展案铺牌 · SVG 金线牵连', tier: '沙盘', tierCls: 't-l3', run: () => { PR.stage = 'world'; PR.mode = 'board'; go('prep'); } },
      { id: 'any-sheet', title: '铺开夹页起草正文', hint: '硫酸描图纸伴写 · 书灵常驻纸角', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('chapter-draft') },
      { id: 'any-rel', title: '全域关系因果诊脉', hint: '核查孤岛人物与失踪者未封关系', tier: '夹页', tierCls: 't-l2', run: () => BS.openSheet('rel-diagnose') },
    ];
  };

  /* ---------- 3. 一句话智能路由 ---------- */
  BS.routePrompt = (rawText) => {
    const q = (rawText || '').trim();
    if (!q) return;
    BS.open = false;
    BS.renderDock();
    if (/批量|一组|几个|联动|势力|人物网|推演|沙盘/.test(q)) {
      PR.stage = /人物|角色|关系/.test(q) ? 'cast' : /卷|章/.test(q) ? 'planning' : 'world';
      PR.note = q;
      PR.mode = 'skeleton';
      go('prep');
      BS.whisperMsg(`已在推演沙盘记下要求，点底部「请书灵推演」即可铺牌`, '沙盘');
      return;
    }
    if (/润色|改写|扩写|续写/.test(q) && BS.currentView === 'chapter') {
      const op = /扩写/.test(q) ? 'expand' : /续写/.test(q) ? 'continue' : 'polish';
      BS.triggerChapterL1Demo(op, q);
      return;
    }
    if (/卷宗|主线|梗概/.test(q)) { BS.openSheet('dossier-revise', q); return; }
    if (/排卷|拆章|章纲|分卷/.test(q)) { BS.openSheet('planning-volumes', q); return; }
    if (/冲突|漏洞|诊脉|检查/.test(q)) { BS.openSheet(BS.currentView === 'rel' ? 'rel-diagnose' : 'chapter-check', q); return; }
    BS.openSheet('chapter-draft', q);
  };

  /* ---------- 4. 灵签轻语 & 状态联动 ---------- */
  BS.whisperMsg = (text, badge = '灵签', onClick = null) => {
    BS.whisper = { text, badge, onClick };
    BS.renderDock();
    clearTimeout(BS.whisperTimer);
    BS.whisperTimer = setTimeout(() => {
      if (BS.whisper && BS.whisper.text === text) {
        BS.whisper = null;
        BS.renderDock();
      }
    }, 6200);
  };

  BS.setStreaming = (on) => {
    BS.streaming = Boolean(on);
    BS.renderDock();
  };

  BS.celebrate = (msg = '已落墨写入正史') => {
    BS.streaming = false;
    BS.happyUntil = Date.now() + 2600;
    BS.whisperMsg(msg, '落墨');
    clearTimeout(BS.happyTimer);
    BS.happyTimer = setTimeout(() => BS.renderDock(), 2700);
  };

  /* ---------- 5. 硫酸描图纸「灵光夹页（Interleaved Tracing Sheet）」+ 书灵滑停伴写 ---------- */
  const SHEET_PRESETS = {
    'chapter-draft': {
      title: '灵光夹页 · 起草本场正文',
      l3Stage: 'scenes',
      defaultPrompt: '按 #3 雾中名册 场景计划起草：突出海盐雾气与名字在纸上自行褪色的压迫感，结尾留出里屋朱笔人的悬念。',
      originalText: () => {
        const sc = D.scenes.find((x) => x.n === (window.CH?.scene || 3)) || D.scenes[2];
        return sc.text || D.sent.slice(0, 3).join('\n\n');
      },
      sources: [
        { id: 's1', name: '#3 雾中名册 · 场景计划', kind: '计划', on: true },
        { id: 's2', name: '#2 残页发烫 · 已确认交接', kind: '交接', on: true },
        { id: 's3', name: '硬规则 · 影随灯生', kind: '法则', on: true },
        { id: 's4', name: '沈砚 / 阿雾 · 阶段状态', kind: '人物', on: true },
      ],
      sampleText: `子时三刻，夜巡司后院的桐油灯被浓雾压得只剩豆大一点。阿雾提着那盏无芯青灯停在门槛前，脚下的影子却比寻常人浅了一截。\n\n“第七架最里侧，”她把声音压进潮湿的海风里，“上面贴着夜巡司新封的朱砂条。沈砚，你左手若现在摸上去，明天青灯巷里就没人记得卖灯老人了。”\n\n沈砚握紧袖中残页，纸面果然泛起一阵灼人的微热。他掀开楠木匣盖，翻到「青灯巷」那一页——在青灯微光的映照下，墨迹正一笔一画往纸背里渗，卖灯老人的名字已经褪得只剩半个偏旁。\n\n就在此时，隔着一扇雕花屏风的里屋传来极轻的研墨声。有人蘸了朱砂，正从容地落下第二笔。`,
      applyLabel: '落墨设为 #3 当前正文',
      onApply: (text) => {
        const sc = D.scenes.find((x) => x.n === (window.CH?.scene || 3)) || D.scenes[2];
        sc.text = text; sc.words = U.len(text); sc.body = true; sc.aiCurrent = true;
        if (BS.currentView === 'chapter') CH.rerender();
        BS.celebrate(`已落墨写入 #${sc.n}《${sc.title}》正文（${sc.words} 字）`);
      },
    },
    'planning-volumes': {
      title: '灵光夹页 · 排卷与拆章规划',
      l3Stage: 'planning',
      defaultPrompt: '为第一卷《卷一 · 雾起青灯》补排第 32–33 章章纲，把「名册库失名」推向小高潮，引入白衡的立场反转。',
      originalText: () => D.chapterPlans.slice(0, 3).map((p) => `【${p.title}】\n目标：${p.goal || '未填'}`).join('\n\n'),
      sources: [
        { id: 'p1', name: '小说卷宗 · 主线与基调', kind: '卷宗', on: true },
        { id: 'p2', name: '第一卷现有 31 份章纲', kind: '卷纲', on: true },
        { id: 'p3', name: '沈砚 / 阿雾 / 白衡', kind: '人物', on: true },
      ],
      sampleText: `【第 32 章 · 朱笔未干】\n目标：沈砚在名册库里屋撞破白衡亲自涂改青灯巷旧册，却发现白衡删掉的名字正巧保住了卖灯老人免遭雾裔索命。\n冲突：沈砚以为白衡是幕后黑手，白衡却反问「你手里那页残章，真敢写回所有人的名字吗？」。\n\n【第 33 章 · 沉船暗坞】\n目标：阿雾带沈砚避开夜巡司搜捕，潜入西港暗潮社据点，得知天机阁失窃当夜共有三页残章流落雾港。\n伏笔：暗潮社首领出示的半张名录上，赫然写着「沈砚」二字，且墨色已淡去三分。`,
      applyLabel: '落墨写入卷章规划',
      onApply: (text) => {
        const np = {
          id: `pl_ai_${Date.now()}`, volumeId: 'v1',
          orderIndex: D.chapterPlans.filter((x) => x.volumeId === 'v1').length + 1,
          title: '第 32 章 · 朱笔未干', status: 'planned', linkedChapterId: null, estimatedWords: 3400,
          goal: '撞破白衡以朱笔删名护人的真相，翻转主线敌我判断。',
          outline: text, conflict: '「记住名字」与「隐去名字求生」的两难抉择。', constraints: '回收残页发烫伏笔。',
        };
        D.chapterPlans.push(np);
        if (window.PL) { PL.volId = 'v1'; PL.planId = np.id; }
        if (BS.currentView === 'planning') PL.rerender();
        BS.celebrate('已将「第 32 章 · 朱笔未干」写入卷章规划');
      },
    },
    'planning-plan': {
      title: '灵光夹页 · 细化当前章节计划',
      l3Stage: 'planning',
      defaultPrompt: '强化当前章纲的戏剧张力，明确读者预期与下一章钩子，避免与「影随灯生」规则冲突。',
      originalText: () => {
        const sel = D.chapterPlans.find((p) => p.id === window.PL?.planId) || D.chapterPlans[0];
        return `当前目标：${sel?.goal || '未填'}\n\n当前约束：${sel?.constraints || '未填'}`;
      },
      sources: [
        { id: 'ps1', name: '当前选中章纲', kind: '规划', on: true },
        { id: 'ps2', name: '规则 · 影随灯生', kind: '法则', on: true },
      ],
      sampleText: `核心冲突：沈砚必须在丑时钟声敲响前决定——是当众念出卖灯老人的真名以唤醒全巷记忆（会暴露自己身怀机枢残页），还是听从阿雾劝阻暂且隐忍。\n\n写作约束：不可让无芯青灯在此章彻底熄灭；保留白衡在屏风后的半句旧诗，留待第 18 章回收。`,
      applyLabel: '落墨补全当前章纲',
      onApply: (text) => {
        const sel = D.chapterPlans.find((p) => p.id === window.PL?.planId) || D.chapterPlans[0];
        if (sel) sel.constraints = text;
        if (BS.currentView === 'planning') PL.rerender();
        BS.celebrate(`已补全章纲「${sel?.title || ''}」`);
      },
    },
    'dossier-revise': {
      title: '灵光夹页 · 卷宗主线与核心创意精修',
      l3Stage: 'dossier',
      defaultPrompt: '把《雾港书》的核心创意收紧得更具悬疑钩子，突出「名字褪去 = 存在消亡」的情感重量。',
      originalText: () => D.project.coreIdea || D.project.summary || '（当前卷宗尚未填写）',
      sources: [
        { id: 'd1', name: '小说卷宗（20 字段）', kind: '卷宗', on: true },
        { id: 'd2', name: '前 3 章已确认摘要', kind: '正史', on: true },
      ],
      sampleText: `天机阁机枢之书失窃之夜，外门抄书人沈砚在海雾不散的雾港城醒来，袖中多了一页不属于任何典籍的空白残章。每当海雾压城，残章便会自行渗出半行湿墨——写着下一个即将被全城彻底遗忘之人的名字。\n\n为了寻回失踪的师尊，也为了留住那些正在被抹去的凡人姓名，沈砚与提着无芯青灯的雾裔少女阿雾同行，却逐渐发现：每一次替人把名字写回世上，都会加速他自己从人间褪色。`,
      applyLabel: '落墨更新卷宗「核心创意」',
      onApply: (text) => {
        D.project.coreIdea = text;
        if (BS.currentView === 'dossier') DZ.rerender();
        BS.celebrate('已落墨更新小说卷宗「核心创意」');
      },
    },
    'chapter-check': {
      title: '灵光夹页 · 本章设定与正史冲突体检',
      l3Stage: 'writing',
      defaultPrompt: '对照硬规则「影随灯生」、人物当前阶段与上场交接，核查本章是否存在设定矛盾。',
      originalText: () => (D.scenes.find((x) => x.n === (window.CH?.scene || 3)) || D.scenes[2]).text || D.sent.slice(0, 3).join('\n\n'),
      sources: [
        { id: 'ck1', name: '硬规则 · 影随灯生', kind: '法则', on: true },
        { id: 'ck2', name: '上一场正史交接', kind: '交接', on: true },
        { id: 'ck3', name: '沈砚 / 阿雾阶段状态', kind: '人物', on: true },
      ],
      sampleText: `【体检结论 · 发现 1 处软风险 + 1 处伏笔机会】\n\n1. 规则呼应提醒（影随灯生）：#3 场景中青灯被海雾压暗，若灯芯彻底熄灭将触发“三日褪名”硬规则；建议在正文中明确「无芯青灯虽微弱但未熄」。\n2. 交接必接检查：上场交接要求“交代名册库第七架位置”与“阿雾影子变淡”，当前草稿已覆盖前项，建议补一句她跨过门槛时地面影子的特写。`,
      applyLabel: '记入本章写作约束',
      onApply: () => {
        BS.celebrate('已将冲突体检建议记入本章备忘');
      },
    },
    'rel-diagnose': {
      title: '灵光夹页 · 全域因果关系诊脉',
      l3Stage: 'cast',
      defaultPrompt: '扫描当前正史人物与势力连线，定位已失踪角色的未封关系、孤岛核心人物与张力缺口。',
      originalText: () => `当前正史：${D.characters.length} 位人物 · ${D.relationships.length} 条人物关系 · ${D.factions.length} 个势力`,
      sources: [
        { id: 'r1', name: '全书人物档案与生命状态', kind: '人物', on: true },
        { id: 'r2', name: '现有关系脉络与势力专表', kind: '关系', on: true },
      ],
      sampleText: `【书灵诊脉 · 发现 2 处因果缺口】\n\n1. 状态矛盾：角色「青灯老人」已在第 2 章标为「失踪」，但与沈砚的「师徒」关系仍显示“当前有效且未设终止章”。建议演进为新阶段（如“失联追寻”）。\n2. 势力孤岛：西港暗线缺少与夜巡司直接抗衡的地下组织连线，建议点击顶部「移入推演沙盘」一键落墨「暗潮社」联动包。`,
      applyLabel: '前往关系脉络处理',
      onApply: () => { go('rel'); BS.celebrate('已定位关系脉络，可点击金线原地演进'); },
    },
  };

  /* 挂载灵光夹页 DOM（z-index 130，严格低于 Live2D 书灵 z-index 160） */
  const sheetBackdrop = document.createElement('div');
  sheetBackdrop.className = 'bs-sheet-backdrop';
  sheetBackdrop.id = 'bsSheetBackdrop';
  document.body.appendChild(sheetBackdrop);

  function closeSheet() {
    clearInterval(BS.sheetTimer); BS.sheetTimer = null;
    sheetBackdrop.classList.remove('open');
    if (BS.streaming) BS.streaming = false;
    if (BS.coWriting) {
      BS.coWriting = false;
      BS.pos = BS.savedPosBeforeCo;
      BS.savedPosBeforeCo = null;
    }
    BS.renderDock();
  }

  sheetBackdrop.addEventListener('click', (e) => {
    if (e.target === sheetBackdrop) closeSheet();
  });

  BS.openSheet = (presetId, customPrompt) => {
    const preset = SHEET_PRESETS[presetId] || SHEET_PRESETS['chapter-draft'];
    BS.open = false;

    /* 让 Live2D 书灵顺滑滑停到夹页右下角伴写（而不是被遮罩盖死） */
    if (!BS.coWriting) {
      BS.savedPosBeforeCo = BS.pos ? { ...BS.pos } : null;
      BS.coWriting = true;
      if (BS.mode === 'seal') BS.mode = 'desk';
      const sheetW = Math.min(980, window.innerWidth - 56);
      const sheetRight = Math.round((window.innerWidth + sheetW) / 2);
      BS.pos = clampPos({ x: Math.min(window.innerWidth - 180, sheetRight - 150), y: window.innerHeight - 236 });
      BS.side = 'right';
      BS.renderDock();
    }

    const state = {
      prompt: customPrompt || preset.defaultPrompt,
      sources: preset.sources.map((s) => ({ ...s })),
      compare: false,
      status: 'idle', // idle | pending | running | saving | succeeded | canceled
      elapsed: 0,
      text: '',
    };

    const phaseText = {
      idle: '描图纸已铺好 · 确认上方要求与金线参考后，点「请书灵落笔」',
      pending: '① 正在翻阅勾选的金线正史来源…',
      running: '② 书灵正在夹页上逐字落墨…',
      saving: '③ 正在校验结构并存为待审灵稿…',
      succeeded: '④ 灵稿已成 · 可直接在此宣纸面修改，确认后「落墨采用」',
      canceled: '已停止生成 · 已收到的文字仍保留在下方',
    };

    function renderSheetInner() {
      const running = ['pending', 'running', 'saving'].includes(state.status);
      const orig = preset.originalText ? preset.originalText() : '';
      sheetBackdrop.innerHTML = `
        <article class="bs-sheet" role="dialog" aria-modal="true">
          <header class="bs-sheet__head">
            <span class="bs-tier-badge t-l2">硫酸描图纸 · 灵光夹页</span>
            <h3 class="serif">${U.esc(preset.title)}</h3>
            <span class="grow"></span>
            <button class="btn sm ${state.compare ? 'ink' : 'ghost'}" type="button" id="bsShCompare">${state.compare ? '✓ 正与原文对照' : '对照原文'}</button>
            <button class="btn sm ghost" type="button" id="bsShToSand">移入推演沙盘 →</button>
            <button class="btn sm ghost" type="button" id="bsShClose">收起夹页</button>
          </header>

          <div class="bs-sheet__ribbon">
            <div class="bs-sheet__prompt-row">
              <input id="bsShPrompt" type="text" value="${U.esc(state.prompt)}" placeholder="交代书灵本次落笔的方向、情绪与避坑要点…">
              ${running
                ? `<button class="btn sm seal" type="button" id="bsShStop">停止落笔</button>`
                : `<button class="btn sm light" type="button" id="bsShRun">${state.status === 'succeeded' ? '重新拟一版' : '请书灵落笔'}</button>`}
            </div>
            <div class="bs-sheet__sources">
              <span class="small muted" style="font-family:var(--serif)">金线参考：</span>
              ${state.sources.map((s) => `<button type="button" class="bs-sheet__src-chip ${s.on ? 'on' : ''}" data-sh-src="${s.id}"><b>${U.esc(s.kind)}</b>${U.esc(s.name)}</button>`).join('')}
            </div>
          </div>

          <div class="bs-sheet__body">
            <div class="bs-sheet__phase-line">
              <b>${running ? '伴写中' : state.status === 'succeeded' ? '待落墨' : '候笔'}</b>
              <span>${phaseText[state.status]}</span>
              ${state.elapsed > 0 ? `<span class="grow"></span><span class="muted">已用时 ${state.elapsed}s · ${U.len(state.text)} 字</span>` : ''}
            </div>

            ${state.status === 'idle' ? `
              <div style="flex:1;display:grid;place-items:center;text-align:center;padding:24px">
                <div style="max-width:460px;display:flex;flex-direction:column;gap:10px;align-items:center">
                  <div class="serif" style="font-size:17px;color:var(--ink)">宣纸夹页已铺在稿纸之上</div>
                  <p class="small muted" style="margin:0;line-height:1.8">书灵已滑停到夹页右下角候笔。点上方「请书灵落笔」后，文字会直接在这张宽幅宣纸上流式显影，你可以随时切「对照原文」或原地改字。</p>
                  <button class="btn light" type="button" id="bsShRunCenter">请书灵立刻落笔</button>
                </div>
              </div>
            ` : state.compare ? `
              <div class="bs-sheet__split">
                <div>
                  <div class="small muted" style="margin-bottom:6px;font-family:var(--serif)">原稿对照（只读参考）</div>
                  <div class="bs-sheet__orig">${U.esc(orig)}</div>
                </div>
                <div style="display:flex;flex-direction:column;height:100%">
                  <div class="small" style="margin-bottom:6px;font-family:var(--serif);color:var(--light)">书灵夹页灵稿（可直接改字）</div>
                  <textarea class="bs-sheet__draft-area" id="bsShDraft">${U.esc(state.text)}</textarea>
                </div>
              </div>
            ` : `
              <textarea class="bs-sheet__draft-area" id="bsShDraft" placeholder="灵稿显影于此…">${U.esc(state.text)}</textarea>
            `}
          </div>

          <footer class="bs-sheet__foot">
            <span class="small muted">草稿优先 · 书灵伴写中，未点「落墨」绝不改动原稿</span>
            <span class="grow"></span>
            ${state.status === 'succeeded' ? `
              <button class="btn sm ghost" type="button" id="bsShDiscard">光散丢弃</button>
              <button class="btn sm ink" type="button" id="bsShApply">${U.esc(preset.applyLabel)}</button>
            ` : ''}
          </footer>
        </article>`;

      $('#bsShClose', sheetBackdrop)?.addEventListener('click', closeSheet);
      $('#bsShCompare', sheetBackdrop)?.addEventListener('click', () => {
        const ta = $('#bsShDraft', sheetBackdrop);
        if (ta) state.text = ta.value;
        state.compare = !state.compare;
        renderSheetInner();
      });
      $('#bsShToSand', sheetBackdrop)?.addEventListener('click', () => {
        closeSheet();
        PR.stage = preset.l3Stage || 'world';
        PR.mode = 'board';
        go('prep');
        BS.whisperMsg('已移入 100% 宣纸推演沙盘', '沙盘');
      });
      $('#bsShRun', sheetBackdrop)?.addEventListener('click', startSheetStream);
      $('#bsShRunCenter', sheetBackdrop)?.addEventListener('click', startSheetStream);
      $('#bsShPrompt', sheetBackdrop)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); startSheetStream(); } });
      $('#bsShStop', sheetBackdrop)?.addEventListener('click', () => {
        clearInterval(BS.sheetTimer); BS.sheetTimer = null;
        state.status = 'canceled';
        BS.setStreaming(false);
        renderSheetInner();
      });
      $('#bsShDiscard', sheetBackdrop)?.addEventListener('click', () => {
        closeSheet();
        BS.whisperMsg('已光散丢弃本次灵稿，原稿毫发无损', '光散');
      });
      $('#bsShApply', sheetBackdrop)?.addEventListener('click', () => {
        const finalText = $('#bsShDraft', sheetBackdrop)?.value || state.text;
        closeSheet();
        preset.onApply(finalText);
      });
      sheetBackdrop.querySelectorAll('[data-sh-src]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = state.sources.find((x) => x.id === btn.dataset.shSrc);
          if (item) { item.on = !item.on; renderSheetInner(); }
        });
      });
    }

    async function startSheetStream() {
      clearInterval(BS.sheetTimer);
      state.prompt = $('#bsShPrompt', sheetBackdrop)?.value || state.prompt;
      state.status = 'pending'; state.elapsed = 0; state.text = '';
      BS.setStreaming(true);
      renderSheetInner();
      BS.sheetTimer = setInterval(() => { state.elapsed++; const line = $('.bs-sheet__phase-line', sheetBackdrop); if (line) renderSheetInner(); }, 1000);

      await wait(320);
      if (state.status !== 'pending') return;
      state.status = 'running';
      const full = preset.sampleText;
      const step = Math.max(18, Math.ceil(full.length / 10));
      for (let i = step; i <= full.length + step; i += step) {
        if (state.status !== 'running') return;
        state.text = full.slice(0, i);
        const ta = $('#bsShDraft', sheetBackdrop);
        if (ta) { ta.value = state.text; ta.scrollTop = ta.scrollHeight; }
        else renderSheetInner();
        await wait(100);
      }
      if (state.status !== 'running') return;
      state.status = 'saving';
      renderSheetInner();
      await wait(240);
      if (state.status !== 'saving') return;
      clearInterval(BS.sheetTimer); BS.sheetTimer = null;
      state.status = 'succeeded'; state.text = full;
      BS.setStreaming(false);
      renderSheetInner();
    }

    renderSheetInner();
    sheetBackdrop.classList.add('open');
    if (customPrompt) startSheetStream();
  };

  /* 兼容旧名 */
  BS.openL2Modal = BS.openSheet;

  /* ---------- 6. L1 · 章节正文「划词递笺」原位微交互 ---------- */
  const selBar = document.createElement('div');
  selBar.className = 'bs-sel-bar';
  selBar.hidden = true;
  selBar.innerHTML = `
    <span class="bs-sel-bar__tag">灵 · 原位微修</span>
    <button type="button" data-l1-op="polish">润色文气</button>
    <button type="button" data-l1-op="expand">扩写细节</button>
    <button type="button" data-l1-op="continue">续写下段</button>
    <button type="button" data-l1-op="check">查设定冲突</button>`;
  document.body.appendChild(selBar);

  let pendingSelectionQuote = '';
  function hideSelBar() { selBar.hidden = true; }

  document.addEventListener('mouseup', () => {
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) { hideSelBar(); return; }
      const text = sel.toString().trim();
      if (text.length < 4) { hideSelBar(); return; }
      const anchorEl = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
      if (!anchorEl?.closest('.ch-prose-selectable')) { hideSelBar(); return; }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) { hideSelBar(); return; }
      pendingSelectionQuote = text.slice(0, 80);
      selBar.hidden = false;
      selBar.style.left = `${Math.max(12, Math.min(window.innerWidth - 340, rect.left + rect.width / 2 - 155))}px`;
      selBar.style.top = `${Math.max(58, rect.top - 44)}px`;
    }, 10);
  });
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('.bs-sel-bar')) hideSelBar(); });

  const L1_OP_MAP = {
    polish: { label: '润色文气', sample: (q) => `浓雾顺着石阶缝隙漫进来，把桐油灯压得只剩一豆微光。${q ? `（紧扣「${q.slice(0, 22)}…」重写）` : ''}青灯在阿雾指尖晃了晃，地上那道本就稀薄的影子，又淡下去半分。` },
    expand: { label: '扩写细节', sample: () => '海盐混着陈年松烟的气味扑面而来。沈砚指腹擦过楠木匣沿，竟摸到一层未干的湿气——不是海雾凝的水珠，而是匣中名册正在向外渗墨。' },
    continue: { label: '续写下段', sample: () => '“别碰第七架。”阿雾忽然伸手按住他的手腕，指尖冰凉，“那不是夜巡司的封条。你看朱砂收笔的地方——那是天机阁的折笔。”' },
    check: { label: '查设定冲突', sample: () => '【原位设定核查】本段引用「青灯」「海雾褪名」均符合硬规则《影随灯生》。提示：若本段让青灯熄灭，须在下场兑现“三日褪名”代价。' },
  };

  BS.triggerChapterL1Demo = async (op = 'polish', note = '') => {
    const sc = D.scenes.find((x) => x.n === (window.CH?.scene || 3)) || D.scenes[2];
    const quote = pendingSelectionQuote || (sc.text || D.sent[0]).slice(0, 42);
    pendingSelectionQuote = '';
    hideSelBar();
    clearTimeout(BS.l1Timer);
    BS.l1Card = { op, label: L1_OP_MAP[op]?.label || '原位润色', quote: note ? `${quote}（要求：${note}）` : quote, status: 'running', text: '' };
    BS.setStreaming(true);
    BS.renderL1InChapter();

    const full = L1_OP_MAP[op]?.sample(quote) || L1_OP_MAP.polish.sample(quote);
    for (let i = 10; i <= full.length + 10; i += 10) {
      if (!BS.l1Card) return;
      BS.l1Card.text = full.slice(0, i);
      BS.renderL1InChapter();
      await wait(85);
    }
    if (!BS.l1Card) return;
    BS.l1Card.status = 'ready';
    BS.setStreaming(false);
    BS.renderL1InChapter();
  };

  selBar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-l1-op]');
    if (b) BS.triggerChapterL1Demo(b.dataset.l1Op);
  });

  BS.renderL1InChapter = () => {
    const host = $('#bsL1Host');
    if (!host) return;
    if (!BS.l1Card) { host.innerHTML = ''; return; }
    const c = BS.l1Card;
    host.innerHTML = `<div class="bs-l1-card">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="bs-tier-badge t-l1">原位轻灵 · ${U.esc(c.label)}</span>
        <span class="small muted grow">${c.status === 'running' ? '书灵正在段下流式落笔…' : '与正文同宽呈现，可直接微调后落墨替换'}</span>
        <button class="btn ghost sm" type="button" id="bsL1Close">光散收起</button>
      </div>
      <div class="bs-l1-card__quote">指读片段：「${U.esc(c.quote)}」</div>
      <textarea id="bsL1Text">${U.esc(c.text)}</textarea>
      ${c.status === 'ready' ? `<div style="display:flex;gap:8px;align-items:center">
        <button class="btn sm ink" type="button" id="bsL1Apply">落墨写入当前正文</button>
        <button class="btn sm" type="button" id="bsL1Retry">换一版</button>
        <span class="small muted">采用前原文保持不变</span>
      </div>` : ''}
    </div>`;
    $('#bsL1Close', host)?.addEventListener('click', () => { BS.l1Card = null; BS.setStreaming(false); BS.renderL1InChapter(); });
    $('#bsL1Retry', host)?.addEventListener('click', () => BS.triggerChapterL1Demo(c.op));
    $('#bsL1Apply', host)?.addEventListener('click', () => {
      const val = $('#bsL1Text', host)?.value?.trim();
      const sc = D.scenes.find((x) => x.n === (window.CH?.scene || 3)) || D.scenes[2];
      if (val && c.op !== 'check') {
        sc.text = (sc.text || D.sent.slice(0, 3).join('\n\n')) + '\n\n' + val;
        sc.words = U.len(sc.text);
        sc.aiCurrent = true;
      }
      BS.l1Card = null;
      CH.rerender();
      BS.celebrate(c.op === 'check' ? '已完成原位设定核查' : `已落墨融入 #${sc.n} 正文`);
    });
  };

  /* ---------- 7. Live2D 停泊 + 环身灵签 + 拖放指读（Drag-to-Act） ---------- */
  const dock = document.createElement('div');
  dock.className = 'bs-dock';
  dock.id = 'bsDock';
  document.body.appendChild(dock);

  const sensePill = document.createElement('div');
  sensePill.className = 'bs-drag-sense';
  sensePill.hidden = true;
  document.body.appendChild(sensePill);

  function boxSizeForMode() {
    return BS.mode === 'seal' ? { width: 48, height: 48 } : { width: 162, height: 204 };
  }

  function clampPos(pos) {
    const box = boxSizeForMode();
    const margin = 12;
    return {
      x: Math.round(Math.max(margin, Math.min(Math.max(margin, window.innerWidth - box.width - margin), pos.x))),
      y: Math.round(Math.max(54, Math.min(Math.max(54, window.innerHeight - box.height - margin), pos.y))),
    };
  }

  /* 空间指读：检测拖动的书灵正停在哪一块纸面上 */
  function detectDropTarget(clientX, clientY) {
    const prevPE = dock.style.pointerEvents;
    dock.style.pointerEvents = 'none';
    const els = document.elementsFromPoint(clientX, clientY);
    dock.style.pointerEvents = prevPE;

    for (const el of els) {
      if (el.closest('#bsDock') || el.closest('.bs-sheet-backdrop')) continue;
      const sbCard = el.closest('.sb-card[data-sb-id]');
      if (sbCard) {
        const title = $('.sb-card__title, .sb-skel-in', sbCard)?.textContent || $('.sb-skel-in', sbCard)?.value || '这张纸牌';
        return { el: sbCard, kind: 'sb-card', id: sbCard.dataset.sbId, label: `松手即展卷审阅「${title.trim().slice(0, 14)}」` };
      }
      const prose = el.closest('.ch-prose-selectable, .ver.current');
      if (prose && BS.currentView === 'chapter') {
        return { el: prose, kind: 'chapter-prose', label: '松手即指读本段正文（原位润色）' };
      }
      const rd = el.closest('.rd[data-field]');
      if (rd && $('[data-in-ai]', rd)) {
        const fname = $('.rd__label', rd)?.firstChild?.textContent?.trim() || rd.dataset.field;
        const isEmpty = rd.classList.contains('rd--empty');
        return { el: rd, kind: 'rd-field', label: `松手即请书灵${isEmpty ? '补写' : '润色'}「${fname}」` };
      }
      const plDet = el.closest('#plDet');
      if (plDet && BS.currentView === 'planning') {
        return { el: plDet, kind: 'planning', label: '松手即铺开夹页细化当前章纲' };
      }
    }
    return null;
  }

  function executeDropTarget(hit) {
    if (!hit) return;
    if (hit.kind === 'sb-card') {
      if (PR.mode === 'skeleton') {
        PR.runStream();
        BS.whisperMsg('书灵落位沙盘，已开始流式展开草图！', '推演');
      } else {
        PR.unfoldId = hit.id;
        PR.rerender();
        BS.whisperMsg('已为你展卷铺开这张纸牌', '展卷');
      }
      return;
    }
    if (hit.kind === 'chapter-prose') {
      BS.triggerChapterL1Demo('polish');
      return;
    }
    if (hit.kind === 'rd-field') {
      const btn = $('[data-in-ai]', hit.el);
      if (btn) {
        btn.click();
        BS.setStreaming(true);
        setTimeout(() => BS.setStreaming(false), 620);
      }
      return;
    }
    if (hit.kind === 'planning') {
      BS.openSheet('planning-plan');
    }
  }

  const MOOD_LABEL = { idle: '候笔 · 可拖到纸上指读', writing: '执笔凝墨中…', draft: '待审灵笺', happy: '落墨致意' };

  BS.renderDock = () => {
    const mood = BS.effectiveMood();
    const pending = BS.allPendingDrafts();
    const orbitSlips = BS.getOrbitSlips();

    dock.classList.toggle('is-left', !BS.pos && BS.side === 'left');
    dock.classList.toggle('is-custom', Boolean(BS.pos));
    if (BS.pos) {
      const clamped = clampPos(BS.pos);
      BS.pos = clamped;
      dock.style.left = `${clamped.x}px`;
      dock.style.top = `${clamped.y}px`;
    } else {
      dock.style.left = '';
      dock.style.top = '';
    }

    const box = boxSizeForMode();
    const anchorLeft = BS.pos ? BS.pos.x : (BS.side === 'left' ? 24 : window.innerWidth - 24 - box.width);
    const orbitOnLeft = (anchorLeft + box.width / 2) < window.innerWidth / 2;

    const railStatus = $('[data-bs-rail-status]');
    if (railStatus) {
      railStatus.textContent = BS.mode === 'seal'
        ? `方印静写中${pending.length ? ` · ${pending.length} 待审` : ''}`
        : pending.length ? `案头伴写 · ${pending.length} 笺待审` : '案头伴写 · 拖到纸上可指读';
    }

    const orbitHtml = BS.open ? `
      <div class="bs-orbit ${orbitOnLeft ? 'is-side-left' : ''} ${BS.mode === 'seal' ? 'is-seal' : ''}">
        ${orbitSlips.map((a, idx) => `
          <button type="button" class="bs-slip-item" data-bs-slip="${a.id}" style="--bs-stagger:${(orbitOnLeft ? 1 : -1) * (idx === 1 ? 10 : 0)}px;--bs-delay:${idx * 40}ms">
            <div class="bs-slip-item__copy">
              <b>${U.esc(a.title)}</b>
              <span>${U.esc(a.hint)}</span>
            </div>
            <span class="bs-tier-badge ${a.tierCls}">${a.tier}</span>
          </button>`).join('')}

        ${pending.length ? `
          <div class="bs-pending-slip">
            <button type="button" class="bs-pending-slip__h" id="bsTogglePending">
              <span>✦ 全书待审灵笺 · ${pending.length} 份</span>
              <span class="grow"></span>
              <span class="small">${BS.pendingOpen ? '收起 ▴' : '展开直达 ▾'}</span>
            </button>
            ${BS.pendingOpen ? `<div class="bs-pending-slip__list">
              ${pending.slice(0, 6).map((p, i) => `
                <button type="button" class="bs-pending-mini" data-bs-pend="${i}">
                  <span class="tag light" style="font-size:10.5px;padding:0 5px">${U.esc(p.cat)}</span>
                  <b>${U.esc(p.title)}</b>
                  <span class="small muted">${p.tier} →</span>
                </button>`).join('')}
            </div>` : ''}
          </div>` : ''}

        <form class="bs-voice-bar" id="bsPromptForm">
          <input id="bsPromptInput" type="text" placeholder="交代书灵一句（或拖我到任意纸块）…" autocomplete="off">
          <button class="btn sm light" type="submit" style="border-radius:999px">递笺</button>
        </form>

        <div class="bs-orbit-meta">
          <span>表情试看</span>
          ${[['idle', '候'], ['writing', '笔'], ['draft', '灵'], ['happy', '喜']].map(([m, l]) =>
            `<button type="button" class="${mood === m ? 'on' : ''}" data-bs-mood="${m}">${l}</button>`
          ).join('')}
          <span style="opacity:.35">|</span>
          <button type="button" id="bsSnapCorner">${BS.pos ? '归角' : BS.side === 'right' ? '移左' : '移右'}</button>
          <button type="button" id="bsToggleSeal">${BS.mode === 'seal' ? '展身' : '收印'}</button>
        </div>
      </div>` : '';

    const whisperHtml = !BS.open && BS.whisper ? `
      <div class="bs-whisper" id="bsWhisper">
        <span class="bs-whisper__tag">${U.esc(BS.whisper.badge)}</span>
        <span class="bs-whisper__text">${U.esc(BS.whisper.text)}</span>
        <button class="bs-whisper__x" type="button" id="bsWhisperX" title="收起">×</button>
      </div>` : '';

    const anchorHtml = BS.mode === 'seal' ? `
      <button type="button" class="bs-seal-btn ${mood === 'writing' ? 'is-writing' : ''}" id="bsDragAnchor" title="点击展开环身灵签 · 拖动到纸块上可指读">
        灵
        ${pending.length ? `<span class="bs-seal-btn__badge">${pending.length}</span>` : ''}
      </button>
    ` : `
      <div class="bs-avatar-wrap">
        <div class="bs-micro-bar">
          <button class="bs-micro-btn" type="button" id="bsQuickCorner" title="${BS.pos ? '归回边角' : '切换左右角'}">⇄</button>
          <button class="bs-micro-btn" type="button" id="bsQuickMin" title="沉墨静写（收为方印）">—</button>
        </div>
        <button type="button" class="bs-stage-btn" id="bsDragAnchor" title="轻点展开环身灵签 · 按住拖到正文/字段/纸牌上松手即指读">
          <div class="bs-stage is-${mood}">
            <span class="bs-stage__aura"></span>
            <div class="bs-stage__rig" id="bsRig">
              <img class="bs-stage__img" src="${U.img('spirit')}" alt="案头书灵" draggable="false">
            </div>
          </div>
          <span class="bs-pill is-${mood}">
            <i class="bs-pill__dot"></i>
            <span>${BS.coWriting ? '夹页伴写中' : MOOD_LABEL[mood]}</span>
            ${pending.length ? `<span class="bs-pill__badge">${pending.length}</span>` : ''}
          </span>
        </button>
      </div>`;

    dock.innerHTML = `${orbitHtml}${whisperHtml}${anchorHtml}`;

    /* 绑定事件 */
    const anchor = $('#bsDragAnchor', dock);
    if (anchor) {
      anchor.addEventListener('pointerdown', onAnchorPointerDown);
      anchor.addEventListener('click', () => {
        if (BS.suppressClick) return;
        BS.open = !BS.open;
        if (BS.open) BS.whisper = null;
        BS.renderDock();
      });
    }
    $('#bsQuickMin', dock)?.addEventListener('click', (e) => {
      e.stopPropagation();
      BS.mode = 'seal'; BS.open = false; savePrefs(); BS.renderDock();
    });
    $('#bsQuickCorner', dock)?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (BS.pos) BS.pos = null;
      else BS.side = BS.side === 'right' ? 'left' : 'right';
      savePrefs(); BS.renderDock();
    });
    $('#bsWhisper', dock)?.addEventListener('click', (e) => {
      if (e.target.closest('#bsWhisperX')) { BS.whisper = null; BS.renderDock(); return; }
      const fn = BS.whisper?.onClick;
      BS.whisper = null; BS.renderDock();
      if (fn) fn();
      else { BS.open = true; BS.renderDock(); }
    });
    $('#bsTogglePending', dock)?.addEventListener('click', () => { BS.pendingOpen = !BS.pendingOpen; BS.renderDock(); });
    $('#bsPromptForm', dock)?.addEventListener('submit', (e) => {
      e.preventDefault();
      BS.routePrompt($('#bsPromptInput', dock)?.value || '');
    });
    $('#bsSnapCorner', dock)?.addEventListener('click', () => {
      if (BS.pos) BS.pos = null;
      else BS.side = BS.side === 'right' ? 'left' : 'right';
      savePrefs(); BS.renderDock();
    });
    $('#bsToggleSeal', dock)?.addEventListener('click', () => {
      BS.mode = BS.mode === 'seal' ? 'desk' : 'seal';
      if (BS.mode === 'seal') BS.open = false;
      savePrefs(); BS.renderDock();
    });
    dock.querySelectorAll('[data-bs-slip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = orbitSlips.find((x) => x.id === btn.dataset.bsSlip);
        BS.open = false; BS.renderDock();
        act?.run();
      });
    });
    dock.querySelectorAll('[data-bs-pend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = pending[Number(btn.dataset.bsPend)];
        BS.open = false; BS.pendingOpen = false; BS.renderDock();
        item?.go();
      });
    });
    dock.querySelectorAll('[data-bs-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.bsMood;
        BS.manualMood = BS.manualMood === m ? null : m;
        BS.renderDock();
      });
    });
  };

  /* 拖拽停泊 + 拖放指读（Drag-to-Act）核心逻辑 */
  function onAnchorPointerDown(e) {
    if (e.button !== 0) return;
    const rect = dock.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    const origX = rect.left, origY = rect.top;
    let moved = false;
    let activeHit = null;

    const clearHit = () => {
      if (activeHit?.el) activeHit.el.classList.remove('bs-drop-target');
      activeHit = null;
      sensePill.hidden = true;
    };

    const onMove = (ev) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        BS.suppressClick = true;
        if (BS.open) { BS.open = false; BS.renderDock(); }
        dock.classList.add('is-dragging', 'is-custom');
        dock.classList.remove('is-left');
      }
      const next = clampPos({ x: origX + dx, y: origY + dy });
      BS.pos = next;
      dock.style.left = `${next.x}px`;
      dock.style.top = `${next.y}px`;

      /* 检测拖放指读目标 */
      const hit = detectDropTarget(ev.clientX, ev.clientY);
      if (hit?.el !== activeHit?.el) {
        if (activeHit?.el) activeHit.el.classList.remove('bs-drop-target');
        if (hit?.el) hit.el.classList.add('bs-drop-target');
        activeHit = hit;
      }
      if (hit) {
        sensePill.hidden = false;
        sensePill.innerHTML = `<i></i><span>${U.esc(hit.label)}</span>`;
        sensePill.style.left = `${Math.max(120, Math.min(window.innerWidth - 120, ev.clientX))}px`;
        sensePill.style.top = `${Math.max(46, ev.clientY - 26)}px`;
      } else {
        sensePill.hidden = true;
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved) {
        const droppedHit = activeHit;
        clearHit();
        dock.classList.remove('is-dragging');
        const box = boxSizeForMode();
        BS.side = (BS.pos.x + box.width / 2) < window.innerWidth / 2 ? 'left' : 'right';
        savePrefs();
        BS.renderDock();
        if (droppedHit) executeDropTarget(droppedHit);
        setTimeout(() => { BS.suppressClick = false; }, 50);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  /* 温和的鼠标距离感知注视 */
  let rafGaze = 0;
  window.addEventListener('pointermove', (e) => {
    if (document.body.classList.contains('reduce') || BS.mode !== 'desk') return;
    if (rafGaze) return;
    const cx = e.clientX, cy = e.clientY;
    rafGaze = requestAnimationFrame(() => {
      rafGaze = 0;
      const rig = document.getElementById('bsRig');
      if (!rig) return;
      const r = rig.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (cx - (r.left + r.width / 2)) / 620));
      const dy = Math.max(-1, Math.min(1, (cy - (r.top + r.height * 0.35)) / 520));
      rig.style.setProperty('--bs-gx', `${(dx * 5).toFixed(1)}px`);
      rig.style.setProperty('--bs-gy', `${(dy * 3.5).toFixed(1)}px`);
      rig.style.setProperty('--bs-gz', `${(dx * -3.0).toFixed(2)}deg`);
    });
  }, { passive: true });

  window.addEventListener('resize', () => { if (BS.pos || BS.open) BS.renderDock(); });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      BS.open = !BS.open;
      if (BS.open) BS.whisper = null;
      BS.renderDock();
      if (BS.open) setTimeout(() => $('#bsPromptInput', dock)?.focus(), 40);
    } else if (e.key === 'Escape') {
      if (sheetBackdrop.classList.contains('open')) { closeSheet(); return; }
      if (BS.open) { BS.open = false; BS.renderDock(); }
    }
  });

  document.addEventListener('click', (e) => {
    if (BS.open && !e.target.closest('#bsDock') && !e.target.closest('[data-bs-rail-toggle]')) {
      BS.open = false; BS.renderDock();
    }
    if (e.target.closest('[data-bs-rail-toggle]')) {
      if (BS.mode === 'seal') BS.mode = 'desk';
      BS.open = !BS.open; savePrefs(); BS.renderDock(); return;
    }
    const l2Btn = e.target.closest('[data-bs-l2]');
    if (l2Btn) { BS.openSheet(l2Btn.dataset.bsL2); return; }
    const l1Btn = e.target.closest('[data-bs-l1]');
    if (l1Btn) { BS.triggerChapterL1Demo(l1Btn.dataset.bsL1); return; }
  });

  BS.onViewChange = (view) => {
    BS.currentView = view;
    BS.manualMood = null;
    BS.renderDock();
    if (view === 'chapter') {
      BS.renderL1InChapter();
      BS.whisperMsg('试试把我直接拖到正文上松手「指读」，或点此铺开灵光夹页', '拖放指读', () => BS.openSheet('chapter-draft'));
    } else if (view === 'dossier') {
      BS.whisperMsg('按住我拖到任意「未落笔」字段上松手，即可原位补写', '拖放指读');
    } else if (view === 'planning') {
      BS.whisperMsg('点此铺开硫酸描图纸「灵光夹页」排卷拆章', '灵光夹页', () => BS.openSheet('planning-volumes'));
    } else if (view === 'prep') {
      BS.whisperMsg('点击沙盘上任意纸牌可原位展卷细审，悬停查看金线因果', '宣纸沙盘');
    }
  };
})();
