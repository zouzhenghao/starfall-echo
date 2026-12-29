// 回响审判 · 躲避球 2.0 —— 无剧情连续模式入口、输入、HUD 与隐藏协议
import { VERSION, DIFFICULTIES, DIFFICULTY_MAP, HEART_MODES, ACHIEVEMENTS, SKILLS, TRIALS } from './data.js';
import { DodgeEngine } from './engine.js';
import { ObserverProtocol } from './cheats.js';
import { Renderer } from './render.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const SAVE_KEY = 'starfall-dodgeball-save-v2';
const ARENA_W = 360, ARENA_H = 216;
const CODE = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','KeyB','KeyA'];

function loadSave() {
  try {
    const o = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    return { best: o.best || {}, bestTime: o.bestTime || {}, ach: o.ach || [], observer: !!o.observer, runs: o.runs || 0 };
  } catch { return { best: {}, bestTime: {}, ach: [], observer: false, runs: 0 }; }
}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} }

let save = loadSave();
let difficulty = 'normal';
let engine = null;
let paused = false;
let currentScreen = 'title';
let observerPanelOpen = false;
let observer = new ObserverProtocol();
observer.loadCustom();
let renderer = new Renderer($('#arena-canvas'));
const keys = new Set();
let touchVec = { x: 0, y: 0, active: false, jump: false };
let codePos = 0, titleTaps = 0, lastTap = 0, hitStreak = 0, toastTimer = 0;
// 观赏/极限模式只在本会话显式点击后激活，刷新页面不会自动替玩家接管操作
let spectacleArmed = false;
let soundOn = true;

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
  } catch {}
}

function toast(msg, ms = 2000) {
  const el = $('#toast');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

function go(name) {
  currentScreen = name;
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  if (name !== 'battle') { observerPanelOpen = false; $('#overlay-observer').classList.add('hidden'); }
  if (name === 'title') renderTitle();
  paused = false;
}

function grantAch(id) {
  if (save.ach.includes(id)) return;
  const a = ACHIEVEMENTS.find(x => x.id === id);
  if (!a) return;
  save.ach.push(a.id); persist();
  toast(`${a.icon} 成就解锁：${a.name}`, 2400);
  beep(880, 0.08, 'triangle');
}

function renderTitle() {
  $('#diff-list').innerHTML = DIFFICULTIES.map(d => `<button class="diff-btn ${d.id === difficulty ? 'active' : ''}" data-diff="${d.id}">
    <strong>${d.icon} ${d.name}</strong><small>${d.en}</small>
  </button>`).join('');
  $('#diff-desc').textContent = DIFFICULTY_MAP[difficulty].desc;
  $('#title-records').innerHTML =
    `<span>最高分 <b>${save.best[difficulty] || 0}</b></span>` +
    `<span>最长 <b>${Math.floor(save.bestTime[difficulty] || 0)}s</b></span>` +
    `<span>成就 <b>${save.ach.length}/${ACHIEVEMENTS.length}</b></span>` +
    (save.observer ? '<span>◈ <b>协议已解锁</b></span>' : '');
  $('#btn-observer').classList.toggle('hidden', !observer.unlocked);
}
function setDifficulty(id) {
  if (!DIFFICULTY_MAP[id]) return;
  difficulty = id; renderTitle();
}

function startRun({ diff = null, seed = null } = {}) {
  observer = new ObserverProtocol();
  observer.unlocked = save.observer;
  const custom = observer.loadCustom();
  if (!custom && spectacleArmed) observer.applyPreset('spectacle');
  difficulty = diff || difficulty;
  const challenge = (observer.flags.saturation || observer.flags.dropRate < 1) ? {
    dropRate: observer.flags.dropRate,
    saturation: observer.flags.saturation,
    corridorWidth: observer.flags.corridorWidth,
  } : null;
  engine = new DodgeEngine({ difficulty, seed, observer, challenge });
  observer.syncEngine(engine, 0);
  renderer.shake = 0;
  paused = false; hitStreak = 0;
  save.runs++; persist();
  go('battle');
  updateBattleUI();
  beep(520, 0.08, 'triangle');
}

function unlockObserver() {
  if (observer.unlocked) return;
  observer.unlock(); save.observer = true; persist();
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
  paused = willOpen;
  if (willOpen) refreshObserverPanel();
}

function refreshObserverPanel() {
  $$('.obs-toggle').forEach(b => {
    const on = !!observer.flags[b.dataset.obs];
    b.classList.toggle('on', on);
    b.querySelector('em').textContent = on ? 'ON' : 'OFF';
  });
  const hero = $('#obs-main-auto'), on = !!observer.flags.autoPilot;
  hero.classList.toggle('on', on);
  hero.querySelector('em').textContent = on ? 'ON' : 'OFF';
  $$('.obs-pills').forEach(g => {
    const key = g.dataset.obsGroup;
    g.querySelectorAll('button').forEach(b => {
      const v = key === 'saturation' ? b.dataset.val === '1' : (key === 'aiProfile' ? b.dataset.val : Number(b.dataset.val));
      b.classList.toggle('active', v === observer.flags[key]);
    });
  });
  $$('.obs-preset').forEach(b => b.classList.remove('active'));
  $$('.obs-custom').forEach(b => b.classList.remove('active'));
  $('#btn-obs-spectacle').classList.toggle('on',
    observer.flags.autoPilot && observer.flags.pathViz && observer.flags.showDecision && !observer.flags.god);
  $('#btn-obs-limit')?.classList.toggle('on', observer.flags.saturation && observer.flags.dropRate === 0);
  $('#observer-status').textContent = engine
    ? (engine.assisted ? `辅助局：${engine.assistFlags.slice(0, 4).join(' / ')}` : '协议待命')
    : '协议已解锁 · 进入战斗后可注入指令';
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function updateBattleUI() {
  if (!engine) return;
  const p = engine.player, hm = HEART_MODES[p.mode] || HEART_MODES.red;
  $('#time-tag').textContent = fmtTime(engine.time);
  $('#phase-tag').textContent = '阶段 ' + engine.phase;
  $('#diff-tag').textContent = engine.diff.icon + ' ' + engine.diff.name;
  $('#attack-name').textContent = engine.attack ? engine.attack.def.name : '准备接球';
  $('#score-tag').textContent = '分数 ' + engine.scoreNow;
  $('#combo-tag').textContent = `连击 ×${engine.comboMult.toFixed(2)}`;
  const tr = engine.trial;
  const trialEl = $('#trial-tag');
  trialEl.textContent = engine.trialDone
    ? `❖ ${tr.icon} ${tr.name} 达成`
    : `❖ ${tr.icon} ${tr.name} ${engine.trialProgress}/${tr.goal}`;
  trialEl.classList.toggle('done', engine.trialDone);
  trialEl.title = `${tr.desc} · 奖励：${tr.reward.shield ? `护盾 +${tr.reward.shield} ` : ''}${tr.reward.heal ? `回血 +${tr.reward.heal} ` : ''}星尘 +${tr.reward.dust}`;
  $('#soul-tag').textContent = `${hm.icon} ${hm.name}`;
  $('#soul-tag').style.color = hm.color;
  $('#assist-tag').classList.toggle('hidden', !engine.assisted);
  $('#hp-fill').style.width = (Math.max(0, p.hp) / p.maxHp * 100).toFixed(1) + '%';
  $('#hp-text').textContent = `${p.hp} / ${p.maxHp}`;
  $('#kr-text').classList.toggle('hidden', p.kr <= 0.05);
  $('#kr-text').textContent = '侵蚀 ' + p.kr.toFixed(1);
  $('#shield-text').classList.toggle('hidden', p.guardCharges <= 0);
  $('#shield-text').textContent = '◈ ' + p.guardCharges;

  const boost = observer.flags.dodgeBoost ? 0.5 : 1;
  const dashPct = p.dashCd <= 0 ? 100 : Math.max(0, 100 - p.dashCd / (SKILLS.dash.cd * engine.diff.skillCd * boost) * 100);
  const burstPct = p.burstCd <= 0 ? 100 : Math.max(0, 100 - p.burstCd / (SKILLS.burst.cd * engine.diff.skillCd * boost) * 100);
  $('#dash-bar').style.width = dashPct + '%';
  $('#burst-bar').style.width = burstPct + '%';
  $('#dash-cd').textContent = p.dashCd <= 0 ? '就绪' : p.dashCd.toFixed(1) + 's';
  $('#burst-cd').textContent = p.burstCd <= 0 ? '就绪' : p.burstCd.toFixed(1) + 's';
  $('#dash-cd').classList.toggle('cooling', p.dashCd > 0);
  $('#burst-cd').classList.toggle('cooling', p.burstCd > 0);
  $('#guard-cd').textContent = String(p.guardCharges);

  $('#telemetry-panel').classList.toggle('hidden', !observer.flags.telemetry);
  if (observer.flags.telemetry) $('#telemetry-panel').textContent = observer.telemetryText(engine);
  const dec = $('#ai-decision'), rp = observer.replay;
  const showDec = observer.flags.showDecision && engine.state === 'playing' && !rp.active;
  dec.classList.toggle('hidden', !showDec);
  if (showDec) dec.textContent = observer.decisionText();
  const sr = $('#slow-replay');
  sr.classList.toggle('hidden', !rp.active);
  if (rp.active) {
    $('#sr-title').textContent = rp.title;
    $('#sr-why').textContent = rp.why;
    $('#sr-how').textContent = rp.how;
    const b = $('#slow-replay .sr-head b');
    if (b) b.textContent = observer.replayTimeScale + '×';
  }
}

function consumeEvents() {
  if (!engine) return;
  for (const ev of engine.drainEvents()) {
    switch (ev.type) {
      case 'hit': renderer.shake = 1; hitStreak++; beep(140, 0.14, 'sawtooth', 0.05);
        if (hitStreak >= 3) unlockObserver(); break;
      case 'dash': beep(760, 0.05, 'triangle'); break;
      case 'burst': beep(980, 0.12, 'triangle'); renderer.shake = 0.35; break;
      case 'guard': beep(740, 0.07, 'triangle'); break;
      case 'pickup': beep(ev.kind === 'star' ? 1120 : 640, 0.04, 'triangle'); break;
      case 'portal': beep(420, 0.12, 'sine'); break;
      case 'phase': toast(`♛ 阶段 ${ev.phase} · 试炼：${ev.trial?.icon || '❖'} ${ev.trial?.name || ''}`, 2000); beep(220, 0.2, 'sawtooth'); updateBattleUI(); break;
      case 'trial':
        toast(`❖ 试炼达成：${ev.trial.name} · ${ev.reward.dust ? '星尘+' + ev.reward.dust : ''}${ev.reward.shield ? ' 护盾+' + ev.reward.shield : ''}${ev.reward.heal ? ' 回血+' + ev.reward.heal : ''}`, 2000);
        beep(1040, 0.09, 'triangle'); updateBattleUI(); break;
      case 'revive': toast(`♥ 相位复活 · 剩余 ${ev.left} 次`, 1800); beep(880, 0.12, 'triangle'); break;
      case 'defeat': finishRun(); break;
    }
  }
}

function battleRank(sec, hits, trials) {
  const pts = Math.min(60, sec / 3) + Math.max(0, 40 - hits * 9) + Math.min(20, trials * 5);
  return pts >= 85 ? 'S' : pts >= 65 ? 'A' : pts >= 42 ? 'B' : 'C';
}

function finishRun() {
  const score = engine.scoreNow, sec = engine.time, s = engine.stats;
  if (!engine.assisted) {
    save.best[difficulty] = Math.max(save.best[difficulty] || 0, score);
    save.bestTime[difficulty] = Math.max(save.bestTime[difficulty] || 0, sec);
    if (sec >= 60) grantAch('survive60');
    if (sec >= 180) grantAch('survive180');
    if (engine.combo >= 5) grantAch('combo10');
    if (s.perfectTime >= 30) grantAch('perfect30');
    if (s.dashes >= 50) grantAch('dash50');
    if (s.bursts >= 20) grantAch('burst20');
    if (difficulty === 'judgement' && sec >= 60) grantAch('judge60');
    if (difficulty === 'singularity' && sec >= 60) grantAch('aiOnly60');
    if (engine.seenHearts.size >= 3) grantAch('hearts3');
    if (s.stars >= 50) grantAch('pickup50');
    if (s.trials >= 3) grantAch('trial3');
    persist();
  }
  const rank = battleRank(sec, s.hits, s.trials);
  const rankEl = $('#result-rank');
  rankEl.textContent = `评级 ${rank} · ${({ S: '完美回响', A: '坚守不坠', B: '星尘行者', C: '残响未绝' })[rank]}`;
  rankEl.className = `result-rank rank-${rank}`;
  $('#result-icon').textContent = '✕';
  $('#result-title').textContent = '心形碎裂';
  $('#result-sub').textContent = `* 撑了 ${fmtTime(sec)}，接住了 ${s.stars} 颗星尘。下一局更远。`;
  $('#result-stats').innerHTML = [
    ['难度', engine.diff.icon + ' ' + engine.diff.name],
    ['存活时间', fmtTime(sec)],
    ['最终分数', engine.assisted ? score + '（辅助局不计入排行）' : score],
    ['最高阶段', '阶段 ' + engine.phase],
    ['冲刺 / 爆发', `${s.dashes} / ${s.bursts}`],
    ['承受命中', s.hits],
    ['星尘拾取', s.stars],
    ['完成试炼', `${s.trials || 0} / ${TRIALS.length}`],
  ].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('');
  $('#result-ach').textContent = engine.assisted ? '◈ 本局启用了辅助能力，未写入成就与最高分。' : '';
  go('result');
  beep(180, 0.24, 'sawtooth', 0.04);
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
const readInput = () => {
  const v = inputVector();
  return engine.player.mode === 'blue' ? { x: v.x, y: 0, jump: v.jump } : v;
};

window.addEventListener('keydown', e => {
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (currentScreen === 'title' && !observer.unlocked) {
    if (e.code === CODE[codePos]) { codePos++; if (codePos >= CODE.length) { codePos = 0; unlockObserver(); } }
    else codePos = e.code === CODE[0] ? 1 : 0;
  }
  if (e.code === 'Backquote' && currentScreen === 'battle') {
    if (observer.unlocked) toggleObserverPanel();
    else if (hitStreak >= 3) unlockObserver();
    return;
  }
  if (e.code === 'Escape') {
    if (observerPanelOpen) toggleObserverPanel(false);
    else if (currentScreen === 'battle') go('title');
    return;
  }
  if (observerPanelOpen) return;
  keys.add(e.code);
  if (!engine || currentScreen !== 'battle' || engine.state !== 'playing') return;
  if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') engine.dash(readInput());
  else if (e.code === 'KeyJ' || e.code === 'Enter') engine.burst();
  else if (e.code === 'KeyG' || e.code === 'KeyK') engine.triggerGuard();
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const canvas = $('#arena-canvas');
const canvasPos = e => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * ARENA_W, y: (e.clientY - r.top) / r.height * ARENA_H };
};
canvas.addEventListener('pointerdown', e => {
  if (!engine || currentScreen !== 'battle' || engine.state !== 'playing') return;
  canvas.setPointerCapture(e.pointerId);
  const pt = canvasPos(e);
  touchVec.active = true;
  touchVec.x = pt.x - engine.player.x; touchVec.y = pt.y - engine.player.y;
  const l = Math.hypot(touchVec.x, touchVec.y) || 1;
  touchVec.x /= l; touchVec.y /= l;
  touchVec.jump = engine.player.mode === 'blue' && pt.y < engine.player.y - 12;
});
canvas.addEventListener('pointermove', e => {
  if (!touchVec.active || !engine) return;
  const pt = canvasPos(e);
  touchVec.x = pt.x - engine.player.x; touchVec.y = pt.y - engine.player.y;
  const l = Math.hypot(touchVec.x, touchVec.y) || 1;
  touchVec.x /= l; touchVec.y /= l;
  touchVec.jump = engine.player.mode === 'blue' && pt.y < engine.player.y - 12;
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
$('#btn-dash').addEventListener('click', () => engine?.dash(readInput()));
$('#btn-burst').addEventListener('click', () => engine?.burst());
$('#btn-guard').addEventListener('click', () => engine?.triggerGuard());
$('#btn-touch-dash').addEventListener('click', () => engine?.dash(readInput()));
$('#btn-touch-burst').addEventListener('click', () => engine?.burst());
$('#btn-touch-guard').addEventListener('click', () => engine?.triggerGuard());

$('#diff-list').addEventListener('click', e => {
  const btn = e.target.closest('.diff-btn');
  if (!btn) return;
  setDifficulty(btn.dataset.diff);
  beep(560, 0.04);
});
$('#btn-start').addEventListener('click', () => startRun());
$('#btn-battle-back').addEventListener('click', () => go('title'));
$('#btn-retry').addEventListener('click', () => startRun());
$('#btn-result-title').addEventListener('click', () => go('title'));
$('#btn-observer').addEventListener('click', () => toggleObserverPanel());
$('#btn-obs-spectacle').addEventListener('click', () => {
  const msg = observer.applyPreset('spectacle');
  spectacleArmed = true;
  const already = engine && engine.diff.id === 'singularity';
  if (!already) setDifficulty('singularity');
  observer.syncEngine(engine, 0);
  toggleObserverPanel(false);
  toast('◉ ' + msg + (already ? ' · 正在观赏' : ' · 下一局进入极度困难'), 3000);
  refreshObserverPanel();
});
$('#btn-obs-limit').addEventListener('click', () => {
  const msg = observer.applyCustomMode('limit');
  spectacleArmed = true;
  const already = engine && engine.diff.id === 'singularity';
  if (!already) setDifficulty('singularity');
  observer.syncEngine(engine, 0);
  toggleObserverPanel(false);
  toast('◎ ' + msg + (already ? ' · 正在演算' : ' · 下一局进入极度困难'), 3400);
  refreshObserverPanel();
});
$('#btn-observer-close').addEventListener('click', () => toggleObserverPanel(false));
$('#btn-observer-disable').addEventListener('click', () => {
  observer.disable(); spectacleArmed = false; refreshObserverPanel(); toast('协议已关闭');
});
$$('.obs-toggle, .obs-hero').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.obs;
  observer.setFlag(k, !observer.flags[k]);
  if (['saturation', 'corridorWidth', 'pathViz', 'safeViz', 'showDecision', 'autoReplay'].includes(k)) observer.setCustomFlag(k, observer.flags[k]);
  if (k === 'autoPilot' && observer.flags.autoPilot) {
    observer.flags.autoSkill = true;
  }
  observer.syncEngine(engine, 0);
  refreshObserverPanel();
  toast(`${b.querySelector('strong')?.textContent || b.textContent.trim()}：${observer.flags[k] ? '开启' : '关闭'}`);
}));
$$('.obs-preset').forEach(b => b.addEventListener('click', () => {
  const msg = observer.applyPreset(b.dataset.preset);
  if (b.dataset.preset === 'reset') {
    spectacleArmed = false;
    try { localStorage.removeItem('echo_dodge_custom_v1'); } catch { /* ignore */ }
  }
  observer.syncEngine(engine, 0); refreshObserverPanel(); toast(msg);
}));
$$('.obs-custom').forEach(b => b.addEventListener('click', () => {
  const msg = observer.applyCustomMode(b.dataset.custom);
  observer.syncEngine(engine, 0); refreshObserverPanel(); toast('◎ ' + msg + ' · 下一局生效');
}));
$$('.obs-pills').forEach(g => g.querySelectorAll('button').forEach(b => {
  b.addEventListener('click', () => {
    const key = g.dataset.obsGroup;
    const val = key === 'saturation' ? b.dataset.val === '1' : (key === 'aiProfile' ? b.dataset.val : Number(b.dataset.val));
    observer.setFlag(key, val);
    if (['replayScale', 'replayDur', 'computePasses', 'dropRate', 'corridorWidth', 'saturation'].includes(key)) observer.setCustomFlag(key, val);
    refreshObserverPanel();
  });
}));
$$('.obs-action').forEach(b => b.addEventListener('click', () => {
  toast(observer.cheatAction(engine, b.dataset.action)); refreshObserverPanel();
}));

$('.game-title').addEventListener('click', () => {
  const now = Date.now();
  titleTaps = now - lastTap < 900 ? titleTaps + 1 : 1; lastTap = now;
  if (titleTaps >= 7) { titleTaps = 0; unlockObserver(); }
});
let footTimer = null;
$('#title-footer').addEventListener('pointerdown', () => { footTimer = setTimeout(() => unlockObserver(), 2200); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
  $('#title-footer').addEventListener(ev, () => clearTimeout(footTimer)));

let last = performance.now(), acc = 0, lastUi = 0;
function frame(now) {
  // 先注册下一帧：任何单帧异常都不得终止整个循环，否则表现为「键能按但画面彻底不动」
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  try {
    observer.tickReplay(dt);
    if (engine && currentScreen === 'battle' && !paused) {
      acc = Math.min(acc + dt * observer.replayTimeScale, 1 / 60 * 5);
      let steps = 0;
      while (acc >= 1 / 60 && steps < 4) {
        if (engine.state === 'playing') {
          observer.syncEngine(engine, 1 / 60);
          const auto = observer.flags.autoPilot ? observer.autoInput(engine, 1 / 60) : null;
          engine.step(1 / 60, auto || readInput());
        }
        acc -= 1 / 60; steps++;
      }
      renderer.render(engine, observer, dt);
      if (now - lastUi >= 60) { lastUi = now; updateBattleUI(); }
      consumeEvents();
      // 兜底：即便 defeat 事件被丢弃，也必须进入结算而不是停在最后一帧
      if (engine.state === 'defeat' && currentScreen === 'battle') finishRun();
    }
  } catch (err) {
    console.error('[回响审判] 帧循环已安全恢复：', err);
    acc = 0;
    if (engine && engine.state === 'defeat' && currentScreen === 'battle') finishRun();
  }
}
requestAnimationFrame(frame);
renderTitle();
window.addEventListener('resize', () => renderer.resize());

window.EchoDodge = {
  VERSION,
  get engine() { return engine; },
  get observer() { return observer; },
  get save() { return save; },
  get screen() { return currentScreen; },
  startRun, go, setDifficulty, unlockObserver, toggleObserverPanel, refreshObserverPanel, consumeEvents,
  stepManual(seconds, input = { x: 0, y: 0 }) {
    if (!engine) return;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      if (engine.state !== 'playing') break;
      observer.syncEngine(engine, 1 / 60);
      const auto = observer.flags.autoPilot ? observer.autoInput(engine, 1 / 60) : input;
      engine.step(1 / 60, auto);
    }
    consumeEvents();
    updateBattleUI();
  },
};
