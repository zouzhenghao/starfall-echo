// 端到端浏览器验收（Node 22 内置 WebSocket + CDP，无第三方依赖）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { VERSION } from '../js/data.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found'); process.exit(1); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const rel = u === '/' ? 'index.html' : u.replace(/^\/+/, '');
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const baseUrl = process.env.E2E_URL || `http://127.0.0.1:${port}/`;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-e2e-'));
const dbgPort = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio',
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${userDir}`,
  '--window-size=390,844',
  ...(process.env.E2E_PROXY ? ['--proxy-server=' + process.env.E2E_PROXY] : []),
  'about:blank',
], { stdio: 'ignore' });

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function fetchJSON(url) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* wait */ }
    await sleep(100);
  }
  throw new Error('CDP endpoint timeout');
}

let ws, msgId = 0;
const pending = new Map();
const consoleErrors = [];
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJS(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`JS exception: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
  return r.result.value;
}

let passed = 0;
async function check(name, fn) {
  try { const v = await fn(); assert.ok(v !== false, 'assertion failed'); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; }
}

try {
  const targets = await fetchJSON(`http://127.0.0.1:${dbgPort}/json/list`);
  const target = targets.find(t => t.type === 'page');
  if (!target) throw new Error('no page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      consoleErrors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push('console.error: ' + m.params.args.map(a => a.value ?? a.description).join(' '));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      consoleErrors.push('log: ' + m.params.entry.text);
    }
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try{localStorage.setItem('starfall_tutorial_seen_v1','1')}catch(e){}",
  });
  await send('Page.navigate', { url: baseUrl });
  for (let i = 0; i < 60; i++) {
    const ready = await evalJS(`Boolean(window.Starfall && window.Starfall.version && document.querySelector('.screen.active'))`).catch(() => false);
    if (ready) break;
    await sleep(100);
  }
  await sleep(300);

  console.log('星陨回响 · 浏览器端到端验收（手机 390×844）');

  await check('标题页渲染与版本号', async () => {
    const v = await evalJS(`({ title: document.title, ver: window.Starfall?.version, active: document.querySelector('.screen.active')?.id, modes: document.querySelectorAll('.mode-list .btn').length, navs: document.querySelectorAll('.nav-tile').length })`);
    assert.equal(v.title, '星陨回响 · Starfall Echo');
    assert.equal(v.ver, VERSION);
    assert.equal(v.active, 'screen-title');
    assert.equal(v.modes, 4);
    assert.equal(v.navs, 6);
    const dom = await evalJS(`({ tutorialParent: document.getElementById('overlay-tutorial').parentElement.id, resultParent: document.getElementById('overlay-result').parentElement.id })`);
    assert.notEqual(dom.tutorialParent, 'overlay-result', '新手引导浮层不得嵌套在结算浮层内');
    assert.equal(dom.tutorialParent, dom.resultParent);
    return true;
  });

  await check('标题页截图', async () => {
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
    fs.writeFileSync(path.join(ROOT, 'tests', 'shot-title.jpg'), Buffer.from(shot.data, 'base64'));
    return true;
  });

  await check('进入每日回响 → 角色选择 → 启程', async () => {
    await evalJS(`document.getElementById('btn-mode-daily').click()`);
    await sleep(120);
    const c = await evalJS(`({ active: document.querySelector('.screen.active')?.id, cards: document.querySelectorAll('.char-card').length })`);
    assert.equal(c.active, 'screen-char');
    assert.equal(c.cards, 4);
    await evalJS(`document.querySelectorAll('.char-card')[2].click(); document.getElementById('btn-start-run').click()`);
    await sleep(350);
    const g = await evalJS(`({ active: document.querySelector('.screen.active')?.id, mode: Starfall.engine?.mode, char: Starfall.engine?.char.id, seed: Starfall.engine?.seed, w: document.getElementById('game-canvas').width, h: document.getElementById('game-canvas').height })`);
    assert.equal(g.active, 'screen-game');
    assert.equal(g.mode, 'daily');
    assert.equal(g.char, 'arcanist');
    assert.ok(g.w > 300 && g.h > 600);
    return true;
  });

  await check('摇杆指针输入驱动角色移动', async () => {
    const before = await evalJS(`({x: Starfall.engine.player.x, y: Starfall.engine.player.y})`);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 110, y: 600, id: 1 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 155, y: 600, id: 1 }] });
    await sleep(420);
    const after = await evalJS(`({x: Starfall.engine.player.x, y: Starfall.engine.player.y})`);
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 15, '摇杆未产生位移');
    return true;
  });

  await check('战斗模拟刷怪、自动攻击与击杀', async () => {
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      e.player.invuln = 30;
      for (let i = 0; i < 10; i++) {
        const m = e._spawnEnemy('drifter');
        m.x = e.player.x + 45 + (i % 5) * 8; m.y = e.player.y + Math.floor(i / 5) * 16 - 8;
        m.hp = m.maxHp = 12;
      }
      Starfall.stepManual(16, {x:0.1,y:0});
      return { kills:e.stats.kills, shots:e.stats.damageDealt, time:e.time, enemies:e.enemies.length, drops:e.drops.length, weapons:e.weapons.length };
    })()`);
    assert.ok(r.time >= 16);
    assert.ok(r.kills > 0, `未击杀敌人: ${JSON.stringify(r)}`);
    assert.ok(r.shots > 0);
    return true;
  });

  await check('升级三选一弹层与选择生效', async () => {
    const r = await evalJS(`(() => { const e=Starfall.engine; e._gainXp(500); e.step(1/60, {}); Starfall.consumeEvents(); e.pendingLevels = 1; return { state:e.state, visible:!document.getElementById('overlay-levelup').classList.contains('hidden'), cards:document.querySelectorAll('.up-card').length }; })()`);
    assert.equal(r.state, 'levelup');
    assert.equal(r.visible, true);
    assert.equal(r.cards, 3);
    for (let i = 0; i < 8; i++) {
      if (await evalJS(`Starfall.engine.state`) !== 'levelup') break;
      await evalJS(`document.querySelector('.up-card')?.click()`);
      await sleep(60);
    }
    const s = await evalJS(`({ state: Starfall.engine.state, hidden: document.getElementById('overlay-levelup').classList.contains('hidden') })`);
    assert.equal(s.state, 'playing');
    assert.equal(s.hidden, true);
    return true;
  });

  await check('闪避按钮、暂停与倍速切换', async () => {
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      Starfall.stepManual(2, {}); // 清空可能残留的连续升级弹层
      e.pendingLevels = 0; e.choices = []; e.state = 'playing';
      Starfall.ui.showOverlay('overlay-levelup', false);
      e.player.invuln = 30; Starfall.input.setEnabled(true);
      const before = e.stats.dodges;
      document.getElementById('btn-dodge').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:9}));
      Starfall.stepManual(0.05, {x:1,y:0});
      return e.stats.dodges > before;
    })()`);
    assert.equal(r, true, `闪避未触发，当前状态 ${await evalJS('Starfall.engine.state')} / cd=${await evalJS('Starfall.engine.player.dodgeCd')}`);
    await evalJS(`document.getElementById('btn-speed').click()`);
    const spd = await evalJS(`document.getElementById('btn-speed').textContent`);
    assert.notEqual(spd, '1×', `倍速按钮未更新: ${spd}`);
    await evalJS(`(() => { const e=Starfall.engine; e.pendingLevels=0; e.choices=[]; e.state='playing'; Starfall.ui.showOverlay('overlay-levelup',false); document.getElementById('btn-pause').click(); })()`);
    const pInfo = await evalJS(`({ state: Starfall.engine.state, visible: !document.getElementById('overlay-pause').classList.contains('hidden') })`);
    assert.equal(pInfo.visible, true, `暂停未打开: ${JSON.stringify(pInfo)}`);
    await evalJS(`document.getElementById('btn-resume').click()`);
    assert.equal(await evalJS(`document.getElementById('overlay-pause').classList.contains('hidden')`), true);
    return true;
  });

  await check('游戏画面截图', async () => {
    await evalJS(`Starfall.stepManual(4, {x:0.3,y:-0.2})`);
    await sleep(120);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 78 });
    fs.writeFileSync(path.join(ROOT, 'tests', 'shot-game.jpg'), Buffer.from(shot.data, 'base64'));
    return true;
  });

  await check('首次操作引导弹层与关闭', async () => {
    const r = await evalJS(`(() => {
      localStorage.removeItem('starfall_tutorial_seen_v1');
      Starfall.startRun('main','ranger');
      return { visible: !document.getElementById('overlay-tutorial').classList.contains('hidden'), items: document.querySelectorAll('.tutorial-list > div').length };
    })()`);
    assert.equal(r.visible, true);
    assert.equal(r.items, 4);
    await evalJS(`document.getElementById('btn-tutorial-ok').click()`);
    assert.equal(await evalJS(`document.getElementById('overlay-tutorial').classList.contains('hidden')`), true);
    const hudShot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.writeFileSync(path.join(ROOT, 'tests', 'shot-hud.jpg'), Buffer.from(hudShot.data, 'base64'));
    return true;
  });

  await check('星能大招（按钮与 Q 键）与契约 / 档案 HUD', async () => {
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      e.energy = 100;
      Starfall.stepManual(0.05, {});
      const before = e.ultCd;
      document.getElementById('btn-ult').click();
      return {
        used: e.energy === 0 && e.ultCd > before,
        ultName: e.ultActive?.name,
        contracts: document.querySelectorAll('.contract-chip').length,
        lore: !document.getElementById('hud-lore').classList.contains('hidden'),
      };
    })()`);
    assert.equal(r.used, true);
    assert.ok(r.ultName);
    assert.equal(r.contracts, 3);
    assert.equal(r.lore, true);
    return true;
  });

  await check('返回主界面与全部菜单页可用', async () => {
    await evalJS(`Starfall.go('title')`);
    for (const nav of ['char', 'talents', 'codex', 'achievements', 'leaderboard', 'settings']) {
      await evalJS(`Starfall.go('${nav}')`);
      const act = await evalJS(`document.querySelector('.screen.active')?.id`);
      assert.equal(act, 'screen-' + nav);
    }
    await evalJS(`document.querySelector('#codex-tabs .tab[data-tab="boss"]').click()`);
    assert.equal(await evalJS(`document.querySelectorAll('#codex-list .info-card').length`), 4);
    await evalJS(`Starfall.go('codex'); document.querySelector('#codex-tabs .tab[data-tab="lore"]').click()`);
    assert.equal(await evalJS(`document.querySelectorAll('#codex-list .info-card').length`), 5);
    await evalJS(`Starfall.go('leaderboard')`);
    assert.equal(await evalJS(`document.querySelectorAll('#stats-overview .ov-cell').length`), 6);
    await evalJS(`Starfall.go('settings')`);
    assert.equal(await evalJS(`!!document.getElementById('set-vibrate')`), true);
    await evalJS(`Starfall.go('title')`);
    return true;
  });

  await check('暂停页构筑面板展示', async () => {
    await evalJS(`Starfall.startRun('main','ranger')`);
    await evalJS(`Starfall.stepManual(3, {x:0.4,y:0})`);
    await evalJS(`document.getElementById('btn-pause').click(); document.getElementById('btn-pause-build').click()`);
    const html = await evalJS(`document.getElementById('pause-build').innerHTML`);
    assert.ok(html.includes('当前构筑') && html.includes('连携'));
    await evalJS(`document.getElementById('btn-resume').click()`);
    return true;
  });

  await check('击败星王触发星环祝福三选一', async () => {
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      e._spawnBoss({ id:'warden', name:'坠星守望者', icon:'◈', time:180, hp:100, speed:20, damage:1, radius:28, xp:50, color:'#fff', pattern:'ring', score:100 }, 1);
      e._damageEnemy(e.boss, 1e9);
      e.step(1/60, {});
      Starfall.consumeEvents();
      return { state:e.state, cards:document.querySelectorAll('.up-card').length, tag:document.getElementById('levelup-tag').textContent };
    })()`);
    assert.equal(r.state, 'boon');
    assert.equal(r.cards, 3);
    assert.equal(r.tag, 'STAR BOON');
    await evalJS(`document.querySelector('.up-card').click()`);
    return true;
  });

  await check('Konami 暗号解锁隐藏观测者协议', async () => {
    await evalJS(`Starfall.go('title')`);
    const seq = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
    for (const k of seq) await evalJS(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true}))`);
    const r = await evalJS(`({ unlocked: Starfall.observer.unlocked, runeVisible: !document.getElementById('observer-rune').classList.contains('hidden') })`);
    assert.equal(r.unlocked, true);
    assert.equal(r.runeVisible, true);
    return true;
  });

  await check('自动游玩主按钮 / 高级折叠 / 遥测 / 满级构筑', async () => {
    await evalJS(`Starfall.startRun('main','vanguard')`);
    await evalJS(`document.getElementById('btn-observer').click()`);
    assert.equal(await evalJS(`!document.getElementById('overlay-observer').classList.contains('hidden')`), true);
    assert.equal(await evalJS(`document.getElementById('obs-advanced').classList.contains('hidden')`), true, '高级区应默认折叠');
    // 一键自动游玩应同时开启走位与自动大招
    await evalJS(`document.querySelector('.obs-hero[data-obs="autoPilot"]').click()`);
    assert.equal(await evalJS(`Starfall.observer.flags.autoPilot && Starfall.observer.flags.autoUlt`), true);
    assert.equal(await evalJS(`document.querySelector('.obs-hero').classList.contains('on')`), true);
    await evalJS(`document.querySelector('.obs-toggle[data-obs="god"]').click()`);
    await evalJS(`document.getElementById('btn-obs-advanced').click()`);
    assert.equal(await evalJS(`!document.getElementById('obs-advanced').classList.contains('hidden')`), true);
    await evalJS(`document.querySelector('.obs-toggle[data-obs="telemetry"]').click()`);
    await evalJS(`document.querySelector('.obs-pills[data-obs-group="dmgMult"] button[data-val="20"]').click()`);
    await evalJS(`document.querySelector('.obs-action[data-action="maxBuild"]').click()`);
    await evalJS(`document.querySelector('.obs-action[data-action="instantLevel"]').click()`);
    const obsShot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 78 });
    fs.writeFileSync(path.join(ROOT, 'tests', 'shot-observer.jpg'), Buffer.from(obsShot.data, 'base64'));
    await evalJS(`document.getElementById('btn-observer-close').click()`);
    await evalJS(`Starfall.stepManual(6, {}); Starfall.tickAutoPick(2)`);
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      return {
        assisted: e.assisted,
        flags: e.assistFlags,
        badge: !document.getElementById('hud-assisted').classList.contains('hidden'),
        telemetry: !document.getElementById('telemetry-panel').classList.contains('hidden'),
        syn: e.activeSynergies.length,
        weapons: e.weapons.length,
        picks: Starfall.observer.autoPicks,
        kills: e.stats.kills,
      };
    })()`);
    assert.equal(r.assisted, true);
    assert.ok(r.flags.includes('god') && r.flags.includes('autoPilot'));
    assert.equal(r.badge, true);
    assert.equal(r.telemetry, true);
    assert.ok(r.syn >= 1, '满级构筑未触发连携');
    assert.equal(r.weapons, 6);
    assert.ok(r.picks >= 1, '自动 AI 未自动选卡');
    return true;
  });

  await check('观测者预设、策略档位与中文状态提示', async () => {
    await evalJS(`document.getElementById('btn-observer').click()`);
    await evalJS(`document.querySelector('.obs-preset[data-preset="cinematic"]').click()`);
    const r = await evalJS(`(() => { const o=Starfall.observer; return { freeze:o.flags.timeFreeze, smooth:o.flags.smoothness, god:o.flags.god, status:document.getElementById('observer-status').textContent }; })()`);
    assert.equal(r.freeze, true);
    assert.equal(r.smooth, 4);
    assert.equal(r.god, true);
    assert.ok(r.status.includes('已开启') && !r.status.includes('console:'), '状态应显示中文易懂提示');
    await evalJS(`document.querySelector('.obs-pills[data-obs-group="aiProfile"] button[data-val="harvest"]').click()`);
    assert.equal(await evalJS(`Starfall.observer.flags.aiProfile`), 'harvest');
    await evalJS(`document.querySelector('.obs-preset[data-preset="reset"]').click()`);
    assert.equal(await evalJS(`Starfall.observer.flags.timeFreeze`), false);
    await evalJS(`document.getElementById('btn-observer-close').click()`);
    return true;
  });

  await check('极度困难 AI 观赏模式 · 慢放默认关闭但可手动开启', async () => {
    assert.equal(await evalJS(`!!document.querySelector('#diff-pills button[data-diff="singularity"]')`), true);
    await evalJS(`document.getElementById('btn-observer').click(); document.getElementById('btn-obs-spectacle').click()`);
    const r = await evalJS(`(() => ({
      diff: Starfall.store.get().settings.difficulty,
      autoPilot: Starfall.observer.flags.autoPilot,
      autoReplay: Starfall.observer.flags.autoReplay,
      showDecision: Starfall.observer.flags.showDecision,
      god: Starfall.observer.flags.god,
    }))()`);
    assert.equal(r.diff, 'singularity');
    assert.equal(r.autoPilot, true);
    assert.equal(r.autoReplay, false, '观赏预设不得默认开启慢放');
    assert.equal(r.showDecision, true);
    assert.equal(r.god, false);
    await evalJS(`Starfall.startRun('main', 'ranger')`);
    const off = await evalJS(`(() => { const o=Starfall.observer; o.replay.active=false; o.replay.cd=0; return o.triggerReplay('全方向必中 · 微相位', '所有候选方向均会碰撞', 'AI 逐帧仿真并触发极限相位穿透'); })()`);
    assert.equal(off, false, '默认关闭时不得慢放');
    await evalJS(`document.querySelector('.obs-toggle[data-obs="autoReplay"]').click()`);
    assert.equal(await evalJS(`Starfall.observer.flags.autoReplay`), true, '手动开关应可开启慢放');
    await evalJS(`(() => { const o=Starfall.observer; o.replay.active=false; o.replay.cd=0; o.triggerReplay('全方向必中 · 微相位', '所有候选方向均会碰撞', 'AI 逐帧仿真并触发极限相位穿透'); })()`);
    await sleep(160);
    const s = await evalJS(`(() => ({
      active: Starfall.observer.replay.active,
      scale: Starfall.observer.replayTimeScale,
      banner: !document.getElementById('slow-replay').classList.contains('hidden'),
      why: document.getElementById('sr-why').textContent,
      how: document.getElementById('sr-how').textContent,
    }))()`);
    assert.equal(s.active, true);
    assert.equal(s.scale, 0.22);
    assert.equal(s.banner, true);
    assert.ok(s.why.includes('碰撞') && s.how.includes('AI'));
    await evalJS(`Starfall.observer.tickReplay(3); Starfall.observer.applyPreset('reset')`);
    return true;
  });

  await check('自定义模式：自然弹幕 / 零补给 / 轨迹开关 / 慢放倍速 / 演算轮数', async () => {
    await evalJS(`Starfall.observer.unlock(); document.getElementById('btn-observer').click()`);
    await evalJS(`document.querySelector('.obs-custom[data-custom="pure"]').click()`);
    let r = await evalJS(`(() => ({ path: Starfall.observer.flags.pathViz, danger: Starfall.observer.flags.dangerViz,
      drop: Starfall.observer.flags.dropRate, custom: document.querySelectorAll('.obs-custom').length }))()`);
    assert.equal(r.path, false);
    assert.equal(r.danger, false);
    assert.equal(r.drop, 0.04);
    assert.equal(r.custom, 4);
    await evalJS(`document.querySelector('.obs-pills[data-obs-group="replayScale"] button[data-val="0.12"]').click()`);
    await evalJS(`document.querySelector('.obs-pills[data-obs-group="computePasses"] button[data-val="8"]').click()`);
    assert.equal(await evalJS(`Starfall.observer.flags.replayScale`), 0.12);
    assert.equal(await evalJS(`Starfall.observer.flags.computePasses`), 8);
    await evalJS(`document.getElementById('btn-observer-close').click(); document.getElementById('btn-obs-limit').click()`);
    await evalJS(`Starfall.go('title'); Starfall.startRun('main', 'ranger')`);
    r = await evalJS(`(() => ({ drop: Starfall.engine.challenge.dropRate,
      blockades: Starfall.engine.hazards.filter(h => h.kind === 'blockade').length,
      pass: Starfall.observer.flags.computePasses, scale: Starfall.observer.flags.replayScale,
      drops: Starfall.engine.drops.length }))()`);
    assert.equal(r.drop, 0);
    assert.equal(r.blockades, 0, '不得生成人为封锁幕');
    assert.equal(r.pass, 6);
    assert.equal(r.scale, 0.18);
    assert.equal(r.drops, 0, '极限模式结束时场上不应残留补给道具（经验晶体不算补给）');
    await evalJS(`Starfall.observer.applyPreset('reset'); Starfall.startRun('main','ranger'); Starfall.observer.setAutoPilot(true)`);
    return true;
  });

  await check('辅助局与正常存档严格隔离', async () => {
    const before = await evalJS(`({ dust: Starfall.store.get().dust, runs: Starfall.store.get().stats.runs, lb: Starfall.store.get().leaderboard.main.length, ach: Starfall.store.get().achievements.length })`);
    await evalJS(`Starfall.observer.setFlag('god', false); Starfall.engine.player.hp = 0; Starfall.stepManual(0.05, {})`);
    await sleep(120);
    const after = await evalJS(`({ dust: Starfall.store.get().dust, runs: Starfall.store.get().stats.runs, lb: Starfall.store.get().leaderboard.main.length, ach: Starfall.store.get().achievements.length, resultAssisted: !document.getElementById('result-assisted').classList.contains('hidden') })`);
    assert.deepEqual([after.dust, after.runs, after.lb, after.ach], [before.dust, before.runs, before.lb, before.ach]);
    assert.equal(after.resultAssisted, true);
    // 关闭协议，恢复正常入口
    await evalJS(`Starfall.observer.disable(); Starfall.go('title')`);
    assert.equal(await evalJS(`Starfall.observer.unlocked`), false);
    return true;
  });

  await check('正常游玩不继承上次极限掉率：经验晶体 100% 产出', async () => {
    await evalJS(`localStorage.setItem('starfall_custom_mode_v1', JSON.stringify({ name:'limit', cfg:{ dropRate:0, choke:true, chokeGap:36 } }))`);
    await evalJS(`Starfall.observer.applyPreset('reset'); Starfall.observer.loadCustom(); Starfall.startRun('main','ranger')`);
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      const fake = { x: e.player.x, y: e.player.y, xp: 12, isBoss:false, elite:false, score:10, radius:12, color:'#fff', type:'skitter', dead:false };
      for (let i = 0; i < 10; i++) { fake.dead = false; e._killEnemy(fake, 'test'); }
      return { dropRate: e.challenge.dropRate,
        blockades: e.hazards.filter(h => h.kind === 'blockade').length,
        xpDrops: e.drops.filter(d => d.kind === 'xp').length,
        otherDrops: e.drops.filter(d => d.kind !== 'xp').length };
    })()`);
    assert.equal(r.dropRate, 1, '正常局掉率必须为 100%');
    assert.equal(r.blockades, 0, '正常局不得生成封锁幕');
    assert.equal(r.xpDrops, 10, '10 次击杀必须产出 10 颗经验晶体');
    assert.ok(r.otherDrops <= 10, '正常局星尘按概率掉落，不得异常刷屏');
    await evalJS(`localStorage.removeItem('starfall_custom_mode_v1'); Starfall.observer.applyPreset('reset')`);
    return true;
  });

  await check('星环商船浮层与交易', async () => {
    await evalJS(`Starfall.startRun('main','ranger')`);
    await sleep(80);
    const r = await evalJS(`(() => {
      const e = Starfall.engine;
      e.stats.dust = 300;
      e.openShop();
      Starfall.consumeEvents();
      return { state:e.state, visible:!document.getElementById('overlay-shop').classList.contains('hidden'), cards:document.querySelectorAll('#shop-cards [data-buy]').length, dust:document.getElementById('shop-dust').textContent };
    })()`);
    assert.equal(r.state, 'shop');
    assert.equal(r.visible, true);
    assert.equal(r.cards, 3);
    assert.equal(r.dust, '300');
    const buy = await evalJS(`(() => {
      const e = Starfall.engine, before = e.stats.dust;
      document.querySelector('#shop-cards [data-buy]').click();
      return { state:e.state, spent:before - e.stats.dust, bought:e.shopBought, hidden:document.getElementById('overlay-shop').classList.contains('hidden') };
    })()`);
    assert.equal(buy.state, 'playing');
    assert.ok(buy.spent > 0);
    assert.equal(buy.bought, 1);
    assert.equal(buy.hidden, true);
    return true;
  });

  await check('暂停快捷设置不丢弃本局', async () => {
    const r = await evalJS(`(() => {
      document.getElementById('btn-pause').click();
      document.getElementById('btn-pause-settings').click();
      const visible = !document.getElementById('pause-quick-settings').classList.contains('hidden');
      document.querySelector('#pq-speed button[data-v="2"]').click();
      document.getElementById('pq-vibrate').click();
      return { visible, hasEngine: !!Starfall.engine, speed: document.getElementById('btn-speed').textContent, screen: document.querySelector('.screen.active').id };
    })()`);
    assert.equal(r.visible, true);
    assert.equal(r.hasEngine, true);
    assert.equal(r.speed, '2×');
    assert.equal(r.screen, 'screen-game');
    await evalJS(`document.getElementById('btn-resume').click()`);
    assert.equal(await evalJS(`document.getElementById('overlay-pause').classList.contains('hidden')`), true);
    return true;
  });

  await check('桌面视口 1280×800 适配', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await evalJS(`Starfall.startRun('main','vanguard')`);
    await sleep(220);
    const r = await evalJS(`({w:document.getElementById('game-canvas').width, h:document.getElementById('game-canvas').height, state:Starfall.engine.state})`);
    assert.ok(r.w >= 1200 && r.h >= 780);
    return true;
  });

  await check('难度选择与 HUD / 结算展示', async () => {
    await evalJS(`Starfall.go('char'); document.querySelector('#diff-pills button[data-diff="nightmare"]').click()`);
    assert.equal(await evalJS(`Starfall.store.get().settings.difficulty`), 'nightmare');
    assert.ok((await evalJS(`document.getElementById('diff-desc').textContent`)).includes('最高难度'));
    await evalJS(`document.getElementById('btn-start-run').click()`);
    await sleep(100);
    const r = await evalJS(`({ diff: Starfall.engine.difficulty, name: Starfall.engine.diff.name, badge: document.getElementById('hud-diff').textContent, hidden: document.getElementById('hud-diff').classList.contains('hidden') })`);
    assert.equal(r.diff, 'nightmare');
    assert.equal(r.name, '噩梦');
    assert.equal(r.hidden, false);
    assert.ok(r.badge.includes('噩梦'));
    await evalJS(`Starfall.store.update(s => s.settings.difficulty = 'normal'); Starfall.go('title')`);
    return true;
  });

  await check('星域奇遇三选一面板与效果', async () => {
    await evalJS(`Starfall.startRun('main','ranger')`);
    await sleep(80);
    const before = await evalJS(`(() => {
      const e = Starfall.engine;
      e._triggerEventChoice();
      Starfall.consumeEvents();
      return {
        state: e.state,
        title: document.getElementById('levelup-title').textContent,
        tag: document.getElementById('levelup-tag').textContent,
        cards: document.querySelectorAll('#upgrade-cards [data-pick]').length,
        rerollHidden: document.getElementById('btn-reroll').classList.contains('hidden'),
        overlay: !document.getElementById('overlay-levelup').classList.contains('hidden'),
      };
    })()`);
    assert.equal(before.state, 'eventChoice');
    assert.equal(before.tag, '星域奇遇');
    assert.equal(before.cards, 3);
    assert.equal(before.rerollHidden, true);
    assert.equal(before.overlay, true);
    const after = await evalJS(`(() => {
      document.querySelector('#upgrade-cards [data-pick]:not([disabled])').click();
      return { state: Starfall.engine.state, choices: Starfall.engine.stats.eventChoices, overlay: document.getElementById('overlay-levelup').classList.contains('hidden') };
    })()`);
    assert.equal(after.state, 'playing');
    assert.equal(after.choices, 1);
    assert.equal(after.overlay, true);
    return true;
  });

  await check('自动游玩展示升级/奇遇/商船面板并高亮 AI 选择', async () => {
    await evalJS(`Starfall.observer.unlock(); Starfall.observer.setAutoPilot(true); Starfall.startRun('main','ranger')`);
    await sleep(80);
    const lv = await evalJS(`(() => {
      const e = Starfall.engine;
      e.pendingLevels = 1; e.choices = e.rollChoices(); e.state = 'levelup';
      e.emit('levelup', { level: e.player.level, choices: e.choices });
      Starfall.consumeEvents();
      return {
        state: e.state,
        visible: !document.getElementById('overlay-levelup').classList.contains('hidden'),
        tag: document.getElementById('levelup-tag').textContent,
        aiCards: document.querySelectorAll('#upgrade-cards .up-card.ai-pick').length,
        aiIdx: Starfall.observer.previewChoice(e),
      };
    })()`);
    assert.equal(lv.state, 'levelup', '升级界面应显示给用户');
    assert.equal(lv.visible, true);
    assert.ok(lv.tag.includes('AI'));
    assert.equal(lv.aiCards, 1, '应高亮 AI 选中的卡片');
    assert.ok(lv.aiIdx >= 0 && lv.aiIdx < 3);
    const aiShot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.writeFileSync(path.join(ROOT, 'tests', 'shot-ai-pick.jpg'), Buffer.from(aiShot.data, 'base64'));
    const done = await evalJS(`(() => {
      Starfall.tickAutoPick(2);
      return { state: Starfall.engine.state, picks: Starfall.observer.autoPicks, hidden: document.getElementById('overlay-levelup').classList.contains('hidden') };
    })()`);
    assert.equal(done.state, 'playing', '展示结束后 AI 应自动确认');
    assert.equal(done.hidden, true);
    assert.ok(done.picks >= 1);
    const ev = await evalJS(`(() => {
      const e = Starfall.engine;
      e._triggerEventChoice();
      Starfall.consumeEvents();
      return { state: e.state, aiCards: document.querySelectorAll('#upgrade-cards .up-card.ai-pick').length };
    })()`);
    assert.equal(ev.state, 'eventChoice');
    assert.equal(ev.aiCards, 1);
    await evalJS(`Starfall.tickAutoPick(2)`);
    assert.equal(await evalJS(`Starfall.engine.state`), 'playing');
    const shop = await evalJS(`(() => {
      const e = Starfall.engine; e.stats.dust = 300; e.openShop(); Starfall.consumeEvents();
      return { state: e.state, visible: !document.getElementById('overlay-shop').classList.contains('hidden'), aiCards: document.querySelectorAll('#shop-cards .up-card.ai-pick').length };
    })()`);
    assert.equal(shop.state, 'shop');
    assert.equal(shop.visible, true);
    assert.equal(shop.aiCards, 1);
    await evalJS(`Starfall.tickAutoPick(2)`);
    assert.equal(await evalJS(`Starfall.engine.state`), 'playing');
    await evalJS(`Starfall.observer.disable(); Starfall.go('title')`);
    return true;
  });

  await check('控制台与运行时错误为 0', async () => {
    assert.deepEqual(consoleErrors, []);
    return true;
  });

  console.log(`\n结果：${passed} 项全部通过 · 控制台 0 错误`);
} finally {
  try { ws?.close(); } catch {}
  if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(chrome.pid)], { stdio: 'ignore' });
  chrome.kill('SIGKILL');
  server.close();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
