// 回响审判 · 躲避球 —— 战斗引擎
// 纯逻辑、确定性随机；心形运动与弹幕推进均为可复现纯函数，供自动躲避 AI 共用。
import { RNG } from '../js/rng.js';
import { ARENA, SOUL_BASE, DIFFICULTY_MAP, DIFFICULTIES, BOSSES, BOSS_MAP, ENDLESS, ACTS } from './data.js';
import { ATTACK_MAP, spawnBall, spawnHazard, hazardHit } from './patterns.js';

const W = ARENA.w, H = ARENA.h;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- 与 AI 共用的心形运动一步 ----
export function stepSoulMotion(s, input, dt, opts = {}) {
  const speed = SOUL_BASE.speed * (opts.speedMult || 1);
  const acc = opts.accel || 20;
  let ix = clamp(input.x || 0, -1, 1), iy = clamp(input.y || 0, -1, 1);
  const len = Math.hypot(ix, iy);
  if (len > 1) { ix /= len; iy /= len; }
  if (s.mode === 'blue') {
    const targetVx = ix * speed;
    s.vx += (targetVx - s.vx) * Math.min(1, dt * acc);
    s.vy += SOUL_BASE.gravity * dt;
    if (input.jump && s.jumps > 0) {
      s.vy = -SOUL_BASE.jump;
      s.jumps--;
      s.onGround = false;
    }
    s.onGround = false;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.y >= H - 9 - s.radius) {
      s.y = H - 9 - s.radius;
      s.vy = 0;
      s.onGround = true;
      s.jumps = opts.doubleJump ? 2 : 1;
    }
  } else {
    s.vx += (ix * speed - s.vx) * Math.min(1, dt * acc);
    s.vy += (iy * speed - s.vy) * Math.min(1, dt * acc);
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (opts.noClip) return;
  }
  if (!opts.noClip) {
    s.x = clamp(s.x, 6 + s.radius, W - 6 - s.radius);
    s.y = clamp(s.y, 6 + s.radius, H - 6 - s.radius);
  }
}

// ---- 与 AI 共用的单颗弹幕推进一步 ----
export function stepBullet(b, dt, player, diff, freeze = false) {
  if (freeze) { b.age += dt; return false; }
  b.age += dt;
  const fake = b.kind === 'fake';
  if (fake && b.data.burstAt && !b.data.bursted && b.age >= b.data.burstAt) {
    b.data.bursted = true;
    b.vx *= b.data.burst || 1.8;
    b.vy *= b.data.burst || 1.8;
  }
  if (b.kind === 'homing' || b.kind === 'well') {
    const dx = player.x - b.x, dy = player.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const spd = Math.hypot(b.vx, b.vy) || 60;
    const turn = (b.data.turn || 1.1) * dt * (b.kind === 'well' ? 0.55 : 1);
    const nx = b.vx / (spd || 1) + (dx / d) * turn;
    const ny = b.vy / (spd || 1) + (dy / d) * turn;
    const nl = Math.hypot(nx, ny) || 1;
    b.vx = nx / nl * spd;
    b.vy = ny / nl * spd;
    if (b.kind === 'well') {
      const cx = W / 2 - b.x, cy = H / 2 - b.y;
      const cd = Math.hypot(cx, cy) || 1;
      b.vx += cx / cd * (b.data.grav || 60) * dt;
      b.vy += cy / cd * (b.data.grav || 60) * dt;
    }
  }
  if (b.kind === 'bounce') {
    b.vy += (b.data.grav || 135) * dt;
  }
  if (b.data.waveAmp) {
    b.y = b.data.baseY + Math.sin(b.age * b.data.waveFreq + b.data.phase) * b.data.waveAmp;
  }
  if (b.data.wobble) {
    b.x += Math.sin(b.age * 3.2 + b.data.phase) * b.data.wobble * dt;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;

  let bounced = false;
  const bounceKind = b.kind === 'bounce' || b.kind === 'wall';
  if (bounceKind) {
    if (b.x < 7 + b.r) { b.x = 7 + b.r; b.vx = Math.abs(b.vx); bounced = true; }
    else if (b.x > W - 7 - b.r) { b.x = W - 7 - b.r; b.vx = -Math.abs(b.vx); bounced = true; }
    if (b.kind === 'bounce') {
      if (b.y < 7 + b.r) { b.y = 7 + b.r; b.vy = Math.abs(b.vy) * 0.94; bounced = true; }
      if (b.y > H - 7 - b.r) {
        b.y = H - 7 - b.r;
        b.vy = -Math.abs(b.vy) * 0.88;
        if (Math.abs(b.vy) < 24) b.vy = -44;
        bounced = true;
      }
    } else if (b.y < -b.r * 3 || b.y > H + b.r * 3) {
      return true; // 水平折墙球越出上下边界后回收
    }
    if (bounced) b.bounces++;
  }
  const pad = b.r * 3 + 16;
  if (b.age > b.life || b.x < -pad || b.x > W + pad || b.y < -pad || b.y > H + pad) return true;
  return false;
}

export function bulletHits(b, x, y, hitRadius) {
  const dx = b.x - x, dy = b.y - y;
  const rr = b.r * 0.78 + hitRadius; // 视觉球略大于真实判定，手感更公平
  return dx * dx + dy * dy <= rr * rr;
}

export class DodgeEngine {
  constructor({ difficulty = 'normal', bossId = null, endless = false, seed = null, observer = null } = {}) {
    this.diff = DIFFICULTY_MAP[difficulty] || DIFFICULTY_MAP.normal;
    this.endless = endless || bossId === 'endless';
    this.bosses = this.endless ? [ENDLESS] : (bossId ? [BOSS_MAP[bossId]] : BOSSES);
    this.rng = new RNG(seed ?? (Date.now() ^ 0x9e3779b9));
    this.ob = observer;
    this.maxBullets = this.diff.id === 'easy' ? 120 : 260;
    this.reset();
  }

  reset() {
    const d = this.diff;
    this.state = 'dialogue';
    this.time = 0;
    this.round = 0;
    this.actIndex = 0;
    this.attackIndex = 0;
    this.act = 'endure';
    this.commandSel = 0;
    this.events = [];
    this.bullets = [];
    this.hazards = [];
    this.shots = [];
    this.particles = [];
    this.effects = [];
    this.attack = null;
    this.attackBanner = null;
    this.transition = 0;
    this.slowAccum = 0;
    this.stats = {
      hits: 0, perfectRounds: 0, guards: 0, counterShots: 0, counterHits: 0,
      damageToBoss: 0, rounds: 0, score: 0, dodges: 0, exposures: 0,
    };
    this.player = {
      x: W / 2, y: H / 2, vx: 0, vy: 0,
      radius: SOUL_BASE.radius,
      hitRadius: SOUL_BASE.hitRadius * d.hitbox,
      mode: 'red', onGround: false, jumps: 1,
      hp: d.hp, maxHp: d.hp, kr: 0, krTick: 0,
      invuln: 0, guardCharges: 0, guardWindow: 0,
      counterCd: 0, speedMult: 1,
    };
    const first = this.bosses[0];
    this.boss = {
      ...first,
      hp: Math.round(first.hp * d.bossHp),
      maxHp: Math.round(first.hp * d.bossHp),
      phase: 1,
      cycleIdx: 0,
      phase2Said: false,
    };
    this.dialogue = { lines: first.intro.slice(), idx: 0, charIdx: 0, done: false };
    this.assisted = false;
    this.assistFlags = [];
    this.emit('bossChange', { boss: first });
    this.emit('dialogue', { lines: this.dialogue.lines });
  }

  markAssist(flag) {
    this.assisted = true;
    if (flag && !this.assistFlags.includes(flag)) this.assistFlags.push(flag);
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drainEvents() { const out = this.events; this.events = []; return out; }

  setSoulMode(mode) {
    const p = this.player;
    if (p.mode === mode) return;
    p.mode = mode;
    p.vy = 0;
    p.onGround = mode === 'blue' && p.y >= H - 9 - p.radius;
    p.jumps = mode === 'blue' ? (this.diff.doubleJump ? 2 : 1) : 0;
    this.emit('soulMode', { mode });
  }

  // 对话打字机推进（每帧调用）；返回是否全部结束
  stepDialogue(dt) {
    const dlg = this.dialogue;
    if (!dlg || dlg.done) return true;
    const line = dlg.lines[dlg.idx] || '';
    const cps = this.ob?.flags.autoDialogue ? 120 : 42;
    dlg.charIdx = Math.min(line.length, dlg.charIdx + Math.max(1, dt * cps));
    if (dlg.charIdx >= line.length) {
      dlg.hold = (dlg.hold || 0) + dt;
      if (dlg.hold >= 0.42 || this.ob?.flags.autoDialogue) {
        dlg.hold = 0;
        dlg.idx++;
        dlg.charIdx = 0;
        if (dlg.idx >= dlg.lines.length) {
          dlg.done = true;
          this.state = 'command';
          this.commandSel = 0;
          this.emit('command', {});
          return true;
        }
        this.emit('line', { text: dlg.lines[dlg.idx] });
      }
    }
    return false;
  }

  skipDialogue() {
    if (this.state !== 'dialogue' || !this.dialogue) return false;
    const dlg = this.dialogue;
    if (dlg.charIdx < (dlg.lines[dlg.idx] || '').length) {
      dlg.charIdx = (dlg.lines[dlg.idx] || '').length;
      return true;
    }
    dlg.idx++;
    dlg.charIdx = 0;
    if (dlg.idx >= dlg.lines.length) {
      dlg.done = true;
      this.state = 'command';
      this.commandSel = 0;
      this.emit('command', {});
    } else this.emit('line', { text: dlg.lines[dlg.idx] });
    return true;
  }

  moveCommand(dir) {
    if (this.state !== 'command') return;
    this.commandSel = (this.commandSel + dir + ACTS.length) % ACTS.length;
  }

  chooseAct(id) {
    if (this.state !== 'command') return false;
    const idx = ACTS.findIndex(a => a.id === id);
    if (idx < 0) return false;
    this.commandSel = idx;
    return this.confirmCommand();
  }

  confirmCommand() {
    if (this.state !== 'command') return false;
    const act = ACTS[this.commandSel];
    this.act = act.id;
    this.emit('actChosen', { id: act.id });
    if (act.id === 'yield') {
      this.state = 'defeat';
      this.emit('defeat', { reason: 'yield', score: this.scoreNow() });
      return true;
    }
    const p = this.player;
    if (act.id === 'guard') {
      p.guardCharges = 1;
      p.guardWindow = 0;
      p.hp = Math.max(1, p.hp - 1); // 护盾的代价
    }
    return this.beginAttack();
  }

  // 选招：按幕次/阶段/难度加权，避免连续重复
  pickAttack() {
    const b = this.boss;
    let pool = this.bosses.length === 1 ? ENDLESS.attacks : b.attacks.filter(id => {
      const a = ATTACK_MAP[id];
      if (!a) return false;
      return this.round < 2 ? a.phase <= 1 : (this.round < 4 || this.diff.id === 'easy' ? a.phase <= 2 : true);
    });
    if (!pool.length) pool = b.attacks;
    const recent = this.recentAttacks || (this.recentAttacks = []);
    const candidates = pool.filter(id => !recent.includes(id));
    const list = candidates.length ? candidates : pool;
    const id = this.rng.pick(list);
    recent.push(id);
    if (recent.length > 3) recent.shift();
    return id;
  }

  beginAttack(forceId = null) {
    const id = forceId || this.pickAttack();
    const def = ATTACK_MAP[id];
    if (!def) return false;
    this.round++;
    this.stats.rounds++;
    this.bullets.length = 0;
    this.hazards.length = 0;
    this.shots.length = 0;
    this.setSoulMode('red');
    this.player.guardWindow = 0;
    const tele = 0.42 * this.diff.telegraph;
    const dur = def.dur * this.diff.attackTime * (this.endless ? Math.min(1.5, 1 + this.round * 0.035) : 1);
    this.attack = { id, def, t: 0, dur, st: {}, tele, started: false };
    this.attackBanner = { name: def.name, en: def.en, t: 0, max: 1.15 * this.diff.telegraph };
    this.state = 'attack';
    this.roundHits = 0;
    this.emit('attackStart', { id, name: def.name, en: def.en, round: this.round });
    return true;
  }

  // 手动/自动格挡：短暂窗口内挡下即将命中的球
  triggerGuard() {
    const p = this.player;
    if (this.state !== 'attack' || p.guardCharges <= 0) return false;
    p.guardCharges = 0;
    p.guardWindow = 0.24;
    p.invuln = Math.max(p.invuln, 0.32);
    this.stats.guards++;
    this.effects.push({ kind: 'guard', x: p.x, y: p.y, t: 0, max: 0.32 });
    for (const b of this.bullets) {
      const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 52) {
        b.vx += dx / d * 120;
        b.vy += dy / d * 120;
        b.deflected = true;
      }
    }
    this.emit('guard', {});
    return true;
  }

  // 反击：向最近的球或 Boss 掷出一枚回响光弹
  triggerCounter() {
    const p = this.player;
    if (this.state !== 'attack') return false;
    if (this.ob?.flags.infCounter) p.counterCd = 0;
    if (p.counterCd > 0) return false;
    p.counterCd = this.diff.counterCd * (this.ob?.flags.rapidCounter ? 0.45 : 1);
    let tx = W / 2, ty = 7;
    let best = Infinity;
    for (const b of this.bullets) {
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < best && d < 82) { best = d; tx = b.x; ty = b.y; }
    }
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1;
    this.shots.push({ x: p.x, y: p.y, vx: dx / d * 260, vy: dy / d * 260, life: 1.6, age: 0 });
    this.stats.counterShots++;
    this.emit('counter', {});
    return true;
  }

  _hit(dmg = 1) {
    const p = this.player;
    if (p.invuln > 0 || this.ob?.flags.god) return false;
    p.hp -= dmg;
    p.invuln = 0.62;
    p.kr = Math.min(4, p.kr + this.diff.kr);
    this.stats.hits++;
    this.roundHits++;
    this.effects.push({ kind: 'hit', x: p.x, y: p.y, t: 0, max: 0.4 });
    this.emit('hit', { hp: p.hp });
    if (p.hp <= 0) {
      p.hp = 0;
      this.state = 'defeat';
      this.emit('defeat', { reason: 'hp', score: this.scoreNow() });
    }
    return true;
  }

  scoreNow() {
    const base = this.round * 120 + this.stats.counterHits * 35 + this.stats.perfectRounds * 80
      + (this.state === 'victory' ? 1200 * this.bosses.length : 0);
    return Math.round(base * this.diff.scoreMult * (this.ob?.flags.scoreMult || 1));
  }

  _updateBullets(dt) {
    const p = this.player;
    const d = this.diff;
    const freeze = !!this.ob?.flags.freezeBullets;
    const small = this.ob?.flags.smallHit ? 0.72 : (this.ob?.flags.autoPilot ? 0.85 : 1);
    const hitR = p.hitRadius * small;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const wasSplit = b.kind === 'split' && !b.data.didSplit;
      const remove = stepBullet(b, dt, p, d, freeze);
      if (wasSplit && b.age >= (b.data.splitAt || 0.8)) {
        b.data.didSplit = true;
        const n = b.data.count || 3;
        for (let k = 0; k < n; k++) {
          const a = Math.atan2(b.vy, b.vx) + (k - (n - 1) / 2) * 0.62;
          spawnBall(this, { x: b.x, y: b.y, vx: Math.cos(a) * 124, vy: Math.sin(a) * 124,
            r: 3.7, color: COL_SHARD, kind: 'wall', life: 4, noScale: false });
        }
        this.bullets.splice(i, 1);
        continue;
      }
      if (b.kind === 'phase' && !freeze) {
        if (b.data.wait > 0) b.data.wait -= dt;
        else if (b.data.leaps > 0 && (!b.data.leapCd || (b.data.leapCd -= dt) <= 0)) {
          b.data.leaps--;
          b.data.leapCd = 0.42;
          const d0 = Math.hypot(p.x - b.x, p.y - b.y) || 1;
          b.x = p.x - (p.x - b.x) / d0 * Math.max(34, d0 - 46);
          b.y = p.y - (p.y - b.y) / d0 * Math.max(34, d0 - 46);
          this.effects.push({ kind: 'phase', x: b.x, y: b.y, t: 0, max: 0.25 });
        }
      }
      if (remove) { this.bullets.splice(i, 1); continue; }
      if (bulletHits(b, p.x, p.y, hitR)) {
        // 自动格挡 / 手动格挡窗口
        if (p.guardCharges > 0 && (this.ob?.flags.autoGuard || p.guardWindow > 0)) {
          if (!this.ob?.flags.autoGuard) p.guardCharges = 0;
          else p.guardCharges = 1; // 外挂自动格挡无限次
          this._deflectBullet(b);
          this.stats.guards++;
          this.effects.push({ kind: 'guard', x: p.x, y: p.y, t: 0, max: 0.28 });
          this.emit('guard', {});
          continue;
        }
        this.stats.exposures++;
        if (this._hit(1)) b.hitPlayer = true;
        if (b.hitPlayer && b.kind !== 'wall') { this.bullets.splice(i, 1); }
        else if (b.hitPlayer) b.hitCooldown = 0.5;
      }
      if (b.hitCooldown > 0) b.hitCooldown -= dt;
    }
  }

  _deflectBullet(b) {
    const dx = b.x - this.player.x, dy = b.y - this.player.y, d = Math.hypot(dx, dy) || 1;
    b.vx = dx / d * 150; b.vy = dy / d * 150;
    b.deflected = true;
  }

  _updateHazards(dt) {
    const p = this.player;
    const small = this.ob?.flags.smallHit ? 0.72 : (this.ob?.flags.autoPilot ? 0.85 : 1);
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.t += dt;
      if (h.t >= h.warn + h.active) { this.hazards.splice(i, 1); continue; }
      if (h.t >= h.warn && hazardHit(h, p.x, p.y, p.hitRadius * small)) {
        if (p.guardCharges > 0 && (this.ob?.flags.autoGuard || p.guardWindow > 0)) {
          if (!this.ob?.flags.autoGuard) p.guardCharges = 0;
          this.emit('guard', {});
          continue;
        }
        this.stats.exposures++;
        this._hit(1);
      }
    }
  }

  _updateShots(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.y <= 8 || s.age > s.life || s.x < 6 || s.x > W - 6) {
        if (s.y <= 8) {
          const dmg = this.diff.id === 'easy' ? 7 : this.diff.id === 'judgement' ? 4 : 5;
          this.boss.hp = Math.max(0, this.boss.hp - dmg);
          this.stats.damageToBoss += dmg;
          this.stats.counterHits++;
          this.effects.push({ kind: 'bossHit', x: s.x, y: 8, t: 0, max: 0.3 });
          this.emit('bossHit', { dmg });
        }
        this.shots.splice(i, 1);
      }
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].t += dt;
      if (this.effects[i].t >= this.effects[i].max) this.effects.splice(i, 1);
    }
  }

  endAttack() {
    const p = this.player;
    const d = this.diff;
    this.bullets.length = 0;
    this.hazards.length = 0;
    this.shots.length = 0;
    this.attackBanner = null;
    this.setSoulMode('red');
    if (this.roundHits === 0) this.stats.perfectRounds++;
    const heal = this.act === 'endure' ? 1 : 0;
    if (heal) p.hp = Math.min(p.maxHp, p.hp + heal);
    // 躲过一回合，对方耐力自然消耗
    const natural = Math.max(6, Math.round(this.boss.maxHp / (this.endless ? 9 : 6)));
    this.boss.hp = Math.max(0, this.boss.hp - natural);
    this.stats.damageToBoss += natural;

    // Boss 阶段演出
    if (!this.boss.phase2Said && this.boss.hp <= this.boss.maxHp * 0.48) {
      this.boss.phase2Said = true;
      this.boss.phase = 2;
      this.startDialogue([this.boss.phase2], 'command');
      this.emit('phase2', { boss: this.boss.name });
      return;
    }
    if (this.boss.hp <= 0) {
      this.startDialogue([this.boss.defeat], 'nextBoss');
      this.emit('bossDefeated', { name: this.boss.name });
      return;
    }
    const lines = this.boss.cycle.length ? [this.boss.cycle[this.boss.cycleIdx % this.boss.cycle.length]] : [];
    this.boss.cycleIdx++;
    this.startDialogue(lines, 'command');
  }

  startDialogue(lines, next = 'command') {
    this.dialogue = { lines: lines.slice(), idx: 0, charIdx: 0, done: false, next };
    this.state = 'dialogue';
    if (lines.length) this.emit('dialogue', { lines: this.dialogue.lines });
    else this._afterDialogue();
  }

  _afterDialogue() {
    const n = this.dialogue?.next || 'command';
    if (n === 'nextBoss') {
      this.actIndex++;
      if (this.actIndex >= this.bosses.length) {
        this.state = 'victory';
        this.emit('victory', { score: this.scoreNow(), stats: { ...this.stats } });
        return;
      }
      const nb = this.bosses[this.actIndex];
      this.boss = { ...nb, hp: Math.round(nb.hp * this.diff.bossHp), maxHp: Math.round(nb.hp * this.diff.bossHp),
        phase: 1, cycleIdx: 0, phase2Said: false };
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + (this.diff.id === 'easy' ? 8 : 3));
      this.player.kr = 0;
      this.recentAttacks = [];
      this.emit('bossChange', { boss: nb });
      this.startDialogue(nb.intro.slice(), 'command');
    } else {
      this.state = 'command';
      this.commandSel = 0;
      this.emit('command', {});
    }
  }

  step(dt, input = {}) {
    if (this.state === 'victory' || this.state === 'defeat') return;
    this.time += dt;
    const p = this.player;
    const ob = this.ob;
    const flags = ob?.flags || {};
    const timeScale = flags.freezeBullets ? 1 : (flags.timeScale || 1) * (1 - (flags.slowTime || 0));
    const simDt = Math.min(0.05, dt) * timeScale;

    if (p.invuln > 0) p.invuln -= simDt;
    if (p.guardWindow > 0) p.guardWindow -= simDt;
    if (p.counterCd > 0) p.counterCd -= simDt;
    // KR 回响侵蚀：受击后持续掉血，但不会单独致死
    if (p.kr > 0) {
      p.krTick += simDt;
      if (p.krTick >= 0.75) {
        p.krTick = 0;
        p.kr = Math.max(0, p.kr - 1);
        if (p.hp > 1) {
          p.hp--;
          this.emit('krTick', { hp: p.hp });
          if (p.hp <= 0) { this.state = 'defeat'; this.emit('defeat', { reason: 'kr', score: this.scoreNow() }); return; }
        }
      }
    }

    if (this.state === 'dialogue') {
      this.stepDialogue(simDt);
      this._updateParticles(simDt);
      if (this.dialogue?.done) this._afterDialogue();
      return;
    }
    if (this.state === 'command') {
      stepSoulMotion(p, { x: 0, y: 0 }, simDt, {});
      this._updateParticles(simDt);
      return;
    }
    if (this.state !== 'attack') return;

    const a = this.attack;
    if (!a) { this.endAttack(); return; }
    a.t += simDt;
    if (this.attackBanner) {
      this.attackBanner.t += dt;
      if (this.attackBanner.t >= this.attackBanner.max) this.attackBanner = null;
    }
    if (a.t >= a.tele) {
      if (!a.started) {
        a.started = true;
        a.def.start?.(this);
      }
      const effDur = a.dur - a.tele;
      const runDt = Math.min(simDt, Math.max(0, a.dur - a.t));
      a.def.run(this, {
        t: a.t - a.tele, dt: runDt, dur: effDur,
        st: a.st, diff: this.diff,
        dens: this.diff.density * (this.endless ? 1 + this.round * 0.02 : 1) * (this.boss.phase === 2 ? 1.12 : 1),
        spd: this.diff.bulletSpeed * (this.boss.phase === 2 ? 1.08 : 1),
      });
      stepSoulMotion(p, input, simDt, {
        speedMult: p.speedMult * (flags.openWorld ? 1.25 : 1),
        doubleJump: this.diff.id !== 'judgement',
        noClip: !!flags.noClip,
      });
      this._updateBullets(simDt);
      this._updateHazards(simDt);
      this._updateShots(simDt);
    }
    this._updateParticles(simDt);
    if (a.t >= a.dur) {
      a.def.end?.(this);
      this.endAttack();
    }
  }
}

const COL_SHARD = '#ffd166';
