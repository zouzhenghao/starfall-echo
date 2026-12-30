// 回响审判 · 躲避球 2.0 —— Undertale 风像素渲染器
import { ARENA, HEART_MODES, PICKUPS } from './data.js';
import { stepSoulMotion } from './engine.js';
import { hazardHit } from './patterns.js';

const W = ARENA.w, H = ARENA.h;
// 渲染几何与碰撞几何共用同一组定义，避免「看起来碰到却没扣血」
export const bulletCoreRadius = b => b.r * 0.78;
export const heartCoreRadius = engine => engine.hitRadius;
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
    // 按真实 CSS 显示尺寸 × 设备像素比分配物理像素，避免固定 360×dpr 在放大/缩放时插值发糊
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cssW = rect.width || W;
    const pw = Math.max(W, Math.round(cssW * dpr));
    const ph = Math.max(H, Math.round(pw * H / W));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.sx = pw / W;
    this.sy = ph / H;
    this.ctx.setTransform(this.sx, 0, 0, this.sy, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this._lastCssW = Math.round(cssW * dpr);
    this._lastDpr = dpr;
  }

  // 每帧检查容器尺寸与浏览器缩放变化，无需等待 resize 事件
  syncSize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.round((rect.width || W) * dpr);
    if (w !== this._lastCssW || dpr !== this._lastDpr) this.resize();
  }

  // 把矩形边缘对齐到物理像素网格，消除像素心形的半像素模糊
  _snap(v, axis = 'x') {
    const s = axis === 'x' ? this.sx : this.sy;
    return Math.round(v * s) / s;
  }

  render(engine, observer, dt) {
    this.syncSize();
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

    const flags = observer?.flags || {};
    const replay = observer?.replay?.active;
    if (flags.safeViz || replay) this._dangerHeat(ctx, engine);

    this._hazards(ctx, engine.hazards, engine.time);
    this._bullets(ctx, engine.bullets, engine.time);
    this._pickups(ctx, engine.pickups, engine.time);
    this._effects(ctx, engine.effects);
    this._soul(ctx, engine);
    this._graze(ctx, engine);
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

  _grid(ctx, t) {
    ctx.fillStyle = 'rgba(120,150,210,.10)';
    for (let x = 12; x < W; x += 18) for (let y = 12; y < H; y += 18) ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = 'rgba(255,255,255,.018)';
    for (let y = Math.floor((t * 18) % 4); y < H; y += 4) ctx.fillRect(0, y, W, 1);
  }

  _soul(ctx, engine) {
    const p = engine.player, t = engine.time;
    const px = Math.round(p.x), py = Math.round(p.y);
    const mode = HEART_MODES[p.mode] || HEART_MODES.red;
    const pulse = p.invuln > 0 && Math.floor(t * 18) % 2 === 0;
    ctx.save();
    ctx.shadowBlur = p.kr > 0 ? 8 : 6;
    ctx.shadowColor = p.kr > 0 ? '#c47bff' : mode.color;
    ctx.fillStyle = pulse ? '#ffffff' : mode.color;
    const u = 1.15, ox = px - 5.5 * u, oy = py - 5 * u;
    for (let r = 0; r < HEART.length; r++)
      for (let c = 0; c < HEART[r].length; c++)
        if (HEART[r][c] === '#') {
          const x0 = this._snap(ox + c * u, 'x'), y0 = this._snap(oy + r * u, 'y');
          const x1 = this._snap(ox + (c + 1) * u, 'x'), y1 = this._snap(oy + (r + 1) * u, 'y');
          ctx.fillRect(x0, y0, Math.max(1 / this.sx, x1 - x0), Math.max(1 / this.sy, y1 - y0));
        }
    ctx.restore();

    // 真实判定可视层：白色实心核心 = engine.hitRadius，黑底描边强化对比
    // 与弹幕实心判定圆/球心白点直接比对，观众可清楚看出「有没有碰到」
    const hitR = engine.hitRadius;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.92)';
    ctx.beginPath(); ctx.arc(px, py, hitR + 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff8fa';
    ctx.beginPath(); ctx.arc(px, py, heartCoreRadius(engine), 0, Math.PI * 2); ctx.fill();
    if (p.invuln > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(px, py, hitR + 2.6, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    // 免疫状态明确标识：无敌虚线环、橙心移动橙环、冲刺/格挡青环
    if (p.mode === 'orange') {
      ctx.strokeStyle = Math.hypot(p.vx, p.vy) > 26 ? 'rgba(255,174,77,.95)' : 'rgba(255,174,77,.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(px, py, hitR + 3.2, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.dashTime > 0) {
      ctx.strokeStyle = 'rgba(126,231,255,.95)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(px, py, hitR + 6, 0, Math.PI * 2); ctx.stroke();
    }
    if (p.guardCharges > 0) {
      ctx.strokeStyle = 'rgba(126,231,255,.85)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(px, py, hitR + 8.5 + Math.sin(t * 8) * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // 擦弹近失提示：判定边缘之间只差 0~2.2px 时闪一个小白点，让「差一点没碰到」看得见
  _graze(ctx, engine) {
    const p = engine.player, hitR = engine.hitRadius;
    for (const b of engine.bullets) {
      if (b.spawnGrace > 0) continue;
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) continue;
      const gap = Math.hypot(b.x - p.x, b.y - p.y) - (bulletCoreRadius(b) + hitR);
      if (gap > 0 && gap < 2.2) {
        const mx = this._snap((p.x + b.x) / 2, 'x');
        const my = this._snap((p.y + b.y) / 2, 'y');
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.fillRect(mx, my, Math.max(0.8, 1 / this.sx), Math.max(0.8, 1 / this.sy));
      }
    }
  }

  _bullets(ctx, bullets, t) {
    for (const b of bullets) {
      if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) continue;
      ctx.save(); ctx.translate(b.x, b.y);
      const core = bulletCoreRadius(b); // 与 bulletHits 的 b.r*0.78 严格一致
      const phaseAlpha = b.kind === 'phase' ? (b.data.wait > 0 ? 0.5 : 0.9) : 1;
      // 外层淡光晕 = 视觉边界（不参与判定）；实心圆 = 真实判定边界；球心白点 = 比对基准
      ctx.globalAlpha = phaseAlpha * 0.3;
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = phaseAlpha;
      ctx.shadowBlur = b.kind === 'heavy' || b.kind === 'phase' || b.kind === 'mine' ? 3 : 1;
      ctx.shadowColor = b.color;
      ctx.beginPath(); ctx.arc(0, 0, core, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(0, 0, core, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      ctx.beginPath(); ctx.arc(0, 0, Math.max(1.2, core * 0.35), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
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
