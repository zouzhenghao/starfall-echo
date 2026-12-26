// 星陨回响 · 附加版《回响审判：躲避球》—— 数据表
// Undertale 风格回合制弹幕躲避：心形 SOUL、打字机对话、命令菜单、像素弹幕球

export const VERSION = '1.0.0';
export const ARENA = { w: 360, h: 216 };
export const SOUL_BASE = { speed: 128, radius: 5.2, hitRadius: 2.9, gravity: 560, jump: 255 };

export const DIFFICULTIES = [
  {
    id: 'easy', name: '简单', en: 'STORY MODE', icon: '♥',
    desc: '慢速弹幕、更小心形判定、每幕自动回血并显示安全提示。想轻松体验剧情与演出，选这个。',
    bulletSpeed: 0.62, density: 0.52, hitbox: 0.72, hp: 30, kr: 0.28,
    bossHp: 0.68, counterCd: 0.34, hint: true, mindRead: false,
    scoreMult: 0.6, attackTime: 0.92, telegraph: 1.35,
  },
  {
    id: 'normal', name: '标准', en: 'NORMAL', icon: '◈',
    desc: '正统的躲避球节奏：有压力、有规律，背板与走位都能救你。',
    bulletSpeed: 0.86, density: 0.78, hitbox: 0.88, hp: 20, kr: 0.6,
    bossHp: 1.0, counterCd: 0.52, hint: false, mindRead: false,
    scoreMult: 1.0, attackTime: 1.0, telegraph: 1.0,
  },
  {
    id: 'hard', name: '困难', en: 'HARD', icon: '⚡',
    desc: '弹速与密度明显提升，组合招式加入。需要专注与稳定的微操。',
    bulletSpeed: 1.14, density: 1.15, hitbox: 1.0, hp: 12, kr: 1.0,
    bossHp: 1.35, counterCd: 0.68, hint: false, mindRead: false,
    scoreMult: 1.6, attackTime: 1.08, telegraph: 0.88,
  },
  {
    id: 'judgement', name: '审判级', en: 'JUDGEMENT', icon: '♛',
    desc: '极难。弹幕密到几乎没有缝隙、出招不讲情面，高阶段还会预判你的走位。给想被虐的人。',
    bulletSpeed: 1.42, density: 1.48, hitbox: 1.04, hp: 8, kr: 1.45,
    bossHp: 1.8, counterCd: 0.85, hint: false, mindRead: true,
    scoreMult: 2.6, attackTime: 1.16, telegraph: 0.72,
  },
];
export const DIFFICULTY_MAP = Object.fromEntries(DIFFICULTIES.map(d => [d.id, d]));

export const ACTS = [
  { id: 'endure', name: '承受', en: 'ENDURE', icon: '♥', desc: '稳稳躲过这一回合，结束时恢复少量生命' },
  { id: 'counter', name: '反击', en: 'COUNTER', icon: '⚡', desc: '躲避中按空格/点击可掷回光弹，命中削减对方耐力' },
  { id: 'guard', name: '护盾', en: 'GUARD', icon: '◈', desc: '本回合可手动格挡一次必中球，代价是少量生命' },
  { id: 'yield', name: '认输', en: 'YIELD', icon: '✕', desc: '放下心形，直接结束这一局' },
];

export const BOONS = [
  { id: 'focus', name: '凝神', desc: '心形判定再缩小一点', icon: '✦' },
  { id: 'swift', name: '轻步', desc: '心形移动更灵活', icon: '↯' },
  { id: 'mend', name: '自愈', desc: '每回合结束恢复 1 点生命', icon: '♥' },
  { id: 'riposte', name: '回响', desc: '反击光弹冷却缩短', icon: '⚡' },
];

export const BOSSES = [
  {
    id: 'courier', name: '星尘信使 · 璃', short: '璃', en: 'LIRI THE COURIER',
    color: '#ff9ec7', accent: '#ffd9ec', hp: 90,
    portrait: ['  .----.', ' ( o  o )', '  \\ ~~ /', '   `---`'],
    intro: [
      '* 嘿，停下来一下。你也是被那颗坠落的星喊过来的吧？',
      '* 别紧张，我只是负责「投递」而已……至于投的是什么，等下你就知道了。',
      '* 规则很简单：别让球碰到你的心。碰到了，它就会一直疼，像回响一样。',
    ],
    cycle: [
      '* 接好啦——第一颗，只是热身。',
      '* 咦，你居然躲开了？那下一颗稍微带点弯。',
      '* 墙会帮我把球送回来哦，别站错位置。',
      '* 呼叫支援……喂，零式，该你上场了。',
    ],
    phase2: '* 好吧好吧，我认真一点。可别说我欺负人。',
    defeat: '* ……漂亮。这颗星，就交给你了。',
    attacks: ['starRain', 'wallToss', 'bounce', 'twin', 'metronome', 'echoWave'],
  },
  {
    id: 'warden', name: '星环守卫 · 零式', short: '零式', en: 'WARDEN-0',
    color: '#7ce7ff', accent: '#c9f6ff', hp: 150,
    portrait: ['  [====]', ' | <>  |', ' |  -- |', '  [====]'],
    intro: [
      '* 检测到未登记的心形信号。',
      '* 我是星环守卫零式。这里不是通道，是筛子。',
      '* 重力会被改写，球会分裂，也会追着你跑。',
      '* 但请记住：每一波弹幕，都留着一条能走的路。',
    ],
    cycle: [
      '* 下降。别踩到地面。',
      '* 裂变体启动。一颗变三颗，三颗变九颗。',
      '* 正在锁定你的坐标……现在。',
      '* 光子网格展开，间隙只有零点几秒。',
    ],
    phase2: '* 修正协议：不再保留多余公差。',
    defeat: '* 信号通过。……我终于可以下班了。',
    attacks: ['starRain', 'wallToss', 'split', 'homing', 'blueJump', 'grid', 'sweep', 'orbit', 'echoWave', 'noEscape'],
  },
  {
    id: 'observer', name: '观测者 · 渊', short: '渊', en: 'ABYSS THE OBSERVER',
    color: '#ff5f6d', accent: '#ffc2a8', hp: 240,
    portrait: ['  /----\\', ' | ><  |', ' |  == |', '  \\----/'],
    intro: [
      '* 哦？一路打到这儿了。还带着一颗没碎的心。',
      '* 我见过太多人，在第二幕就学着放弃。你倒是挺倔。',
      '* 我投球从不看运气——我看你下一步想往哪边躲。',
      '* 所以，别「想」太多。让我猜不到你，才算你赢。',
    ],
    cycle: [
      '* 慢一点……不，快一点。这样才够味。',
      '* 你刚才往右挪了三像素。我记住了。',
      '* 这颗球会拐弯。它比你还了解你自己。',
      '* 网格、陨石、假动作，一起上。别眨眼。',
      '* 喂，你该不会偷偷按了上上下下左右左右BA吧？……我看见了。',
    ],
    phase2: '* 好了，玩笑到此为止。现在，是真正的「审判」。',
    defeat: '* ……哈。真有意思。这局，算你赢。',
    attacks: [
      'starRain', 'wallToss', 'spiral', 'crossfire', 'bounce', 'split', 'homing',
      'blueJump', 'grid', 'sweep', 'fakeout', 'orbit', 'echoWave', 'meteor',
      'twin', 'phaseShift', 'gravityWell', 'dodgeBall', 'noEscape', 'metronome',
      'judgement', 'flurry',
    ],
  },
];
export const BOSS_MAP = Object.fromEntries(BOSSES.map(b => [b.id, b]));

export const ENDLESS = {
  id: 'endless', name: '无尽回响', short: '∞', en: 'ENDLESS ECHO',
  color: '#c9a4ff', accent: '#f0e2ff', hp: 9999,
  portrait: ['  ( () )', '  \\    /', '   `--` ', '        '],
  intro: ['* 星不会落下，球也不会停。', '* 看看你能把这场躲避球，打到第几回合。'],
  cycle: ['* 下一轮，密度上调。', '* 还在？不错。', '* 让你喘口气……才怪。'],
  phase2: '* 极限回响启动。',
  defeat: '* 记录已定格。',
  attacks: BOSSES[2].attacks,
};

export const ACHIEVEMENTS = [
  { id: 'firstDodge', name: '第一颗星', desc: '完整躲过第一个回合', icon: '✦' },
  { id: 'perfectRound', name: '毫发无伤', desc: '一回合内未受任何伤害', icon: '♥' },
  { id: 'counter10', name: '以彼之道', desc: '单局反击命中 10 次', icon: '⚡' },
  { id: 'guard5', name: '临阵格挡', desc: '单局手动格挡 5 次', icon: '◈' },
  { id: 'clearEasy', name: '轻松投递', desc: '简单难度通关三幕', icon: '◈' },
  { id: 'clearJudge', name: '审判免疫', desc: '审判级难度通关三幕', icon: '♛' },
  { id: 'endless10', name: '不停的心', desc: '无尽模式撑过 10 回合', icon: '∞' },
  { id: 'observer', name: '协议解锁', desc: '找到隐藏的观测者协议', icon: '◉' },
];

export const OBSERVER_PRESETS = {
  sightseeing: { name: '轻松观光', desc: '自动躲避 + 无敌 + 自动对话 + 慢速', flags: { autoPilot: true, god: true, autoDialogue: true, slowTime: 0.45 } },
  practice:    { name: '背板练习', desc: '自动躲避 + 轨迹可视化 + 判定缩小 + 无限反击', flags: { autoPilot: true, pathViz: true, safeViz: true, smallHit: true, infCounter: true, autoDialogue: true } },
  stress:      { name: '极限压测', desc: '自动躲避 + 2× 弹速 + 轨迹可视化 + 遥测', flags: { autoPilot: true, timeScale: 2, pathViz: true, telemetry: true, autoDialogue: true } },
  reset:       { name: '全部关闭', desc: '关闭所有辅助能力', flags: {} },
};
