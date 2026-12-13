/* ==========================================================================
   纸上有灵 v8 · 确定性真实规模种子数据（Month-12 Scale）
   100% 映射真实 Prisma Schema + Track B Stale + Track C 7类资产 + M3 极简 2 表活账本
   ========================================================================== */
window.V8_DATA = (() => {
  // 确定性伪随机，刷新不漂移
  let seed = 20261213;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  // 1. 真实 Project 20 字段（含长文本与空字段）
  const project = {
    id: 'proj_wugang',
    title: '雾港失名录',
    subtitle: '凡被海雾吞去者，世间一切书卷皆褪其名',
    status: 'writing',
    primaryGenre: '东方奇幻 · 悬疑志怪',
    tags: ['低魔克制', '规则怪谈', '名册与遗忘', '师徒旧案', '港城群像'],
    targetWordCount: 1200000,
    plannedChapterCount: 360,
    oneLinePitch: '雾港城的雾会吞掉人的名字，一个被贬外门的抄书少年，靠一页自渗湿墨的残章把失名者重新写回人间。',
    intro: '这是一本关于“被记住”的长篇。雾港城每逢秋雾便有失名者从所有户籍、契约与记忆里蒸发。天机阁弃徒沈砚在醒来时掌中多出一页无主残章，每当雾起，残页便会渗出半行湿墨，提前写出下一个即将被全城遗忘的名字。为了查清师尊顾长庚三年前失踪与《机枢之书》失窃的真相，他不得不与提着空灯笼的失名少女阿雾同行，在夜巡司的追捕与暗潮社的交易间，一笔一笔把整座城被抹去的历史抄回来。',
    storySeed: '一页不属于任何典籍的空白残章，每逢海雾封港便自行渗出湿墨，写着下一个即将被全城遗忘之人的名字。',
    tone: '清冷克制、雨雾感强；悬疑与规则压迫之下保有克制的人情温度，不写浮夸打脸，重因果与代价。',
    coreConflict: '“保住全城秩序必须遗忘旧罪”的体制逻辑（夜巡司/天机阁内门）vs “每一个名字都值得被写回人间”的执念（沈砚/阿雾）。',
    narrativePov: '第三人称限知视角（主线沈砚 POV，关键章切阿雾 / 裴照 POV）',
    worldHook: '雾港古钟每夜只响三下，第三响后不可点灯；凡灯灭满三日，持灯人姓名便从城中一切账簿与记忆褪尽。',
    protagonistArc: '从只敢躲在藏书阁外门抄写他人人生的旁观者，成长为敢以自己姓名为墨、直面规则源头的执笔人。',
    endingDirection: '', // 故意留空，测试空字段折叠胶囊
    commercialHook: '',
    writingStyleNotes: '多用感官白描（潮气、青铜钟余震、湿墨气味），对话简洁留白，每章末保留悬念钩子。',
    tabooRules: '禁止主角无代价破解硬规则；禁止在 POV 不知情时借旁白剧透反派密谋。',
    authorMemo: '',
    readerPromise: '所有在第一卷埋下的失名案与空灯笼来源，均在第二卷末前给出逻辑闭环的兑现。',
  };

  // 2. 3 卷 · 96 章真实长篇规模
  const volumes = [
    { id: 'v1', order: 1, title: '第一卷 · 雾起无名', from: 1, to: 32, summary: '沈砚得无主残章，初遇提空灯的阿雾，在夜巡司封港追捕下追查青灯老人失名旧案，揭开旧码头暗潮社与《机枢之书》的一角。', canonStatus: 'confirmed' },
    { id: 'v2', order: 2, title: '第二卷 · 暗潮刻名', from: 33, to: 68, summary: '沈砚潜入沉船暗坞与天机阁内库，发现“失名”并非天灾而是三十年前封港旧约的续费机制，裴照立场动摇。', canonStatus: 'draft' },
    { id: 'v3', order: 3, title: '第三卷 · 钟落人间', from: 69, to: 96, summary: '大雾吞城七日，顾长庚现身古钟塔，沈砚必须在毁掉《机枢之书》与重塑全城记忆之间付出姓名代价。', canonStatus: 'draft' },
  ];

  const chTitlesSeed = [
    '雾起残章', '封港搜捕令', '三响钟落青灯灭', '名册库暗门', '空灯无芯', '潮契旧账',
    '夜巡司的灰印', '沉船暗坞', '褪墨的契约', '失名者市集', '顾师遗札', '三十年前的钟声',
    '半枚玉钥', '暗潮社东家', '雾中借名', '抄书人的代价', '灯影倒悬', '内库禁令',
  ];

  const chapters = [];
  for (let n = 1; n <= 96; n++) {
    const vol = volumes.find((v) => n >= v.from && n <= v.to);
    const title = chTitlesSeed[n - 1] || `${pick(['雾巷', '青灯', '旧港', '残页', '暗潮', '钟塔', '名册', '归舟', '灰印', '长夜'])}${pick(['回响', '旧约', '迷踪', '对峙', '失语', '问名', '燃墨', '暗涌'])}`;
    const isDetail = n <= 4;
    const status = n <= 2 ? 'done' : n === 3 ? 'writing' : n === 4 ? 'planned' : n <= 14 ? 'planned' : 'outline';
    chapters.push({
      id: `ch_${n}`,
      n,
      volumeId: vol.id,
      title,
      status,
      planGoal: n === 1 ? '确立“雾吞名字”规则与残章异象，沈砚被迫卷入封港奇案。'
        : n === 2 ? '旧同门裴照率夜巡司封锁旧码头，沈砚与裴照决裂并拿到卖灯老人的线索。'
        : n === 3 ? '第三响钟落后青灯熄灭，沈砚遇阿雾，闯入旧名册库目睹姓名自行褪墨，建立二人同行契约。'
        : n === 4 ? '沈砚与阿雾循着名册库暗门潜入西港栈道，首次正面接触暗潮社接头人，验证“潮契不可背”代价。'
        : `推进${vol.title.split('·')[1].trim()}主线：围绕「${title}」展开线索交锋并收束前章钩子。`,
      planHook: n === 3 ? '名册库最底页竟浮现了“沈砚”二字的淡影。' : n === 4 ? '暗潮社账房认出了阿雾手里的空灯笼。' : '留下一处与《机枢之书》相关的物件线索。',
      currentVersion: n <= 3 ? `v${n === 3 ? 3 : 2}` : null,
      versions: n <= 3 ? [
        { id: `cv_${n}_1`, label: 'v1 初稿', wordCount: 2480, active: false, createdAt: '12-10 21:14' },
        { id: `cv_${n}_2`, label: 'v2 修订', wordCount: 3120, active: n !== 3, createdAt: '12-11 23:05' },
        ...(n === 3 ? [{ id: 'cv_3_3', label: 'v3 当前正文', wordCount: 3420, active: true, createdAt: '12-13 01:40' }] : []),
      ] : [],
      summary: n === 1 ? '秋雾封港第一夜，沈砚掌中出现无主残章，上面渗出卖灯老人的名字；次日城中无人再记得旧码头的卖灯铺。'
        : n === 2 ? '裴照持搜捕令封锁旧码头，昔日同门彻底反目；沈砚趁乱取走半块焦黑灯牌，发现线索指向城南旧名册库。'
        : n === 3 ? '三响钟落后青灯熄灭，提着空灯笼的阿雾救下沈砚；二人夜探旧名册库，亲眼见青灯老人之名自册中褪去，阿雾影子竟比常人淡去一半。'
        : '',
      summaryCanon: n <= 2 ? 'confirmed' : n === 3 ? 'draft' : null,
      summaryStale: n === 3, // Track B：第 3 章正文已更新至 v3，但章节摘要仍基于 v2！
      reExtractHint: false, // M3：若回改旧章（如第1章）正文，即刻点亮此提示
      hasPendingWrapup: n === 3,
      sceneCount: n === 3 ? 3 : n <= 2 ? 2 : n === 4 ? 0 : 2,
      scenes: [],
    });
  }

  // 第 1–3 章真实场景数据（第 4 章故意 0 场景，用于演示「一步步 AI 拆场景 → 补计划 → 起草正文」）
  chapters[0].scenes = [
    {
      id: 'sc_1_1', n: 1, title: '雾起残章', povId: 'c_shenyan', locationId: 'l_wugang', timeLabel: '雾历廿年秋 · 第一夜亥时',
      plan: { goal: '建立残章渗墨奇观', outline: '沈砚在潮湿阁楼惊醒，残页自行渗出“卖灯老陈”四字。', conflict: '墨迹擦不掉反越擦越深', choice: '藏起残页出门查证', consequence: '卷入失名案', readerPromise: '残页必有来源', readerPayoff: '', nextHook: '旧码头灯铺已成空屋' },
      body: '雾是从三更前漫过青石堤的。沈砚推开阁楼木窗时，掌心那页无主残章忽然发凉，淡青色的潮气顺着纸纹往里渗，像有人在纸背蘸着海水缓缓落笔。\n\n墨痕未干，歪斜地显出四个字——旧渡卖灯。他伸指去抹，指腹却干干净净，反倒那字迹越发漆黑。',
      summary: '海雾封港第一夜，沈砚掌中残页自行显出卖灯老人的名号。',
      summaryCanon: 'confirmed',
      handoff: { readerKnows: '残页能预示下一个失名者。', actualChanges: '沈砚决定夜探旧渡口。', openQuestions: '残页是谁塞给他的？', promisesOpened: '无主残章的真实来历', promisesClosed: '', nextSceneMust: '印证卖灯铺真的从全城记忆消失', riskNotes: '' },
      handoffCanon: 'confirmed',
      staleSummary: false, staleHandoff: false,
    },
    {
      id: 'sc_1_2', n: 2, title: '空铺无主', povId: 'c_shenyan', locationId: 'l_dock', timeLabel: '第一夜子时',
      plan: { goal: '印证失名规则的寒意', outline: '沈砚赶到旧渡口，街坊皆称此处十年无人卖灯。', conflict: '唯有沈砚还记得老人音容', choice: '捡走灰烬中半枚青铜灯牌', consequence: '留下被夜巡司追踪的物证', readerPromise: '为何唯独沈砚不受遗忘影响', readerPayoff: '', nextHook: '巷口马蹄声起，夜巡司封街' },
      body: '旧渡口石阶尽头那间卖灯铺此刻门板紧闭，铜锁锈得像十年没被人碰过。沈砚敲开隔壁茶寮的门，掌柜睡眼惺忪地摇头：“哪有什么卖灯的？这铺子打前朝起就是空栈。”\n\n风卷起门槛缝里一张焦黑的青铜灯牌，边缘刻着半道天机阁的云纹。沈砚刚把灯牌攥进袖口，长街尽头便响起了夜巡司铁靴踏过青石板的齐整脚步声。',
      summary: '卖灯铺在全城记忆中已成十年空栈，沈砚拾得刻有天机阁云纹的焦黑灯牌。',
      summaryCanon: 'confirmed',
      handoff: { readerKnows: '全城人已忘卖灯老人，唯独沈砚记得。', actualChanges: '获得天机阁云纹灯牌。', openQuestions: '卖灯老人与天机阁有何旧渊源？', promisesOpened: '沈砚免疫遗忘的原因', promisesClosed: '', nextSceneMust: '裴照带夜巡司堵截沈砚', riskNotes: '' },
      handoffCanon: 'confirmed',
      staleSummary: false, staleHandoff: false,
    },
  ];

  chapters[1].scenes = [
    {
      id: 'sc_2_1', n: 1, title: '灰印搜捕令', povId: 'c_shenyan', locationId: 'l_dock', timeLabel: '第二日暮色',
      plan: { goal: '昔日同门裴照正面反目', outline: '裴照出示搜捕令，限沈砚交出残章与灯牌。', conflict: '情谊与体制军令对撞', choice: '沈砚借雾跳入旧水渠脱身', consequence: '正式被夜巡司通缉', readerPromise: '裴照隐瞒了某些上层指令', readerPayoff: '', nextHook: '水渠尽头通往废弃旧名册库' },
      body: '裴照按在刀柄上的手稳得没有一丝多余起伏。雨雾打湿了他玄色披风上的灰印，他盯着沈砚空荡荡的右手，声音低得几乎被潮声吞没：“师兄，把那页纸交出来。天机阁丢的东西，你保不住，雾港也保不住。”\n\n“如果那页纸上明天写的是你的名字呢？”沈砚后退半步，脚跟已经抵住了石栏缺口。裴照眸色骤冷，只吐出两个字：“拿下。”',
      summary: '裴照率夜巡司围堵旧码头，昔日同门决裂，沈砚跃入水渠遁走。',
      summaryCanon: 'confirmed',
      handoff: { readerKnows: '裴照效命夜巡司，明知残章来自天机阁。', actualChanges: '沈砚与裴照关系转为敌对。', openQuestions: '裴照为何执意回收残章？', promisesOpened: '天机阁高层的真实意图', promisesClosed: '', nextSceneMust: '沈砚顺水渠躲避搜捕，听见三响古钟', riskNotes: '不可在此透露裴照暗中保护顾师旧部之秘密' },
      handoffCanon: 'confirmed',
      staleSummary: false, staleHandoff: false,
    },
    {
      id: 'sc_2_2', n: 2, title: '水渠暗响', povId: 'c_shenyan', locationId: 'l_canal', timeLabel: '第三夜戌时末',
      plan: { goal: '衔接第3章跨章开场', outline: '沈砚浑身湿透爬出旧水渠，袖中残章渗出第二行湿墨，古钟第一响震落屋瓦水珠。', conflict: '伤寒体弱与时间逼近', choice: '必须在第三响前赶到旧名册库', consequence: '踏入钟声禁区', readerPromise: '青灯老人尚有一线线索留存', readerPayoff: '', nextHook: '古钟第一响落下，长街灯火骤暗' },
      body: '沈砚扶着青苔湿滑的砖壁爬上石阶，整个人冷得指节发青。袖口里那半枚青铜灯牌贴着肋骨，竟隐隐发烫。他抹了一把脸上的雾水，抬头望向港城中央高耸的古钟塔——云层厚重，第一声低沉的铜钟嗡鸣恰好撞碎了整条长街的静寂。\n\n街角最后一盏风灯应声熄灭。黑暗如潮水般涌上来，唯独百步外的雾影里，摇摇晃晃浮起一团微弱却不肯熄灭的青色灯晕。',
      summary: '沈砚从水渠脱身时古钟第一响落下，在全城熄灯的雾巷里看见一团逆规亮着的青灯。',
      summaryCanon: 'confirmed',
      handoff: { readerKnows: '古钟已响第一声，沈砚浑身湿冷，看见雾中违禁亮着的青灯。', actualChanges: '灯牌发烫；沈砚锁定旧名册库方向。', openQuestions: '三响钟后仍敢提灯者是谁？', promisesOpened: '违禁不灭的青灯', promisesClosed: '', nextSceneMust: '第3章开场必须紧接“全城熄灯+雾中青灯”画面，不可跳夜', riskNotes: '保持湿冷体弱状态，不可瞬间满血战斗' },
      handoffCanon: 'confirmed',
      staleSummary: false, staleHandoff: false,
    },
  ];

  // 第 3 章：主角主力演示章（3 场完整连续长卷！）
  chapters[2].scenes = [
    {
      id: 'sc_3_1', n: 1, title: '钟声与青灯', povId: 'c_shenyan', locationId: 'l_lane', timeLabel: '第三夜子时初',
      plan: {
        goal: '紧接第2章尾段，借“三响熄灯”硬规则拉满压迫感，让沈砚亲眼见证青灯老人彻底消失。',
        outline: '古钟连响第二、第三声；沈砚追上那盏青灯，却发现提灯的青灯老人声音正在被雾吞没，最终只剩一句关于“旧名册库”的残语。',
        conflict: '想救人却触碰“第三响后不可点灯”铁律',
        choice: '沈砚强忍不出手吹灯，硬记下老人最后吐出的暗语',
        consequence: '青灯骤灭，老人化雾失名，残页第三行墨迹定型',
        readerPromise: '“灯灭三日，名字始褪”的硬规则被实证',
        readerPayoff: '兑现第1章“卖灯铺空置”的悬念机制',
        nextHook: '雾中空灯笼落地，一双瘦小苍白的手将它拾起',
      },
      body: '第二声钟响贴着湿漉漉的瓦檐滚过长街，像一把钝刀刮过人的耳膜。沈砚捂着发烫的袖口疾步追进雾巷，水珠顺着他的下颌滴进衣领，冷得让人牙关打颤。\n\n那团青晕停在巷尾的石碑旁。提灯的是个佝偻老者，粗布袖口烧焦了一角——正是城中人人称作“青灯老鬼”的卖灯铺旧主。老人听见脚步声，竟连头也没回，嗓音像被浸湿的宣纸般一寸寸发哑：“别靠太近……第三响落了，灯一灭，连我也记不得自己姓甚名谁了。”\n\n话音未落，古钟塔顶沉沉撞出第三响。青铜余震掠过石碑，灯芯无风自断。老人抬手想指一指城南方向，喉间却只挤出半个模糊的音节——“名册……”下一瞬，青烟散尽，石碑前只剩一盏尚留余温的空灯笼，滚了两圈，停在沈砚脚边。',
      summary: '古钟三响落地，青灯老人灯灭失名，临消散前指向城南旧名册库。',
      summaryCanon: 'confirmed',
      handoff: {
        readerKnows: '三响钟后青灯必灭；青灯老人临消失前提到了“名册”。',
        actualChanges: '青灯老人正式失名；空灯笼遗落石碑前。',
        openQuestions: '空灯笼为何在钟响后仍留余温？',
        promisesOpened: '“名册”暗语指向旧名册库底页',
        promisesClosed: '实证了“钟落三响不可点灯”的城规压迫感',
        nextSceneMust: '让阿雾拾起空灯笼登场，并交代她不怕雾的异常',
        riskNotes: '阿雾此刻仍不愿透露本名，不可提前揭晓她是失名者后裔',
      },
      handoffCanon: 'confirmed',
      staleSummary: false, staleHandoff: false,
    },
    {
      id: 'sc_3_2', n: 2, title: '提灯的少女', povId: 'c_shenyan', locationId: 'l_lane', timeLabel: '第三夜子时二刻',
      plan: {
        goal: '阿雾正式与沈砚正面交锋并建立脆弱同盟，埋下“阿雾影子比常人淡一半”的关键伏笔。',
        outline: '少女从雾墙中走出拾起空灯笼，一眼认出沈砚袖中残页出自《机枢之书》，以“带路进旧名册库”为筹码换取沈砚替她抄回一个名字。',
        conflict: '互不信任：沈砚疑她是夜巡司或暗潮社暗桩',
        choice: '沈砚权衡追兵逼近，同意与阿雾同行夜探旧名册库',
        consequence: '二人结成脆弱同行者关系',
        readerPromise: '阿雾为何不怕海雾且影子变淡',
        readerPayoff: '',
        nextHook: '二人抵达旧名册库偏门，门锁却从里面挂着新换的暗潮社铜扣',
      },
      body: '沈砚刚弯腰去捡那盏空灯笼，一截苍白纤细的手腕已经先一步扣住了竹柄。雾气在她肩头盘旋，却像撞上一层看不见的薄琉璃，始终不敢沾湿她的眉睫。\n\n少女抬头看他，眼底干净得近乎冷漠：“别碰灯骨，你身上还有活人的名字，沾了冷灯油，明天街坊就会开始忘掉你的脸。”\n\n沈砚瞳孔一缩，退后半步按住怀中残章：“你是谁？夜巡司的人？”\n\n“叫我阿雾就行。”少女提着无芯空灯笼轻轻一晃，微弱的月光斜斜漏过巷口瓦缝——沈砚蓦地呼吸一滞。青石地上，自己的影子浓黑笔直，而近在咫尺的阿雾脚下，那道影子竟淡得像被雨水冲稀了三遍的宿墨，几乎要融进石缝里。',
      summary: '失名少女阿雾现身拾起空灯笼，沈砚发现她不怕海雾且影子极淡；双方约定同赴旧名册库。',
      summaryCanon: 'draft', // 未落印草稿 + Track B 模拟过期状态
      handoff: {
        readerKnows: '阿雾不怕海雾；她的影子比本人淡一半；她知道灯油会加速失名。',
        actualChanges: '沈砚与阿雾达成临时同行交易。',
        openQuestions: '阿雾想让沈砚替她抄回谁的名字？',
        promisesOpened: '阿雾影子比本人淡的异象',
        promisesClosed: '',
        nextSceneMust: '交代旧名册库的位置与潜入过程，展示名册文字自行褪墨',
        riskNotes: '与硬规则「影随灯生」呼应，暂不解释底层原理',
      },
      handoffCanon: 'draft',
      staleSummary: true, // Track B：正文改过，摘要过期！
      staleHandoff: false,
    },
    {
      id: 'sc_3_3', n: 3, title: '雾中名册', povId: 'c_shenyan', locationId: 'l_registry', timeLabel: '第三夜丑时',
      plan: {
        goal: '本章高潮：目睹旧名册库账簿自行褪墨，并抛出章末重磅钩子——沈砚自己的名字也在底页发淡。',
        outline: '阿雾带路潜入城南旧名册库；翻开雾历二十年户籍卷，卖灯老人的名字正在纸面肉眼可见地化灰褪去；沈砚翻到最末页，惊见自己的名字边角已染上一缕青雾。',
        conflict: '夜巡司巡灯逼近窗外 vs 必须趁墨未褪尽抄下关键线索',
        choice: '沈砚咬破指尖暂缓残页翻动，强行抄下“沉船暗坞 · 潮契”四字',
        consequence: '拿到下一章指向西港暗潮社的线索，同时发现自己并非完全免疫遗忘',
        readerPromise: '沈砚也会失名的倒计时悬念',
        readerPayoff: '兑现第1章“卖灯老人失名”的实证记录',
        nextHook: '书案最底页“沈砚”二字的一撇缓缓化作青烟',
      },
      body: '旧名册库藏在城南废盐仓的地窖底下，推开腐朽的樟木门，扑面而来的是陈年浆糊与海盐混杂的干涩气味。数百卷竹简与线装户籍像沉默的碑林般一直排进暗处。\n\n阿雾熟门熟路地抽出写着“旧渡口”的青皮册，摊在积灰的长案上。沈砚凑近一看，脊背瞬间爬满凉意——第三页原本工整写着卖灯铺旧主姓名与生卒的那一行，墨迹竟像受了潮的盐霜般一寸寸泛白、剥落，连带着纸背的朱砂印都淡得几近透明。\n\n“不是大家忘了他，”阿雾低声道，“是城里的‘底册’先抹了他。凡底册褪尽的名字，活人记不住，死人也找不到。”\n\n窗外忽然扫过一束夜巡司的黄铜风灯光柱。沈砚正要合册撤离，指尖却无意扫过册尾的杂役附页——在最角落的“天机阁外门抄书生”一栏里，“沈砚”二字的最后一笔，正无声无息地渗出一缕淡淡的青雾。',
      summary: '',
      summaryCanon: null,
      handoff: {
        readerKnows: '旧名册库底册褪墨先于全城遗忘；沈砚自己的名字也开始发淡。',
        actualChanges: '沈砚获知自己并非绝对免疫；锁定下一站暗潮社线索。',
        openQuestions: '是谁在底册上动了沈砚的名字？',
        promisesOpened: '沈砚名字开始褪墨的倒计时',
        promisesClosed: '解释了全城同步遗忘的直接媒介（底册先褪）',
        nextSceneMust: '第4章开场紧接夜巡司风灯扫过窗外，二人从暗门脱身赴西港',
        riskNotes: '严格守住“裴照暗中放水”的秘密，不要让沈砚此时察觉',
      },
      handoffCanon: null,
      staleSummary: false, staleHandoff: false,
    },
  ];

  // 3. 108 人物（分 3 档重要度，含真实 aliases 用于 M3 实时扫描！）
  const coreChars = [
    {
      id: 'c_shenyan', name: '沈砚', aliases: ['阿砚', '抄书生', '沈师兄'], tier: 'core', kind: '人类', lifeStatus: '存活', faction: '天机阁（外门）', narrativeRole: '主角 · 天机阁外门抄书生',
      canonStatus: 'confirmed', visibility: 'public', importance: 100,
      summary: '三年前因师尊顾长庚失踪受牵连，被贬至天机阁外门抄录旧档。性格沉静谨慎，过目不忘，掌中意外得一页自渗湿墨的无主残章。',
      personality: '外冷内韧，极重诺言；遇险先观察规则与退路，不喜无谓逞强，但触及“把人抹去”的底线时会变得极其执拗。',
      motivation: '查清师尊顾长庚失踪真相，保住每一个不该被大雾吞噬的名字。',
      background: '幼年流落雾港码头，被顾长庚收入天机阁；熟悉全城旧档与古卷形制。三年前《机枢之书》失窃当夜，他正在外院值守，仅捡回师尊留下的半枚玉钥线索，此后连遭内门排挤。',
      currentState: '第3章末：湿冷体弱、携带残章与焦黑灯牌、被夜巡司通缉、底册名字边缘初现青雾。',
      states: [
        { stage: '开篇 · 外门抄书生', ch: '第 1 章', location: '天机阁外院 → 旧渡口', emotion: '克制警觉', note: '得无主残章，唯一记得卖灯铺老人音容。' },
        { stage: '反目 · 暗渠逃亡', ch: '第 2 章', location: '旧排水暗渠', emotion: '隐忍惊疑', note: '与旧同门裴照公开决裂，持焦黑灯牌潜逃。' },
        { stage: '当前 · 寻名执笔人', ch: '第 3 章', location: '城南旧名册库', emotion: '凛然决绝', note: '结识阿雾，亲眼目睹底册褪墨，自己名字边缘也渗出青雾。', current: true },
      ],
      missingFields: [],
    },
    {
      id: 'c_awu', name: '阿雾', aliases: ['提灯少女', '无名少女', '空灯女'], tier: 'core', kind: '失名者', lifeStatus: '存活', faction: '无门无派', narrativeRole: '女主 · 失名同行者',
      canonStatus: 'confirmed', visibility: 'public', importance: 96,
      summary: '提着无芯青铜灯笼穿梭雾巷的神秘少女，海雾不侵，影子比常人淡去一半。自称“阿雾”，实则早于一年前雾季失去本名。',
      personality: '说话简短直白、缺乏世俗寒暄，带一点置身事外的清冷，但对真正记得自己的人格外珍视。',
      motivation: '借助沈砚的残章找回自己被抹去的本名与那段空白记忆。',
      background: '一年前雾季后滞留旧码头，熟知旧名册库与西港暗巷所有隐秘通道。',
      currentState: '第3章末：与沈砚结为临时同行者，影子淡去过半，惧怕古钟第三响。',
      states: [
        { stage: '隐迹 · 雾巷独行', ch: '第 1–2 章', location: '西港与青石雾巷', emotion: '冷淡疏离', note: '无名无籍，提空灯笼避开夜巡司巡灯。' },
        { stage: '当前 · 脆弱同行者', ch: '第 3 章', location: '城南旧名册库', emotion: '审慎试探', note: '认出《机枢之书》残页，与沈砚达成查册交易。', current: true },
      ],
      missingFields: ['appearance', 'weakness'],
    },
    {
      id: 'c_peizhao', name: '裴照', aliases: ['裴校尉', '灰印校尉'], tier: 'core', kind: '人类', lifeStatus: '存活', faction: '夜巡司', narrativeRole: '劲敌 / 旧同门 · 夜巡司校尉',
      canonStatus: 'confirmed', visibility: 'public', importance: 92,
      summary: '沈砚昔日在天机阁的同门师弟，三年前转投夜巡司并迅速升任校尉，负责全城封港戒严与回收失窃古卷。',
      personality: '克制寡言、铁面守序，宁可背负骂名也要先把失控的灾厄压回笼中。',
      motivation: '明面奉命收回残章维护封港秩序，暗地里在拖延内阁对沈砚的死令。',
      background: '出身雾港旧将门，曾亲历三十年前封港余波，深知违逆古钟旧约的惨烈代价。',
      currentState: '第2章后：与沈砚公开反目，带队封锁城南名册库外围。',
      states: [
        { stage: '旧日 · 天机阁同门', ch: '三年前', location: '天机阁', emotion: '沉稳', note: '顾长庚失踪后转投夜巡司。' },
        { stage: '当前 · 灰印校尉', ch: '第 2–3 章', location: '城南戒严线', emotion: '冷峻隐忍', note: '明面持灰印追捕沈砚，暗中压下内阁格杀密令。', current: true },
      ],
      missingFields: [],
    },
    {
      id: 'c_guchanggeng', name: '顾长庚', aliases: ['顾师', '老阁主', '长庚先生'], tier: 'core', kind: '人类', lifeStatus: '失踪', faction: '天机阁（前守卷长老）', narrativeRole: '失踪师尊 · 《机枢之书》旧守卷人',
      canonStatus: 'confirmed', visibility: 'public', importance: 90,
      summary: '沈砚师尊、天机阁前任守卷长老，三年前《机枢之书》失窃之夜留下半枚玉钥后音讯全无。',
      personality: '温润通透却深藏筹谋，擅长以退为进。',
      motivation: '三十年前曾参与铸钟定约，晚年试图寻找不靠“献祭姓名”维系雾港的新法。',
      background: '',
      currentState: '失踪三年，生死未卜（实则藏身古钟塔暗层）。',
      states: [
        { stage: '三十年前 · 铸钟定约', ch: '前史', location: '古钟塔', emotion: '凝重', note: '与旧宗立三响之禁，托付半页残卷予青灯老人。' },
        { stage: '当前 · 音讯全无', ch: '三年前至今', location: '未知（古钟塔暗层）', emotion: '—', note: '留半枚玉钥给沈砚，生死未卜。', current: true },
      ],
      missingFields: ['background', 'weakness'],
    },
    {
      id: 'c_laochen', name: '青灯老人', aliases: ['青灯老鬼', '卖灯老陈', '卖灯老人'], tier: 'major', kind: '失名者', lifeStatus: '已故', faction: '无门无派', narrativeRole: '关键引路人 · 旧渡卖灯铺主',
      canonStatus: 'confirmed', visibility: 'public', importance: 78,
      summary: '旧渡口守铺三十年的卖灯老人，曾受顾长庚所托看守半页《机枢之书》与灯影旧约。',
      personality: '疯癫半醒、守口如瓶，宁愿自己失名也不肯交出玉钥下落。',
      motivation: '替顾长庚把最后一句“名册库”暗语递到沈砚耳中。',
      background: '三十年前封港次夜亲眼见证古钟铸成。',
      currentState: '第3章 #1 场：古钟三响后灯灭失名，已从全城底册与记忆中消散。',
      states: [
        { stage: '守约 · 旧渡卖灯', ch: '第 1 章', location: '旧渡口卖灯铺', emotion: '警醒', note: '暗中守候顾师传人。' },
        { stage: '终局 · 三响失名', ch: '第 3 章 #1', location: '青石雾巷', emotion: '释然', note: '递出“名册库”三字后青灯断火、姓名褪尽。', current: true },
      ],
      missingFields: [],
    },
    {
      id: 'c_anchao_boss', name: '沈娘子', aliases: ['暗潮东家', '西港掌柜'], tier: 'major', kind: '人类', lifeStatus: '存活', faction: '暗潮社', narrativeRole: '势力首脑 · 暗潮社掌舵人',
      canonStatus: 'draft', visibility: 'public', importance: 76,
      summary: '盘踞西港沉船暗坞的走私与秘契掮客，专做“借名过关”的灰产买卖。',
      personality: '笑面算账、滴水不漏，信奉“一切代价皆可标价”。',
      motivation: '趁天机阁内乱夺取《机枢之书》残页，垄断雾港借名渠道。',
      background: '',
      currentState: '第4章将首次登场。',
      states: [{ stage: '待登场 · 西港坐镇', ch: '第 4 章预告', location: '西港沉船暗坞', emotion: '从容算计', note: '已放出收购残章的暗花。', current: true }],
      missingFields: ['background', 'appearance'],
    },
  ];

  // 生成其余 102 位真实规模配角/群像（验证 100+ 人物分级折叠与瞬间搜索）
  const surnames = ['林', '周', '陆', '江', '谢', '苏', '唐', '韩', '梁', '魏', '方', '许', '杜', '程', '宋', '温'];
  const given = ['砚', '舟', '明', '霜', '寒', '安', '尘', '白', '澜', '迟', '衡', '川', '宁', '辞', '青', '远', '禾', '汐'];
  const roles = ['夜巡司伍长', '天机阁抄录生', '西港渡工', '盐仓旧吏', '暗潮社账房', '旧书肆掌柜', '钟塔敲钟学徒', '海雾诊药师', '名册装订匠', '茶寮说书人'];
  const factionPool = ['夜巡司', '天机阁', '暗潮社', '无门无派', '旧钟会', '盐帮'];
  const characters = [...coreChars];
  for (let i = 0; i < 102; i++) {
    const tier = i < 14 ? 'major' : i < 66 ? 'minor' : 'passer';
    const nm = surnames[i % surnames.length] + given[(i * 7 + 3) % given.length] + (i % 3 === 0 ? given[(i * 3 + 1) % given.length] : '');
    const role = roles[i % roles.length];
    const lifeStatus = i % 19 === 0 ? '失踪' : i % 23 === 0 ? '已故' : '存活';
    const kind = i % 17 === 0 ? '失名者' : '人类';
    characters.push({
      id: `c_gen_${i + 1}`,
      name: nm,
      aliases: i % 4 === 0 ? [`老${nm[0]}`, `${nm[0]}师傅`] : [],
      tier,
      kind,
      lifeStatus,
      faction: factionPool[i % factionPool.length],
      narrativeRole: role,
      canonStatus: i % 3 === 0 ? 'confirmed' : i % 11 === 0 ? 'archived' : 'draft',
      visibility: 'public',
      importance: tier === 'major' ? 60 + (i % 15) : tier === 'minor' ? 30 + (i % 25) : 5 + (i % 20),
      summary: `${role}，常年出入雾港${pick(['旧渡口', '城南盐仓', '天机阁外院', '西港暗坞', '钟塔石阶'])}，见证过雾季失名怪事。`,
      personality: i % 5 === 0 ? '' : pick(['谨小慎微', '嘴硬心软', '贪财怕事', '沉默寡言', '精明圆滑']),
      motivation: i % 4 === 0 ? '' : '在雾季封港期间保住生计与家人名册。',
      background: '',
      currentState: '未在近期章节出场。',
      states: [],
      missingFields: ['background', ...(i % 5 === 0 ? ['personality'] : [])],
    });
  }

  // 4. 42 地点（多级树状层级 + 危险等级 + 可见性，真实支撑 40+ 地点导航与筛选）
  const locations = [
    { id: 'l_wugang', parentId: null, name: '雾港城', aliases: ['旧港', '无名港'], locationType: '城', dangerLevel: '高', visibility: '公开', lifecycleStatus: '存续', canonStatus: 'confirmed', summary: '三面环海的古老雾港，每逢秋雾封港便有失名异象，城心矗立三响古钟塔。', atmosphere: '咸湿海雾、青石反光、油灯昏青、低沉铜钟余震。', accessRule: '雾季子时三响后宵禁，不可点灯。' },
    { id: 'l_dock', parentId: 'l_wugang', name: '旧渡口', aliases: ['老货码头'], locationType: '坊区', dangerLevel: '高', visibility: '公开', lifecycleStatus: '封印', canonStatus: 'confirmed', summary: '早已废弃的旧货码头，卖灯铺旧址所在地，夜巡司重点布防区。', atmosphere: '腐木、潮汐拍岸、锈锁。', accessRule: '第2章起已被夜巡司持灰印封锁。' },
    { id: 'l_lane', parentId: 'l_dock', name: '青石雾巷', aliases: ['断灯巷'], locationType: '街巷', dangerLevel: '高', visibility: '公开', lifecycleStatus: '存续', canonStatus: 'confirmed', summary: '连接旧渡口与城南的狭长石巷，第3章青灯老人失名与阿雾登场之地。', atmosphere: '雾墙合拢、回声重叠。', accessRule: '' },
    { id: 'l_canal', parentId: 'l_wugang', name: '旧排水暗渠', aliases: ['前朝石渠'], locationType: '秘境', dangerLevel: '中', visibility: '隐秘', lifecycleStatus: '废弃', canonStatus: 'confirmed', summary: '前朝修筑的城下石渠，潮落时可涉水通行至城南。', atmosphere: '湿冷青苔、回水暗响。', accessRule: '涨潮后不可通行。' },
    { id: 'l_registry', parentId: 'l_wugang', name: '城南旧名册库', aliases: ['废盐仓地窖', '底册库'], locationType: '秘境', dangerLevel: '致命', visibility: '隐秘', lifecycleStatus: '存续', canonStatus: 'confirmed', summary: '藏于废盐仓地窖下的历代户籍底册库，凡人失名前其名必先在此处褪墨。', atmosphere: '干涩浆糊味、陈纸、冷风穿窗。', accessRule: '需旧吏铜钥或由地窖暗门潜入。' },
    { id: 'l_westport', parentId: 'l_wugang', name: '西港沉船暗坞', aliases: ['沉船坞', '暗潮老巢'], locationType: '秘境', dangerLevel: '高', visibility: '隐秘', lifecycleStatus: '存续', canonStatus: 'draft', summary: '由十余艘搁浅巨舶搭成的海上迷宫，暗潮社交易借名契约的秘地。', atmosphere: '铁链碰撞、炭火红雾、鱼腥与松烟墨气。', accessRule: '无潮契引路者不得登船。' },
    { id: 'l_tianji', parentId: 'l_wugang', name: '天机阁', aliases: ['藏书高阁'], locationType: '宗门', dangerLevel: '中', visibility: '公开', lifecycleStatus: '存续', canonStatus: 'confirmed', summary: '掌管全城古卷典籍与《机枢之书》的百年高阁，分内外两门。', atmosphere: '檀香、高架竹简、森严灯火。', accessRule: '外门弟子不得入内库。' },
    { id: 'l_belltower', parentId: 'l_wugang', name: '古钟塔', aliases: ['三响石塔'], locationType: '建筑', dangerLevel: '致命', visibility: '隐秘', lifecycleStatus: '封印', canonStatus: 'confirmed', summary: '雾港最高石塔，悬三十年前铸成之巨钟，每夜三响定全城禁令。', atmosphere: '风声呼啸、铜锈血气。', accessRule: '除守钟司外擅入者斩。' },
  ];
  const locTypes = ['坊区', '街巷', '建筑', '秘境', '关隘'];
  const dangerPool = ['安全', '低', '中', '高', '致命'];
  for (let i = 1; i <= 34; i++) {
    const parent = locations[i % 8].id;
    locations.push({
      id: `l_gen_${i}`,
      parentId: parent,
      name: `${pick(['东坊', '南巷', '旧栈', '灰瓦', '潮音', '听钟', '石桥', '竹寮'])}${pick(['茶肆', '书铺', '渡台', '当铺', '灯坊', '盐栈', '药庐', '石亭'])} #${i}`,
      aliases: i % 5 === 0 ? [`旧${i}坊`] : [],
      locationType: locTypes[i % locTypes.length],
      dangerLevel: dangerPool[i % dangerPool.length],
      visibility: i % 4 === 0 ? '隐秘' : '公开',
      lifecycleStatus: i % 9 === 0 ? '废弃' : '存续',
      canonStatus: i % 3 === 0 ? 'confirmed' : 'draft',
      summary: '雾港城内次级活动场所，用于中后期群像支线。',
      atmosphere: '',
      accessRule: '',
    });
  }

  // 5. 其他世界资产（Track C：势力 / 规则 / 物种 / 器物能力 / 通用设定）
  const factions = [
    { id: 'f_tianji', name: '天机阁', aliases: ['内阁', '藏书阁'], factionType: '典籍宗门', canonStatus: 'confirmed', summary: '世代掌管《机枢之书》与雾港古卷的权威机构，三年前因失窃案陷入内部分裂。', ideology: '以卷载道，宁删一页不毁全书。', conflict: '内门主张彻底销毁失控残章，外门与旧部怀疑高层隐瞒三十年前旧约真相。' },
    { id: 'f_yexun', name: '夜巡司', aliases: ['灰印司', '巡夜卫'], factionType: '官方执法', canonStatus: 'confirmed', summary: '雾港城夜间戒严与异象处置机构，校尉佩玄色灰印披风。', ideology: '秩序优先，三响之后违禁者一律拿问。', conflict: '夹在天机阁密令与城中日益失控的失名潮之间。' },
    { id: 'f_anchao', name: '暗潮社', aliases: ['西港会', '借名行'], factionType: '地下掮客', canonStatus: 'draft', summary: '盘踞西港沉船暗坞的秘密商盟，靠倒卖“借名潮契”与禁灯油牟利。', ideology: '名字也是货物，只要价码够重即可过户。', conflict: '正与天机阁内门秘密角逐残章归属。' },
  ];
  for (let i = 4; i <= 14; i++) {
    factions.push({ id: `f_gen_${i}`, name: `${pick(['盐帮', '旧钟会', '抄经社', '海商盟', '守灯坊'])}${i}部`, aliases: [], factionType: '地方行会', canonStatus: 'draft', summary: '雾港外围行会势力。', ideology: '', conflict: '' });
  }

  const worldRules = [
    { id: 'r_threebells', title: '夜钟三响禁灯律', ruleType: '硬规则 · 城规', isHardRule: true, canonStatus: 'confirmed', summary: '雾港古钟每夜只响三下，第三响落地后全城不可点灯。', condition: '海雾封港期间，古钟第三响余震未绝时点灯或持明火。', effect: '青灯无风自断，持灯人即刻触发“名册褪墨”。', cost: '灯灭满三日，姓名从全城户籍与活人记忆彻底蒸发。', violationConsequence: '不可逆失名，除非借《机枢之书》原卷重抄。' },
    { id: 'r_shadow', title: '影随灯生', ruleType: '硬规则 · 异象法则', isHardRule: true, canonStatus: 'confirmed', summary: '人之姓名越淡，其在月光与灯火下的影子便越浅。', condition: '某人在旧名册库中的底册墨迹开始剥落。', effect: '影子逐日变淡直至消失；影子全无之日即彻底失名。', cost: '被遗忘者无法触碰带活人名印的物件。', violationConsequence: '强行以他人之名替代将反噬双倍寿命。' },
    { id: 'r_tidepact', title: '潮契不可背', ruleType: '硬规则 · 契约法度', isHardRule: true, canonStatus: 'draft', summary: '在暗潮社以湿墨画押的借名契约，受海雾见证，违约者双倍偿名。', condition: '双方在沉船暗坞立下湿墨潮契。', effect: '借得他人姓名庇护三日不受雾蚀。', cost: '需抵押自己一段最珍贵的记忆。', violationConsequence: '违约瞬间连本带利褪去三代宗谱之名。' },
  ];
  for (let i = 4; i <= 18; i++) {
    worldRules.push({ id: `r_gen_${i}`, title: `雾港旧规 · 第${i}条`, ruleType: '补充法则', isHardRule: i % 2 === 0, canonStatus: 'draft', summary: '围绕海雾、灯油或古卷抄录的次级约束。', condition: '', effect: '', cost: '', violationConsequence: '' });
  }

  const species = [
    { id: 'sp_lost', name: '失名者（褪墨之人）', canonStatus: 'confirmed', summary: '姓名已从底册与世人记忆中剥落、却仍滞留人间的特殊存在，影子极淡，雾气不侵。' },
    { id: 'sp_mist', name: '雾中回响', canonStatus: 'draft', summary: '在浓雾中模仿失名者最后一句遗言的诡异声影，并非真正生灵。' },
  ];
  for (let i = 3; i <= 16; i++) species.push({ id: `sp_gen_${i}`, name: `雾海异物 #${i}`, canonStatus: 'draft', summary: '雾港海域周边传闻中的低魔异象或族群。' });

  const assets = [
    { id: 'it_page', kind: '道具', name: '无主残章（《机枢之书》散页）', aliases: ['机枢书', '残页', '湿墨残章'], canonStatus: 'confirmed', summary: '沈砚随身携带的空白古纸，逢雾自渗湿墨，能提前写出下一个失名者姓名。' },
    { id: 'it_lantern', kind: '道具', name: '无芯青铜空灯笼', aliases: ['空灯笼', '青灯'], canonStatus: 'confirmed', summary: '青灯老人遗落、现由阿雾执掌的旧灯笼，无芯却能在雾夜留存余温。' },
    { id: 'it_plaque', kind: '道具', name: '焦黑云纹灯牌', aliases: ['青铜灯牌'], canonStatus: 'confirmed', summary: '沈砚从卖灯铺灰烬拾得，刻有天机阁内库徽记，靠近名册库会发烫。' },
    { id: 'ab_copy', kind: '能力', name: '以墨留名（残章抄录）', aliases: ['抄名术'], canonStatus: 'draft', summary: '在底册墨迹未完全褪尽前，借残章强行临摹留存一丝姓名印记，每次使用会加速自身底册发淡。' },
  ];
  for (let i = 5; i <= 22; i++) assets.push({ id: `it_gen_${i}`, kind: i % 2 === 0 ? '道具' : '能力', name: `${i % 2 === 0 ? '旧器' : '秘术'} · 雾港遗物 #${i}`, aliases: [], canonStatus: 'draft', summary: '中后期章节待展开的器物或能力设定。' });

  const worldItems = [
    { id: 'wi_1', name: '雾历纪年', canonStatus: 'confirmed', summary: '雾港以三十年前首次封港为雾历元年，当前为雾历廿年秋。' },
    { id: 'wi_2', name: '灰印通缉令', canonStatus: 'confirmed', summary: '夜巡司最高戒严令，以炉灰混朱砂钤印，见令不避者以通雾论处。' },
  ];
  for (let i = 3; i <= 12; i++) worldItems.push({ id: `wi_gen_${i}`, name: `风物考据 #${i}`, canonStatus: 'draft', summary: '雾港民俗、饮食、船号与货币细节素材。' });

  // 6. 统一关系网（含真实多实体与灵光待审虚线）
  const relationships = [
    { id: 'rel_1', sourceId: 'c_shenyan', targetId: 'c_awu', type: '同行交易', label: '互不信任的同行者', strength: 65, isCurrent: true, canonStatus: 'confirmed', isGhost: false, startsAt: '第 3 章 #2', desc: '阿雾带路进旧名册库，换取沈砚日后替她抄回本名。', evidenceCh: 3 },
    { id: 'rel_2', sourceId: 'c_shenyan', targetId: 'c_peizhao', type: '敌对', label: '昔日同门 · 反目追捕', strength: 88, isCurrent: true, canonStatus: 'confirmed', isGhost: false, startsAt: '第 2 章 #1', desc: '旧码头持搜捕令正面对峙，明面彻底决裂。', evidenceCh: 2 },
    { id: 'rel_3', sourceId: 'c_shenyan', targetId: 'c_guchanggeng', type: '师徒', label: '授业与追寻', strength: 95, isCurrent: true, canonStatus: 'confirmed', isGhost: false, startsAt: '三年前', desc: '顾长庚收留幼年沈砚，失踪前留下半枚玉钥线索。', evidenceCh: 1 },
    { id: 'rel_4', sourceId: 'c_guchanggeng', targetId: 'c_laochen', type: '托付旧约', label: '灯影托孤', strength: 80, isCurrent: false, canonStatus: 'confirmed', isGhost: false, startsAt: '三十年前', desc: '封港次夜托付半页《机枢之书》；第3章老人失名。', evidenceCh: 3 },
    { id: 'rel_5', sourceId: 'c_peizhao', targetId: 'f_yexun', type: '隶属', label: '灰印校尉', strength: 85, isCurrent: true, canonStatus: 'confirmed', isGhost: false, startsAt: '三年前', desc: '从天机阁转投夜巡司，执掌封港戒严。', evidenceCh: 2 },
    { id: 'rel_6', sourceId: 'c_awu', targetId: 'c_anchao_boss', type: '旧账疑云', label: '灵光猜测 · 空灯笼旧主', strength: 52, isCurrent: true, canonStatus: 'draft', isGhost: true, startsAt: '待第 4 章验证', desc: '书灵从阿雾熟悉西港暗巷推演出的潜在联系，待落墨确认。', evidenceCh: 3 },
    { id: 'rel_7', sourceId: 'c_shenyan', targetId: 'c_laochen', type: '旧识', label: '唯独记得他音容的人', strength: 72, isCurrent: false, canonStatus: 'confirmed', isGhost: false, startsAt: '第 1 章', desc: '卖灯铺在全城记忆中蒸发后，唯独沈砚收留了焦黑云纹灯牌。', evidenceCh: 1 },
    { id: 'rel_8', sourceId: 'c_shenyan', targetId: 'f_tianji', type: '隶属', label: '被贬外门抄书生', strength: 58, isCurrent: true, canonStatus: 'confirmed', isGhost: false, startsAt: '三年前', desc: '因师尊失踪受牵连，被内门贬至外院抄录旧档。', evidenceCh: 1 },
    { id: 'rel_9', sourceId: 'c_anchao_boss', targetId: 'f_anchao', type: '领袖', label: '暗潮社掌舵人', strength: 94, isCurrent: true, canonStatus: 'draft', isGhost: false, startsAt: '前史', desc: '坐镇西港沉船暗坞，把持全城借名潮契渠道。', evidenceCh: 4 },
    { id: 'rel_10', sourceId: 'f_yexun', targetId: 'f_anchao', type: '敌对', label: '封港稽查与走私暗战', strength: 76, isCurrent: true, canonStatus: 'confirmed', isGhost: false, startsAt: '三年前', desc: '夜巡司屡次清剿西港未果，双方围绕残章暗中角力。', evidenceCh: 2 },
    { id: 'rel_11', sourceId: 'f_anchao', targetId: 'l_westport', type: '据点', label: '沉船暗坞总舵', strength: 90, isCurrent: true, canonStatus: 'draft', isGhost: false, startsAt: '前史', desc: '借十余艘搁浅巨舶搭成法外之地。', evidenceCh: 4 },
    { id: 'rel_12', sourceId: 'c_peizhao', targetId: 'c_guchanggeng', type: '旧同门', label: '暗中护佑顾师旧部', strength: 70, isCurrent: true, canonStatus: 'draft', isGhost: true, startsAt: '第 2 章', desc: '书灵结合秘密账本推演：裴照故意拖延清剿令。', evidenceCh: 2 },
  ];

  // 7. M3 极简 2 表活账本（MemoryEntry + MemoryEntityLink: about / knows）
  // 严格遵守：按 originChapterOrder 防倒灌、只存 knows 不存 unaware、pinned 铁律不可静默覆盖
  const memoryEntries = [
    {
      id: 'm_1', category: 'fact', title: '夜钟三响后不可点灯（作者铁律）',
      content: '古钟第三响落地后全城严禁点灯；青灯一灭满三日，姓名必从底册与活人记忆褪尽。任何角色不可无代价豁免。',
      status: 'active', trustState: 'pinned', originChapterOrder: 1,
      about: [{ type: 'location', id: 'l_wugang', name: '雾港城' }, { type: 'world_rule', id: 'r_threebells', name: '夜钟三响禁灯律' }],
      keywords: ['三响', '古钟', '点灯', '青灯'],
    },
    {
      id: 'm_2', category: 'fact', title: '无主残章逢雾自渗湿墨',
      content: '沈砚掌中残章会在海雾起时自行渗出下一个即将失名者的姓名，墨迹不可擦除。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 1,
      about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }, { type: 'story_item', id: 'it_page', name: '无主残章' }],
      keywords: ['残章', '残页', '湿墨', '机枢书'],
    },
    {
      id: 'm_3', category: 'fact', title: '卖灯铺在全城记忆中已空置十年',
      content: '旧渡口卖灯铺已从街坊记忆里消失，唯独沈砚仍记得老人音容并藏有焦黑云纹灯牌。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 1,
      about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }, { type: 'character', id: 'c_laochen', name: '青灯老人' }, { type: 'location', id: 'l_dock', name: '旧渡口' }],
      keywords: ['卖灯', '灯牌', '青灯老鬼', '卖灯老陈'],
    },
    {
      id: 'm_4', category: 'fact', title: '沈砚与裴照在旧码头公开反目',
      content: '裴照持灰印搜捕令追缴残章，沈砚跃入水渠脱身；目前沈砚处于湿冷体弱、全城通缉状态。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 2,
      about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }, { type: 'character', id: 'c_peizhao', name: '裴照' }, { type: 'faction', id: 'f_yexun', name: '夜巡司' }],
      keywords: ['裴照', '搜捕令', '夜巡司', '水渠'],
    },
    {
      id: 'm_5', category: 'secret', title: '裴照暗中压下了内阁对沈砚的格杀密令',
      content: '裴照看似铁面追捕，实则故意在旧码头留出水渠逃生口，并在暗中拖延天机阁内门对顾师旧部的清剿。',
      status: 'active', trustState: 'pinned', originChapterOrder: 2,
      readerKnows: false,
      about: [{ type: 'character', id: 'c_peizhao', name: '裴照' }, { type: 'character', id: 'c_shenyan', name: '沈砚' }],
      knows: [{ type: 'character', id: 'c_peizhao', name: '裴照' }], // 沈砚不在 knows 中 => 沈砚 POV 时自动触发防泄密护栏！
      keywords: ['裴照', '夜巡司', '格杀'],
    },
    {
      id: 'm_6', category: 'secret', title: '阿雾实为三十年前守钟人一脉最后的失名孤女',
      content: '阿雾并非一年前才流落雾港，她是三十年前封港旧约的活体见证者，空灯笼里原本盛着她自己的名字。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 3,
      readerKnows: false,
      about: [{ type: 'character', id: 'c_awu', name: '阿雾' }, { type: 'story_item', id: 'it_lantern', name: '无芯青铜空灯笼' }],
      knows: [{ type: 'character', id: 'c_guchanggeng', name: '顾长庚' }], // 连阿雾自己都忘了！
      keywords: ['阿雾', '空灯笼', '提灯少女'],
    },
    {
      id: 'm_7', category: 'secret', title: '顾长庚未死，正藏身古钟塔暗层重写旧约',
      content: '三年前《机枢之书》失窃实为顾长庚自导自演，目的是把残页送到沈砚手中测试“以墨留名”。',
      status: 'active', trustState: 'pinned', originChapterOrder: 1,
      readerKnows: false,
      about: [{ type: 'character', id: 'c_guchanggeng', name: '顾长庚' }, { type: 'location', id: 'l_belltower', name: '古钟塔' }],
      knows: [{ type: 'character', id: 'c_guchanggeng', name: '顾长庚' }, { type: 'character', id: 'c_laochen', name: '青灯老人' }],
      keywords: ['顾长庚', '顾师', '机枢之书', '玉钥'],
    },
    {
      id: 'm_8', category: 'thread', title: '阿雾的影子比本人淡去一半',
      content: '第3章月光下沈砚发现阿雾的影子像被水冲稀的宿墨；须在后续揭示这与“影随灯生”及她本名下落的关系。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 3, plannedPayoffChapter: 4,
      about: [{ type: 'character', id: 'c_awu', name: '阿雾' }, { type: 'world_rule', id: 'r_shadow', name: '影随灯生' }],
      keywords: ['影子', '阿雾', '宿墨'],
    },
    {
      id: 'm_9', category: 'thread', title: '焦黑云纹灯牌靠近名册库为何发烫',
      content: '从卖灯铺灰烬拾得的青铜灯牌刻有天机阁云纹，在第2章末逼近旧名册库时自行发热。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 1, plannedPayoffChapter: 4,
      about: [{ type: 'story_item', id: 'it_plaque', name: '焦黑云纹灯牌' }, { type: 'location', id: 'l_registry', name: '城南旧名册库' }],
      keywords: ['灯牌', '发烫', '云纹'],
    },
    {
      id: 'm_10', category: 'thread', title: '《机枢之书》其余散页的下落',
      content: '全书共十二页，沈砚仅得其一，其余散落于天机阁内库、暗潮社与古钟塔。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 1, plannedPayoffChapter: 12,
      about: [{ type: 'story_item', id: 'it_page', name: '无主残章' }, { type: 'faction', id: 'f_tianji', name: '天机阁' }],
      keywords: ['机枢之书', '散页'],
    },
    {
      id: 'm_11', category: 'thread', title: '卖灯老人为何从城中消失（已部分揭晓）',
      content: '第1章抛出的核心悬念——为何街坊都忘了卖灯铺？第3章已实证源于古钟三响后底册先褪墨。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 1, plannedPayoffChapter: 3,
      about: [{ type: 'character', id: 'c_laochen', name: '青灯老人' }, { type: 'location', id: 'l_registry', name: '城南旧名册库' }],
      keywords: ['卖灯老人', '消失'],
    },
    {
      id: 'm_12', category: 'fact', title: '沈砚以为自己完全免疫海雾遗忘（将被第3章新事实取代）',
      content: '第1章末沈砚因唯有自己记得卖灯老人，误判残章让自己彻底免疫失名法则。',
      status: 'active', trustState: 'confirmed', originChapterOrder: 1,
      about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }],
      keywords: ['免疫', '沈砚'],
    },
  ];
  // 补齐至 32 条真实感记忆条目（体现长篇活账本规模）
  for (let i = 13; i <= 32; i++) {
    const chOrd = Math.min(3, 1 + (i % 3));
    const cat = i % 5 === 0 ? 'thread' : i % 7 === 0 ? 'secret' : 'fact';
    memoryEntries.push({
      id: `m_${i}`,
      category: cat,
      title: cat === 'thread' ? `伏笔 · 雾港旧案线索 #${i}` : cat === 'secret' ? `隐秘 · 旧约细节 #${i}` : `风物定论 · 雾港实录 #${i}`,
      content: `来源于第 ${chOrd} 章的既有正史细节，确保长篇连写至百章时不吃书。`,
      status: i > 29 ? 'closed' : 'active',
      trustState: 'confirmed',
      originChapterOrder: chOrd,
      plannedPayoffChapter: cat === 'thread' ? 6 + (i % 20) : undefined,
      readerKnows: cat === 'secret' ? false : undefined,
      knows: cat === 'secret' ? [{ type: 'faction', id: 'f_tianji', name: '天机阁' }] : undefined,
      about: [{ type: 'location', id: 'l_wugang', name: '雾港城' }],
      keywords: [],
    });
  }

  // 8. 第 3 章「本章收工单」待审记忆提案（M3-4 / M3-5 核心闭环：create / update / close / supersede / conflict！）
  const chapter3Wrapup = {
    chapterN: 3,
    applied: false,
    summaryDraft: '古钟三响落地，青灯老人灯灭失名并留下“名册”遗言；提着空灯笼、影子极淡的失名少女阿雾现身救下沈砚并达成同行交易；二人夜探城南旧名册库，亲眼见户籍底册先于活人记忆褪墨，且“沈砚”二字的一撇也已渗出青雾。',
    operations: [
      {
        id: 'op_1', action: 'create', category: 'fact', checked: true, highRisk: false,
        title: '城南旧名册库底册先褪墨，而后全城同步遗忘',
        content: '实证失名机制：凡户籍底册姓名泛白剥落，城中活人记忆即同步抹去该人。',
        about: [{ type: 'location', id: 'l_registry', name: '城南旧名册库' }, { type: 'character', id: 'c_shenyan', name: '沈砚' }],
      },
      {
        id: 'op_2', action: 'create', category: 'thread', checked: true, highRisk: false,
        title: '沈砚底册之名最后一笔渗出青雾（倒计时伏笔）',
        content: '在旧名册库杂役附页里，“沈砚”二字边角已现青雾，暗示他并非绝对免疫失名。',
        plannedPayoffChapter: 10,
        about: [{ type: 'character', id: 'c_shenyan', name: '沈砚' }, { type: 'location', id: 'l_registry', name: '城南旧名册库' }],
      },
      {
        id: 'op_3', action: 'update', category: 'fact', checked: true, highRisk: false, targetId: 'm_3',
        title: '更新 · 青灯老人已于第 3 章 #1 彻底灯灭失名',
        content: '补充：第3章 #1 场古钟三响后老人青灯自断、化雾消失，遗留无芯空灯笼由阿雾接手。',
      },
      {
        id: 'op_4', action: 'close', category: 'thread', checked: true, highRisk: true, targetId: 'm_11',
        title: '收束伏笔 · 卖灯老人为何从城中消失',
        content: '第3章 #1 与 #3 场已完整揭示古钟熄灯与底册褪墨机制，建议将该伏笔标记为已收束（closed）。',
      },
      {
        id: 'op_5', action: 'supersede', category: 'fact', checked: true, highRisk: true, targetId: 'm_12',
        title: '取代旧判断 · 沈砚并非免疫遗忘，只是褪墨更慢',
        content: '旧条目「沈砚以为自己完全免疫海雾遗忘」已过时，以第3章 #3 目睹自身名字渗雾的新事实取代。',
      },
      {
        id: 'op_6', action: 'conflict', category: 'fact', checked: false, highRisk: true, touchesPinned: true, targetId: 'm_1',
        title: '冲突告警 · 触碰作者铁律「夜钟三响后不可点灯」',
        content: '第3章 #2 描写阿雾所提空灯笼在三响后仍“留有余温”，疑似擦边铁律「夜钟三响后不可点灯」；请确认属于“无芯余温（不违律）”而忽略此修改，或显式勾选覆盖铁律说明。',
      },
    ],
  };

  // 9. 书灵推演沙盘待审提案（覆盖 Track C 7 类资产 + 因果联动包）
  const sandtableDrafts = [
    {
      id: 'sd_1', kind: 'factions', glyph: '势', tag: '势力 · 西港暗线联动', status: 'pending', checked: true,
      name: '暗潮社 · 湿墨堂', role: '地下借名交易核心分舵',
      summary: '暗潮社专司起草与保管“借名潮契”的核心账房，设于三艘连环沉船底舱，非熟客持铜牌不可入。',
      extraLabel: '核心冲突', extra: '既想用沈砚的残章验真伪，又忌惮夜巡司顺藤摸瓜端掉暗坞。',
      links: ['据点 → 沉船暗坞', '依循 → 潮契不可背'],
    },
    {
      id: 'sd_2', kind: 'locations', glyph: '地', tag: '地点 · 西港暗线联动', status: 'pending', checked: true,
      name: '沉船暗坞 · 潮汐桥', role: '秘境入口',
      summary: '仅在每日退潮两刻钟内露出水面的礁石栈桥，桥面嵌满刻着失名者旧姓的铁钉。',
      extraLabel: '通行规则', extra: '涨潮即没入海底，外人若无灯笼照路极易在雾中绕回原地。',
      links: ['隶属 → 暗潮社 · 湿墨堂'],
    },
    {
      id: 'sd_3', kind: 'world_rules', glyph: '界', tag: '世界规则 · 硬法则', status: 'pending', checked: true,
      name: '借名三日必还律', role: '硬规则 · 代价',
      summary: '凡借用他人姓名躲过海雾者，满三日必须归还并留下一段等重记忆，否则借用者与原主姓名同时碎裂。',
      extraLabel: '违背后果', extra: '双倍褪墨，且残页无法重抄。',
      links: ['约束 → 暗潮社 · 湿墨堂'],
    },
    {
      id: 'sd_4', kind: 'story_items', glyph: '器', tag: '道具 · 关键器物', status: 'pending', checked: true,
      name: '湿墨印泥盒', role: '暗潮社契约信物',
      summary: '以深海墨鱼汁混入旧名册灰烬制成的暗青印泥，按下的指印能在海雾中三日不散。',
      extraLabel: '使用代价', extra: '每次按印都会令指尖失去一段细微旧忆。',
      links: ['出自 → 沉船暗坞 · 潮汐桥'],
    },
  ];

  // 10. 编年年表（M3 后置规划预览数据）
  const chronicle = [
    { id: 'ce_1', era: 'pre', storyOrder: 10, chOrder: 0, timeLabel: '三十年前 · 深秋', source: '前史手记', title: '雾港初封，古钟立三响之禁', summary: '无名海雾连罩七夜，天机阁与旧宗合力铸钟定规。', entities: ['雾港城', '天机阁'] },
    { id: 'ce_2', era: 'pre', storyOrder: 20, chOrder: 12, isFlashback: true, timeLabel: '三十年前 · 封港次夜', source: '倒叙 · 第 12 章', title: '顾长庚与青灯老人立灯影旧约', summary: '顾长庚托付半页《机枢之书》与灯影秘约。', entities: ['顾长庚', '青灯老人'] },
    { id: 'ce_3', era: 'pre', storyOrder: 30, chOrder: 0, timeLabel: '三年前 · 霜降夜', source: '前史手记', title: '《机枢之书》失窃，顾长庚失踪', summary: '藏书阁失窃当夜大雾再起，沈砚被贬外门抄书。', entities: ['顾长庚', '沈砚', '天机阁'] },
    { id: 'ce_4', era: 'main', storyOrder: 110, chOrder: 1, timeLabel: '雾历廿年秋 · 第一夜', source: '自动投影 · 第 1 章', title: '沈砚得无主残章，旧渡卖灯铺一夜成空', summary: '全城同步遗忘卖灯老人，唯独沈砚记清音容并拾得云纹灯牌。', entities: ['沈砚', '青灯老人'] },
    { id: 'ce_5', era: 'main', storyOrder: 120, chOrder: 2, timeLabel: '雾历廿年秋 · 第二日暮', source: '自动投影 · 第 2 章', title: '裴照封锁旧码头，昔日同门正面对峙', summary: '沈砚与裴照关系由同门转为敌对，跃入暗渠脱身。', entities: ['沈砚', '裴照', '夜巡司'] },
    { id: 'ce_6', era: 'main', storyOrder: 130, chOrder: 3, timeLabel: '雾历廿年秋 · 第三夜子丑之交', source: '自动投影 · 第 3 章', title: '三响钟落青灯灭，沈砚遇阿雾探旧名册库', summary: '实证底册先褪墨机制；沈砚惊见自己名字一撇渗出青雾。', entities: ['沈砚', '阿雾', '城南旧名册库'] },
  ];

  return {
    project,
    volumes,
    chapters,
    characters,
    locations,
    factions,
    worldRules,
    species,
    assets,
    worldItems,
    relationships,
    memoryEntries,
    chapter3Wrapup,
    sandtableDrafts,
    chronicle,
  };
})();
