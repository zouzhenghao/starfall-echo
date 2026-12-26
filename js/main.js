// 《星陨回响》入口：屏幕路由、主循环、事件接线与全局存档
import { CHARACTERS, WEAPONS, RELICS, ENEMIES, BOSSES, ACHIEVEMENTS, TALENTS, WEAPON_MAP, RELIC_MAP, ENEMIES as ENEMY_LIST, BOSSES as BOSS_LIST, VERSION } from './data.js';
import { GameEngine } from './engine.js';
import { Renderer } from './render.js';
import { InputManager } from './input.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { createStore, talentCost } from './storage.js';

const $ = sel => document.querySelector(sel);
const store = createStore();
const ui = new UI();
const sound = new Sound(store.get().settings);
const renderer = new Renderer(document.getElementById('game-canvas'), store.get().settings);
const input = new InputManager({
  zone: document.getElementById('joystick-zone'),
  base: document.getElementById('joystick-base'),
  knob: document.getElementById('joystick-knob'),
  dodgeBtn: document.getElementById('btn-dodge'),
  canvas: document.getElementById('game-canvas'),
});

let currentMode = 'main';
let selectedChar = 'ranger';
let engine = null;
let speed = store.get().settings.speed || 1;
let paused = false;
let lastTs = 0;
let acc = 0;
let running = false;
let lastHudUpdate = 0;

// ---------- 屏幕导航 ----------
function refreshChars() {
  ui.renderChars(selectedChar, currentMode, id => { selectedChar = id; refreshChars(); });
}

function go(name) {
  ui.hideAllOverlays();
  input.setEnabled(name === 'game');
  if (name !== 'game') { engine = null; running = false; sound.stopBgm(); }
  ui.showScreen(name);
  if (name === 'title') ui.renderTitle(store.get());
  if (name === 'char') refreshChars();
  if (name === 'talents') refreshTalents();
  if (name === 'codex') ui.renderCodex(store.get(), document.querySelector('#codex-tabs .tab.active')?.dataset.tab || 'weapon');
  if (name === 'achievements') ui.renderAchievements(store.get());
  if (name === 'leaderboard') ui.renderLeaderboard(store.get(), document.querySelector('#lb-tabs .tab.active')?.dataset.tab || 'main');
  if (name === 'settings') ui.renderSettings(store.get(), onSettingChange);
}

document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => go(b.dataset.back)));
document.querySelectorAll('.nav-tile').forEach(b => b.addEventListener('click', () => go(b.dataset.nav)));

$('#btn-mode-main').addEventListener('click', () => { currentMode = 'main'; go('char'); });
$('#btn-mode-endless').addEventListener('click', () => { currentMode = 'endless'; go('char'); });
$('#btn-mode-daily').addEventListener('click', () => { currentMode = 'daily'; go('char'); });
$('#btn-start-run').addEventListener('click', () => startRun(currentMode, selectedChar));

$('#codex-tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if (!b) return;
  document.querySelectorAll('#codex-tabs .tab').forEach(x => x.classList.toggle('active', x === b));
  ui.renderCodex(store.get(), b.dataset.tab);
});
$('#lb-tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if (!b) return;
  document.querySelectorAll('#lb-tabs .tab').forEach(x => x.classList.toggle('active', x === b));
  ui.renderLeaderboard(store.get(), b.dataset.tab);
});

function refreshTalents() {
  ui.renderTalents(store.get(), id => {
    const res = store.buyTalent(id);
    if (!res.ok) ui.toast(res.msg);
    else { sound.unlock(); sound.play('select'); ui.toast(`✧ ${TALENTS.find(t => t.id === id).name} → Lv.${res.level}`); refreshTalents(); }
  }, () => {
    const refund = store.resetTalents();
    sound.play('select');
    ui.toast(`已全额返还 ✦ ${refund}`);
    refreshTalents();
  });
}

function onSettingChange(key, value) {
  store.update(s => { s.settings[key] = value; });
  const settings = store.get().settings;
  sound.setSettings(settings);
  renderer.setSettings(settings);
  if (key === 'speed') speed = value;
  ui.renderSettings(store.get(), onSettingChange);
}

// ---------- 存档导出 / 导入 / 清空 ----------
$('#btn-export-save').addEventListener('click', () => {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `starfall-echo-save-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  ui.toast('存档已导出');
});
$('#btn-import-save').addEventListener('click', () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    try {
      store.importJSON(await inp.files[0].text());
      const s = store.get().settings;
      sound.setSettings(s); renderer.setSettings(s); speed = s.speed;
      ui.renderSettings(store.get(), onSettingChange);
      ui.toast('存档导入成功');
    } catch { ui.toast('存档文件格式错误'); }
  };
  inp.click();
});
$('#btn-clear-save').addEventListener('click', () => {
  if (confirm('确定清空全部本地存档？此操作不可撤销。')) {
    store.clear(); speed = 1;
    sound.setSettings(store.get().settings);
    renderer.setSettings(store.get().settings);
    ui.renderSettings(store.get(), onSettingChange);
    ui.toast('已清空本地数据');
  }
});

// ---------- 游戏控制 ----------
function startRun(mode = currentMode, charId = selectedChar) {
  sound.unlock();
  engine = new GameEngine({ mode, charId, save: store.get() });
  renderer.camX = 0; renderer.camY = 0;
  speed = store.get().settings.speed || 1;
  paused = false; acc = 0; running = true;
  input.reset();
  ui.hideAllOverlays();
  ui.showScreen('game');
  input.setEnabled(true);
  sound.startBgm();
  // 记录初始图鉴
  store.discover('weapon', engine.char.startWeapon);
  ui.toast(`${engine.char.name} · ${mode === 'daily' ? '今日种子 ' + engine.dailyKey : '启程'}`, 1800);
}

function togglePause(force) {
  if (!engine || engine.state === 'victory' || engine.state === 'defeat' || engine.state === 'levelup') return;
  paused = force === undefined ? !paused : force;
  ui.showOverlay('overlay-pause', paused);
  $('#pause-info').textContent = `${engine.char.name} · Lv.${engine.player.level} · ${engine.biome.name}`;
  input.setEnabled(!paused);
  if (paused) input.reset();
}

$('#btn-pause').addEventListener('click', () => togglePause());
$('#btn-resume').addEventListener('click', () => togglePause(false));
$('#btn-pause-settings').addEventListener('click', () => {
  // 暂停期间快速打开设置弹窗：直接退回标题页设置，本局按放弃处理提示
  ui.toast('返回主界面设置后可继续新一局');
  go('settings');
});
$('#btn-quit').addEventListener('click', () => { running = false; go('title'); });
$('#btn-speed').addEventListener('click', () => {
  const opts = [1, 1.5, 2];
  speed = opts[(opts.indexOf(speed) + 1) % opts.length];
  $('#btn-speed').textContent = speed + '×';
  ui.toast(`战斗速度 ${speed}×`, 900);
});
$('#btn-mute').addEventListener('click', () => {
  const muted = store.get().settings.sfx === 0 && store.get().settings.bgm === 0;
  onSettingChange('sfx', muted ? 70 : 0);
  onSettingChange('bgm', muted ? 45 : 0);
  $('#btn-mute').textContent = muted ? '♪' : '✕';
  ui.toast(muted ? '已开启声音' : '已静音', 900);
});
$('#btn-retry').addEventListener('click', () => startRun(engine?.mode || currentMode, engine?.char.id || selectedChar));
$('#btn-result-home').addEventListener('click', () => go('title'));

// 快捷键
input.onAction(k => {
  sound.unlock();
  if (!engine) return;
  if (k === 'escape' || k === 'p') { togglePause(); return; }
  if (engine.state === 'levelup') {
    if (k === '1' || k === '2' || k === '3') pickChoice(Number(k) - 1);
    if (k === 'r') doReroll();
  }
});

function pickChoice(idx) {
  if (!engine || engine.state !== 'levelup') return;
  if (engine.applyChoice(idx)) {
    sound.play('select');
    ui.showOverlay('overlay-levelup', false);
    input.setEnabled(true);
  }
}
function doReroll() {
  if (!engine || engine.state !== 'levelup') return;
  if (engine.reroll()) {
    sound.play('select');
    renderLevelUp();
  } else ui.toast('重抽次数已用完');
}
function renderLevelUp() {
  ui.renderChoices(engine.choices, pickChoice, engine.rerolls, doReroll);
  ui.showOverlay('overlay-levelup', true);
  input.setEnabled(false);
  input.reset();
}

// ---------- 成就与结算 ----------
function checkAchievements(sum) {
  const save = store.get();
  const got = [];
  const test = (id, cond) => { if (cond && !save.achievements.includes(id)) { if (store.unlockAchievement(id)) got.push(id); } };
  test('first_run', true);
  test('lv10', sum.level >= 10);
  test('lv30', sum.level >= 30);
  test('kill100', sum.kills >= 100);
  test('kill500', sum.kills >= 500);
  test('kill1500', sum.kills >= 1500);
  test('boss1', sum.bosses >= 1);
  test('boss2', sum.bosses >= 2);
  test('boss3', sum.bosses >= 3);
  test('win', sum.result === 'victory');
  test('evolve', sum.evolutions >= 1);
  test('sixweapons', sum.weapons.length >= 6);
  test('maxrelic', Object.values(sum.relics).some(v => v >= 3));
  test('dodge20', sum.dodges >= 20);
  test('combo50', sum.maxCombo >= 50);
  test('survive5', sum.time >= 300);
  test('survive10', sum.time >= 600);
  test('endless10', sum.mode === 'endless' && sum.time >= 600);
  test('daily', sum.mode === 'daily');
  test('dust500', store.get().totalDust >= 500);
  test('dust3000', store.get().totalDust >= 3000);
  test('talentmax', TALENTS.some(t => (store.get().talents[t.id] || 0) >= t.max));
  test('nohit3', sum.noHit3);
  const c = CHARACTERS.find(x => x.id === sum.charId);
  if (c && !save.stats.characters.includes(c.id)) store.update(s => s.stats.characters.push(c.id));
  test('allchar', store.get().stats.characters.length >= CHARACTERS.length);
  return got;
}

function finishRun() {
  const sum = engine.summary();
  const char = CHARACTERS.find(c => c.id === sum.charId);
  store.addDust(sum.dust);
  store.update(s => {
    s.stats.runs++;
    if (sum.result === 'victory') s.stats.wins++;
    s.stats.kills += sum.kills;
    s.stats.bestTime = Math.max(s.stats.bestTime, sum.time);
    s.stats.bestScore = Math.max(s.stats.bestScore, sum.score);
  });
  const entry = {
    score: sum.score, time: sum.time, level: sum.level, kills: sum.kills,
    charId: sum.charId, charName: char?.name || '拾荒者',
    date: new Date().toISOString().slice(0, 10),
  };
  store.addRecord(sum.mode, entry);
  const rank = store.get().leaderboard[sum.mode].indexOf(entry);
  const got = checkAchievements(sum);
  // 图鉴收录
  for (const id of sum.weapons) store.discover('weapon', id);
  for (const id of Object.keys(sum.relics)) store.discover('relic', id);
  ui.renderResult(sum, store.get(), rank);
  if (got.length) {
    const a = ACHIEVEMENTS.find(x => x.id === got[0]);
    ui.toast(`❖ 解锁成就：${a?.name || got[0]}${got.length > 1 ? ` 等 ${got.length} 项` : ''}`, 3200);
  }
  sound.play(sum.result === 'victory' ? 'victory' : 'defeat');
  sound.stopBgm();
  input.setEnabled(false);
  running = false;
}

// ---------- 事件消费 ----------
function consumeEvents() {
  if (!engine) return;
  const list = engine.drainEvents();
  for (const ev of list) {
    switch (ev.type) {
      case 'shoot': sound.play('shoot'); break;
      case 'pickup': sound.play('pickup'); break;
      case 'dodge': sound.play('dodge'); break;
      case 'hurt': sound.play('hurt'); break;
      case 'levelup':
        sound.play('levelup');
        renderLevelUp();
        break;
      case 'evolve':
        sound.play('evolve');
        ui.toast(`✴ 武器进化：${ev.name}`, 2400);
        store.discover('weapon', ev.id);
        break;
      case 'pick':
        if (ev.id) {
          if (ev.type === 'relic') store.discover('relic', ev.id);
          else store.discover('weapon', ev.id);
        }
        sound.play('select');
        break;
      case 'boss':
        sound.play('boss');
        ui.toast(`⚠ ${ev.boss.def.name} 降临`, 2800);
        store.discover('boss', ev.boss.type);
        break;
      case 'bossPhase': sound.play('event'); break;
      case 'bossDefeat':
        sound.play('bossDefeat');
        ui.toast(`♛ 击败 ${ev.boss.def.name} · ✦ +45`, 2400);
        break;
      case 'event':
        sound.play('event');
        ui.toast(`✦ ${ev.event.name}：${ev.event.desc}`, 2600);
        break;
      case 'biome':
        ui.toast(`进入 ${ev.name}`, 2000);
        break;
      case 'kill':
        if (ev.isBoss) store.discover('boss', ev.type);
        else if (ev.elite) store.discover('enemy', ev.type);
        break;
      case 'ach': {
        const a = ACHIEVEMENTS.find(x => x.id === ev.id);
        if (a && store.unlockAchievement(a.id)) ui.toast(`❖ 成就达成：${a.name}`, 2400);
        break;
      }
      case 'victory':
      case 'defeat':
        finishRun();
        break;
      default: break;
    }
  }
}

// ---------- 主循环 ----------
function frame(ts) {
  requestAnimationFrame(frame);
  if (!lastTs) lastTs = ts;
  let dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (!engine || !running) return;
  renderer.updateFps(dt);
  if (!paused && engine.state === 'playing') {
    acc += dt * speed;
    const step = 1 / 60;
    let n = 0;
    while (acc >= step && n < 8 && engine.state === 'playing') {
      const v = input.getVector();
      engine.step(step, { x: v.x, y: v.y, dodge: input.consumeDodge() });
      acc -= step; n++;
    }
    consumeEvents();
  }
  renderer.render(engine, dt);
  if (ts - lastHudUpdate > 60) {
    lastHudUpdate = ts;
    ui.updateHud(engine, speed, engine.player.dodgeCd / engine.player.dodgeMax);
  }
}

window.addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine && engine.state === 'playing' && !paused) togglePause(true);
});

// 初始音量同步
$('#btn-mute').textContent = (store.get().settings.sfx === 0 && store.get().settings.bgm === 0) ? '✕' : '♪';
go('title');
requestAnimationFrame(frame);

// 调试 / 自动化验收接口
window.Starfall = {
  version: VERSION,
  store,
  ui,
  get engine() { return engine; },
  startRun,
  go,
  setSpeed: s => { speed = s; },
  consumeEvents,
  stepManual: (seconds, vec = { x: 0, y: 0 }) => {
    if (!engine) return;
    for (let i = 0; i < seconds * 60; i++) {
      if (engine.state === 'levelup') {
        engine.drainEvents();
        engine.applyChoice(0);
      }
      if (engine.state !== 'playing') break;
      engine.step(1 / 60, { ...vec, dodge: input.consumeDodge() });
      // 自动化推进时自动选择升级，避免弹层阻塞；其余事件照常交给 UI/音效
      const evs = engine.drainEvents();
      const levelup = evs.find(e => e.type === 'levelup');
      if (levelup) {
        engine.applyChoice(0);
        engine.events.push(...evs.filter(e => e.type !== 'levelup'));
      } else {
        engine.events.push(...evs);
      }
    }
    consumeEvents();
  },
};
