// 回响审判 · 躲避球 2.0 —— Undertale 风像素渲染器
import { ARENA, HEART_MODES, PICKUPS } from './data.js';
import { stepSoulMotion } from './engine.js';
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
    this.resize();
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(engine, observer, dt) {
    const ctx = this.ctx;
    const shake = this.shake || 0;
    if (shake > 0) this.shake = Math.max(0, shake - dt * 2.6);
    const sx = shake ? (Math.random() - 0.5) * shake * 6 : 0;
    const sy = shake ? (Math.random() - 0.5) * shake * 6 : 0;
    ctx.save();
    ctx.fillStyle = '#05060c';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(sx, sy);
    this._grid(ctx, engine.time);
    this._corridor(ctx, engine.corridor);

    const flags = observer?.flags || {};
    const replay = observer?.replay?.active;
    if (flags.safeViz || replay) this._dangerHeat(ctx, engine);

    this._hazards(ctx, engine.hazards, engine.time);
    this._bullets(ctx, engine.bullets, engine.time);
    this._pickups(ctx, engine.pickups, engine.time);
    this._effects(ctx, engine.effects);
    this._soul(ctx, engine.player, engine.time);
    if ((flags.pathViz || replay) && observer.lastPlan) this._aiPath(ctx, engine, observer);
    if (flags.pathViz && observer.compute?.target) {
      const t = observer.compute.target;
      ctx.save(); ctx.strokeStyle = '#8ef5c2'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(t.x, t.y, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    else if (engine.diff.hint && observer.lastPlan) this._easyHint(ctx, engine, observer);
    this._banner(ctx, engine.attackBanner);
    if (flags.showDecision || flags.telemetry || replay) this._tacticBadge(ctx, observer);
    ctx.restore();
    ctx.strokeStyle = 'rgba(230,240,255,.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);
  }

  _corridor(ctx, c) {
    if (!c) return;
    ctx.save();
    ctx.fillStyle = 'rgba(142,245,194,.055)';
    ctx.fillRect(0, c.cy - c.half, W, c.half * 2);
    ctx.strokeStyle = 'rgba(142,245,194,.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(0, c.cy - c.half); ctx.lineTo(W, c.cy - c.half);
    ctx.moveTo(0, c.cy + c.half); ctx.lineTo(W, c.cy + c.half);
    ctx.stroke();
    ctx.restore();
  }

  _grid(ctx, t) {
    ctx.fillStyle = 'rgba(120,150,210,.10)';
    for (let x = 12; x < W; x += 18) for (let y = 12; y < H; y += 18) ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = 'rgba(255,255,255,.018)';
    for (let y = Math.floor((t * 18) % 4); y < H; y += 4) ctx.fillRect(0, y, W, 1);
  }

  _soul(ctx, p, t) {
    const px = Math.round(p.x), py = Math.round(p.y);
    const mode = HEART_MODES[p.mode] || HEART_MODES.red;
    const pulse = p.invuln > 0 && Math.floor(t * 18) % 2 === 0;
    ctx.save();
    ctx.shadowBlur = p.kr > 0 ? 16 : 12;
    ctx.shadowColor = p.kr > 0 ? '#c47bff' : mode.color;
    ctx.fillStyle = pulse ? '#ffffff' : mode.color;
    const u = 1.15, ox = px - 5.5 * u, oy = py - 5 * u;
    for (let r = 0; r < HEART.length; r++)
      for (let c = 0; c < HEART[r].length; c++)
        if (HEART[r][c] === '#') ctx.fillRect(Math.round(ox + c * u), Math.round(oy + r * u), Math.ceil(u), Math.ceil(u));
    ctx.restore();
    ctx.fillStyle = '#fff8fa';
    ctx.beginPath(); ctx.arc(px, py, Math.max(1.1, p.hitRadius * 0.42), 0, Math.PI * 2); ctx.fill();
    if (p.dashTime > 0) {
      ctx.strokeStyle = 'rgba(126,231,255,.9)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.guardCharges > 0) {
      ctx.strokeStyle = 'rgba(126,231,255,.85)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(px, py, 10 + Math.sin(t * 8) * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
  }

  _bullets(ctx, bullets, t) {
    for (const b of bullets) {
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) continue;
      ctx.save(); ctx.translate(b.x, b.y);
      ctx.fillStyle = b.color;
      ctx.shadowBlur = b.kind === 'heavy' || b.kind === 'phase' || b.kind === 'mine' ? 10 : 5;
      ctx.shadowColor = b.color;
      if (b.kind === 'phase') ctx.globalAlpha = b.data.wait > 0 ? 0.55 : 0.9;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,.72)';
      ctx.fillRect(-b.r * 0.42, -b.r * 0.45, Math.max(1.2, b.r * 0.32), Math.max(1.2, b.r * 0.32));
      if (b.kind === 'mine') {
        ctx.strokeStyle = `rgba(255,95,109,${0.4 + 0.45 * Math.sin(t * 12) ** 2})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, 0, b.r + 3 + Math.sin(t * 10) * 1.5, 0, Math.PI * 2); ctx.stroke();
      } else if (b.kind === 'split' && !b.data.didSplit) {
        ctx.strokeStyle = 'rgba(60,20,0,.55)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-b.r * 0.5, 0); ctx.lineTo(b.r * 0.5, 0); ctx.stroke();
      } else if (b.kind === 'fake' && !b.data.bursted) {
        ctx.strokeStyle = 'rgba(255,209,102,.75)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, b.r + 3 + Math.sin(t * 14) * 1.5, 0, Math.PI * 2); ctx.stroke();
      } else if (b.kind === 'homing' || b.kind === 'well') {
        const a = Math.atan2(b.vy, b.vx);
        ctx.strokeStyle = 'rgba(255,95,109,.55)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-Math.cos(a) * (b.r + 5), -Math.sin(a) * (b.r + 5));
        ctx.lineTo(-Math.cos(a) * (b.r + 1), -Math.sin(a) * (b.r + 1)); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _pickups(ctx, ps, t) {
    for (const q of ps) {
      const col = PICKUPS[q.kind]?.color || '#ffd166';
      const pulse = 1 + Math.sin(t * 7 + q.x) * 0.16;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(t * 1.8);
      ctx.fillStyle = col; ctx.shadowBlur = 9; ctx.shadowColor = col;
      ctx.beginPath(); ctx.moveTo(0, -5 * pulse); ctx.lineTo(4 * pulse, 0);
      ctx.lineTo(0, 5 * pulse); ctx.lineTo(-4 * pulse, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  _hazards(ctx, hazards, t) {
    for (const h of hazards) {
      const warn = h.t < h.warn;
      const alpha = warn ? 0.35 + 0.45 * Math.sin(h.t * 24) ** 2 : 1;
      ctx.save();
      if (h.kind === 'laser') {
        const x = h.axis === 'h' ? 6 : h.pos - h.thickness / 2;
        const y = h.axis === 'h' ? h.pos - h.thickness / 2 : 6;
        const w = h.axis === 'h' ? W - 12 : h.thickness;
        const ht = h.axis === 'h' ? h.thickness : H - 12;
        ctx.fillStyle = warn ? `rgba(255,95,109,${alpha * 0.32})` : 'rgba(255,240,245,.92)';
        ctx.fillRect(x, y, w, ht);
        if (!warn) {
          ctx.fillStyle = 'rgba(255,60,90,.5)';
          ctx.fillRect(x - (h.axis === 'h' ? 0 : h.thickness), y - (h.axis === 'h' ? h.thickness : 0),
            w + (h.axis === 'h' ? 0 : h.thickness * 2), ht + (h.axis === 'h' ? h.thickness * 2 : 0));
        } else {
          ctx.strokeStyle = `rgba(255,95,109,${alpha})`; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
          ctx.beginPath();
          if (h.axis === 'h') { ctx.moveTo(6, h.pos); ctx.lineTo(W - 6, h.pos); }
          else { ctx.moveTo(h.pos, 6); ctx.lineTo(h.pos, H - 6); }
          ctx.stroke();
        }
      } else if (h.kind === 'spike') {
        const y0 = h.side === 'bottom' ? H - 7 : 7, dir = h.side === 'bottom' ? -1 : 1;
        ctx.fillStyle = warn ? `rgba(255,140,110,${alpha * 0.28})` : '#ff8b78';
        for (let x = 7; x < W - 7; x += 12) {
          if (h.gapX >= 0 && Math.abs(x - h.gapX) < h.gapW / 2) continue;
          ctx.beginPath(); ctx.moveTo(x - 5, y0); ctx.lineTo(x + 5, y0); ctx.lineTo(x, y0 + dir * 16);
          ctx.closePath(); ctx.fill();
        }
        if (h.gapX >= 0 && warn) {
          ctx.strokeStyle = 'rgba(142,245,194,.7)'; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(h.gapX - h.gapW / 2, y0); ctx.lineTo(h.gapX + h.gapW / 2, y0); ctx.stroke();
        }
      } else if (h.kind === 'portal') {
        for (const [x, y, col] of [[h.x, h.y, '#c9a4ff'], [h.tx, h.ty, '#8ef5c2']]) {
          ctx.strokeStyle = col; ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.arc(x, y, h.r * (0.9 + Math.sin(t * 6) * 0.1), 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 0.25; ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(x, y, h.r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = 'rgba(201,164,255,.4)'; ctx.setLineDash([3, 5]);
        ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(h.tx, h.ty); ctx.stroke();
      } else if (h.kind === 'gravity') {
        const k = clamp((h.t - h.warn) / h.active, 0, 1);
        ctx.strokeStyle = `rgba(124,231,255,${(0.15 + 0.4 * k).toFixed(2)})`;
        ctx.setLineDash([3, 4]); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(h.x, h.y, h.r * (1 - k * 0.3), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(124,231,255,.16)';
        ctx.beginPath(); ctx.arc(h.x, h.y, 6 + k * 4, 0, Math.PI * 2); ctx.fill();
      } else if (h.kind === 'blockade') {
        const lo = h.gap - h.gapW / 2, hi = h.gap + h.gapW / 2;
        ctx.fillStyle = warn ? `rgba(255,90,110,${alpha * 0.3})` : 'rgba(255,80,100,.82)';
        ctx.strokeStyle = warn ? `rgba(255,120,130,${alpha})` : '#ffd6dc';
        ctx.lineWidth = warn ? 1 : 1.6;
        if (warn) ctx.setLineDash([5, 4]);
        if (h.axis === 'v') {
          for (const [y0, y1] of [[6, lo], [hi, H - 6]]) {
            if (y1 <= y0) continue;
            ctx.fillRect(h.pos - h.thickness / 2, y0, h.thickness, y1 - y0);
            ctx.beginPath(); ctx.moveTo(h.pos, y0); ctx.lineTo(h.pos, y1); ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.strokeStyle = '#8ef5c2'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(h.pos - 7, lo); ctx.lineTo(h.pos + 7, lo);
          ctx.moveTo(h.pos - 7, hi); ctx.lineTo(h.pos + 7, hi); ctx.stroke();
          ctx.fillStyle = 'rgba(142,245,194,.85)'; ctx.font = 'bold 7px monospace'; ctx.textAlign = 'center';
          ctx.fillText('突破点', h.pos, Math.max(10, lo - 5));
        } else {
          for (const [x0, x1] of [[6, lo], [hi, W - 6]]) {
            if (x1 <= x0) continue;
            ctx.fillRect(x0, h.pos - h.thickness / 2, x1 - x0, h.thickness);
            ctx.beginPath(); ctx.moveTo(x0, h.pos); ctx.lineTo(x1, h.pos); ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.strokeStyle = '#8ef5c2'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(lo, h.pos - 7); ctx.lineTo(lo, h.pos + 7);
          ctx.moveTo(hi, h.pos - 7); ctx.lineTo(hi, h.pos + 7); ctx.stroke();
          ctx.fillStyle = 'rgba(142,245,194,.85)'; ctx.font = 'bold 7px monospace'; ctx.textAlign = 'center';
          ctx.fillText('唯一突破点', h.gap, Math.max(10, h.pos - 8));
        }
      }
      ctx.restore();
    }
  }

  _effects(ctx, effects) {
    for (const f of effects) {
      const k = 1 - f.t / f.max;
      ctx.save();
      if (f.kind === 'hit') { ctx.fillStyle = `rgba(255,70,90,${k * 0.35})`; ctx.fillRect(0, 0, W, H); }
      else if (f.kind === 'guard' || f.kind === 'phase') {
        ctx.strokeStyle = f.kind === 'guard' ? `rgba(126,231,255,${k * .9})` : `rgba(201,164,255,${k * .9})`;
        ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(f.x, f.y, 10 + (1 - k) * 34, 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'burst') {
        ctx.strokeStyle = `rgba(158,244,255,${k * .9})`; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(f.x, f.y, (f.r || 70) * (1 - k * 0.4), 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'pick' || f.kind === 'dash') {
        ctx.fillStyle = f.color || `rgba(158,244,255,${k * .8})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, 4 + (1 - k) * 12, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  _banner(ctx, b) {
    if (!b) return;
    const k = Math.min(1, b.t / 0.16) * Math.min(1, (b.max - b.t) / 0.25);
    ctx.save(); ctx.globalAlpha = Math.max(0, k); ctx.textAlign = 'center';
    ctx.fillStyle = b.combo ? '#ffd166' : '#ff4d5e';
    ctx.shadowBlur = 12; ctx.shadowColor = 'rgba(255,50,70,.55)';
    ctx.font = 'bold 20px "Courier New", monospace';
    ctx.fillText(b.name, W / 2, H / 2 - 2);
    ctx.shadowBlur = 0; ctx.font = '9px "Courier New", monospace';
    ctx.fillStyle = '#ffd4d8'; ctx.fillText(b.en, W / 2, H / 2 + 14);
    ctx.restore();
  }

  _aiPath(ctx, engine, observer) {
    const p = engine.player, plan = observer.lastPlan;
    if (!plan) return;
    const s = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, radius: p.radius,
      mode: p.mode, onGround: p.onGround, jumps: p.mode === 'blue' ? p.jumps : 0 };
    const opts = { speedMult: p.speedMult, doubleJump: engine.diff.id !== 'judgement', noClip: !!observer.flags.noClip };
    ctx.save(); ctx.strokeStyle = 'rgba(142,245,194,.78)'; ctx.lineWidth = 1.4; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
    for (let i = 0; i < 7; i++) {
      stepSoulMotion(s, { x: Math.cos(plan.ang), y: p.mode === 'blue' ? 0 : Math.sin(plan.ang), jump: plan.jump && i === 0 }, 0.05, opts);
      ctx.lineTo(s.x, s.y);
    }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(142,245,194,.18)'; ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(142,245,194,.9)'; ctx.stroke();
    ctx.restore();
  }

  _easyHint(ctx, engine, observer) {
    const p = engine.player, plan = observer.lastPlan;
    if (!plan) return;
    const a = plan.ang;
    ctx.save(); ctx.strokeStyle = 'rgba(126,231,255,.45)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(p.x + Math.cos(a) * 14, p.y + Math.sin(a) * 14);
    ctx.lineTo(p.x + Math.cos(a) * 28, p.y + Math.sin(a) * 28); ctx.stroke(); ctx.restore();
  }

  _tacticBadge(ctx, observer) {
    const c = observer.compute || {};
    if (!c.passes) return;
    const lines = [
      `◉ ${c.strategy || '演算中'} · 零伤路径 ${c.survivalPaths ?? 0}`,
      `第 ${c.passes} 轮 / ${c.candidates} 轨迹 · 累计 ${c.iterations}`,
    ];
    ctx.save();
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const w = Math.max(...lines.map(s => ctx.measureText(s).width)) + 14;
    ctx.fillStyle = 'rgba(5,10,20,.72)';
    ctx.fillRect(W - w - 8, 8, w, 32);
    ctx.strokeStyle = observer.replay?.active ? 'rgba(255,209,102,.85)' : 'rgba(126,231,255,.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(W - w - 8, 8, w, 32);
    ctx.fillStyle = c.survivalPaths > 0 ? '#8ef5c2' : '#ffd166';
    ctx.fillText(lines[0], W - w - 1, 21);
    ctx.fillStyle = 'rgba(214,232,255,.82)';
    ctx.fillText(lines[1], W - w - 1, 34);
    ctx.restore();
  }

  _dangerHeat(ctx, engine) {
    ctx.save();
    for (const b of engine.bullets) {
      ctx.fillStyle = 'rgba(255,70,90,.08)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 12, 0, Math.PI * 2); ctx.fill();
    }
    for (const h of engine.hazards) {
      if (hazardHit(h, engine.player.x, engine.player.y, engine.hitRadius)) {
        ctx.strokeStyle = 'rgba(255,70,90,.6)'; ctx.lineWidth = 1; ctx.strokeRect(4, 4, W - 8, H - 8);
      }
    }
    ctx.restore();
  }
}
