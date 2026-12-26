// 回响审判 · 躲避球 —— 入口、输入、UI 与隐藏协议接线
import { VERSION, DIFFICULTIES, DIFFICULTY_MAP, ACTS, ACHIEVEMENTS, BOSSES } from './data.js';
import { DodgeEngine } from './engine.js';
import { ObserverProtocol } from './cheats.js';
import { Renderer } from './render.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const SAVE_KEY = 'starfall-dodgeball-save-v1';
const ARENA_W = 360, ARENA_H = 216;
const CODE = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','KeyB','KeyA'];

function loadSave() {
  try {
    const o = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    return { best: o.best || {}, clears: o.clears || [], ach: o.ach || [], observer: !!o.observer, runs: o.runs || 0 };
  } catch { return { best: {}, clears: [], ach: [], observer: false, runs: 0 }; }
}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } }

let save = loadSave();
let difficulty = 'normal';
let engine = null;
let paused = false;
let currentScreen = 'title';
let observerPanelOpen = false;
let autoChoiceTimer = 0;
let autoChoiceId = null;
let observer = new ObserverProtocol();
let renderer = new Renderer($('#arena-canvas'));
const keys = new Set();
let touchVec = { x: 0, y: 0, active: false, jump: false };
let codePos = 0;
let titleTaps = 0, lastTap = 0;
let hitStreak = 0;
let toastTimer = 0;
let soundOn = true;

// 轻量合成音效（无外部资源）
let audioCtx = null;
function beep(freq = 440, dur = 0.06, type = 'square', vol = 0.035) {
  if (!soundOn) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch { /* audio blocked */ }
}

function toast(msg, ms = 2000) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function go(name) {
  currentScreen = name;
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  if (name !== 'battle') { observerPanelOpen = false; $('#overlay-observer').classList.add('hidden'); }
  if (name === 'title') renderTitle();
  paused = false;
  autoChoiceTimer = 0; autoChoiceId = null;
  $$('.cmd-btn.ai-pick').forEach(b => b.classList.remove('ai-pick'));
  $('#auto-choice-badge').classList.add('hidden');
}

function grantAch(id) {
  if (save.ach.includes(id)) return;
  const a = ACHIEVEMENTS.find(x => x.id === id);
  if (!a) return;
  save.ach.push(a.id);
  persist();
  toast(`${a.icon} 成就解锁：${a.name}`, 2400);
  beep(880, 0.08, 'triangle');
}

function renderTitle() {
  const list = $('#diff-list');
  list.innerHTML = DIFFICULTIES.map(d => `<button class="diff-btn ${d.id === difficulty ? 'active' : ''}" data-diff="${d.id}">
    <strong>${d.icon} ${d.name}</strong><small>${d.en}</small>
  </button>`).join('');
  $('#diff-desc').textContent = DIFFICULTY_MAP[difficulty].desc;
  const best = save.best[difficulty];
  $('#title-records').innerHTML =
    `<span>最高分 <b>${best || 0}</b></span>` +
    `<span>通关 <b>${save.clears.length}</b> 次</span>` +
    `<span>成就 <b>${save.ach.length}/${ACHIEVEMENTS.length}</b></span>` +
    (save.observer ? '<span>◈ <b>协议已解锁</b></span>' : '');
  $('#btn-observer').classList.toggle('hidden', !observer.unlocked);
}

function setDifficulty(id) {
  if (!DIFFICULTY_MAP[id]) return;
  difficulty = id;
  renderTitle();
}

function startRun({ endless = false, bossId = null, diff = null, seed = null } = {}) {
  observer = new ObserverProtocol();
  observer.unlocked = save.observer;
  const d = diff || difficulty;
  difficulty = d;
  engine = new DodgeEngine({ difficulty: d, bossId, endless, seed, observer });
  renderer.shake = 0;
  paused = false;
  hitStreak = 0;
  autoChoiceTimer = 0; autoChoiceId = null;
  save.runs++;
  persist();
  go('battle');
  updateBattleUI(true);
  beep(520, 0.08, 'triangle');
}

// ---- 隐藏协议解锁 ----
function unlockObserver(from = 'secret') {
  if (observer.unlocked) return;
  observer.unlock();
  save.observer = true;
  persist();
  $('#btn-observer').classList.remove('hidden');
  grantAch('observer');
  toast('◈ 观测者协议 · 审判篇已解锁 · 按 ~ 或点右上角进入', 3600);
  beep(660, 0.12, 'sawtooth');
}

function toggleObserverPanel(force = null) {
  if (!observer.unlocked) return;
  const willOpen = force === null ? !observerPanelOpen : force;
  observerPanelOpen = willOpen;
  $('#overlay-observer').classList.toggle('hidden', !willOpen);
  if (willOpen) {
    paused = true;
    refreshObserverPanel();
  } else paused = false;
}

function refreshObserverPanel() {
  $$('.obs-toggle').forEach(b => {
    const on = !!observer.flags[b.dataset.obs];
    b.classList.toggle('on', on);
    b.querySelector('em').textContent = on ? 'ON' : 'OFF';
  });
  const hero = $('#obs-main-auto');
  const on = !!observer.flags.autoPilot;
  hero.classList.toggle('on', on);
  hero.querySelector('em').textContent = on ? 'ON' : 'OFF';
  $$('.obs-pills').forEach(g => {
    const key = g.dataset.obsGroup;
    g.querySelectorAll('button').forEach(b => {
      const v = key === 'aiProfile' ? b.dataset.val : Number(b.dataset.val);
      b.classList.toggle('active', v === observer.flags[key]);
    });
  });
  $$('.obs-preset').forEach(b => b.classList.remove('active'));
  $('#observer-status').textContent = engine
    ? (engine.assisted ? `辅助局：${engine.assistFlags.slice(0, 4).join(' / ')}` : '协议待命')
    : '协议已解锁 · 进入战斗后可注入指令';
}

// ---- 战斗 UI ----
function renderCommands() {
  const box = $('#command-list');
  box.innerHTML = ACTS.map((a, i) => `<button class="cmd-btn ${i === engine.commandSel ? 'selected' : ''}" data-act="${a.id}">
    ${a.icon} ${a.name}<small>${a.en}</small>
  </button>`).join('');
  $$('.cmd-btn').forEach(b => b.addEventListener('click', () => {
    if (!engine || engine.state !== 'command') return;
    engine.commandSel = ACTS.findIndex(a => a.id === b.dataset.act);
    engine.confirmCommand();
    beep(620, 0.05, 'triangle');
  }));
}

function updateBattleUI(force = false) {
  if (!engine) return;
  const b = engine.boss, p = engine.player;
  $('#boss-name').textContent = b.name;
  $('#boss-portrait').textContent = b.portrait.join('\n');
  $('#boss-portrait').style.color = b.color;
  $('#boss-bar-fill').style.width = (Math.max(0, b.hp) / b.maxHp * 100).toFixed(1) + '%';
  $('#round-tag').textContent = `回合 ${engine.round}`;
  $('#diff-tag').textContent = engine.diff.icon + ' ' + engine.diff.name;
  $('#score-tag').textContent = '分数 ' + engine.scoreNow();
  $('#assist-tag').classList.toggle('hidden', !engine.assisted);
  $('#soul-tag').textContent = p.mode === 'red' ? '♥ 红心 · 自由移动' : '♡ 蓝心 · 重力跳跃';
  $('#hp-fill').style.width = (Math.max(0, p.hp) / p.maxHp * 100).toFixed(1) + '%';
  $('#hp-text').textContent = `${p.hp} / ${p.maxHp}`;
  $('#kr-text').classList.toggle('hidden', p.kr <= 0.05);
  $('#kr-text').textContent = '侵蚀 ' + p.kr.toFixed(1);

  const dlg = engine.dialogue;
  const inDlg = engine.state === 'dialogue' && dlg && !dlg.done;
  $('#dialogue-box').classList.toggle('hidden', !inDlg);
  const inCmd = engine.state === 'command' || engine.state === 'attack';
  $('#command-box').classList.toggle('hidden', !inCmd);
  if (inDlg) {
    const line = dlg.lines[dlg.idx] || '';
    $('#dialogue-speaker').textContent = '* ' + engine.boss.name;
    $('#dialogue-text').textContent = line.slice(0, Math.floor(dlg.charIdx));
  }
  if (inCmd && (force || $('#command-list').children.length !== ACTS.length)) renderCommands();
  // 观测者自动选命令：高亮 AI 选择 1.15 秒后确认，玩家可手动抢选
  const aiMode = observer.flags.autoCommand && engine.state === 'command';
  if (aiMode) {
    if (autoChoiceId !== engine.round || !autoChoiceTimer) {
      autoChoiceId = engine.round;
      autoChoiceTimer = 1.15;
    }
    const pick = observer.previewCommand(engine);
    const pi = ACTS.findIndex(a => a.id === pick);
    if (pi >= 0) engine.commandSel = pi;
    $$('.cmd-btn').forEach(b => {
      b.classList.toggle('ai-pick', b.dataset.act === pick);
      b.classList.toggle('selected', b.dataset.act === pick);
    });
    $('#command-title').textContent = '✦ AI 正在选择这一回合的做法';
    $('#auto-choice-badge').classList.remove('hidden');
  } else {
    $$('.cmd-btn.ai-pick').forEach(b => b.classList.remove('ai-pick'));
    if (engine.state === 'attack') {
      $$('.cmd-btn').forEach(b => {
        b.classList.toggle('selected', b.dataset.act === engine.act);
        b.disabled = true;
      });
      $('#command-title').textContent = engine.attack ? `◈ ${engine.attack.def.name} · ${engine.player.mode === 'blue' ? '蓝心按 ↑ / 空格跳跃' : '空格 / 点击反击 · G 格挡'}` : '躲避中';
      $('#command-hint').classList.add('hidden');
    } else {
      $$('.cmd-btn').forEach((b, i) => { b.disabled = false; b.classList.toggle('selected', i === engine.commandSel); });
      $('#command-title').textContent = '选择这一回合的做法';
      $('#command-hint').classList.remove('hidden');
    }
    $('#auto-choice-badge').classList.add('hidden');
  }
  $('#telemetry-panel').classList.toggle('hidden', !observer.flags.telemetry || !engine);
  if (observer.flags.telemetry) $('#telemetry-panel').textContent = observer.telemetryText(engine);
  $('#btn-counter').style.opacity = engine.act === 'counter' || observer.flags.infCounter ? '1' : '.55';
  $('#btn-guard').style.opacity = engine.player.guardCharges > 0 ? '1' : '.55';
}

function consumeEvents() {
  if (!engine) return;
  for (const ev of engine.drainEvents()) {
    switch (ev.type) {
      case 'hit':
        renderer.shake = 1; hitStreak++;
        beep(140, 0.14, 'sawtooth', 0.05);
        if (hitStreak >= 3) unlockObserver('hits');
        break;
      case 'guard': beep(740, 0.07, 'triangle'); break;
      case 'counter': beep(900, 0.045, 'square'); break;
      case 'bossHit': beep(1080, 0.08, 'triangle'); break;
      case 'attackStart': beep(340, 0.09, 'sawtooth', 0.025); break;
      case 'phase2': toast('♛ 对方认真起来了', 1800); beep(220, 0.2, 'sawtooth'); break;
      case 'bossChange': toast('◈ ' + ev.boss.name + ' 入场', 2200); break;
      case 'victory': finishRun(true); break;
      case 'defeat': finishRun(false); break;
    }
  }
}

function finishRun(win) {
  const score = engine.scoreNow();
  if (!engine.assisted) {
    save.best[difficulty] = Math.max(save.best[difficulty] || 0, score);
    if (win) {
      if (!save.clears.includes(difficulty)) save.clears.push(difficulty);
      if (difficulty === 'easy') grantAch('clearEasy');
      if (difficulty === 'judgement') grantAch('clearJudge');
    }
    if (engine.stats.perfectRounds >= 1) grantAch('perfectRound');
    if (engine.round >= 1) grantAch('firstDodge');
    if (engine.stats.counterHits >= 10) grantAch('counter10');
    if (engine.stats.guards >= 5) grantAch('guard5');
    if (engine.endless && engine.round >= 10) grantAch('endless10');
    persist();
  }
  const s = engine.stats;
  $('#result-icon').textContent = win ? '♥' : '✕';
  $('#result-icon').style.color = win ? 'var(--mint)' : 'var(--red)';
  $('#result-title').textContent = win ? '审判通过' : '心形碎裂';
  $('#result-sub').textContent = win
    ? '* 你接住了所有投来的星。这一局，是你赢了。'
    : (engine.act === 'yield' ? '* 你放下了心形。没关系，下一局还能再来。'
      : '* 球碰到了心。回响还在，再试一次吧。');
  $('#result-stats').innerHTML = [
    ['难度', engine.diff.icon + ' ' + engine.diff.name],
    ['坚持回合', engine.round],
    ['最终分数', engine.assisted ? score + '（辅助局不计入排行）' : score],
    ['完美回合', s.perfectRounds],
    ['反击命中', s.counterHits],
    ['手动格挡', s.guards],
    ['承受命中', s.hits],
  ].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('');
  $('#result-ach').textContent = engine.assisted ? '◈ 本局启用了辅助能力，未写入成就与最高分。' : '';
  go('result');
  beep(win ? 880 : 180, 0.24, win ? 'triangle' : 'sawtooth', 0.04);
}

// ---- 输入 ----
function inputVector() {
  let x = 0, y = 0, jump = false;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) { y -= 1; jump = true; }
  if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
  if (touchVec.active) { x = touchVec.x; y = touchVec.y; if (touchVec.jump) jump = true; }
  return { x, y, jump };
}

window.addEventListener('keydown', e => {
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  // 标题暗号
  if (currentScreen === 'title' && !observer.unlocked) {
    if (e.code === CODE[codePos]) {
      codePos++;
      if (codePos >= CODE.length) { codePos = 0; unlockObserver('konami'); }
    } else codePos = e.code === CODE[0] ? 1 : 0;
  }
  if (e.code === 'Backquote' && currentScreen === 'battle') {
    if (observer.unlocked) toggleObserverPanel();
    else if (hitStreak >= 3) unlockObserver('tilde');
    return;
  }
  if (e.code === 'Escape') {
    if (observerPanelOpen) toggleObserverPanel(false);
    else if (currentScreen === 'battle') go('title');
    return;
  }
  if (observerPanelOpen) return;
  keys.add(e.code);
  if (!engine || currentScreen !== 'battle') return;

  if (engine.state === 'dialogue') {
    if (e.code === 'Space' || e.code === 'Enter') { engine.skipDialogue(); beep(500, 0.03); }
  } else if (engine.state === 'command') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') engine.moveCommand(-1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') engine.moveCommand(1);
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') engine.moveCommand(-1);
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') engine.moveCommand(1);
    else if (e.code === 'Enter' || e.code === 'Space') {
      autoChoiceTimer = 0;
      engine.confirmCommand();
      beep(620, 0.05, 'triangle');
    } else if (/^Digit[1-4]$/.test(e.code)) {
      autoChoiceTimer = 0;
      engine.commandSel = Number(e.code.slice(5)) - 1;
      engine.confirmCommand();
      beep(620, 0.05, 'triangle');
    }
  } else if (engine.state === 'attack') {
    if (e.code === 'KeyG' || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK') engine.triggerGuard();
    if (e.code === 'KeyJ' || (e.code === 'Space' && engine.player.mode === 'red')) engine.triggerCounter();
  }
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// 触屏直接拖动心形
const canvas = $('#arena-canvas');
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * ARENA_W, y: (e.clientY - r.top) / r.height * ARENA_H };
}
canvas.addEventListener('pointerdown', e => {
  if (!engine || currentScreen !== 'battle') return;
  canvas.setPointerCapture(e.pointerId);
  const pt = canvasPos(e);
  if (engine.state === 'dialogue') { engine.skipDialogue(); return; }
  if (engine.state === 'attack') {
    touchVec.active = true;
    touchVec.x = pt.x - engine.player.x;
    touchVec.y = pt.y - engine.player.y;
    const l = Math.hypot(touchVec.x, touchVec.y) || 1;
    touchVec.x /= l; touchVec.y /= l;
    touchVec.jump = engine.player.mode === 'blue' && (pt.y < engine.player.y - 12);
    if (engine.act === 'counter' || observer.flags.infCounter) engine.triggerCounter();
  }
});
canvas.addEventListener('pointermove', e => {
  if (!touchVec.active || !engine) return;
  const pt = canvasPos(e);
  touchVec.x = pt.x - engine.player.x;
  touchVec.y = pt.y - engine.player.y;
  const l = Math.hypot(touchVec.x, touchVec.y) || 1;
  touchVec.x /= l; touchVec.y /= l;
  touchVec.jump = engine.player.mode === 'blue' && (pt.y < engine.player.y - 12);
});
const endTouch = () => { touchVec = { x: 0, y: 0, active: false, jump: false }; };
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);

$$('.dpad-btn').forEach(b => {
  const dir = b.dataset.dir;
  const set = on => e => {
    e.preventDefault();
    const code = dir === 'up' ? 'ArrowUp' : dir === 'down' ? 'ArrowDown' : dir === 'left' ? 'ArrowLeft' : 'ArrowRight';
    on ? keys.add(code) : keys.delete(code);
  };
  b.addEventListener('pointerdown', set(true));
  b.addEventListener('pointerup', set(false));
  b.addEventListener('pointercancel', set(false));
  b.addEventListener('pointerleave', set(false));
});
$('#btn-counter').addEventListener('click', () => { if (engine) engine.triggerCounter(); });
$('#btn-guard').addEventListener('click', () => { if (engine) engine.triggerGuard(); });
$('#btn-skip').addEventListener('click', () => {
  if (!engine) return;
  if (engine.state === 'dialogue') engine.skipDialogue();
  else if (engine.state === 'attack' && engine.player.mode === 'blue') keys.add('ArrowUp');
});
$('#btn-skip').addEventListener('pointerup', () => keys.delete('ArrowUp'));
$('#dialogue-box').addEventListener('click', () => { if (engine && engine.state === 'dialogue') engine.skipDialogue(); });

// ---- 按钮与面板 ----
$$('.diff-btn').forEach(b => b.addEventListener('click', () => { setDifficulty(b.dataset.diff); beep(560, 0.04); }));
$('#btn-start').addEventListener('click', () => startRun());
$('#btn-endless').addEventListener('click', () => startRun({ endless: true }));
$('#btn-battle-back').addEventListener('click', () => go('title'));
$('#btn-retry').addEventListener('click', () => startRun({ endless: engine?.endless }));
$('#btn-result-title').addEventListener('click', () => go('title'));
$('#btn-observer').addEventListener('click', () => toggleObserverPanel());
$('#btn-observer-close').addEventListener('click', () => toggleObserverPanel(false));
$('#btn-observer-disable').addEventListener('click', () => {
  observer.disable();
  refreshObserverPanel();
  toast('协议已关闭');
});
$$('.obs-toggle, .obs-hero').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.obs;
  observer.setFlag(k, !observer.flags[k]);
  if (k === 'autoPilot' && observer.flags.autoPilot) {
    observer.flags.autoDialogue = true;
    observer.flags.autoCommand = true;
  }
  observer.syncEngine(engine, 0);
  refreshObserverPanel();
  toast(`${b.querySelector('strong')?.textContent || b.textContent.trim()}：${observer.flags[k] ? '开启' : '关闭'}`);
}));
$$('.obs-preset').forEach(b => b.addEventListener('click', () => {
  const msg = observer.applyPreset(b.dataset.preset);
  observer.syncEngine(engine, 0);
  refreshObserverPanel();
  toast(msg);
}));
$$('.obs-pills').forEach(g => g.querySelectorAll('button').forEach(b => {
  b.addEventListener('click', () => {
    const key = g.dataset.obsGroup;
    observer.setFlag(key, key === 'aiProfile' ? b.dataset.val : Number(b.dataset.val));
    refreshObserverPanel();
  });
}));
$$('.obs-action').forEach(b => b.addEventListener('click', () => {
  toast(observer.cheatAction(engine, b.dataset.action));
  refreshObserverPanel();
}));

// 标题彩蛋：连点标题 7 次 / 长按页脚
$('.game-title').addEventListener('click', () => {
  const now = Date.now();
  titleTaps = now - lastTap < 900 ? titleTaps + 1 : 1;
  lastTap = now;
  if (titleTaps >= 7) { titleTaps = 0; unlockObserver('taps'); }
});
let footTimer = null;
$('#title-footer').addEventListener('pointerdown', () => {
  footTimer = setTimeout(() => unlockObserver('longpress'), 2200);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
  $('#title-footer').addEventListener(ev, () => clearTimeout(footTimer)));

// ---- 主循环 ----
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (engine && currentScreen === 'battle' && !paused) {
    acc += dt;
    let steps = 0;
    while (acc >= 1 / 60 && steps < 4) {
      stepOnce(1 / 60);
      acc -= 1 / 60;
      steps++;
    }
    renderer.render(engine, observer, dt);
    updateBattleUI();
    consumeEvents();
  }
  requestAnimationFrame(frame);
}

function stepOnce(dt) {
  if (!engine || engine.state === 'victory' || engine.state === 'defeat') return;
  observer.syncEngine(engine, dt);
  // 命令界面：高亮 AI 选择后倒计时自动确认；期间允许玩家抢选
  if (observer.flags.autoCommand && engine.state === 'command') {
    if (autoChoiceTimer > 0) {
      autoChoiceTimer -= dt;
      if (autoChoiceTimer <= 0) {
        observer.autoCommand(engine);
        beep(620, 0.04, 'triangle');
      }
    }
    return; // 冻结战斗，等命令确认
  }
  const auto = observer.flags.autoPilot ? observer.autoInput(engine, dt) : null;
  const inp = auto || inputVector();
  engine.step(dt, inp);
}

requestAnimationFrame(frame);
renderTitle();
window.addEventListener('resize', () => renderer.resize());

// 测试与自动化接口
window.EchoDodge = {
  VERSION,
  get engine() { return engine; },
  get observer() { return observer; },
  get save() { return save; },
  get screen() { return currentScreen; },
  startRun,
  go,
  setDifficulty,
  unlockObserver,
  toggleObserverPanel,
  refreshObserverPanel,
  consumeEvents,
  stepManual(seconds, input = { x: 0, y: 0 }) {
    if (!engine) return;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (engine.state === 'victory' || engine.state === 'defeat') break;
      observer.syncEngine(engine, 1 / 60);
      if (engine.state === 'dialogue') { engine.stepDialogue(1 / 60); if (engine.dialogue?.done) engine._afterDialogue(); continue; }
      if (engine.state === 'command') {
        if (observer.flags.autoCommand) observer.autoCommand(engine);
        else engine.chooseAct('endure');
        continue;
      }
      const auto = observer.flags.autoPilot ? observer.autoInput(engine, 1 / 60) : null;
      engine.step(1 / 60, auto || input);
    }
    consumeEvents();
    updateBattleUI();
  },
};
