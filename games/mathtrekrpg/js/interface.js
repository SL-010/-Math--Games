// All DOM rendering and click handling. Game rules live in the other modules.
import { state, CONFIG, SLOTS, ELEMENTS, newRun, getMaxHp, getStats, heal, addGold, gainGold, addRelic, equipItem, sellEquipped, describeSets, backpackFull, storeInBackpack, equipFromBackpack, sellFromBackpack } from './gameState.js';
import { relicById, combosFor, activeCombos, rollRelicChoices } from './relics.js';
import { getRandomQuestion, checkAnswer, formatQuestion, answerText, getBankList, getActiveBank, setActiveBank } from './questions.js';
import { generateItem } from './items.js';
import { initDevTools, DEV } from './devtools.js';
import { activeSynergies, tagInfo, getStatus, STATUS_INFO } from './effects.js';
import * as Combat from './combat.js';
import { generateMap, availableNodes, allNodes, NODE_ICONS } from './mapGenerator.js';
import { pickEnemy, rollTreasure, applyReward, rollMystery, makeMerchantStock, rollUpgradeChoices, applyUpgrade, upgradeOwned, rollMonsterDrop, rerollTargets, rerollAbilities, replaceTarget } from './encounters.js';
import { mountNpc, pickShopTrader, getTrader } from './npc.js';
import { combatScenery, eventScenery } from './scenery.js';

const $ = id => document.getElementById(id);
const SLOT_ICON = { weapon: '🪄', hat: '🎩', robe: '👘', shoes: '🥾' };
let content, combat = null, log = [], activeNode = null, combatBg = ''; // combatBg: forest backdrop HTML, rolled once per fight

export function initUI(c) {
  content = c;
  Combat.getSpells().forEach(s => { if (s.effect) new Image().src = s.effect.src; }); // preload spell effects
  setupTooltip();
  if (!CONFIG.devMode) return;
  initDevTools(() => { if (combat && activeNode && !combat.over) renderCombat([], activeNode); }); // Alt+N toggles Developer Mode (js/devtools.js)
}
// Dev tool: finish the current encounter with no rewards and return to the map.
function skipEncounter() {
  if (!activeNode) return;
  const node = activeNode; hideModal(); clearIntro(); combat = null; clearInterval(sprite.timer);
  completeNode(node);
}
// The math box. Long / multi-line prompts (e.g. slope questions) get a smaller font so they fit.
const qHTML = (q, locked) => { const t = formatQuestion(q); return `<div class="q${t.length > 45 ? ' xlong' : t.length > 15 ? ' long' : ''}${locked ? ' locked' : ''}">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`; };
// Insert-buttons next to the answer box for banks that need symbols (e.g. √ for the Pythagorean bank).
const symButtons = (q, disabled) => (q.symbols || []).map(s => `<button type="button" class="btn sym" data-sym="${s}" tabindex="-1" title="Insert ${s === '√' ? 'square root' : s}" ${disabled ? 'disabled' : ''}>${s}</button>`).join('');
function wireSymbols(root) {
  root.querySelectorAll('[data-sym]').forEach(b => b.onclick = () => {
    const i = $('ans'); if (!i || i.disabled) return;
    const a = i.selectionStart ?? i.value.length, z = i.selectionEnd ?? a;
    i.setRangeText(b.dataset.sym, a, z, 'end'); i.focus();
  });
}
// Start-of-run menu: pick which question bank to use (remembered between runs).
function chooseBank(next) {
  const banks = getBankList(); if (banks.length < 2) return next();
  const total = banks.reduce((n, b) => n + b.count, 0), sel = getActiveBank();
  showModal(`<h2>🧮 Choose your questions</h2><p>Which math will your spells be powered by?</p>
    <select id="bankSel" class="sel"><option value="all" ${sel === 'all' ? 'selected' : ''}>🎲 All topics (mixed)</option>${banks.map(b => `<option value="${b.id}" ${sel === b.id ? 'selected' : ''}>${b.emoji} ${b.title}</option>`).join('')}</select>
    <p class="hint" id="bankInfo"></p><button class="btn" id="bankGo">Begin adventure</button>`);
  const info = () => { const v = $('bankSel').value, n = v === 'all' ? total : banks.find(b => b.id === v).count; $('bankInfo').textContent = `${n} questions in this bank`; };
  $('bankSel').onchange = info; info();
  $('bankGo').onclick = () => { setActiveBank($('bankSel').value); hideModal(); next(); };
}
export function startRun() {
  newRun(); state.map = generateMap(CONFIG.mapLayers, 1); state.maps = [state.map]; hideModal(); combat = null; activeNode = null;
  renderSidebar(); setPanel(''); $('center').innerHTML = '<div class="scene"><div class="big">🗺️</div><h2>A new journey begins...</h2></div>';
  chooseBank(() => offerRelic(rollRelicChoices(CONFIG.startRelicChoices, []), '🏺 Choose your starting relic', showMap));
}

/* ---------- helpers ---------- */
const bar = (v, max, cls) => `<div class="bar ${cls}"><i style="width:${Math.max(0, 100 * v / max)}%"></i></div>`;
function showModal(html) {
  $('modal').innerHTML = `<div class="box">${html}</div>`; $('modal').classList.remove('hidden');
  $('modal').querySelectorAll('[data-close]').forEach(b => b.onclick = hideModal);
}
function hideModal() { $('modal').classList.add('hidden'); $('modal').innerHTML = ''; }
const itemCard = (it, label = '') => `<div class="card r${it.rarity}">${it.icon ? `<img class="ico ${it.slot === 'weapon' ? 'wide' : ''}" src="${it.icon}" alt="" onerror="this.remove()">` : ''}<small>${label}</small><h3>${it.name}</h3>
  <div class="rar">${it.rarityName} ${it.slot}</div><p>${it.description}</p>
  <ul>${it.lines.map(l => `<li>${kw(l)}</li>`).join('')}</ul><div>🪙 Sells for ${it.value}</div></div>`;
// Emergent synergies (effects.js): the sidebar lists the links you actually have.
// Status keywords (Poison, Burn, Armor, Charge, Weaken) get one consistent color everywhere (see .kw-* in style.css).
const KW_RE = new RegExp('\\b(' + Object.keys(STATUS_INFO).join('|') + ')(s|ed)?\\b', 'gi');
const kw = t => String(t).replace(KW_RE, (m, w) => `<span class="kw kw-${w.toLowerCase()}">${m}</span>`);
const synergyLines = (eq = state.equipment, rel = state.relics) => activeSynergies(eq, rel).map(s => { const i = tagInfo(s.tag); return `<div class="synline">${i.icon} <b>${kw(i.name)}</b>: ${s.makers.join(', ')} ➜ ${s.users.join(', ')}</div>`; });
const synergiesHTML = () => { const l = synergyLines(); return l.length ? `<h3>Synergies</h3>${l.join('')}` : ''; };
const synergyPreview = item => {
  const now = synergyLines(), after = synergyLines({ ...state.equipment, [item.slot]: item });
  return now.length || after.length ? `<div class="setbox"><b>Synergies</b><div>Now: ${now.join('') || 'none'}</div><div>After equipping: ${after.join('') || 'none'}</div></div>` : '';
};
// Status badges (poison, burn, armor, charge...) shown during combat.
const badge = (c, who, name) => { const n = getStatus(c, who, name), i = STATUS_INFO[name]; return n > 0 ? `<span class="sbadge ${name}" title="${i.name}: ${i.help}">${i.icon} ${kw(i.name)} ${n}</span>` : ''; };
const enemyStatusHTML = c => (c.enemy.armor > 0 ? `<span class="sbadge armor" title="Armor: soaks your spell damage and Burn before HP. Poison ignores it.">🛡️ ${kw('Armor')} ${c.enemy.armor}</span>` : '') + ['poison', 'burn', 'weaken'].map(n => badge(c, 'enemy', n)).join('');
// Vegeta's Ki Orb (Combat.orbActive): his picture shows up and the green orb covers about half of the math problem box. Sizes are of the images in assets/vegeta_ki/.
const KI = { fig: { src: 'assets/vegeta_ki/figure.png', w: 416, h: 760, hx: 415, hy: 208 }, orb: { src: 'assets/vegeta_ki/orb.png', w: 404, h: 524, cx: 167, cy: 263, r: 113 } };
function clearOrb() { const o = document.getElementById('kiorb'); if (o) o.remove(); }
function syncOrb() {
  clearOrb();
  const c = combat; if (!c || c.over || c.answered || !Combat.orbActive(c)) return;
  const q = document.querySelector('#panel .q'); if (!q) return;
  const r = q.getBoundingClientRect();
  const D = Math.max(110, Math.min(r.width * 0.56, 200)), k = D / (2 * KI.orb.r); // orb core diameter ~ half of the problem box
  const cx = r.left + D * 0.45, cy = r.top + r.height / 2 - D * 0.12; // orb sits over the left half of the box (nudged up so it barely touches the answer input)
  const fh = Math.min(380, window.innerHeight * 0.5), kf = fh / KI.fig.h, handX = cx - D / 2 - 6; // Vegeta's hand points at the orb
  const o = document.createElement('div'); o.id = 'kiorb';
  o.innerHTML = `<img class="kifig" src="${KI.fig.src}" alt="" style="left:${handX - KI.fig.hx * kf}px;top:${cy - KI.fig.hy * kf}px;width:${KI.fig.w * kf}px;height:${fh}px">`
    + `<img class="kiball" src="${KI.orb.src}" alt="" style="left:${cx - KI.orb.cx * k}px;top:${cy - KI.orb.cy * k}px;width:${KI.orb.w * k}px;height:${KI.orb.h * k}px;transform-origin:${KI.orb.cx * k}px ${KI.orb.cy * k}px">`;
  document.body.appendChild(o);
}
window.addEventListener('resize', () => syncOrb());
// Enemy ability box: shows what the enemy does and what is happening right now (telegraphing).
const abilityHTML = c => {
  const a = c.enemy.ability; if (!a) return '';
  let t = a.text;
  if (a.id === 'plating') t = c.enemy.armor > 0 ? a.text : 'Its Armor is broken!';
  if (a.id === 'reaperMark') t = c.marked ? `<b>MARKED!</b> Its next hit deals +${a.bonus} damage.` : a.text;
  if (a.id === 'counterStance') { const left = (a.every || 3) - (c.turn % (a.every || 3)); t = Combat.stanceActive(c) ? (c.stanceSpent ? 'Braced, but you already took the hit. Your spells are back to full damage.' : '<b>BRACED THIS TURN!</b> Your first spell deals half damage.') : `${a.text} <i>Braces in ${left} turn${left > 1 ? 's' : ''}.</i>`; }
  if (a.id === 'orbBlind') { const left = (a.every || 2) - (c.turn % (a.every || 2)); t = Combat.orbActive(c) ? '<b>KI ORB!</b> It covers half of your math problem until you answer.' : `${a.text} <i>Next orb in ${left} turn${left > 1 ? 's' : ''}.</i>`; }
  if (a.id === 'regrowth' && a.pct) t = `Heals ${a.pct}% of its max HP at the end of every turn.`;
  if (a.id === 'primeHide' && c.hide) t = `<b>Resists ${c.hide}⚡ this turn:</b> spells costing ${c.hide} energy deal half damage. <i>(It resists a different prime each turn.)</i>`;
  return `<div class="eability">⚠️ <b>${a.name}</b>: ${kw(t)}</div>`;
};
const playerStatusHTML = c => { const h = ['armor', 'charge', 'burn'].map(n => badge(c, 'player', n)).join(''); return h ? `<div class="sbadges">${h}</div>` : ''; };
const setsHTML = (eq = state.equipment) => { const l = describeSets(eq); return l.length ? `<h3>Set bonuses</h3>${l.map(x => `<div class="setline">${x}</div>`).join('')}` : ''; };
const setPreview = item => {
  const now = describeSets(), after = describeSets({ ...state.equipment, [item.slot]: item });
  return now.length || after.length ? `<div class="setbox"><b>Set bonuses</b><div>Now: ${now.join(' | ') || 'none'}</div><div>After equipping: ${after.join(' | ') || 'none'}</div></div>` : '';
};
// Enemy name; if the enemy has nameDecor (list of emoji) little emoji float around it.
const nameHTML = e => {
  if (!e.nameDecor) return `<h2>${e.name}</h2>`;
  const d = e.nameDecor, tops = [-30, 70, 5, 85, -15, 60, 30, 95];
  return `<div class="decor"><h2>${d[0]} ${e.name} ${d[d.length - 1]}</h2>${tops.map((t, i) =>
    `<span class="hrt" style="left:${(i * 14 + 3) % 98}%;top:${t}%;animation-delay:${(i * 0.31).toFixed(2)}s">${d[i % d.length]}</span>`).join('')}</div>`;
};
// Short pop-up message (e.g. boss intro) that fades away on its own.
// Big spell animation drawn over the enemy; spell.effect = { src, frames, frameWidth, frameHeight, fps, scale } in spells.json.
function playSpellEffect(fx) {
  const target = $('sprite'); if (!fx || !target) return;
  const r = target.getBoundingClientRect(), s = fx.scale || 1, w = fx.frameWidth * s, h = fx.frameHeight * s, secs = fx.frames / (fx.fps || 20);
  const d = document.createElement('div'); d.className = 'spellfx';
  Object.assign(d.style, { width: w + 'px', height: h + 'px', left: (r.left + r.width / 2 - w / 2) + 'px', top: (r.top + r.height / 2 - h / 2) + 'px',
    backgroundImage: `url(${fx.src})`, backgroundSize: `${fx.frames * w}px ${h}px`, animation: `spellfx ${secs}s steps(${fx.frames}) forwards` });
  d.style.setProperty('--end', `-${fx.frames * w}px`);
  document.body.appendChild(d); setTimeout(() => d.remove(), secs * 1000 + 150);
}
function showBigText(text) { // large message in the middle of the screen
  const d = document.createElement('div'); d.className = 'bigtext'; d.textContent = text;
  document.body.appendChild(d); setTimeout(() => d.remove(), 1500);
}
// Pop-up message at the start of a fight. opts.style adds a CSS class (intro-dragon = huge shaking box), opts.seconds sets how long it stays.
let introEl = null, introTimer = null;
function clearIntro() { clearTimeout(introTimer); if (introEl) introEl.remove(); introEl = null; }
function showIntro(text, opts = {}) {
  clearIntro();
  const secs = opts.seconds || 3.3, d = document.createElement('div');
  d.className = 'intro' + (opts.style ? ' intro-' + opts.style : ''); d.textContent = text; d.style.setProperty('--secs', secs + 's');
  document.body.appendChild(d); introEl = d; introTimer = setTimeout(clearIntro, secs * 1000 + 100);
}
const effDepth = n => n.layer + ((n.level || 1) - 1) * CONFIG.mapLayers; // deeper levels give better loot
const setPanel = html => { clearOrb(); $('panel').innerHTML = html; };

/* ---------- relics ---------- */
const cap = s => s[0].toUpperCase() + s.slice(1);
// Synergy lines for a relic being OFFERED: only shown when taking it would complete a combo with relics you already own.
const synergyHTML = r => {
  const owned = state.relics || [];
  if (owned.includes(r.id)) return '';
  return combosFor(r.id).filter(c => c.ids.filter(i => i !== r.id).every(i => owned.includes(i))).map(c => {
    const others = c.ids.filter(i => i !== r.id).map(i => (relicById(i) || { name: i }).name);
    return `<div class="syn on">🔗 <b>${c.name}</b> (with your ${others.join(', ')}): ${kw(c.desc)}</div>`;
  }).join('');
};
const relicTipHTML = r => `<b>${r.name}</b><div>${kw(r.desc)}</div>`;
function setupTooltip() {
  const tip = document.createElement('div'); tip.id = 'tip'; tip.className = 'hidden'; document.body.appendChild(tip);
  document.addEventListener('mouseover', e => {
    const el = e.target.closest && e.target.closest('[data-relic]'), r = el && relicById(el.dataset.relic);
    if (!r) return tip.classList.add('hidden');
    tip.innerHTML = relicTipHTML(r); tip.classList.remove('hidden');
    const b = el.getBoundingClientRect(); let x = b.right + 10; if (x + tip.offsetWidth > innerWidth - 8) x = Math.max(8, b.left - tip.offsetWidth - 10);
    tip.style.left = x + 'px'; tip.style.top = Math.max(8, Math.min(b.top, innerHeight - tip.offsetHeight - 8)) + 'px';
  });
}
const hideTip = () => { const t = $('tip'); if (t) t.classList.add('hidden'); };
const relicsHTML = () => {
  const owned = state.relics || [], rs = owned.map(relicById).filter(Boolean);
  if (!rs.length) return '';
  return `<h3>Relics</h3><div class="relics">${rs.map(r => `<div class="relic" data-relic="${r.id}"><img src="${r.icon}" alt="${r.name}"></div>`).join('')}</div>` +
    activeCombos(owned).map(c => `<div class="setline">🔗 <b>${c.name}</b>: ${kw(c.desc)}</div>`).join('');
};
// Modal to pick one of several relics (or just accept a single found relic), then calls done().
function offerRelic(choices, title, done) {
  if (!choices.length) return done();
  showModal(`<h2>${title}</h2><div class="rchoices">${choices.map((r, i) => `<div class="rcard"><img class="rimg" src="${r.icon}" alt=""><h3>${r.name}</h3><p>${kw(r.desc)}</p>${synergyHTML(r)}<button class="btn" data-pick="${i}">Take</button></div>`).join('')}</div>`);
  $('modal').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { addRelic(choices[+b.dataset.pick].id); hideModal(); renderSidebar(); done(); });
}

// After beating a normal or elite enemy: pick one of two random permanent upgrades (CONFIG.victoryUpgrades).
function offerUpgrade(done) {
  const choices = rollUpgradeChoices(); if (!choices.length) return done();
  showModal(`<h2>⬆️ Victory upgrade: choose one</h2><div class="rchoices">${choices.map((u, i) => { const n = upgradeOwned(u);
    return `<div class="rcard"><div class="uicon">${u.icon}</div><h3>${u.name}</h3><p>${kw(u.desc)}</p><p class="hint">${n ? `You have taken this ${n}×` : 'New'}</p><button class="btn" data-pick="${i}">Take</button></div>`; }).join('')}</div>`);
  $('modal').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { applyUpgrade(choices[+b.dataset.pick]); hideModal(); renderSidebar(); done(); });
}

export function renderSidebar() {
  hideTip(); const max = getMaxHp();
  $('sidebar').innerHTML = `<h2>Character Info</h2>${bar(state.hp, max, 'hp')}
   <div class="stat">❤️ ${state.hp} / ${max}</div><div class="stat">🪙 Gold: ${state.gold}</div>
   <div class="stat">🧪 Potions: ${state.potions}</div><div class="stat">✨ Elixirs: ${state.elixirs}</div>${relicsHTML()}<h3>Equipment</h3>` +
    `<div class="eslots">` + SLOTS.map(s => {
      const it = state.equipment[s], label = s[0].toUpperCase() + s.slice(1);
      const art = it ? (it.icon ? `<img class="eico" src="${it.icon}" alt="" onerror="this.replaceWith('${SLOT_ICON[s]}')">` : `<span class="eemoji">${SLOT_ICON[s]}</span>`)
                     : `<span class="ghost">${SLOT_ICON[s]}</span>`;
      return `<div class="eslot ${s} ${it ? 'r' + it.rarity : 'empty'}" data-slot="${s}" title="${it ? it.name + '&#10;' + it.lines.join('&#10;') : label + ' (empty)'}">${art}<span class="elabel">${label}</span></div>`;
    }).join('') + `</div>` + backpackHTML() + setsHTML() + synergiesHTML();
  $('sidebar').querySelectorAll('.eslot').forEach(el => el.onclick = () => {
    const it = state.equipment[el.dataset.slot];
    if (it) showModal(itemCard(it, 'Equipped') + '<button class="btn" data-close>Close</button>');
  });
  $('sidebar').querySelectorAll('.bslot[data-bp]').forEach(el => el.onclick = () => openBackpackItem(+el.dataset.bp));
}
// Backpack: spare items shown under Equipment. Click one to compare / equip (swaps with the worn piece) / sell (merchant only).
const backpackHTML = () => {
  const bp = state.backpack || [];
  return `<h3>Backpack <small>${bp.length}/${CONFIG.backpackSize}</small></h3><div class="bslots">` + Array.from({ length: CONFIG.backpackSize }, (_, i) => {
    const it = bp[i]; if (!it) return `<div class="bslot empty"></div>`;
    const art = it.icon ? `<img class="eico" src="${it.icon}" alt="" onerror="this.replaceWith('${SLOT_ICON[it.slot]}')">` : `<span class="eemoji">${SLOT_ICON[it.slot]}</span>`;
    return `<div class="bslot r${it.rarity}" data-bp="${i}" title="${it.name}&#10;${it.lines.join('&#10;')}">${art}<span class="elabel">${it.slot[0].toUpperCase() + it.slot.slice(1)}</span></div>`;
  }).join('') + `</div>`;
};
function openBackpackItem(i) {
  const it = (state.backpack || [])[i]; if (!it) return;
  const old = state.equipment[it.slot], inShop = activeNode && activeNode.type === 'merchant', inFight = combat && !combat.over;
  showModal(`<h2>🎒 Backpack</h2><div class="compare">${old ? itemCard(old, 'Currently equipped') : '<div class="card"><h3>Nothing equipped</h3></div>'}<span>⇄</span>${itemCard(it, 'In backpack')}</div>${setPreview(it)}${synergyPreview(it)}
    ${inFight ? '<p class="hint">You can\'t change gear in the middle of a fight.</p>' : ''}
    <button class="btn" id="bpEq" ${inFight ? 'disabled' : ''}>${old ? 'Swap with equipped' : 'Equip'}</button>
    ${inShop ? `<button class="btn" id="bpSell">Sell for ${it.value} 🪙</button>` : ''}<button class="btn" data-close>Close</button>`);
  $('bpEq').onclick = () => { equipFromBackpack(i); hideModal(); renderSidebar(); refreshShop(); };
  if (inShop) $('bpSell').onclick = () => { sellFromBackpack(i); hideModal(); renderSidebar(); refreshShop(); };
}
let refreshShop = () => {}; // set by showMerchant so the shop redraws after a backpack action

/* ---------- item discovery ---------- */
function discoverItem(item, done, header = 'New equipment!', pre = '') {
  const old = state.equipment[item.slot];
  showModal(`<h2>${header}</h2>${pre}<div class="compare">${old ? itemCard(old, 'Currently equipped') : '<div class="card"><h3>Nothing equipped</h3></div>'}<span>➜</span>${itemCard(item, 'New')}</div>${setPreview(item)}${synergyPreview(item)}
    <button class="btn" id="eq">Equip new item</button><button class="btn" id="bp" ${backpackFull() ? 'disabled' : ''}>🎒 Store in backpack (${(state.backpack || []).length}/${CONFIG.backpackSize})</button><button class="btn" id="sell">Sell for ${item.value} 🪙</button>`);
  $('bp').onclick = () => { storeInBackpack(item); hideModal(); renderSidebar(); done(); };
  $('eq').onclick = () => { equipItem(item); hideModal(); renderSidebar(); done(); };
  $('sell').onclick = () => { addGold(item.value); hideModal(); renderSidebar(); done(); };
}

/* ---------- map ---------- */
export function showMap() {
  clearIntro(); // all levels' maps are stacked; the newest level appears underneath
  combat = null; renderSidebar();
  const avail = availableNodes(state.map, state.currentNodeId).map(n => n.id);
  const W = 1000, H = 330, byId = {};
  const blocks = state.maps.map((map, mi) => {
    const lvl = mi + 1, nodes = allNodes(map);
    nodes.forEach(n => { byId[n.id] = n; });
    const xOf = l => 60 + l * (W - 120) / (map.layers.length - 1);
    const pos = n => ({ x: xOf(n.layer), y: (n.index + 1) * H / (map.layers[n.layer].length + 1) });
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="map">`;
    nodes.forEach(n => n.next.forEach(id => { const a = pos(n), b = pos(byId[id]);
      svg += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="path"/>`; }));
    nodes.forEach(n => { const p = pos(n);
      const cls = n.done ? 'done' : avail.includes(n.id) ? 'avail' : '';
      svg += `<g class="node ${cls} t-${n.type}" data-id="${n.id}" transform="translate(${p.x},${p.y})"><circle r="${n.type === 'boss' ? 34 : 26}"/><text y="9">${NODE_ICONS[n.type]}</text></g>`; });
    return `<div class="level ${lvl === state.level ? 'current' : 'past'}" id="lvl${lvl}"><h3>Level ${lvl}</h3>${svg}</svg></div>`;
  });
  $('center').innerHTML = `<h2>The Road Ahead</h2>${blocks.join('')}<p class="hint">Click a glowing node to continue your journey.</p>`;
  $('center').querySelectorAll('.node.avail').forEach(g => g.onclick = () => startNode(byId[g.dataset.id]));
  setPanel(`<h3>Legend</h3>${Object.entries(NODE_ICONS).map(([k, v]) => `<div>${v} ${k}</div>`).join('')}
    <p class="hint">Solve math problems in battle to earn energy for spells.</p>`);
  const cur = $('lvl' + state.level); if (cur) cur.scrollIntoView({ block: 'nearest' });
}

function completeNode(node) {
  activeNode = null; node.done = true; state.currentNodeId = node.id;
  if (node.type !== 'boss') return showMap();
  state.level < CONFIG.levels ? showLevelComplete() : showEnd(true);
}
// After a level's boss: generate the next level's map (appended underneath) and continue.
function showLevelComplete() {
  renderSidebar(); setPanel('');
  const boss = combat && combat.enemy ? combat.enemy.name : 'The boss';
  showModal(`<h2>🎉 Level ${state.level} complete!</h2><p>${boss} has been defeated.<br>A new road opens deeper in the realm... enemies grow stronger.</p><button class="btn" id="next">Continue</button>`);
  $('next').onclick = () => {
    hideModal(); state.level++;
    state.map = generateMap(CONFIG.mapLayers, state.level); state.maps.push(state.map); state.currentNodeId = null;
    showMap();
  };
}

function startNode(node) {
  activeNode = node; state.depth = effDepth(node);
  ({ monster: startFight, elite: startFight, boss: startFight, treasure: showTreasure, merchant: showMerchant, mystery: showMystery, rest: showRest })[node.type](node);
}

/* ---------- combat ---------- */
function startFight(node, tier) {
  combat = Combat.startCombat(pickEnemy(tier || node.type, content.enemies, state.level), node.layer, node.level);
  combatBg = combatScenery(combat.enemy.habitat);
  log = [`${combat.enemy.name} appears!`, ...(combat.startEvents || []).map(e => e.text)]; startSprite(combat.enemy); renderCombat([], node);
  if (combat.enemy.intro) showIntro(combat.enemy.intro, { style: combat.enemy.introStyle, seconds: combat.enemy.introSeconds });
}
function renderCombat(events, node) {
  const c = combat, e = c.enemy;
  events.forEach(ev => ev.text && log.push(ev.text)); log = log.slice(-8);
  renderSidebar();
  $('center').innerHTML = `<div class="arena"><div class="enemyBox"><div class="fightstage">${combatBg}<div class="sprite" id="sprite">${e.sheet ? '<div class="sheet"></div>' : e.sprite ? `<img src="${e.sprite}" alt="${e.name}" onerror="this.replaceWith('${e.emoji || '👾'}')">` : (e.emoji || '👾')}</div></div>${nameHTML(e)}
    ${bar(e.hp, e.maxHp, 'ehp')}<div>${e.hp} / ${e.maxHp} HP · ⚔️ next hit: ${Combat.enemyDamage(c)} · 💨 ${Math.round(Combat.enemyMissChance(c) * 100)}% miss${enemyStatusHTML(c)}</div>${abilityHTML(c)}<p class="hint">${e.description || ''}</p></div>
    <div class="log">${log.map(l => `<p>${l}</p>`).join('')}</div></div>`;
  applySpriteFrame();
  setPanel(`<h3>❤️ ${state.hp}/${getMaxHp()} &nbsp; ⚡ ${c.energy}</h3>${playerStatusHTML(c)}
   ${Combat.answersAllowed() > 1 && !c.over ? `<div class="hint">Question ${Math.min((c.answersGiven || 0) + 1, Combat.answersAllowed())} of ${Combat.answersAllowed()}${c.answersGiven > 0 && !c.answered ? ` · worth ${CONFIG.secondAnswerEnergy}⚡` : ''}</div>` : ''}
   ${qHTML(c.question, c.answered || c.over)}
   <div class="row"><input id="ans" autocomplete="off" ${c.answered ? 'disabled' : ''}>${symButtons(c.question, c.answered)}<button class="btn" id="sub" ${c.answered ? 'disabled' : ''}>Submit</button></div>
   <h4>Spells</h4>${Combat.getSpells().map(sp => { const cost = Combat.spellCost(sp, c), el = Combat.spellElement(sp);
     const w = Combat.spellWeaken(sp), inf = sp.inflict && STATUS_INFO[sp.inflict.status];
     return `<button class="btn spell ${el || ''}" data-spell="${sp.id}" ${w ? `title="Applies ${w} Weaken: the enemy's next attack deals ${w} less."` : inf ? `title="Applies ${sp.inflict.amount} ${inf.name} to the enemy."` : ''} ${c.energy < cost ? 'disabled' : ''}>${(ELEMENTS[el] || {}).icon || ''} ${sp.name} — ${cost}⚡ · ${Combat.spellDamage(sp, c)} dmg${w ? `<span class="spfx">❄️ ${kw('Applies ' + w + ' Weaken')}</span>` : ''}${inf ? `<span class="spfx">${inf.icon} ${kw('Applies ' + sp.inflict.amount + ' ' + inf.name)}</span>` : ''}</button>`; }).join('')}
   <h4>Items</h4><button class="btn" id="pot" ${state.potions < 1 || c.energy < Combat.potionCost() ? 'disabled' : ''}>🧪 Potion (${Combat.potionCost()}⚡) ×${state.potions}</button>
   <button class="btn" id="eli" ${state.elixirs < 1 ? 'disabled' : ''}>✨ Elixir (+${CONFIG.elixirEnergy}⚡) ×${state.elixirs}</button>
   <button class="btn end" id="end">End Turn</button>${DEV.active ? '<button class="btn dev" id="devskip">⏭ Skip Encounter</button>' : ''}`);
  const act = fn => () => { const ev = fn(); renderCombat(ev, node); fx(ev); if (c.over === 'win') playSprite('dead'); if (c.over) setTimeout(() => finishFight(node), 1300); };
  if (!c.over) {
    wireSymbols($('panel'));
    $('sub').onclick = act(() => Combat.submitAnswer(c, $('ans').value));
    $('ans').onkeydown = ev => { if (ev.key === 'Enter') $('sub').click(); };
    if (!c.answered) $('ans').focus();
    $('panel').querySelectorAll('[data-spell]').forEach(b => b.onclick = act(() => Combat.castSpell(c, b.dataset.spell)));
    $('pot').onclick = act(() => Combat.usePotion(c)); $('eli').onclick = act(() => Combat.useElixir(c));
    $('end').onclick = act(() => Combat.endTurn(c));
    if ($('devskip')) $('devskip').onclick = () => skipEncounter();
  }
  syncOrb();
}
function fx(events) {
  events.forEach(ev => {
    if (ev.fx === 'hitEnemy') { $('sprite').classList.add('shake'); if (combat.over !== 'win') playSprite('hurt'); }
    if (ev.fx === 'hitEnemy') { const sp = Combat.getSpells().find(s => s.id === ev.spell); if (sp) playSpellEffect(sp.effect); }
    if (ev.fx === 'hitPlayer' || ev.fx === 'blocked') playSprite('attack');
    if (ev.fx === 'miss') { playSprite('attack'); showBigText('MISSED! 💨'); }
    if (ev.fx === 'hitPlayer') { $('sidebar').classList.add('flash'); setTimeout(() => $('sidebar').classList.remove('flash'), 400); }
    if (ev.fx === 'ok' || ev.fx === 'bad') { $('panel').classList.add(ev.fx); setTimeout(() => $('panel').classList.remove(ev.fx), 500); }
    if (ev.float) { const f = document.createElement('div'); f.className = 'float'; f.textContent = ev.float; $('center').appendChild(f); setTimeout(() => f.remove(), 1000); }
  });
}
function finishFight(node) {
  if (activeNode !== node) return; // encounter was skipped (dev shortcut) during the delay
  if (combat.over === 'lose') return showEnd(false);
  const gold = gainGold(combat.goldReward + (getStats().victoryGold || 0)); renderSidebar();
  if (node.type === 'boss') return state.level < CONFIG.levels
    ? offerRelic(rollRelicChoices(CONFIG.bossRelicChoices, state.relics), '👑 Boss reward: choose a relic', () => completeNode(node)) : completeNode(node);
  const loot = `<p>${combat.enemy.name} defeated. You loot <b>${gold} 🪙</b>.</p>`, drop = rollMonsterDrop(effDepth(node), combat.enemy); // basic enemies: 10% gear drop
  if (drop) return discoverItem(drop, () => offerUpgrade(() => completeNode(node)), '🏆 Victory!', `${loot}<p>💎 It dropped a piece of gear!</p>`);
  showModal(`<h2>🏆 Victory!</h2>${loot}<button class="btn" id="go">Continue</button>`);
  $('go').onclick = () => {
    hideModal();
    if (node.type !== 'elite') return offerUpgrade(() => completeNode(node));
    discoverItem(generateItem(effDepth(node) + 1), () => offerRelic(rollRelicChoices(CONFIG.eliteRelicChoices, state.relics), '💀 Elite reward: choose a relic', () => offerUpgrade(() => completeNode(node))));
  };
}

/* ---------- sprite sheet animation: enemy.sheet.states maps game state -> animation names ---------- */
const sprite = { sheet: null, state: 'idle', name: null, frame: 0, timer: null };
function playSprite(state) { // states: idle (loops randomly), attack, hurt (one-shot, then idle), dead (holds last frame)
  const sh = sprite.sheet; if (!sh) return;
  const list = (sh.states && (sh.states[state] || sh.states.idle)) || Object.keys(sh.animations);
  sprite.state = state; sprite.frame = 0;
  if (state === 'attack' && list.length > 1) { sprite.attackIdx = ((sprite.attackIdx ?? -1) + 1) % list.length; sprite.name = list[sprite.attackIdx]; } // attacks cycle through their animations in order
  else sprite.name = list[Math.floor(Math.random() * list.length)];
  applySpriteFrame();
}
function startSprite(enemy) {
  clearInterval(sprite.timer); sprite.sheet = enemy.sheet || null; sprite.attackIdx = -1;
  if (enemy.ability && enemy.ability.id === 'orbBlind') [KI.fig.src, KI.orb.src].forEach(u => { new Image().src = u; }); // preload the Ki Orb pictures
  if (!sprite.sheet) return;
  Object.values(sprite.sheet.animations).forEach(a => { new Image().src = a.src; }); // preload
  playSprite('idle');
  sprite.timer = setInterval(() => {
    if (!combat || !$('sprite') || !$('sprite').querySelector('.sheet')) return clearInterval(sprite.timer);
    const frames = sprite.sheet.animations[sprite.name].frames;
    if (++sprite.frame >= frames) {
      if (sprite.state === 'dead') sprite.frame = frames - 1; else return playSprite('idle');
    }
    applySpriteFrame();
  }, 1000 / (sprite.sheet.fps || 10));
}
function applySpriteFrame() {
  const el = $('sprite') && $('sprite').querySelector('.sheet'), sh = sprite.sheet;
  if (!el || !sh) return;
  const a = sh.animations[sprite.name], fw = (a.frameWidth || sh.frameWidth || sh.frameSize) * sh.scale, fh = (sh.frameHeight || sh.frameSize) * sh.scale, crop = (sh.cropTop || 0) * sh.scale;
  Object.assign(el.style, {
    width: fw + 'px', height: (fh - crop) + 'px', backgroundImage: `url(${a.src})`,
    backgroundSize: `${a.frames * fw}px ${fh}px`, backgroundPosition: `-${sprite.frame * fw}px -${crop}px`,
    transform: sh.flip ? 'scaleX(-1)' : ''
  });
}

/* ---------- other encounters ---------- */
function showTreasure(node) {
  renderSidebar(); setPanel('<h3>Treasure</h3><p class="hint">Open the chest to claim your reward.</p>');
  $('center').innerHTML = '<div class="scene"><img class="chestimg" src="assets/treasure_chest.png" alt="Treasure chest"><h2>A treasure chest!</h2><button class="btn" id="open">Open chest</button></div>';
  $('open').onclick = () => {
    const rw = rollTreasure(effDepth(node)), next = () => completeNode(node);
    if (rw.kind === 'item') return discoverItem(rw.item, next);
    if (rw.kind === 'relic') return offerRelic([rw.relic], '🏺 You found a relic!', next);
    applyReward(rw); renderSidebar();
    const txt = { gold: `${rw.amount} gold 🪙`, potion: `${rw.amount} health potion(s) 🧪`, elixir: 'an Energy Elixir ✨' }[rw.kind];
    showModal(`<h2>Treasure!</h2><p>You found ${txt}.</p><button class="btn" id="go">Take it</button>`);
    $('go').onclick = () => { hideModal(); next(); };
  };
}
function showMystery(node) {
  const ev = rollMystery(); renderSidebar(); setPanel('<h3>Mystery</h3><p class="hint">Something unusual lies ahead...</p>');
  // Events can star an NPC (ev.npc = trader id from data/traders.json): she's animated instead of the ❓ icon.
  const npcData = ev.npc && getTrader(ev.npc), icon = npcData ? '<div class="npcsprite eventnpc" id="npc"></div>' : '<div class="big">❓</div>';
  const mountScene = mood => { if (npcData && $('npc')) { const sh = npcData.sheet; mountNpc($('npc'), npcData, { start: mood === 'happy' ? (sh.happy || [])[0] : (sh.talk || [])[0] }); } };
  const scn = eventScenery(ev.title), head = `${icon}<h2>${ev.title}</h2><p>${ev.text}</p>`;
  const finish = res => {
    renderSidebar();
    $('center').innerHTML = `${scn}<div class="scene">${icon}<h2>${ev.title}</h2><p>${res.text}</p><button class="btn" id="go">Continue</button></div>`; mountScene(res.mood);
    $('go').onclick = () => res.fight ? startFight(node, 'monster') : res.item ? discoverItem(res.item, () => completeNode(node)) : completeNode(node);
  };
  if (ev.reroll) { // pick one item, reroll its abilities, then keep the new version or the original
    const targets = rerollTargets();
    $('center').innerHTML = `${scn}<div class="scene">${head}<div class="rchoices">${targets.map((t, i) => `<div class="rpick">${itemCard(t.item, t.where === 'equip' ? 'Equipped' : 'Backpack')}<button class="btn" data-t="${i}">Reroll abilities</button></div>`).join('')}</div><button class="btn" id="walk">Walk away</button></div>`; mountScene();
    $('walk').onclick = () => finish({ text: 'You thank the enchanter and walk on.' });
    $('center').querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
      const t = targets[+b.dataset.t], fresh = rerollAbilities(t.item);
      showModal(`<h2>✨ Abilities reforged!</h2><div class="compare">${itemCard(t.item, 'Original')}<span>➜</span>${itemCard(fresh, 'Reforged')}</div><button class="btn" id="keepnew">Keep reforged</button><button class="btn" id="keepold">Keep original</button>`);
      $('keepnew').onclick = () => { replaceTarget(t, fresh); hideModal(); finish({ text: 'The enchanter weaves his magic. Your item hums with new power.' }); };
      $('keepold').onclick = () => { hideModal(); finish({ text: 'You decide the original suits you better.' }); };
    });
    return;
  }
  if (ev.riddle) { // math riddle: uses the question banks
    const q = getRandomQuestion();
    $('center').innerHTML = `${scn}<div class="scene">${head}${qHTML(q)}<div class="row"><input id="ans" autocomplete="off">${symButtons(q)}<button class="btn" id="sub">Answer</button></div></div>`; mountScene(); wireSymbols($('center'));
    $('sub').onclick = () => finish(checkAnswer(q, $('ans').value) ? ev.riddle.win(effDepth(node)) : ev.riddle.lose());
    $('ans').onkeydown = e => { if (e.key === 'Enter') $('sub').click(); }; $('ans').focus();
    return;
  }
  $('center').innerHTML = `${scn}<div class="scene">${head}${ev.choices.map((c, i) => `<button class="btn" data-i="${i}" ${c.enabled && !c.enabled() ? 'disabled' : ''}>${c.label}</button>`).join('')}</div>`;
  mountScene();
  $('center').querySelectorAll('[data-i]').forEach(b => b.onclick = () => finish(ev.choices[+b.dataset.i].run(effDepth(node))));
}
function showRest(node) {
  renderSidebar(); setPanel('<h3>Rest area</h3><p class="hint">Choose one.</p>');
  const up = Object.entries(CONFIG.restUpgrade)[0];
  $('center').innerHTML = `<div class="scene"><div class="big">🏕️</div><h2>A quiet campfire</h2>
   <button class="btn" id="heal">Heal ${Math.round(CONFIG.restHealPercent * 100)}% of max HP</button>
   <button class="btn" id="upg">Upgrade: permanent +${up[1]} ${up[0]}</button></div>`;
  $('heal').onclick = () => { heal(Math.ceil(getMaxHp() * CONFIG.restHealPercent)); completeNode(node); };
  $('upg').onclick = () => { state.bonusStats[up[0]] = (state.bonusStats[up[0]] || 0) + up[1]; completeNode(node); };
}
// Compact shop card: small icon + name + stat lines, with the buy button pinned to the bottom of the card.
function shopCard(s, i) {
  if (!s) return `<div class="scard sold"><div class="sname">Sold out</div></div>`;
  const it = s.item, afford = state.gold >= s.price;
  return `<div class="scard r${it.rarity}" title="${it.description}">
    <div class="shead">${it.icon ? `<img class="sico" src="${it.icon}" alt="" onerror="this.remove()">` : `<span class="sico emo">${SLOT_ICON[it.slot]}</span>`}
      <div><div class="sname">${it.name}</div><div class="srar">${it.rarityName} ${it.slot[0].toUpperCase() + it.slot.slice(1)}</div></div></div>
    <ul class="slines">${it.lines.map(l => `<li>${kw(l)}</li>`).join('')}</ul>
    <button class="btn buy" data-buy="${i}" ${afford ? '' : 'disabled'}>Buy · ${s.price} 🪙</button></div>`;
}
function showMerchant(node) {
  const stock = makeMerchantStock(effDepth(node)), trader = pickShopTrader(); // a random trader greets you each visit
  setPanel(trader ? `<h3>${trader.name}</h3><div class="traderbox"><div class="bubble" id="bubble"></div><div class="stage"><div class="npcsprite" id="npc"></div></div></div><p class="hint">Buy potions or gear, or switch to the Sell tab to sell gear.</p>`
    : '<h3>Merchant</h3><p class="hint">Buy potions or gear, or switch to the Sell tab to sell gear.</p>');
  const npc = trader ? mountNpc($('npc'), trader, { bubble: $('bubble') }) : null; if (npc) npc.greet();
  let tab = 'buy'; // the shop has two screens: Buy and Sell
  const sellCard = (it, where, attr) => `<div class="scard r${it.rarity}" title="${it.description}">
    <span class="where">${where}</span>
    <div class="shead">${it.icon ? `<img class="sico" src="${it.icon}" alt="" onerror="this.remove()">` : `<span class="sico emo">${SLOT_ICON[it.slot]}</span>`}
      <div><div class="sname">${it.name}</div><div class="srar">${it.rarityName} ${it.slot[0].toUpperCase() + it.slot.slice(1)}</div></div></div>
    <ul class="slines">${it.lines.map(l => `<li>${kw(l)}</li>`).join('')}</ul>
    <button class="btn sellbtn" ${attr}>Sell · +${it.value} 🪙</button></div>`;
  const buyHTML = stock => `<div class="shopgrid">
        <div class="scard">
          <div class="shead"><span class="sico emo">🧪</span><div><div class="sname">Health Potion</div><div class="srar">You have ×${state.potions}</div></div></div>
          <ul class="slines"><li>Restores ${CONFIG.potionHeal} HP in battle</li><li>Costs ${Combat.potionCost()}⚡ to use</li></ul>
          <button class="btn buy" data-buy="potion" ${state.gold < CONFIG.potionPrice ? 'disabled' : ''}>Buy · ${CONFIG.potionPrice} 🪙</button></div>
        ${stock.items.map(shopCard).join('')}
      </div>
      ${stock.relic ? `<div class="relicoffer" data-relic="${stock.relic.relic.id}"><img class="rico" src="${stock.relic.relic.icon}" alt=""><div class="rtxt"><b>🏺 ${stock.relic.relic.name}</b><span>${kw(stock.relic.relic.desc)}</span></div><button class="btn buy" data-buy="relic" ${state.gold < stock.relic.price ? 'disabled' : ''}>Buy · ${stock.relic.price} 🪙</button></div>` : ''}`;
  const sellHTML = () => {
    const cards = [...SLOTS.filter(sl => state.equipment[sl]).map(sl => sellCard(state.equipment[sl], '⚔️ Equipped', `data-sell="${sl}"`)),
      ...(state.backpack || []).map((it, i) => sellCard(it, '🎒 Backpack', `data-sellbp="${i}"`))];
    return cards.length ? `<p class="hint selhint">Pick an item to sell. Equipped gear will be removed.</p><div class="shopgrid">${cards.join('')}</div>`
      : `<div class="nosell"><div class="big">💰</div><p>You have nothing to sell.<br>Equip or stash some gear first.</p></div>`;
  };
  const render = () => {
    renderSidebar();
    $('center').innerHTML = `<div class="shopwrap">
      <div class="shophead"><h2>🛒 Traveling Merchant</h2><div class="gold">🪙 ${state.gold}</div></div>
      <div class="shoptabs"><button class="tab ${tab === 'buy' ? 'on' : ''}" data-tab="buy">🛍️ Buy</button><button class="tab ${tab === 'sell' ? 'on' : ''}" data-tab="sell">💰 Sell</button></div>
      ${tab === 'buy' ? buyHTML(stock) : sellHTML()}
      <div class="shopfoot"><button class="btn end leave" id="leave">Leave shop</button></div></div>`;
    $('center').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
    $('center').querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
      if (npc) npc.react('buy');
      if (b.dataset.buy === 'relic') { state.gold -= stock.relic.price; addRelic(stock.relic.relic.id); stock.relic = null; return render(); }
      if (b.dataset.buy === 'potion') { state.gold -= CONFIG.potionPrice; state.potions++; return render(); }
      const s = stock.items[+b.dataset.buy]; state.gold -= s.price; stock.items[+b.dataset.buy] = null;
      renderSidebar(); discoverItem(s.item, render);
    });
    $('center').querySelectorAll('[data-sell]').forEach(b => b.onclick = () => { sellEquipped(b.dataset.sell); if (npc) npc.react('sell'); render(); });
    $('center').querySelectorAll('[data-sellbp]').forEach(b => b.onclick = () => { sellFromBackpack(+b.dataset.sellbp); if (npc) npc.react('sell'); render(); });
    $('leave').onclick = () => { refreshShop = () => {}; completeNode(node); };
  };
  refreshShop = render; render();
}

/* ---------- end screens ---------- */
function showEnd(won) {
  renderSidebar(); setPanel('');
  $('center').innerHTML = `<div class="scene"><div class="big">${won ? '👑' : '💀'}</div><h2>${won ? `Victory! You defeated ${combat && combat.enemy ? combat.enemy.name : 'the final boss'}!` : 'Game over — your journey ends here.'}</h2>
   <button class="btn" id="again">Start a new run</button></div>`;
  $('again').onclick = startRun;
}
