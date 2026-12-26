// 回响审判 · 躲避球 —— 自动躲避 AI 压测（4 档难度 × 5 种子完整三幕）
import assert from 'node:assert/strict';
import { DodgeEngine } from '../bonus/engine.js';
import { ObserverProtocol } from '../bonus/cheats.js';
import { DIFFICULTIES } from '../bonus/data.js';

const SEEDS = [101, 202, 303, 404, 505];

function run({ diff, seed, auto = true, idle = false }) {
  const obs = new ObserverProtocol();
  if (auto) obs.setAutoPilot(true);
  const e = new DodgeEngine({ difficulty: diff, seed, observer: obs });
  let steps = 0;
  while (e.state !== 'victory' && e.state !== 'defeat' && steps < 60 * 600) {
    obs.syncEngine(e, 1 / 60);
    if (e.state === 'dialogue') {
      e.stepDialogue(1 / 60);
      if (e.dialogue?.done) e._afterDialogue();
      continue;
    }
    if (e.state === 'command') {
      if (auto) obs.autoCommand(e);
      else e.chooseAct('endure');
      continue;
    }
    const inp = auto ? obs.autoInput(e, 1 / 60) : (idle ? { x: 0, y: 0 } : { x: Math.sin(e.time * 2.1), y: Math.cos(e.time * 1.7) });
    e.step(1 / 60, inp);
    steps++;
  }
  return { state: e.state, round: e.round, hits: e.stats.hits, micro: obs.microPhases,
    guards: e.stats.guards, score: e.scoreNow(), assisted: e.assisted };
}

console.log('=== 回响审判 · 自动躲避 AI 压测 ===\n');
let failed = 0;
for (const d of DIFFICULTIES) {
  let win = 0, hits = 0, micro = 0, rounds = 0;
  for (const seed of SEEDS) {
    const r = run({ diff: d.id, seed, auto: true });
    if (r.state === 'victory') win++;
    hits += r.hits; micro += r.micro; rounds += r.round;
    console.log(`  [${d.name}] seed ${seed}: ${r.state === 'victory' ? '通关' : '失守'}  回合 ${r.round}  命中 ${r.hits}  微相位 ${r.micro}`);
  }
  const avgHits = hits / SEEDS.length;
  console.log(`  → ${d.name}：通关 ${win}/${SEEDS.length}，平均命中 ${avgHits.toFixed(1)}，平均微相位 ${(micro / SEEDS.length).toFixed(1)}，平均回合 ${(rounds / SEEDS.length).toFixed(1)}\n`);
  if (d.id === 'easy' || d.id === 'normal' || d.id === 'hard') {
    if (win < SEEDS.length || avgHits > 3) { console.error(`  ✗ ${d.name} 自动躲避 AI 未达标`); failed++; }
  } else {
    if (win < 4 || avgHits > 3) { console.error('  ✗ 审判级自动躲避 AI 未达标'); failed++; }
  }
}

// 不做任何躲避的对照：简单版应能撑较久，审判级应迅速失守（证明难度确实拉开）
for (const diff of ['easy', 'judgement']) {
  const r = run({ diff, seed: 303, auto: false, idle: true });
  console.log(`  [对照·静止不动] ${diff}: 回合 ${r.round}  命中 ${r.hits}  ${r.state}`);
  if (diff === 'easy') assert.ok(r.round >= 2, '简单版应允许一定容错');
  if (diff === 'judgement') assert.ok(r.state === 'defeat' && r.round <= 4, '审判级静止应迅速落败');
}

if (failed) { console.error(`\n${failed} 项未达标`); process.exitCode = 1; }
else console.log('结果：自动躲避 AI 全难度达标');
