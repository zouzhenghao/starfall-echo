// 《星陨回响》入口：屏幕路由、主循环、事件接线与全局存档
import { CHARACTERS, WEAPONS, RELICS, ENEMIES, BOSSES, ACHIEVEMENTS, TALENTS, WEAPON_MAP, RELIC_MAP, DIFFICULTIES, DIFFICULTY_MAP, VERSION } from './data.js';
import { GameEngine } from './engine.js';
import { Renderer } from './render.js';
import { InputManager } from './input.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { createStore, talentCost } from './storage.js';
import { ObserverProtocol, FLAG_LABELS } from './cheats.js';

const $ = sel => document.querySelector(sel);
const store = createStore();
const ui = new UI();
const observer = new ObserverProtocol({
  onUnlock: () => {
    const flash = $('#observer-flash');
    flash.classList.remove('hidden');
    setTimeout(() => flash.classList.add('hidden'), 1200);
    ui.toast('✦ 自动游玩已解锁 · 按 ~ 或点右上角符文随时打开', 3800);
    syncObserverVisibility();
  },
  onToast: msg => ui.toast(msg),
});
observer.loadCustom();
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
let currentDifficulty = store.get().settings.difficulty || 'normal';
let selectedChar = 'ranger';
let engine = null;
let speed = store.get().settings.speed || 1;
let paused = false;
let lastTs = 0;
let acc = 0;
let running = false;
let lastHudUpdate = 0;
let autoPickTimer = 0; // 自动游玩选卡界面展示倒计时（让玩家看清 AI 的选择）
const AUTO_PICK_DELAY = 1.25;

// ---------- 屏幕导航 ----------
function refreshChars() {
  ui.renderChars(selectedChar, currentMode, id => { selectedChar = id; refreshChars(); });
  const def = DIFFICULTY_MAP[currentDifficulty] || DIFFICULTIES[0];
  document.querySelectorAll('#diff-pills button').forEach(b => b.classList.toggle('active', b.dataset.diff === def.id));
  $('#diff-desc').textContent = def.desc;
}
document.querySelectorAll('#diff-pills button').forEach(b => b.addEventListener('click', () => {
  currentDifficulty = b.dataset.diff;
  onSettingChange('difficulty', currentDifficulty);
  refreshChars();
}));

function go(name) {
  observerPanelOpen = false;
  autoPickTimer = 0;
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

function syncObserverVisibility() {
  $('#observer-rune').classList.toggle('hidden', !observer.unlocked);
  $('#btn-observer').classList.toggle('hidden', !observer.unlocked);
}

// ---------- 隐藏入口：Konami 暗号 / 标题连点 / 长按版本号 ----------
const KONAMI = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];
let konamiPos = 0;
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === KONAMI[konamiPos]) {
    konamiPos++;
    if (konamiPos >= KONAMI.length) { konamiPos = 0; observer.unlock(); }
  } else konamiPos = k === KONAMI[0] ? 1 : 0;
  if (k === '`' || k === '~') {
    if (observer.unlocked && engine && engine.state !== 'victory' && engine.state !== 'defeat') toggleObserverPanel();
  }
});
let logoClicks = [], logoTimer = null;
$('#title-logo').addEventListener('click', () => {
  const now = performance.now();
  logoClicks = logoClicks.filter(t => now - t < 4000);
  logoClicks.push(now);
  clearTimeout(logoTimer);
  logoTimer = setTimeout(() => { logoClicks = []; }, 4000);
  if (logoClicks.length >= 7) { logoClicks = []; observer.unlock(); }
});
let holdTimer = null;
const foot = $('.title-foot');
foot.addEventListener('pointerdown', () => { holdTimer = setTimeout(() => observer.unlock(), 2200); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => foot.addEventListener(ev, () => clearTimeout(holdTimer)));
$('#observer-rune').addEventListener('click', e => { e.stopPropagation(); toggleObserverPanel(true); });
$('#btn-observer').addEventListener('click', e => { e.stopPropagation(); toggleObserverPanel(); });

// ---------- 观测者控制台 ----------
let observerPanelOpen = false;
function toggleObserverPanel(fromTitle = false) {
  if (!observer.unlocked) return;
  const willOpen = !observerPanelOpen;
  if (willOpen && paused) togglePause(false);
  observerPanelOpen = willOpen;
  ui.showOverlay('overlay-observer', observerPanelOpen);
  if (observerPanelOpen) {
    // 每次打开默认回到简洁视图，高级调校按需展开
    $('#obs-advanced').classList.add('hidden');
    $('#btn-obs-advanced').setAttribute('aria-expanded', 'false');
    $('#btn-obs-advanced span').textContent = '展开 ›';
    if (!fromTitle) observer.syncEngine(engine, 0);
    refreshObserverPanel();
  }
}
function assistStatusText() {
  if (!engine) return '进入战斗后即可开启自动游玩';
  if (!engine.assisted) return '辅助待命 · 点上方按钮开启自动游玩';
  const labels = engine.assistFlags.map(f =>
    FLAG_LABELS[f] || f.replace(/^dmg×/, '伤害 ×').replace(/^rate×/, '攻速 ×').replace(/^console:/, '指令：'));
  return '已开启：' + labels.slice(0, 4).join('、') + (labels.length > 4 ? ' 等' : '');
}
function refreshObserverPanel() {
  document.querySelectorAll('.obs-toggle').forEach(b => {
    const on = !!observer.flags[b.dataset.obs];
    b.classList.toggle('on', on);
    b.querySelector('em').textContent = on ? 'ON' : 'OFF';
  });
  document.querySelectorAll('.obs-pills').forEach(g => {
    const key = g.dataset.obsGroup;
    g.querySelectorAll('button').forEach(b => {
      const val = key === 'choke' ? b.dataset.val === '1' : (key === 'aiProfile' ? b.dataset.val : Number(b.dataset.val));
      b.classList.toggle('active', val === observer.flags[key]);
    });
  });
  document.querySelectorAll('.obs-preset').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.obs-custom').forEach(b => b.classList.remove('active'));
  $('#btn-obs-spectacle').classList.toggle('on',
    observer.flags.autoPilot && observer.flags.pathViz && observer.flags.showDecision && !observer.flags.god);
  $('#btn-obs-limit')?.classList.toggle('on', observer.flags.choke && observer.flags.dropRate === 0);
  $('#observer-status').textContent = assistStatusText();
}
$('#btn-obs-advanced').addEventListener('click', () => {
  const el = $('#obs-advanced');
  const open = el.classList.contains('hidden');
  el.classList.toggle('hidden', !open);
  $('#btn-obs-advanced').setAttribute('aria-expanded', String(open));
  $('#btn-obs-advanced span').textContent = open ? '收起 ›' : '展开 ›';
});
document.querySelectorAll('.obs-toggle').forEach(b => b.addEventListener('click', () => {
  if (b.classList.contains('obs-hero')) {
    const on = !observer.flags.autoPilot;
    observer.setAutoPilot(on);
    ui.toast('✦ ' + (on ? '自动游玩已开启' : '自动游玩已关闭'), 1600);
  } else {
    observer.setFlag(b.dataset.obs, !observer.flags[b.dataset.obs]);
  }
  if (engine) observer.syncEngine(engine, 0);
  refreshObserverPanel();
}));
document.querySelectorAll('.obs-pills').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const key = g.dataset.obsGroup;
  const val = key === 'choke' ? b.dataset.val === '1' : (key === 'aiProfile' ? b.dataset.val : Number(b.dataset.val));
  observer.setFlag(key, val);
  if (['replayScale', 'replayDur', 'computePasses', 'dropRate', 'chokeGap', 'choke'].includes(key)) observer.setCustomFlag(key, val);
  if (key === 'speed') speed = observer.flags.speed;
  if (engine) observer.syncEngine(engine, 0);
  refreshObserverPanel();
}));
document.querySelectorAll('.obs-preset').forEach(b => b.addEventListener('click', () => {
  const msg = observer.applyPreset(b.dataset.preset);
  speed = observer.flags.speed;
  if (engine) observer.syncEngine(engine, 0);
  document.querySelectorAll('.obs-preset').forEach(x => x.classList.toggle('active', x === b && b.dataset.preset !== 'reset'));
  if (b.dataset.preset === 'reset') { try { localStorage.removeItem('starfall_custom_mode_v1'); } catch { /* ignore */ } }
  ui.toast('◈ ' + msg, 1800);
  refreshObserverPanel();
}));
document.querySelectorAll('.obs-custom').forEach(b => b.addEventListener('click', () => {
  const msg = observer.applyCustomMode(b.dataset.custom);
  speed = observer.flags.speed;
  if (engine) observer.syncEngine(engine, 0);
  document.querySelectorAll('.obs-custom').forEach(x => x.classList.toggle('active', x === b));
  ui.toast('◎ ' + msg + ' · 下一局生效（局内已实时同步）', 2200);
  refreshObserverPanel();
}));
document.querySelectorAll('.obs-action').forEach(b => b.addEventListener('click', () => {
  if (!engine) { ui.toast('请先进入战斗'); return; }
  const msg = observer.cheatAction(engine, b.dataset.action);
  if (b.dataset.action === 'maxBuild' || b.dataset.action === 'resetBuild') { ui._lastBuildKey = null; ui._lastSynKey = null; }
  observer.syncEngine(engine, 0);
  ui.toast('◈ ' + msg, 2000);
  refreshObserverPanel();
}));
$('#btn-obs-spectacle').addEventListener('click', () => {
  const msg = observer.applyPreset('spectacle');
  const already = engine && engine.difficulty === 'singularity';
  if (!already) {
    currentDifficulty = 'singularity';
    onSettingChange('difficulty', currentDifficulty);
    refreshChars();
  }
  speed = observer.flags.speed;
  if (engine) observer.syncEngine(engine, 0);
  toggleObserverPanel(false);
  ui.toast('◉ ' + msg + (already ? ' · 正在观赏' : ' · 下一局进入极度困难'), 2800);
  refreshObserverPanel();
});
$('#btn-obs-limit').addEventListener('click', () => {
  observer.applyCustomMode('limit');
  observer.setFlag('autoPilot', true);
  observer.setFlag('autoUlt', true);
  currentDifficulty = 'singularity';
  onSettingChange('difficulty', currentDifficulty);
  refreshChars();
  speed = observer.flags.speed;
  if (engine) observer.syncEngine(engine, 0);
  toggleObserverPanel(false);
  ui.toast('◎ AI 极限演算已开启 · 零补给 / 唯一突破点 / 6 轮反复演算（慢放默认关闭）', 3400);
  refreshObserverPanel();
});
$('#btn-observer-close').addEventListener('click', () => toggleObserverPanel());
$('#btn-observer-disable').addEventListener('click', () => {
  observer.disable();
  observerPanelOpen = false;
  ui.showOverlay('overlay-observer', false);
  syncObserverVisibility();
});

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
  if (key === 'difficulty') {
    currentDifficulty = value;
    // 手动切回常规难度时解除极限/自定义规则，避免残留掉率导致正常游玩不爆经验
    if (value !== 'singularity' && observer._challengeArmed) {
      observer._challengeArmed = false;
      observer.flags.dropRate = 1;
      observer.flags.choke = false;
      refreshObserverPanel();
    }
  }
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
function vibrate(pattern = 18) {
  if (store.get().settings.vibrate === false) return;
  try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
}

function triggerUltimate() {
  if (!engine || engine.state !== 'playing') return false;
  if (engine.useUltimate()) {
    sound.play('evolve');
    vibrate([25, 30, 45]);
    ui.toast(`✦ ${engine.ultActive?.name || '星能大招'}！`, 1800);
    return true;
  }
  return false;
}
$('#btn-ult').addEventListener('click', e => { e.stopPropagation(); triggerUltimate(); });

function tutorialSeen() {
  try { return localStorage.getItem('starfall_tutorial_seen_v1') === '1'; } catch { return true; }
}
$('#btn-tutorial-ok').addEventListener('click', () => {
  try { localStorage.setItem('starfall_tutorial_seen_v1', '1'); } catch { /* ignore */ }
  ui.showOverlay('overlay-tutorial', false);
  input.setEnabled(true);
});

function startRun(mode = currentMode, charId = selectedChar) {
  sound.unlock();
  // 只有本会话主动启用过极限/自定义规则才把 challenge 带入引擎；
  // 刷新后从存档恢复的参数不会让正常游玩吞掉经验或道具
  const observerLive = observer.unlocked && observer._challengeArmed;
  if (!observerLive) {
    observer.flags.dropRate = 1;
    observer.flags.choke = false;
    if (observer.unlocked) refreshObserverPanel();
  }
  const challenge = observerLive && (observer.flags.choke || observer.flags.dropRate < 1) ? {
    dropRate: observer.flags.dropRate,
    choke: observer.flags.choke,
    chokeGap: observer.flags.chokeGap,
  } : null;
  engine = new GameEngine({ mode, charId, save: store.get(), difficulty: currentDifficulty, challenge });
  observer.resetRunFlags();
  observer.syncEngine(engine, 0);
  ui.clearTransient();
  renderer.camX = 0; renderer.camY = 0;
  speed = observer.unlocked ? observer.flags.speed : (store.get().settings.speed || 1);
  paused = false; acc = 0; running = true; autoPickTimer = 0;
  input.reset();
  ui.hideAllOverlays();
  ui.showScreen('game');
  if (!tutorialSeen()) {
    ui.showOverlay('overlay-tutorial', true);
    input.setEnabled(false);
  } else input.setEnabled(true);
  sound.startBgm();
  // 记录初始图鉴（辅助局不入账）
  if (!engine.assisted) store.discover('weapon', engine.char.startWeapon);
  ui.toast(`${engine.char.name} · ${engine.diff.name}${mode === 'daily' ? ' · 今日种子 ' + engine.dailyKey : ''}`, 1800);
}

function togglePause(force) {
  if (!engine || observerPanelOpen || ['victory', 'defeat', 'levelup', 'boon', 'shop', 'eventChoice'].includes(engine.state)) return;
  paused = force === undefined ? !paused : force;
  ui.showOverlay('overlay-pause', paused);
  if (paused) { $('#pause-build').classList.add('hidden'); $('#pause-quick-settings').classList.add('hidden'); }
  $('#pause-info').textContent = `${engine.char.name} · Lv.${engine.player.level} · ${engine.biome.name}`;
  input.setEnabled(!paused);
  if (paused) input.reset();
}

$('#btn-pause').addEventListener('click', () => togglePause());
$('#btn-resume').addEventListener('click', () => togglePause(false));
function refreshPauseQuick() {
  const s = store.get().settings;
  const setBtn = (sel, on, label) => {
    const el = $(sel);
    el.classList.toggle('on', !!on);
    el.innerHTML = `${label} <em>${on ? 'ON' : 'OFF'}</em>`;
  };
  document.querySelectorAll('#pq-speed button').forEach(b => b.classList.toggle('active', Number(b.dataset.v) === speed));
  setBtn('#pq-vibrate', s.vibrate !== false, s.vibrate !== false ? '开' : '关');
  setBtn('#pq-shake', s.shake !== false, s.shake !== false ? '开' : '关');
  const muted = s.sfx === 0 && s.bgm === 0;
  setBtn('#pq-sound', !muted, muted ? '关' : '开');
}
$('#btn-pause-build').addEventListener('click', () => {
  const el = $('#pause-build');
  const show = el.classList.contains('hidden');
  el.classList.toggle('hidden', !show);
  $('#pause-quick-settings').classList.add('hidden');
  if (show) el.innerHTML = ui.renderPauseBuild(engine);
});
$('#btn-pause-settings').addEventListener('click', () => {
  const el = $('#pause-quick-settings');
  const show = el.classList.contains('hidden');
  el.classList.toggle('hidden', !show);
  $('#pause-build').classList.add('hidden');
  if (show) refreshPauseQuick();
});
$('#pq-speed').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  speed = Number(b.dataset.v);
  if (observer.unlocked) observer.setFlag('speed', speed);
  $('#btn-speed').textContent = speed + '×';
  refreshPauseQuick();
});
$('#pq-vibrate').addEventListener('click', () => { onSettingChange('vibrate', store.get().settings.vibrate === false); refreshPauseQuick(); });
$('#pq-shake').addEventListener('click', () => { onSettingChange('shake', store.get().settings.shake === false); refreshPauseQuick(); });
$('#pq-sound').addEventListener('click', () => {
  const muted = store.get().settings.sfx === 0 && store.get().settings.bgm === 0;
  onSettingChange('sfx', muted ? 70 : 0);
  onSettingChange('bgm', muted ? 45 : 0);
  $('#btn-mute').textContent = muted ? '♪' : '✕';
  refreshPauseQuick();
});
$('#btn-quit').addEventListener('click', () => { running = false; go('title'); });
$('#btn-speed').addEventListener('click', () => {
  const opts = [1, 1.5, 2];
  speed = opts[(opts.indexOf(speed) + 1) % opts.length];
  if (observer.unlocked) observer.setFlag('speed', speed);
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
  if (k === 'escape' || k === 'p') {
    if (observerPanelOpen) toggleObserverPanel();
    else if (engine.state === 'shop') closeShop();
    else togglePause();
    return;
  }
  if (k === 'q') { triggerUltimate(); return; }
  if (engine.state === 'shop') {
    if (k === '1' || k === '2' || k === '3') buyShop(Number(k) - 1);
    return;
  }
  if (engine.state === 'levelup' || engine.state === 'boon' || engine.state === 'eventChoice') {
    if (k === '1' || k === '2' || k === '3') pickChoice(Number(k) - 1);
    if (k === 'r' && engine.state === 'levelup') doReroll();
  }
});

function buyShop(idx) {
  if (!engine || engine.state !== 'shop') return;
  if (engine.buyShop(idx)) {
    autoPickTimer = 0;
    sound.play('dust');
    ui.showOverlay('overlay-shop', false);
    ui._lastBuildKey = null; ui._lastSynKey = null;
    input.setEnabled(true);
    ui.toast('⚖ 星环交易完成', 1600);
  } else ui.toast('星尘不足');
}
function closeShop() {
  if (!engine || engine.state !== 'shop') return;
  autoPickTimer = 0;
  engine.closeShop();
  ui.showOverlay('overlay-shop', false);
  input.setEnabled(true);
}
$('#btn-shop-skip').addEventListener('click', closeShop);

function pickChoice(idx) {
  if (!engine) return;
  const ok = engine.state === 'levelup' ? engine.applyChoice(idx)
    : engine.state === 'boon' ? engine.applyBoon(idx)
    : engine.state === 'eventChoice' ? engine.applyEventChoice(idx) : false;
  if (ok) {
    autoPickTimer = 0;
    sound.play('select');
    ui.showOverlay('overlay-levelup', false);
    ui._lastBuildKey = null; ui._lastSynKey = null;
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
function renderLevelUp(aiPick = -1) {
  const boon = engine.state === 'boon';
  ui.renderChoices(boon ? engine.boonChoices : engine.choices, pickChoice, engine.rerolls, doReroll, boon, null, aiPick, boon ? null : engine);
  ui.showOverlay('overlay-levelup', true);
  input.setEnabled(false);
  input.reset();
}
function renderEventChoice(ev, aiPick = -1) {
  ui.renderChoices(engine.eventChoices, pickChoice, 0, null, false, {
    tag: '星域奇遇', title: ev.name, desc: ev.desc, dust: engine.stats.dust,
  }, aiPick);
  ui.showOverlay('overlay-levelup', true);
  input.setEnabled(false);
  input.reset();
}

// 自动游玩时照常弹出选择面板，高亮 AI 打算选的卡，稍后自动确认
function beginAutoPickPanel(kind, ev = null) {
  if (!engine) return;
  const aiPick = observer.previewChoice(engine);
  if (kind === 'shop') ui.renderShop(engine, buyShop, closeShop, aiPick);
  else if (kind === 'eventChoice' && ev) renderEventChoice(ev, aiPick);
  else renderLevelUp(aiPick);
  autoPickTimer = AUTO_PICK_DELAY;
}
function tickAutoPick(dt) {
  if (autoPickTimer <= 0 || !engine || paused || observerPanelOpen) return;
  if (!observer.flags.autoPilot) { autoPickTimer = 0; return; }
  autoPickTimer -= dt;
  if (autoPickTimer > 0) return;
  autoPickTimer = 0;
  if (!['levelup', 'boon', 'eventChoice', 'shop'].includes(engine.state)) return;
  if (!observer.autoChoose(engine)) {
    // 兜底：零补给等极端规则下若首选不可负担，选首个可执行项，避免面板卡死
    if (engine.state === 'shop') engine.closeShop();
    else if (engine.state === 'levelup') engine.applyChoice(0);
    else if (engine.state === 'boon') engine.applyBoon(0);
    else if (engine.state === 'eventChoice') {
      const i = engine.eventChoices.findIndex(c => !c.dustCost || engine.stats.dust >= c.dustCost);
      if (i >= 0) engine.applyEventChoice(i);
      else {
        // 极端零补给下若全部选项都需星尘，免费放行首项，杜绝状态机永久停在 eventChoice
        engine.eventChoices[0].dustCost = 0;
        engine.applyEventChoice(0);
      }
    }
  }
  ui.showOverlay('overlay-levelup', false);
  ui.showOverlay('overlay-shop', false);
  ui._lastBuildKey = null; ui._lastSynKey = null;
  input.setEnabled(true);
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
  test('combo100', sum.maxCombo >= 100);
  test('ult5', (sum.ults || 0) >= 5);
  test('synergy3', (sum.synergies?.length || 0) >= 3);
  test('bossAll', sum.bosses >= 4);
  test('contractAll', sum.contractsDone >= sum.contractsTotal && sum.contractsTotal >= 3);
  test('endless15', sum.mode === 'endless' && sum.time >= 900);
  test('merchant', (sum.shopBought || 0) >= 1);
  return got;
}

function finishRun() {
  const sum = engine.summary();
  if (sum.assisted) {
    ui.renderResult(sum, store.get(), -1);
    sound.play(sum.result === 'victory' ? 'victory' : 'defeat');
    sound.stopBgm();
    input.setEnabled(false);
    running = false;
    return;
  }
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
    difficulty: sum.difficulty,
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
  const discover = (kind, id) => { if (!engine.assisted) store.discover(kind, id); };
  const list = engine.drainEvents();
  for (const ev of list) {
    switch (ev.type) {
      case 'shoot': sound.play('shoot'); break;
      case 'pickup': sound.play('pickup'); break;
      case 'dodge': sound.play('dodge'); break;
      case 'hurt': sound.play('hurt'); vibrate(35); break;
      case 'levelup':
        sound.play('levelup');
        if (observer.flags.autoPilot) { beginAutoPickPanel('levelup'); break; }
        renderLevelUp();
        break;
      case 'boon':
        sound.play('levelup');
        if (observer.flags.autoPilot) { beginAutoPickPanel('boon'); break; }
        renderLevelUp();
        break;
      case 'boonPick':
        ui.toast(`♛ 星环祝福：${ev.name}`, 2200);
        break;
      case 'eventChoice':
        sound.play('event');
        if (observer.flags.autoPilot) { beginAutoPickPanel('eventChoice', ev.event); break; }
        renderEventChoice(ev.event);
        break;
      case 'eventPicked':
        ui.toast(`✧ ${ev.event} · ${ev.icon} ${ev.name}`, 2300);
        break;
      case 'perfectDodge':
        sound.play('evolve');
        vibrate([14, 18, 24]);
        ui.toast('↯ 极限闪避 · 回响反击！', 1400);
        break;
      case 'phaseGuard':
        sound.play('dodge');
        vibrate(20);
        ui.toast('⛨ 相位应急护盾 · 脱离包围', 1400);
        break;
      case 'shieldReflect':
        sound.play('evolve');
        vibrate([12, 18]);
        ui.toast('◇ 护盾反冲 · 弹开近身弹幕', 1400);
        break;
      case 'revive':
        sound.play('evolve');
        vibrate([20, 30, 20]);
        ui.toast(`♥ 相位复活 · 剩余 ${ev.left} 次`, 2000);
        break;
      case 'shopRefund':
        ui.toast(`⚖ ${ev.reason}，已退还星尘`, 1800);
        break;
      case 'synergy':
        sound.play('evolve');
        ui.toast(`❅ 武器连携：${ev.synergy.icon} ${ev.synergy.name}`, 2600);
        ui._lastSynKey = null;
        break;
      case 'supply':
        ui.toast('✦ 补给舱已空投，去拾取！', 2000);
        break;
      case 'ship':
        ui.toast('⚖ 星环商船抵达，拾取紫色信标进行交易', 2600);
        break;
      case 'shop':
        if (observer.flags.autoPilot) { beginAutoPickPanel('shop'); break; }
        sound.play('event');
        ui.renderShop(engine, buyShop, closeShop);
        input.setEnabled(false);
        input.reset();
        break;
      case 'shopBuy':
        ui.toast(`⚖ 已购入：${ev.offer.name}`, 1800);
        break;
      case 'solarflare':
        ui.toast('☀ 恒星耀斑爆发', 1200);
        break;
      case 'supplyOpen':
        sound.play('dust');
        ui.toast('✦ 补给舱开启：免费升阶 + 星尘', 2200);
        break;
      case 'evolve':
        sound.play('evolve');
        ui.toast(`✴ 武器进化：${ev.name}`, 2400);
        discover('weapon', ev.id);
        break;
      case 'pick':
        if (ev.id) {
          if (ev.type === 'relic') discover('relic', ev.id);
          else discover('weapon', ev.id);
        }
        sound.play('select');
        break;
      case 'boss':
        sound.play('boss');
        vibrate([40, 60, 80]);
        ui.showBossBanner(ev.boss.def.name);
        ui.toast(`⚠ ${ev.boss.def.name} 降临`, 2800);
        discover('boss', ev.boss.type);
        break;
      case 'lore':
        ui.showLore(ev.lore);
        break;
      case 'wave':
        sound.play('event');
        ui.toast(`⚠ 星潮警报 · 第 ${ev.index} 波（${ev.count} 只精英）`, 2600);
        break;
      case 'contract':
        sound.play('dust');
        vibrate(20);
        ui.toast(`❖ 契约达成：${ev.contract.name} · ✦+${ev.reward?.dust || 0}`, 2600);
        break;
      case 'bounty':
        sound.play('evolve');
        vibrate([18, 24]);
        ui.toast(`❖ 星环悬赏 ${ev.done}/${ev.total}：${ev.bounty.name} · ✦+${ev.reward?.dust || 0}${ev.reward?.energy ? ` · 星能+${ev.reward.energy}` : ''}`, 2800);
        break;
      case 'ultReady':
        sound.play('event');
        vibrate(30);
        ui.toast(`✦ 星能已满：${ev.name} 就绪（Q）`, 2200);
        break;
      case 'ultimate':
        vibrate([25, 30, 45]);
        break;
      case 'fever':
        ui.showFever(ev.rank);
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
        if (ev.isBoss) discover('boss', ev.enemyType);
        else if (ev.elite) discover('enemy', ev.enemyType);
        break;
      case 'ach': {
        const a = ACHIEVEMENTS.find(x => x.id === ev.id);
        if (a && !engine.assisted && store.unlockAchievement(a.id)) ui.toast(`❖ 成就达成：${a.name}`, 2400);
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
  ui.fps = renderer.fpsAvg;
  observer.tickReplay(dt);
  tickAutoPick(dt);
  if (engine.hitStop > 0) {
    engine.hitStop = Math.max(0, engine.hitStop - dt);
  } else if (!paused && !observerPanelOpen && engine.state === 'playing') {
    if ((observer.flags.autoPilot || observer.flags.autoUlt) && engine.energy >= engine.maxEnergy && engine.ultCd <= 0) triggerUltimate();
    acc += dt * observer.replayTimeScale * (observer.flags.slowMo ? 0.5 : speed);
    const step = 1 / 60;
    const maxSteps = renderer.fpsAvg < 30 ? 4 : 8;
    // 高倍速切回时丢弃积压时间，避免长时间每帧跑满上限导致画面停滞
    acc = Math.min(acc, step * (maxSteps + 2));
    let n = 0;
    while (acc >= step && n < maxSteps && engine.state === 'playing') {
      observer.syncEngine(engine, step);
      const v = observer.flags.autoPilot ? observer.autoInput(engine, step) : input.getVector();
      engine.step(step, { x: v.x, y: v.y, dodge: observer.flags.autoPilot ? v.dodge : input.consumeDodge() });
      acc -= step; n++;
    }
    consumeEvents();
  }
  // 兜底：结算状态未弹出面板时强制收尾，避免停在最后一帧
  if (running && (engine.state === 'victory' || engine.state === 'defeat')) finishRun();
  renderer.render(engine, dt);
  if (ts - lastHudUpdate > 60) {
    lastHudUpdate = ts;
    ui.updateHud(engine, speed, engine.player.dodgeCd / engine.player.dodgeMax);
    if (observerPanelOpen) refreshObserverPanel();
    else if (observer.flags.telemetry) refreshObserverPanel();
    const dec = $('#ai-decision');
    const showDec = observer.flags.showDecision && engine.state === 'playing' && !observer.replay.active;
    dec.classList.toggle('hidden', !showDec);
    if (showDec) dec.textContent = observer.decisionText(engine);
    const sr = $('#slow-replay'), rp = observer.replay;
    sr.classList.toggle('hidden', !rp.active);
    if (rp.active) {
      $('#sr-title').textContent = rp.title;
      $('#sr-why').textContent = rp.why;
      $('#sr-how').textContent = rp.how;
      const b = $('#slow-replay .sr-head b');
      if (b) b.textContent = observer.replayTimeScale + '×';
    }
  }
}

window.addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine && engine.state === 'playing' && !paused) togglePause(true);
});

// 初始音量同步
$('#btn-mute').textContent = (store.get().settings.sfx === 0 && store.get().settings.bgm === 0) ? '✕' : '♪';
syncObserverVisibility();
go('title');
requestAnimationFrame(frame);

// 调试 / 自动化验收接口
window.Starfall = {
  version: VERSION,
  store,
  ui,
  input,
  observer,
  get engine() { return engine; },
  startRun,
  go,
  triggerUltimate,
  setSpeed: s => { speed = s; },
  consumeEvents,
  tickAutoPick,
  beginAutoPickPanel,
  stepManual: (seconds, vec = { x: 0, y: 0 }) => {
    if (!engine) return;
    for (let i = 0; i < seconds * 60; i++) {
      tickAutoPick(1 / 60);
      if (autoPickTimer > 0) continue;
      if (['levelup', 'boon', 'eventChoice', 'shop'].includes(engine.state)) {
        engine.drainEvents();
        if (observer.flags.autoPilot) { beginAutoPickPanel(engine.state); continue; }
        if (engine.state === 'levelup') engine.applyChoice(0);
        else if (engine.state === 'boon') engine.applyBoon(0);
        else if (engine.state === 'eventChoice') engine.applyEventChoice(0);
        else engine.closeShop();
      }
      if (engine.state !== 'playing') break;
      observer.syncEngine(engine, 1 / 60);
      const auto = observer.flags.autoPilot ? observer.autoInput(engine, 1 / 60) : null;
      engine.step(1 / 60, auto || { ...vec, dodge: input.consumeDodge() });
      // 自动游玩时弹出选择面板展示 AI 的选择，倒计时结束后自动确认；其余事件照常交给 UI/音效
      const evs = engine.drainEvents();
      const choiceEv = evs.find(e => ['levelup', 'boon', 'eventChoice', 'shop'].includes(e.type));
      if (choiceEv && observer.flags.autoPilot) {
        beginAutoPickPanel(choiceEv.type === 'shop' ? 'shop' : choiceEv.type, choiceEv.event);
      } else if (choiceEv) {
        if (choiceEv.type === 'levelup') engine.applyChoice(0);
        else if (choiceEv.type === 'boon') engine.applyBoon(0);
        else if (choiceEv.type === 'eventChoice') engine.applyEventChoice(0);
        else engine.closeShop();
      }
      engine.events.push(...evs.filter(e => !['levelup', 'boon', 'eventChoice', 'shop'].includes(e.type)));
    }
    consumeEvents();
  },
};
