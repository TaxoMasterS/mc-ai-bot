/**
 * Planificador GOAP simple: dado un objetivo ("conseguir X"), arma la
 * cadena de dependencias completa expandiendo recursivamente CÓMO se
 * consigue cada cosa (globalKnowledge.learnHowToObtain, que a su vez
 * consulta los datos reales del juego) hasta llegar a pasos que el bot
 * puede hacer YA con lo que tiene en el inventario.
 *
 * No es un solver STRIPS genérico de propósito general — el dominio acá es
 * casi siempre un árbol de dependencias lineal (para craftear X hace falta
 * Y y Z; para minar Y hace falta tener ya la herramienta W), así que una
 * expansión recursiva simple alcanza y sobra, y es mucho más fácil de leer
 * y depurar que un planificador genérico.
 */
const globalKnowledge = require('./globalKnowledge');
const { PICKAXE_TIERS } = require('./behaviors/craft');

const MAX_DEPTH = 8; // corta cadenas irrazonablemente largas o ciclos raros

function countOwned(bot, itemName) {
  return bot.inventory.items().filter((i) => i.name === itemName).reduce((sum, i) => sum + i.count, 0);
}

/** Si minTool es un pico, cualquier pico de tier igual o mejor también sirve (no hace falta EXACTO). */
function hasAdequateTool(bot, minToolName) {
  if (!minToolName) return true; // se puede a mano o con cualquier herramienta
  if (countOwned(bot, minToolName) > 0) return true;

  const match = minToolName.match(/^(\w+)_pickaxe$/);
  if (!match) return false;
  const neededIdx = PICKAXE_TIERS.indexOf(match[1]);
  if (neededIdx === -1) return false;

  return bot.inventory.items().some((i) => {
    const im = i.name.match(/^(\w+)_pickaxe$/);
    return im && PICKAXE_TIERS.indexOf(im[1]) >= neededIdx;
  });
}

/**
 * Arma el árbol de plan para conseguir `itemName`. Cada nodo es
 * { item, action: 'HAVE'|'MINE'|'CRAFT'|'UNKNOWN', ...detalles, steps: [subplanes] }.
 * `steps` son las cosas que hacen falta ANTES de este paso.
 */
function planFor(bot, itemName, needCount = 1, depth = 0, seen = new Set()) {
  if (depth > MAX_DEPTH) return { item: itemName, action: 'UNKNOWN', reason: 'cadena-demasiado-larga', steps: [] };
  if (seen.has(itemName)) return { item: itemName, action: 'UNKNOWN', reason: 'ciclo-detectado', steps: [] };

  if (countOwned(bot, itemName) >= needCount) {
    return { item: itemName, action: 'HAVE', steps: [] };
  }

  const nextSeen = new Set(seen);
  nextSeen.add(itemName);

  const info = globalKnowledge.learnHowToObtain(bot, itemName);
  if (!info) return { item: itemName, action: 'UNKNOWN', reason: 'sin-fuente-determinable', steps: [] };

  if (info.method === 'mine') {
    const steps = [];
    if (!hasAdequateTool(bot, info.minTool)) {
      steps.push(planFor(bot, info.minTool, 1, depth + 1, nextSeen));
    }
    return { item: itemName, action: 'MINE', block: info.block, minTool: info.minTool, steps };
  }

  if (info.method === 'smelt') {
    const steps = [];
    if (countOwned(bot, info.input) < 1) steps.push(planFor(bot, info.input, 1, depth + 1, nextSeen));
    if (countOwned(bot, info.fuel) < 1) steps.push(planFor(bot, info.fuel, 1, depth + 1, nextSeen));
    return { item: itemName, action: 'SMELT', input: info.input, fuel: info.fuel, steps };
  }

  // method === 'craft'
  const steps = [];
  for (const ing of info.ingredients) {
    if (countOwned(bot, ing.item) < ing.count) {
      steps.push(planFor(bot, ing.item, ing.count, depth + 1, nextSeen));
    }
  }
  return { item: itemName, action: 'CRAFT', ingredients: info.ingredients, steps };
}

/** Aplana el árbol en una lista ordenada (dependencias primero) de pasos concretos, sin los que ya tiene. */
function flattenPlan(node, out = []) {
  for (const child of node.steps) flattenPlan(child, out);
  if (node.action !== 'HAVE') {
    out.push({
      item: node.item, action: node.action, block: node.block, minTool: node.minTool,
      ingredients: node.ingredients, input: node.input, fuel: node.fuel, reason: node.reason,
    });
  }
  return out;
}

/** Versión legible para chat/logs: "1. MINAR iron_ore (necesita stone_pickaxe) 2. CRAFTEAR iron_pickaxe ..." */
function describePlan(steps) {
  return steps.map((s, i) => {
    if (s.action === 'MINE') return `${i + 1}. MINAR ${s.block} → ${s.item}${s.minTool ? ` (necesita ${s.minTool})` : ''}`;
    if (s.action === 'SMELT') return `${i + 1}. FUNDIR ${s.input} → ${s.item} (con ${s.fuel})`;
    if (s.action === 'CRAFT') return `${i + 1}. CRAFTEAR ${s.item} (${s.ingredients.map((x) => `${x.count}x ${x.item}`).join(' + ')})`;
    return `${i + 1}. ??? ${s.item} (${s.reason || 'desconocido'})`;
  }).join('  ');
}

module.exports = { planFor, flattenPlan, describePlan };
