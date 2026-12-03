import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const genres = [
  ['东方玄幻', 'eastern-fantasy'],
  ['仙侠', 'xianxia'],
  ['武侠', 'wuxia'],
  ['都市', 'urban'],
  ['科幻', 'sci-fi'],
  ['悬疑', 'mystery'],
  ['历史', 'historical'],
  ['奇幻', 'fantasy'],
  ['轻小说', 'light-novel'],
];

const tags = [
  ['热血', 'hot-blooded'],
  ['爽文', 'power-fantasy'],
  ['无女主', 'no-heroine'],
  ['群像', 'ensemble'],
  ['逆袭', 'comeback'],
  ['系统', 'system'],
  ['种田', 'slice-of-life-building'],
  ['权谋', 'political-intrigue'],
  ['慢热', 'slow-burn'],
  ['海雾悬疑', 'fog-harbor-mystery'],
  ['时间循环', 'time-loop'],
];

const sample = {
  projectId: 'sample-fog-harbor-project',
  volumeIds: ['sample-fog-harbor-volume-1', 'sample-fog-harbor-volume-2'],
  chapterPrefix: 'sample-fog-harbor-c',
  scenePrefix: 'sample-fog-harbor-s',
  characterIds: {
    linyan: 'sample-fog-harbor-character-linyan',
    aluo: 'sample-fog-harbor-character-aluo',
  },
  locationIds: {
    harbor: 'sample-fog-harbor-location-harbor',
    lighthouse: 'sample-fog-harbor-location-lighthouse',
  },
};

const chapterSeeds = [
  ['01', 0, 1, '第1章 失踪灯塔守夜人', '雾港凌晨出现无人值守的红灯，林砚接到父亲十年前留下的同频电报。', '林砚回到雾港，发现灯塔钟房里藏着母亲失踪前的潮汐簿。'],
  ['02', 0, 2, '第2章 潮声里的黑匣子', '主角打开黑匣子，意识到每次潮声变慢都会抹去一段镇民记忆。', '黑匣子记录了三次不存在的事故，阿洛第一次对林砚说谎。'],
  ['03', 0, 3, '第3章 旧船厂的蓝火', '追查蓝火来源，同时把矿灯会与灯塔失踪案绑定在同一条因果线上。', '旧船厂留下的蓝火不是燃烧，而是被改写的时间残影。'],
  ['04', 0, 4, '第4章 雾钟敲响十三次', '让林砚在救人和保留证据之间做第一次不可逆选择，并把雾港规则从悬疑线索推进为人物代价。', '雾钟第十三响后，码头地图多出一条本不该存在的栈桥；林砚救下落水孩子，却失去完整取证机会。'],
  ['05', 1, 5, '第5章 灯塔下的第二座城', '进入潮汐夹层，揭示雾港地下城与母亲研究的真实关系。', '林砚在地下城看见少年时代的父亲，并确认有人主动维持循环。'],
  ['06', 1, 6, '第6章 白鲸邮差', '把童话式意象落回悬疑主线：白鲸邮差带来的信会改变收信人的选择。', '白鲸邮差投递了未来的退稿信，提示林砚不要相信自己的结案报告。'],
  ['07', 1, 7, '第7章 逆潮审判', '让矿灯会公开审判林砚，逼出阿洛与父亲阵营的真实立场。', '阿洛承认自己守护的不是灯塔，而是灯塔里被困住的人。'],
  ['08', 1, 8, '第8章 黎明前熄灯', '收束上半部悬念，以主动熄灯换取一次重写结局的机会。', '林砚熄灭主灯，雾港第一次迎来没有钟声的清晨。'],
] as const;

const sceneSeeds = [
  ['01', 1, '归港红灯', '林砚返乡抵达雾港码头，确认旧灯塔红灯在无人值守时仍按同频电报闪烁。', '凌晨四点四十', true, true, true, true],
  ['02', 2, '钟房盐花', '林砚进入旧灯塔钟房，发现守夜人铺位空着，墙上盐花组成母亲留下的潮汐坐标。', '凌晨五点', true, true, true, true],
  ['03', 3, '潮汐簿暗格', '阿洛阻止林砚拆钟，林砚从钟座暗格取出潮汐簿并发现母亲失踪前最后一页。', '清晨五点一刻', true, true, true, true],
  ['04', 4, '守夜人来信', '同频电报再次响起，林砚读到父亲十年前写给自己的来信，决定留下调查而不是报警离港。', '日出前十分钟', true, true, true, true],
] as const;

async function seedTaxonomy() {
  for (const [index, [name, slug]] of genres.entries()) {
    await prisma.genre.upsert({
      where: { slug },
      create: { name, slug, orderIndex: index },
      update: { name, orderIndex: index, isEnabled: true },
    });
  }

  for (const [index, [name, slug]] of tags.entries()) {
    await prisma.tag.upsert({
      where: { slug },
      create: { name, slug, orderIndex: index },
      update: { name, orderIndex: index, isEnabled: true },
    });
  }
}

async function seedSampleNovel() {
  const [mysteryGenre, sciFiGenre] = await Promise.all([
    prisma.genre.findUniqueOrThrow({ where: { slug: 'mystery' } }),
    prisma.genre.findUniqueOrThrow({ where: { slug: 'sci-fi' } }),
  ]);
  const sampleTags = await prisma.tag.findMany({ where: { slug: { in: ['ensemble', 'slow-burn', 'fog-harbor-mystery', 'time-loop'] } } });

  await prisma.project.upsert({
    where: { id: sample.projectId },
    create: {
      id: sample.projectId,
      title: '雾港第十三响',
      subtitle: '一部可直接进入章节工作台的示例小说',
      status: 'active',
      logline: '雾港每逢第十三声钟响，就会抹去一个人的记忆；返乡调查员林砚必须在救人和留下证据之间不断选择。',
      summary: '林砚回到被海雾封住的港口小镇，追查母亲失踪与灯塔钟声的关联。潮汐簿、黑匣子、矿灯会和白鲸邮差把雾港推向一次又一次被改写的清晨。',
      premise: '当一座港口城市用钟声维持记忆边界，唯一听见第十三响的人要如何证明真相？',
      coreIdea: '悬疑调查推进世界规则，人物选择承担规则代价。',
      mainPlot: '林砚从灯塔守夜人失踪案入手，逐步发现雾港用潮汐和钟声封存旧灾难；阿洛既是向导也是看守，他的隐瞒让真相更接近但代价更重。',
      storySeed: '旧灯塔、潮汐簿、被改写的记忆、海雾中的第十三声钟。',
      worldview: '雾港的潮汐会短暂折叠时间，灯塔钟声负责把异常记忆重新压回日常。',
      targetLength: '约 20 万字',
      estimatedChapters: 48,
      wordsPerChapter: 3500,
      writingStyle: '冷雾感、悬疑推进、人物选择带出设定，不用旁白直接解释规则。',
      tone: '克制、潮湿、带一点童话式惊悚',
      pov: '第三人称有限视角',
      protagonist: '林砚',
    },
    update: {
      title: '雾港第十三响',
      subtitle: '一部可直接进入章节工作台的示例小说',
      status: 'active',
      logline: '雾港每逢第十三声钟响，就会抹去一个人的记忆；返乡调查员林砚必须在救人和留下证据之间不断选择。',
      summary: '林砚回到被海雾封住的港口小镇，追查母亲失踪与灯塔钟声的关联。潮汐簿、黑匣子、矿灯会和白鲸邮差把雾港推向一次又一次被改写的清晨。',
      premise: '当一座港口城市用钟声维持记忆边界，唯一听见第十三响的人要如何证明真相？',
      coreIdea: '悬疑调查推进世界规则，人物选择承担规则代价。',
      mainPlot: '林砚从灯塔守夜人失踪案入手，逐步发现雾港用潮汐和钟声封存旧灾难；阿洛既是向导也是看守，他的隐瞒让真相更接近但代价更重。',
      storySeed: '旧灯塔、潮汐簿、被改写的记忆、海雾中的第十三声钟。',
      worldview: '雾港的潮汐会短暂折叠时间，灯塔钟声负责把异常记忆重新压回日常。',
      targetLength: '约 20 万字',
      estimatedChapters: 48,
      wordsPerChapter: 3500,
      writingStyle: '冷雾感、悬疑推进、人物选择带出设定，不用旁白直接解释规则。',
      tone: '克制、潮湿、带一点童话式惊悚',
      pov: '第三人称有限视角',
      protagonist: '林砚',
      deletedAt: null,
    },
  });

  await prisma.projectGenre.deleteMany({ where: { projectId: sample.projectId } });
  await prisma.projectGenre.createMany({
    data: [
      { projectId: sample.projectId, genreId: mysteryGenre.id, isPrimary: true },
      { projectId: sample.projectId, genreId: sciFiGenre.id, isPrimary: false },
    ],
    skipDuplicates: true,
  });
  await prisma.projectTag.deleteMany({ where: { projectId: sample.projectId } });
  if (sampleTags.length) {
    await prisma.projectTag.createMany({ data: sampleTags.map((tag) => ({ projectId: sample.projectId, tagId: tag.id })), skipDuplicates: true });
  }

  await prisma.character.upsert({
    where: { id: sample.characterIds.linyan },
    create: { id: sample.characterIds.linyan, projectId: sample.projectId, name: '林砚', kind: 'protagonist', role: '返乡调查员', motivation: '查清母亲失踪与雾港钟声的关系', importance: 100, canonStatus: 'confirmed' },
    update: { name: '林砚', kind: 'protagonist', role: '返乡调查员', motivation: '查清母亲失踪与雾港钟声的关系', importance: 100, canonStatus: 'confirmed', deletedAt: null },
  });
  await prisma.character.upsert({
    where: { id: sample.characterIds.aluo },
    create: { id: sample.characterIds.aluo, projectId: sample.projectId, name: '阿洛', kind: 'supporting', role: '灯塔看守人的养子', motivation: '守住灯塔里被困住的人', importance: 88, canonStatus: 'confirmed' },
    update: { name: '阿洛', kind: 'supporting', role: '灯塔看守人的养子', motivation: '守住灯塔里被困住的人', importance: 88, canonStatus: 'confirmed', deletedAt: null },
  });
  await prisma.location.upsert({
    where: { id: sample.locationIds.harbor },
    create: { id: sample.locationIds.harbor, projectId: sample.projectId, name: '雾港码头', locationType: 'harbor', narrativeRole: '第十三响显形现场', summary: '海雾最重的旧码头，会在特定钟声后出现不存在的栈桥。', importance: 90, canonStatus: 'confirmed' },
    update: { name: '雾港码头', locationType: 'harbor', narrativeRole: '第十三响显形现场', summary: '海雾最重的旧码头，会在特定钟声后出现不存在的栈桥。', importance: 90, canonStatus: 'confirmed', deletedAt: null },
  });
  await prisma.location.upsert({
    where: { id: sample.locationIds.lighthouse },
    create: { id: sample.locationIds.lighthouse, projectId: sample.projectId, name: '旧灯塔钟房', locationType: 'lighthouse', narrativeRole: '记忆边界装置', summary: '钟芯藏有潮汐簿和林砚母亲留下的刻字。', importance: 95, canonStatus: 'confirmed' },
    update: { name: '旧灯塔钟房', locationType: 'lighthouse', narrativeRole: '记忆边界装置', summary: '钟芯藏有潮汐簿和林砚母亲留下的刻字。', importance: 95, canonStatus: 'confirmed', deletedAt: null },
  });

  await prisma.volume.upsert({
    where: { id: sample.volumeIds[0] },
    create: { id: sample.volumeIds[0], projectId: sample.projectId, title: '上卷：雾港来信', orderIndex: 1, summary: '林砚返乡并确认雾港记忆异常。' },
    update: { title: '上卷：雾港来信', orderIndex: 1, summary: '林砚返乡并确认雾港记忆异常。', deletedAt: null },
  });
  await prisma.volume.upsert({
    where: { id: sample.volumeIds[1] },
    create: { id: sample.volumeIds[1], projectId: sample.projectId, title: '下卷：潮汐回声', orderIndex: 2, summary: '地下城与灯塔循环浮出水面。' },
    update: { title: '下卷：潮汐回声', orderIndex: 2, summary: '地下城与灯塔循环浮出水面。', deletedAt: null },
  });

  for (const [id, volumeIndex, orderIndex, title, goal, summary] of chapterSeeds) {
    const chapterId = `${sample.chapterPrefix}${id}`;
    const versionId = `${chapterId}-version`;
    await prisma.chapter.upsert({
      where: { id: chapterId },
      create: { id: chapterId, projectId: sample.projectId, volumeId: sample.volumeIds[volumeIndex], title, plannedTitle: title.replace(/^第\d+章 /, ''), goal, summary, orderIndex, status: orderIndex <= 3 ? 'done' : orderIndex <= 6 ? 'draft' : 'reviewing' },
      update: { volumeId: sample.volumeIds[volumeIndex], title, plannedTitle: title.replace(/^第\d+章 /, ''), goal, summary, orderIndex, status: orderIndex <= 3 ? 'done' : orderIndex <= 6 ? 'draft' : 'reviewing', deletedAt: null },
    });
    if (orderIndex !== 7) {
      await prisma.chapterVersion.upsert({
        where: { id: versionId },
        create: { id: versionId, chapterId, source: 'user', content: `${title}\n\n这一章已有稳定正文，用于在章节导航中呈现真实的创作进度。${summary}`, changeSummary: '示例小说 seed 正文。' },
        update: { content: `${title}\n\n这一章已有稳定正文，用于在章节导航中呈现真实的创作进度。${summary}`, changeSummary: '示例小说 seed 正文。' },
      });
      await prisma.chapter.update({ where: { id: chapterId }, data: { currentVersionId: versionId } });
    } else {
      await prisma.chapter.update({ where: { id: chapterId }, data: { currentVersionId: null } });
    }
  }

  const focusChapterId = `${sample.chapterPrefix}01`;
  const sceneIds = sceneSeeds.map(([id]) => `${sample.scenePrefix}${id}`);
  for (const [id, orderIndex, title, goal, storyTimeLabel, hasPlan, hasVersion, hasSummary, hasHandoff] of sceneSeeds) {
    const sceneId = `${sample.scenePrefix}${id}`;
    const nextSceneId = sceneIds[orderIndex] ?? null;
    const planId = `${sceneId}-plan`;
    const versionId = `${sceneId}-version`;
    await prisma.scene.upsert({
      where: { id: sceneId },
      create: { id: sceneId, projectId: sample.projectId, chapterId: focusChapterId, title, goal, orderIndex, status: orderIndex <= 2 ? 'done' : orderIndex === 3 ? 'writing' : 'planned', storyTimeLabel, povCharacterId: sample.characterIds.linyan, primaryLocationId: orderIndex === 2 ? sample.locationIds.lighthouse : sample.locationIds.harbor, canonStatus: 'confirmed' },
      update: { chapterId: focusChapterId, title, goal, orderIndex, status: orderIndex <= 2 ? 'done' : orderIndex === 3 ? 'writing' : 'planned', storyTimeLabel, povCharacterId: sample.characterIds.linyan, primaryLocationId: orderIndex === 2 ? sample.locationIds.lighthouse : sample.locationIds.harbor, canonStatus: 'confirmed', deletedAt: null },
    });
    if (hasPlan) {
      await prisma.scenePlan.upsert({
        where: { id: planId },
        create: { id: planId, projectId: sample.projectId, chapterId: focusChapterId, sceneId, title: `${title} · 场景计划`, goal, outline: `先给出可见行动：${goal}；中段用潮声异常切断退路；结尾留下能推动下一场的物证。`, conflict: orderIndex === 2 ? '阿洛既像盟友又像看守，她阻止拆钟的理由不能完全说出口。' : '证据越完整，林砚越可能错过救人的时机。', choice: '让林砚用侦探式行动推进信息，但用情感代价决定场景落点。', consequence: '下一场必须让选择造成可见损失。', readerPromise: '读者应同时得到一个线索和一个更大的不安。', readerPayoff: '潮汐簿的记录必须在场景末尾被验证或推翻。', nextHook: '钟芯内侧出现母亲留下的刻字。', orderIndex, canonStatus: 'confirmed' },
        update: { chapterId: focusChapterId, sceneId, title: `${title} · 场景计划`, goal, outline: `先给出可见行动：${goal}；中段用潮声异常切断退路；结尾留下能推动下一场的物证。`, conflict: orderIndex === 2 ? '阿洛既像盟友又像看守，她阻止拆钟的理由不能完全说出口。' : '证据越完整，林砚越可能错过救人的时机。', choice: '让林砚用侦探式行动推进信息，但用情感代价决定场景落点。', consequence: '下一场必须让选择造成可见损失。', readerPromise: '读者应同时得到一个线索和一个更大的不安。', readerPayoff: '潮汐簿的记录必须在场景末尾被验证或推翻。', nextHook: '钟芯内侧出现母亲留下的刻字。', orderIndex, canonStatus: 'confirmed', deletedAt: null },
      });
    }
    if (hasVersion) {
      await prisma.sceneVersion.upsert({
        where: { id: versionId },
        create: { id: versionId, projectId: sample.projectId, chapterId: focusChapterId, sceneId, source: 'user', content: `雾从海面压过来时，${title}里的灯一盏盏矮下去。林砚把潮汐簿夹在大衣里，纸页却像浸过盐水一样发冷。她听见钟声，第十响、第十一响、第十二响，最后一声迟迟没有落下。阿洛站在灯塔阴影里，说：如果你现在回头，今晚发生过的事还能只是一场梦。`, changeSummary: '强化雾港质感与林砚的选择压力。' },
        update: { chapterId: focusChapterId, sceneId, content: `雾从海面压过来时，${title}里的灯一盏盏矮下去。林砚把潮汐簿夹在大衣里，纸页却像浸过盐水一样发冷。她听见钟声，第十响、第十一响、第十二响，最后一声迟迟没有落下。阿洛站在灯塔阴影里，说：如果你现在回头，今晚发生过的事还能只是一场梦。`, changeSummary: '强化雾港质感与林砚的选择压力。', deletedAt: null },
      });
    }
    if (hasSummary) {
      await prisma.sceneSummary.upsert({
        where: { id: `${sceneId}-summary` },
        create: { id: `${sceneId}-summary`, projectId: sample.projectId, chapterId: focusChapterId, sceneId, sceneVersionId: hasVersion ? versionId : null, summary: `${title}推进了“雾钟十三响”线索，并让林砚确认记忆边界正在被改写。`, keyEvents: ['雾钟十三响', '潮汐簿记录变化'], characterChanges: { 林砚: '从旁观调查转为主动试探雾港规则' }, newFacts: ['雾钟声并非所有人都能听见'], canonStatus: 'confirmed', createdBy: 'seed' },
        update: { chapterId: focusChapterId, sceneId, sceneVersionId: hasVersion ? versionId : null, summary: `${title}推进了“雾钟十三响”线索，并让林砚确认记忆边界正在被改写。`, keyEvents: ['雾钟十三响', '潮汐簿记录变化'], characterChanges: { 林砚: '从旁观调查转为主动试探雾港规则' }, newFacts: ['雾钟声并非所有人都能听见'], canonStatus: 'confirmed', createdBy: 'seed', deletedAt: null },
      });
    }
    if (hasHandoff) {
      await prisma.sceneHandoff.upsert({
        where: { id: `${sceneId}-handoff` },
        create: { id: `${sceneId}-handoff`, projectId: sample.projectId, chapterId: focusChapterId, sceneId, sceneVersionId: hasVersion ? versionId : null, nextSceneId, readerKnows: ['读者知道雾钟声与潮汐簿改写有关'], actualChanges: ['林砚掌握了钟声只对特定人群生效的证据'], openQuestions: ['阿洛为什么能预判钟芯被拆？'], nextSceneMust: ['下一场必须让林砚面对取证与救人的二选一'], riskNotes: ['不能只解释设定，必须让选择造成可见损失'], canonStatus: 'confirmed', createdBy: 'seed' },
        update: { chapterId: focusChapterId, sceneId, sceneVersionId: hasVersion ? versionId : null, nextSceneId, readerKnows: ['读者知道雾钟声与潮汐簿改写有关'], actualChanges: ['林砚掌握了钟声只对特定人群生效的证据'], openQuestions: ['阿洛为什么能预判钟芯被拆？'], nextSceneMust: ['下一场必须让林砚面对取证与救人的二选一'], riskNotes: ['不能只解释设定，必须让选择造成可见损失'], canonStatus: 'confirmed', createdBy: 'seed', deletedAt: null },
      });
    }
    await prisma.scene.update({ where: { id: sceneId }, data: { currentPlanId: hasPlan ? planId : null, currentVersionId: hasVersion ? versionId : null } });
  }

  const focusVersionId = `${focusChapterId}-assembled-version`;
  await prisma.chapterVersion.upsert({
    where: { id: focusVersionId },
    create: { id: focusVersionId, chapterId: focusChapterId, source: 'user', content: '林砚回到雾港时，灯塔红灯在无人值守的钟房里一明一灭。她循着父亲十年前留下的同频电报走进盐雾，发现守夜人的铺位空着，钟座暗格里压着母亲失踪前的潮汐簿。阿洛劝她天亮前离开，潮汐簿却在第十三道红光下渗出新墨：守夜人不是失踪，而是被雾港从所有人的记忆里撤走了。', changeSummary: '由四个首章场景装配，形成默认进入即可评估的真实样章。' },
    update: { content: '林砚回到雾港时，灯塔红灯在无人值守的钟房里一明一灭。她循着父亲十年前留下的同频电报走进盐雾，发现守夜人的铺位空着，钟座暗格里压着母亲失踪前的潮汐簿。阿洛劝她天亮前离开，潮汐簿却在第十三道红光下渗出新墨：守夜人不是失踪，而是被雾港从所有人的记忆里撤走了。', changeSummary: '由四个首章场景装配，形成默认进入即可评估的真实样章。' },
  });
  await prisma.chapter.update({ where: { id: focusChapterId }, data: { currentVersionId: focusVersionId } });
  const focusSummaryId = 'sample-fog-harbor-c01-summary';
  await prisma.chapterSummary.upsert({
    where: { id: focusSummaryId },
    create: { id: focusSummaryId, projectId: sample.projectId, chapterId: focusChapterId, chapterVersionId: focusVersionId, summary: '林砚回到雾港追查失踪灯塔守夜人，确认旧灯塔红灯仍按父亲留下的同频电报闪烁；她在钟房暗格找到母亲失踪前的潮汐簿，并决定留下调查雾港如何抹去人的存在。', keyEvents: ['林砚返乡进入雾港', '旧灯塔红灯无人值守仍亮起', '钟座暗格出现潮汐簿', '父亲十年前的来信要求她不要报警离港'], characterChanges: { 林砚: '从被动返乡变成主动调查守夜人失踪案', 阿洛: '以向导身份出现但明显隐瞒灯塔规则' }, newFacts: ['红灯与同频电报相关', '潮汐簿能记录被雾港抹去的存在', '守夜人失踪案连接林砚母亲旧案'], canonStatus: 'confirmed', createdBy: 'seed' },
    update: { chapterVersionId: focusVersionId, summary: '林砚回到雾港追查失踪灯塔守夜人，确认旧灯塔红灯仍按父亲留下的同频电报闪烁；她在钟房暗格找到母亲失踪前的潮汐簿，并决定留下调查雾港如何抹去人的存在。', keyEvents: ['林砚返乡进入雾港', '旧灯塔红灯无人值守仍亮起', '钟座暗格出现潮汐簿', '父亲十年前的来信要求她不要报警离港'], characterChanges: { 林砚: '从被动返乡变成主动调查守夜人失踪案', 阿洛: '以向导身份出现但明显隐瞒灯塔规则' }, newFacts: ['红灯与同频电报相关', '潮汐簿能记录被雾港抹去的存在', '守夜人失踪案连接林砚母亲旧案'], canonStatus: 'confirmed', createdBy: 'seed', deletedAt: null },
  });
}

async function main() {
  await seedTaxonomy();
  await seedSampleNovel();
}

main()
  .finally(async () => {
    await prisma.$disconnect();
  });
