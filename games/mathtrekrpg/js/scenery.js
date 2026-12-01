// Pixel-art scenery (assets/scenery/: craftpix forest objects, bushes, rocks, crystals). Pure helpers that return HTML for decorative backdrops.
// Combat: each enemy has a `habitat` (biome) in data/enemies.json; combatScenery() builds a ground-level backdrop that sits behind the enemy sprite.
// Events: hand-placed items per event title. Sprite sizes come from scenerySizes.js so every piece can be scaled to a target on-screen height.
import { SIZES } from './scenerySizes.js';
const P = n => `assets/scenery/${n}.png`;
const pick = a => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const seq = (prefix, n, suffix = '') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}${suffix}`);

// Sprite pools
const TREES = ['curved_tree1', 'curved_tree2', 'willow1', 'willow2', 'luminous_tree1', 'luminous_tree2', 'light_balls_tree1', 'light_balls_tree2', 'swirling_tree1', 'swirling_tree2', 'white_tree1'];
const SHROOMS = ['white-red_mushroom2', 'white-red_mushroom3', 'chanterelles1', 'chanterelles2', 'chanterelles3', 'beige_green_mushroom1', 'beige_green_mushroom2'];
const BUSH = {
  green: [...seq('bush1_', 4), ...seq('bush3_', 4), ...seq('bush5_', 4)],
  flower: [...seq('bush10_', 4), ...seq('bush2_', 4), ...seq('bush7_', 4), ...seq('bush9_', 4)],
  magic: [...seq('bush8_', 4), ...seq('bush6_', 4)],
  dead: seq('bush4_', 4)
};
const ROCK = {
  moss: [...seq('middle_lane_rock1_', 5), ...seq('middle_lane_rock2_', 5)],
  canyon: seq('canyon_rock', 5), desert: seq('desert_rock', 5), cave: seq('cave_rock', 5), stalagmite: seq('stalagmite', 5),
  snow: seq('snowy_rock', 5), ice: seq('ice_rock', 5)
};
const CRYSTAL_COLORS = ['black', 'blue', 'green', 'lime', 'orange', 'red-pink', 'violet', 'white-gold'];
const crystals = (...colors) => colors.flatMap(c => seq(`crystal_${c}`, 5));

// Biomes: back = tall pieces behind everything, mid = medium, low = ground cover. (Functions are re-rolled for every fight.)
const BIOMES = {
  forest: () => ({ back: TREES, mid: [...BUSH.green, ...BUSH.flower.slice(0, 8)], low: [...SHROOMS, ...ROCK.moss] }),
  meadow: () => ({ back: BUSH.green, mid: BUSH.flower, low: [...ROCK.moss, ...BUSH.flower, ...SHROOMS] }),
  desert: () => ({ back: ROCK.canyon, mid: [...ROCK.desert, ...BUSH.dead], low: [...ROCK.desert, ...crystals('orange')] }),
  cave: () => { const c = shuffle(['violet', 'black', 'blue']).slice(0, 2); return { back: [...ROCK.stalagmite, ...ROCK.cave], mid: [...ROCK.cave, ...ROCK.moss.slice(5)], low: crystals(...c) }; },
  crystal: () => { const c = shuffle(CRYSTAL_COLORS.filter(x => x !== 'black')).slice(0, 2); return { back: crystals(c[0]), mid: [...crystals(c[1]), ...ROCK.cave], low: [...crystals(...c), ...BUSH.magic] }; },
  snow: () => ({ back: ROCK.snow, mid: ROCK.ice, low: [...crystals('white-gold'), ...ROCK.ice] })
};
export const BIOME_NAMES = Object.keys(BIOMES);

// One placed sprite. x = centre in % of the layer width, b = px above the bottom, h = target on-screen height in px.
// Scale snaps to half-steps (crisp pixel art), is at least 1x and at most 3x, and is trimmed so very wide pieces stay narrow.
function scaleFor(name, h) {
  const [w, ph] = SIZES[name] || [32, 32];
  let s = Math.round(Math.min(3, Math.max(1, h / ph)) * 2) / 2;
  while (s > 1 && w * s > 210) s -= 0.5;
  return s;
}
// Keep the whole sprite inside the layer (assumes a layer about 800px wide) so big pieces near the edges are not cut off.
const keepInside = (name, x, s) => { const half = ((SIZES[name] || [32])[0] * s / 2) / 8; return Math.min(100 - half, Math.max(half, x)); };
const itemHTML = ([name, x, b, h]) => `<img class="sc" src="${P(name)}" alt="" style="left:${keepInside(name, x, scaleFor(name, h)).toFixed(1)}%;bottom:${Math.round(b)}px;--s:${scaleFor(name, h)}" onerror="this.remove()">`;
const layer = items => `<div class="scenery" aria-hidden="true">${items.map(itemHTML).join('')}</div>`;

// Backdrop for a fight: tall pieces far left/right, medium pieces in between, small ground cover peeking out near the enemy.
// Back-to-front order, so low pieces draw over taller ones; the enemy sprite itself is drawn above all of it.
export function combatScenery(habitat) {
  if (!BIOMES[habitat]) return '';
  const pool = BIOMES[habitat](), items = [];
  const back = shuffle(pool.back), mid = shuffle(pool.mid), low = shuffle(pool.low);
  items.push([back[0], rnd(10, 15), rnd(14, 26), rnd(170, 220)], [back[1], rnd(85, 90), rnd(14, 26), rnd(170, 220)]);
  if (Math.random() < 0.6) items.push([back[2], rnd(28, 40), rnd(24, 34), rnd(120, 150)]); // sometimes a distant piece peeking behind the enemy
  items.push([mid[0], rnd(22, 30), rnd(6, 16), rnd(95, 130)], [mid[1], rnd(70, 78), rnd(6, 16), rnd(95, 130)]);
  items.push([low[0], rnd(8, 18), rnd(0, 6), rnd(45, 75)], [low[1], rnd(82, 92), rnd(0, 6), rnd(45, 75)], [low[2], rnd(34, 42), rnd(0, 4), rnd(40, 60)], [low[3], rnd(58, 66), rnd(0, 4), rnd(40, 60)]);
  return layer(items);
}

// Hand-picked scenery per random event (matched by title). Items: [sprite, x%, bottom px, height px]; events without an entry get a random forest pair.
const EVENT_SCENES = {
  'Wishing Well': [['willow1', 10, 30, 200], ['willow2', 90, 30, 190], ['bush10_1', 26, 14, 90], ['bush9_3', 76, 14, 80]],
  'Cursed Idol': [['tree_idol_dragon', 10, 30, 200], ['tree_idol_human', 90, 30, 200], ['bush4_1', 26, 14, 120], ['crystal_black1', 76, 14, 90]],
  'Friendly Sprite': [['luminous_tree1', 10, 30, 210], ['light_balls_tree1', 90, 30, 210], ['bush8_1', 24, 14, 100], ['bush8_3', 78, 14, 80]],
  'Abandoned Pack': [['white_tree1', 10, 30, 190], ['white_tree2', 90, 30, 150], ['middle_lane_rock1_2', 26, 10, 70], ['bush4_3', 78, 14, 110]],
  'Wandering Wizard': [['living_gazebo1', 12, 20, 210], ['crystal_blue2', 88, 20, 130], ['crystal_violet3', 74, 10, 70], ['bush6_1', 28, 14, 100]],
  'The Sphinx': [['tree_idol_human', 10, 30, 200], ['tree_idol_deer', 90, 30, 200], ['canyon_rock3', 26, 14, 130], ['desert_rock2', 76, 10, 60]],
  'Traveling Alchemist': [['white-red_mushroom1', 10, 30, 160], ['white-red_mushroom2', 90, 20, 130], ['crystal_green3', 24, 14, 90], ['crystal_lime2', 76, 10, 50], ['chanterelles2', 32, 8, 40]],
  'Fairy Ring': [['white-red_mushroom1', 8, 40, 150], ['white-red_mushroom2', 24, 15, 100], ['white-red_mushroom3', 76, 15, 100], ['white-red_mushroom1', 92, 40, 150], ['bush9_1', 32, 8, 70], ['bush9_4', 68, 8, 60]],
  'Wandering Blacksmith': [['ent_man', 10, 30, 190], ['cave_rock3', 26, 12, 90], ['crystal_orange1', 88, 20, 130], ['crystal_orange4', 74, 10, 80]],
  'Ambush!': [['swirling_tree1', 10, 30, 200], ['bush3_1', 26, 12, 120], ['curved_tree1', 90, 30, 190], ['bush1_2', 74, 12, 110], ['middle_lane_rock2_3', 84, 4, 60]],
  "Penny's Mystery Satchel": [['luminous_tree2', 10, 30, 200], ['light_balls_tree2', 90, 30, 190], ['bush7_1', 26, 14, 90], ['bush10_2', 76, 14, 80]],
  "Penny's Pop Quiz": [['ent_woman', 10, 30, 190], ['luminous_tree3', 90, 30, 140], ['bush9_1', 26, 14, 90], ['crystal_white-gold2', 76, 10, 70]],
  "Penny's Broken Cart": [['curved_tree1', 10, 30, 190], ['swirling_tree2', 90, 30, 170], ['middle_lane_rock1_1', 26, 10, 80], ['bush5_1', 76, 14, 100]],
  'Lucky Find': [['chanterelles2', 10, 14, 60], ['bush2_1', 26, 14, 100], ['crystal_white-gold3', 74, 10, 80], ['bush10_3', 88, 14, 110]]
};
export function eventScenery(title) {
  if (EVENT_SCENES[title]) return layer(EVENT_SCENES[title]);
  const t = shuffle(TREES);
  return layer([[t[0], 10, 30, 200], [t[1], 90, 30, 200]]);
}
export const SCENERY_FILES = [...new Set([...Object.values(EVENT_SCENES).flat().map(i => i[0]), ...TREES, ...SHROOMS, ...Object.values(BUSH).flat(), ...Object.values(ROCK).flat(), ...crystals(...CRYSTAL_COLORS)])];
