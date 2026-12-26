// 界面渲染与 DOM 管理
import {
  CHARACTERS, WEAPONS, WEAPON_MAP, RELICS, RELIC_MAP,
  ENEMIES, BOSSES, TALENTS, ACHIEVEMENTS, RARITY, MODE_NAMES, BOON_MAP, SYNERGY_MAP,
  SYNERGIES, BOONS,
} from './data.js';
import { talentCost } from './storage.js';

const $ = id => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
export { fmtTime };

export class UI {
  constructor() {
    this.screens = {};
    document.querySelectorAll('.screen').forEach(el => { this.screens[el.id.replace('screen-', '')] = el; });
    this.toastEl = $('toast');
    this.toastTimer = null;
  }
  showScreen(name) {
    for (const k in this.screens) this.screens[k].classList.toggle('active', k === name);
  }
  toast(msg, ms = 2200) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.add('hidden'), ms);
  }
  showOverlay(id, visible) {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !visible);
  }
  hideAllOverlays() {
    ['overlay-levelup', 'overlay-pause', 'overlay-result', 'overlay-observer'].forEach(id => this.showOverlay(id, false));
  }

  renderTitle(save) {
    $('title-dust').textContent = save.dust;
    $('title-best').textContent = save.stats.bestScore || 0;
  }

  renderChars(selectedId, mode, onSelect) {
    $('char-mode-label').textContent = MODE_NAMES[mode] || '远征模式';
    const list = $('char-list');
    list.innerHTML = CHARACTERS.map(c => {
      const w = WEAPON_MAP[c.startWeapon];
      const bars = Object.entries(c.bars).map(([k, v]) =>
        `<span class="char-bar">${k}<i style="--v:${v * 20}%"></i></span>`).join('');
      return `<div class="char-card ${c.id === selectedId ? 'selected' : ''}" data-char="${c.id}">
        <div class="char-avatar">${c.icon}</div>
        <div class="char-info">
          <div class="char-name">${esc(c.name)} <span class="tag">${esc(c.title)}</span></div>
          <div class="char-weapon">初始武器：${w.icon} ${esc(w.name)}</div>
          <div class="char-desc">${esc(c.desc)}　<b style="color:var(--amber)">${esc(c.passive)}</b></div>
          <div class="char-bars">${bars}</div>
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('.char-card').forEach(el => {
      el.addEventListener('click', () => {
        if (onSelect) onSelect(el.dataset.char);
        else this.renderChars(el.dataset.char, mode, onSelect);
      });
    });
    return selectedId;
  }

  renderTalents(save, onBuy, onReset) {
    $('talents-dust').textContent = save.dust;
    const list = $('talent-list');
    list.innerHTML = TALENTS.map(t => {
      const lv = save.talents[t.id] || 0;
      const max = lv >= t.max;
      const cost = max ? 0 : t.costs[lv];
      const afford = save.dust >= cost;
      return `<div class="info-card ${max ? 'maxed' : ''}">
        <div class="card-ico ${lv ? 'rare' : ''}">${t.icon}</div>
        <div class="card-main">
          <div class="card-title">${esc(t.name)} <span class="tag ${max ? 'done' : ''}">Lv.${lv}/${t.max}</span></div>
          <div class="card-desc">${esc(t.desc)}</div>
          ${max ? '' : `<div class="card-meta">下一级消耗 ✦ ${cost}</div>`}
        </div>
        <button class="card-action" data-buy="${t.id}" ${max || !afford ? 'disabled' : ''}>${max ? '已满' : '升级'}</button>
      </div>`;
    }).join('');
    list.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => onBuy(b.dataset.buy)));
    $('btn-reset-talents').onclick = onReset;
  }

  renderCodex(save, tab = 'weapon') {
    const dataMap = { weapon: WEAPONS, relic: RELICS, enemy: ENEMIES, boss: BOSSES, synergy: SYNERGIES, boon: BOONS };
    const seen = save.codex[tab] || [];
    const list = $('codex-list');
    list.innerHTML = dataMap[tab].map(item => {
      const found = tab === 'synergy' || tab === 'boon' ? true : seen.includes(item.id);
      const rarity = item.rarity || (item.isBoss || tab === 'synergy' || tab === 'boon' ? 'legend' : '');
      const rInfo = RARITY[rarity];
      const title = found ? esc(item.name) : '？？？';
      const desc = found ? esc(item.desc || item.passive || `${item.hp} 生命 · ${item.damage} 伤害 · ${item.speed} 速度`) : '在战斗中遭遇或获得后解锁';
      return `<div class="info-card ${found ? '' : 'locked'}">
        <div class="card-ico ${rInfo?.cls || ''}">${found ? item.icon : '?'}</div>
        <div class="card-main">
          <div class="card-title">${title} ${rInfo ? `<span class="tag ${rInfo.cls}">${rInfo.name}</span>` : ''}${item.evolved ? '<span class="tag legend">进化</span>' : ''}${found ? '<span class="tag done">已收录</span>' : ''}</div>
          <div class="card-desc">${desc}</div>
          ${found && tab === 'weapon' && item.evolveTo ? `<div class="card-meta">进化材料：${esc(RELIC_MAP[item.evolveRelic]?.name || '')} → ${esc(WEAPON_MAP[item.evolveTo]?.name || '')}</div>` : ''}
          ${tab === 'synergy' ? `<div class="card-meta">组合：${esc(WEAPON_MAP[item.a]?.name || '')} + ${esc(WEAPON_MAP[item.b]?.name || '')}（含进化形态）</div>` : ''}
        </div>
      </div>`;
    }).join('');
  }

  renderAchievements(save) {
    const total = ACHIEVEMENTS.length;
    const got = save.achievements.length;
    $('ach-progress').textContent = `${got}/${total}`;
    $('ach-list').innerHTML = ACHIEVEMENTS.map(a => {
      const ok = save.achievements.includes(a.id);
      return `<div class="info-card ${ok ? 'maxed' : 'locked'}">
        <div class="card-ico ${ok ? 'legend' : ''}">${a.icon}</div>
        <div class="card-main">
          <div class="card-title">${esc(a.name)} ${ok ? '<span class="tag done">已达成</span>' : ''}</div>
          <div class="card-desc">${esc(a.desc)}</div>
        </div>
      </div>`;
    }).join('');
  }

  renderLeaderboard(save, tab = 'main') {
    const list = save.leaderboard[tab] || [];
    $('lb-list').innerHTML = list.length ? list.map((e, i) => {
      const c = CHARACTERS.find(x => x.id === e.charId);
      const date = e.date ? ` · ${e.date}` : '';
      return `<div class="lb-row">
        <div class="lb-rank">${i === 0 ? '♛' : i + 1}</div>
        <div class="lb-main"><b>${esc(e.charName || c?.name || '拾荒者')}</b><small>Lv.${e.level || 1} · ${fmtTime(e.time)} · 击杀 ${e.kills || 0}${date}</small></div>
        <div class="lb-score">${e.score}</div>
      </div>`;
    }).join('') : '<div class="info-card"><div class="card-main"><div class="card-desc">暂无记录，去打一局吧！</div></div></div>';
  }

  renderSettings(save, onChange) {
    const s = save.settings;
    $('set-sfx').value = s.sfx; $('val-sfx').textContent = s.sfx + '%';
    $('set-bgm').value = s.bgm; $('val-bgm').textContent = s.bgm + '%';
    $('set-shake').checked = s.shake; $('val-shake').textContent = s.shake ? '开' : '关';
    $('set-dmg').checked = s.dmg; $('val-dmg').textContent = s.dmg ? '开' : '关';
    $('set-particles').value = s.particles; $('val-particles').textContent = { low: '精简', normal: '标准', high: '华丽' }[s.particles];
    $('set-lowperf').value = s.lowperf; $('val-lowperf').textContent = { auto: '自动', on: '省电', off: '画质' }[s.lowperf];
    $('set-speed').value = String(s.speed); $('val-speed').textContent = s.speed + '×';
    const bind = (id, key, parse) => {
      const el = $(id);
      el.oninput = el.onchange = () => onChange(key, parse(el));
    };
    bind('set-sfx', 'sfx', el => Number(el.value));
    bind('set-bgm', 'bgm', el => Number(el.value));
    bind('set-shake', 'shake', el => el.checked);
    bind('set-dmg', 'dmg', el => el.checked);
    bind('set-particles', 'particles', el => el.value);
    bind('set-lowperf', 'lowperf', el => el.value);
    bind('set-speed', 'speed', el => Number(el.value));
  }

  renderChoices(choices, onPick, rerolls, onReroll, boonMode = false) {
    $('levelup-tag').textContent = boonMode ? 'STAR BOON' : 'LV UP';
    $('levelup-title').textContent = boonMode ? '星环祝福' : '共鸣升阶';
    $('levelup-desc').textContent = boonMode ? '星王陨落，选定一道永久赐福' : '选择一项强化，让回响更响亮';
    $('btn-reroll').classList.toggle('hidden', boonMode);
    const wrap = $('upgrade-cards');
    wrap.innerHTML = choices.map((c, i) => {
      const r = RARITY[c.rarity] || RARITY.common;
      const tag = c.type === 'evolve' ? '进化' : c.type === 'relic' ? '遗物' : c.isNew ? '新武器' : '升阶';
      const lvl = c.type === 'evolve' ? 'EVOLVE' : c.type === 'relic' ? `Lv.${c.level} → ${c.level + 1}` : `Lv.${c.level} → ${c.level + 1}`;
      return `<button class="up-card ${r.cls}" data-pick="${i}">
        <div class="up-icon">${c.icon}</div>
        <div class="up-body">
          <div class="up-title">${esc(c.name)}
            <span class="tag ${r.cls}">${r.name}</span>
            <span class="tag">${tag}</span>
          </div>
          <div class="up-desc">${esc(c.desc)}</div>
          <div class="card-meta">${lvl}${c.type === 'weapon' ? ` / 上限 ${c.maxLevel}` : ''} · 按 ${i + 1} 选择</div>
        </div>
      </button>`;
    }).join('');
    wrap.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => onPick(Number(b.dataset.pick))));
    const rr = $('btn-reroll');
    rr.disabled = rerolls <= 0;
    $('reroll-info').textContent = rerolls > 0 ? `(剩余 ${rerolls} 次 · R)` : '(已用完)';
    rr.onclick = onReroll;
  }

  updateHud(engine, speed, dodgeCdRatio) {
    const p = engine.player;
    $('hud-hp-fill').style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
    $('hud-hp-text').textContent = `${Math.ceil(p.hp)}/${p.maxHp}${p.shield ? ' ⛨' + p.shield : ''}`;
    $('hud-xp-fill').style.width = `${Math.min(100, (p.xp / p.xpNext) * 100)}%`;
    $('hud-level').textContent = `Lv.${p.level}`;
    $('hud-kills').textContent = `☠ ${engine.stats.kills}`;
    $('hud-dust').textContent = `✦ ${engine.stats.dust}`;
    $('hud-timer').textContent = fmtTime(engine.time);
    $('hud-phase').textContent = engine.biome.name;
    $('btn-speed').textContent = speed + '×';
    const boss = engine.boss;
    $('hud-boss').classList.toggle('hidden', !boss || boss.hp <= 0);
    if (boss && boss.hp > 0) {
      $('hud-boss-name').textContent = `${boss.def.icon} ${boss.def.name} · 阶段 ${boss.phase}`;
      $('hud-boss-hp-text').textContent = `${Math.ceil(boss.hp)}/${boss.maxHp}`;
      $('hud-boss-fill').style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    }
    const showEvent = engine.eventBannerTimer > 0;
    $('hud-event').classList.toggle('hidden', !showEvent);
    if (showEvent) {
      $('hud-event').textContent = engine.activeEvent
        ? `${engine.activeEvent.icon || '✦'} ${engine.activeEvent.name} · ${engine.activeEvent.desc}`
        : `✦ 进入 ${engine.biome.name}`;
    }
    const combo = engine.stats.combo;
    $('hud-combo').classList.toggle('hidden', combo < 5);
    if (combo >= 5) $('hud-combo').textContent = `${combo} 连击`;
    const buildKey = engine.weapons.map(w => w.id + ':' + w.level).join('|');
    if (buildKey !== this._lastBuildKey) {
      this._lastBuildKey = buildKey;
      $('hud-build').innerHTML = engine.weapons.map(w => {
        const def = WEAPON_MAP[w.id];
        if (!def) return '';
        return `<span class="build-chip ${def.evolved ? 'evolved' : ''}" title="${esc(def.name)}">${def.icon}${!def.evolved ? `<em>${w.level}</em>` : ''}</span>`;
      }).join('');
    }
    const synKey = engine.activeSynergies.map(s => s.id).join('|');
    if (synKey !== this._lastSynKey) {
      this._lastSynKey = synKey;
      $('hud-synergy').innerHTML = engine.activeSynergies.map(s =>
        `<span class="syn-chip" title="${esc(s.desc)}">${s.icon} ${esc(s.name)}</span>`).join('');
    }
    $('hud-assisted').classList.toggle('hidden', !engine.assisted);
    $('btn-observer').classList.toggle('hidden', !engine.observer?.unlocked);
    const tp = $('telemetry-panel');
    tp.classList.toggle('hidden', !engine.observer?.flags.telemetry);
    if (engine.observer?.flags.telemetry) tp.textContent = engine.observer.telemetryText(engine, this.fps || 60);
    const dodge = $('btn-dodge');
    dodge.classList.toggle('cooling', p.dodgeCd > 0);
    $('dodge-cd').textContent = p.dodgeCd > 0 ? p.dodgeCd.toFixed(1) : '';
  }

  renderPauseBuild(engine) {
    const p = engine.player;
    const weapons = engine.weapons.map(w => {
      const d = WEAPON_MAP[w.id];
      return d ? `${d.icon} ${esc(d.name)}` : '';
    }).filter(Boolean).join(' · ');
    const relics = Object.entries(engine.relics).map(([id, lv]) => {
      const d = RELIC_MAP[id];
      return d ? `${d.icon}${esc(d.name)} Lv.${lv}` : '';
    }).filter(Boolean).join(' · ');
    const synergies = engine.activeSynergies.map(s => `${s.icon} ${esc(s.name)}`).join(' · ') || '暂无';
    const boons = engine.boons.map(id => BOON_MAP[id]?.name || id);
    return `<h4>当前构筑</h4>
      <div class="pb-row"><span>武器</span><span>${weapons}</span></div>
      <div class="pb-row"><span>遗物</span><span>${relics || '暂无'}</span></div>
      <div class="pb-row"><span>连携</span><span>${synergies}</span></div>
      <div class="pb-row"><span>祝福</span><span>${boons.join(' · ') || '暂无'}</span></div>
      <div class="pb-row"><span>伤害 / 攻速 / 暴击</span><span>×${engine.damageMult.toFixed(2)} / -${Math.round(engine.haste * 100)}% / ${Math.round(engine.critChance * 100)}%</span></div>
      <div class="pb-row"><span>击杀 / DPS / 最大连击</span><span>${engine.stats.kills} / ~${engine.summary().dps} / ${engine.stats.maxCombo}</span></div>`;
  }

  renderResult(sum, save, rank) {
    const win = sum.result === 'victory';
    $('result-badge').textContent = win ? '♛' : '✦';
    $('result-title').textContent = win ? '终焉回响 · 通关' : '回响终止';
    $('result-sub').textContent = win
      ? '你撑过了整场星环崩塌，把坠落谱成了传奇。'
      : (sum.mode === 'endless' ? '星潮没有尽头，但你的纪录又向前了一步。' : '残骸终会重聚，下一次回响会更响亮。');
    $('result-stats').innerHTML = [
      ['存活时间', fmtTime(sum.time)],
      ['最终等级', `Lv.${sum.level}`],
      ['击杀异体', sum.kills],
      ['综合评分', sum.score],
      ['获得星尘', sum.assisted ? '✦ 0（辅助局）' : `✦ ${sum.dust}`],
      ['击败星王', sum.bosses],
      ['平均 DPS', sum.dps || 0],
      ['最高连击', sum.maxCombo],
    ].map(([k, v]) => `<div class="res-cell"><span>${k}</span><b>${v}</b></div>`).join('');
    const notes = [];
    if (rank >= 0 && rank < 10) notes.push(`🏆 本地榜第 ${rank + 1} 名`);
    if (sum.evolutions > 0) notes.push(`✴ 武器进化 ×${sum.evolutions}`);
    if (sum.synergies?.length) notes.push(`❅ 连携 ×${sum.synergies.length}`);
    if (sum.boons?.length) notes.push(`♛ 祝福 ×${sum.boons.length}`);
    if (sum.noHit3) notes.push('⛨ 前三分钟无伤');
    $('result-records').textContent = notes.join('　');
    $('result-assisted').classList.toggle('hidden', !sum.assisted);
    this.showOverlay('overlay-result', true);
  }
}
