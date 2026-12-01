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
    c.personality = big || rnd() < 0.6 ? para(sent, big ? 3 : 1) : '';
    c.motivation = big || rnd() < 0.5 ? para(sent, big ? 2 : 1) : '';
    c.background = big ? para(sent, i < 3 ? 18 : 7) : mid && rnd() < 0.6 ? para(sent, 2) : '';
    c.appearance = big || rnd() < 0.4 ? para(sent, 2) : '';
    c.voiceStyle = big && rnd() < 0.8 ? '说话短，常以反问收尾；紧张时会背书。' : '';
    c.arc = big ? para(sent, 4) : '';
    c.currentState = mid ? { 位置: pick(['雾港城·东市', '天机阁·藏书楼', '西港·七号码头', '临川书院', '帝京·西坊', '不明']), 情绪: pick(['警惕', '疲惫', '愤怒', '平静', '动摇']), 目标: pick(['寻找师尊', '隐藏身份', '追查残页', '保护阿雾', '回到北境']) } : null;
    c.identityCount = big ? int(2, 5) : mid ? int(0, 2) : 0;
    c.stateCount = big ? int(5, 14) : mid ? int(0, 4) : 0;
    c.updatedAt = `11-${String(int(1, 30)).padStart(2, '0')}`;
    c.firstChapter = i < 8 ? [1, 2, 1, 4, 9, 6, 1, 3][i] : int(1, 87);
  });
  const charById = Object.fromEntries(characters.map((c) => [c.id, c]));

  /* ---------- 关系：约 220 条（Relationship） ---------- */
  const relTypes = ['师徒', '同门', '敌对', '亲属', '盟友', '上下级', '爱慕', '利用', '债约', '旧识'];
  const relationships = [];
  const addRel = (a, b, type, canon = 'confirmed', strength = int(3, 9)) => relationships.push({ id: `r${relationships.length}`, a, b, type, canonStatus: canon, strength, isCurrent: rnd() < 0.85 });
  addRel('c0', 'c1', '盟友', 'draft', 8); addRel('c0', 'c2', '师徒', 'confirmed', 10); addRel('c0', 'c3', '敌对', 'confirmed', 9); addRel('c0', 'c4', '亲属', 'confirmed', 10);
  addRel('c2', 'c5', '上下级'); addRel('c3', 'c5', '敌对'); addRel('c1', 'c6', '旧识'); addRel('c0', 'c7', '债约', 'draft'); addRel('c2', 'c6', '旧识'); addRel('c1', 'c3', '敌对', 'draft');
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
  const volumes = [{ id: 'v1', title: '卷一 · 雾起', from: 1, to: 30 }, { id: 'v2', title: '卷二 · 名册', from: 31, to: 62 }, { id: 'v3', title: '卷三 · 灯烬', from: 63, to: 88 }, { id: 'v4', title: '卷四 · 无名', from: 89, to: 96 }];
  const t1 = '残页 天机阁 迷雾初起 无名之灯 青灯巷 钟声 夜巡 抄错的命 白鲸 沉船 书肆 名册库 雾中人 七号码头 当铺 机枢 观星 断崖 渔火 回声 灯烬 旧渡 帝京 西坊 文渊 钦天 霜原 无灯村 北境 无名关'.split(' ');
  const chapters = [];
  for (let n = 1; n <= 96; n++) {
    const v = volumes.find((x) => n >= x.from && n <= x.to);
    const done = n <= 81, writing = n > 81 && n <= 87;
    const sceneCount = n <= 87 ? int(3, 6) : n <= 92 ? int(0, 2) : 0;
    const body = done ? sceneCount : writing ? int(0, sceneCount) : 0;
    const sum = done ? (rnd() < 0.9 ? sceneCount : sceneCount - 1) : writing ? int(0, body) : 0;
    const hand = done ? (rnd() < 0.85 ? sceneCount : sceneCount - 1) : writing ? int(0, sum) : 0;
    chapters.push({ n, id: `ch${n}`, volumeId: v.id, title: `${t1[(n * 7) % t1.length]}${n > 30 && n % 3 === 0 ? '（下）' : ''}`, status: done ? (rnd() < 0.85 ? 'done' : 'reviewing') : writing ? 'draft' : 'draft', sceneCount, body, sum, hand, hasCurrent: done || (writing && rnd() < 0.4), goal: n <= 92 ? para(sent, 1) : '', blocked: (writing && body < sceneCount) || (done && (sum < sceneCount || hand < sceneCount)), pendingDrafts: writing && rnd() < 0.5 ? int(1, 3) : 0, words: done ? int(2800, 4200) : writing ? int(0, 2600) : 0 });
  }
  chapters[2].title = '迷雾初起'; Object.assign(chapters[2], { sceneCount: 4, body: 4, sum: 3, hand: 3, blocked: true, pendingDrafts: 2, status: 'reviewing' });

  /* ---------- 场景（当前章示例，字段对齐 ScenePlan / SceneSummary / SceneHandoff） ---------- */
  const scenes = [
    { n: 1, title: '钟声与青灯', pov: '沈砚', loc: '青灯巷', time: '第三夜·亥时', plan: true, body: true, sum: 'confirmed', hand: 'confirmed', words: 1180,
      planF: { goal: '让读者第一次直面“名字被雾带走”。', outline: '沈砚夜归，钟声三响，卖灯老人与灯一起消失。', conflict: '沈砚想留住老人，规矩不许点灯。', choice: '他点了灯。', consequence: '夜巡司记下了他的名字。', readerPromise: '老人会以某种方式回来。', readerPayoff: '', nextHook: '身后有人问：你也听见了？' } },
    { n: 2, title: '提灯的少女', pov: '沈砚', loc: '青灯巷', time: '第三夜·亥时', plan: true, body: true, sum: 'confirmed', hand: 'confirmed', words: 960 },
    { n: 3, title: '雾中名册', pov: '阿雾', loc: '夜巡司衙署 / 名册库', time: '第三夜·子时', plan: true, body: true, sum: 'draft', hand: 'draft', words: 1430, aiCurrent: true },
    { n: 4, title: '天亮之前', pov: '沈砚', loc: '天机阁 / 外门宿舍', time: '第四日·寅时', plan: true, body: true, sum: 'none', hand: 'none', words: 870 },
  ];

  /* ---------- 记忆（Fact.type 计数，按章） ---------- */
  const factCounts = { plot: 214, character: 389, world: 167, relationship: 142, item: 58, location: 96, custom: 21 };

  return { project, projectGroups, characters, charById, relationships, relTypes, locations, locById, volumes, chapters, scenes, factCounts, factionNames, para, sent, int, pick };
})();
