// 回响审判 · 躲避球 2.0 —— 36 种发射器原语 + 52 种具名招式 + 无限随机组合
// 无剧情连续模式：所有招式几何上均留有可背板的安全通道。
import { ARENA } from './data.js';

const W = ARENA.w, H = ARENA.h;
const TAU = Math.PI * 2;
const C = {
  white: '#f4f8ff', rose: '#ff9ec7', cyan: '#7ce7ff', gold: '#ffd166',
  red: '#ff5f6d', violet: '#c9a4ff', mint: '#8ef5c2', orange: '#ffae4d',
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function spawnBall(e, o) {
  if (e.bullets.length >= e.maxBullets) return null;
  const b = {
    x: o.x, y: o.y, vx: (o.vx || 0), vy: (o.vy || 0),
    r: o.r || 4.2, color: o.color || C.white,
    kind: o.kind || 'normal', life: o.life || 8, age: 0, bounces: 0,
    data: o.data ? { ...o.data } : {}, counted: false, hitCooldown: 0,
    spawnGrace: 0.05, // 边缘贴脸生成宽限，杜绝「同帧生成即命中」的不可躲避伤害
  };
  e.bullets.push(b);
  return b;
}
export function spawnHazard(e, o) {
  const h = {
    kind: o.kind, warn: 0.6,
    active: o.active ?? 0.45, t: 0,
    pos: o.pos ?? 0, axis: o.axis ?? 'h', side: o.side ?? 'bottom',
    thickness: o.thickness ?? 9, gapX: o.gapX ?? -1, gapW: o.gapW ?? 48,
    x: o.x ?? 0, y: o.y ?? 0, tx: o.tx ?? 0, ty: o.ty ?? 0,
    r: o.r ?? 20, pull: o.pull ?? 110, used: false,
  };
  h.warn = (o.warn ?? 0.6) * (o.rawWarn ? 1 : (e.diff.telegraph || 1));
  e.hazards.push(h);
  return h;
}
export function spawnPickup(e, o) {
  if (e.pickups.length >= 24) return;
  const rate = Math.max(0, Math.min(1, e.challenge?.dropRate ?? 1));
  if (rate <= 0 || (rate < 1 && !e.rng.chance(rate))) return;
  e.pickups.push({ kind: o.kind || 'star', x: o.x, y: o.y, r: 5.2, age: 0, life: o.life || 7 });
}

// 预测封锁幕 tt 秒后的幕线与唯一缺口中心（与引擎推进规则严格同构，供 AI 仿真与渲染共用）
export function blockadeStateAt(h, tt) {
  const activeNow = h.t >= h.warn;
  const remWarn = activeNow ? 0 : Math.max(0, h.warn - h.t);
  const span = h.axis === 'v' ? H : W;
  const lo = h.gapW * 0.5 + 8, hi = span - h.gapW * 0.5 - 8;
  const gap = clamp(h.gap + h.gapDir * h.gapSpeed * (remWarn * 0.35 + Math.max(0, tt - remWarn)), lo, hi);
  const pos = h.pos + h.dir * h.speed * Math.max(0, tt - remWarn);
  return { pos, gap, active: activeNow || tt >= remWarn, half: h.gapW * 0.5, thickness: h.thickness || 10 };
}

export function hazardHit(h, x, y, rad) {
  if (h.kind === 'blockade') {
    if (h.t < h.warn) return false;
    const perp = h.axis === 'v' ? x : y;
    const along = h.axis === 'v' ? y : x;
    return Math.abs(perp - h.pos) < h.thickness * 0.5 + rad
      && Math.abs(along - h.gap) > h.gapW * 0.5 - rad;
  }
  if (h.t < h.warn || h.kind === 'portal' || h.kind === 'gravity') return false;
  if (h.kind === 'laser') {
    if (h.axis === 'h') return Math.abs(y - h.pos) < h.thickness * 0.5 + rad;
    return Math.abs(x - h.pos) < h.thickness * 0.5 + rad;
  }
  if (h.kind === 'spike') {
    const band = 18;
    const inY = h.side === 'bottom' ? y > H - band - rad : y < band + rad;
    if (!inY) return false;
    if (h.gapX < 0) return true;
    return Math.abs(x - h.gapX) > h.gapW * 0.5 - rad;
  }
  return false;
}

function tick(c, key, interval) {
  const iv = Math.max(0.038, interval / c.dens);
  const st = c.st;
  const last = st[key] ?? -iv;
  if (c.t - last < iv) return false;
  st[key] = last < 0 ? 0 : last + iv;
  if (c.t - st[key] > iv * 1.6) st[key] = c.t;
  return true;
}
const edge = (side, at = 0.5, inset = 8) =>
  side === 'top' ? { x: at * W, y: -inset }
    : side === 'bottom' ? { x: at * W, y: H + inset }
      : side === 'left' ? { x: -inset, y: at * H }
        : { x: W + inset, y: at * H };
const aim = (x, y, tx, ty, spd) => {
  const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy) || 1;
  return { vx: dx / d * spd, vy: dy / d * spd };
};
const B = (e, o) => spawnBall(e, { ...o, vx: (o.vx || 0) * e.speedNow, vy: (o.vy || 0) * e.speedNow });

// ===================== 36 种发射器原语 =====================
export const PRIMITIVES = {
  rain(c) {
    if (tick(c, 'rain', 0.26)) {
      const x = c.rng.range(16, W - 16);
      const v = aim(x, -8, c.p.x + c.rng.range(-54, 54), c.p.y + 55, 90);
      B(c.e, { x, y: -8, vx: v.vx, vy: Math.max(55, v.vy), r: 4.3, color: C.white,
        data: { wobble: c.rng.range(-16, 16), phase: c.rng.range(0, TAU) } });
    }
  },
  hail(c) {
    if (tick(c, 'hail', 0.34)) {
      for (let i = 0; i < 2; i++) {
        const x = c.rng.range(-10, W + 10);
        B(c.e, { x, y: -8, vx: c.rng.range(-55, 10), vy: c.rng.range(95, 135), r: 3.8, color: C.cyan });
      }
    }
  },
  wallToss(c) {
    if (tick(c, 'wall', 0.42)) {
      const left = c.rng.chance(0.5), y = c.rng.range(20, H - 20);
      const p = edge(left ? 'left' : 'right', y / H, 6);
      B(c.e, { ...p, vx: (left ? 1 : -1) * 126, vy: (c.p.y - y) * 0.55 + c.rng.range(-30, 30),
        r: 4.5, color: C.cyan, kind: 'wall' });
    }
  },
  wallCross(c) {
    if (tick(c, 'wcross', 0.65)) {
      const y1 = c.rng.range(20, H - 20), y2 = c.rng.range(20, H - 20);
      B(c.e, { x: -6, y: y1, vx: 132, vy: 0, r: 4.2, color: C.white, kind: 'wall' });
      B(c.e, { x: W + 6, y: y2, vx: -132, vy: 0, r: 4.2, color: C.white, kind: 'wall' });
    }
  },
  spiral(c) {
    if (tick(c, 'spiral', 0.11)) {
      const arms = c.arms || 3, a0 = c.t * (c.spin || 2.2);
      for (let i = 0; i < arms; i++) {
        const a = a0 + i * TAU / arms;
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 98, vy: Math.sin(a) * 98, r: 3.7, color: C.cyan });
      }
    }
  },
  doubleSpiral(c) {
    if (tick(c, 'dblsp', 0.13)) {
      for (let i = 0; i < 4; i++) {
        const a = c.t * 2.6 + i * TAU / 4;
        const b = -c.t * 2.6 + i * TAU / 4;
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 94, vy: Math.sin(a) * 94, r: 3.6, color: C.cyan });
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(b) * 94, vy: Math.sin(b) * 94, r: 3.6, color: C.rose });
      }
    }
  },
  ring(c) {
    if (tick(c, 'ring', 0.85)) {
      const n = Math.round((c.n || 14) * Math.min(1.5, c.dens));
      const off = (c.st.ringNo = (c.st.ringNo || 0) + 1) % 2 ? 0 : Math.PI / n;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + off;
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 84, vy: Math.sin(a) * 84, r: 3.9, color: C.violet });
      }
    }
  },
  ringGap(c) {
    if (tick(c, 'rgap', 0.95)) {
      const n = Math.round(16 * Math.min(1.4, c.dens));
      const gap = c.rng.int(0, n - 1), off = c.rng.range(0, TAU);
      for (let i = 0; i < n; i++) {
        if ((i + 1) % n === gap || (i + 2) % n === gap) continue;
        const a = i / n * TAU + off;
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 92, vy: Math.sin(a) * 92, r: 4.0, color: C.gold });
      }
    }
  },
  crossfire(c) {
    if (tick(c, 'cross', 0.78)) {
      const gap = c.rng.range(32, H - 32);
      for (let i = 0; i < 9; i++) {
        const y = i / 8 * H;
        if (Math.abs(y - gap) < 22) continue;
        B(c.e, { x: -6, y, vx: 130, vy: 0, r: 4.0, color: C.white, kind: 'wall' });
        B(c.e, { x: W + 6, y: H - y, vx: -130, vy: 0, r: 4.0, color: C.white, kind: 'wall' });
      }
    }
  },
  sweep(c) {
    if (tick(c, 'sweep', 0.86)) {
      const fromLeft = Math.floor((c.st.sw = (c.st.sw || 0) + 1) / 3) % 2 === 0;
      const gap = c.rng.range(34, H - 34), half = Math.max(22, 34 / c.dens);
      for (let y = 6; y < H; y += 20 / Math.min(1.4, c.dens)) {
        if (Math.abs(y - gap) < half) continue;
        B(c.e, { x: fromLeft ? -6 : W + 6, y, vx: (fromLeft ? 1 : -1) * 138, vy: c.rng.range(-8, 8),
          r: 4.0, color: C.violet, life: 5 });
      }
    }
  },
  twin(c) {
    if (tick(c, 'twin', 0.54)) {
      const gap = c.rng.range(50, H - 50), half = Math.max(18, 30 / c.dens);
      for (const dy of [-half, half]) {
        const y = clamp(gap + dy, 12, H - 12);
        B(c.e, { x: -6, y, vx: 124, vy: 0, r: 4.4, color: C.rose, kind: 'wall' });
        B(c.e, { x: W + 6, y: H - y, vx: -124, vy: 0, r: 4.4, color: C.rose, kind: 'wall' });
      }
    }
  },
  bounce(c) {
    if (tick(c, 'bounce', 0.58)) {
      B(c.e, { x: c.rng.range(28, W - 28), y: -6, vx: c.rng.range(-76, 76), vy: 20,
        r: 6.0, color: C.gold, kind: 'bounce', life: 8, data: { grav: 135 } });
    }
  },
  split(c) {
    if (tick(c, 'split', 0.85)) {
      const fromLeft = c.rng.chance(0.5), y = c.rng.range(24, H - 24);
      B(c.e, { x: fromLeft ? -6 : W + 6, y, vx: (fromLeft ? 1 : -1) * 96, vy: (c.p.y - y) * 0.22,
        r: 7.0, color: C.gold, kind: 'split', life: 5, data: { splitAt: 0.65 + c.rng.range(0, 0.3), count: c.dens > 1.15 ? 4 : 3 } });
    }
  },
  chainSplit(c) {
    if (tick(c, 'csplit', 1.15)) {
      const x = c.rng.range(30, W - 30);
      B(c.e, { x, y: -8, vx: c.rng.range(-30, 30), vy: 64, r: 7.4, color: C.orange,
        kind: 'split', life: 6, data: { splitAt: 0.75, count: 3, chain: 2 } });
    }
  },
  homing(c) {
    if (tick(c, 'homing', 0.60)) {
      const p = edge(c.rng.pick(['top', 'left', 'right']), c.rng.range(0.12, 0.88), 8);
      const v = aim(p.x, p.y, c.p.x, c.p.y, 72);
      B(c.e, { ...p, vx: v.vx, vy: v.vy, r: 4.6, color: C.red, kind: 'homing', life: 7, data: { turn: 1.3 } });
    }
  },
  swarm(c) {
    if (tick(c, 'swarm', 1.0)) {
      const side = c.rng.pick(['top', 'left', 'right', 'bottom']);
      for (let i = 0; i < 5; i++) {
        const p = edge(side, (i + 0.5) / 5, 8);
        const v = aim(p.x, p.y, c.p.x + c.rng.range(-20, 20), c.p.y + c.rng.range(-20, 20), 68);
        B(c.e, { ...p, vx: v.vx, vy: v.vy, r: 3.8, color: C.rose, kind: 'homing', life: 6, data: { turn: 0.9 } });
      }
    }
  },
  aimed(c) {
    if (tick(c, 'aimed', 0.42)) {
      const p = edge(c.rng.pick(['left', 'right', 'top', 'bottom']), c.rng.range(0.1, 0.9), 8);
      const v = aim(p.x, p.y, c.p.x, c.p.y, 122);
      B(c.e, { ...p, vx: v.vx, vy: v.vy, r: 4.2, color: C.red });
    }
  },
  fakeout(c) {
    if (tick(c, 'fake', 0.66)) {
      const p = edge(c.rng.pick(['left', 'right', 'top']), c.rng.range(0.1, 0.9), 8);
      const v = aim(p.x, p.y, c.p.x, c.p.y, 132);
      B(c.e, { ...p, vx: v.vx, vy: v.vy, r: 5.0, color: C.gold, kind: 'fake', life: 6,
        data: { burstAt: 0.5, burst: 1.75 } });
    }
  },
  phase(c) {
    if (tick(c, 'phase', 0.78)) {
      const p = edge(c.rng.pick(['left', 'right', 'top', 'bottom']), c.rng.range(0.2, 0.8), 8);
      B(c.e, { ...p, vx: 0, vy: 0, r: 5.2, color: C.violet, kind: 'phase', life: 5,
        data: { wait: 0.4 * (c.e.diff.telegraph || 1), leaps: 2 } });
    }
  },
  orbit(c) {
    if (tick(c, 'orbit', 0.32)) {
      const a = c.t * 2.5 + (c.st.oi = (c.st.oi || 0) + 1) * 0.42;
      B(c.e, { x: W / 2 + Math.cos(a) * 66, y: H / 2 + Math.sin(a) * 66,
        vx: -Math.sin(a) * 82, vy: Math.cos(a) * 82, r: 4.0, color: C.mint, life: 4.5 });
    }
    if (tick(c, 'oshoot', 1.05)) {
      const a = c.t * 1.7;
      B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 116, vy: Math.sin(a) * 116, r: 5.4, color: C.gold, kind: 'wall' });
    }
  },
  vortex(c) {
    if (tick(c, 'vortex', 0.17)) {
      const a = c.t * 3.2;
      B(c.e, { x: W / 2 + Math.cos(a) * 90, y: H / 2 + Math.sin(a) * 64,
        vx: -Math.sin(a) * 74, vy: Math.cos(a) * 74, r: 4.0, color: C.cyan, kind: 'well', life: 6, data: { grav: 60 } });
    }
  },
  echoWave(c) {
    if (tick(c, 'wave', 0.46)) {
      const fromLeft = Math.floor((c.st.wi = (c.st.wi || 0) + 1) / 4) % 2 === 0;
      const base = c.rng.range(44, H - 44);
      for (let i = 0; i < 7; i++) {
        const y = clamp(base + Math.sin(i * 0.72 + c.st.wi) * 32, 8, H - 8);
        B(c.e, { x: fromLeft ? -6 : W + 6, y, vx: (fromLeft ? 1 : -1) * 112, vy: 0,
          r: 4.0, color: C.mint, data: { waveAmp: 18, waveFreq: 3.5, baseY: y, phase: i * 0.4 } });
      }
    }
  },
  meteor(c) {
    if (tick(c, 'meteor', 0.22)) {
      const x = c.rng.range(-18, W + 18);
      B(c.e, { x, y: -12, vx: c.rng.range(-44, 6), vy: c.rng.range(104, 148),
        r: c.rng.chance(0.22) ? 7.0 : 4.1, color: c.rng.chance(0.3) ? C.red : C.gold });
    }
  },
  noEscape(c) {
    if (tick(c, 'noesc', 1.15)) {
      const gapSide = c.rng.int(0, 3), gapAt = c.rng.range(0.24, 0.76), step = 25 / Math.min(1.35, c.dens);
      for (let x = 8; x < W - 8; x += step) {
        if (gapSide !== 0 || Math.abs(x - gapAt * W) > 42) B(c.e, { x, y: -6, vx: 0, vy: 86, r: 4.0, color: C.rose });
        if (gapSide !== 2 || Math.abs(x - gapAt * W) > 42) B(c.e, { x, y: H + 6, vx: 0, vy: -86, r: 4.0, color: C.rose });
      }
      for (let y = 8; y < H - 8; y += step) {
        if (gapSide !== 3 || Math.abs(y - gapAt * H) > 36) B(c.e, { x: -6, y, vx: 86, vy: 0, r: 4.0, color: C.rose });
        if (gapSide !== 1 || Math.abs(y - gapAt * H) > 36) B(c.e, { x: W + 6, y, vx: -86, vy: 0, r: 4.0, color: C.rose });
      }
    }
  },
  metronome(c) {
    if (tick(c, 'metro', 0.60)) {
      const n = Math.round(10 * Math.min(1.55, c.dens));
      const off = (c.st.mi = (c.st.mi || 0) + 1) % 2 ? 0 : Math.PI / n;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + off;
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 84, vy: Math.sin(a) * 84, r: 3.8, color: C.violet });
      }
    }
  },
  carousel(c) {
    if (tick(c, 'carousel', 0.28)) {
      const a = c.t * 1.9;
      for (let i = 0; i < 4; i++) {
        const ang = a + i * TAU / 4, x = W / 2 + Math.cos(ang) * 110, y = H / 2 + Math.sin(ang) * 74;
        const v = aim(x, y, c.p.x, c.p.y, 88);
        B(c.e, { x, y, vx: v.vx, vy: v.vy, r: 4.2, color: C.gold });
      }
    }
  },
  snake(c) {
    if (tick(c, 'snake', 0.09)) {
      const k = c.st.si = (c.st.si || 0) + 1;
      const side = Math.floor(k / 16) % 2 === 0 ? 'top' : 'bottom';
      const x = side === 'top' ? (Math.floor(k / 16) % 4 === 0 ? 10 + (k % 16) * 22 : W - 10 - (k % 16) * 22) : -6;
      B(c.e, { x, y: side === 'top' ? -6 : 30 + (k % 8) * 22,
        vx: c.rng.range(-12, 12), vy: side === 'top' ? 96 : 122, r: 3.8, color: C.mint });
    }
  },
  mine(c) {
    if (tick(c, 'mine', 1.05)) {
      B(c.e, { x: c.rng.range(24, W - 24), y: c.rng.range(24, H - 24),
        vx: c.rng.range(-12, 12), vy: c.rng.range(-12, 12), r: 6.4,
        color: C.red, kind: 'mine', life: 5.5, data: { arm: 0.45 } });
    }
  },
  laserGrid(c) {
    if (tick(c, 'lgrid', 1.25)) {
      const safe = c.rng.int(0, 4);
      for (let i = 0; i < 5; i++) {
        if (i === safe) continue;
        spawnHazard(c.e, { kind: 'laser', axis: 'h', pos: 24 + i * 42, warn: 0.65, active: 0.48, thickness: 8 });
      }
      if (c.dens > 1.15) spawnHazard(c.e, { kind: 'laser', axis: 'v', pos: c.rng.range(56, W - 56), warn: 0.82, active: 0.4, thickness: 8 });
    }
  },
  laserSweep(c) {
    if (tick(c, 'lsweep', 1.5)) {
      const axis = c.rng.pick(['h', 'v']);
      const safe = axis === 'h' ? c.rng.range(28, H - 28) : c.rng.range(28, W - 28);
      for (let i = 0; i < 5; i++) {
        const pos = axis === 'h' ? 20 + i * 44 : 32 + i * 74;
        if (Math.abs(pos - safe) < 34) continue;
        spawnHazard(c.e, { kind: 'laser', axis, pos, warn: 0.72 + i * 0.08, active: 0.36, thickness: 8 });
      }
    }
  },
  spikeFloor(c) {
    if (tick(c, 'spike', 1.25)) {
      spawnHazard(c.e, { kind: 'spike', side: 'bottom', warn: Math.max(0.62, 0.55 * (c.e.diff.telegraph || 1)),
        active: 0.5, gapX: c.rng.range(46, W - 46), gapW: Math.max(42, 54 / Math.min(1.35, c.dens)), rawWarn: true });
    }
  },
  spikeCeil(c) {
    if (tick(c, 'spikec', 1.4)) {
      spawnHazard(c.e, { kind: 'spike', side: 'top', warn: Math.max(0.62, 0.55 * (c.e.diff.telegraph || 1)),
        active: 0.55, gapX: c.rng.range(46, W - 46), gapW: Math.max(42, 54 / Math.min(1.35, c.dens)), rawWarn: true });
    }
  },
  portal(c) {
    if (tick(c, 'portal', 2.6)) {
      const x1 = c.rng.range(34, W - 34), y1 = c.rng.range(34, H - 34);
      const x2 = c.rng.range(34, W - 34), y2 = c.rng.range(34, H - 34);
      if (Math.hypot(x1 - x2, y1 - y2) < 90) return;
      spawnHazard(c.e, { kind: 'portal', x: x1, y: y1, tx: x2, ty: y2, r: 15, warn: 0.55, active: 3.6, rawWarn: true });
    }
  },
  gravityField(c) {
    if (tick(c, 'gfield', 3.2)) {
      spawnHazard(c.e, { kind: 'gravity', x: c.rng.range(60, W - 60), y: c.rng.range(50, H - 50),
        r: 62, pull: 95, warn: 0.4, active: 3.0, rawWarn: true });
    }
  },
  mirror(c) {
    if (tick(c, 'mirror', 0.55)) {
      const p = edge(c.rng.pick(['left', 'right']), c.rng.range(0.1, 0.9), 8);
      const v = aim(p.x, p.y, c.p.x, c.p.y, 106);
      B(c.e, { ...p, vx: v.vx, vy: v.vy, r: 4.3, color: C.orange });
      B(c.e, { x: W - p.x, y: H - p.y, vx: -v.vx, vy: -v.vy, r: 4.3, color: C.orange });
    }
  },
  burstRing(c) {
    if (tick(c, 'bring', 1.0)) {
      const n = 12, off = c.rng.range(0, TAU);
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + off;
        B(c.e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 88, vy: Math.sin(a) * 88, r: 6.0, color: C.red, kind: 'wall' });
      }
    }
  },
  orangeRain(c) {
    if (tick(c, 'orange', 0.34)) {
      const x = c.rng.range(12, W - 12);
      B(c.e, { x, y: -8, vx: c.rng.range(-24, 24), vy: 98, r: 4.4, color: C.orange, kind: 'orange' });
    }
  },
  orangeCross(c) {
    if (tick(c, 'orangec', 0.72)) {
      const y = c.rng.range(20, H - 20);
      B(c.e, { x: -6, y, vx: 128, vy: 0, r: 4.4, color: C.orange, kind: 'orange', life: 5 });
      B(c.e, { x: W + 6, y: H - y, vx: -128, vy: 0, r: 4.4, color: C.orange, kind: 'orange', life: 5 });
    }
  },
  stars(c) {
    if (tick(c, 'pick', 1.15)) {
      spawnPickup(c.e, { kind: c.rng.chance(0.78) ? 'star' : c.rng.pick(['heart', 'shield', 'energy']),
        x: c.rng.range(20, W - 20), y: c.rng.range(20, H - 20) });
    }
  },
};

// ===================== 52 种具名招式（1~3 原语叠加） =====================
const A = (id, name, en, dur, heart, parts) => ({ id, name, en, dur, heart, parts });
export const ATTACKS = [
  A('starRain',      '星尘雨',       'STARDUST RAIN',    5.0, 'red',    [['rain']]),
  A('hailstorm',     '斜风冰雹',     'HAILSTORM',        5.0, 'red',    [['hail', { iv: 0.24 }]]),
  A('wallToss',      '折墙投递',     'WALL TOSS',        5.4, 'red',    [['wallToss']]),
  A('wallCross',     '双壁交叉',     'WALL CROSS',       5.4, 'red',    [['wallCross']]),
  A('spiral',        '星环螺旋',     'SPIRAL',           5.8, 'red',    [['spiral']]),
  A('doubleSpiral',  '逆转双螺',     'DOUBLE SPIRAL',    6.0, 'red',    [['doubleSpiral']]),
  A('ringPulse',     '脉冲星环',     'RING PULSE',       5.0, 'red',    [['ring']]),
  A('ringGap',       '缺口星环',     'BROKEN RING',      5.6, 'red',    [['ringGap']]),
  A('crossfire',     '十字交叉',     'CROSSFIRE',        5.2, 'red',    [['crossfire']]),
  A('sweep',         '星幕扫荡',     'SWEEP',            5.4, 'red',    [['sweep']]),
  A('twin',          '双子夹击',     'TWIN CLAMP',       5.0, 'red',    [['twin']]),
  A('bounce',        '重力弹球',     'GRAVITY BOUNCE',   5.6, 'red',    [['bounce']]),
  A('fission',       '裂变球',       'FISSION',          5.6, 'red',    [['split']]),
  A('chainFission',  '连锁裂变',     'CHAIN FISSION',    6.0, 'red',    [['chainSplit']]),
  A('seeker',        '追心球',       'HEART SEEKER',     5.6, 'red',    [['homing']]),
  A('swarm',         '蜂群围猎',     'SWARM',            5.8, 'red',    [['swarm']]),
  A('aimed',         '锁定连射',     'LOCKED SHOT',      4.8, 'red',    [['aimed', { iv: 0.3 }]]),
  A('fakeout',       '假动作',       'FAKEOUT',          5.4, 'red',    [['fakeout']]),
  A('phaseShift',    '相位逼近',     'PHASE SHIFT',      5.6, 'red',    [['phase']]),
  A('orbit',         '环绕星轨',     'ORBIT',            6.0, 'red',    [['orbit']]),
  A('vortex',        '引力漩涡',     'VORTEX',           6.0, 'red',    [['vortex']]),
  A('echoWave',      '回声波列',     'ECHO WAVE',        5.4, 'red',    [['echoWave']]),
  A('meteor',        '陨石议会',     'METEOR PARLIAMENT',6.0, 'red',    [['meteor']]),
  A('noEscape',      '四壁收缩',     'NO ESCAPE',        5.4, 'red',    [['noEscape']]),
  A('metronome',     '节拍回响',     'METRONOME',        5.0, 'red',    [['metronome']]),
  A('carousel',      '旋转门',       'CAROUSEL',         5.4, 'red',    [['carousel']]),
  A('snake',         '蛇形队列',     'SNAKE',            5.6, 'red',    [['snake']]),
  A('minefield',     '悬浮雷区',     'MINEFIELD',        5.8, 'red',    [['mine']]),
  A('laserGrid',     '光子网格',     'PHOTON GRID',      5.6, 'red',    [['laserGrid']]),
  A('laserSweep',    '横扫光束',     'LASER SWEEP',      5.4, 'red',    [['laserSweep']]),
  A('spikeFloor',    '地面穿刺',     'FLOOR SPIKES',     5.6, 'blue',   [['spikeFloor'], ['rain', { iv: 0.70 }]]),
  A('spikeCeil',     '倒悬尖刺',     'CEILING SPIKES',   5.6, 'blue',   [['spikeCeil'], ['bounce', { iv: 1.1 }]]),
  A('blueGravity',   '蓝心跃迁',     'BLUE GRAVITY',     5.8, 'blue',   [['spikeFloor'], ['sweep', { iv: 1.35 }]]),
  A('blueSky',       '蓝心天坠',     'BLUE SKYFALL',     5.6, 'blue',   [['spikeFloor'], ['hail', { iv: 0.56 }]]),
  A('portal',        '折跃门',       'WARP PORTAL',      5.6, 'red',    [['portal'], ['aimed', { iv: 0.55 }]]),
  A('gravityField',  '引力场',       'GRAVITY FIELD',    5.6, 'red',    [['gravityField'], ['vortex', { iv: 0.26 }]]),
  A('mirror',        '镜像回响',     'MIRROR ECHO',      5.4, 'red',    [['mirror']]),
  A('burstRing',     '巨环压境',     'BURST RING',       5.4, 'red',    [['burstRing']]),
  A('orangeRain',    '橙心灼雨',     'ORANGE RAIN',      5.4, 'orange', [['orangeRain']]),
  A('orangeCross',   '橙心横流',     'ORANGE CURRENT',   5.4, 'orange', [['orangeCross']]),
  A('orangeSpiral',  '橙心旋舞',     'ORANGE WALTZ',     5.8, 'orange', [['spiral', { arms: 4 }], ['orangeRain', { iv: 0.55 }]]),
  A('rainWall',      '星雨折墙',     'RAIN + WALL',      5.6, 'red',    [['rain', { iv: 0.34 }], ['wallToss']]),
  A('spiralSeeker',  '螺旋追猎',     'SPIRAL SEEKER',    5.8, 'red',    [['spiral', { iv: 0.16 }], ['homing', { iv: 0.9 }]]),
  A('crossSplit',    '裂变交叉',     'FISSION CROSS',    5.8, 'red',    [['crossfire', { iv: 0.95 }], ['split', { iv: 1.05 }]]),
  A('gridCircle',    '网格星环',     'GRID & RING',      5.8, 'red',    [['laserGrid', { iv: 1.5 }], ['ringGap', { iv: 1.15 }]]),
  A('meteorWave',    '陨石回声',     'METEOR WAVE',      6.0, 'red',    [['meteor', { iv: 0.3 }], ['echoWave', { iv: 0.62 }]]),
  A('bounceMine',    '弹球雷区',     'BOUNCE MINES',     6.0, 'red',    [['bounce', { iv: 0.7 }], ['mine', { iv: 1.2 }]]),
  A('phaseFake',     '幻影突袭',     'PHANTOM RUSH',     5.8, 'red',    [['phase', { iv: 0.9 }], ['fakeout', { iv: 0.78 }]]),
  A('noEscapeTwin',  '封锁夹击',     'LOCKDOWN',         5.8, 'red',    [['noEscape', { iv: 1.35 }], ['twin', { iv: 0.85 }]]),
  A('vortexPortal',  '漩涡折跃',     'VORTEX WARP',      6.0, 'red',    [['gravityField', { iv: 3.4 }], ['portal', { iv: 2.8 }], ['carousel', { iv: 0.4 }]]),
  A('finalJudgement','审判终章',     'FINAL JUDGEMENT',  8.0, 'red',    [['laserGrid', { iv: 1.35 }], ['meteor', { iv: 0.24 }], ['homing', { iv: 0.75 }], ['fakeout', { iv: 0.9 }]]),
];
export const ATTACK_MAP = Object.fromEntries(ATTACKS.map(a => [a.id, a]));

// 中后期随机组合招式：把 2~3 个现有招式的原语拼成新招，参数微扰，几乎无限变化
export function composeAttack(e, phase) {
  const count = phase >= 3 ? 3 : 2;
  const pool = ATTACKS.filter(a => !a.id.startsWith('final'));
  const chosen = e.rng.shuffle(pool).slice(0, count);
  const parts = [];
  const prefix = [];
  for (const a of chosen) {
    prefix.push(a.name);
    for (const [p, cfg] of a.parts) parts.push([p, {
      ...cfg,
      iv: cfg?.iv ? cfg.iv * e.rng.range(0.84, 1.16) : undefined,
    }]);
  }
  const heart = e.rng.chance(0.38) ? e.rng.pick(['red', 'blue', 'orange']) : 'red';
  return {
    id: 'combo_' + chosen.map(a => a.id).join('_'),
    name: prefix.slice(0, 2).join(' × ') + (count > 2 ? ' × …' : ''),
    en: 'CUSTOM COMBINATION',
    dur: 5.4 + e.rng.range(0, 1.4),
    heart,
    parts,
    combo: true,
  };
}

// 构建一次招式的运行时上下文
export function makeAttackState(e, def) {
  return {
    def, t: 0, st: {},
    parts: def.parts.map(([p, cfg]) => ({ fn: PRIMITIVES[p], cfg: cfg || {} })),
  };
}
export function runAttackState(e, at, dt) {
  at.t += dt;
  const ctx = {
    e, p: e.player, rng: e.rng, t: at.t, dt,
    st: at.st, dens: e.densityNow, spd: e.speedNow,
    speedNow: e.speedNow, arms: 3, spin: 2.2, n: 14,
  };
  for (let i = 0; i < at.parts.length; i++) {
    const part = at.parts[i];
    if (part.cfg.iv) {
      const key = 'p' + i;
      const iv = part.cfg.iv / Math.max(0.2, ctx.dens);
      const last = at.st[key] ?? -iv;
      if (at.t - last < iv) continue;
      at.st[key] = last < 0 ? 0 : last + iv;
      if (at.t - at.st[key] > iv * 1.6) at.st[key] = at.t;
    }
    part.fn(ctx);
  }
}
