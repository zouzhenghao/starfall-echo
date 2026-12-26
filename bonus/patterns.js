// 回响审判 · 躲避球 —— 弹幕招式库（22 种，Undertale 式可背板弹幕）
// 每一招都遵守「凶但留有路」的原则：高速、密集、组合，但几何上始终存在安全走廊。
import { ARENA } from './data.js';

const W = ARENA.w, H = ARENA.h;
const COL = {
  white: '#f4f8ff', rose: '#ff9ec7', cyan: '#7ce7ff', gold: '#ffd166',
  red: '#ff5f6d', violet: '#c9a4ff', mint: '#8ef5c2',
};

export function spawnBall(e, o) {
  if (e.bullets.length >= e.maxBullets) return null;
  const s = e.diff.bulletSpeed * (o.noScale ? 1 : 1);
  const b = {
    x: o.x, y: o.y,
    vx: (o.vx || 0) * s, vy: (o.vy || 0) * s,
    r: o.r || 4.2,
    color: o.color || COL.white,
    kind: o.kind || 'normal',
    life: o.life || 8,
    age: 0,
    bounces: 0,
    shade: o.shade || 0,
    data: o.data ? { ...o.data } : {},
    counted: false,
  };
  e.bullets.push(b);
  return b;
}

export function spawnHazard(e, o) {
  const h = {
    kind: o.kind, // 'laser' | 'spike'
    warn: (o.warn ?? 0.55) * e.diff.telegraph,
    active: o.active ?? 0.42,
    t: 0,
    pos: o.pos ?? 0,
    axis: o.axis ?? 'h',
    side: o.side ?? 'bottom',
    thickness: o.thickness ?? 10,
    damage: o.damage ?? 1,
    gapX: o.gapX ?? -1,
    gapW: o.gapW ?? 48,
  };
  e.hazards.push(h);
  return h;
}

// 供 AI 与引擎共用的危险几何判定（点 x,y 到激光/地刺的风险）
export function hazardHit(h, x, y, rad) {
  if (h.t < h.warn) return false;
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

// 每隔 interval 秒触发一次（按密度自动缩短间隔）
function tick(ctx, key, interval) {
  const iv = Math.max(0.045, interval / ctx.dens);
  const st = ctx.st;
  const last = st[key] ?? -iv;
  if (ctx.t - last < iv) return false;
  st[key] = last < 0 ? 0 : last + iv;
  if (ctx.t - st[key] > iv * 1.5) st[key] = ctx.t;
  return true;
}

function edgePos(side, at = 0.5, inset = 8) {
  if (side === 'top') return { x: at * W, y: -inset };
  if (side === 'bottom') return { x: at * W, y: H + inset };
  if (side === 'left') return { x: -inset, y: at * H };
  return { x: W + inset, y: at * H };
}

function toward(x, y, tx, ty, speed) {
  const dx = tx - x, dy = ty - y;
  const d = Math.hypot(dx, dy) || 1;
  return { vx: dx / d * speed, vy: dy / d * speed };
}

export const ATTACKS = [
  {
    id: 'starRain', name: '星尘雨', en: 'STARDUST RAIN', dur: 5.2, phase: 1,
    run(e, c) {
      if (tick(c, 'drop', 0.27)) {
        const x = e.rng.range(18, W - 18);
        const v = toward(x, -8, e.player.x + e.rng.range(-52, 52), e.player.y + 60, 88);
        spawnBall(e, { x, y: -8, vx: v.vx, vy: Math.max(52, v.vy), r: 4.5, color: COL.white,
          data: { wobble: e.rng.range(-14, 14), phase: e.rng.range(0, 6.28) } });
      }
      if (c.dens > 1 && tick(c, 'extra', 0.42)) {
        const x = e.rng.range(16, W - 16);
        spawnBall(e, { x, y: -8, vx: e.rng.range(-18, 18), vy: 76, r: 3.8, color: COL.rose });
      }
    },
  },
  {
    id: 'wallToss', name: '折墙投递', en: 'WALL TOSS', dur: 5.6, phase: 1,
    run(e, c) {
      if (tick(c, 'toss', 0.44)) {
        const left = e.rng.chance(0.5);
        const side = left ? 'left' : 'right';
        const y = e.rng.range(24, H - 24);
        const p = edgePos(side, y / H, 6);
        const vy = (e.player.y - y) * 0.62 + e.rng.range(-34, 34);
        spawnBall(e, { x: p.x, y, vx: (left ? 1 : -1) * 128, vy, r: 4.6, color: COL.cyan,
          kind: 'wall', life: 7 });
      }
      if (c.dens > 1.15 && tick(c, 'toss2', 0.72)) {
        const y = e.rng.range(20, H - 20);
        const left = !c.st.lastSide;
        c.st.lastSide = left;
        spawnBall(e, { ...edgePos(left ? 'left' : 'right', y / H, 6),
          vx: (left ? 1 : -1) * 118, vy: e.rng.range(-30, 30), r: 4.2, color: COL.white, kind: 'wall' });
      }
    },
  },
  {
    id: 'bounce', name: '重力弹球', en: 'GRAVITY BOUNCE', dur: 5.8, phase: 1,
    run(e, c) {
      if (tick(c, 'b', 0.62)) {
        const x = e.rng.range(30, W - 30);
        spawnBall(e, { x, y: -6, vx: e.rng.range(-78, 78), vy: 22, r: 6.2,
          color: COL.gold, kind: 'bounce', life: 8, data: { grav: 135 } });
      }
    },
  },
  {
    id: 'twin', name: '双子夹击', en: 'TWIN CLAMP', dur: 5.4, phase: 1,
    run(e, c) {
      if (tick(c, 'pair', 0.56)) {
        const gap = e.rng.range(52, H - 52);
        const half = Math.max(16, 30 / c.dens);
        for (const dy of [-half, half]) {
          const y = Math.min(H - 12, Math.max(12, gap + dy));
          spawnBall(e, { x: -6, y, vx: 124, vy: 0, r: 4.4, color: COL.rose, kind: 'wall' });
          spawnBall(e, { x: W + 6, y: H - y, vx: -124, vy: 0, r: 4.4, color: COL.rose, kind: 'wall' });
        }
      }
    },
  },
  {
    id: 'metronome', name: '节拍回响', en: 'METRONOME', dur: 5.2, phase: 1,
    run(e, c) {
      if (tick(c, 'beat', 0.62)) {
        const n = Math.round(10 * Math.min(1.6, c.dens));
        const off = (c.st.beatNo = (c.st.beatNo || 0) + 1) % 2 ? 0 : Math.PI / n;
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2 + off;
          spawnBall(e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 86, vy: Math.sin(a) * 86,
            r: 3.9, color: COL.violet });
        }
      }
    },
  },
  {
    id: 'echoWave', name: '回声波列', en: 'ECHO WAVE', dur: 5.6, phase: 1,
    run(e, c) {
      if (tick(c, 'wave', 0.46)) {
        const fromLeft = Math.floor((c.st.n = (c.st.n || 0) + 1) / 4) % 2 === 0;
        const x = fromLeft ? -6 : W + 6;
        const amp = 32, base = e.rng.range(46, H - 46);
        for (let i = 0; i < 7; i++) {
          const y = Math.min(H - 8, Math.max(8, base + Math.sin(i * 0.72 + (c.st.n || 0)) * amp));
          spawnBall(e, { x, y, vx: (fromLeft ? 1 : -1) * 116, vy: 0, r: 4.1,
            color: COL.mint, data: { waveAmp: 20, waveFreq: 3.5, baseY: y, phase: i * 0.4 } });
        }
      }
    },
  },
  {
    id: 'spiral', name: '星环螺旋', en: 'ORBITAL SPIRAL', dur: 6.2, phase: 2,
    run(e, c) {
      if (tick(c, 'arm', 0.12)) {
        const a0 = c.t * 2.1;
        const arms = c.dens > 1.2 ? 4 : 3;
        for (let i = 0; i < arms; i++) {
          const a = a0 + i * Math.PI * 2 / arms;
          spawnBall(e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 102, vy: Math.sin(a) * 102,
            r: 3.8, color: COL.cyan });
        }
      }
    },
  },
  {
    id: 'crossfire', name: '十字交叉', en: 'CROSSFIRE', dur: 5.4, phase: 2,
    run(e, c) {
      if (tick(c, 'volley', 0.78)) {
        const gap = e.rng.range(36, H - 36);
        for (let i = 0; i < 9; i++) {
          const y = i / 8 * H;
          if (Math.abs(y - gap) < 22) continue;
          spawnBall(e, { x: -6, y, vx: 132, vy: 0, r: 4.0, color: COL.white, kind: 'wall' });
          spawnBall(e, { x: W + 6, y: H - y, vx: -132, vy: 0, r: 4.0, color: COL.white, kind: 'wall' });
        }
      }
    },
  },
  {
    id: 'split', name: '裂变球', en: 'FISSION', dur: 6.0, phase: 2,
    run(e, c) {
      if (tick(c, 'mother', 0.92)) {
        const fromLeft = e.rng.chance(0.5);
        const y = e.rng.range(26, H - 26);
        spawnBall(e, { x: fromLeft ? -6 : W + 6, y,
          vx: (fromLeft ? 1 : -1) * 98, vy: (e.player.y - y) * 0.22,
          r: 7.0, color: COL.gold, kind: 'split', life: 5,
          data: { splitAt: 0.72 + e.rng.range(0, 0.35), count: c.dens > 1.2 ? 4 : 3 } });
      }
    },
  },
  {
    id: 'homing', name: '追心球', en: 'HEART SEEKER', dur: 6.0, phase: 2,
    run(e, c) {
      if (tick(c, 'seek', 0.62)) {
        const p = edgePos(e.rng.pick(['top', 'left', 'right']), e.rng.range(0.15, 0.85), 8);
        const v = toward(p.x, p.y, e.player.x, e.player.y, 72);
        spawnBall(e, { ...p, vx: v.vx, vy: v.vy, r: 4.8, color: COL.red,
          kind: 'homing', life: 7, data: { turn: 1.35 * c.spd, maxLife: 7 } });
      }
    },
  },
  {
    id: 'blueJump', name: '蓝心跃迁', en: 'BLUE SOUL / JUMP', dur: 6.6, phase: 2,
    start(e) { e.setSoulMode('blue'); },
    end(e) { e.setSoulMode('red'); },
    run(e, c) {
      if (tick(c, 'spike', 1.35)) {
        const gapX = e.rng.range(48, W - 48);
        spawnHazard(e, { kind: 'spike', side: 'bottom', warn: Math.max(0.62, 0.55 * e.diff.telegraph), active: 0.62,
          gapX, gapW: Math.max(42, 54 / Math.min(1.35, c.dens)) });
      }
      if (tick(c, 'air', 0.52)) {
        const x = e.rng.range(14, W - 14);
        spawnBall(e, { x, y: -8, vx: e.rng.range(-20, 20), vy: 92, r: 4.4, color: COL.cyan });
      }
      if (c.dens > 1.1 && tick(c, 'low', 0.88)) {
        spawnBall(e, { x: -6, y: H - 30, vx: 136, vy: 0, r: 4.2, color: COL.white, kind: 'wall' });
      }
    },
  },
  {
    id: 'grid', name: '光子网格', en: 'PHOTON GRID', dur: 6.0, phase: 2,
    run(e, c) {
      if (tick(c, 'row', 1.25)) {
        const rows = c.dens > 1.2 ? 3 : 2;
        const safe = e.rng.int(0, 4);
        for (let i = 0; i < 5; i++) {
          if (i === safe) continue;
          spawnHazard(e, { kind: 'laser', axis: 'h', pos: 24 + i * 42, warn: 0.65, active: 0.5, thickness: 8 });
        }
        if (rows >= 3) {
          spawnHazard(e, { kind: 'laser', axis: 'v', pos: e.rng.range(60, W - 60), warn: 0.8, active: 0.42, thickness: 8 });
        }
      }
    },
  },
  {
    id: 'sweep', name: '星幕扫荡', en: 'SWEEP', dur: 5.6, phase: 2,
    run(e, c) {
      if (tick(c, 'line', 0.86)) {
        const fromLeft = Math.floor((c.st.n = (c.st.n || 0) + 1) / 3) % 2 === 0;
        const gap = e.rng.range(36, H - 36);
        const gapHalf = Math.max(22, 34 / c.dens);
        for (let y = 6; y < H; y += 20 / Math.min(1.4, c.dens)) {
          if (Math.abs(y - gap) < gapHalf) continue;
          spawnBall(e, { x: fromLeft ? -6 : W + 6, y,
            vx: (fromLeft ? 1 : -1) * 142, vy: e.rng.range(-8, 8),
            r: 4.0, color: COL.violet, life: 5 });
        }
      }
    },
  },
  {
    id: 'orbit', name: '环绕星轨', en: 'ORBIT', dur: 6.2, phase: 2,
    run(e, c) {
      if (tick(c, 'orb', 0.34)) {
        const a = c.t * 2.6 + (c.st.i = (c.st.i || 0) + 1) * 0.42;
        const rad = 66;
        const ox = W / 2 + Math.cos(a) * rad, oy = H / 2 + Math.sin(a) * rad;
        spawnBall(e, { x: ox, y: oy, vx: -Math.sin(a) * 84, vy: Math.cos(a) * 84,
          r: 4.0, color: COL.mint, life: 4.5 });
      }
      if (tick(c, 'shoot', 1.05)) {
        const a = c.t * 1.7;
        spawnBall(e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 118, vy: Math.sin(a) * 118,
          r: 5.4, color: COL.gold, kind: 'wall' });
      }
    },
  },
  {
    id: 'noEscape', name: '四壁收缩', en: 'NO ESCAPE', dur: 5.8, phase: 3,
    run(e, c) {
      if (tick(c, 'ring', 1.12)) {
        const gapSide = e.rng.int(0, 3); // 0上 1右 2下 3左
        const gapAt = e.rng.range(0.25, 0.75);
        const step = 24 / Math.min(1.35, c.dens);
        for (let x = 8; x < W - 8; x += step) {
          if (gapSide === 0 && Math.abs(x - gapAt * W) < 40) continue;
          spawnBall(e, { x, y: -6, vx: 0, vy: 88, r: 4.0, color: COL.rose });
        }
        for (let x = 8; x < W - 8; x += step) {
          if (gapSide === 2 && Math.abs(x - gapAt * W) < 40) continue;
          spawnBall(e, { x, y: H + 6, vx: 0, vy: -88, r: 4.0, color: COL.rose });
        }
        for (let y = 8; y < H - 8; y += step) {
          if (gapSide === 3 && Math.abs(y - gapAt * H) < 34) continue;
          spawnBall(e, { x: -6, y, vx: 88, vy: 0, r: 4.0, color: COL.rose });
        }
        for (let y = 8; y < H - 8; y += step) {
          if (gapSide === 1 && Math.abs(y - gapAt * H) < 34) continue;
          spawnBall(e, { x: W + 6, y, vx: -88, vy: 0, r: 4.0, color: COL.rose });
        }
      }
    },
  },
  {
    id: 'fakeout', name: '假动作', en: 'FAKEOUT', dur: 6.0, phase: 3,
    run(e, c) {
      if (tick(c, 'fake', 0.72)) {
        const p = edgePos(e.rng.pick(['left', 'right', 'top']), e.rng.range(0.12, 0.88), 8);
        const v = toward(p.x, p.y, e.player.x, e.player.y, 138);
        spawnBall(e, { ...p, vx: v.vx, vy: v.vy, r: 5.0, color: COL.gold,
          kind: 'fake', life: 6, data: { burstAt: 0.55, burst: 1.85 } });
      }
    },
  },
  {
    id: 'meteor', name: '陨石议会', en: 'METEOR PARLIAMENT', dur: 6.4, phase: 3,
    run(e, c) {
      if (tick(c, 'rock', 0.24)) {
        const x = e.rng.range(-20, W + 20);
        spawnBall(e, { x, y: -12, vx: e.rng.range(-46, 8), vy: e.rng.range(105, 150),
          r: e.rng.chance(0.22) ? 7.0 : 4.2, color: e.rng.chance(0.3) ? COL.red : COL.gold });
      }
    },
  },
  {
    id: 'phaseShift', name: '相位逼近', en: 'PHASE SHIFT', dur: 6.0, phase: 3,
    run(e, c) {
      if (tick(c, 'ps', 0.8)) {
        const side = e.rng.pick(['left', 'right', 'top', 'bottom']);
        const p = edgePos(side, e.rng.range(0.2, 0.8), 8);
        spawnBall(e, { ...p, vx: 0, vy: 0, r: 5.2, color: COL.violet,
          kind: 'phase', life: 5, data: { wait: 0.42 * e.diff.telegraph, leaps: 2 } });
      }
    },
  },
  {
    id: 'gravityWell', name: '引力漩涡', en: 'GRAVITY WELL', dur: 6.2, phase: 3,
    run(e, c) {
      if (tick(c, 'well', 0.18)) {
        const a = c.t * 3.4;
        spawnBall(e, { x: W / 2 + Math.cos(a) * 92, y: H / 2 + Math.sin(a) * 66,
          vx: -Math.sin(a) * 76, vy: Math.cos(a) * 76, r: 4.2, color: COL.cyan,
          kind: 'well', life: 6, data: { grav: 62 } });
      }
      if (tick(c, 'core', 1.4)) {
        const v = toward(W / 2, H / 2, e.player.x, e.player.y, 118);
        spawnBall(e, { x: W / 2, y: H / 2, vx: v.vx, vy: v.vy, r: 5.6, color: COL.red, kind: 'wall' });
      }
    },
  },
  {
    id: 'dodgeBall', name: '真·躲避球', en: 'DODGEBALL', dur: 6.4, phase: 3,
    run(e, c) {
      if (tick(c, 'big', 0.56)) {
        const side = e.rng.pick(['left', 'right']);
        const y = e.rng.range(26, H - 26);
        const dir = side === 'left' ? 1 : -1;
        spawnBall(e, { x: side === 'left' ? -10 : W + 10, y,
          vx: dir * e.rng.range(150, 188), vy: (e.player.y - y) * 0.45,
          r: 9.0, color: COL.red, kind: 'wall', life: 8, data: { heavy: true } });
      }
      if (tick(c, 'small', 0.44)) {
        const x = e.rng.range(16, W - 16);
        spawnBall(e, { x, y: -8, vx: e.rng.range(-30, 30), vy: 96, r: 3.8, color: COL.white });
      }
    },
  },
  {
    id: 'judgement', name: '审判三连', en: 'JUDGEMENT', dur: 8.2, phase: 3,
    run(e, c) {
      const seg = c.t < c.dur * 0.34 ? 0 : c.t < c.dur * 0.68 ? 1 : 2;
      if (seg === 0 && tick(c, 'j0', 0.62)) {
        const y = e.rng.range(24, H - 24);
        for (let i = 0; i < 6; i++) {
          const yy = (y + i * 30) % H;
          spawnBall(e, { x: -6, y: yy, vx: 146, vy: 0, r: 4.2, color: COL.white, kind: 'wall' });
        }
      } else if (seg === 1 && tick(c, 'j1', 1.3)) {
        const safe = e.rng.int(0, 4);
        for (let i = 0; i < 5; i++) {
          if (i === safe) continue;
          spawnHazard(e, { kind: 'laser', axis: 'h', pos: 22 + i * 42, warn: 0.52, active: 0.46, thickness: 8 });
        }
      } else if (seg === 2 && tick(c, 'j2', 0.22)) {
        const x = e.rng.range(0, W);
        spawnBall(e, { x, y: -10, vx: (e.player.x - x) * 0.5, vy: 128, r: 4.4, color: COL.red });
      }
    },
  },
  {
    id: 'flurry', name: '终章·狂澜', en: 'FINAL FLURRY', dur: 8.6, phase: 3,
    run(e, c) {
      if (tick(c, 'f1', 0.17)) {
        const a = c.t * 2.9;
        spawnBall(e, { x: W / 2, y: H / 2, vx: Math.cos(a) * 112, vy: Math.sin(a) * 112,
          r: 3.8, color: COL.cyan });
      }
      if (tick(c, 'f2', 0.78)) {
        const p = edgePos(e.rng.pick(['left', 'right']), e.rng.range(0.1, 0.9), 8);
        const v = toward(p.x, p.y, e.player.x, e.player.y, 86);
        spawnBall(e, { ...p, vx: v.vx, vy: v.vy, r: 4.8, color: COL.violet, kind: 'homing',
          life: 6, data: { turn: 1.0 * c.spd } });
      }
      if (tick(c, 'f3', 0.95)) {
        const y = e.rng.range(18, H - 18);
        spawnBall(e, { x: e.rng.chance(0.5) ? -6 : W + 6, y,
          vx: (e.player.x < W / 2 ? 1 : -1) * 148, vy: 0, r: 5.2, color: COL.gold,
          kind: 'fake', data: { burstAt: 0.45, burst: 1.6 } });
      }
      if (tick(c, 'f4', 1.8)) {
        spawnHazard(e, { kind: 'laser', axis: 'v', pos: e.rng.range(40, W - 40), warn: 0.7, active: 0.4, thickness: 9 });
      }
    },
  },
];

export const ATTACK_MAP = Object.fromEntries(ATTACKS.map(a => [a.id, a]));
