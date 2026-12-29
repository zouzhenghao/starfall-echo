// 回响审判 · 躲避球 2.0 —— 无剧情连续弹幕躲避数据表
export const VERSION = '2.6.0';
export const ARENA = { w: 360, h: 216 };
export const SOUL_BASE = { speed: 132, radius: 5.2, hitRadius: 2.9, gravity: 560, jump: 255 };

export const DIFFICULTIES = [
  {
    id: 'easy', name: '简单', en: 'EASY', icon: '♥',
    desc: '慢弹幕、小判定、30 点生命、技能冷却更短，还会指出安全方向。想轻松玩就选这个。',
    bulletSpeed: 0.66, density: 0.56, hitbox: 0.72, hp: 30, kr: 0.25,
    ramp: 0.55, skillCd: 0.75, scoreMult: 0.6, hint: true, mindRead: false, telegraph: 1.35,
  },
  {
    id: 'normal', name: '标准', en: 'NORMAL', icon: '◈',
    desc: '正统弹幕节奏：有压迫感、招式规律清楚，靠背板与走位能撑很久。',
    bulletSpeed: 0.94, density: 0.88, hitbox: 0.88, hp: 20, kr: 0.55,
    ramp: 0.9, skillCd: 1.0, scoreMult: 1.0, hint: false, mindRead: false, telegraph: 1.0,
  },
  {
    id: 'hard', name: '困难', en: 'HARD', icon: '⚡',
    desc: '招式切换更快、组合技更密，12 点生命。需要专注与稳定微操。',
    bulletSpeed: 1.2, density: 1.22, hitbox: 1.0, hp: 12, kr: 1.0,
    ramp: 1.25, skillCd: 1.12, scoreMult: 1.7, hint: false, mindRead: false, telegraph: 0.88,
  },
  {
    id: 'judgement', name: '审判级', en: 'JUDGEMENT', icon: '♛',
    desc: '极难。8 点生命、超密高速弹幕、高频组合技与预判追击，撑过一分钟都算本事。',
    bulletSpeed: 1.5, density: 1.58, hitbox: 1.05, hp: 8, kr: 1.5,
    ramp: 1.7, skillCd: 1.25, scoreMult: 2.8, hint: false, mindRead: true, telegraph: 0.72,
  },
  {
    id: 'singularity', name: '极度困难', en: 'AI ONLY', icon: '◉', aiOnly: true,
    desc: '只有 AI 才能完成 · 满屏饱和弹幕只留 1 条漂移零伤走廊 · 开启「AI 观赏模式」看它穿行',
    bulletSpeed: 1.88, density: 2.0, hitbox: 1.05, hp: 5, kr: 2.0,
    ramp: 2.2, skillCd: 1.35, scoreMult: 4.2, hint: false, mindRead: true, telegraph: 0.56,
  },
];
export const DIFFICULTY_MAP = Object.fromEntries(DIFFICULTIES.map(d => [d.id, d]));

// 饱和弹幕唯一走廊：弹幕铺满全场，仅沿一条持续漂移的窄带分流，AI 必须反复演算沿唯一零伤路径穿行
export const CORRIDOR = { minWidth: 28, maxWidth: 60, drift: 0.52, amplitude: 0.36 };

export const CHALLENGE_MODES = {
  standard: { id: 'standard', name: '常规', dropRate: 1, saturation: false, corridorWidth: 40 },
  bridge:   { id: 'bridge', name: '零补给 · 独木桥', dropRate: 0.04, saturation: true, corridorWidth: 40 },
  limit:    { id: 'limit', name: 'AI 极限演算', dropRate: 0, saturation: true, corridorWidth: 36 },
};

export const HEART_MODES = {
  red:    { name: '红心 · 自由移动', icon: '♥', color: '#ff4359', desc: '上下左右自由穿梭' },
  blue:   { name: '蓝心 · 重力跳跃', icon: '♡', color: '#56c2ff', desc: '受重力影响，按 ↑ / 空格跳跃' },
  orange: { name: '橙心 · 动则免疫', icon: '◆', color: '#ffae4d', desc: '保持移动即可穿过橙色弹幕，静止会被灼伤' },
};

export const SKILLS = {
  dash:  { name: '相位冲刺', icon: '↯', cd: 3.0, dur: 0.22, invuln: 0.30, speed: 3.0 },
  burst: { name: '回响爆发', icon: '✦', cd: 8.0, radius: 74, invuln: 0.24 },
};

export const PICKUPS = {
  star:   { name: '星尘', color: '#ffd166', icon: '✦', life: 7 },
  heart:  { name: '回血', color: '#ff5f6d', icon: '♥', life: 8 },
  shield: { name: '护盾', color: '#7ce7ff', icon: '◈', life: 8 },
  energy: { name: '充能', color: '#8ef5c2', icon: '⚡', life: 7 },
};

// 阶段试炼：每 45 秒进入新阶段时轮换一项可达成目标，给连续躲避明确节奏与即时奖励
export const TRIALS = [
  { id: 'flawless', name: '静心试炼', icon: '⛨', desc: '阶段内连续 20 秒不受伤', goal: 20, reward: { shield: 1, dust: 3 } },
  { id: 'collector', name: '拾星试炼', icon: '✦', desc: '阶段内拾取 4 颗星尘', goal: 4, reward: { heal: 1, dust: 3 } },
  { id: 'skill', name: '共鸣试炼', icon: '✧', desc: '阶段内使用 1 次技能或格挡', goal: 1, reward: { shield: 1, dust: 2 } },
  { id: 'endurance', name: '坚守试炼', icon: '♛', desc: '阶段内存活 40 秒', goal: 40, reward: { heal: 1, dust: 4 } },
];

export const ACHIEVEMENTS = [
  { id: 'survive60',  name: '一分钟的心', desc: '单局存活 60 秒', icon: '✦' },
  { id: 'survive180', name: '三分钟不碎', desc: '单局存活 180 秒', icon: '♛' },
  { id: 'combo10',    name: '连击大师',   desc: '连击倍率到达 ×5', icon: '⚡' },
  { id: 'perfect30',  name: '毫发无伤',   desc: '连续 30 秒不受伤', icon: '♥' },
  { id: 'dash50',     name: '闪避如风',   desc: '单局冲刺 50 次', icon: '↯' },
  { id: 'burst20',    name: '回响清场',   desc: '单局回响爆发 20 次', icon: '✦' },
  { id: 'judge60',    name: '审判幸存者', desc: '审判级难度存活 60 秒', icon: '♛' },
  { id: 'hearts3',    name: '三色之心',   desc: '单局经历红/蓝/橙三种心形', icon: '◈' },
  { id: 'pickup50',   name: '星尘收集者', desc: '单局拾取 50 个星尘', icon: '✦' },
  { id: 'observer',   name: '协议解锁',   desc: '找到隐藏的观测者协议', icon: '◉' },
  { id: 'aiOnly60',   name: 'AI 专属幸存', desc: '极度困难难度存活 60 秒', icon: '◉' },
  { id: 'trial3',     name: '试炼通行证', desc: '单局完成 3 次阶段试炼', icon: '❖' },
];

export const OBSERVER_PRESETS = {
  sightseeing: { name: '轻松观光', desc: '自动躲避 + 无敌 + 慢速 + 自动技能', flags: { autoPilot: true, god: true, autoSkill: true, slowTime: 0.45 } },
  practice:    { name: '背板练习', desc: '自动躲避 + 预测轨迹 + 安全热区 + 判定缩小', flags: { autoPilot: true, pathViz: true, safeViz: true, smallHit: true, autoSkill: true } },
  stress:      { name: '极限压测', desc: '自动躲避 + 2× 弹速 + 遥测', flags: { autoPilot: true, timeScale: 2, pathViz: true, telemetry: true, autoSkill: true } },
  spectacle:   { name: 'AI 观赏', desc: '纯 AI 极限走位 + 轨迹/热区 + 中文解说，不开无敌（慢放默认关闭，可手动开启）',
    flags: { autoPilot: true, pathViz: true, safeViz: true, telemetry: true, showDecision: true, autoReplay: false, autoSkill: true } },
  limit:       { name: 'AI 极限演算', desc: '零补给 + 满屏饱和弹幕唯一零伤走廊 + 6 轮反复演算（慢放默认关闭，可手动开启）',
    flags: { autoPilot: true, pathViz: true, safeViz: true, telemetry: true, showDecision: true, autoReplay: false, autoSkill: true, autoRevive: true,
      dropRate: 0, saturation: true, corridorWidth: 36, computePasses: 6, replayScale: 0.18, replayDur: 3.2 } },
  reset:       { name: '全部关闭', desc: '关闭所有辅助能力', flags: {} },
};

// 自定义模式：与观测者面板一一对应，配置跨局持久化
export const CUSTOM_MODES = {
  bridge: { name: '零补给 · 独木桥', desc: '掉率 4% · 40px 唯一零伤走廊 · 4 轮演算',
    cfg: { dropRate: 0.04, saturation: true, corridorWidth: 40, computePasses: 4, replayScale: 0.22, replayDur: 2.4,
      pathViz: true, safeViz: true, showDecision: true, autoReplay: false, autoSkill: true } },
  limit: { name: 'AI 极限演算', desc: '掉率 0% · 36px 唯一零伤走廊 · 6 轮演算（慢放可选）',
    cfg: { dropRate: 0, saturation: true, corridorWidth: 36, computePasses: 6, replayScale: 0.18, replayDur: 3.2,
      pathViz: true, safeViz: true, showDecision: true, autoReplay: false, autoSkill: true, autoRevive: true } },
  pure: { name: '纯享 · 无轨迹', desc: '唯一零伤走廊，不显示轨迹与热区，慢放可选',
    cfg: { dropRate: 0.04, saturation: true, corridorWidth: 40, computePasses: 4, replayScale: 0.22, replayDur: 2.4,
      pathViz: false, safeViz: false, showDecision: true, autoReplay: false, autoSkill: true } },
  speedrun: { name: '极速演算', desc: '2× 弹速，看高速下 AI 如何沿唯一走廊穿行',
    cfg: { dropRate: 0.04, saturation: true, corridorWidth: 40, computePasses: 6, replayScale: 0.18, replayDur: 3.2,
      timeScale: 2, pathViz: true, safeViz: true, showDecision: true, autoReplay: false, autoSkill: true } },
};
