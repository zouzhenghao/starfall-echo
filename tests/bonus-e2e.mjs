// 回响审判 · 躲避球 2.0 —— 浏览器端到端验收（CDP，无第三方依赖）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { VERSION } from '../bonus/data.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found'); process.exit(1); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let rel = u === '/' ? 'bonus/index.html' : u.replace(/^\/+/, '');
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const baseUrl = process.env.E2E_URL || `http://127.0.0.1:${port}/bonus/`;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-dodge2-e2e-'));
const dbgPort = 9600 + Math.floor(Math.random() * 300);
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio',
  `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${userDir}`,
  '--window-size=390,844', ...(process.env.E2E_PROXY ? ['--proxy-server=' + process.env.E2E_PROXY] : []),
  'about:blank',
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchJSON(url) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await sleep(100);
  }
  throw new Error('CDP endpoint timeout');
}
let ws, msgId = 0;
const pending = new Map(), consoleErrors = [];
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evalJS(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`JS exception: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
  return r.result.value;
}
async function key(code, type = 'keyDown') {
  await send('Input.dispatchKeyEvent', { type, code, key: code.replace('Key', '').toLowerCase(), windowsVirtualKeyCode: code === 'Space' ? 32 : 0 });
}
async function screenshot(name) {
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  fs.writeFileSync(path.join(ROOT, 'tests', name), Buffer.from(shot.data, 'base64'));
}

let passed = 0;
async function check(name, fn) {
  try { const v = await fn(); assert.ok(v !== false, 'assertion failed'); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

try {
  const targets = await fetchJSON(`http://127.0.0.1:${dbgPort}/json/list`);
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' '));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: baseUrl });
  for (let i = 0; i < 60; i++) {
    const ready = await evalJS(`Boolean(window.EchoDodge && document.querySelectorAll('.diff-btn').length === 5)`).catch(() => false);
    if (ready) break;
    await sleep(100);
  }
  await sleep(200);

  console.log('=== 回响审判 · 躲避球 2.0 端到端验收 ===');

  await check('标题页：五档难度、无剧情入口、手机无溢出', async () => {
    const r = await evalJS(`(() => ({
      diff: document.querySelectorAll('.diff-btn').length,
      hasEasy: !!document.querySelector('.diff-btn[data-diff="easy"]'),
      hasJudge: !!document.querySelector('.diff-btn[data-diff="judgement"]'),
      hasSingularity: !!document.querySelector('.diff-btn[data-diff="singularity"]'),
      back: document.querySelector('.back-link')?.getAttribute('href'),
      version: EchoDodge.VERSION,
      noDialogue: !document.getElementById('dialogue-box'),
      noCommand: !document.getElementById('command-box'),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    }))()`);
    assert.equal(r.diff, 5);
    assert.equal(r.hasEasy, true);
    assert.equal(r.hasJudge, true);
    assert.equal(r.hasSingularity, true);
    assert.equal(r.back, '../index.html');
    assert.equal(r.version, VERSION);
    assert.equal(r.noDialogue, true);
    assert.equal(r.noCommand, true);
    assert.equal(r.overflow, false);
    await screenshot('shot-bonus-2-title.jpg');
    return true;
  });

  await check('难度按钮连续点击均生效（事件委托回归）', async () => {
    const r = await evalJS(`(() => {
      const seq = ['easy', 'hard', 'singularity', 'normal', 'judgement'];
      const got = [];
      for (const id of seq) {
        document.querySelector('.diff-btn[data-diff="' + id + '"]').click();
        got.push({
          id,
          active: document.querySelector('.diff-btn.active')?.dataset.diff,
          desc: document.getElementById('diff-desc').textContent.length > 0,
        });
      }
      document.querySelector('.diff-btn[data-diff="hard"]').click();
      document.getElementById('btn-start').click();
      const runDiff = EchoDodge.engine.diff.id;
      EchoDodge.go('title');
      return { got, runDiff };
    })()`);
    for (const g of r.got) {
      assert.equal(g.active, g.id, `点击 ${g.id} 后应高亮 ${g.id}`);
      assert.equal(g.desc, true);
    }
    assert.equal(r.runDiff, 'hard', '开局难度应与最后一次点击一致');
    return true;
  });

  await check('主站入口指向附加版', async () => {
    const html = await fetch(new URL('../index.html', baseUrl)).then(x => x.text());
    assert.ok(html.includes('href="./bonus/"'));
    return true;
  });

  await check('暗号 ↑↑↓↓←→←→BA 解锁隐藏外挂', async () => {
    for (const code of ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','KeyB','KeyA']) {
      await key(code); await key(code, 'keyUp');
    }
    assert.equal(await evalJS(`EchoDodge.observer.unlocked`), true);
    assert.equal(await evalJS(`!document.getElementById('btn-observer').classList.contains('hidden')`), true);
    return true;
  });

  await check('直接开打：进入即 playing，无对话/命令打断', async () => {
    await evalJS(`EchoDodge.setDifficulty('easy'); document.getElementById('btn-start').click()`);
    await sleep(700);
    const r = await evalJS(`(() => ({
      screen: EchoDodge.screen, state: EchoDodge.engine.state,
      time: EchoDodge.engine.time, attack: EchoDodge.engine.attack.def.name,
      attackText: document.getElementById('attack-name').textContent,
      timeText: document.getElementById('time-tag').textContent,
      hp: EchoDodge.engine.player.hp,
    }))()`);
    assert.equal(r.screen, 'battle');
    assert.equal(r.state, 'playing');
    assert.ok(r.time > 0.3);
    assert.equal(r.attackText, r.attack);
    assert.equal(r.hp, 30);
    return true;
  });

  await check('主动技能：冲刺与回响爆发生效并进入冷却', async () => {
    const r = await evalJS(`(() => {
      const e = EchoDodge.engine;
      e.bullets.length = 0;
      const okDash = e.dash({ x: 1, y: 0 });
      const okBurst = e.burst();
      return { okDash, okBurst, dashCd: e.player.dashCd, burstCd: e.player.burstCd, dashes: e.stats.dashes, bursts: e.stats.bursts };
    })()`);
    assert.equal(r.okDash, true);
    assert.equal(r.okBurst, true);
    assert.ok(r.dashCd > 0 && r.burstCd > 0);
    assert.equal(r.dashes, 1);
    assert.equal(r.bursts, 1);
    return true;
  });

  await check('观测者面板：一键自动躲避 AI + 预设 + 高级项默认折叠', async () => {
    await evalJS(`document.getElementById('btn-observer').click()`);
    const r = await evalJS(`(() => ({
      open: !document.getElementById('overlay-observer').classList.contains('hidden'),
      hero: !!document.getElementById('obs-main-auto'),
      presets: document.querySelectorAll('.obs-preset').length,
      spectacleBtn: !!document.getElementById('btn-obs-spectacle'),
      advancedClosed: !document.getElementById('obs-advanced').open,
      noCommandText: !document.body.textContent.includes('认输'),
    }))()`);
    assert.equal(r.open, true);
    assert.equal(r.hero, true);
    assert.equal(r.presets, 5);
    assert.equal(r.spectacleBtn, true);
    assert.equal(r.advancedClosed, true);
    assert.equal(r.noCommandText, true);
    return true;
  });

  await check('开启自动躲避 AI → 轨迹可视化、遥测、自动技能与辅助标记', async () => {
    await evalJS(`document.getElementById('obs-main-auto').click(); document.getElementById('btn-observer-close').click()`);
    await evalJS(`(() => {
      EchoDodge.observer.setFlag('pathViz', true);
      EchoDodge.observer.setFlag('safeViz', true);
      EchoDodge.observer.setFlag('telemetry', true);
      EchoDodge.observer.syncEngine(EchoDodge.engine, 0);
      EchoDodge.stepManual(3);
    })()`);
    const r = await evalJS(`(() => ({
      assisted: EchoDodge.engine.assisted,
      telemetry: !document.getElementById('telemetry-panel').classList.contains('hidden'),
      plan: !!EchoDodge.observer.lastPlan,
      assistTag: !document.getElementById('assist-tag').classList.contains('hidden'),
      time: EchoDodge.engine.time,
    }))()`);
    assert.equal(r.assisted, true);
    assert.equal(r.telemetry, true);
    assert.equal(r.plan, true);
    assert.equal(r.assistTag, true);
    assert.ok(r.time > 3);
    const dbg = await evalJS(`(() => { const p=EchoDodge.engine.player; return { x:p.x, y:p.y }; })()`);
    assert.ok(dbg.x > 0 && dbg.x < 360 && dbg.y > 0 && dbg.y < 216, '心形应在战斗框内');
    await screenshot('shot-bonus-2-battle.jpg');
    return true;
  });

  await check('战场指令：清空弹幕、切换心形、召唤审判终章', async () => {
    const r = await evalJS(`(() => {
      const o = EchoDodge.observer, e = EchoDodge.engine;
      o.cheatAction(e, 'clearBullets');
      const cleared = e.bullets.length;
      const before = e.player.mode;
      o.cheatAction(e, 'switchHeart');
      const heart = e.player.mode;
      o.cheatAction(e, 'summonFinal');
      return { cleared, before, heart, attack: e.attack.def.id };
    })()`);
    assert.equal(r.cleared, 0);
    assert.notEqual(r.heart, r.before, '切换心形应改变模式');
    assert.equal(r.attack, 'finalJudgement');
    return true;
  });

  await check('AI 观赏模式：锁定极度困难 + 慢放默认关闭但可手动开启', async () => {
    await evalJS(`EchoDodge.toggleObserverPanel(true); document.getElementById('btn-obs-spectacle').click(); EchoDodge.startRun()`);
    const r = await evalJS(`(() => ({
      diff: EchoDodge.engine.diff.id,
      autoReplay: EchoDodge.observer.flags.autoReplay,
      showDecision: EchoDodge.observer.flags.showDecision,
      god: EchoDodge.observer.flags.god,
    }))()`);
    assert.equal(r.diff, 'singularity');
    assert.equal(r.autoReplay, false, '观赏预设不得默认开启慢放');
    assert.equal(r.showDecision, true);
    assert.equal(r.god, false);
    const off = await evalJS(`(() => { const o=EchoDodge.observer; o.replay.active=false; o.replay.cd=0; return o.triggerReplay('全方向无解 · 微相位穿透', '所有候选方向均会碰撞', 'AI 逐帧仿真并以极限相位穿透'); })()`);
    assert.equal(off, false, '默认关闭时不得慢放');
    await evalJS(`EchoDodge.toggleObserverPanel(true); document.querySelector('.obs-toggle[data-obs="autoReplay"]').click(); EchoDodge.toggleObserverPanel(false)`);
    assert.equal(await evalJS(`EchoDodge.observer.flags.autoReplay`), true, '手动开关应可开启慢放');
    await evalJS(`(() => { const o=EchoDodge.observer; o.replay.active=false; o.replay.cd=0; o.triggerReplay('全方向无解 · 微相位穿透', '所有候选方向均会碰撞', 'AI 逐帧仿真并以极限相位穿透'); })()`);
    await sleep(120);
    const s = await evalJS(`(() => ({
      active: EchoDodge.observer.replay.active,
      scale: EchoDodge.observer.replayTimeScale,
      banner: !document.getElementById('slow-replay').classList.contains('hidden'),
      why: document.getElementById('sr-why').textContent,
      how: document.getElementById('sr-how').textContent,
    }))()`);
    assert.equal(s.active, true);
    assert.equal(s.scale, 0.22);
    assert.equal(s.banner, true);
    assert.ok(s.why.includes('碰撞') && s.how.includes('AI'));
    await screenshot('shot-bonus-3-replay.jpg');
    return true;
  });

  await check('自定义模式：轨迹开关、慢放倍速、演算轮数与 AI 极限演算', async () => {
    await evalJS(`EchoDodge.toggleObserverPanel(true)`);
    await evalJS(`document.querySelector('.obs-custom[data-custom="pure"]').click()`);
    let r = await evalJS(`(() => ({ path: EchoDodge.observer.flags.pathViz, safe: EchoDodge.observer.flags.safeViz,
      drop: EchoDodge.observer.flags.dropRate, custom: document.querySelectorAll('.obs-custom').length }))()`);
    assert.equal(r.path, false, '纯享模式应关闭轨迹');
    assert.equal(r.safe, false, '纯享模式应关闭热区');
    assert.equal(r.drop, 0.04);
    assert.equal(r.custom, 4);
    await evalJS(`document.querySelector('.obs-pills[data-obs-group="replayScale"] button[data-val="0.12"]').click()`);
    await evalJS(`document.querySelector('.obs-pills[data-obs-group="computePasses"] button[data-val="8"]').click()`);
    assert.equal(await evalJS(`EchoDodge.observer.flags.replayScale`), 0.12);
    assert.equal(await evalJS(`EchoDodge.observer.flags.computePasses`), 8);
    await evalJS(`document.getElementById('btn-observer-close').click(); document.getElementById('btn-obs-spectacle').click()`);
    await evalJS(`EchoDodge.startRun()`);
    r = await evalJS(`(() => ({ diff: EchoDodge.engine.diff.id, corridor: 'corridor' in EchoDodge.engine,
      blockades: EchoDodge.engine.hazards.filter(h => h.kind === 'blockade').length, path: EchoDodge.observer.flags.pathViz }))()`);
    assert.equal(r.diff, 'singularity');
    assert.equal(r.corridor, false, '不得存在人为唯一走廊');
    assert.equal(r.blockades, 0, '不得生成封锁幕');
    await evalJS(`EchoDodge.toggleObserverPanel(true); document.getElementById('btn-obs-limit').click(); EchoDodge.startRun()`);
    const lim = await evalJS(`(() => ({ drop: EchoDodge.engine.challenge.dropRate,
      blockades: EchoDodge.engine.hazards.filter(h => h.kind === 'blockade').length,
      pass: EchoDodge.observer.flags.computePasses, scale: EchoDodge.observer.flags.replayScale }))()`);
    assert.equal(lim.drop, 0);
    assert.equal(lim.blockades, 0, '不再生成封锁幕唯一突破点');
    assert.equal(lim.pass, 6);
    assert.equal(lim.scale, 0.18);
    return true;
  });

  await check('预设与审判级切换、桌面视口、控制台 0 错误', async () => {
    await evalJS(`EchoDodge.toggleObserverPanel(true)`);
    await evalJS(`document.querySelector('.obs-preset[data-preset="practice"]').click()`);
    assert.equal(await evalJS(`EchoDodge.observer.flags.pathViz`), true);
    await evalJS(`document.querySelector('.obs-preset[data-preset="reset"]').click()`);
    assert.equal(await evalJS(`EchoDodge.observer.flags.autoPilot`), false);
    await evalJS(`document.getElementById('btn-observer-close').click()`);
    await evalJS(`EchoDodge.startRun({ diff: 'judgement' })`);
    assert.equal(await evalJS(`EchoDodge.engine.diff.id`), 'judgement');
    assert.equal(await evalJS(`EchoDodge.engine.player.hp`), 8);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    assert.equal(await evalJS(`document.documentElement.scrollWidth <= window.innerWidth + 2`), true);
    assert.deepEqual(consoleErrors, []);
    return true;
  });

  await check('画布物理分辨率跟随 CSS 尺寸与 DPR，不插值发糊', async () => {
    const measure = () => evalJS(`(() => {
      const c = document.getElementById('arena-canvas');
      const r = c.getBoundingClientRect();
      return { w: c.width, h: c.height, cw: r.width, ch: r.height, dpr: window.devicePixelRatio,
        smooth: c.getContext('2d').imageSmoothingEnabled };
    })()`);
    const d1 = await measure();
    assert.ok(Math.abs(d1.w - Math.round(d1.cw * d1.dpr)) <= 1, `DPR1 像素未对齐: ${JSON.stringify(d1)}`);
    assert.ok(Math.abs(d1.h - Math.round(d1.ch * d1.dpr)) <= 1, `DPR1 高度未对齐: ${JSON.stringify(d1)}`);
    assert.equal(d1.smooth, false);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(250);
    const d2 = await measure();
    assert.ok(Math.abs(d2.w - Math.round(d2.cw * d2.dpr)) <= 1, `DPR2 像素未对齐: ${JSON.stringify(d2)}`);
    assert.ok(d2.w > d1.w, 'DPR2 应提升物理像素密度');
    assert.equal(d2.smooth, false);
    await screenshot('shot-bonus-clarity.jpg');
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
