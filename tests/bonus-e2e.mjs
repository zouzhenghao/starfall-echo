// 回响审判 · 躲避球 —— 浏览器端到端验收（Node 22 内置 WebSocket + CDP）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe']
  .find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found'); process.exit(1); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let rel = u === '/' ? 'bonus/index.html' : u.replace(/^\/+/, '');
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const baseUrl = process.env.E2E_URL || `http://127.0.0.1:${port}/bonus/`;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-dodge-e2e-'));
const dbgPort = 9500 + Math.floor(Math.random() * 400);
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
  const target = targets.find(t => t.type === 'page');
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
      consoleErrors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' '));
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: baseUrl });
  await sleep(600);

  console.log('=== 回响审判 · 躲避球端到端验收 ===');

  await check('标题页：难度、入口与主站返回链接', async () => {
    const r = await evalJS(`(() => ({
      diff: document.querySelectorAll('.diff-btn').length,
      hasEasy: !!document.querySelector('.diff-btn[data-diff="easy"]'),
      hasJudge: !!document.querySelector('.diff-btn[data-diff="judgement"]'),
      back: document.querySelector('.back-link')?.getAttribute('href'),
      title: document.title,
      version: EchoDodge.VERSION,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    }))()`);
    assert.equal(r.diff, 4);
    assert.equal(r.hasEasy, true);
    assert.equal(r.hasJudge, true);
    assert.equal(r.back, '../index.html');
    assert.equal(r.version, '1.0.0');
    assert.equal(r.overflow, false, '手机端不应横向溢出');
    return true;
  });

  await check('主站入口指向附加版', async () => {
    const r = await fetch(new URL('../index.html', baseUrl)).then(x => x.text());
    assert.ok(r.includes('href="./bonus/"'), '主站缺少附加版入口');
    return true;
  });

  await check('暗号 ↑↑↓↓←→←→BA 解锁隐藏外挂', async () => {
    const seq = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','KeyB','KeyA'];
    for (const code of seq) { await key(code); await key(code, 'keyUp'); }
    const r = await evalJS(`({ unlocked: EchoDodge.observer.unlocked, entry: !document.getElementById('btn-observer').classList.contains('hidden') })`);
    assert.equal(r.unlocked, true);
    assert.equal(r.entry, true);
    return true;
  });

  await check('简单版开始 → 打字机对话 → 命令菜单', async () => {
    await evalJS(`EchoDodge.setDifficulty('easy'); document.getElementById('btn-start').click()`);
    await sleep(200);
    let st = await evalJS(`({ screen: EchoDodge.screen, state: EchoDodge.engine.state, text: document.getElementById('dialogue-text').textContent })`);
    assert.equal(st.screen, 'battle');
    assert.equal(st.state, 'dialogue');
    assert.ok(st.text.startsWith('*'), '对话应以 * 开头');
    const done = await evalJS(`(() => { for(let i=0;i<30;i++){ if(EchoDodge.engine.state==='command') break; EchoDodge.engine.skipDialogue(); } return EchoDodge.engine.state; })()`);
    assert.equal(done, 'command');
    await sleep(120);
    assert.equal(await evalJS(`document.querySelectorAll('.cmd-btn').length`), 4);
    return true;
  });

  await check('选择「承受」进入弹幕战斗并渲染 Canvas', async () => {
    await evalJS(`document.querySelector('.cmd-btn[data-act="endure"]').click()`);
    await sleep(500);
    const r = await evalJS(`(() => {
      const e = EchoDodge.engine, c = document.getElementById('arena-canvas');
      return { state: e.state, round: e.round, bullets: e.bullets.length, w: c.width, h: c.height };
    })()`);
    assert.equal(r.state, 'attack');
    assert.ok(r.w > 0 && r.h > 0);
    return true;
  });

  await check('观测者面板：一键自动躲避 AI + 预设 + 高级项默认折叠', async () => {
    await evalJS(`document.getElementById('btn-observer').click()`);
    const r = await evalJS(`(() => ({
      open: !document.getElementById('overlay-observer').classList.contains('hidden'),
      hero: !!document.getElementById('obs-main-auto'),
      presets: document.querySelectorAll('.obs-preset').length,
      advancedClosed: !document.getElementById('obs-advanced').open,
    }))()`);
    assert.equal(r.open, true);
    assert.equal(r.hero, true);
    assert.equal(r.presets, 4);
    assert.equal(r.advancedClosed, true);
    return true;
  });

  await check('开启自动躲避 AI → 命令界面可见并高亮「✦ AI」选择', async () => {
    await evalJS(`document.getElementById('obs-main-auto').click(); document.getElementById('btn-observer-close').click()`);
    await evalJS(`(() => {
      const e = EchoDodge.engine;
      e.bullets.length = 0; e.hazards.length = 0;
      e.attack.t = e.attack.dur + 1;
      e.step(1/60, { x: 0, y: 0 });
      e.drainEvents();
    })()`);
    await sleep(180);
    const r = await evalJS(`(() => ({
      state: EchoDodge.engine.state,
      aiCards: document.querySelectorAll('.cmd-btn.ai-pick').length,
      badge: !document.getElementById('auto-choice-badge').classList.contains('hidden'),
      preview: EchoDodge.observer.previewCommand(EchoDodge.engine),
    }))()`);
    assert.equal(r.state, 'command');
    assert.equal(r.aiCards, 1, '应高亮 AI 要选的命令');
    assert.equal(r.badge, true);
    await screenshot('shot-bonus-ai-pick.jpg');
    await sleep(1250);
    assert.equal(await evalJS(`EchoDodge.engine.state`), 'attack', '倒计时后应自动确认并进入战斗');
    return true;
  });

  await check('自动躲避实战 + AI 轨迹可视化 + 战场指令', async () => {
    await evalJS(`(() => {
      EchoDodge.observer.setFlag('pathViz', true);
      EchoDodge.observer.setFlag('safeViz', true);
      EchoDodge.observer.setFlag('telemetry', true);
      EchoDodge.observer.syncEngine(EchoDodge.engine, 0);
      EchoDodge.stepManual(1.2);
    })()`);
    const r = await evalJS(`(() => ({
      assisted: EchoDodge.engine.assisted,
      telemetry: !document.getElementById('telemetry-panel').classList.contains('hidden'),
      plan: !!EchoDodge.observer.lastPlan,
      bullets: EchoDodge.engine.bullets.length,
    }))()`);
    assert.equal(r.assisted, true);
    assert.equal(r.telemetry, true);
    assert.equal(r.plan, true);
    await screenshot('shot-bonus-battle.jpg');
    await evalJS(`EchoDodge.observer.cheatAction(EchoDodge.engine, 'clearBullets')`);
    assert.equal(await evalJS(`EchoDodge.engine.bullets.length`), 0);
    return true;
  });

  await check('预设与最高难度切换无异常', async () => {
    await evalJS(`EchoDodge.toggleObserverPanel(true)`);
    await evalJS(`document.querySelector('.obs-preset[data-preset="practice"]').click()`);
    assert.equal(await evalJS(`EchoDodge.observer.flags.pathViz`), true);
    await evalJS(`document.querySelector('.obs-preset[data-preset="reset"]').click()`);
    assert.equal(await evalJS(`EchoDodge.observer.flags.autoPilot`), false);
    await evalJS(`document.getElementById('btn-observer-close').click()`);
    await evalJS(`EchoDodge.startRun({ diff: 'judgement' })`);
    assert.equal(await evalJS(`EchoDodge.engine.diff.id`), 'judgement');
    return true;
  });

  await check('桌面视口与控制台 0 错误', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    assert.equal(await evalJS(`document.documentElement.scrollWidth <= window.innerWidth + 2`), true);
    assert.deepEqual(consoleErrors, []);
    return true;
  });

  console.log(`\n结果：${passed} 项全部通过 · 控制台 0 错误`);
} finally {
  try { ws?.close(); } catch {}
  chrome.kill('SIGKILL');
  server.close();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
