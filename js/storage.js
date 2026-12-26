// 本地存档：版本迁移、星尘天赋、图鉴、成就、排行、设置
import { TALENTS, CHARACTERS } from './data.js';

export const SAVE_KEY = 'starfall_echo_save_v1';
export const SAVE_VERSION = 2;

export function defaultSave() {
  return {
    v: SAVE_VERSION,
    dust: 0,
    totalDust: 0,
    talents: {},
    settings: {
      sfx: 70, bgm: 45, shake: true, dmg: true,
      particles: 'normal', lowperf: 'auto', speed: 1, vibrate: true, difficulty: 'normal',
    },
    codex: { weapon: [], relic: [], enemy: [], boss: [], synergy: [], boon: [], lore: [] },
    achievements: [],
    leaderboard: { main: [], endless: [], daily: [] },
    stats: { runs: 0, wins: 0, kills: 0, bestTime: 0, bestScore: 0, characters: [] },
  };
}

export function migrateSave(raw) {
  const base = defaultSave();
  if (!raw || typeof raw !== 'object') return base;
  const out = {
    ...base,
    v: SAVE_VERSION,
    dust: Math.max(0, Math.floor(Number(raw.dust) || 0)),
    totalDust: Math.max(0, Math.floor(Number(raw.totalDust) || Number(raw.dust) || 0)),
    talents: {},
    settings: { ...base.settings, ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}) },
    codex: { ...base.codex },
    achievements: Array.isArray(raw.achievements) ? raw.achievements.filter(x => typeof x === 'string') : [],
    leaderboard: { main: [], endless: [], daily: [] },
    stats: { ...base.stats, ...(raw.stats && typeof raw.stats === 'object' ? raw.stats : {}) },
  };
  if (raw.talents && typeof raw.talents === 'object') {
    for (const t of TALENTS) {
      const lv = Math.max(0, Math.min(t.max, Math.floor(Number(raw.talents[t.id]) || 0)));
      if (lv > 0) out.talents[t.id] = lv;
    }
  }
  for (const k of ['weapon', 'relic', 'enemy', 'boss', 'synergy', 'boon', 'lore']) {
    if (raw.codex && Array.isArray(raw.codex[k])) out.codex[k] = [...new Set(raw.codex[k].filter(x => typeof x === 'string'))];
  }
  for (const mode of ['main', 'endless', 'daily']) {
    if (raw.leaderboard && Array.isArray(raw.leaderboard[mode])) {
      out.leaderboard[mode] = raw.leaderboard[mode].filter(e => e && typeof e === 'object').slice(0, 10);
    }
  }
  if (!Array.isArray(out.stats.characters)) out.stats.characters = [];
  out.stats.characters = [...new Set(out.stats.characters.filter(id => CHARACTERS.some(c => c.id === id)))];
  // 设置字段收敛
  const s = out.settings;
  s.sfx = Math.max(0, Math.min(100, Number(s.sfx) || 0));
  s.bgm = Math.max(0, Math.min(100, Number(s.bgm) || 0));
  s.shake = s.shake !== false;
  s.dmg = s.dmg !== false;
  if (!['low', 'normal', 'high'].includes(s.particles)) s.particles = 'normal';
  if (!['auto', 'on', 'off'].includes(s.lowperf)) s.lowperf = 'auto';
  s.speed = [1, 1.5, 2].includes(Number(s.speed)) ? Number(s.speed) : 1;
  s.vibrate = s.vibrate !== false;
  s.difficulty = ['normal', 'hard', 'nightmare', 'singularity'].includes(s.difficulty) ? s.difficulty : 'normal';
  return out;
}

export function talentCost(talent, currentLevel) {
  return talent.costs[currentLevel] ?? Infinity;
}

export function talentSpent(save) {
  let sum = 0;
  for (const t of TALENTS) {
    const lv = save.talents[t.id] || 0;
    for (let i = 0; i < lv; i++) sum += t.costs[i] || 0;
  }
  return sum;
}

export function talentBonuses(save) {
  const b = { hp: 0, damage: 0, move: 0, pickup: 0, luck: 0, regen: 0, reroll: 0, shield: 0, energy: 0, crit: 0, haste: 0 };
  for (const t of TALENTS) {
    const lv = save.talents[t.id] || 0;
    if (!lv) continue;
    if (t.id === 'vitality') b.hp += 15 * lv;
    else if (t.id === 'firepower') b.damage += 0.06 * lv;
    else if (t.id === 'agility') b.move += 0.05 * lv;
    else if (t.id === 'magnetism') b.pickup += 0.18 * lv;
    else if (t.id === 'fortune') b.luck += 0.08 * lv;
    else if (t.id === 'recovery') b.regen += 0.25 * lv;
    else if (t.id === 'starting') b.reroll += lv;
    else if (t.id === 'shield') b.shield += lv;
    else if (t.id === 'energy') b.energy += 0.12 * lv;
    else if (t.id === 'crit') b.crit += 0.02 * lv;
    else if (t.id === 'haste') b.haste += 0.04 * lv;
  }
  return b;
}

export function createStore(backend) {
  const mem = {};
  const storage = backend || (typeof localStorage !== 'undefined' ? localStorage : {
    getItem: k => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: k => { delete mem[k]; },
  });
  let state = defaultSave();
  let loaded = false;

  function load() {
    try {
      const raw = storage.getItem(SAVE_KEY);
      state = migrateSave(raw ? JSON.parse(raw) : null);
    } catch {
      state = defaultSave();
    }
    loaded = true;
    return state;
  }
  function persist() {
    try { storage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { /* 隐私模式忽略 */ }
    return state;
  }
  function get() { if (!loaded) load(); return state; }
  function update(fn) { fn(get()); return persist(); }

  function buyTalent(id) {
    const t = TALENTS.find(x => x.id === id);
    if (!t) return { ok: false, msg: '天赋不存在' };
    const lv = state.talents[id] || 0;
    if (lv >= t.max) return { ok: false, msg: '已满级' };
    const cost = t.costs[lv];
    if (state.dust < cost) return { ok: false, msg: '星尘不足' };
    state.dust -= cost;
    state.talents[id] = lv + 1;
    persist();
    return { ok: true, level: lv + 1, cost };
  }

  function resetTalents() {
    const refund = talentSpent(state);
    state.talents = {};
    state.dust += refund;
    persist();
    return refund;
  }

  function discover(kind, id) {
    if (!state.codex[kind]) return false;
    if (state.codex[kind].includes(id)) return false;
    state.codex[kind].push(id);
    persist();
    return true;
  }

  function unlockAchievement(id) {
    if (state.achievements.includes(id)) return false;
    state.achievements.push(id);
    persist();
    return true;
  }

  function addRecord(mode, entry) {
    const list = state.leaderboard[mode];
    if (!list) return false;
    list.push(entry);
    list.sort((a, b) => b.score - a.score || b.time - a.time);
    state.leaderboard[mode] = list.slice(0, 10);
    persist();
    return state.leaderboard[mode].indexOf(entry);
  }

  function addDust(amount) {
    const n = Math.max(0, Math.floor(amount));
    state.dust += n;
    state.totalDust += n;
    return persist();
  }

  function clear() {
    try { storage.removeItem(SAVE_KEY); } catch { /* ignore */ }
    state = defaultSave();
    loaded = true;
    return state;
  }

  load();
  return {
    get, load, persist, update, buyTalent, resetTalents,
    discover, unlockAchievement, addRecord, addDust, clear,
    exportJSON: () => JSON.stringify(state, null, 2),
    importJSON: (text) => {
      const parsed = JSON.parse(text);
      state = migrateSave(parsed);
      return persist();
    },
  };
}
