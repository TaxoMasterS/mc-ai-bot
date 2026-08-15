const fs = require('fs');
const path = require('path');
const { Vec3 } = require('vec3');
const { countItem, placeCraftingTableNearby } = require('./craft');
const { wander } = require('./explore');

const CLAIMS_DIR = path.join(__dirname, '..', '..', 'data', 'nether-claims');

function ensureDir() {
  if (!fs.existsSync(CLAIMS_DIR)) fs.mkdirSync(CLAIMS_DIR, { recursive: true });
}

/**
 * Intenta construir y encender un portal al Nether. Requiere obsidiana de
 * verdad (10 bloques, solo minable con pico de diamante o mejor — eso ya
 * filtra que solo bots avanzados lo intenten) y un encendedor. Es la parte
 * más honesta de admitir: en la práctica esto necesita horas de juego real
 * acumulando obsidiana, no es instantáneo.
 */
async function attemptPortal(bot) {
  if (countItem(bot, 'obsidian') < 10) return false;

  let lighter = bot.inventory.items().find((i) => i.name === 'flint_and_steel');
  if (!lighter) {
    if (countItem(bot, 'flint') < 1 || countItem(bot, 'iron_ingot') < 1) return false;
    const table = await placeCraftingTableNearby(bot);
    if (!table) return false;
    const item = bot.registry.itemsByName.flint_and_steel;
    const recipes = bot.recipesFor(item.id, null, 1, table);
    if (!recipes?.length) return false;
    try {
      await bot.craft(recipes[0], 1, table);
    } catch {
      return false;
    }
    lighter = bot.inventory.items().find((i) => i.name === 'flint_and_steel');
    if (!lighter) return false;
  }

  const base = bot.entity.position.floored();
  const frame = [];
  // Marco de portal 4 de ancho x 5 de alto (hueco interior 2x3)
  for (let y = 0; y <= 4; y++) {
    for (let x = 0; x <= 3; x++) {
      const isEdge = y === 0 || y === 4 || x === 0 || x === 3;
      if (isEdge) frame.push({ x, y });
    }
  }

  const obsidian = bot.inventory.items().find((i) => i.name === 'obsidian');
  if (!obsidian) return false;

  let placedAll = true;
  for (const { x, y } of frame) {
    const target = base.offset(x, y, 0);
    const existing = bot.blockAt(target);
    if (existing && existing.name === 'obsidian') continue;
    const below = bot.blockAt(target.offset(0, -1, 0));
    if (!below || below.boundingBox !== 'block') { placedAll = false; continue; }
    try {
      await bot.equip(obsidian, 'hand');
      await bot.placeBlock(below, new Vec3(0, 1, 0));
    } catch {
      placedAll = false;
    }
  }

  if (!placedAll) return false;

  try {
    await bot.equip(lighter, 'hand');
    const insideBlock = bot.blockAt(base.offset(1, 1, 0));
    if (insideBlock) await bot.activateBlock(insideBlock);
    bot.log('Portal al Nether encendido.');
    require('../clanMemory').recordPlace(bot.myClan, 'portalNether', base);
    require('../events').publish(bot.myClan, 'PORTAL_CREATED', { position: base }, bot.username);
    return true;
  } catch {
    return false;
  }
}

/** Deja un bloque de camino bajo los pies mientras avanza, para dejar una vía marcada de vuelta al portal. */
async function extendHighway(bot) {
  const material = bot.inventory.items().find((i) => /cobblestone|blackstone|planks|stone\b/.test(i.name));
  if (!material) return false;

  const feet = bot.entity.position.offset(0, -1, 0).floored();
  const below = bot.blockAt(feet);
  if (below && below.boundingBox === 'block' && below.name !== 'air') return false; // ya hay piso, nada que hacer acá

  try {
    const refBlock = bot.blockAt(feet.offset(0, -1, 0));
    if (!refBlock || refBlock.boundingBox !== 'block') return false;
    await bot.equip(material, 'hand');
    await bot.placeBlock(refBlock, new Vec3(0, 1, 0));
    return true;
  } catch {
    return false;
  }
}

/** Marca una zona del Nether como "reclamada" por el clan (registro simple, no expulsa a nadie). */
function claimArea(bot) {
  ensureDir();
  const file = path.join(CLAIMS_DIR, `${bot.myClan}.json`);
  const claims = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const pos = bot.entity.position.floored();
  const already = claims.some((c) => Math.abs(c.x - pos.x) < 32 && Math.abs(c.z - pos.z) < 32);
  if (already) return false;
  claims.push({ x: pos.x, y: pos.y, z: pos.z, by: bot.username, at: Date.now() });
  fs.writeFileSync(file, JSON.stringify(claims, null, 2));
  bot.log(`Zona del Nether reclamada para el clan ${bot.myClan}.`);
  return true;
}

/**
 * Comportamiento mientras el bot está DENTRO del Nether. El combate contra
 * blaze/ghast/piglin ya lo maneja el ciclo normal de amenazas (se agregaron
 * a la lista de hostiles en survive.js) — acá solo se decide qué hacer
 * cuando no hay pelea: reclamar zona cerca de ladrillos del Nether (fortaleza)
 * o extender la vía de vuelta al portal.
 */
async function act(bot) {
  const fortressBlock = bot.findBlock({
    matching: (b) => b.name === 'nether_bricks' || b.name === 'nether_brick_fence',
    maxDistance: 24,
  });
  if (fortressBlock) {
    const claimed = claimArea(bot);
    if (claimed) return;
  }

  const laid = await extendHighway(bot);
  if (laid) {
    bot.log('Extendiendo vía en el Nether.');
    return;
  }

  await wander(bot, 12);
}

module.exports = { attemptPortal, act, claimArea };
