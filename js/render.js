// Canvas 2D 渲染器：星域背景、实体、特效、粒子、屏幕震动与低配自适应
import { WEAPON_MAP } from './data.js';

export class Renderer {
  constructor(canvas, settings = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.settings = settings;
    this.w = 0; this.h = 0; this.dpr = 1;
    this.camX = 0; this.camY = 0;
    this.stars = [];
    this.fpsAvg = 60;
    this.lowMode = settings.lowperf === 'on';
    this._cacheKey = ''; this._vignetteKey = '';
    this._nebGrad = null; this._vignette = null;
    this.resize();
    this._initStars();
  }
  setSettings(s) { this.settings = s; this.lowMode = s.lowperf === 'on'; this.resize(); }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(240, rect.width || window.innerWidth);
    this.h = Math.max(240, rect.height || window.innerHeight);
    let cap = this.settings.particles === 'high' ? 2 : this.settings.particles === 'low' ? 1.25 : 1.75;
    if (this.lowMode) cap = 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._cacheKey = ''; this._vignetteKey = '';
  }
  _initStars() {
    this.stars = [];
    const n = 90;
    for (let i = 0; i < n; i++) {
      this.stars.push({
        x: Math.random(), y: Math.random(),
        r: 0.5 + Math.random() * 1.4,
        a: 0.25 + Math.random() * 0.55,
        s: 0.2 + Math.random() * 0.6,
      });
    }
  }
  updateFps(dt) {
    if (dt > 0) this.fpsAvg = this.fpsAvg * 0.94 + (1 / dt) * 0.06;
    if (this.settings.lowperf === 'auto' && this.fpsAvg < 28) this.lowMode = true;
    else if (this.settings.lowperf === 'auto' && this.fpsAvg > 50) this.lowMode = false;
  }

  render(engine, dt) {
    const ctx = this.ctx, w = this.w, h = this.h;
    const p = engine.player;
    // 相机平滑跟随；位移过大时直接吸附（切后台/倍速/快进场景）
    if (Math.hypot(p.x - this.camX, p.y - this.camY) > 420) {
      this.camX = p.x; this.camY = p.y;
    } else {
      this.camX += (p.x - this.camX) * Math.min(1, dt * 9);
      this.camY += (p.y - this.camY) * Math.min(1, dt * 9);
    }
    let shakeX = 0, shakeY = 0;
    if (engine.shake > 0.1 && this.settings.shake !== false) {
      shakeX = (Math.random() - 0.5) * engine.shake * 2;
      shakeY = (Math.random() - 0.5) * engine.shake * 2;
      engine.shake *= Math.pow(0.02, dt);
    } else engine.shake = 0;
    const ox = w / 2 - this.camX + shakeX;
    const oy = h / 2 - this.camY + shakeY;

    const biome = engine.biome;
    ctx.fillStyle = biome.bg;
    ctx.fillRect(0, 0, w, h);
    this._drawBackground(ctx, w, h, ox, oy, biome, engine.time);

    ctx.save();
    ctx.translate(ox, oy);
    const view = { x0: -ox - 80, y0: -oy - 80, x1: w - ox + 80, y1: h - oy + 80 };

    this._drawHazards(ctx, engine, view);
    this._drawBlockades(ctx, engine, view);
    this._drawVortexes(ctx, engine, view);
    this._drawDrops(ctx, engine, view);
    this._drawEnemies(ctx, engine, view);
    this._drawTurrets(ctx, engine, view);
    this._drawPlayer(ctx, engine);
    this._drawOrbit(ctx, engine);
    this._drawBullets(ctx, engine, view);
    this._drawEnemyBullets(ctx, engine, view);
    this._drawEffects(ctx, engine, view);
    const obs = engine.observer;
    const of = obs?.flags;
    if (of && (of.telemetry || of.pathViz || of.dangerViz || obs.replay?.active)) this._drawObserverOverlay(ctx, engine);
    ctx.restore();

    // 星蚀暗幕
    if (engine.activeEvent?.id === 'eclipse') {
      ctx.fillStyle = 'rgba(10,6,26,0.22)';
      ctx.fillRect(0, 0, w, h);
    }
    // 暗角 + 低血量脉冲（渐变按视口缓存，省电模式跳过装饰性暗角填充）
    const vk = `${w}|${h}`;
    if (this._vignetteKey !== vk) {
      const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, Math.max(w, h) * 0.75);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.46)');
      this._vignette = grad; this._vignetteKey = vk;
    }
    if (!this.lowMode) { ctx.fillStyle = this._vignette; ctx.fillRect(0, 0, w, h); }
    if (p.hp / p.maxHp < 0.32) {
      const pulse = (Math.sin(engine.time * 6) + 1) * 0.09;
      ctx.fillStyle = `rgba(255,60,100,${pulse.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _drawBackground(ctx, w, h, ox, oy, biome, time) {
    // 星云团：按星域配色与视口缓存渐变，逐帧仅平移中心，避免每帧分配渐变对象
    const gx = (w * 0.5 + Math.sin(time * 0.05) * 40);
    const gy = (h * 0.35 + Math.cos(time * 0.04) * 30);
    const ck = `${w}|${h}|${biome.nebula}`;
    if (this._cacheKey !== ck) {
      const neb = ctx.createRadialGradient(0, 0, 10, 0, 0, Math.max(w, h) * 0.65);
      neb.addColorStop(0, biome.nebula);
      neb.addColorStop(1, 'rgba(0,0,0,0)');
      this._nebGrad = neb; this._cacheKey = ck;
    }
    ctx.save();
    ctx.translate(gx, gy);
    ctx.globalAlpha = 0.55; ctx.fillStyle = this._nebGrad;
    ctx.fillRect(-gx, -gy, w, h);
    ctx.restore();

    // 视差星点
    const starStep = this.lowMode ? 2 : 1;
    for (let i = 0; i < this.stars.length; i += starStep) {
      const s = this.stars[i];
      const sx = ((s.x * w + ox * s.s * 0.12) % w + w) % w;
      const sy = ((s.y * h + oy * s.s * 0.12) % h + h) % h;
      ctx.fillStyle = `rgba(210,235,255,${s.a})`;
      ctx.fillRect(sx, sy, s.r, s.r);
    }
    // 网格
    const step = this.lowMode ? 144 : 72;
    const sx = ((ox * 0.5) % step + step) % step;
    const sy = ((oy * 0.5) % step + step) % step;
    ctx.strokeStyle = biome.grid; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = sx; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = sy; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
  }

  _inView(view, x, y, r) {
    return x + r >= view.x0 && x - r <= view.x1 && y + r >= view.y0 && y - r <= view.y1;
  }

  _drawHazards(ctx, engine, view) {
    for (const hz of engine.hazards) {
      if (!this._inView(view, hz.x, hz.y, hz.radius)) continue;
      if (hz.kind === 'meteorWarn') {
        const k = 1 - hz.life / hz.maxLife;
        ctx.save();
        ctx.strokeStyle = `rgba(255,140,80,${0.35 + k * 0.6})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(255,120,60,${k * 0.25})`;
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.radius * k, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (hz.kind === 'stormCloud') {
        const a = Math.min(0.55, hz.life / hz.maxLife * 0.55);
        ctx.save();
        const g = ctx.createRadialGradient(hz.x, hz.y, 4, hz.x, hz.y, hz.radius);
        g.addColorStop(0, `rgba(167,139,250,${a * 0.65})`);
        g.addColorStop(0.6, `rgba(94,231,255,${a * 0.22})`);
        g.addColorStop(1, 'rgba(94,231,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(167,139,250,${a})`; ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 6]);
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else if (hz.kind === 'ionTrail') {
        const a = Math.min(0.5, hz.life / hz.maxLife * 0.5);
        const g = ctx.createRadialGradient(hz.x, hz.y, 1, hz.x, hz.y, hz.radius);
        g.addColorStop(0, `rgba(124,233,255,${a})`);
        g.addColorStop(1, 'rgba(124,233,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2); ctx.fill();
      } else if (hz.kind === 'lava') {
        const a = Math.min(0.4, hz.life / hz.maxLife * 0.4);
        const g = ctx.createRadialGradient(hz.x, hz.y, 2, hz.x, hz.y, hz.radius);
        g.addColorStop(0, `rgba(255,190,90,${a})`);
        g.addColorStop(1, 'rgba(255,80,40,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // 唯一突破点封锁幕：红橙能量幕 + 青色缺口 + AI 预测穿点标记
  _drawBlockades(ctx, engine, view) {
    for (const h of engine.hazards) {
      if (h.kind !== 'blockade') continue;
      const active = h.t >= h.warn;
      const a = active ? 0.86 : 0.28 + 0.42 * (h.t / h.warn);
      const half = h.gapWidth / 2;
      const lo = h.gap - half, hi = h.gap + half;
      ctx.save();
      if (h.axis === 'v') {
        const s1 = Math.max(view.y0, -900), e1 = Math.min(lo, view.y1);
        const s2 = Math.max(hi, view.y0), e2 = Math.min(view.y1, 900);
        ctx.fillStyle = `rgba(255,72,92,${a * 0.24})`;
        ctx.strokeStyle = `rgba(255,120,110,${a})`;
        ctx.lineWidth = active ? 3 : 1.5;
        if (!active) ctx.setLineDash([8, 6]);
        for (const [y0, y1] of [[s1, e1], [s2, e2]]) {
          if (y1 <= y0) continue;
          ctx.fillRect(h.pos - 8, y0, 16, y1 - y0);
          ctx.beginPath(); ctx.moveTo(h.pos, y0); ctx.lineTo(h.pos, y1); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(94,231,255,${active ? 0.95 : 0.6})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(h.pos - 12, lo); ctx.lineTo(h.pos + 12, lo);
        ctx.moveTo(h.pos - 12, hi); ctx.lineTo(h.pos + 12, hi); ctx.stroke();
        ctx.fillStyle = `rgba(142,245,194,${active ? 0.95 : 0.45})`;
        ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
        ctx.fillText('唯一突破点', h.pos, h.gap - half - 10);
      } else {
        const s1 = Math.max(view.x0, -900), e1 = Math.min(lo, view.x1);
        const s2 = Math.max(hi, view.x0), e2 = Math.min(view.x1, 900);
        ctx.fillStyle = `rgba(255,72,92,${a * 0.24})`;
        ctx.strokeStyle = `rgba(255,120,110,${a})`;
        ctx.lineWidth = active ? 3 : 1.5;
        if (!active) ctx.setLineDash([8, 6]);
        for (const [x0, x1] of [[s1, e1], [s2, e2]]) {
          if (x1 <= x0) continue;
          ctx.fillRect(x0, h.pos - 8, x1 - x0, 16);
          ctx.beginPath(); ctx.moveTo(x0, h.pos); ctx.lineTo(x1, h.pos); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(94,231,255,${active ? 0.95 : 0.6})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(lo, h.pos - 12); ctx.lineTo(lo, h.pos + 12);
        ctx.moveTo(hi, h.pos - 12); ctx.lineTo(hi, h.pos + 12); ctx.stroke();
        ctx.fillStyle = `rgba(142,245,194,${active ? 0.95 : 0.45})`;
        ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
        ctx.fillText('唯一突破点', h.gap, h.pos - half - 10);
      }
      const tgt = engine.observer?.compute?.target;
      if (engine.observer?.flags?.pathViz && tgt) {
        ctx.fillStyle = '#8ef5c2';
        ctx.beginPath(); ctx.arc(tgt.x, tgt.y, 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(142,245,194,.6)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(tgt.x, tgt.y, 10, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawVortexes(ctx, engine, view) {
    for (const v of engine.vortexes) {
      if (!this._inView(view, v.x, v.y, v.radius)) continue;
      const k = Math.min(1, v.life / 0.4);
      ctx.save(); ctx.globalAlpha = k;
      const g = ctx.createRadialGradient(v.x, v.y, 4, v.x, v.y, v.radius);
      g.addColorStop(0, 'rgba(10,6,24,0.95)');
      g.addColorStop(0.45, 'rgba(126,84,230,0.42)');
      g.addColorStop(1, 'rgba(94,231,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(v.x, v.y, v.radius, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(180,150,255,0.55)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = engine.time * (2 + i) + i * 2.1;
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.radius * (0.35 + i * 0.22), a, a + 1.8);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawDrops(ctx, engine, view) {
    for (const d of engine.drops) {
      if (!this._inView(view, d.x, d.y, 20)) continue;
      const bob = Math.sin(d.phase) * 2;
      ctx.save();
      if (d.kind === 'xp') {
        ctx.fillStyle = '#5ee7ff';
        ctx.shadowColor = '#5ee7ff'; ctx.shadowBlur = 10;
        ctx.translate(d.x, d.y + bob); ctx.rotate(Math.PI / 4);
        const s = 3 + Math.min(3, Math.sqrt(d.value));
        ctx.fillRect(-s, -s, s * 2, s * 2);
      } else if (d.kind === 'dust') {
        ctx.fillStyle = '#ffcb6b'; ctx.shadowColor = '#ffcb6b'; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(d.x, d.y + bob, 5, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 'heal') {
        ctx.fillStyle = '#6ee7a8'; ctx.shadowColor = '#6ee7a8'; ctx.shadowBlur = 12;
        ctx.fillRect(d.x - 2, d.y - 7 + bob, 4, 14);
        ctx.fillRect(d.x - 7, d.y - 2 + bob, 14, 4);
      } else if (d.kind === 'ship') {
        const pulse = 1 + Math.sin(d.phase * 2.2) * 0.1;
        ctx.shadowColor = '#c78cff'; ctx.shadowBlur = 22;
        ctx.strokeStyle = 'rgba(199,140,255,0.65)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(d.x, d.y, 28 * pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#c78cff';
        ctx.beginPath(); ctx.roundRect(d.x - 13, d.y - 11 + bob, 26, 22, 7); ctx.fill();
        ctx.fillStyle = '#1a1030'; ctx.fillRect(d.x - 8, d.y - 3 + bob, 16, 6);
        ctx.fillStyle = '#fff3ff'; ctx.font = '800 12px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('⚖', d.x, d.y + 31 + bob);
      } else if (d.kind === 'pod') {
        const pulse = 1 + Math.sin(d.phase * 2) * 0.08;
        ctx.shadowColor = '#ffcb6b'; ctx.shadowBlur = 18;
        ctx.strokeStyle = 'rgba(255,203,107,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(d.x, d.y, 24 * pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffcb6b';
        ctx.beginPath(); ctx.roundRect(d.x - 10, d.y - 13 + bob, 20, 26, 6); ctx.fill();
        ctx.fillStyle = '#121b36'; ctx.fillRect(d.x - 6, d.y - 3 + bob, 12, 6);
        ctx.fillStyle = '#fff8e7'; ctx.font = '800 11px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('✦', d.x, d.y + 24 + bob);
      }
      ctx.restore();
    }
  }

  _drawEnemies(ctx, engine, view) {
    for (const e of engine.enemies) {
      if (e.dead || !this._inView(view, e.x, e.y, e.radius + 12)) continue;
      // 冲刺预警线：给玩家明确的反应窗口，让「略快于主角」的突进保持公平
      if (e.dashWarn) {
        const k = Math.max(0, e.dashWarn.t / e.dashWarn.max);
        const len = e.behavior === 'charge' ? 150 : 95;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.strokeStyle = `rgba(255, 130, 110, ${(0.22 + 0.55 * (1 - k)).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(e.dashWarn.dx * len, e.dashWarn.dy * len);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save(); ctx.translate(e.x, e.y);
      const r = e.radius;
      if (e.flash > 0) ctx.globalAlpha = 0.9;
      ctx.shadowColor = e.color; ctx.shadowBlur = e.isBoss ? 24 : e.elite ? 14 : 7;
      ctx.fillStyle = e.flash > 0 ? '#ffffff' : (e.freeze > 0 ? '#9be9ff' : e.color);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.2;
      switch (e.behavior) {
        case 'tank':
          ctx.beginPath();
          ctx.moveTo(-r, -r * 0.7); ctx.lineTo(r, -r * 0.7); ctx.lineTo(r * 0.8, r); ctx.lineTo(-r * 0.8, r);
          ctx.closePath(); ctx.fill(); ctx.stroke(); break;
        case 'shooter':
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#0b1428'; ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
          break;
        case 'splitter':
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3 + engine.time;
            const px = Math.cos(a) * r, py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke(); break;
        case 'bomber':
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2); ctx.fill();
          break;
        case 'charge':
          ctx.beginPath(); ctx.moveTo(r * 1.3, 0); ctx.lineTo(-r, -r * 0.8); ctx.lineTo(-r * 0.4, 0); ctx.lineTo(-r, r * 0.8);
          ctx.closePath(); ctx.fill(); ctx.stroke(); break;
        case 'orbiter':
          ctx.beginPath();
          for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2 + engine.time * 2.4;
            const px = Math.cos(a) * r * 1.15, py = Math.sin(a) * r * 1.15;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2); ctx.fill();
          break;
        case 'reflect':
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3;
            const px = Math.cos(a) * r, py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          if ((engine.time % 2.5) < 0.28) {
            ctx.strokeStyle = '#fff3ff'; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(0, 0, r + 6, 0, Math.PI * 2); ctx.stroke();
          }
          break;
        case 'boss': {
          ctx.rotate(engine.time * 0.5);
          ctx.beginPath();
          const spikes = 8;
          for (let i = 0; i < spikes * 2; i++) {
            const a = (i / (spikes * 2)) * Math.PI * 2;
            const rr = i % 2 ? r * 0.72 : r * 1.15;
            if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
            else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#0b1024'; ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2); ctx.fill();
          break;
        }
        default:
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          break;
      }
      if (e.burn > 0) {
        ctx.strokeStyle = 'rgba(255,150,70,0.85)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, r + 3, 0, Math.PI * 2); ctx.stroke();
      }
      if (e.elite && !e.isBoss) {
        const affixColor = e.affix === 'shielded' ? '#5ee7ff' : e.affix === 'swift' ? '#ffcb6b'
          : e.affix === 'volatile' ? '#ff6b8a' : e.affix === 'splitting' ? '#c78cff' : '#ffcb6b';
        ctx.strokeStyle = affixColor; ctx.lineWidth = 1.8;
        ctx.setLineDash(e.affix === 'shielded' && !e.affixUsed ? [] : [4, 3]);
        ctx.beginPath(); ctx.arc(0, 0, r + 5, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(-r, -r - 11, r * 2, 3);
        ctx.fillStyle = affixColor; ctx.fillRect(-r, -r - 11, r * 2 * Math.max(0, e.hp / e.maxHp), 3);
      }
      if (e.isBoss && e.telegraph > 0) {
        const k = 1 - e.telegraph / 0.38;
        ctx.strokeStyle = `rgba(255,90,120,${(0.35 + k * 0.6).toFixed(2)})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, r + 14 + (1 - k) * 46, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawPlayer(ctx, engine) {
    const p = engine.player;
    ctx.save(); ctx.translate(p.x, p.y);
    if (p.invuln > 0 && Math.floor(engine.time * 18) % 2 === 0) ctx.globalAlpha = 0.55;
    // 护盾环
    if (p.shield > 0) {
      ctx.strokeStyle = `rgba(94,231,255,${0.28 + p.shield * 0.16})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, p.radius + 9 + p.shield * 3, 0, Math.PI * 2); ctx.stroke();
    }
    const ang = Math.atan2(p.facingY, p.facingX);
    ctx.rotate(ang);
    ctx.shadowColor = '#5ee7ff'; ctx.shadowBlur = 18;
    ctx.fillStyle = '#e8faff'; ctx.strokeStyle = '#5ee7ff'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(17, 0); ctx.lineTo(-11, -11); ctx.lineTo(-6, 0); ctx.lineTo(-11, 11);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // 尾焰
    const flame = 8 + Math.sin(engine.time * 25) * 4 + (p.dodgeTime > 0 ? 14 : 0);
    ctx.fillStyle = p.dodgeTime > 0 ? '#ffcb6b' : '#5ee7ff';
    ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(-8 - flame, 0); ctx.lineTo(-8, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  _drawTurrets(ctx, engine, view) {
    for (const t of engine.turrets) {
      if (!this._inView(view, t.x, t.y, 20)) continue;
      ctx.save(); ctx.translate(t.x, t.y);
      ctx.fillStyle = '#a78bfa'; ctx.shadowColor = '#a78bfa'; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e8ddff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(t.angle) * 14, Math.sin(t.angle) * 14); ctx.stroke();
      ctx.restore();
    }
  }

  _drawOrbit(ctx, engine) {
    for (const w of engine.weapons) {
      if (!w.points) continue;
      const def = WEAPON_MAP[w.id];
      const evolved = !!def?.evolved;
      for (const pt of w.points) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.a + engine.time * 5);
        ctx.shadowColor = evolved ? '#ffcb6b' : '#5ee7ff';
        ctx.shadowBlur = 14;
        ctx.fillStyle = evolved ? '#ffe2a0' : '#a9f4ff';
        if (def?.kind === 'aegis') {
          ctx.strokeStyle = evolved ? '#ffcb6b' : '#5ee7ff'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(11, 0); ctx.lineTo(0, 13); ctx.lineTo(-11, 0); ctx.closePath();
          ctx.stroke(); ctx.fillStyle = 'rgba(94,231,255,0.2)'; ctx.fill();
        } else {
          ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -6); ctx.lineTo(-4, 0); ctx.lineTo(-8, 6); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  _drawBullets(ctx, engine, view) {
    ctx.save();
    for (const b of engine.bullets) {
      if (!this._inView(view, b.x, b.y, 20)) continue;
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  _drawEnemyBullets(ctx, engine, view) {
    ctx.save();
    for (const b of engine.ebullets) {
      if (!this._inView(view, b.x, b.y, 18)) continue;
      ctx.fillStyle = b.color; ctx.shadowColor = b.color; ctx.shadowBlur = 9;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.radius * 0.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawObserverOverlay(ctx, engine) {
    const obs = engine.observer;
    const p = engine.player;
    if (!obs) return;
    const v = obs.lastVector || { x: 0, y: 0 };
    const steer = obs.steer || { x: 1, y: 0 };
    ctx.save();

    // 相位冻结：冷色时间波纹
    if (obs.flags.timeFreeze) {
      ctx.strokeStyle = 'rgba(155,233,255,0.22)'; ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const r = ((engine.time * 40 + i * 90) % 270);
        ctx.globalAlpha = 1 - r / 270;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 危险热区：敌弹/接触风险圈 + 安全走廊扇区
    if (obs.flags.dangerViz || obs.replay?.active) {
      for (const b of engine.ebullets) {
        if (b.life <= 0) continue;
        ctx.fillStyle = 'rgba(255,70,90,0.10)';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 14, 0, Math.PI * 2); ctx.fill();
      }
      for (const e of engine.enemies) {
        if (e.dead || e.hp <= 0) continue;
        ctx.strokeStyle = 'rgba(255,120,90,0.22)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.radius + 16, 0, Math.PI * 2); ctx.stroke();
      }
      const a = Math.atan2(obs.desired?.y || 0, obs.desired?.x || 1);
      ctx.fillStyle = 'rgba(142,245,194,0.10)';
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, 96, a - 0.45, a + 0.45); ctx.closePath(); ctx.fill();
    }

    if (obs.flags.pathViz || obs.flags.telemetry || obs.replay?.active) {
      // 平滑路径拖尾
      const trail = obs.trail || [];
      if (trail.length > 1) {
        ctx.lineWidth = 2;
        for (let i = 1; i < trail.length; i++) {
          const k = i / trail.length;
          ctx.strokeStyle = `rgba(94,231,255,${(k * 0.36).toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
        }
      }
      // 敌弹预测弹道
      for (const seg of obs.predicted || []) {
        ctx.strokeStyle = `rgba(255,107,138,${(0.18 + seg.w * 0.5).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(seg.x1, seg.y1); ctx.lineTo(seg.x2, seg.y2); ctx.stroke();
      }
      ctx.setLineDash([]);
      // 转向弧：当前朝向 → 期望方向
      const a0 = Math.atan2(steer.y, steer.x);
      const a1 = Math.atan2(obs.desired.y, obs.desired.x);
      ctx.strokeStyle = 'rgba(255,203,107,0.42)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 36, a0, a1, Math.abs(a1 - a0) > Math.PI); ctx.stroke();
      // 油门环
      ctx.strokeStyle = 'rgba(94,231,255,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 22 + 10 * (obs.throttle || 0), -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * (obs.throttle || 0)); ctx.stroke();
      // 决策向量与箭头
      const tipX = p.x + v.x * 95, tipY = p.y + v.y * 95;
      ctx.strokeStyle = '#5ee7ff'; ctx.fillStyle = '#5ee7ff'; ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tipX, tipY); ctx.stroke();
      ctx.setLineDash([]);
      const a = Math.atan2(v.y, v.x);
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(a - 0.4) * 10, tipY - Math.sin(a - 0.4) * 10);
      ctx.lineTo(tipX - Math.cos(a + 0.4) * 10, tipY - Math.sin(a + 0.4) * 10);
      ctx.closePath(); ctx.fill();
      // 威胁半径
      ctx.strokeStyle = 'rgba(255,107,138,0.26)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, obs.threatRadius || 120, 0, Math.PI * 2); ctx.stroke();
    }
    if (obs.flags.god) {
      ctx.strokeStyle = 'rgba(94,231,255,0.45)'; ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius + 15 + Math.sin(engine.time * 4) * 2, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  _drawEffects(ctx, engine, view) {
    const maxParticles = (this.settings.particles === 'low' ? 80 : this.settings.particles === 'high' ? 400 : 220) * (this.lowMode ? 0.5 : 1);
    let particles = 0;
    ctx.save();
    for (const e of engine.effects) {
      const k = Math.max(0, e.life / e.maxLife);
      switch (e.kind) {
        case 'particle': {
          if (++particles > maxParticles) break;
          ctx.globalAlpha = k; ctx.fillStyle = e.color;
          ctx.fillRect(e.x, e.y, e.size || 2.5, e.size || 2.5);
          break;
        }
        case 'text':
          if (this.settings.dmg === false) break;
          ctx.globalAlpha = Math.min(1, k * 1.6);
          ctx.fillStyle = e.color;
          ctx.font = `800 ${e.text.includes('!') ? 15 : 12}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(e.text, e.x, e.y);
          break;
        case 'explosion': {
          ctx.globalAlpha = k * 0.65;
          ctx.strokeStyle = e.color; ctx.lineWidth = 3 * k;
          ctx.beginPath(); ctx.arc(e.x, e.y, e.radius * (1 - k * 0.65), 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = e.color; ctx.globalAlpha = k * 0.16;
          ctx.beginPath(); ctx.arc(e.x, e.y, e.radius * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
          break;
        }
        case 'nova': {
          ctx.globalAlpha = k * 0.75;
          ctx.strokeStyle = e.color; ctx.lineWidth = 4 * k;
          ctx.beginPath(); ctx.arc(e.x, e.y, e.radius * (1 - k * 0.8), 0, Math.PI * 2); ctx.stroke();
          break;
        }
        case 'chain': {
          ctx.globalAlpha = k;
          ctx.strokeStyle = e.color; ctx.lineWidth = 2.5;
          ctx.shadowColor = e.color; ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.moveTo(e.x1, e.y1);
          const mx = (e.x1 + e.x2) / 2 + (Math.random() - 0.5) * 18;
          const my = (e.y1 + e.y2) / 2 + (Math.random() - 0.5) * 18;
          ctx.lineTo(mx, my); ctx.lineTo(e.x2, e.y2); ctx.stroke();
          ctx.shadowBlur = 0;
          break;
        }
        case 'beam': {
          ctx.globalAlpha = k * 0.85;
          ctx.fillStyle = e.color;
          ctx.beginPath(); ctx.moveTo(e.x, e.y);
          ctx.arc(e.x, e.y, e.range, e.angle - e.half, e.angle + e.half);
          ctx.closePath(); ctx.fill();
          break;
        }
        default: break;
      }
    }
    ctx.restore();
  }
}
