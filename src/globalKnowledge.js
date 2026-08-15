/**
 * Conocimiento compartido por TODA la flota, sin importar el clan — a
 * diferencia de clanMemory.js (que es intencionalmente por-clan, porque
 * amenazas/lugares SÍ deberían ser secretos entre clanes rivales), esto es
 * conocimiento universal de Minecraft: cómo se consigue un item, y qué tan
 * bien les fue peleando contra cada tipo de enemigo. Cualquier bot que lo
 * descubre lo deja escrito acá, y todos los demás (de cualquier clan) lo
 * leen — así la flota entera se vuelve más lista con el tiempo, no solo un
 * bot o un clan.
 *
 * La parte de "cómo conseguir X" NO es prueba y error ni una IA — consulta
 * los datos REALES de Minecraft que Mineflayer ya trae adentro
 * (minecraft-data vía bot.registry): qué bloque dropea cada item, con qué
 * probabilidad, y con qué herramienta mínima; y qué receta craftea cada
 * item. La primera vez que un bot necesita algo que nadie buscó antes, lo
 * calcula UNA vez y lo guarda — el resto de la flota ya no tiene que
 * recalcularlo.
 */
const path = require('path');
const { readJson, updateJsonAtomic } = require('./lib/safeFile');
const { SMELT_MAP } = require('./behaviors/craft');

const FILE = path.join(__dirname, '..', 'data', 'knowledge', 'global.json');

// Vuelta de SMELT_MAP (input->output) a output->[inputs]: si alguien pide
// "cómo consigo iron_ingot", queremos la respuesta autoritativa "fundiendo
// raw_iron", no lo primero que encuentre una búsqueda genérica — minecraft-
// data no expone recetas de horno como "recetas" normales, y una búsqueda
// ciega puede terminar sugiriendo cosas técnicamente válidas pero
// prácticamente absurdas (ej: craftear iron_ingot desde 9 iron_nugget, que
// a su vez sale de... iron_ingot).
const SMELT_OUTPUTS = {};
for (const [input, output] of Object.entries(SMELT_MAP)) {
  SMELT_OUTPUTS[output] = SMELT_OUTPUTS[output] || [];
  SMELT_OUTPUTS[output].push(input);
}
// Cuando un mismo producto sale de más de un insumo (ej: iron_ingot desde
// iron_ore O raw_iron), se prioriza el que de verdad se obtiene minando sin
// Toque de Seda — el bloque "_ore" en sí mismo solo se dropea CON ese
// encantamiento, que el bot no tiene por defecto.
for (const output of Object.keys(SMELT_OUTPUTS)) {
  SMELT_OUTPUTS[output].sort((a, b) => (a.startsWith('raw_') ? -1 : 0) - (b.startsWith('raw_') ? -1 : 0));
}

function empty() {
  return { resources: {}, combat: {} };
}

function getResourceKnowledge(itemName) {
  const data = readJson(FILE, empty());
  return data.resources?.[itemName] || null;
}

function recordResourceKnowledge(itemName, info, discoveredBy) {
  return updateJsonAtomic(FILE, empty(), (data) => {
    data.resources = data.resources || {};
    data.resources[itemName] = { ...info, discoveredBy, discoveredAt: Date.now() };
    return data;
  });
}

/**
 * Busca, entre TODAS las tablas de loot de bloques, cuál puede soltar este
 * item — se queda con la de mayor probabilidad. Limitación honesta: "mayor
 * probabilidad" no siempre es "la fuente más práctica" (ej: para semillas de
 * trigo, romper trigo YA CRECIDO tiene más chance que romper pasto, pero
 * necesitás una granja para tener trigo — huevo y gallina). Para casos así,
 * conviene un comportamiento específico (ver farm.js) en vez de confiar
 * ciegamente en este descubrimiento automático.
 */
function findBlockThatDrops(bot, itemName) {
  const loot = bot.registry.blockLoot || {};
  let best = null;
  for (const [blockName, entry] of Object.entries(loot)) {
    const drop = (entry.drops || []).find((d) => d.item === itemName && !d.silkTouch);
    if (drop && (!best || drop.dropChance > best.dropChance)) {
      best = { blockName, dropChance: drop.dropChance };
    }
  }
  return best;
}

function minToolFor(bot, blockName) {
  const blockData = bot.registry.blocksByName[blockName];
  if (!blockData?.harvestTools) return null; // sin entrada = se rompe a mano/cualquier herramienta
  const toolIds = Object.keys(blockData.harvestTools);
  if (toolIds.length === 0) return null;
  return bot.registry.items[toolIds[0]]?.name || null; // primer id = el de menor tier que sirve
}

/**
 * Si ya se sabe cómo conseguir este item, lo devuelve directo. Si no,
 * lo averigua consultando los datos reales del juego (no adivina) y lo
 * deja guardado para toda la flota. Devuelve null solo si de verdad no hay
 * forma determinable (ej: algo que solo sale de cofres o de comerciar).
 */
function learnHowToObtain(bot, itemName) {
  const known = getResourceKnowledge(itemName);
  if (known) return known;

  const item = bot.registry.itemsByName[itemName];
  if (!item) return null;

  // 1) ¿Es un producto de fundido conocido? Prioridad máxima: es la fuente
  // real en el juego, no una búsqueda heurística.
  if (SMELT_OUTPUTS[itemName]) {
    const info = { method: 'smelt', input: SMELT_OUTPUTS[itemName][0], fuel: 'coal' };
    recordResourceKnowledge(itemName, info, bot.username);
    bot.log?.(`[conocimiento] Aprendí cómo conseguir ${itemName}: fundiendo ${info.input}.`);
    return info;
  }

  // 2) ¿Se craftea? Se revisa ANTES que minar: craftear es determinístico,
  // mientras que "romper este bloque a veces lo suelta" puede terminar
  // recomendando fuentes técnicamente válidas pero poco prácticas (ej:
  // palos de romper hojas de árbol, ~2% de probabilidad, en vez de
  // craftearlos con tablones que siempre funciona).
  //
  // OJO con las recetas de "compresión/descompresión" (9 diamantes <->
  // 1 bloque de diamante, 9 nuggets <-> 1 lingote): son recetas reales pero
  // circulares para bootstrapping — minecraft-data las devuelve igual que
  // cualquier otra, así que se descartan explícitamente si NINGUNA otra
  // receta sirve.
  const recipes = bot.recipesFor(item.id, null, 1, null) || [];
  const parsed = recipes.map((r) => (r.delta || [])
    .filter((d) => d.count < 0)
    .map((d) => ({ item: bot.registry.items[d.id]?.name || `id_${d.id}`, count: -d.count })));

  const clean = parsed.find((ingredients) => !ingredients.some(
    (i) => i.item === itemName || i.item.endsWith('_block') || i.item.endsWith('_nugget'),
  ));

  if (clean) {
    const info = { method: 'craft', ingredients: clean };
    recordResourceKnowledge(itemName, info, bot.username);
    bot.log?.(`[conocimiento] Aprendí la receta de ${itemName}: ${clean.map((i) => `${i.count}x ${i.item}`).join(' + ')}.`);
    return info;
  }

  // 3) ¿Se mina/rompe de algún bloque?
  const source = findBlockThatDrops(bot, itemName);
  if (source) {
    const info = { method: 'mine', block: source.blockName, minTool: minToolFor(bot, source.blockName), dropChance: source.dropChance };
    recordResourceKnowledge(itemName, info, bot.username);
    bot.log?.(`[conocimiento] Aprendí cómo conseguir ${itemName}: minando/rompiendo ${source.blockName}.`);
    return info;
  }

  // 4) Última opción: si solo existía una receta "sucia" (compresión/
  // descompresión) y no hay forma de minarlo, mejor eso que nada.
  if (parsed[0]) {
    const info = { method: 'craft', ingredients: parsed[0] };
    recordResourceKnowledge(itemName, info, bot.username);
    return info;
  }

  return null;
}

// --- Combate: qué tan bien le fue a la flota entera contra cada tipo de enemigo ---

function recordCombatOutcome(enemyType, won) {
  return updateJsonAtomic(FILE, empty(), (data) => {
    data.combat = data.combat || {};
    const entry = data.combat[enemyType] || { wins: 0, losses: 0 };
    if (won) entry.wins++; else entry.losses++;
    entry.lastUpdated = Date.now();
    data.combat[enemyType] = entry;
    return data;
  });
}

/** Devuelve el % de victorias contra este tipo de enemigo, o null si todavía no hay datos. */
function combatWinRate(enemyType) {
  const data = readJson(FILE, empty());
  const entry = data.combat?.[enemyType];
  if (!entry || entry.wins + entry.losses < 3) return null; // muy pocos datos para confiar
  return entry.wins / (entry.wins + entry.losses);
}

module.exports = {
  getResourceKnowledge, recordResourceKnowledge, learnHowToObtain,
  recordCombatOutcome, combatWinRate,
};
