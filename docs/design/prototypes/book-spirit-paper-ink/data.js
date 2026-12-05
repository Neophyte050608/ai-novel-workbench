/* 规模化示例数据：字段与 Prisma schema / 前端 config 对齐，数量模拟长篇连载 */
window.D = (() => {
  let s = 20261202;
  const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const para = (pool, n) => { const bag = []; while (bag.length < n) bag.push(...[...pool].sort(() => rnd() - 0.5)); return bag.slice(0, n).join(''); };

  const sent = ['雾从海上来，带走的不只是光。', '他记得每一页书的气味，却记不起自己的生辰。', '城中钟声三响之后，所有灯都必须熄灭。', '她说话时总先看影子，再看人。', '那年冬天，天机阁闭门七十日，无人知其缘由。', '名字被雾吞掉的人，会先忘记自己的笔迹。', '他欠下的不是钱，是一段被抄错的命数。', '所有关于机枢之书的记载，都在第三卷戛然而止。', '港口的渔人说，雾里有人在念名册。', '他学会了用左手写字，因为右手已经不再属于自己。', '她把每一盏熄灭的灯都收在床底，像收着一群不肯走的客人。', '夜巡司的规矩只有一条：不许问雾里的事。'];

  /* ---------- 小说卷宗：20 个真实字段（projectInfoGroups） ---------- */
  const project = {
    title: '雾港书', subtitle: '天机阁旧事', status: 'active', language: 'zh-CN', estimatedChapters: 120, wordsPerChapter: 3200,
    genres: [{ name: '仙侠', primary: true }, { name: '悬疑' }], tags: ['群像', '慢热', '多线叙事', '史诗', '东方奇幻', '成长'],
    logline: '一个只会抄书的少年，在一座会吞掉名字的雾城里，替所有被遗忘的人找回名字。',
    summary: '天机阁的机枢之书失窃之夜，抄书人沈砚在雾港城醒来，手里握着一页不属于任何书的残章。师尊失踪，雾不散，而每翻过一页，城里就少一个人的名字。' + para(sent, 6),
    premise: '如果“被记录”才等于“存在”，那么掌握记录的人，就掌握了谁可以活下去。' + para(sent, 3),
    coreIdea: '名字是契约。书写即创造，删改即抹杀。抄书人是这世上最低微也最危险的职业。',
    mainPlot: para(sent, 46),
    intro: '',
    storySeed: '',
    worldview: para(sent, 22),
    eraBackground: '王朝末年，海禁初开，旧宗门式微，夜巡司以“清雾”为名接管沿海诸城。' + para(sent, 4),
    targetLength: '约 40 万字，分四卷；第一卷为单城悬疑，后三卷逐步扩展至中州与北境。',
    writingStyle: para(sent, 8),
    tone: '',
    pov: '第三人称有限视角，主跟沈砚；每卷末有一章换为阿雾视角。',
    protagonist: '沈砚，十九岁，天机阁外门抄书人，左手书写，记忆力异常，无法记住自己的生辰。',
  };
  const projectGroups = [
    { title: '基础信息', fields: [['title', '书名'], ['subtitle', '副标题'], ['status', '状态'], ['logline', '一句话梗概', 1], ['summary', '简介', 1]] },
    { title: '创意设定', fields: [['premise', '故事前提', 1], ['coreIdea', '核心创意', 1], ['mainPlot', '主线剧情', 1], ['intro', '介绍', 1], ['storySeed', '故事种子', 1], ['worldview', '世界观', 1], ['eraBackground', '时代背景', 1]] },
    { title: '风格与篇幅', fields: [['targetLength', '目标篇幅'], ['estimatedChapters', '预计章节'], ['wordsPerChapter', '单章字数'], ['language', '语言'], ['writingStyle', '写作风格', 1], ['tone', '基调'], ['pov', '视角'], ['protagonist', '主角']] },
  ];

  /* ---------- 人物：128 位 ---------- */
  const surnames = '沈顾裴柳林苏陆江白温谢萧秦宋叶方周许陈楚韩唐孟季纪洛云霍钟严'.split('');
  const given = '砚棠照舟晚宁临渊昭珩霜青遥川屿澜迟鸢歌越行知微衡朔芷蘅砺岑泊'.split('');
  const kinds = ['人类', '人类', '人类', '人类', '雾裔', '雾裔', '灯灵', '机关人'];
  const roles = ['同伴', '配角', '配角', '配角', '对手', '路人', '路人', '势力成员', '线索人物'];
  const lifes = ['存活', '存活', '存活', '存活', '存活', '已故', '失踪', '未知'];
  const factionNames = ['天机阁', '夜巡司', '青灯会', '临川书院', '南溟商盟', '雾裔遗族', '帝京文渊阁', '北境军府'];
  const characters = [
    { name: '沈砚', role: '主角', kind: '人类', importance: 10, lifeStatus: '存活', canonStatus: 'confirmed', faction: '天机阁' },
    { name: '阿雾', role: '主角', kind: '雾裔', importance: 9, lifeStatus: '存活', canonStatus: 'confirmed', faction: '雾裔遗族' },
    { name: '顾长庚', role: '导师', kind: '人类', importance: 9, lifeStatus: '失踪', canonStatus: 'confirmed', faction: '天机阁' },
    { name: '裴照', role: '反派', kind: '人类', importance: 9, lifeStatus: '存活', canonStatus: 'confirmed', faction: '夜巡司' },
    { name: '沈棠', role: '同伴', kind: '人类', importance: 8, lifeStatus: '存活', canonStatus: 'draft', faction: '临川书院' },
    { name: '天机阁主', role: '势力首领', kind: '人类', importance: 8, lifeStatus: '未知', canonStatus: 'confirmed', faction: '天机阁' },
    { name: '卖灯老人', role: '线索人物', kind: '灯灵', importance: 7, lifeStatus: '失踪', canonStatus: 'confirmed', faction: '青灯会' },
    { name: '柳三更', role: '同伴', kind: '人类', importance: 7, lifeStatus: '存活', canonStatus: 'confirmed', faction: '南溟商盟' },
  ];
  const used = new Set(characters.map((c) => c.name));
  while (characters.length < 128) {
    const n = pick(surnames) + pick(given) + (rnd() < 0.35 ? pick(given) : '');
    if (used.has(n)) continue; used.add(n);
    const r = rnd(), importance = r < 0.27 ? 0 : r < 0.75 ? int(1, 4) : r < 0.95 ? int(5, 7) : 8;
    characters.push({ name: n, role: importance === 0 ? '路人' : importance >= 5 ? pick(['同伴', '对手', '势力成员', '线索人物', '导师']) : pick(roles), kind: pick(kinds), importance, lifeStatus: pick(lifes), canonStatus: rnd() < 0.78 ? 'confirmed' : rnd() < 0.8 ? 'draft' : 'archived', faction: rnd() < 0.7 ? pick(factionNames) : '' });
  }
  characters.forEach((c, i) => {
    c.id = `c${i}`;
    const big = c.importance >= 7, mid = c.importance >= 3;
    c.aliases = i === 0 ? ['柳七', '阿砚'] : i === 1 ? ['提灯少女'] : i === 2 ? ['青灯先生'] : i === 3 ? ['裴司使'] : [];
    c.roleType = c.role === '主角' ? 'protagonist' : c.role === '反派' ? 'antagonist' : c.role === '导师' ? 'mentor' : c.importance >= 5 ? 'supporting' : 'minor';
    c.personality = big || rnd() < 0.6 ? para(sent, big ? 3 : 1) : '';
    c.motivation = big || rnd() < 0.5 ? para(sent, big ? 2 : 1) : '';
    c.background = big ? para(sent, i < 3 ? 18 : 7) : mid && rnd() < 0.6 ? para(sent, 2) : '';
    c.appearance = big || rnd() < 0.4 ? para(sent, 2) : '';
    c.voiceStyle = big && rnd() < 0.8 ? '说话短，常以反问收尾；紧张时会背书。' : '';
    c.arc = big ? para(sent, 4) : '';
    c.currentState = mid ? { 位置: pick(['雾港城·东市', '天机阁·藏书楼', '西港·七号码头', '临川书院', '帝京·西坊', '不明']), 情绪: pick(['警惕', '疲惫', '愤怒', '平静', '动摇']), 目标: pick(['寻找师尊', '隐藏身份', '追查残页', '保护阿雾', '回到北境']) } : null;
    c.identityCount = big ? int(2, 5) : mid ? int(0, 2) : 0;
    c.stateCount = big ? int(5, 14) : mid ? int(0, 4) : 0;
    c.identities = Array.from({ length: c.identityCount }, (_, j) => ({
      id: `${c.id}_id${j}`,
      title: ['天机阁外门抄书人', '夜巡司在册“清雾人”', '雾裔遗族后人', '临川书院旁听生', '化名“柳七”'][j % 5],
      type: j % 2 ? '隐秘身份' : '公开身份', isPublic: j % 2 === 0,
      startsAt: ['第 1 章', '第 12 章', '第 63 章', '第 31 章', '第 70 章'][j % 5],
      endsAt: j === 1 ? '第 40 章' : '', importance: Math.max(1, 9 - j), description: para(sent, 1),
    }));
    c.states = Array.from({ length: c.stateCount }, (_, j) => ({
      id: `${c.id}_st${j}`,
      stage: ['初入', '失师', '寻名', '入阁', '名册', '负伤', '反目', '北行', '雪夜', '归港', '对峙', '断灯', '无名', '终章'][j % 14],
      chapter: Math.max(1, Math.round(((j + 1) / Math.max(1, c.stateCount)) * 84)),
      location: pick(['雾港城·东市', '天机阁·藏书楼', '西港·七号码头', '帝京·西坊', '霜原']),
      emotionalState: pick(['警惕', '疲惫', '愤怒', '平静', '动摇']),
      goal: pick(['寻找师尊', '追查残页', '保护阿雾', '隐藏身份']),
      knownSecrets: j % 3 === 1 ? pick(sent) : '',
    }));
    c.updatedAt = `11-${String(int(1, 30)).padStart(2, '0')}`;
    c.firstChapter = i < 8 ? [1, 2, 1, 4, 9, 6, 1, 3][i] : int(1, 87);
  });
  const charById = Object.fromEntries(characters.map((c) => [c.id, c]));

  /* ---------- 关系：约 220 条（Relationship，含多阶段演进与证据链） ---------- */
  const relTypes = ['师徒', '同门', '敌对', '亲属', '盟友', '上下级', '爱慕', '利用', '债约', '旧识'];
  const relationships = [];
  const addRel = (a, b, type, canon = 'confirmed', strength = int(3, 9), extra = {}) => relationships.push({
    id: `r${relationships.length}`, a, b, type, label: extra.label || '', direction: extra.direction || 'bidirectional',
    canonStatus: canon, strength, isCurrent: extra.isCurrent !== undefined ? extra.isCurrent : rnd() < 0.85,
    startsAt: extra.startsAt || '', endsAt: extra.endsAt || '', description: extra.description || '',
    evidenceLabel: extra.evidenceLabel || '', evidenceChapter: extra.evidenceChapter || null, evidenceScene: extra.evidenceScene || null,
    storage: '通用关系',
  });
  addRel('c0', 'c1', '盟友', 'draft', 8, { label: '雾中同行', startsAt: '第 2 章', isCurrent: true, description: '青灯巷夜遇后被迫同行查案，各自隐瞒最核心的来历与残页下落。', evidenceLabel: '第 3 章 #3 雾中来客', evidenceChapter: 3, evidenceScene: 3 });
  addRel('c0', 'c2', '师徒', 'confirmed', 10, { label: '授业恩师', direction: 'directed', startsAt: '第 1 章', isCurrent: true, description: '顾长庚亲手教沈砚左手补录之法；失窃之夜失踪，仅留一页空白残章。' });
  addRel('c0', 'c3', '敌对', 'confirmed', 9, { label: '宵禁追捕', direction: 'directed', startsAt: '第 29 章', isCurrent: true, description: '裴照奉命清查私藏青灯与残页，将沈砚列为重点追查目标。', evidenceLabel: '第 3 章 #2 宵禁钟', evidenceChapter: 3, evidenceScene: 2 });
  addRel('c0', 'c3', '同门', 'confirmed', 6, { label: '昔日同窗', startsAt: '第 1 章', endsAt: '第 28 章', isCurrent: false, description: '早年曾在天机阁外院一同抄录旧志，后因封港旧案理念决裂。' });
  addRel('c0', 'c4', '亲属', 'confirmed', 10, { label: '失散兄妹', startsAt: '第 1 章', isCurrent: true, description: '沈砚拼命护住唯一记得自己真名的亲人，也是他不能彻底脱身的软肋。' });
  addRel('c2', 'c5', '上下级', 'confirmed', 7, { label: '阁主与失踪长老', direction: 'directed', startsAt: '第 1 章', isCurrent: true });
  addRel('c3', 'c5', '敌对', 'confirmed', 8, { label: '官府与古阁角力', startsAt: '第 4 章', isCurrent: true });
  addRel('c1', 'c6', '旧识', 'confirmed', 7, { label: '青灯暗线', startsAt: '第 2 章', isCurrent: true });
  addRel('c0', 'c7', '债约', 'draft', 6, { label: '码头船票旧债', startsAt: '第 9 章', isCurrent: true });
  addRel('c2', 'c6', '旧识', 'confirmed', 8, { label: '三十年前旧约', startsAt: '第 1 章', isCurrent: true });
  addRel('c1', 'c3', '敌对', 'draft', 8, { label: '雾裔与清雾官', startsAt: '第 3 章', isCurrent: true });
  while (relationships.length < 220) {
    const w = (c) => c.importance + 1;
    const pickW = () => { const tot = characters.reduce((t, c) => t + w(c), 0); let x = rnd() * tot; for (const c of characters) { x -= w(c); if (x <= 0) return c.id; } return 'c0'; };
    const a = pickW(), b = pickW();
    if (a === b || relationships.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))) continue;
    addRel(a, b, pick(relTypes), rnd() < 0.8 ? 'confirmed' : 'draft');
  }
  characters.forEach((c) => (c.relCount = relationships.filter((r) => r.a === c.id || r.b === c.id).length));

  /* ---------- 地点：层级树（Location.parentId） ---------- */
  const locations = [];
  const locSent = ['石阶常年潮湿，青苔一直爬到门楣。', '入夜后只有一盏灯被允许点亮。', '墙上刻满被划去的名字，新刻痕压着旧刻痕。', '海风从北面灌进来，带着盐和旧纸的味道。', '这里的人说话很轻，像怕惊动什么。', '雾最浓时，连回声都会迟一拍。', '地面铺着拆下来的旧书板，踩上去会响。', '只有持牌者能过第二道门，第三道门从未有人见过开启。', '白日喧嚣，三更之后寂然无声。', '屋檐下挂着成串的空灯笼，风一过就互相碰撞。'];
  const addLoc = (name, parent, o = {}) => {
    const id = `l${locations.length}`;
    locations.push({ id, name, parentId: parent, locationType: o.t || '建筑', narrativeRole: o.role || '', importance: o.imp ?? int(0, 6), dangerLevel: o.d || pick(['安全', '安全', '低', '中', '高']), lifecycleStatus: o.l || (rnd() < 0.86 ? '存续' : pick(['废弃', '封印', '被毁'])), visibility: o.v || pick(['公开', '公开', '隐秘', '传说']), aliases: o.a || [], canonStatus: rnd() < 0.82 ? 'confirmed' : 'draft', summary: o.s || pick(locSent), description: o.imp >= 7 ? para(locSent, 6) : rnd() < 0.5 ? para(locSent, 2) : '', environment: rnd() < 0.6 ? pick(locSent) : '', atmosphere: rnd() < 0.7 ? pick(['潮湿、低语不断', '肃穆、灯火通明', '荒凉、风声如哭', '喧嚣、鱼腥与墨香混杂']) : '', terrain: rnd() < 0.4 ? pick(['临海丘陵', '平原', '岩洞', '冻原']) : '', climate: rnd() < 0.4 ? pick(['终年多雾', '湿冷', '干燥', '极寒']) : '', accessRule: o.acc || (rnd() < 0.3 ? '需持阁中腰牌' : ''), stateCount: int(0, 5), ruleCount: int(0, 3), factionCount: int(0, 3) });
    return id;
  };
  const R1 = addLoc('南溟海域', null, { t: '区域', imp: 8, l: '存续', v: '公开', d: '中', a: ['南海', '雾海'] });
  const C1 = addLoc('雾港城', R1, { t: '城', imp: 10, l: '存续', v: '公开', d: '中', role: '第一卷主舞台', a: ['旧港', '无名城'], s: '终年有雾的港城，钟声三响之后不可点灯。' });
  const east = addLoc('东市', C1, { t: '坊区', imp: 6 }); ['青灯巷', '书肆街', '夜市', '当铺“不问”', '药王庙'].forEach((n) => addLoc(n, east, { t: '街巷' }));
  const west = addLoc('西港', C1, { t: '坊区', imp: 6 }); ['七号码头', '盐仓', '灯塔', '鱼市', '船坞'].forEach((n) => addLoc(n, west, { t: '建筑' }));
  const tj = addLoc('天机阁', C1, { t: '宗门', imp: 9, l: '存续', v: '隐秘', acc: '需持阁中腰牌，夜间不开', role: '谜团核心' });
  const lib = addLoc('藏书楼', tj, { t: '建筑', imp: 8, l: '存续', v: '隐秘', d: '中', s: '天机阁藏书之所，地上三层，地下七层；越往下，书上的名字越少。', acc: '外门弟子只可入第一层' }); const vault = addLoc('地下书库', lib, { t: '秘境', imp: 7, d: '高', v: '隐秘' }); addLoc('禁书层', vault, { t: '秘境', imp: 8, d: '致命', l: '封印', v: '传说' });
  ['机枢殿', '观星台', '抄经院', '外门宿舍'].forEach((n) => addLoc(n, tj, { t: '建筑' }));
  const yx = addLoc('夜巡司衙署', C1, { t: '建筑', imp: 7, d: '高' }); ['审讯室', '名册库'].forEach((n) => addLoc(n, yx, { t: '建筑' }));
  const isl = addLoc('白鲸岛', R1, { t: '岛屿', imp: 5 }); ['渔村', '鲸骨祠', '断崖'].forEach((n) => addLoc(n, isl, { t: '建筑' }));
  addLoc('沉船湾', R1, { t: '秘境', imp: 6, d: '高' });
  const R2 = addLoc('中州', null, { t: '区域', imp: 7 });
  const cap = addLoc('帝京', R2, { t: '城', imp: 8 }); const pal = addLoc('皇城', cap, { t: '建筑', imp: 6, d: '高', v: '隐秘' }); ['文渊阁', '东华门', '钦天监'].forEach((n) => addLoc(n, pal, { t: '建筑' })); ['西坊', '南市', '国子监'].forEach((n) => addLoc(n, cap, { t: '坊区' }));
  const lc = addLoc('临川郡', R2, { t: '城', imp: 6 }); ['临川书院', '断桥', '旧渡口', '城隍庙'].forEach((n) => addLoc(n, lc, { t: '建筑' }));
  const R3 = addLoc('北境', null, { t: '区域', imp: 6, d: '高' });
  const fr = addLoc('霜原', R3, { t: '区域', imp: 5, d: '高' }); ['冰原哨所', '雪窟', '无灯村', '北境军府'].forEach((n) => addLoc(n, fr, { t: '建筑' }));
  addLoc('无名关', R3, { t: '关隘', imp: 6, d: '中' });
  const R4 = addLoc('未定区域', null, { t: '区域', imp: 0, l: '存续', v: '公开' });
  for (let i = 0; i < 12; i++) addLoc(`待命名地点 ${i + 1}`, R4, { t: '建筑', imp: 0 });
  locations.forEach((l) => (l.children = locations.filter((x) => x.parentId === l.id).map((x) => x.id)));
  const locById = Object.fromEntries(locations.map((l) => [l.id, l]));

  /* ---------- 卷章：4 卷 96 章 ---------- */
  const volumes = [
    { id: 'v1', orderIndex: 1, title: '卷一 · 雾起', status: 'confirmed', from: 1, to: 30, summary: '雾港城单城悬疑篇：残页现世、卖灯老人失踪、夜巡司封城，沈砚与阿雾查到名册库深处。', goal: '建立世界规则「影随灯生」，确立主角与夜巡司的正面冲突。' },
    { id: 'v2', orderIndex: 2, title: '卷二 · 名册', status: 'confirmed', from: 31, to: 62, summary: '离开雾港城赴临川与帝京，追查三十年前被撕去的那一册旧名录。', goal: '揭开天机阁与帝京文渊阁的契约真相。' },
    { id: 'v3', orderIndex: 3, title: '卷三 · 灯烬', status: 'planned', from: 63, to: 88, summary: '北境霜原断灯，雾潮南下，各势力在无名关对峙。', goal: '沈砚必须决定是否改写自己的生辰记录。' },
    { id: 'v4', orderIndex: 4, title: '卷四 · 无名', status: 'planned', from: 89, to: 96, summary: '终局篇：归还所有被吞噬的名字，或是成为新的执笔人。', goal: '收束青灯、机枢之书与阿雾身世三条主线。' },
  ];
  const t1 = '残页 天机阁 迷雾初起 无名之灯 青灯巷 钟声 夜巡 抄错的命 白鲸 沉船 书肆 名册库 雾中人 七号码头 当铺 机枢 观星 断崖 渔火 回声 灯烬 旧渡 帝京 西坊 文渊 钦天 霜原 无灯村 北境 无名关'.split(' ');
  const chapters = [];
  for (let n = 1; n <= 96; n++) {
    const v = volumes.find((x) => n >= x.from && n <= x.to);
    const done = n <= 81, writing = n > 81 && n <= 87;
    const sceneCount = n <= 87 ? int(3, 6) : n <= 92 ? int(0, 2) : 0;
    const body = done ? sceneCount : writing ? int(0, sceneCount) : 0;
    const sum = done ? (rnd() < 0.9 ? sceneCount : sceneCount - 1) : writing ? int(0, body) : 0;
    const hand = done ? (rnd() < 0.85 ? sceneCount : sceneCount - 1) : writing ? int(0, sum) : 0;
    chapters.push({ n, id: `ch${n}`, volumeId: v.id, title: `${t1[(n * 7) % t1.length]}${n > 30 && n % 3 === 0 ? '（下）' : ''}`, status: done ? (rnd() < 0.85 ? 'done' : 'reviewing') : writing ? 'draft' : 'draft', sceneCount, body, sum, hand, hasCurrent: done || (writing && rnd() < 0.4), goal: n <= 92 ? para(sent, 1) : '', outline: n <= 92 ? para(sent, 2) : '', blocked: (writing && body < sceneCount) || (done && (sum < sceneCount || hand < sceneCount)), pendingDrafts: writing && rnd() < 0.5 ? int(1, 3) : 0, words: done ? int(2800, 4200) : writing ? int(0, 2600) : 0 });
  }
  chapters[2].title = '迷雾初起'; Object.assign(chapters[2], { sceneCount: 4, body: 4, sum: 3, hand: 3, blocked: true, pendingDrafts: 2, status: 'reviewing' });

  /* ---------- 卷章规划：章节计划（ChapterPlan） ---------- */
  const chapterPlans = [
    { id: 'pl1', volumeId: 'v1', orderIndex: 1, title: '第 1 章 · 机枢残页', status: 'confirmed', estimatedWords: 3400, linkedChapterId: 'ch1', goal: '开篇建立“雾港城”与“抄书人”日常，以失窃夜打破平衡。', outline: '沈砚在藏书楼抄录旧志，发现一页空白无字却带墨香的残页；子时钟声响起，师尊顾长庚只留下一盏熄灭的青灯。', conflict: '天机阁封锁消息，不许外门打听失窃案。', constraints: '不直接解释「影随灯生」全文，先让读者看到灯灭后的异常。' },
    { id: 'pl2', volumeId: 'v1', orderIndex: 3, title: '第 3 章 · 迷雾初起', status: 'confirmed', estimatedWords: 4400, linkedChapterId: 'ch3', goal: '卖灯老人消失，阿雾正式出场，夜巡司介入。', outline: '青灯巷宵禁后钟声三响，沈砚违禁点灯；少女阿雾提空灯笼出现，引他潜入夜巡司名册库边缘。', conflict: '救人会触犯夜巡司宵禁令，不救则老人名字彻底抹去。', constraints: '阿雾的影子必须比本人淡，埋入伏笔。' },
    { id: 'pl3', volumeId: 'v1', orderIndex: 31, title: '第 31 章 · 断灯出港（待开章）', status: 'planned', estimatedWords: 3600, linkedChapterId: null, goal: '第一卷收尾转场，沈砚带残页借商船离港。', outline: '七号码头大雾封航，柳三更暗中放行；裴照在灯塔上望见船尾亮着一盏青灯。', conflict: '离港就意味着放弃雾港城内仍在失踪的旧识。', constraints: '必须交代顾长庚留下的第二条线索指向临川书院。' },
    { id: 'pl4', volumeId: 'v2', orderIndex: 1, title: '第 32 章 · 临川渡口', status: 'confirmed', estimatedWords: 3200, linkedChapterId: 'ch32', goal: '引入中州风貌与沈棠的书院线。', outline: '旧渡口晨雾散尽，沈砚第一次在阳光下看到没有雾的城，却发现自己的左手字迹开始变淡。', conflict: '书院忌讳天机阁旧人，沈棠须替兄长隐瞒来历。', constraints: '对照组对比雾港与临川的灯火规矩。' },
    { id: 'pl5', volumeId: 'v2', orderIndex: 2, title: '第 63 章 · 卷二终幕预案', status: 'planned', estimatedWords: 4000, linkedChapterId: null, goal: '帝京文渊阁对质，名册真相半揭。', outline: '裴照递上三十年前的空白册，证明天机阁才是最初删去雾裔名字的一方。', conflict: '信仰崩塌与守护阿雾之间的撕裂。', constraints: '保留阁主真实立场为悬念，留到卷三。' },
    { id: 'pl6', volumeId: 'v3', orderIndex: 1, title: '第 64 章 · 霜原无灯村', status: 'planned', estimatedWords: 3500, linkedChapterId: null, goal: '进入北境主舞台，展示极寒下的无灯生存。', outline: '雪原上不用灯，人们靠刻在骨牌上的名字彼此辨认。', conflict: '北境军府与雾裔遗族的百年旧怨。', constraints: '呼应卷一卖灯老人的口音。' },
    { id: 'pl7', volumeId: null, orderIndex: 1, title: '番外构想 · 青灯老人的最后一夜', status: 'planned', estimatedWords: 2600, linkedChapterId: null, goal: '补完第一卷前的空白二十四小时。', outline: '老人去见天机阁主之前，先把一盏无芯灯交给了阿雾。', conflict: '明知名字将被抹去，仍要留下火种。', constraints: '暂不归入正文分卷。' },
    { id: 'pl8', volumeId: 'v1', orderIndex: 99, title: '废案 · 沈砚在码头被捕（已归档）', status: 'archived', estimatedWords: 3000, linkedChapterId: null, goal: '原设想第 4 章直接入狱，后改为潜入名册库，此案归档保留。', outline: '裴照当场扣押沈砚，审讯三日。', conflict: '节奏过慢，削弱主动调查感。', constraints: '' },
  ];

  /* ---------- 场景（当前章示例，字段对齐 ScenePlan / SceneSummary / SceneHandoff） ---------- */
  const scenes = [
    { id: 'sc1', chapterId: 'ch3', n: 1, title: '钟声与青灯', pov: '沈砚', loc: '青灯巷', time: '第三夜·亥时', status: 'done', canonStatus: 'confirmed', plan: true, body: true, sum: 'confirmed', hand: 'confirmed', words: 1180,
      text: '第三声钟响落进雾里的时候，巷口卖灯的老人正准备吹灭最后一盏灯。\n沈砚站在檐下没有动。城里的规矩每个人都背得熟：三响之后不得点灯，违者由夜巡司收去名字。可他分明看见，雾已经漫到了老人脚踝，老人的影子正在一点点变薄。\n“再不点，明天就没人记得你了。”沈砚低声说，左手还是按上了火折子。',
      planF: { goal: '让读者第一次直面“名字被雾带走”。', outline: '沈砚夜归，钟声三响，卖灯老人与灯一起消失。', conflict: '沈砚想留住老人，规矩不许点灯。', choice: '他点了灯。', consequence: '夜巡司记下了他的名字。', readerPromise: '老人会以某种方式回来。', readerPayoff: '', nextHook: '身后有人问：你也听见了？' } },
    { id: 'sc2', chapterId: 'ch3', n: 2, title: '提灯的少女', pov: '沈砚', loc: '青灯巷', time: '第三夜·亥时', status: 'done', canonStatus: 'confirmed', plan: true, body: true, sum: 'confirmed', hand: 'confirmed', words: 960,
      text: '火光亮起的一瞬，雾往后退了半尺。灯笼里没有油芯，提灯的少女却站在浓雾正中，连衣角都没湿。\n“你点的是青灯。”她看了一眼沈砚的左手，“天机阁的人，怎么也会帮一个将死之人续名？”',
      planF: { goal: '阿雾正式登场，展现其不怕雾的异常。', outline: '少女提空灯笼现身，点破沈砚外门抄书人身份，抛出名册库线索。', conflict: '沈砚怀疑她是夜巡司暗桩。', choice: '决定先跟她去验看名册库外墙。', consequence: '两人结成临时同盟。', readerPromise: '空灯笼的来历。', readerPayoff: '', nextHook: '名册库今夜少了一页。' } },
    { id: 'sc3', chapterId: 'ch3', n: 3, title: '雾中名册', pov: '阿雾', loc: '夜巡司衙署 / 名册库', time: '第三夜·子时', status: 'reviewing', canonStatus: 'draft', plan: true, body: true, sum: 'draft', hand: 'draft', words: 1430, aiCurrent: true,
      text: '名册库的窗纸全用桐油浸过，挡雾，也挡不住里头翻书的沙沙声。阿雾踩在湿滑的瓦背上，低头数着底下巡夜提灯的步子——七步一停，第九步回头。',
      planF: { goal: '切换阿雾视角，展示名册库内部运作与夜巡司的删名手法。', outline: '阿雾潜入名册库檐顶，目睹裴照划去老人姓名，却在角落发现沈砚的新条目。', conflict: '时间紧迫，巡卫即将换班。', choice: '拓印半页名册而非强抢。', consequence: '留下淡青色指印线索。', readerPromise: '沈砚为何早就在名册上。', readerPayoff: '', nextHook: '天亮前必须回到天机阁点卯。' } },
    { id: 'sc4', chapterId: 'ch3', n: 4, title: '天亮之前', pov: '沈砚', loc: '天机阁 / 外门宿舍', time: '第四日·寅时', status: 'draft', canonStatus: 'draft', plan: true, body: true, sum: 'none', hand: 'none', words: 870,
      text: '寅时的雾最重。沈砚推开外门宿舍的木门时，案头那页残章不知何时多出了半行湿墨，字迹像极了师尊，却又多了一分急促。',
      planF: { goal: '收束第三章，用残章新字推向第四章。', outline: '沈砚赶在点卯前归阁，发现残章自行浮字，提示「名册库第七架」。', conflict: '摘要与交接尚未完成。', choice: '把残章藏进旧经卷夹层。', consequence: '正式卷入失窃案核心。', readerPromise: '第七架藏着什么。', readerPayoff: '', nextHook: '门外传来夜巡司叩门声。' } },
  ];

  /* ---------- 故事准备（StoryPreparationWorkspace：角色目录 + 待审轮次） ---------- */
  const prepCast = [
    { key: 'cast_1', name: '林不渡', roleType: 'supporting', summary: '西港七号码头的摆渡人，只收写有姓名的纸钱，暗中替雾裔传递口信。', selected: true },
    { key: 'cast_2', name: '白衡', roleType: 'antagonist', summary: '夜巡司名册库主簿，裴照副手，坚信删去多余名字才能保住全城。', selected: true },
    { key: 'cast_3', name: '温听雨', roleType: 'mentor', summary: '临川书院掌院，三十年前曾与顾长庚同修《机枢志》。', selected: false },
    { key: 'cast_4', name: '钟离朔', roleType: 'supporting', summary: '北境军府斥候，因名字被半抹而常年失眠，携半块青灯残片南下。', selected: false },
  ];
  const prepRounds = [
    {
      id: 'round_2', kind: 'characters', createdAt: '12-05 21:40', mode: 'prepare',
      sources: [
        { id: 's1', name: '雾港书', kind: '小说卷宗', note: '主线剧情、世界观与时代背景' },
        { id: 's2', name: '沈砚 · 阿雾 · 裴照（等 12 位）', kind: '已确认人物', note: '按重要度取前 12 位详档 + 128 位姓名目录去重' },
        { id: 's3', name: '雾港城 · 天机阁 · 夜巡司衙署', kind: '已确认地点', note: '主舞台与层级结构' },
        { id: 's4', name: '影随灯生', kind: '世界规则', note: '核心代价约束' },
      ],
      drafts: [
        {
          id: 'pd1', targetType: 'story_character', status: 'pending', selected: true,
          payload: { key: 'char_linbudu', name: '林不渡', aliases: ['七号老林'], roleType: 'supporting', kind: '人类', role: '摆渡人 / 线索人物', importance: 6, personality: '沉默寡言，对钱财无动于衷，却极在意名字的读音是否准确。', motivation: '三十年前女儿的名字在海雾里消失，他守在码头只为等一艘写着她名字的纸船。', background: '原为南溟商盟舵手，海禁后留在七号码头摇渡船，熟悉潮汐与雾散的每一个时辰。', voiceStyle: '语速极慢，喜欢先报时辰再答话。', fieldStatus: { arc: { status: 'tbd', reason: '待卷二出港线确定后补全' } } },
          issues: [],
        },
        {
          id: 'pd2', targetType: 'story_character', status: 'pending', selected: true,
          payload: { key: 'char_baiheng', name: '白衡', aliases: ['白主簿'], roleType: 'antagonist', kind: '人类', role: '夜巡司名册库主簿', importance: 7, personality: '一丝不苟近乎冷酷，认为秩序高于个体存亡。', motivation: '维持雾港城三十年来不致全城失名的脆弱平衡，为此不惜亲手删名。', background: '出身帝京文渊阁抄录科，自请调任雾港城，掌管名册库第七架钥匙。', voiceStyle: '措辞像公文，极少用感叹句。', fieldStatus: {} },
          issues: [],
        },
        {
          id: 'pd3', targetType: 'story_relationship', status: 'pending', selected: true,
          endpointMap: { char_baiheng: '', c3: 'c3' },
          payload: { sourceKey: 'char_baiheng', targetKey: 'c3', relationType: '上下级', label: '司使与名册库主簿', direction: 'directed', importance: 7, description: '裴照负责外勤清雾，白衡掌管内库删名；两人彼此防备却又互相依赖。' },
          issues: [],
        },
      ],
    },
    {
      id: 'round_1', kind: 'locations', createdAt: '12-05 18:15', mode: 'add',
      sources: [
        { id: 's1', name: '雾港书', kind: '小说卷宗', note: '第一卷海港悬疑舞台' },
        { id: 's2', name: '西港 · 七号码头', kind: '已确认地点', note: '上级地点上下文' },
      ],
      drafts: [
        {
          id: 'pd4', targetType: 'story_location', status: 'pending', selected: true,
          payload: { name: '潮汐当铺（旧船底）', aliases: ['船底铺'], locationType: '建筑', parentName: '西港', narrativeRole: '地下情报交换点', importance: 5, dangerLevel: '中', visibility: '隐秘', summary: '藏在搁浅旧货船腹中的当铺，只当记忆与旧名，不当金银。', atmosphere: '湿腐木香与松烟墨混杂，退潮时才露出入口。', accessRule: '需提无芯青灯敲三下船板。', fieldStatus: { climate: { status: 'na', reason: '室内封闭空间，沿用西港气候' } } },
          issues: [],
        },
      ],
    },
  ];

  /* ---------- 其余世界档案：势力 / 物种 / 规则 / 通用设定 / 道具 / 能力 ---------- */
  const factions = [
    { id: 'f1', name: '天机阁', factionType: '隐世宗门', narrativeRole: '谜团核心', status: '存续', importance: 10, canonStatus: 'confirmed', summary: '以抄录天下万象为责的古阁，外门抄书，内门掌机枢。', ideology: '记录即存续，错抄一字胜于杀人。', goal: '寻回失窃的《机枢之书》，阻止雾潮扩散至中州。', structure: '阁主—三长老—内门执笔—外门抄书人', resources: '藏书楼十层典籍、青灯古方、各地书肆暗桩', visibility: '隐秘', members: ['沈砚（外门抄书人）', '顾长庚（失踪长老）', '天机阁主（首领）'], locations: ['天机阁', '藏书楼', '观星台'] },
    { id: 'f2', name: '夜巡司', factionType: '官府机构', narrativeRole: '主要对手', status: '存续', importance: 9, canonStatus: 'confirmed', summary: '奉朝廷之命接管沿海雾城的宵禁与名册核查机构。', ideology: '宁可删去百名，不可令一城皆空。', goal: '收缴所有私藏青灯与残页，封锁雾港城真相。', structure: '司使—主簿—夜巡提灯卫', resources: '名册库、官府兵权、桐油封雾法器', visibility: '公开', members: ['裴照（司使）', '白衡（主簿）'], locations: ['夜巡司衙署', '名册库', '审讯室'] },
    { id: 'f3', name: '青灯会', factionType: '地下互助会', narrativeRole: '民间暗线', status: '存续', importance: 7, canonStatus: 'confirmed', summary: '由失名者亲属与旧灯匠组成的民间秘密组织。', ideology: '灯不灭，名不散。', goal: '在宵禁夜暗中传递青灯，保存被夜巡司划去之人的旧谱。', structure: '无固定首领，以灯号联络', resources: '古灯作坊、巷道密网', visibility: '隐秘', members: ['卖灯老人'], locations: ['青灯巷', '当铺“不问”'] },
    { id: 'f4', name: '雾裔遗族', factionType: '族群遗脉', narrativeRole: '古老真相', status: '隐匿', importance: 8, canonStatus: 'draft', summary: '能在浓雾中行走而不失名号的古老族群后裔。', ideology: '雾非灾厄，乃被世人遗忘之海。', goal: '寻回被天机阁封印的族谱。', structure: '长老议事', resources: '雾中辨路之术、空灯笼', visibility: '传说', members: ['阿雾'], locations: ['白鲸岛', '沉船湾'] },
    { id: 'f5', name: '临川书院', factionType: '学术书院', narrativeRole: '卷二支点', status: '存续', importance: 6, canonStatus: 'confirmed', summary: '中州清流书院，暗藏三十年前与天机阁分道扬镳的旧籍。', ideology: '笔墨当为生民立命，不为权势讳言。', goal: '保护旧志残本，查明当年封港始末。', structure: '掌院—讲席—生徒', resources: '旧志碑林、士林声望', visibility: '公开', members: ['沈棠（旁听生）'], locations: ['临川书院', '临川郡'] },
    { id: 'f6', name: '南溟商盟', factionType: '海商联盟', narrativeRole: '灰色势力', status: '存续', importance: 6, canonStatus: 'confirmed', summary: '控制雾港西港航道与盐粮贸易的商帮。', ideology: '雾越大，船价越贵。', goal: '在官府海禁与夜巡司盘查间维持走私航线。', structure: '七舵主联席', resources: '商船队、七号码头、盐仓', visibility: '公开', members: ['柳三更'], locations: ['西港', '七号码头'] },
  ];
  const species = [
    { id: 'sp1', name: '雾裔', speciesType: '异族血脉', narrativeRole: '核心秘密', rarity: '极稀', status: '存续', importance: 9, canonStatus: 'confirmed', summary: '生于海雾深处的古老族群，名字不系于人间名册。', appearance: '瞳色偏浅灰，在灯下影子比常人淡三分。', lifespan: '与常人相近，约八十载', socialStructure: '小聚落散居沿海岛屿与渔村', traits: '无浓影、不畏雾寒、能听见雾中旧声', abilities: '隐名穿雾：短时间隐去自身存在感，不被夜巡司灯火探知。', visibility: '传说' },
    { id: 'sp2', name: '灯灵', speciesType: '器物生灵', narrativeRole: '线索化身', rarity: '罕见', status: '存续', importance: 7, canonStatus: 'confirmed', summary: '百年青灯吸纳执念与未散之名后化形的微灵。', appearance: '多呈提灯老人或孩童形貌，掌心常有温热火痕。', lifespan: '随灯存亡，灯碎则散', socialStructure: '独居，依附守灯人', traits: '惧水、亲墨香', abilities: '续名一炷香：燃己身灯油，暂保将逝之名不褪。', visibility: '隐秘' },
    { id: 'sp3', name: '机关人', speciesType: '造物', narrativeRole: '天机阁守卫', rarity: '少见', status: '存续', importance: 5, canonStatus: 'draft', summary: '以机枢木与刻名铜片驱动的守楼傀儡。', appearance: '关节包青铜，无面目，胸口嵌名牌。', lifespan: '铜片字迹磨尽即停', socialStructure: '听命于内门令牌', traits: '不眠不休、只认字牌不认人', abilities: '锁楼封层', visibility: '隐秘' },
  ];
  const rules = [
    { id: 'rl1', title: '影随灯生', ruleType: '世界法则', category: '命名与存在', priority: '核心硬规则', status: 'confirmed', importance: 10, canonStatus: 'confirmed', summary: '雾港城中，凡入夜后名字被雾浸染者，唯借灯火映出实影方可保名。', condition: '钟声三响、海雾漫过脚踝之后。', effect: '灯火所照三尺内，名字暂不被雾吞噬，记忆不散。', cost: '灯灭三日，点灯者自身名字开始从旁人记忆里褪色。', exception: '雾裔与无芯青灯不受油尽之限。', violationConsequence: '若强行替已被名册库划去之人续灯，反噬将加倍落回执灯人。', visibility: '隐秘' },
    { id: 'rl2', title: '三响宵禁令', ruleType: '城邦律法', category: '社会秩序', priority: '高', status: 'confirmed', importance: 8, canonStatus: 'confirmed', summary: '夜巡司颁布的雾港城铁律，钟声三响后民宅商铺一律熄灯闭户。', condition: '每日亥时三响钟落。', effect: '减少雾中“借灯引魂”导致的连片失名事故。', cost: '城中夜间陷入绝对黑暗，孤立无援者无从求助。', exception: '持夜巡司赤牌与天机阁内门腰牌者。', violationConsequence: '违禁点灯者即时登记入名册库，重者收押审讯室。', visibility: '公开' },
    { id: 'rl3', title: '书写即契约', ruleType: '术法铁律', category: '天机抄录', priority: '核心硬规则', status: 'confirmed', importance: 9, canonStatus: 'confirmed', summary: '凡在《机枢之书》或同源残页上落墨成句者，世间因果必随之偏转。', condition: '须以特制松烟墨与执笔人真心所信之语书写。', effect: '可补回被遗忘的名字，或令既定事件产生裂隙。', cost: '每改写一处他人因果，执笔人必遗忘一段同等重量的自身记忆。', exception: '纯抄录既有事实不触发反噬。', violationConsequence: '伪造不存在的生平会导致字迹反噬成黑雾，吞噬执笔人右手。', visibility: '传说' },
    { id: 'rl4', title: '名册不可双录', ruleType: '机构铁则', category: '名册管理', priority: '中', status: 'draft', importance: 6, canonStatus: 'draft', summary: '同一人之真名在夜巡司名册库中仅容一页，重录必有一页自焚。', condition: '名册登记或补录时。', effect: '防止冒名顶替与死而复生者混入城中。', cost: '化名者极易在查验时暴露。', exception: '尚未写明。', violationConsequence: '旧页化灰，当事人在城中失去一切户籍凭证。', visibility: '隐秘' },
  ];
  const worldItems = [
    { id: 'wi1', name: '机枢抄录体系', type: 'system', importance: 9, canonStatus: 'confirmed', summary: '天机阁将天下人、地、事分作九等录册的记录制度。', content: '天机阁分外门抄录、内门校勘、阁主封缄三阶。凡入册者须核对三方证言，方盖朱印归档；未经核对者仅以淡墨记于副册，随时可删。', visibility: '隐秘', tags: '天机阁、正史、抄录' },
    { id: 'wi2', name: '三十年前封港旧案', type: 'history', importance: 9, canonStatus: 'confirmed', summary: '海禁初开前夜，雾港城一夜之间消失三百余户姓名的悬案。', content: '官府卷宗只留“海瘴骤起”四字，临川书院旧志则隐约提及当夜天机阁闭门七十日，此后夜巡司正式驻港。', visibility: '隐秘', tags: '历史、伏笔' },
    { id: 'wi3', name: '雾港听钟俗', type: 'culture', importance: 6, canonStatus: 'confirmed', summary: '港城百姓傍晚听钟报时、入夜互喊乳名以确认安在的习俗。', content: '老一辈相信大名易被雾记走，夜里家里人只喊小名或排行，天明后再对着门牌念一遍真名。', visibility: '公开', tags: '民俗、雾港城' },
    { id: 'wi4', name: '失名症', type: 'concept', importance: 8, canonStatus: 'confirmed', summary: '被雾或删名波及后，先忘笔迹、再忘亲友、最终无人记得其存在的渐进现象。', content: '初起时手写自己名字总少一笔；七日后镜中面目模糊；满月之后，连官府户籍上的墨迹也会褪成空白。', visibility: '隐秘', tags: '核心设定' },
    { id: 'wi5', name: '沿海清雾税制', type: 'social_system', importance: 5, canonStatus: 'draft', summary: '夜巡司向商船与坊市征收的灯油与名册维护税。', content: '每船入港须缴三成灯油税，换取一张可通行三日的红名签。', visibility: '公开', tags: '官府、经济' },
  ];
  const storyItems = [
    { id: 'it1', name: '机枢残页', itemType: '典籍残卷', narrativeRole: '主线引子', importance: 10, canonStatus: 'confirmed', summary: '不属于任何现有典籍的空白宣纸，浸雾不湿，遇真名自显湿墨。', origin: '疑似撕自失窃的《机枢之书》终卷。', appearance: '巴掌大小，边缘有极细金缮补痕。', function: '感知附近即将褪去的名字，并允许执笔人补写一句。', effect: '补写成功可令失名者重被世人记起。', cost: '每次落墨，持有者遗忘一段最珍视的往事。', limitation: '每月初一、十五雾最浓时方可落笔，其余时候字迹不留。', owner: '沈砚', location: '天机阁 / 外门宿舍', lifecycleStatus: '存续', visibility: '传说' },
    { id: 'it2', name: '无芯青灯', itemType: '古灯法器', narrativeRole: '阿雾随身器物', importance: 9, canonStatus: 'confirmed', summary: '无油无芯却能在浓雾里透出冷青微光的旧提灯。', origin: '青灯会初代灯匠所铸，后交予阿雾。', appearance: '八角竹骨，素绢蒙面，提手系一缕褪色朱绳。', function: '照出隐藏在雾中的旧名与残影。', effect: '逼退浓雾半尺，令灯下之人暂免失名。', cost: '照见他人执念越多，灯身越重。', limitation: '在烈日下形同凡物，且无法攻击实体。', owner: '阿雾', location: '青灯巷', lifecycleStatus: '存续', visibility: '隐秘' },
    { id: 'it3', name: '夜巡赤牌', itemType: '官府信物', narrativeRole: '通行证', importance: 6, canonStatus: 'confirmed', summary: '夜巡司司使亲签的朱漆木牌。', origin: '夜巡司衙署铸发。', appearance: '赤木镀铜边，背面刻持牌人真名。', function: '宵禁后通行全城，调阅外库名册。', effect: '震慑寻常雾障。', cost: '持牌人真名须押在名册库主簿处。', limitation: '离雾港城三十里即失效。', owner: '裴照', location: '夜巡司衙署', lifecycleStatus: '存续', visibility: '公开' },
  ];
  const abilities = [
    { id: 'ab1', name: '左手补录', abilityType: '抄录异能', narrativeRole: '主角核心能力', importance: 9, canonStatus: 'confirmed', summary: '沈砚以左手书写时，能还原被涂抹或褪去的旧字迹。', condition: '须目睹残痕或听闻当事人口述真名。', effect: '在纸上重现已消失的墨迹，短暂接通其背后记忆片段。', cost: '使用过度会导致左手冰冷麻木、短期失忆。', limitation: '只能还原“曾经存在过”的记录，不能凭空捏造。', source: '师尊顾长庚秘传 + 沈砚天生异常记忆', progression: '初阶复原字迹 → 中阶听见落笔时的声音 → 高阶借残页续名', countermeasure: '强光与官府镇墨印可打断感知。', visibility: '隐秘' },
    { id: 'ab2', name: '雾中辨影', abilityType: '血脉感知', narrativeRole: '阿雾能力', importance: 8, canonStatus: 'confirmed', summary: '通过观察人的影子浓淡，判断其名字还剩几分稳固。', condition: '须在有光或有雾的环境下直视目标足下。', effect: '提前三日察觉将要失名之人，也能识破伪名伪装。', cost: '看久了会分不清活人与旧魂。', limitation: '完全无影的雾裔同行无法被测算。', source: '雾裔血脉', progression: '随年岁自然觉醒', countermeasure: '站在完全漆黑无灯处则无影可观。', visibility: '隐秘' },
    { id: 'ab3', name: '朱笔删名', abilityType: '禁术', narrativeRole: '反派压迫手段', importance: 8, canonStatus: 'confirmed', summary: '在名册库原册上以朱笔划去某人姓名，令其迅速被全城遗忘。', condition: '须掌握目标真名、生辰及一缕旧物气息，并于名册库内施展。', effect: '目标在一夜之间丧失所有社会关系与旁人记忆。', cost: '执笔者须承担“错删反噬”，每删一人须封存一段自身情感。', limitation: '对未曾入册之人（如阿雾）完全无效。', source: '帝京文渊阁密传', progression: '单名删改 → 整户抹除', countermeasure: '以《机枢之书》原页覆写可逆转。', visibility: '传说' },
  ];

  /* ---------- 分类目录（Genre / Tag）与模型接入配置 ---------- */
  const taxonomy = {
    genres: ['仙侠', '悬疑', '志怪', '科幻', '奇幻', '言情', '历史', '武侠'],
    tags: ['群像', '慢热', '多线叙事', '史诗', '东方奇幻', '成长', '单元剧', '推理', '克系微恐'],
  };
  const provider = {
    configured: true,
    type: 'magpie',
    baseUrl: 'http://127.0.0.1:3425/v1',
    gatewayKey: '',
    model: 'claude-sonnet-4-6',
    timeoutMs: 180000,
    detectedVersion: 'Magpie 0.14.2',
    connectionState: 'detected',
    models: [
      { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6（推荐 · 长文与结构化稳定）' },
      { id: 'claude-opus-4-8', label: 'Claude Opus 4.8（深度构思与复杂设定）' },
      { id: 'gemini-3-pro', label: 'Gemini 3 Pro（大上下文检索）' },
      { id: 'gpt-5', label: 'GPT-5（通用构思）' },
    ],
    lastTest: { ok: true, latencyMs: 640, at: '今天 22:18' },
  };

  /* ---------- 书灵推演台（六阶因果生长流 + 骨架排盘 + 跨实体因果联动包） ---------- */
  const studio = {
    stages: [
      { id: 'dossier', num: '一', title: '立意卷宗', desc: '确立书名、核心创意、主线剧情、文风与篇幅', status: 'done', badge: '已落印 · 17/20', live: true,
        diagnosis: '卷宗主体已落定，尚有「介绍」「故事种子」「基调」3 项未落笔；随时可在此或卷宗页原地唤灵补齐。',
        nextHint: '卷宗已足够支撑世界法则与群像推演，建议推进至「二 · 世界法则与舆图」或「三 · 群像与关系网」。',
        intents: [['补全空白项', '围绕雾与名字意象补齐介绍、故事种子与基调'], ['深化主线冲突', '强化第一卷到第三卷的代价升级与反转'], ['重新构思主线', '提出一条不以失窃夜开篇的替代主线']],
        contexts: [
          { id: 'ctx_p1', kind: '卷宗', name: '核心创意 · 书写即契约', on: true },
          { id: 'ctx_p2', kind: '卷宗', name: '主线剧情（46 句）', on: true },
          { id: 'ctx_p3', kind: '标签', name: '仙侠 · 悬疑 · 群像', on: true },
        ],
        skeleton: [
          { id: 'sk_d1', kind: 'dossier_field', kindLabel: '卷宗字段', glyph: '卷', title: '介绍（intro）', role: '面向读者的核心钩子', note: '聚焦“替被雾吞掉名字的人重新落墨”的情感牵引。', selected: true },
          { id: 'sk_d2', kind: 'dossier_field', kindLabel: '卷宗字段', glyph: '卷', title: '故事种子（storySeed）', role: '一句画面感极强的起点', note: '空白残页上自己渗出未出生之人的名字。', selected: true },
          { id: 'sk_d3', kind: 'dossier_field', kindLabel: '卷宗字段', glyph: '卷', title: '基调（tone）', role: '全书情绪温度', note: '清冷悬疑之下留有克制的温柔与人情。', selected: true },
        ],
      },
      { id: 'world', num: '二', title: '世界法则与舆图', desc: '联动生成世界硬规则、对立势力、地点层级树、物种与核心器物', status: 'pending', badge: '3 项待审 · 联动包', live: false, roadmap: '阶 ② 路线图',
        diagnosis: '已有 5 个势力、3 条规则、80+ 地点。检测到西港暗线缺乏独立反派组织与隐秘据点，适合一次推演「势力 + 地点 + 规则」因果联动包。',
        nextHint: '采用西港暗线联动包后，可直接进入「三 · 群像与关系网」为该势力配齐首领与卧底人物。',
        intents: [['因果联动包（势+地+界）', '设计盘踞在西港沉船区的地下走私残页组织，配隐秘据点与帮中禁规'], ['扩充地点舆图树', '在西港与白鲸岛之间补充 3 处高危秘境与过渡建筑'], ['检查规则与代价冲突', '核查现有硬规则之间是否存在设定漏洞或代价过轻']],
        contexts: [
          { id: 'ctx_w1', kind: '卷宗', name: '世界观 · 海禁与海雾', on: true },
          { id: 'ctx_w2', kind: '规则', name: '影随灯生（硬规则）', on: true },
          { id: 'ctx_w3', kind: '势力', name: '天机阁 / 夜巡司 / 青灯会', on: true },
          { id: 'ctx_w4', kind: '地点', name: '雾港城 · 西港 / 沉船湾', on: true },
        ],
        skeleton: [
          { id: 'sk_w1', kind: 'faction', kindLabel: '势力 · 印信', glyph: '势', title: '暗潮社', role: '西港地下残页掮客', note: '专收失名者遗物与盗抄残页，与夜巡司暗通款曲，又忌惮天机阁。', selected: true, links: ['据点 → [本轮] 沉船暗坞', '受制约 → [正史] 夜巡司'] },
          { id: 'sk_w2', kind: 'location', kindLabel: '地点 · 舆图', glyph: '地', title: '沉船暗坞', role: '西港下辖隐秘秘境', note: '退潮两刻钟才露出的搁浅巨船龙骨腹地，专做残页拍卖。', selected: true, links: ['隶属上级 → [正史] 西港', '归属势力 → [本轮] 暗潮社'] },
          { id: 'sk_w3', kind: 'rule', kindLabel: '规则 · 律令', glyph: '界', title: '潮契不可背', role: '地下契约反噬规则', note: '以失名者旧物立契，违约者会在下次大雾时最先听见自己名字被念出。', selected: true, links: ['关联势力 → [本轮] 暗潮社', '关联地点 → [本轮] 沉船暗坞'] },
          { id: 'sk_w4', kind: 'item', kindLabel: '器物 · 器物签', glyph: '器', title: '听雾螺', role: '暗潮社联络器物', note: '贴耳可听三里内浓雾中的钟声与脚步，代价是失聪半日。', selected: false, links: ['持有势力 → [本轮] 暗潮社'] },
        ],
      },
      { id: 'cast', num: '三', title: '群像与关系网', desc: '先排角色编排骨架，再流式展开人物档案与双人关系网', status: 'pending', badge: '3 项待审', live: true,
        diagnosis: '当前已确认人物 128 位（核心 6 位），夜巡司内库与西港码头线尚缺关键中层对手与内应。已就绪一轮 3 项待审草案。',
        nextHint: '确认这批人物与关系后，即可带着完整群像进入「四 · 卷纲与章纲」排布第一卷高潮。',
        intents: [['先排角色骨架（cast）', '补充西港码头与夜巡司内库的 2 名关键人物及与裴照的关系'], ['联动包（人+关系+势力）', '围绕暗潮社生成社主、潜伏内应与主角沈砚的三方张力'], ['补全已有空缺人物', '为重要度 5+ 但缺动机与语言风格的人物补齐设定'], ['从已写正文提取人物', '扫描第 1–3 章正文，提取尚未建档的新出场角色']],
        contexts: [
          { id: 'ctx_c1', kind: '卷宗', name: '主角 · 沈砚 / 主线剧情', on: true },
          { id: 'ctx_c2', kind: '人物', name: '裴照（夜巡司司使）', on: true },
          { id: 'ctx_c3', kind: '人物', name: '阿雾（雾裔少女）', on: true },
          { id: 'ctx_c4', kind: '势力', name: '夜巡司 · 名册库', on: true },
          { id: 'ctx_c5', kind: '规则', name: '影随灯生 / 残页留痕', on: false },
        ],
        skeleton: [
          { id: 'sk_c1', kind: 'character', kindLabel: '人物 · 名帖', glyph: '人', title: '白衡', role: '夜巡司名册库主簿 · 对手', note: '一丝不苟的秩序信徒，掌管内库删名权，与裴照互相防备。', selected: true, links: ['隶属 → [正史] 夜巡司', '关系 → [正史] 裴照'] },
          { id: 'sk_c2', kind: 'character', kindLabel: '人物 · 名帖', glyph: '人', title: '林渡舟', role: '西港渡工 · 线索人物', note: '只在退潮夜摆渡失名者家眷，嘴里藏着三十年前封港旧事。', selected: true, links: ['出没 → [正史] 西港', '关系 → [正史] 沈砚'] },
          { id: 'sk_c3', kind: 'relationship', kindLabel: '关系 · 金线', glyph: '络', title: '白衡 ↔ 裴照（上下级/暗斗）', role: '外勤清雾与内库删名的权责裂隙', note: '裴照怀疑白衡私留名册底稿，白衡忌惮裴照擅断封城。', selected: true, links: ['端点甲 → [本轮] 白衡', '端点乙 → [正史] 裴照'] },
        ],
      },
      { id: 'planning', num: '四', title: '卷纲与章纲', desc: '按卷生成章节节拍、冲突推进与伏笔埋设/收束线', status: 'ready', badge: '4 卷 · 待推演', live: false, roadmap: '阶 ④ 路线图',
        diagnosis: '卷一已有 30 章骨架，但第 4–6 章（名册库潜入 → 封港听证）章纲尚未细化，且「少女无影」伏笔尚未标明收束章。',
        nextHint: '确认第 4–6 章章纲后，可一键转正章节并进入「五 · 场景拆解」排戏。',
        intents: [['推演后续 3 章章纲', '承接第 3 章名册库余波，设计第 4–6 章递增冲突与一次假线索反转'], ['规划整卷四幕结构', '为「卷二 · 名册」规划起承转合与 4 个大事件节点'], ['检查伏笔收束缺口', '扫描所有已开启未收束的伏笔，建议安排在卷一末的章节']],
        contexts: [
          { id: 'ctx_pl1', kind: '卷纲', name: '卷一 · 雾起（单城悬疑）', on: true },
          { id: 'ctx_pl2', kind: '正史摘要', name: '第 3 章 · 迷雾初起（已确认）', on: true },
          { id: 'ctx_pl3', kind: '伏笔', name: '悬而未决：少女的影子比本人淡', on: true },
          { id: 'ctx_pl4', kind: '人物', name: '沈砚 / 阿雾 / 裴照 / 白衡', on: true },
        ],
        skeleton: [
          { id: 'sk_pl1', kind: 'chapter_plan', kindLabel: '章纲 · 卷一', glyph: '纲', title: '第 4 章 · 暗室抄录', role: '潜入与第一次正面试探', note: '沈砚与阿雾潜入名册库外廊，撞见白衡夜审失名记录，发现顾长庚名字被朱笔圈起而非划去。', selected: true, links: ['承接 → 第 3 章交接', '出场 → 沈砚 · 阿雾 · 白衡'] },
          { id: 'sk_pl2', kind: 'chapter_plan', kindLabel: '章纲 · 卷一', glyph: '纲', title: '第 5 章 · 七号盐仓', role: '线索分岔与假叛徒陷阱', note: '追查卖灯老人旧灯匣至西港盐仓，引出暗潮社眼线，裴照带夜巡卫合围码头。', selected: true, links: ['地点 → 西港 · 盐仓', '开启伏笔 → 盐仓底的旧船票'] },
          { id: 'sk_pl3', kind: 'chapter_plan', kindLabel: '章纲 · 卷一', glyph: '纲', title: '第 6 章 · 熄灯令下', role: '卷一中段小高潮与代价兑现', note: '全城提前宵禁，沈砚为保阿雾被迫第一次使用「左手补录」，付出忘却幼年记忆的代价。', selected: true, links: ['规则代价 → 左手补录', '收束伏笔 → 残页渗墨条件'] },
        ],
      },
      { id: 'scenes', num: '五', title: '场景拆解', desc: '将章节计划拆分为 3–5 场节奏戏牌（视角、地点、冲突、下场钩子）', status: 'ready', badge: '第 4 章待拆', live: false, roadmap: '阶 ⑤ 路线图',
        diagnosis: '第 4 章《暗室抄录》已具章纲，尚未拆出场景序列。拆解后可直接写入章节写作流，逐场让书灵起草正文。',
        nextHint: '采用场景序列后，点任意一场即可进入「六 · 执笔与记忆闭环」流式写正文。',
        intents: [['按章纲拆 4 场戏牌', '把第 4 章拆为 4 场：潜入准备 → 外廊遇阻 → 名册惊变 → 脱身留钩'], ['切换双视角交替', '让第 2 场切阿雾视角，强化雾中辨影的悬疑压迫感'], ['压缩节奏合并冗余场', '把过长的铺垫压缩进 1000 字内直奔冲突']],
        contexts: [
          { id: 'ctx_sc1', kind: '章纲', name: '第 4 章 · 暗室抄录', on: true },
          { id: 'ctx_sc2', kind: '上一场交接', name: '#4 天亮之前：必须交代名册库位置', on: true },
          { id: 'ctx_sc3', kind: '地点', name: '夜巡司衙署 · 名册库（危险：高）', on: true },
          { id: 'ctx_sc4', kind: '能力', name: '雾中辨影 / 左手补录', on: true },
        ],
        skeleton: [
          { id: 'sk_sc1', kind: 'scene_plan', kindLabel: '戏牌 #1', glyph: '场', title: '雨檐借牌', role: 'POV 沈砚 · 青灯巷 → 衙署偏门', note: '借柳三更渠道伪造外廊腰牌，敲定若三刻钟未出便熄灯撤离。', selected: true },
          { id: 'sk_sc2', kind: 'scene_plan', kindLabel: '戏牌 #2', glyph: '场', title: '无影过廊', role: 'POV 阿雾 · 名册库外廊', note: '阿雾以「雾中辨影」避开巡卫，却察觉库内有一盏不该亮着的青灯。', selected: true },
          { id: 'sk_sc3', kind: 'scene_plan', kindLabel: '戏牌 #3', glyph: '场', title: '朱圈旧名', role: 'POV 沈砚 · 名册库第七架', note: '窥见白衡用朱笔圈住顾长庚之名——师尊未死，而是主动注销了户籍。', selected: true },
          { id: 'sk_sc4', kind: 'scene_plan', kindLabel: '戏牌 #4', glyph: '场', title: '钟响三声', role: 'POV 沈砚 · 衙署后墙', note: '宵禁钟提前敲响，退路被裴照堵死，阿雾第一次直呼白衡旧名。', selected: true },
        ],
      },
      { id: 'writing', num: '六', title: '执笔与记忆闭环', desc: '在章节执笔台按场景计划流式写正文，完稿后自动提炼摘要、交接与记忆碎片', status: 'ready', badge: '第 3 章执笔中', live: false, roadmap: '阶 ⑥ 路线图',
        diagnosis: '第 3 章《迷雾初起》已有 4 场：#1、#2 已入正史，#3 摘要待确认，#4 尚缺摘要与交接。可直接进入章节执笔台体验「流式起草正文 + 一键提炼摘要/交接/记忆」。',
        nextHint: '点击下方按钮直达第 3 章场景写作流，体验完整的 AI 起草与落印闭环。',
        intents: [],
        contexts: [
          { id: 'ctx_wr1', kind: '当前章节', name: '第 3 章 · 迷雾初起（4 场）', on: true },
          { id: 'ctx_wr2', kind: '硬阻塞', name: '#4 天亮之前缺摘要与交接', on: true },
        ],
        skeleton: [],
      },
    ],
    /* 预置因果联动包待审草案（阶 ② 世界法则与舆图） */
    worldBundleDrafts: [
      {
        id: 'wb_f1', targetType: 'story_faction', status: 'pending', selected: true,
        links: ['据点 → [本轮] 沉船暗坞', '规则 → [本轮] 潮契不可背'],
        payload: { name: '暗潮社', factionType: '地下掮客', narrativeRole: '西港灰色暗线', status: '存续', visibility: '隐秘', importance: 7, summary: '盘踞西港沉船区的地下交易网，专倒卖失名者旧物、盗抄残页与伪造腰牌。', ideology: '名字会褪色，唯有旧物与契约不骗人。', goal: '抢在夜巡司清雾前拿到《机枢之书》残页，向帝京买家竞价。' },
      },
      {
        id: 'wb_l1', targetType: 'story_location', status: 'pending', selected: true,
        links: ['隶属上级 → [正史] 西港', '归属势力 → [本轮] 暗潮社'],
        payload: { name: '沉船暗坞', aliases: ['旧龙骨市'], locationType: '秘境', parentName: '西港', narrativeRole: '地下残页黑市', importance: 6, dangerLevel: '高', visibility: '隐秘', summary: '借一艘百年搁浅海船腹腔改建的地下暗坞，每逢大退潮方露出一丈宽水门。', atmosphere: '咸湿桐油味混着炭火香，四周垂满无字白幡。', accessRule: '须持暗潮社铜筹或一件仍有墨香的失名旧物。' },
      },
      {
        id: 'wb_r1', targetType: 'story_rule', status: 'pending', selected: true,
        links: ['约束势力 → [本轮] 暗潮社', '生效地点 → [本轮] 沉船暗坞'],
        payload: { title: '潮契不可背', ruleType: '地下契约律', category: '禁忌与交易', priority: '高', status: '生效', importance: 7, summary: '在沉船暗坞以失名者旧物立下的口头契约，会随潮雾烙在双方影子上。', condition: '双方共触旧物并报出各自真名一字。', effect: '契成之后，海雾自动为交易双方遮蔽夜巡司耳目三日。', cost: '违约者下次遇大雾时，会最先听见雾中有人念出自己的全名。', violationConsequence: '三夜之内名字加速褪去，连至亲亦不复相识。' },
      },
    ],
    planDrafts: [],
    sceneDrafts: [],
  };

  /* ---------- 跨实体与专表关系（全域因果网：FactionMembership / FactionRelation / LocationFaction / FactionRule / Relationship） ---------- */
  const locIdOf = (name) => (locations.find((l) => l.name === name) || locations[0]).id;
  const entityLinks = [
    /* 人物 ↔ 势力（专表：势力成员 FactionMembership） */
    { id: 'el1', sourceType: 'character', sourceId: 'c0', targetType: 'faction', targetId: 'f1', type: '成员', label: '外门抄书人', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力成员', description: '沈砚在天机阁外门抄录典籍三年，唯独从未见过内门第七层。' },
    { id: 'el2', sourceType: 'character', sourceId: 'c2', targetType: 'faction', targetId: 'f1', type: '长老', label: '失踪长老', direction: 'directed', strength: 9, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力成员', description: '执掌天机阁抄录规矩的长老，失窃之夜人间蒸发。' },
    { id: 'el3', sourceType: 'character', sourceId: 'c5', targetType: 'faction', targetId: 'f1', type: '领袖', label: '天机阁主', direction: 'directed', strength: 10, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力成员', description: '统领天机阁内外门，亲下追查残页之令。' },
    { id: 'el4', sourceType: 'character', sourceId: 'c3', targetType: 'faction', targetId: 'f2', type: '领袖', label: '夜巡司司使', direction: 'directed', strength: 10, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力成员', description: '奉朝廷之命执掌雾港城宵禁与名册核查。' },
    { id: 'el5', sourceType: 'character', sourceId: 'c1', targetType: 'faction', targetId: 'f4', type: '成员', label: '雾裔遗孤', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 2 章', endsAt: '', canonStatus: 'draft', storage: '势力成员', description: '身上流着雾裔血脉，却未曾向沈砚明言所属遗族。' },
    { id: 'el6', sourceType: 'character', sourceId: 'c6', targetType: 'faction', targetId: 'f3', type: '成员', label: '青灯巷守灯人', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力成员', description: '借售卖旧灯之名，在宵禁夜暗中传递失名者旧谱。' },
    /* 人物 ↔ 器物 / 规则 / 地点（通用多态 Relationship） */
    { id: 'el7', sourceType: 'character', sourceId: 'c0', targetType: 'story_item', targetId: 'it1', type: '持有', label: '醒来握在手中', direction: 'directed', strength: 10, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '通用关系', description: '失窃之夜醒来时唯一带出的空白残页，靠近名册库会自行发烫。', evidenceLabel: '第 3 章 #4 天亮之前', evidenceChapter: 3, evidenceScene: 4 },
    { id: 'el8', sourceType: 'character', sourceId: 'c1', targetType: 'story_item', targetId: 'it2', type: '持有', label: '随身空灯笼', direction: 'directed', strength: 9, isCurrent: true, startsAt: '第 2 章', endsAt: '', canonStatus: 'confirmed', storage: '通用关系', description: '无油无芯却能在浓雾中照出残影的古灯。', evidenceLabel: '第 3 章 #3 雾中来客', evidenceChapter: 3, evidenceScene: 3 },
    { id: 'el9', sourceType: 'character', sourceId: 'c3', targetType: 'story_item', targetId: 'it3', type: '持有', label: '司使通行赤牌', direction: 'directed', strength: 7, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '通用关系', description: '夜巡司宵禁通行与调阅名册凭证。' },
    { id: 'el10', sourceType: 'character', sourceId: 'c0', targetType: 'world_rule', targetId: 'rl3', type: '受约束', label: '落墨失忆代价', direction: 'directed', strength: 9, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '通用关系', description: '每次在残页上改写他人因果，沈砚必遗忘同等重量的自身往事。' },
    { id: 'el11', sourceType: 'character', sourceId: 'c0', targetType: 'location', targetId: locIdOf('藏书楼'), type: '常驻', label: '外门抄录处', direction: 'directed', strength: 7, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '通用关系', description: '日常抄录典籍之所，仅被允许进入第一层。' },
    { id: 'el12', sourceType: 'character', sourceId: 'c1', targetType: 'location', targetId: locIdOf('青灯巷'), type: '出没', label: '雾夜现身地', direction: 'directed', strength: 7, isCurrent: true, startsAt: '第 2 章', endsAt: '', canonStatus: 'draft', storage: '通用关系', description: '每逢浓雾三更常在青灯巷尽头现身。' },
    /* 势力 ↔ 势力（专表：势力关系 FactionRelation） */
    { id: 'el13', sourceType: 'faction', sourceId: 'f1', targetType: 'faction', targetId: 'f2', type: '敌对', label: '古阁与官府暗斗', direction: 'bidirectional', strength: 9, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力关系', description: '天机阁保名续书，夜巡司删名封雾，双方理念水火不容。' },
    { id: 'el14', sourceType: 'faction', sourceId: 'f2', targetType: 'faction', targetId: 'f3', type: '敌对', label: '清雾追捕', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力关系', description: '夜巡司视青灯会私传古灯为违禁乱源，屡次夜搜青灯巷。' },
    { id: 'el15', sourceType: 'faction', sourceId: 'f1', targetType: 'faction', targetId: 'f5', type: '旧识', label: '三十年前分道', direction: 'bidirectional', strength: 6, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力关系', description: '三十年前曾同修《机枢志》，封港旧案后各自隐匿旧籍。' },
    { id: 'el16', sourceType: 'faction', sourceId: 'f1', targetType: 'faction', targetId: 'f4', type: '敌对', label: '封印族谱旧怨', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'draft', storage: '势力关系', description: '天机阁曾将雾裔族谱封入禁书层，埋下百年因果。' },
    { id: 'el17', sourceType: 'faction', sourceId: 'f2', targetType: 'faction', targetId: 'f6', type: '利用', label: '海禁盘查与暗通', direction: 'bidirectional', strength: 6, isCurrent: true, startsAt: '第 5 章', endsAt: '', canonStatus: 'draft', storage: '势力关系', description: '表面严查海运，暗里借商盟船队转运朝廷密函。' },
    /* 势力 ↔ 地点（专表：地点势力 LocationFaction） */
    { id: 'el18', sourceType: 'faction', sourceId: 'f1', targetType: 'location', targetId: locIdOf('天机阁'), type: '据点', label: '宗门总坛', direction: 'directed', strength: 10, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '地点势力', description: '天机阁立足雾港城的核心总坛，内藏藏书楼十层。' },
    { id: 'el19', sourceType: 'faction', sourceId: 'f2', targetType: 'location', targetId: locIdOf('夜巡司衙署'), type: '据点', label: '执掌名册库', direction: 'directed', strength: 10, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '地点势力', description: '全城宵禁调度与名册库所在。' },
    { id: 'el20', sourceType: 'faction', sourceId: 'f3', targetType: 'location', targetId: locIdOf('青灯巷'), type: '据点', label: '民间联络暗网', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '地点势力', description: '巷道密布灯号，是青灯会暗中护名之地。' },
    { id: 'el21', sourceType: 'faction', sourceId: 'f6', targetType: 'location', targetId: locIdOf('西港'), type: '控制', label: '掌控航道盐仓', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '地点势力', description: '控制西港七号码头与盐粮航道。' },
    /* 势力 ↔ 规则（专表：势力规则 FactionRule） */
    { id: 'el22', sourceType: 'faction', sourceId: 'f2', targetType: 'world_rule', targetId: 'rl2', type: '维护', label: '宵禁令执法人', direction: 'directed', strength: 9, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力规则', description: '每日亥时三响钟落后全城巡查熄灯。' },
    { id: 'el23', sourceType: 'faction', sourceId: 'f1', targetType: 'world_rule', targetId: 'rl3', type: '维护', label: '天机抄录铁律', direction: 'directed', strength: 10, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力规则', description: '天机阁严禁外门伪造因果，只准如实抄录。' },
    { id: 'el24', sourceType: 'faction', sourceId: 'f3', targetType: 'world_rule', targetId: 'rl1', type: '利用', label: '借青灯护真名', direction: 'directed', strength: 8, isCurrent: true, startsAt: '第 1 章', endsAt: '', canonStatus: 'confirmed', storage: '势力规则', description: '利用「影随灯生」硬规则为濒临失名者续灯保影。' },
  ];

  /* ---------- 灵光待审关系候选（Ghost Overlay：来自书灵推演台 & 章节执笔提炼） ---------- */
  const relDrafts = [
    {
      id: 'rd1', status: 'pending', source: '书灵推演台 · 阶 ③',
      sourceType: 'character', sourceId: 'c3', targetType: 'character', targetId: 'c7',
      type: '利用', label: '西港航道暗线', direction: 'directed', strength: 7, startsAt: '第 6 章',
      description: '裴照私下默许柳三更夜间靠港，换取西港失名异动与私灯流向的情报。',
      storage: '通用关系',
    },
    {
      id: 'rd2', status: 'pending', source: '章节执笔 · 第 3 章提炼',
      sourceType: 'character', sourceId: 'c0', targetType: 'character', targetId: 'c6',
      type: '旧识', label: '目睹老人名字褪色', direction: 'bidirectional', strength: 7, startsAt: '第 3 章',
      description: '沈砚在名册库第七架亲眼见到卖灯老人姓名自行褪色，成为追查删名真相的直接导火索。',
      evidenceLabel: '第 3 章 #3 雾中来客', evidenceChapter: 3, evidenceScene: 3,
      storage: '通用关系',
    },
    {
      id: 'rd3', status: 'pending', source: '书灵推演台 · 阶 ②',
      sourceType: 'faction', sourceId: 'f3', targetType: 'faction', targetId: 'f4',
      type: '盟友', label: '无芯青灯秘约', direction: 'bidirectional', strength: 8, startsAt: '第 2 章',
      description: '青灯会初代灯匠曾受雾裔遗族指点铸成无芯青灯，两方暗中互保。',
      storage: '势力关系',
    },
  ];

  /* ---------- 记忆（Fact.type 计数，按章） ---------- */
  const factCounts = { plot: 214, character: 389, world: 167, relationship: 142, item: 58, location: 96, custom: 21 };

  return {
    project, projectGroups, characters, charById, relationships, relTypes, entityLinks, relDrafts, locations, locById,
    volumes, chapters, chapterPlans, scenes, factCounts, factionNames,
    prepCast, prepRounds, studio, factions, species, rules, worldItems, storyItems, abilities,
    taxonomy, provider, para, sent, int, pick,
  };
})();
