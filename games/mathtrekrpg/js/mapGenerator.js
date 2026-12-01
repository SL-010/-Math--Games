// Branching map generation only. Encounter behaviour lives in encounters.js / interface.js.
export const NODE_WEIGHTS = { monster: 40, elite: 10, treasure: 15, merchant: 12, mystery: 13, rest: 10 };
export const NODE_ICONS = { monster: '⚔️', elite: '💀', treasure: '🎁', merchant: '🛒', mystery: '❓', rest: '🏕️', boss: '👑' };
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

function rollType(layer) {
  const w = { ...NODE_WEIGHTS }; if (layer < 2) delete w.elite;
  let t = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(w)) if ((t -= v) < 0) return k;
  return 'monster';
}
// Returns { layers: [[node,...],...] }; node = {id, layer, index, type, next:[ids]}
export function generateMap(layerCount = 10, level = 1) {
  const layers = [];
  for (let l = 0; l < layerCount; l++) {
    const count = l === layerCount - 1 ? 1 : l === 0 ? 2 : rnd(2, 3);
    layers.push(Array.from({ length: count }, (_, i) => ({
      id: `L${level}-${l}-${i}`, level, layer: l, index: i, next: [],
      type: l === layerCount - 1 ? 'boss' : l === 0 ? 'monster' : rollType(l)
    })));
  }
  const restLayer = layers[layerCount - 2];
  if (!restLayer.some(n => n.type === 'rest')) restLayer[rnd(0, restLayer.length - 1)].type = 'rest';
  for (let l = 0; l < layerCount - 1; l++) {
    const cur = layers[l], nxt = layers[l + 1];
    cur.forEach((n, i) => {
      const j = Math.round(i * (nxt.length - 1) / Math.max(1, cur.length - 1));
      n.next.push(nxt[j].id);
      const extra = nxt[j + (Math.random() < 0.5 ? -1 : 1)];
      if (extra && Math.random() < 0.5) n.next.push(extra.id);
    });
    nxt.forEach((m, j) => { // every node must be reachable
      if (!cur.some(n => n.next.includes(m.id))) cur[Math.min(cur.length - 1, Math.round(j * (cur.length - 1) / Math.max(1, nxt.length - 1)))].next.push(m.id);
    });
  }
  return { layers };
}
export const allNodes = map => map.layers.flat();
export function availableNodes(map, currentId) {
  if (!currentId) return map.layers[0];
  const cur = allNodes(map).find(n => n.id === currentId);
  return cur ? allNodes(map).filter(n => cur.next.includes(n.id)) : [];
}
