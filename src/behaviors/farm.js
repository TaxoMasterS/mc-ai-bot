const { Vec3 } = require('vec3');

const SEED_NAME = 'wheat_seeds';
const CROP_NAME = 'wheat';

function findMatureWheat(bot, range = 24) {
  return bot.findBlock({
    matching: (b) => b.name === CROP_NAME && b.getProperties()?.age === 7,
    maxDistance: range,
  });
}

function findWaterNearby(bot, range = 24) {
  return bot.findBlock({
    matching: (b) => b.name === 'water',
    maxDistance: range,
  });
}

async function craftViaRecipe(bot, itemName, table) {
  const item = bot.registry.itemsByName[itemName];
  if (!item) return false;
  const recipes = bot.recipesFor(item.id, null, 1, table);
  if (!recipes || recipes.length === 0) return false;
  try {
    await bot.craft(recipes[0], 1, table);
    return true;
  } catch {
    return false;
  }
}

async function ensureHoe(bot) {
  if (bot.inventory.items().some((i) => i.name.endsWith('_hoe'))) return true;
  const { placeCraftingTableNearby, countItem } = require('./craft');

  const plankItem = bot.inventory.items().find((i) => i.name.endsWith('_planks'));
  if (!plankItem || plankItem.count < 2) return false;

  const table = await placeCraftingTableNearby(bot);
  if (!table) return false;

  if (countItem(bot, 'stick') < 2) {
    const gotSticks = await craftViaRecipe(bot, 'stick', table);
    if (!gotSticks) return false;
  }

  return craftViaRecipe(bot, 'wooden_hoe', table);
}

/** Cosecha trigo maduro cerca y, si tiene semillas, vuelve a plantar en el mismo lugar. */
async function harvestNearby(bot) {
  const crop = findMatureWheat(bot);
  if (!crop) return false;

  const { goals } = require('mineflayer-pathfinder');
  bot.pathfinder.setGoal(new goals.GoalNear(crop.position.x, crop.position.y, crop.position.z, 1));
  const start = Date.now();
  while (Date.now() - start < 6000) {
    if (crop.position.distanceTo(bot.entity.position) <= 3) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  try {
    await bot.dig(crop);
  } catch {
    return false;
  }

  const seed = bot.inventory.items().find((i) => i.name === SEED_NAME);
  if (seed) {
    const farmland = bot.blockAt(crop.position.offset(0, -1, 0));
    if (farmland && farmland.name === 'farmland') {
      try {
        await bot.equip(seed, 'hand');
        await bot.placeBlock(farmland, new Vec3(0, 1, 0));
      } catch {
        // no se pudo replantar, no es grave: otra pasada lo intenta de nuevo
      }
    }
  }
  return true;
}

/**
 * Las semillas de trigo NO se minan: en Minecraft real salen con
 * probabilidad baja de romper pasto (short_grass/tall_grass). Sin esto, un
 * bot que nunca encontró una aldea o un cofre jamás iba a conseguir su
 * primera semilla, y expandFarm() se quedaría fallando para siempre — bug
 * real que se vio recién cuando el Task Manager empezó a trackear los
 * fracasos de la tarea GET_FOOD.
 */
async function gatherSeedsFromGrass(bot, attempts = 6) {
  for (let i = 0; i < attempts; i++) {
    const grass = bot.findBlock({
      matching: (b) => b.name === 'short_grass' || b.name === 'tall_grass' || b.name === 'grass',
      maxDistance: 20,
    });
    if (!grass) return bot.inventory.items().some((i) => i.name === SEED_NAME);

    try {
      await bot.dig(grass);
    } catch {
      break; // fuera de alcance o no se pudo, no insistas en bucle infinito
    }
    if (bot.inventory.items().some((i) => i.name === SEED_NAME)) return true;
  }
  return bot.inventory.items().some((i) => i.name === SEED_NAME);
}

/**
 * Si no hay trigo maduro para cosechar, intenta expandir la granja: tilla un
 * bloque de pasto/tierra junto a agua y planta una semilla, para que con el
 * tiempo el clan tenga una fuente de comida propia en vez de depender de lo
 * que encuentre suelto.
 */
async function expandFarm(bot) {
  let seed = bot.inventory.items().find((i) => i.name === SEED_NAME);
  if (!seed) {
    const got = await gatherSeedsFromGrass(bot);
    if (!got) return false;
    seed = bot.inventory.items().find((i) => i.name === SEED_NAME);
    if (!seed) return false;
  }

  const water = findWaterNearby(bot);
  if (!water) return false;

  const hoeReady = await ensureHoe(bot);
  if (!hoeReady) return false;

  const offsets = [
    [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
    [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
  ];
  for (const [dx, dy, dz] of offsets) {
    const target = water.position.offset(dx, dy, dz);
    const block = bot.blockAt(target);
    const above = bot.blockAt(target.offset(0, 1, 0));
    if (!block || !above) continue;
    if (!['grass_block', 'dirt'].includes(block.name)) continue;
    if (above.name !== 'air') continue;

    try {
      const hoe = bot.inventory.items().find((i) => i.name.endsWith('_hoe'));
      await bot.equip(hoe, 'hand');
      await bot.activateBlock(block); // tilla con la azada
      const seedItem = bot.inventory.items().find((i) => i.name === SEED_NAME);
      if (seedItem) {
        await bot.equip(seedItem, 'hand');
        await bot.placeBlock(block, new Vec3(0, 1, 0));
      }
      return true;
    } catch {
      // este bloque no funcionó, prueba el siguiente
    }
  }
  return false;
}

/** Punto de entrada: cosecha si hay algo maduro, si no intenta expandir la granja. */
async function tendFarm(bot) {
  const harvested = await harvestNearby(bot);
  if (harvested) return 'harvest';

  const expanded = await expandFarm(bot);
  if (expanded) return 'expand';

  return null;
}

module.exports = { tendFarm, findMatureWheat };
