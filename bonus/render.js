// 回响审判 · 躲避球 —— 像素风 Canvas 渲染器
import { ARENA } from './data.js';
import { stepSoulMotion, stepBullet } from './engine.js';
import { hazardHit } from './patterns.js';

const W = ARENA.w, H = ARENA.h;
const HEART = [
  '..##...##..',
  '.####.####.',
  '###########',
  '###########',
  '###########',
  '.#########.',
  '..#######..',
  '...#####...',
  '....###....',
  '.....#.....',
];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.shake = 0;
    this.resize();
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(engine, observer, dt) {
    const ctx = this.ctx;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.6);
    const sx = this.shake ? (Math.random() - 0.5) * this.shake * 6 : 0;
    const sy = this.shake ? (Math.random() - 0.5) * this.shake * 6 : 0;

    ctx.save();
    ctx.fillStyle = '#05060c';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(sx, sy);
    this._grid(ctx, engine.time);

    const flags = observer?.flags || {};
    if (flags.safeViz) this._dangerHeat(ctx, engine);
    if (flags.pathViz && observer.lastPlan && engine.state === 'attack') {
      this._aiPath(ctx, engine, observer);
    }
    if (engine.diff.hint && engine.state === 'attack' && observer.lastPlan && !flags.pathViz) {
      this._easyHint(ctx, engine, observer);
    }

    this._hazards(ctx, engine.hazards);
    this._bullets(ctx, engine.bullets, engine.time);
    this._shots(ctx, engine.shots);
    this._effects(ctx, engine.effects);
    this._soul(ctx, engine.player, engine.time);
    this._particles(ctx, engine.particles);
    this._banner(ctx, engine.attackBanner);

    ctx.restore();
    // 白边内框（Undertale 战斗框）
    ctx.strokeStyle = 'rgba(230,240,255,.88)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);
  }

  _grid(ctx, t) {
    ctx.fillStyle = 'rgba(120,150,210,.10)';
    for (let x = 12; x < W; x += 18) {
      for (let y = 12; y < H; y += 18) ctx.fillRect(x, y, 1, 1);
    }
    ctx.fillStyle = 'rgba(255,255,255,.018)';
    const sy = Math.floor((t * 18) % 4);
    for (let y = sy; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  }

  _soul(ctx, p, t) {
    const px = Math.round(p.x), py = Math.round(p.y);
    const pulse = p.invuln > 0 && Math.floor(t * 18) % 2 === 0;
    const col = p.mode === 'blue' ? '#56c2ff' : '#ff4359';
    const glow = p.mode === 'blue' ? 'rgba(86,194,255,.35)' : 'rgba(255,67,89,.35)';
    ctx.save();
    ctx.shadowBlur = p.kr > 0 ? 16 : 10;
    ctx.shadowColor = p.kr > 0 ? '#c47bff' : glow;
    ctx.fillStyle = pulse ? '#ffffff' : col;
    const u = 1.15, ox = px - 5.5 * u, oy = py - 5 * u;
    for (let r = 0; r < HEART.length; r++) {
      for (let c = 0; c < HEART[r].length; c++) {
        if (HEART[r][c] === '#') ctx.fillRect(Math.round(ox + c * u), Math.round(oy + r * u), Math.ceil(u), Math.ceil(u));
      }
    }
    ctx.restore();
    // 真实判定点：呼应 Undertale 的小心形核心
    ctx.fillStyle = p.kr > 0 ? '#e9b8ff' : '#fff8fa';
    ctx.beginPath(); ctx.arc(px, py, Math.max(1.1, p.hitRadius * 0.42), 0, Math.PI * 2); ctx.fill();
    if (p.guardCharges > 0) {
      ctx.strokeStyle = 'rgba(126,231,255,.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(px, py, 11 + Math.sin(t * 8) * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
  }

  _bullets(ctx, bullets, t) {
    for (const b of bullets) {
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) continue;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = b.color;
      ctx.shadowBlur = b.kind === 'heavy' || b.kind === 'phase' ? 9 : 5;
      ctx.shadowColor = b.color;
      if (b.kind === 'phase') ctx.globalAlpha = b.data.wait > 0 ? 0.55 : 0.9;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      // 像素风高光
      ctx.fillStyle = 'rgba(255,255,255,.72)';
      ctx.fillRect(-b.r * 0.42, -b.r * 0.45, Math.max(1.2, b.r * 0.32), Math.max(1.2, b.r * 0.32));
      if (b.kind === 'heavy') {
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, b.r + 2.5, 0, Math.PI * 2); ctx.stroke();
      } else if (b.kind === 'split' && !b.data.didSplit) {
        ctx.strokeStyle = 'rgba(60,20,0,.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-b.r * 0.5, 0); ctx.lineTo(b.r * 0.5, 0); ctx.stroke();
      } else if (b.kind === 'fake' && !b.data.bursted) {
        ctx.strokeStyle = 'rgba(255,209,102,.7)'; ctx.lineWidth = 1;
        const rr = b.r + 3 + Math.sin(t * 14) * 1.5;
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
      } else if (b.kind === 'homing') {
        const a = Math.atan2(b.vy, b.vx);
        ctx.strokeStyle = 'rgba(255,95,109,.5)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-Math.cos(a) * (b.r + 5), -Math.sin(a) * (b.r + 5));
        ctx.lineTo(-Math.cos(a) * (b.r + 1), -Math.sin(a) * (b.r + 1)); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _hazards(ctx, hazards) {
    for (const h of hazards) {
      const warn = h.t < h.warn;
      const alpha = warn ? 0.35 + 0.45 * Math.sin(h.t * 24) ** 2 : 1;
      ctx.save();
      if (h.kind === 'laser') {
        if (h.axis === 'h') {
          ctx.fillStyle = warn ? `rgba(255,95,109,${alpha * 0.35})` : 'rgba(255,240,245,.92)';
          ctx.fillRect(6, h.pos - h.thickness / 2, W - 12, h.thickness);
          if (!warn) {
            ctx.fillStyle = 'rgba(255,60,90,.55)';
            ctx.fillRect(6, h.pos - h.thickness, W - 12, h.thickness * 2);
          } else {
            ctx.strokeStyle = `rgba(255,95,109,${alpha})`; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(6, h.pos); ctx.lineTo(W - 6, h.pos); ctx.stroke();
          }
        } else {
          ctx.fillStyle = warn ? `rgba(255,95,109,${alpha * 0.35})` : 'rgba(255,240,245,.92)';
          ctx.fillRect(h.pos - h.thickness / 2, 6, h.thickness, H - 12);
          if (!warn) {
            ctx.fillStyle = 'rgba(255,60,90,.55)';
            ctx.fillRect(h.pos - h.thickness, 6, h.thickness * 2, H - 12);
          } else {
            ctx.strokeStyle = `rgba(255,95,109,${alpha})`; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(h.pos, 6); ctx.lineTo(h.pos, H - 6); ctx.stroke();
          }
        }
      } else {
        const y0 = h.side === 'bottom' ? H - 7 : 7;
        const dir = h.side === 'bottom' ? -1 : 1;
        ctx.fillStyle = warn ? `rgba(255,140,110,${alpha * 0.28})` : '#ff8b78';
        for (let x = 7; x < W - 7; x += 12) {
          if (h.gapX >= 0 && Math.abs(x - h.gapX) < h.gapW / 2) continue;
          ctx.beginPath();
          ctx.moveTo(x - 5, y0); ctx.lineTo(x + 5, y0); ctx.lineTo(x, y0 + dir * 16);
          ctx.closePath(); ctx.fill();
        }
        if (h.gapX >= 0) {
          ctx.strokeStyle = 'rgba(142,245,194,.65)'; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(h.gapX - h.gapW / 2, y0); ctx.lineTo(h.gapX + h.gapW / 2, y0); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  _shots(ctx, shots) {
    for (const s of shots) {
      ctx.save(); ctx.translate(s.x, s.y);
      ctx.fillStyle = '#9ef4ff'; ctx.shadowBlur = 8; ctx.shadowColor = '#7ce7ff';
      ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(3.5, 0); ctx.lineTo(0, 5); ctx.lineTo(-3.5, 0);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }

  _effects(ctx, effects) {
    for (const f of effects) {
      const k = 1 - f.t / f.max;
      ctx.save();
      if (f.kind === 'hit') {
        ctx.fillStyle = `rgba(255,70,90,${k * 0.35})`;
        ctx.fillRect(0, 0, W, H);
      } else if (f.kind === 'guard' || f.kind === 'phase') {
        ctx.strokeStyle = f.kind === 'guard' ? `rgba(126,231,255,${k * 0.9})` : `rgba(201,164,255,${k * 0.9})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, 10 + (1 - k) * 34, 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'bossHit') {
        ctx.fillStyle = `rgba(158,244,255,${k * 0.8})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, 6 + (1 - k) * 16, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  _particles(ctx, ps) {
    for (const q of ps) {
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x, q.y, q.size || 2, q.size || 2);
    }
    ctx.globalAlpha = 1;
  }

  _banner(ctx, b) {
    if (!b) return;
    const k = Math.min(1, b.t / 0.2) * Math.min(1, (b.max - b.t) / 0.25);
    ctx.save();
    ctx.globalAlpha = Math.max(0, k);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff4d5e';
    ctx.shadowBlur = 12; ctx.shadowColor = 'rgba(255,50,70,.6)';
    ctx.font = 'bold 22px "Courier New", monospace';
    ctx.fillText(b.name, W / 2, H / 2 - 2);
    ctx.shadowBlur = 0;
    ctx.font = '9px "Courier New", monospace';
    ctx.fillStyle = '#ffd4d8';
    ctx.fillText(b.en, W / 2, H / 2 + 14);
    ctx.restore();
  }

  _aiPath(ctx, engine, observer) {
    const p = engine.player;
    const plan = observer.lastPlan;
    if (!plan) return;
    const s = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, radius: p.radius, mode: p.mode,
      onGround: p.onGround, jumps: p.mode === 'blue' ? p.jumps : 0 };
    const opts = { speedMult: p.speedMult, doubleJump: engine.diff.id !== 'judgement', noClip: !!observer.flags.noClip };
    ctx.save();
    ctx.strokeStyle = 'rgba(142,245,194,.75)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
    for (let i = 0; i < 7; i++) {
      const dx = Math.cos(plan.ang), dy = p.mode === 'blue' ? 0 : Math.sin(plan.ang);
      stepSoulMotion(s, { x: dx, y: dy }, 0.05, opts);
      ctx.lineTo(s.x, s.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(142,245,194,.18)';
    ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(142,245,194,.9)';
    ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  _easyHint(ctx, engine, observer) {
    const p = engine.player, plan = observer.lastPlan;
    if (!plan) return;
    const a = plan.ang;
    ctx.save();
    ctx.strokeStyle = 'rgba(126,231,255,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(a) * 14, p.y + Math.sin(a) * 14);
    ctx.lineTo(p.x + Math.cos(a) * 28, p.y + Math.sin(a) * 28);
    ctx.stroke();
    ctx.restore();
  }

  _dangerHeat(ctx, engine) {
    ctx.save();
    for (const b of engine.bullets) {
      ctx.fillStyle = 'rgba(255,70,90,.08)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 12, 0, Math.PI * 2); ctx.fill();
    }
    for (const h of engine.hazards) {
      if (hazardHit(h, engine.player.x, engine.player.y, engine.player.hitRadius)) {
        ctx.strokeStyle = 'rgba(255,70,90,.6)';
        ctx.lineWidth = 1;
        ctx.strokeRect(4, 4, W - 8, H - 8);
      }
    }
    ctx.restore();
  }
}
