// 界面渲染与 DOM 管理
import {
  CHARACTERS, WEAPONS, WEAPON_MAP, RELICS, RELIC_MAP,
  ENEMIES, BOSSES, TALENTS, ACHIEVEMENTS, RARITY, MODE_NAMES, BOON_MAP, SYNERGY_MAP,
  SYNERGIES, BOONS, ULTIMATES, COMBO_RANKS, LORE, CONTRACTS, BOUNTIES, DIFFICULTY_MAP,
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
    ['overlay-levelup', 'overlay-pause', 'overlay-result', 'overlay-observer', 'overlay-shop', 'overlay-tutorial', 'overlay-event'].forEach(id => this.showOverlay(id, false));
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
    const dataMap = { weapon: WEAPONS, relic: RELICS, enemy: ENEMIES, boss: BOSSES, synergy: SYNERGIES, boon: BOONS, lore: LORE };
    const seen = save.codex[tab] || [];
    const list = $('codex-list');
    list.innerHTML = dataMap[tab].map(item => {
      const found = tab === 'synergy' || tab === 'boon' || tab === 'lore' ? true : seen.includes(item.id);
      const rarity = item.rarity || (item.isBoss || tab === 'synergy' || tab === 'boon' ? 'legend' : '');
      const rInfo = RARITY[rarity];
      const title = found ? esc(item.name || item.title) : '？？？';
      const desc = found ? esc(item.desc || item.text || item.passive || `${item.hp} 生命 · ${item.damage} 伤害 · ${item.speed} 速度`) : '在战斗中遭遇或获得后解锁';
      return `<div class="info-card ${found ? '' : 'locked'}">
        <div class="card-ico ${rInfo?.cls || ''}">${found ? (item.icon || '▤') : '?'}</div>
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

  renderStatsOverview(save) {
    const s = save.stats;
    const winRate = s.runs ? Math.round((s.wins / s.runs) * 100) : 0;
    $('stats-overview').innerHTML = [
      ['总场次', s.runs], ['通关次数', s.wins], ['胜率', winRate + '%'],
      ['累计击杀', s.kills], ['最长存活', fmtTime(s.bestTime)], ['最高评分', s.bestScore],
    ].map(([k, v]) => `<div class="ov-cell"><span>${k}</span><b>${v}</b></div>`).join('');
  }

  renderLeaderboard(save, tab = 'main') {
    this.renderStatsOverview(save);
    const list = save.leaderboard[tab] || [];
    $('lb-list').innerHTML = list.length ? list.map((e, i) => {
      const c = CHARACTERS.find(x => x.id === e.charId);
      const date = e.date ? ` · ${e.date}` : '';
      return `<div class="lb-row">
        <div class="lb-rank">${i === 0 ? '♛' : i + 1}</div>
        <div class="lb-main"><b>${esc(e.charName || c?.name || '拾荒者')}</b>${e.difficulty ? `<span class="tag ${e.difficulty === 'nightmare' || e.difficulty === 'singularity' ? 'legend' : ''}">${esc(DIFFICULTY_MAP[e.difficulty]?.name || e.difficulty)}</span>` : ''}<small>Lv.${e.level || 1} · ${fmtTime(e.time)} · 击杀 ${e.kills || 0}${date}</small></div>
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
    $('set-vibrate').checked = s.vibrate !== false; $('val-vibrate').textContent = s.vibrate !== false ? '开' : '关';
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
    bind('set-vibrate', 'vibrate', el => el.checked);
  }

  // 武器升级的实际数值预览：让玩家看清这一级到底带来什么，而不是只看到抽象描述
  _weaponPreview(engine, c) {
    if (!engine || c.type !== 'weapon' || c.type === 'evolve') return '';
    const cur = engine.weapons.find(w => w.id === c.id);
    const next = engine.weaponStats({ id: c.id, level: (cur?.level || 0) + 1 });
    if (!next) return '';
    const prev = cur ? engine.weaponStats(cur) : null;
    const parts = [];
    if (prev) {
      if (Math.round(prev.damage) !== Math.round(next.damage)) parts.push(`伤害 ${Math.round(prev.damage)}→${Math.round(next.damage)}`);
      if (Math.abs(prev.cooldown - next.cooldown) > 0.01) parts.push(`冷却 ${prev.cooldown.toFixed(2)}→${next.cooldown.toFixed(2)}s`);
      if (next.count !== prev.count) parts.push(`弹数 ${prev.count}→${next.count}`);
      if (next.radius && Math.round(next.radius) !== Math.round(prev.radius)) parts.push(`范围 ${Math.round(prev.radius)}→${Math.round(next.radius)}`);
    } else {
      parts.push(`伤害 ${Math.round(next.damage)} · 冷却 ${next.cooldown.toFixed(2)}s · 弹数 ${next.count}`);
    }
    return parts.length ? `<div class="up-preview">${esc(parts.join(' · '))}</div>` : '';
  }

  renderChoices(choices, onPick, rerolls, onReroll, boonMode = false, meta = null, aiPick = -1, engine = null) {
    const auto = aiPick >= 0;
    $('levelup-tag').textContent = auto ? '✦ AI 自动选择' : meta ? meta.tag : boonMode ? 'STAR BOON' : 'LV UP';
    $('levelup-title').textContent = meta ? meta.title : boonMode ? '星环祝福' : '共鸣升阶';
    $('levelup-desc').textContent = (meta ? meta.desc : boonMode ? '星王陨落，选定一道永久赐福' : '选择一项强化，让回响更响亮')
      + (auto ? ' · AI 正在自动确认…' : '');
    $('btn-reroll').classList.toggle('hidden', boonMode || !!meta || auto);
    const wrap = $('upgrade-cards');
    wrap.innerHTML = choices.map((c, i) => {
      const r = RARITY[c.rarity] || RARITY.common;
      const tag = meta ? '抉择' : c.type === 'evolve' ? '进化' : c.type === 'relic' ? '遗物' : c.isNew ? '新武器' : '升阶';
      const lvl = meta ? (c.dustCost ? `需要 ✦ ${c.dustCost}` : '收益与代价并存') : boonMode ? '星环赐福 · 永久生效' : c.type === 'evolve' ? 'EVOLVE' : `Lv.${c.level} → ${c.level + 1}`;
      const disabled = !!c.disabled || (c.dustCost !== undefined && meta?.dust !== undefined && c.dustCost > meta.dust);
      return `<button class="up-card ${r.cls}${i === aiPick ? ' ai-pick' : ''}" data-pick="${i}" ${disabled ? 'disabled' : ''}>
        <div class="up-icon">${c.icon}</div>
        <div class="up-body">
          <div class="up-title">${esc(c.name)}
            ${meta ? '' : `<span class="tag ${r.cls}">${r.name}</span>`}
            <span class="tag">${tag}</span>
            ${i === aiPick ? '<span class="tag ai-pick-tag">✦ AI 选择</span>' : ''}
          </div>
          <div class="up-desc">${esc(c.desc)}</div>
          ${!meta && !boonMode ? this._weaponPreview(engine, c) : ''}
          <div class="card-meta">${lvl}${!meta && c.type === 'weapon' ? ` / 上限 ${c.maxLevel}` : ''} · ${auto ? (i === aiPick ? '即将自动选择' : '可手动抢选') : `按 ${i + 1} 选择`}</div>
        </div>
      </button>`;
    }).join('');
    wrap.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => onPick(Number(b.dataset.pick))));
    const rr = $('btn-reroll');
    rr.disabled = rerolls <= 0;
    $('reroll-info').textContent = rerolls > 0 ? `(剩余 ${rerolls} 次 · R)` : '(已用完)';
    rr.onclick = onReroll;
  }

  renderShop(engine, onBuy, onSkip, aiPick = -1) {
    $('shop-dust').textContent = engine.stats.dust;
    const auto = aiPick >= 0;
    $('shop-cards').innerHTML = engine.shopChoices.map((o, i) => {
      const afford = engine.stats.dust >= o.price;
      return `<button class="up-card rare${i === aiPick ? ' ai-pick' : ''}" data-buy="${i}" ${afford ? '' : 'disabled'}>
        <div class="up-icon">${o.icon}</div>
        <div class="up-body">
          <div class="up-title">${esc(o.name)} <span class="tag legend">✦ ${o.price}</span>${i === aiPick ? '<span class="tag ai-pick-tag">✦ AI 选择</span>' : ''}</div>
          <div class="up-desc">${esc(o.desc)}</div>
          <div class="card-meta">${auto ? (i === aiPick ? 'AI 即将自动购买' : '按 1/2/3 可手动抢购') : `按 ${i + 1} 购买`}${afford ? '' : ' · 星尘不足'}</div>
        </div>
      </button>`;
    }).join('');
    $('shop-cards').querySelectorAll('[data-buy]').forEach(b => {
      if (!b.disabled) b.addEventListener('click', () => onBuy(Number(b.dataset.buy)));
    });
    $('btn-shop-skip').onclick = onSkip;
    this.showOverlay('overlay-shop', true);
  }

  clearTransient() {
    this.loreUntil = 0; this.bossBannerUntil = 0; this.feverUntil = 0;
    this._lastBuildKey = null; this._lastSynKey = null; this._lastContractKey = null;
    ['hud-lore', 'hud-boss-banner', 'hud-fever', 'hud-event', 'hud-combo', 'hud-boss', 'telemetry-panel', 'hud-lowhp', 'hud-evolve-flash'].forEach(id => $(id)?.classList.add('hidden'));
  }
  showLore(lore) {
    $('hud-lore').innerHTML = `<b>${esc(lore.title)}</b>${esc(lore.text)}`;
    $('hud-lore').classList.remove('hidden');
    this.loreUntil = performance.now() + 6500;
  }
  showBossBanner(name) {
    const el = $('hud-boss-banner');
    el.textContent = `⚠ ${name} 降临 ⚠`;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    this.bossBannerUntil = performance.now() + 2400;
  }
  showFever(rank) {
    const el = $('hud-fever');
    el.textContent = `${rank} 级回响 · 狂热增益`;
    el.classList.remove('hidden');
    this.feverUntil = performance.now() + 2200;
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
    if (combo >= 5) $('hud-combo').textContent = `${combo} 连击 · ${engine.comboRank}`;

    // 星能大招
    const ready = engine.energy >= engine.maxEnergy && engine.ultCd <= 0;
    $('hud-energy-fill').style.width = `${Math.min(100, engine.energy)}%`;
    $('hud-energy-fill').classList.toggle('ready', ready);
    $('hud-energy-text').textContent = ready ? `✦ ${engine.char.name.split('·')[1]?.trim() || ''} 就绪 · 按 Q` : `星能 ${Math.floor(engine.energy)}%`;
    const ultBtn = $('btn-ult');
    ultBtn.classList.toggle('ready', ready);
    const ultDef = ULTIMATES[engine.char.id];
    $('ult-ico').textContent = ultDef?.icon || '✦';
    $('ult-label').textContent = ready ? '释放' : (ultDef?.name?.slice(0, 2) || '星能');

    // 星环悬赏 + 契约进度
    const cKey = `${engine.bountyIndex}:${engine.bountyProgress}|` + engine.contracts.map(c => `${c.def.id}:${c.progress}:${c.done}`).join('|');
    if (cKey !== this._lastContractKey) {
      this._lastContractKey = cKey;
      const b = BOUNTIES[engine.bountyIndex];
      const bountyHtml = b
        ? `<span class="bounty-chip">❖ 悬赏 ${engine.bountiesDone + 1}/${BOUNTIES.length} · ${b.icon} ${esc(b.name)} ${engine.bountyProgress}/${b.goal}</span>`
        : `<span class="bounty-chip done">❖ 悬赏圆满 · ${BOUNTIES.length}/${BOUNTIES.length}</span>`;
      $('hud-contracts').innerHTML = bountyHtml + engine.contracts.map(c =>
        `<span class="contract-chip ${c.done ? 'done' : ''}">${c.done ? '✓' : c.def.icon} ${esc(c.def.name)} ${c.progress}/${c.def.goal}</span>`).join('');
    }
    const now = performance.now();
    if (this.loreUntil && now > this.loreUntil) { this.loreUntil = 0; $('hud-lore').classList.add('hidden'); }
    if (this.bossBannerUntil && now > this.bossBannerUntil) { this.bossBannerUntil = 0; $('hud-boss-banner').classList.add('hidden'); }
    if (this.feverUntil && now > this.feverUntil) { this.feverUntil = 0; $('hud-fever').classList.add('hidden'); }
    if (engine.fever > 0 && !this.feverUntil) {
      $('hud-fever').textContent = `回响狂热 +${Math.round(engine.feverBonus * 100)}% 伤害 · ${engine.fever.toFixed(1)}s`;
      $('hud-fever').classList.remove('hidden');
    } else if (engine.fever <= 0 && !this.feverUntil) $('hud-fever').classList.add('hidden');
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
    const diffEl = $('hud-diff');
    const d = DIFFICULTY_MAP[engine.difficulty];
    diffEl.textContent = d ? `${d.icon} ${d.name}` : '';
    diffEl.className = 'hud-diff' + (engine.difficulty === 'singularity' || engine.difficulty === 'nightmare' ? ' nightmare' : engine.difficulty === 'hard' ? ' hard' : ' hidden');
    $('hud-assisted').classList.toggle('hidden', !engine.assisted);
    $('btn-observer').classList.toggle('hidden', !engine.observer?.unlocked);
    const tp = $('telemetry-panel');
    tp.classList.toggle('hidden', !engine.observer?.flags.telemetry);
    if (engine.observer?.flags.telemetry) tp.textContent = engine.observer.telemetryText(engine, this.fps || 60, 1000 / (this.fps || 60));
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
      <div class="pb-row"><span>击杀 / DPS / 最大连击</span><span>${engine.stats.kills} / ~${engine.summary().dps} / ${engine.stats.maxCombo}</span></div>
      <div class="pb-row"><span>星能 / 大招</span><span>${Math.floor(engine.energy)}% · ${esc(ULTIMATES[engine.char.id]?.name || '')}</span></div>
      <div class="pb-row"><span>回响契约</span><span>${engine.contracts.map(c => `${c.done ? '✓' : ''}${esc(c.def.name)} ${c.progress}/${c.def.goal}`).join(' · ')}</span></div>`;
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
      ['完成契约', `${sum.contractsDone || 0}/${sum.contractsTotal || 3}`],
      ['星环悬赏', `${sum.bountiesDone || 0}/${sum.bountiesTotal || BOUNTIES.length}`],
      ['星潮波次', sum.waveIndex || 0],
    ].map(([k, v]) => `<div class="res-cell"><span>${k}</span><b>${v}</b></div>`).join('');
    const notes = [];
    if (sum.comboRank && ['S', 'SS'].includes(sum.comboRank)) notes.push(`❖ 连击评级 ${sum.comboRank}`);
    if (rank >= 0 && rank < 10) notes.push(`🏆 本地榜第 ${rank + 1} 名`);
    if (sum.evolutions > 0) notes.push(`✴ 武器进化 ×${sum.evolutions}`);
    if (sum.synergies?.length) notes.push(`❅ 连携 ×${sum.synergies.length}`);
    if (sum.boons?.length) notes.push(`♛ 祝福 ×${sum.boons.length}`);
    if (sum.noHit3) notes.push('⛨ 前三分钟无伤');
    if (sum.difficultyName && sum.difficultyName !== '标准') notes.push(`${DIFFICULTY_MAP[sum.difficulty]?.icon || ''} ${sum.difficultyName}难度`);
    if (sum.exposures >= 10) notes.push(`◈ 躲避率 ${Math.round((sum.dodgeRate || 0) * 100)}%`);
    if (sum.perfectDodges) notes.push(`↯ 极限闪避 ×${sum.perfectDodges}`);
    if (sum.eventChoices) notes.push(`✧ 星域奇遇 ×${sum.eventChoices}`);
    $('result-records').textContent = notes.join('　');
    $('result-assisted').classList.toggle('hidden', !sum.assisted);
    this.showOverlay('overlay-result', true);
  }
}
