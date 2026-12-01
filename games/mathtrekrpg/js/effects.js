// Emergent-synergy engine (no DOM). Items and relics can carry `rules`; the rules never reference each other,
// they only read/write SHARED things: statuses (poison, burn, armor, charge...), energy, and spell elements.
// So any combination of pieces can chain together without per-combo code.
//
// Rule shapes (JSON):
//   Trigger: { "on": "spellCast", "if": [["spell.element","=","arcane"]], "do": [ {"act":"status","to":"enemy","status":"poison","amount":1} ] }
//   Modifier: { "mod": "element", "to": "arcane" }  |  { "mod": "damage"|"cost", "amount": N|{from,...}, "if": [...] }
// Triggers: combatStart, turnStart, turnEnd, answerCorrect, answerWrong, spellCast, poisonTick, burnTick, armorAbsorb, damageTaken, enemyMiss, enemyWeakened, potionDrink
//   (enemyWeakened fires whenever Weaken is added to the enemy, by Ice Bolt or by a rule; rules reacting to it don't re-trigger it)
// Conditions: [path, op, value]; ops = < <= > >= != ; value may be "$path" to compare with another path.
// Paths: enemy.<status|hp|hpPct>, player.<status|hp|hpPct>, energy, streak, spellsCast, lastElement, spell.element|cost|id|damage, amount (event size)
// Actions: status (to, status, amount, set?), energy, heal, gold, damage (to the enemy).  amount = N or {from:path, mult, add, min, max}
import { state, SLOTS, ELEMENTS, getMaxHp, heal, gainGold } from './gameState.js';
import { relicById } from './relics.js';

export const STATUS_INFO = {
  poison: { icon: '☠️', name: 'Poison', who: 'enemy', help: 'Deals damage equal to its stacks at the end of every turn, ignoring Armor. Never fades.' },
  burn: { icon: '🔥', name: 'Burn', who: 'enemy', help: 'Deals damage equal to its stacks at the end of every turn then loses 1 stack. Armor absorbs it.' },
  weaken: { icon: '❄️', name: 'Weaken', who: 'enemy', help: "Reduces the enemy's next attack." },
  armor: { icon: '🛡️', name: 'Armor', who: 'player', help: 'Absorbs incoming damage 1:1. Expires at the start of your next turn.' },
  charge: { icon: '🔋', name: 'Charge', who: 'player', help: 'Your next spell deals +1 damage per stack, then all stacks are spent.' }
};
// poison/weaken live on the enemy object (legacy fields); everything else in a status map.
export function getStatus(c, who, name) {
  if (who === 'enemy') return name === 'poison' || name === 'weaken' ? (c.enemy[name] || 0) : ((c.enemy.status || {})[name] || 0);
  return (c.pstatus || {})[name] || 0;
}
export function setStatus(c, who, name, v) {
  v = Math.max(0, Math.round(v));
  if (who === 'enemy') { if (name === 'poison' || name === 'weaken') c.enemy[name] = v; else (c.enemy.status = c.enemy.status || {})[name] = v; }
  else (c.pstatus = c.pstatus || {})[name] = v;
  return v;
}

// Damage to the enemy goes through its Armor first (enemy.armor, e.g. Clanker / TANK). Burn goes through it too; only Poison skips it.
export function damageEnemy(c, n) {
  const e = c.enemy, absorbed = Math.min(e.armor || 0, n);
  e.armor = (e.armor || 0) - absorbed; e.hp = Math.max(0, e.hp - (n - absorbed));
  return { dealt: n - absorbed, absorbed };
}

/* ---------- rule sources ---------- */
export function activeRules() {
  const out = [];
  for (const slot of SLOTS) { const it = state.equipment[slot]; if (it && it.rules) for (const rule of it.rules) out.push({ rule, src: { name: it.name, icon: '🧬' } }); }
  for (const id of state.relics || []) { const r = relicById(id); if (r && r.rules) for (const rule of r.rules) out.push({ rule, src: { name: r.name, icon: '🏺' } }); }
  return out;
}

/* ---------- evaluation ---------- */
const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
const OPS = { '=': (a, b) => a == b, '!=': (a, b) => a != b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b };
export function makeCtx(c, extra = {}) {
  const e = c.enemy, ctx = {
    energy: c.energy, turn: { energyGained: c.gained || 0 }, streak: c.streak || 0, spellsCast: c.spellsCast || 0, lastElement: c.lastElement || '',
    enemy: { hp: e.hp, hpPct: Math.round(100 * e.hp / e.maxHp) }, player: { hp: state.hp, hpPct: Math.round(100 * state.hp / getMaxHp()) }, ...extra
  };
  for (const [name, i] of Object.entries(STATUS_INFO)) ctx[i.who][name] = getStatus(c, i.who, name);
  ctx.enemy.armor = e.armor || 0; ctx.player.burn = getStatus(c, 'player', 'burn'); // burn can also be on the player (Dragon Lord)
  return ctx;
}
const passes = (conds, ctx) => (conds || []).every(([p, op, v]) => {
  const a = get(ctx, p) ?? 0, b = typeof v === 'string' && v[0] === '$' ? (get(ctx, v.slice(1)) ?? 0) : v;
  return OPS[op] ? OPS[op](a, b) : false;
});
function amountOf(spec, ctx) {
  if (typeof spec === 'number') return spec;
  if (!spec || !spec.from) return 0;
  let v = Math.floor((get(ctx, spec.from) ?? 0) * (spec.mult ?? 1) + (spec.add ?? 0));
  if (spec.max != null) v = Math.min(v, spec.max);
  if (spec.min != null) v = Math.max(v, spec.min);
  return v;
}
function runAction(a, c, ctx, meta) {
  const n = amountOf(a.amount, ctx);
  if (a.act === 'status') {
    const i = STATUS_INFO[a.status]; if (!i) return '';
    const who = a.to || i.who, before = getStatus(c, who, a.status), d = setStatus(c, who, a.status, a.set ? n : before + n) - before;
    if (a.status === 'weaken' && who === 'enemy' && d > 0) meta.weak = (meta.weak || 0) + d;
    return d ? `${i.icon}${d > 0 ? '+' : ''}${d} ${i.name}` : '';
  }
  if (a.act === 'energy') { c.energy = Math.max(0, c.energy + n); if (n > 0) c.gained = (c.gained || 0) + n; return n ? `${n > 0 ? '+' : ''}${n}⚡` : ''; }
  if (a.act === 'potion') { if (n > 0) state.potions += n; return n > 0 ? `+${n}🧪` : ''; }
  if (a.act === 'heal') { const h = heal(n); return h ? `+${h}❤️` : ''; }
  if (a.act === 'gold') { const g = gainGold(n); return g ? `+${g}🪙` : ''; }
  if (a.act === 'damage' && n > 0) { const r = damageEnemy(c, n); meta.dmg += r.dealt; return r.absorbed ? `${n} damage (🛡️ ${r.absorbed} absorbed)` : `${n} damage`; }
  return '';
}
// Fire a trigger: runs every matching rule, returns one log event per rule that did something.
export function fire(c, trigger, extra = {}) {
  const out = []; let weakened = 0;
  for (const { rule, src } of activeRules()) {
    if (rule.on !== trigger || !passes(rule.if, makeCtx(c, extra))) continue;
    const ctx = makeCtx(c, extra), meta = { dmg: 0, weak: 0 }, frags = [];
    for (const a of rule.do || []) { const f = runAction(a, c, ctx, meta); if (f) frags.push(f); }
    weakened += meta.weak;
    if (frags.length) out.push({ text: `${src.icon} ${src.name}: ${frags.join(', ')}`, ...(meta.dmg ? { fx: 'hitEnemy', float: `-${meta.dmg}` } : {}) });
  }
  if (weakened && trigger !== 'enemyWeakened') out.push(...fire(c, 'enemyWeakened', { amount: weakened }));
  return out;
}
// Passive modifiers. The last element-converter wins.
export function effectiveElement(sp) { let el = sp.element; for (const { rule } of activeRules()) if (rule.mod === 'element') el = rule.to; return el; }
export function modTotal(kind, c, extra = {}) {
  let t = 0;
  for (const { rule } of activeRules()) { if (rule.mod !== kind) continue; const ctx = makeCtx(c, extra); if (passes(rule.if, ctx)) t += amountOf(rule.amount, ctx); }
  return t;
}

/* ---------- synergy detection (for the UI) ---------- */
// What a piece of gear "makes" (feeds) and "uses" (cares about): statuses, elements, energy.
const TRIGGER_USES = { poisonTick: 'poison', burnTick: 'burn', armorAbsorb: 'armor', enemyWeakened: 'weaken' };
export function sourceTags(rules = [], stats = {}) {
  const makes = new Set(), uses = new Set();
  const use = p => { const m = /^(enemy|player)\.(\w+)$/.exec(p); if (m && STATUS_INFO[m[2]]) uses.add(m[2]); if (p === 'energy') uses.add('energy'); };
  for (const r of rules) {
    if (TRIGGER_USES[r.on]) uses.add(TRIGGER_USES[r.on]);
    for (const [p, , v] of r.if || []) { use(p); if (p === 'spell.element' && ELEMENTS[v]) uses.add(v); if (typeof v === 'string' && v[0] === '$') use(v.slice(1)); }
    if (r.amount && r.amount.from) use(r.amount.from);
    if (r.mod === 'element') makes.add(r.to);
    for (const a of r.do || []) { if (a.act === 'status') makes.add(a.status); if (a.act === 'energy') makes.add('energy'); if (a.amount && a.amount.from) use(a.amount.from); }
  }
  if (stats.poison) makes.add('poison');
  if (stats.weakenBonus) uses.add('weaken');
  for (const k of Object.keys(stats)) { const m = /^elem(?:Damage|Cost)_(\w+)$/.exec(k); if (m) uses.add(m[1]); }
  return { makes, uses };
}
export function tagInfo(tag) {
  if (STATUS_INFO[tag]) return STATUS_INFO[tag];
  if (ELEMENTS[tag]) return ELEMENTS[tag];
  return { icon: '⚡', name: 'Energy' };
}
// Tags where at least one piece feeds it and a *different* piece uses it, e.g. ☠️ Poison: Venom Fang ➜ Hood of the Alchemist.
export function activeSynergies(equipment = state.equipment, relicIds = state.relics || []) {
  const srcs = [];
  for (const slot of SLOTS) { const it = equipment[slot]; if (it) srcs.push({ name: it.name, tags: sourceTags(it.rules, it.stats) }); }
  for (const id of relicIds) { const r = relicById(id); if (r) srcs.push({ name: r.name, tags: sourceTags(r.rules, r.stats) }); }
  const out = [];
  for (const tag of new Set(srcs.flatMap(s => [...s.tags.makes, ...s.tags.uses]))) {
    const makers = srcs.filter(s => s.tags.makes.has(tag)), users = srcs.filter(s => s.tags.uses.has(tag));
    if (makers.some(m => users.some(u => u !== m))) out.push({ tag, makers: makers.map(s => s.name), users: users.filter(u => !makers.includes(u) || makers.length > 1).map(s => s.name) });
  }
  return out;
}
