// 《星陨回响》静态内容数据：角色、武器、遗物、敌人、星王、星域、天赋、成就
// 纯数据模块，不依赖 DOM，便于 Node 单测直接导入。

export const GAME_TITLE = '星陨回响';

export const RARITY = {
  common: { name: '普通', cls: '' },
  rare: { name: '稀有', cls: 'rare' },
  epic: { name: '史诗', cls: 'epic' },
  legend: { name: '传说', cls: 'legend' },
};

export const CHARACTERS = [
  {
    id: 'ranger', name: '游侠 · 岚', title: '星环拾荒者', icon: '➶',
    desc: '均衡而迅捷，闪避冷却最短，擅长在弹幕缝隙里穿梭。',
    hp: 110, speed: 228, damage: 1, area: 1, xp: 1, luck: 1.05, dodgeCd: 3.2,
    startWeapon: 'pulse', passive: '闪避后 1.5 秒内暴击率 +35%',
    bars: { 生命: 3, 机动: 5, 火力: 4 },
  },
  {
    id: 'engineer', name: '工程师 · 砾', title: '废舰机械师', icon: '⚙',
    desc: '生命厚实、遗物拾取范围更大，开局自带哨戒炮替你火力压制。',
    hp: 145, speed: 198, damage: 0.95, area: 1.05, xp: 1, luck: 1.15, dodgeCd: 4.2,
    startWeapon: 'turret', passive: '宝箱与遗物出现率 +18%，拾取范围 +40%',
    bars: { 生命: 5, 机动: 2, 火力: 4 },
  },
  {
    id: 'arcanist', name: '秘术师 · 汐', title: '回响观测员', icon: '✧',
    desc: '脆弱却璀璨，经验获取更快、技能范围更大，升级节奏领先全场。',
    hp: 85, speed: 216, damage: 1.12, area: 1.22, xp: 1.28, luck: 1.1, dodgeCd: 3.8,
    startWeapon: 'orbit', passive: '经验 +28%，攻击范围 +22%',
    bars: { 生命: 2, 机动: 4, 火力: 5 },
  },
  {
    id: 'vanguard', name: '重装 · 岳', title: '旧舰守卫', icon: '⛨',
    desc: '自带再生护盾与近身震荡场，越是被包围越能稳住阵线。',
    hp: 175, speed: 186, damage: 1.04, area: 1.15, xp: 0.95, luck: 1, dodgeCd: 4.6,
    startWeapon: 'shock', passive: '每 8 秒回复 1 点护盾，护盾上限 3',
    bars: { 生命: 5, 机动: 2, 火力: 3 },
  },
];

// 12 把基础武器 + 12 把进化形态（进化不占独立槽，替换原武器并升星）
export const WEAPONS = [
  { id: 'pulse', name: '脉冲双枪', icon: '⌁', rarity: 'common', maxLevel: 5, cooldown: 0.72, damage: 12, speed: 520, count: 1, pierce: 0, kind: 'bullet',
    desc: '向最近的异体连发高能脉冲弹。', levelTxt: ['基础单发', '弹数 +1', '伤害 +30%', '射速 +18%', '弹数 +1、穿透 +1'],
    evolveTo: 'starlink', evolveRelic: 'haste' },
  { id: 'orbit', name: '星轨光刃', icon: '◌', rarity: 'common', maxLevel: 5, cooldown: 1.4, damage: 18, speed: 0, count: 2, radius: 62, kind: 'orbit',
    desc: '两柄光刃绕身旋转，切割贴近的一切。', levelTxt: ['2 柄环绕', '半径 +18%', '伤害 +35%', '光刃 +1', '转速与伤害提升'],
    evolveTo: 'moonwheel', evolveRelic: 'area' },
  { id: 'arc', name: '电弧线圈', icon: '⚡', rarity: 'rare', maxLevel: 5, cooldown: 1.85, damage: 22, speed: 0, count: 2, range: 230, kind: 'chain',
    desc: '释放跳跃电弧，在敌群间连锁传导。', levelTxt: ['跳跃 2 次', '跳跃 +1', '伤害 +35%', '跳跃 +1', '连锁伤害翻倍'],
    evolveTo: 'stormgrid', evolveRelic: 'crit' },
  { id: 'singularity', name: '引力奇点', icon: '●', rarity: 'epic', maxLevel: 5, cooldown: 4.6, damage: 26, speed: 0, count: 1, radius: 105, kind: 'vortex',
    desc: '投出微型黑洞，持续牵引并碾碎周围异体。', levelTxt: ['持续 2.2 秒', '范围 +20%', '伤害 +40%', '持续 +1 秒', '牵引翻倍'],
    evolveTo: 'blackhole', evolveRelic: 'magnet' },
  { id: 'frost', name: '霜冻射线', icon: '❄', rarity: 'rare', maxLevel: 5, cooldown: 1.5, damage: 14, speed: 0, count: 1, range: 270, kind: 'beam',
    desc: '瞬间冻结前方扇形区域并造成碎冰伤害。', levelTxt: ['减速 35%', '伤害 +30%', '范围 +25%', '冻结 0.8 秒', '碎冰额外爆裂'],
    evolveTo: 'absolutezero', evolveRelic: 'cooldown' },
  { id: 'flame', name: '烈焰喷射', icon: '♨', rarity: 'common', maxLevel: 5, cooldown: 1.1, damage: 11, speed: 240, count: 1, range: 190, kind: 'cone',
    desc: '朝最近目标喷出灼热火浪，留下短暂余烬。', levelTxt: ['基础火浪', '宽度 +30%', '伤害 +35%', '附加灼烧', '余烬范围翻倍'],
    evolveTo: 'solarjet', evolveRelic: 'power' },
  { id: 'turret', name: '自动哨戒炮', icon: '▣', rarity: 'rare', maxLevel: 5, cooldown: 1.05, damage: 13, speed: 480, count: 1, kind: 'turret',
    desc: '在身旁部署浮空炮台，自动索敌射击。', levelTxt: ['1 座炮台', '射速 +20%', '炮台 +1', '伤害 +35%', '炮台 +1'],
    evolveTo: 'swarm', evolveRelic: 'multishot' },
  { id: 'shock', name: '震荡力场', icon: '◎', rarity: 'common', maxLevel: 5, cooldown: 2.2, damage: 16, speed: 0, count: 1, radius: 96, kind: 'nova',
    desc: '以自身为中心爆发冲击波，击退并震伤近身异体。', levelTxt: ['基础冲击', '半径 +20%', '伤害 +40%', '击退翻倍', '附加护盾回复'],
    evolveTo: 'resonance', evolveRelic: 'armor' },
  { id: 'missile', name: '追踪飞弹', icon: '➤', rarity: 'rare', maxLevel: 5, cooldown: 1.7, damage: 24, speed: 290, count: 2, kind: 'homing',
    desc: '射出会自动拐弯的寻的飞弹，命中后小范围爆炸。', levelTxt: ['2 枚飞弹', '爆炸范围 +20%', '飞弹 +1', '伤害 +40%', '飞弹 +2'],
    evolveTo: 'hive', evolveRelic: 'multishot' },
  { id: 'meteor', name: '陨石召唤', icon: '☄', rarity: 'epic', maxLevel: 5, cooldown: 3.8, damage: 44, speed: 0, count: 2, radius: 78, kind: 'meteor',
    desc: '呼叫星环残骸砸向敌群密集处。', levelTxt: ['2 颗陨石', '伤害 +35%', '陨石 +1', '范围 +25%', '留下熔岩裂隙'],
    evolveTo: 'skysfall', evolveRelic: 'power' },
  { id: 'aegis', name: '弹幕护盾', icon: '◈', rarity: 'epic', maxLevel: 5, cooldown: 0.1, damage: 8, speed: 0, count: 1, kind: 'aegis',
    desc: '环绕的棱镜护盾会抵消敌方弹幕，并反弹能量弹。', levelTxt: ['抵消 1 发', '反弹伤害 +50%', '抵消 +1 发', '护盾回转加速', '反弹变为穿透激光'],
    evolveTo: 'prism', evolveRelic: 'armor' },
  { id: 'reaper', name: '灵魂收割', icon: '✦', rarity: 'legend', maxLevel: 5, cooldown: 2.9, damage: 30, speed: 0, count: 1, radius: 150, kind: 'soul',
    desc: '收割范围内最虚弱的异体，按已损失生命追加伤害。', levelTxt: ['收割 1 目标', '范围 +20%', '伤害 +35%', '收割 +1', '击杀回血'],
    evolveTo: 'voidecho', evolveRelic: 'vampire' },

  { id: 'rail', name: '磁轨炮', icon: '⇶', rarity: 'rare', maxLevel: 5, cooldown: 1.65, damage: 38, speed: 880, count: 1, pierce: 3, kind: 'rail',
    desc: '发射瞬间贯穿战场的电离磁轨，沿途留下灼热轨迹。', levelTxt: ['基础贯穿', '伤害 +30%', '穿透 +2', '射速 +20%', '轨迹伤害翻倍'],
    evolveTo: 'ionlance', evolveRelic: 'pierce' },
  { id: 'storm', name: '雷暴信标', icon: '⛈', rarity: 'epic', maxLevel: 5, cooldown: 3.4, damage: 28, speed: 0, count: 1, radius: 130, kind: 'storm',
    desc: '在敌群密集处布下雷云，持续落雷并附加短暂麻痹。', levelTxt: ['1 片雷云', '范围 +20%', '落雷 +1', '伤害 +35%', '雷云持续 +1.5 秒'],
    evolveTo: 'tempest', evolveRelic: 'cooldown' },

  // ---- 进化形态 ----
  { id: 'starlink', name: '星链连射', icon: '✧', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 0.42, damage: 24, speed: 620, count: 4, pierce: 2, kind: 'bullet',
    desc: '【进化】四道星链穿透整片战场，暴击触发分裂弹。' },
  { id: 'moonwheel', name: '回旋月轮', icon: '☾', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 1.0, damage: 42, speed: 0, count: 5, radius: 96, kind: 'orbit',
    desc: '【进化】五柄巨型月轮高速回旋，贴近即被碾碎。' },
  { id: 'stormgrid', name: '雷暴矩阵', icon: '⛈', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 1.25, damage: 46, speed: 0, count: 1, range: 300, kind: 'chain',
    desc: '【进化】电弧跳跃 7 次并在落点引爆雷云。' },
  { id: 'blackhole', name: '黑洞漩涡', icon: '◉', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 3.6, damage: 66, speed: 0, count: 1, radius: 155, kind: 'vortex',
    desc: '【进化】巨型奇点将整片敌群卷入中心持续碾压。' },
  { id: 'absolutezero', name: '绝对零度', icon: '❅', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 1.05, damage: 40, speed: 0, count: 1, range: 340, kind: 'beam',
    desc: '【进化】全屏霜束冻结并让冻结目标碎裂成冰晶弹。' },
  { id: 'solarjet', name: '恒星喷流', icon: '☀', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 0.75, damage: 34, speed: 300, count: 1, range: 280, kind: 'cone',
    desc: '【进化】炽白喷流横扫前方，留下持续灼烧的星火带。' },
  { id: 'swarm', name: '蜂群炮台', icon: '✣', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 0.72, damage: 30, speed: 540, count: 1, kind: 'turret',
    desc: '【进化】四座自律炮台组成交叉火力网。' },
  { id: 'resonance', name: '共振冲击', icon: '❂', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 1.55, damage: 48, speed: 0, count: 1, radius: 165, kind: 'nova',
    desc: '【进化】双环共振波大范围击退并恢复护盾。' },
  { id: 'hive', name: '蜂巢导弹', icon: '✺', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 1.15, damage: 48, speed: 340, count: 6, kind: 'homing',
    desc: '【进化】一次齐射六枚智能导弹，覆盖整片战场。' },
  { id: 'skysfall', name: '天穹坠落', icon: '☄', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 2.7, damage: 92, speed: 0, count: 4, radius: 110, kind: 'meteor',
    desc: '【进化】四道陨星连坠，熔岩裂隙持续灼烧。' },
  { id: 'prism', name: '棱镜壁垒', icon: '◇', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 0.1, damage: 32, speed: 0, count: 1, kind: 'aegis',
    desc: '【进化】三面棱镜抵消弹幕并反弹穿透光束。' },
  { id: 'voidecho', name: '虚空回响', icon: '✴', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 1.8, damage: 78, speed: 0, count: 1, radius: 220, kind: 'soul',
    desc: '【进化】同时收割三名目标，每次击杀回复生命。' },
  { id: 'ionlance', name: '离子长枪', icon: '⟿', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 0.95, damage: 68, speed: 1100, count: 2, pierce: 6, kind: 'rail',
    desc: '【进化】双道离子长枪贯穿整片战场，留下高伤电离裂隙。' },
  { id: 'tempest', name: '风暴之眼', icon: '◉', rarity: 'legend', maxLevel: 1, evolved: true, cooldown: 2.2, damage: 54, speed: 0, count: 2, radius: 175, kind: 'storm',
    desc: '【进化】两片风暴雷云笼罩战场，高频落雷并大范围麻痹。' },
];

export const WEAPON_MAP = Object.fromEntries(WEAPONS.map(w => [w.id, w]));

export const RELICS = [
  { id: 'power', name: '炽核电池', icon: '▲', rarity: 'common', max: 5, desc: '全武器伤害 +12% / 级', effect: { damage: 0.12 } },
  { id: 'haste', name: '超频线圈', icon: '»', rarity: 'common', max: 5, desc: '攻击冷却 -8% / 级', effect: { haste: 0.08 } },
  { id: 'area', name: '空间扩幅器', icon: '◯', rarity: 'common', max: 5, desc: '攻击范围与弹体尺寸 +10% / 级', effect: { area: 0.10 } },
  { id: 'speed', name: '轻盈推进器', icon: '➤', rarity: 'common', max: 5, desc: '移动速度 +7% / 级', effect: { move: 0.07 } },
  { id: 'armor', name: '残舰装甲', icon: '⛨', rarity: 'common', max: 5, desc: '最大生命 +18 / 级，每秒回复 +0.3', effect: { hp: 18, regen: 0.3 } },
  { id: 'magnet', name: '引力牵引器', icon: '⊕', rarity: 'common', max: 5, desc: '经验拾取范围 +28% / 级', effect: { pickup: 0.28 } },
  { id: 'crit', name: '聚焦透镜', icon: '✧', rarity: 'rare', max: 5, desc: '暴击率 +6%，暴击伤害 +15% / 级', effect: { crit: 0.06, critDmg: 0.15 } },
  { id: 'multishot', name: '分裂棱镜', icon: '⋔', rarity: 'rare', max: 3, desc: '弹道类武器额外发射 +1 发 / 级', effect: { extra: 1 } },
  { id: 'pierce', name: '穿甲针', icon: '↠', rarity: 'rare', max: 3, desc: '弹体穿透 +1 / 级', effect: { pierce: 1 } },
  { id: 'cooldown', name: '低温电容', icon: '❄', rarity: 'rare', max: 4, desc: '技能冷却 -7%，敌人移速 -4% / 级', effect: { haste: 0.07, slow: 0.04 } },
  { id: 'vampire', name: '血色虹吸', icon: '♥', rarity: 'epic', max: 3, desc: '每击杀 18 名敌人回复 1 点生命 / 级', effect: { leech: 1 } },
  { id: 'luck', name: '星运罗盘', icon: '☘', rarity: 'rare', max: 4, desc: '稀有及以上强化出现率 +12% / 级', effect: { luck: 0.12 } },
  { id: 'growth', name: '回响增幅器', icon: '⌅', rarity: 'epic', max: 3, desc: '经验获取 +16% / 级', effect: { xp: 0.16 } },
  { id: 'bounce', name: '折跃棱晶', icon: '◇', rarity: 'epic', max: 3, desc: '弹体命中后弹射至附近目标 +1 次 / 级', effect: { bounce: 1 } },
  { id: 'shield', name: '相位护盾', icon: '◈', rarity: 'epic', max: 3, desc: '护盾上限 +1，每 12 秒恢复 1 点 / 级', effect: { shield: 1 } },
  { id: 'overdrive', name: '过载核心', icon: '✹', rarity: 'legend', max: 2, desc: '生命低于 40% 时伤害 +45% / 级、射速 +20% / 级', effect: { overdrive: 0.45 } },
  { id: 'overclock', name: '虚空超频', icon: '⌛', rarity: 'epic', max: 3, desc: '每次击杀额外回复 +0.35 星能 / 级', effect: { energy: 0.35 } },
  { id: 'echo', name: '回响共振', icon: '≋', rarity: 'rare', max: 3, desc: '每 10 层连击提供 +2.5% 伤害 / 级', effect: { echo: 0.025 } },
  { id: 'barrier', name: '折射力场', icon: '◈', rarity: 'epic', max: 3, desc: '护盾抵消伤害时向四周释放冲击波，伤害 +25% / 级', effect: { barrier: 0.25 } },
];
export const RELIC_MAP = Object.fromEntries(RELICS.map(r => [r.id, r]));

export const ENEMIES = [
  { id: 'drifter', name: '漂蚀体', icon: '•', hp: 22, speed: 62, damage: 8, radius: 11, xp: 3, behavior: 'chase', color: '#8fa8d8', minTime: 0 },
  { id: 'skitter', name: '裂爪虫', icon: '‹', hp: 16, speed: 108, damage: 7, radius: 9, xp: 4, behavior: 'dasher', color: '#ff8f9c', minTime: 20 },
  { id: 'spitter', name: '酸蚀孢子', icon: '◦', hp: 30, speed: 52, damage: 9, radius: 12, xp: 6, behavior: 'shooter', color: '#a7e07a', minTime: 45 },
  { id: 'brute', name: '铁壳巨兽', icon: '■', hp: 95, speed: 42, damage: 15, radius: 18, xp: 11, behavior: 'tank', color: '#c99b6a', minTime: 75 },
  { id: 'splitter', name: '双生晶核', icon: '❖', hp: 42, speed: 68, damage: 8, radius: 13, xp: 7, behavior: 'splitter', color: '#c78cff', minTime: 110 },
  { id: 'bomber', name: '自爆脉冲', icon: '✹', hp: 26, speed: 92, damage: 18, radius: 12, xp: 6, behavior: 'bomber', color: '#ffb45c', minTime: 140 },
  { id: 'phantom', name: '相位幽影', icon: '◌', hp: 34, speed: 88, damage: 11, radius: 11, xp: 8, behavior: 'phantom', color: '#6be5ff', minTime: 190 },
  { id: 'healer', name: '愈合结节', icon: '✚', hp: 55, speed: 50, damage: 6, radius: 13, xp: 10, behavior: 'healer', color: '#6ee7a8', minTime: 240 },
  { id: 'summoner', name: '巢母', icon: '⬢', hp: 110, speed: 38, damage: 10, radius: 17, xp: 15, behavior: 'summoner', color: '#ff6b8a', minTime: 320 },
  { id: 'lancer', name: '星矛冲锋者', icon: '➤', hp: 78, speed: 76, damage: 16, radius: 14, xp: 12, behavior: 'charge', color: '#ffe07a', minTime: 420 },
  { id: 'wisp', name: '星尘幽灯', icon: '✧', hp: 48, speed: 96, damage: 11, radius: 11, xp: 13, behavior: 'orbiter', color: '#7ce9ff', minTime: 150 },
  { id: 'warden', name: '棱镜守卫', icon: '◆', hp: 145, speed: 44, damage: 18, radius: 19, xp: 20, behavior: 'reflect', color: '#c78cff', minTime: 300 },
];
// 追击型小兵相对「角色基础移速」的倍率：常规约 0.82~0.86（紧跟主角、不再像蜗牛），
// 冲刺/疾行时短时略快于主角约 1.04~1.10 倍，兼顾追击压迫感与走位公平性。
// 玩家通过移速遗物/天赋/闪避可真正拉开差距。远程、阵地、坦克型保留原速。
export const CHASER_SPEED_RATIO = {
  drifter: 0.84,
  skitter: 0.82,
  splitter: 0.83,
  bomber: 0.86,
  phantom: 0.84,
};

export const BOSSES = [
  { id: 'warden', name: '坠星守望者', icon: '◈', time: 180, hp: 1150, speed: 58, damage: 16, radius: 32, xp: 120, color: '#ff6b8a', pattern: 'ring', score: 600 },
  { id: 'weaver', name: '回响织网者', icon: '✳', time: 420, hp: 4000, speed: 66, damage: 20, radius: 36, xp: 260, color: '#a78bfa', pattern: 'spiral', score: 1600 },
  { id: 'devourer', name: '深渊吞噬者', icon: '◉', time: 720, hp: 11500, speed: 52, damage: 25, radius: 42, xp: 520, color: '#ffcb6b', pattern: 'cross', score: 4000 },
  { id: 'sovereign', name: '星环终焉王', icon: '♛', time: 840, hp: 23000, speed: 72, damage: 30, radius: 48, xp: 1200, color: '#5ee7ff', pattern: 'all', score: 10000 },
];
export const BOSS_MAP = Object.fromEntries(BOSSES.map(b => [b.id, b]));

export const BIOMES = [
  { name: '坠星平原', until: 180, bg: '#070d1c', grid: 'rgba(94,231,255,.06)', nebula: '#14264d', enemies: ['drifter', 'skitter', 'spitter'] },
  { name: '锈铁裂谷', until: 420, bg: '#140c1c', grid: 'rgba(255,155,110,.06)', nebula: '#3b1c3a', enemies: ['drifter', 'skitter', 'spitter', 'brute', 'splitter'] },
  { name: '霜蚀回廊', until: 660, bg: '#081820', grid: 'rgba(110,231,255,.06)', nebula: '#103b48', enemies: ['skitter', 'brute', 'splitter', 'bomber', 'phantom', 'healer', 'wisp'] },
  { name: '熔核深空', until: 900, bg: '#1a0f14', grid: 'rgba(255,203,107,.06)', nebula: '#4a1d24', enemies: ['brute', 'splitter', 'bomber', 'phantom', 'healer', 'summoner', 'lancer', 'warden'] },
  { name: '终焉星环', until: Infinity, bg: '#0d0a1f', grid: 'rgba(167,139,250,.07)', nebula: '#2c1c58', enemies: ['splitter', 'bomber', 'phantom', 'healer', 'summoner', 'lancer', 'spitter', 'wisp', 'warden'] },
];

export const EVENTS = [
  { id: 'swarm', name: '异体潮涌', desc: '刷怪速度翻倍，持续 22 秒', duration: 22 },
  { id: 'meteor', name: '陨石雨', desc: '天降陨石轰击战场，小心脚下', duration: 14 },
  { id: 'gold', name: '星尘喷流', desc: '击杀星尘掉落 +60%，持续 25 秒', duration: 25 },
  { id: 'frenzy', name: '过载共振', desc: '全武器射速 +35%，持续 20 秒', duration: 20 },
  { id: 'gravity', name: '重力异常', desc: '异体移速 -30%，拾取范围 ×1.8，持续 20 秒', duration: 20 },
  { id: 'eclipse', name: '星蚀降临', desc: '星尘掉落 ×2，但异体更狂暴，持续 18 秒', duration: 18 },
];

export const TALENTS = [
  { id: 'vitality', name: '舰体强化', icon: '♥', max: 5, costs: [40, 90, 170, 290, 460], desc: '初始最大生命 +15 / 级' },
  { id: 'firepower', name: '弹药标定', icon: '▲', max: 5, costs: [50, 110, 200, 340, 540], desc: '全武器基础伤害 +6% / 级' },
  { id: 'agility', name: '矢量推进', icon: '➤', max: 5, costs: [40, 90, 170, 290, 460], desc: '移动速度 +5% / 级' },
  { id: 'magnetism', name: '晶体感应', icon: '⊕', max: 5, costs: [35, 80, 150, 260, 420], desc: '经验拾取范围 +18% / 级' },
  { id: 'fortune', name: '星环眷顾', icon: '☘', max: 4, costs: [70, 150, 280, 480], desc: '升级稀有选项概率 +8% / 级' },
  { id: 'recovery', name: '纳米修复', icon: '✚', max: 4, costs: [60, 130, 240, 400], desc: '每秒生命回复 +0.25 / 级' },
  { id: 'starting', name: '备用模块', icon: '✧', max: 2, costs: [120, 320], desc: '开局额外获得 1 次重抽机会 / 级' },
  { id: 'shield', name: '相位预充', icon: '◈', max: 2, costs: [150, 400], desc: '开局自带 +1 点护盾 / 级' },
  { id: 'energy', name: '星能电容', icon: '☄', max: 4, costs: [65, 140, 250, 420], desc: '开局星能 +12% / 级' },
  { id: 'crit', name: '瞄准校准', icon: '✧', max: 4, costs: [80, 170, 300, 500], desc: '暴击率 +2% / 级' },
  { id: 'haste', name: '超频起手', icon: '»', max: 3, costs: [75, 180, 360], desc: '全武器冷却 -4% / 级' },
];

export const ACHIEVEMENTS = [
  { id: 'first_run', name: '首次坠落', desc: '完成任意一局游戏', icon: '◈' },
  { id: 'lv10', name: '初露回响', desc: '单局达到 10 级', icon: '⌁' },
  { id: 'lv30', name: '共鸣大师', desc: '单局达到 30 级', icon: '✧' },
  { id: 'kill100', name: '清道夫', desc: '单局击杀 100 名异体', icon: '☠' },
  { id: 'kill500', name: '星环清剿', desc: '单局击杀 500 名异体', icon: '✹' },
  { id: 'kill1500', name: '无尽收割', desc: '单局击杀 1500 名异体', icon: '♛' },
  { id: 'boss1', name: '守望终结', desc: '击败坠星守望者', icon: '◉' },
  { id: 'boss2', name: '织网断绝', desc: '击败回响织网者', icon: '✳' },
  { id: 'boss3', name: '吞噬止息', desc: '击败深渊吞噬者', icon: '☄' },
  { id: 'win', name: '终焉回响', desc: '通关远征模式', icon: '♛' },
  { id: 'evolve', name: '武器共鸣', desc: '首次进化一把武器', icon: '✴' },
  { id: 'sixweapons', name: '全副武装', desc: '单局同时持有 6 把武器', icon: '▤' },
  { id: 'maxrelic', name: '极致改装', desc: '将任意遗物升至满级', icon: '⚙' },
  { id: 'dodge20', name: '幽灵步法', desc: '单局成功闪避 20 次', icon: '↯' },
  { id: 'combo50', name: '连锁风暴', desc: '达成 50 连击', icon: '⌁' },
  { id: 'survive5', name: '五分钟不朽', desc: '单局存活 5 分钟', icon: '☼' },
  { id: 'survive10', name: '十分钟星援', desc: '单局存活 10 分钟', icon: '☾' },
  { id: 'endless10', name: '超越极限', desc: '无尽模式存活 10 分钟', icon: '∞' },
  { id: 'daily', name: '今日回响', desc: '完成一次每日挑战', icon: '☼' },
  { id: 'dust500', name: '星尘收藏家', desc: '累计获得 500 星尘', icon: '✦' },
  { id: 'dust3000', name: '星环富豪', desc: '累计获得 3000 星尘', icon: '✦' },
  { id: 'talentmax', name: '天赋圆满', desc: '任意天赋升至满级', icon: '✧' },
  { id: 'nohit3', name: '毫发无伤', desc: '单局前 3 分钟未受伤害', icon: '⛨' },
  { id: 'allchar', name: '全员集结', desc: '使用全部 4 名拾荒者各完成一局', icon: '⚑' },
  { id: 'combo100', name: '百链共鸣', desc: '达成 100 连击', icon: '⌁' },
  { id: 'ult5', name: '星能风暴', desc: '单局释放 5 次星能大招', icon: '☄' },
  { id: 'synergy3', name: '三重协奏', desc: '单局同时激活 3 组武器连携', icon: '❅' },
  { id: 'bossAll', name: '星王终结者', desc: '单局击败 4 位星王', icon: '♛' },
  { id: 'contractAll', name: '契约圆满', desc: '单局完成全部 3 项回响契约', icon: '❖' },
  { id: 'endless15', name: '不灭星潮', desc: '无尽模式存活 15 分钟', icon: '∞' },
  { id: 'merchant', name: '星环常客', desc: '在星环商船完成 1 次交易', icon: '⚖' },
  { id: 'perfect10', name: '毫厘之间', desc: '单局触发 10 次极限闪避反击', icon: '↯' },
  { id: 'event5', name: '星域抉择', desc: '单局完成 5 次星域奇遇', icon: '✧' },
];

export const MODE_NAMES = { main: '远征模式', endless: '无尽星潮', daily: '每日回响' };

// 武器连携共鸣：同时持有指定两把武器（含其进化形态）即生效
export const SYNERGIES = [
  { id: 'superconduct', name: '超导爆裂', icon: '❅', a: 'frost', b: 'arc',
    desc: '电弧命中冻结目标时引发冰晶爆裂，并向周围扩散冻结' },
  { id: 'firestorm', name: '烈焰风暴', icon: '♨', a: 'flame', b: 'singularity',
    desc: '引力奇点附加灼烧，灼烧致死的敌人会二次爆燃' },
  { id: 'railgun', name: '星链弹幕', icon: '⌁', a: 'pulse', b: 'missile',
    desc: '脉冲双枪每 4 轮齐射自动附带一枚追踪飞弹' },
  { id: 'eclipse', name: '日月同辉', icon: '☾', a: 'orbit', b: 'meteor',
    desc: '星轨光刃每转满一圈，召唤一颗小型陨石轰击敌群' },
  { id: 'aegisbreak', name: '棱镜反击', icon: '◇', a: 'aegis', b: 'shock',
    desc: '护盾抵消弹幕时释放震荡波反震周围异体' },
  { id: 'soulharvest', name: '虚空收割', icon: '✦', a: 'reaper', b: 'singularity',
    desc: '奇点范围内击杀回复生命，并叠加奇点伤害' },
  { id: 'beehive', name: '蜂巢火力', icon: '✣', a: 'turret', b: 'missile',
    desc: '哨戒炮交替发射追踪导弹，命中范围爆炸' },
  { id: 'whiteout', name: '绝对霜爆', icon: '❄', a: 'frost', b: 'shock',
    desc: '震荡力场冻结范围内全部异体' },
  { id: 'ionstorm', name: '离子风暴', icon: '⟿', a: 'rail', b: 'arc',
    desc: '磁轨电离轨迹上有几率引发连锁雷击' },
  { id: 'gravitywell', name: '引力绞杀', icon: '◉', a: 'singularity', b: 'orbit',
    desc: '奇点牵引翻倍，环绕光刃对奇点内异体造成双倍伤害' },
  { id: 'phoenix', name: '余烬新生', icon: '☀', a: 'flame', b: 'shock',
    desc: '灼烧致死的敌人会爆出治疗星尘，回复生命与星能' },
];
export const SYNERGY_MAP = Object.fromEntries(SYNERGIES.map(s => [s.id, s]));

// 击败星王后的「星环祝福」三选一
export const BOONS = [
  { id: 'starheart', name: '星核超载', icon: '✹', desc: '最大生命 +40、立即回满，全武器伤害 +20%' },
  { id: 'chrono', name: '时序坍缩', icon: '⌛', desc: '全武器冷却 -25%，移动速度 +12%' },
  { id: 'harvest', name: '星尘磁场', icon: '⊕', desc: '经验拾取范围翻倍，经验获取 +35%' },
  { id: 'arsenal', name: '残骸重构', icon: '✧', desc: '立刻获得一次免费升阶，重抽次数 +2' },
  { id: 'phaseveil', name: '相位膜', icon: '◈', desc: '护盾上限 +3 且立即充满，恢复周期缩短至 6 秒' },
  { id: 'execute', name: '终焉标定', icon: '✦', desc: '暴击率 +15%，对生命低于 30% 的敌人伤害 +60%' },
  { id: 'singularitycore', name: '奇点核心', icon: '◉', desc: '全武器范围 +25%，奇点与雷云冷却 -30%' },
  { id: 'solarflare', name: '恒星耀斑', icon: '☀', desc: '每 10 秒自动引爆一次全屏星爆冲击' },
  { id: 'soulbound', name: '灵魂绑定', icon: '♥', desc: '最大生命 +25%，每次击杀回复 0.4 生命' },
];
export const BOON_MAP = Object.fromEntries(BOONS.map(b => [b.id, b]));

// 精英异体词缀
export const AFFIXES = [
  { id: 'shielded', name: '护壳', color: '#5ee7ff', desc: '首次受击减伤 50%' },
  { id: 'swift', name: '疾行', color: '#ffcb6b', desc: '移动速度 +35%' },
  { id: 'volatile', name: '爆裂', color: '#ff6b8a', desc: '死亡时引发范围爆炸' },
  { id: 'splitting', name: '增殖', color: '#c78cff', desc: '死亡时分裂出两只幼体' },
];

// 角色专属星能大招（击杀充能，满 100 可释放）
export const ULTIMATES = {
  ranger: { name: '星轨突袭', icon: '➶', desc: '向朝向高速冲刺贯穿，沿途撒下脉冲弹幕并短暂无敌', duration: 0.45 },
  engineer: { name: '炮台过载', icon: '⚙', desc: '6 秒内炮台射速 ×3，并立即充满护盾', duration: 6 },
  arcanist: { name: '回响星爆', icon: '✧', desc: '冻结全屏异体并引爆星爆冲击，造成大额范围伤害', duration: 0.45 },
  vanguard: { name: '不动壁垒', icon: '⛨', desc: '5 秒无敌，周身震荡场持续击退并碾碎近身异体', duration: 5 },
};

// 连击评级与回响狂热
export const COMBO_RANKS = [
  { min: 0, rank: 'D', color: '#93a4c8', bonus: 0 },
  { min: 10, rank: 'C', color: '#5ee7ff', bonus: 0 },
  { min: 25, rank: 'B', color: '#6ee7a8', bonus: 0.15 },
  { min: 50, rank: 'A', color: '#ffcb6b', bonus: 0.25 },
  { min: 100, rank: 'S', color: '#ff8f9c', bonus: 0.35 },
  { min: 200, rank: 'SS', color: '#c78cff', bonus: 0.45 },
];

// 局内「回响契约」：开局抽取 3 项，达成即领奖
export const CONTRACTS = [
  { id: 'hunt40', name: '清剿协议', icon: '☠', desc: '单局击杀 40 名异体', track: 'kills', goal: 40, reward: { dust: 30, energy: 35 } },
  { id: 'hunt180', name: '星环扫荡', icon: '✹', desc: '单局击杀 180 名异体', track: 'kills', goal: 180, reward: { dust: 80, heal: 25 } },
  { id: 'combo30', name: '连锁回响', icon: '⌁', desc: '达成 30 连击', track: 'combo', goal: 30, reward: { dust: 45, energy: 50 } },
  { id: 'dodge8', name: '幽影步法', icon: '↯', desc: '成功闪避 8 次', track: 'dodges', goal: 8, reward: { dust: 35, energy: 40 } },
  { id: 'lv8', name: '快速共鸣', icon: '✧', desc: '升至 8 级', track: 'level', goal: 8, reward: { dust: 40, heal: 20 } },
  { id: 'lv18', name: '深空共识', icon: '⌅', desc: '升至 18 级', track: 'level', goal: 18, reward: { dust: 90, reroll: 1 } },
  { id: 'survive3', name: '三分钟坚守', icon: '☼', desc: '存活 3 分钟', track: 'time', goal: 180, reward: { dust: 45, heal: 20 } },
  { id: 'survive6', name: '六分钟星援', icon: '☾', desc: '存活 6 分钟', track: 'time', goal: 360, reward: { dust: 90, energy: 60 } },
  { id: 'evolve1', name: '共鸣觉醒', icon: '✴', desc: '进化 1 把武器', track: 'evolutions', goal: 1, reward: { dust: 100, heal: 30 } },
  { id: 'synergy1', name: '双刃合鸣', icon: '❅', desc: '激活 1 组武器连携', track: 'synergies', goal: 1, reward: { dust: 100, reroll: 1 } },
  { id: 'boss1', name: '星王猎手', icon: '♛', desc: '击败 1 位星王', track: 'bosses', goal: 1, reward: { dust: 120, heal: 40 } },
  { id: 'nohit2', name: '静默航行', icon: '⛨', desc: '连续 120 秒未受伤害', track: 'noHitStreak', goal: 120, reward: { dust: 80, energy: 100 } },
  { id: 'ult3', name: '星能释放', icon: '☄', desc: '释放 3 次星能大招', track: 'ults', goal: 3, reward: { dust: 70, heal: 20 } },
  { id: 'fever2', name: '狂热共振', icon: '⌁', desc: '触发 2 次回响狂热', track: 'fevers', goal: 2, reward: { dust: 60, energy: 60 } },
  { id: 'boon1', name: '星环授勋', icon: '♛', desc: '获得 1 道星环祝福', track: 'boons', goal: 1, reward: { dust: 90, reroll: 1 } },
  { id: 'synergy2', name: '双协奏鸣', icon: '❅', desc: '同时激活 2 组武器连携', track: 'synergies', goal: 2, reward: { dust: 110, heal: 25 } },
];
// 星域奇遇：每隔约 105 秒出现一次三选一，选项带有明确的收益与代价
export const EVENT_CHOICES = [
  {
    id: 'wreckage', name: '漂浮残骸', icon: '⚙',
    desc: '一艘旧远征舰在星环里缓缓旋转，舱门还亮着微光。',
    options: [
      { name: '拆解回收', icon: '✦', desc: '立刻获得 90 星尘', dust: 90, weight: 70 },
      { name: '抽取核心', icon: '⚡', desc: '星能充满、伤害永久 +8%，但失去 18 点生命', energy: 100, damagePct: 0.08, hpLoss: 18, weight: 82 },
      { name: '谨慎搜刮', icon: '⛨', desc: '护盾充满并获得 1 次升级重抽', shieldFull: true, reroll: 1, weight: 64 },
    ],
  },
  {
    id: 'oasis', name: '星尘绿洲', icon: '✧',
    desc: '一片澄澈的星尘云在真空里静静涌动，像一处短暂的避风港。',
    options: [
      { name: '汲取星尘', icon: '♥', desc: '生命回满并获得 60 星尘', healFull: true, dust: 60, weight: 74 },
      { name: '超频共鸣', icon: '»', desc: '攻速永久 +10%、伤害 +6%，但引来 3 只精英', hastePct: 0.1, damagePct: 0.06, eliteWave: 3, weight: 84 },
      { name: '静默冥想', icon: '⌅', desc: '经验获取永久 +15%，并获得 1 次免费升阶', xpPct: 0.15, pendingLevel: 1, weight: 72 },
    ],
  },
  {
    id: 'caravan', name: '裂隙商队', icon: '⚖',
    desc: '一支来历不明的拾荒商队从裂隙里驶出，只肯交易，不问来处。',
    options: [
      { name: '以物易物', icon: '◈', desc: '花费 50 星尘，获得一件稀有及以上遗物', dustCost: 50, addRelic: 'rare', weight: 80 },
      { name: '紧急套现', icon: '✦', desc: '获得 140 星尘，但失去 20% 当前生命', dust: 140, hpLossPct: 0.2, weight: 70 },
      { name: '平安放行', icon: '↻', desc: '获得 1 次重抽与 30 点星能', reroll: 1, energy: 30, weight: 58 },
    ],
  },
  {
    id: 'altar', name: '回响祭坛', icon: '◉',
    desc: '古老的星环祭坛仍在低鸣，似乎愿意为报酬改写你的回响。',
    options: [
      { name: '献祭生命', icon: '▲', desc: '失去 25 点生命，全武器伤害永久 +12%', hpLoss: 25, damagePct: 0.12, weight: 86 },
      { name: '献祭星尘', icon: '⛨', desc: '花费 80 星尘，护盾上限 +2 并立即充满', dustCost: 80, maxShield: 2, shieldFull: true, weight: 70 },
      { name: '祈祷回响', icon: '♥', desc: '生命与护盾回满', healFull: true, shieldFull: true, weight: 66 },
    ],
  },
  {
    id: 'beacon', name: '深渊信标', icon: '✴',
    desc: '一枚失控的信标在近处闪烁，内核的能量随时可能倾泻而出。',
    options: [
      { name: '引爆信标', icon: '☄', desc: '清剿周围普通异体、+50 星尘，但自身受到 12 点伤害', clearNear: true, dust: 50, hpLoss: 12, weight: 76 },
      { name: '解析信标', icon: '➤', desc: '移速永久 +8%、拾取范围永久 +30%', movePct: 0.08, pickupPct: 0.3, weight: 72 },
      { name: '封存信标', icon: '✧', desc: '获得 1 次免费升阶与 50 点星能', pendingLevel: 1, energy: 50, weight: 70 },
    ],
  },
  {
    id: 'corridor', name: '时间回廊', icon: '⌛',
    desc: '空间在这里折出一条细长的走廊，尽头隐约能看见下一个星域。',
    options: [
      { name: '加速跃迁', icon: '➤', desc: '时间前进 45 秒并获得 80 星尘', skipTime: 45, dust: 80, weight: 74 },
      { name: '逆转损伤', icon: '♥', desc: '生命回满并补满护盾', healFull: true, shieldFull: true, weight: 72 },
      { name: '稳定航行', icon: '◈', desc: '伤害永久 +5%、攻速永久 +5%', damagePct: 0.05, hastePct: 0.05, weight: 76 },
    ],
  },
];

// 局内「星环悬赏」：按推进顺序解锁的固定目标链，确保任何构筑都有清晰的下一步与里程碑奖励。
// 指标只取必然随时间推进的存活/击杀/等级/星王数，不会因构筑不匹配而卡住进度。
export const BOUNTIES = [
  { id: 'b60', name: '初入星环', icon: '☼', desc: '存活 60 秒', track: 'time', goal: 60, reward: { dust: 25, energy: 20 } },
  { id: 'b80', name: '首次清剿', icon: '☠', desc: '累计击杀 80 名异体', track: 'kills', goal: 80, reward: { dust: 40, heal: 12 } },
  { id: 'bboss1', name: '守望终结', icon: '◉', desc: '击败首位星王', track: 'bosses', goal: 1, reward: { dust: 70, energy: 45, reroll: 1 } },
  { id: 'blv15', name: '深空共识', icon: '✧', desc: '达到 15 级', track: 'level', goal: 15, reward: { dust: 75, heal: 20 } },
  { id: 'b360', name: '六分钟星援', icon: '☾', desc: '存活 6 分钟', track: 'time', goal: 360, reward: { dust: 110, energy: 70 } },
  { id: 'bboss4', name: '终焉制裁', icon: '♛', desc: '击败全部 4 位星王', track: 'bosses', goal: 4, reward: { dust: 180, heal: 35, reroll: 1 } },
];

export const VERSION = '2.0.0';

// 星环商船：每 150 秒空投信标，拾取后以本局星尘交易
export const SHIP_OFFERS = [
  { id: 'buy_relic_rare', name: '稀有遗物箱', icon: '⚙', cost: 45, desc: '随机获得一件尚未持有的稀有遗物' },
  { id: 'buy_relic_epic', name: '史诗遗物箱', icon: '✹', cost: 85, desc: '随机获得一件尚未持有的史诗或传说遗物' },
  { id: 'buy_weapon', name: '武器改装', icon: '⇶', cost: 60, desc: '随机一把已持有武器立即升阶 1 级' },
  { id: 'buy_heal', name: '纳米修复包', icon: '♥', cost: 35, desc: '生命回满，护盾充满' },
  { id: 'buy_reroll', name: '重抽芯片 ×2', icon: '↻', cost: 30, desc: '额外获得 2 次升级重抽并充满星能' },
  { id: 'buy_evolve', name: '进化催化剂', icon: '✴', cost: 120, desc: '立刻补足进化材料并使一把满级武器进化' },
];

// 星域档案：进入新星域时解锁并播报
export const LORE = [
  { biome: '坠星平原', title: '档案 01 · 坠星之夜', text: '星环在那一夜断裂。拾荒者从残骸里醒来，手边只剩一把脉冲枪，和无边无际的漂蚀体。' },
  { biome: '锈铁裂谷', title: '档案 02 · 旧舰坟场', text: '这里沉睡着上一代远征舰。铁壳巨兽吞食着舰体，也吞食着没能离开的人留下的坐标。' },
  { biome: '霜蚀回廊', title: '档案 03 · 冻结的信号', text: '低温把最后一段求救广播封在冰里。回响观测员说：信号里藏着星环真正崩塌的原因。' },
  { biome: '熔核深空', title: '档案 04 · 熔炉之心', text: '越靠近星核，异体越是狂暴。它们的巢母在熔岩里孵化，像在替某个人催促结局。' },
  { biome: '终焉星环', title: '档案 05 · 终焉回响', text: '所有坠落终将回到同一点。星环终焉王在那里等待，而你已经把一路的碎片谱成了回响。' },
];
export const LORE_MAP = Object.fromEntries(LORE.map(l => [l.biome, l]));

// 难度体系：最高难度「噩梦」强调可躲避的密集弹幕，并用经验/星尘/闪避冷却补偿玩家
export const DIFFICULTIES = [
  { id: 'normal', name: '标准', icon: '◈', desc: '平衡的成长与压力，适合首次远征',
    enemyHp: 1, enemyDmg: 1, enemySpeed: 1, bulletSpeed: 1, bulletDmg: 1, spawn: 1,
    bossHp: 1, bossDmg: 1, bossRate: 1, xp: 1, dust: 1, elite: 1, dodgeCd: 1, score: 1 },
  { id: 'hard', name: '困难', icon: '⚡', desc: '更密集的弹幕与更硬的星王 · 星尘 +30%',
    enemyHp: 1.26, enemyDmg: 1.14, enemySpeed: 1.05, bulletSpeed: 1.1, bulletDmg: 1.12, spawn: 1.16,
    bossHp: 1.34, bossDmg: 1.16, bossRate: 1.14, xp: 1.1, dust: 1.3, elite: 1.28, dodgeCd: 0.95, score: 1.35 },
  { id: 'nightmare', name: '噩梦', icon: '♛', desc: '最高难度 · 弹幕更密但留有缝隙 · 星尘 +65%',
    enemyHp: 1.58, enemyDmg: 1.3, enemySpeed: 1.04, bulletSpeed: 1.18, bulletDmg: 1.22, spawn: 1.12,
    bossHp: 1.72, bossDmg: 1.28, bossRate: 1.26, xp: 1.22, dust: 1.65, elite: 1.3, dodgeCd: 0.65, score: 1.8 },
  { id: 'singularity', name: '极度困难', icon: '◈', aiOnly: true,
    desc: '只有 AI 才能完成 · 极限弹幕与星王压制 · 打开观测者「AI 观赏模式」看它怎么躲',
    enemyHp: 2.1, enemyDmg: 1.85, enemySpeed: 1.12, bulletSpeed: 1.38, bulletDmg: 1.62, spawn: 1.38,
    bossHp: 2.25, bossDmg: 1.68, bossRate: 1.55, xp: 1.5, dust: 2.6, elite: 1.7, dodgeCd: 0.48, score: 3.2 },
];
export const DIFFICULTY_MAP = Object.fromEntries(DIFFICULTIES.map(d => [d.id, d]));

// AI 极限挑战规则：道具极度稀缺 + 周期封锁只留唯一移动突破点。
// 这些参数只作用于显式开启挑战的局，不影响常规游玩。
export const CHALLENGE_MODES = {
  standard: { id: 'standard', name: '常规', desc: '正常掉落与走位空间',
    dropRate: 1, choke: false, chokeGap: 60, chokePeriod: 24, chokeSpeed: 190, gapSpeed: 110 },
  bridge: { id: 'bridge', name: '零补给 · 独木桥', desc: '道具掉率 4% · 周期封锁只留 1 个移动缺口',
    dropRate: 0.04, choke: true, chokeGap: 44, chokePeriod: 22, chokeSpeed: 210, gapSpeed: 130 },
  limit: { id: 'limit', name: 'AI 极限演算', desc: '道具掉率 0% · 唯一窄缺口 + 极速封锁，只有反复演算才能穿过',
    dropRate: 0, choke: true, chokeGap: 36, chokePeriod: 16, chokeSpeed: 260, gapSpeed: 165 },
};
