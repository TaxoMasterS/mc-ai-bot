const { Vec3 } = require('vec3');
const config = require('../config');

// Orden de NIVEL DE MINADO real de Minecraft (no de rareza del material):
// madera y oro minan exactamente lo mismo (nivel 0) pese a que el oro "suena"
// mejor — por eso el oro directamente no entra en la progresión de picos,
// craftear uno sería un downgrade real (misma capacidad, mucha menos
// durabilidad). Antes esta lista tenía 'golden' entre 'iron' y 'diamond', lo
// que hacía que el bot "mejorara" a un pico peor si conseguía oro antes que
// diamante — bug real, corregido acá.
const PICKAXE_TIERS = ['wooden', 'stone', 'iron', 'diamond', 'netherite'];
const PICKAXE_NAMES = PICKAXE_TIERS.map((t) => `${t}_pickaxe`);

const ARMOR_TIERS = ['leather', 'golden', 'iron', 'diamond', 'netherite'];
const ARMOR_SLOTS = [
  { piece: 'helmet', dest: 'head' },
  { piece: 'chestplate', dest: 'torso' },
  { piece: 'leggings', dest: 'legs' },
  { piece: 'boots', dest: 'feet' },
];

const SMELT_MAP = {
  iron_ore: 'iron_ingot',
  raw_iron: 'iron_ingot',
  gold_ore: 'gold_ingot',
  raw_gold: 'gold_ingot',
  copper_ore: 'copper_ingot',
  raw_copper: 'copper_ingot',
  sand: 'glass',
  cobblestone: 'stone', // fundir cobblestone da piedra lisa, útil para construcción
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function currentPickaxeTier(bot) {
  let best = -1;
  for (const item of bot.inventory.items()) {
    const idx = PICKAXE_TIERS.findIndex((t) => item.name === `${t}_pickaxe`);
    if (idx > best) best = idx;
  }
  return best; // -1 = no tiene ninguno
}

function hasItem(bot, name, count = 1) {
  return bot.inventory.items()
    .filter((i) => i.name === name)
    .reduce((sum, i) => sum + i.count, 0) >= count;
}

function countItem(bot, name) {
  return bot.inventory.items()
    .filter((i) => i.name === name)
    .reduce((sum, i) => sum + i.count, 0);
}

async function craftItem(bot, itemName, count, craftingTable = null) {
  const item = bot.registry.itemsByName[itemName];
  if (!item) return false;
  const recipes = bot.recipesFor(item.id, null, 1, craftingTable);
  if (!recipes || recipes.length === 0) return false;
  try {
    await bot.craft(recipes[0], count, craftingTable);
    return true;
  } catch (err) {
    bot.log?.(`craft error (${itemName}): ${err.message}`);
    return false;
  }
}

/**
 * Craftea (si hace falta) y coloca un bloque tipo mesa/horno cerca del bot.
 * Reutilizable para crafting_table y furnace: ambos se colocan igual.
 */
async function placeBlockNearby(bot, blockName, craftCost) {
  const existing = bot.findBlock({ matching: (b) => b.name === blockName, maxDistance: 4 });
  if (existing) return existing;

  if (!hasItem(bot, blockName)) {
    const crafted = await craftItem(bot, blockName, 1, craftCost?.needsTable
      ? bot.findBlock({ matching: (b) => b.name === 'crafting_table', maxDistance: 4 })
      : null);
    if (!crafted) return null;
  }

  const item = bot.inventory.items().find((i) => i.name === blockName);
  if (!item) return null;

  await bot.equip(item, 'hand');

  // Prueba varias posiciones alrededor del bot por si la primera está
  // obstruida (pared, escalón, otro bot parado ahí, etc.) en vez de rendirse
  // tras un solo intento.
  const candidateOffsets = [
    [0, -1, 0], [1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1],
    [1, -1, 1], [-1, -1, -1], [1, -1, -1], [-1, -1, 1],
  ];

  for (const [dx, dy, dz] of candidateOffsets) {
    const refBlock = bot.blockAt(bot.entity.position.offset(dx, dy, dz));
    const above = bot.blockAt(bot.entity.position.offset(dx, dy + 1, dz));
    if (!refBlock || refBlock.boundingBox !== 'block') continue;
    if (!above || above.boundingBox === 'block') continue;

    try {
      await bot.placeBlock(refBlock, new Vec3(0, 1, 0));
      return bot.findBlock({ matching: (b) => b.name === blockName, maxDistance: 4 });
    } catch (err) {
      // esta posición no funcionó, prueba la siguiente
    }
  }

  bot.log?.(`no encontré un lugar libre para colocar ${blockName}.`);
  return null;
}

async function placeCraftingTableNearby(bot) {
  return placeBlockNearby(bot, 'crafting_table');
}

async function placeFurnaceNearby(bot) {
  // El horno se craftea con 8 cobblestone en la mesa de crafteo
  const existing = bot.findBlock({ matching: (b) => b.name === 'furnace', maxDistance: 4 });
  if (existing) return existing;

  if (!hasItem(bot, 'furnace')) {
    if (countItem(bot, 'cobblestone') < 8) return null;
    const table = await placeCraftingTableNearby(bot);
    if (!table) return null;
    const crafted = await craftItem(bot, 'furnace', 1, table);
    if (!crafted) return null;
  }

  return placeBlockNearby(bot, 'furnace');
}

/**
 * Se asegura de que el bot tenga un pico equipable. Si no tiene ninguno,
 * craftea uno de madera desde cero: troncos -> tablones -> palos + mesa -> pico.
 * Devuelve true si el bot terminó con un pico en el inventario.
 */
async function ensurePickaxe(bot) {
  if (PICKAXE_NAMES.some((name) => hasItem(bot, name))) return true;

  const logItem = bot.inventory.items().find((i) => config.woodTargets.includes(i.name));
  const plankCount = bot.inventory.items()
    .filter((i) => i.name.endsWith('_planks'))
    .reduce((sum, i) => sum + i.count, 0);

  if (plankCount < 5 && !logItem) {
    bot.log?.('No tengo madera para craftear un pico.');
    return false;
  }

  if (plankCount < 5) {
    const plankName = logItem.name.replace('_log', '_planks');
    const craftsNeeded = Math.ceil((5 - plankCount) / 4);
    const ok = await craftItem(bot, plankName, craftsNeeded);
    if (!ok) {
      bot.log?.('No pude craftear tablones.');
      return false;
    }
  }

  if (countItem(bot, 'stick') < 2) {
    const ok = await craftItem(bot, 'stick', 1);
    if (!ok) {
      bot.log?.('No pude craftear palos.');
      return false;
    }
  }

  const table = await placeCraftingTableNearby(bot);
  if (!table) {
    bot.log?.('No pude conseguir una mesa de crafteo.');
    return false;
  }

  const crafted = await craftItem(bot, 'wooden_pickaxe', 1, table);
  if (!crafted) {
    bot.log?.('No pude craftear el pico.');
    return false;
  }

  const pick = bot.inventory.items().find((i) => i.name === 'wooden_pickaxe');
  if (pick) await bot.equip(pick, 'hand');
  return true;
}

async function craftAndEquipStick(bot, need = 2) {
  if (countItem(bot, 'stick') >= need) return true;
  return craftItem(bot, 'stick', 1);
}

/**
 * Sube el pico al mejor tier posible con los materiales que ya tiene el bot
 * en el inventario (no sale a buscar minerales, solo craftea con lo que hay).
 */
async function upgradePickaxe(bot) {
  const have = currentPickaxeTier(bot);

  const canUpgradeTo = [];
  if (countItem(bot, 'cobblestone') >= 3) canUpgradeTo.push('stone');
  if (countItem(bot, 'iron_ingot') >= 3) canUpgradeTo.push('iron');
  if (countItem(bot, 'diamond') >= 3) canUpgradeTo.push('diamond');
  // Oro deliberadamente afuera: mismo nivel de minado que madera, solo peor
  // durabilidad — nunca es una mejora real, así que no se considera "upgrade".

  let bestPossible = have;
  for (const tier of canUpgradeTo) {
    const idx = PICKAXE_TIERS.indexOf(tier);
    if (idx > bestPossible) bestPossible = idx;
  }

  if (bestPossible <= have) return false; // nada mejor que craftear

  const targetTier = PICKAXE_TIERS[bestPossible];
  const ok = await craftAndEquipStick(bot);
  if (!ok) return false;

  const table = await placeCraftingTableNearby(bot);
  if (!table) return false;

  const crafted = await craftItem(bot, `${targetTier}_pickaxe`, 1, table);
  if (!crafted) return false;

  const pick = bot.inventory.items().find((i) => i.name === `${targetTier}_pickaxe`);
  if (pick) await bot.equip(pick, 'hand');
  bot.log?.(`Pico mejorado a ${targetTier}.`);
  return true;
}

/**
 * Funde mineral crudo en el horno (necesita carbón/charcoal como combustible).
 * Coloca un horno si no hay uno cerca. Devuelve la cantidad de lingotes obtenidos.
 */
async function smeltOre(bot, oreName) {
  const outputName = SMELT_MAP[oreName];
  if (!outputName) {
    bot.log?.(`No sé fundir "${oreName}".`);
    return 0;
  }

  const oreItem = bot.inventory.items().find((i) => i.name === oreName);
  if (!oreItem) {
    bot.log?.(`No tengo ${oreName} para fundir.`);
    return 0;
  }

  const fuelItem = bot.inventory.items().find((i) => i.name === 'coal' || i.name === 'charcoal');
  if (!fuelItem) {
    bot.log?.('No tengo carbón para usar como combustible en el horno.');
    return 0;
  }

  const furnaceBlock = await placeFurnaceNearby(bot);
  if (!furnaceBlock) {
    bot.log?.('No pude conseguir/colocar un horno.');
    return 0;
  }

  const furnace = await bot.openFurnace(furnaceBlock);
  try {
    await furnace.putInput(oreItem.type, null, oreItem.count);
    await furnace.putFuel(fuelItem.type, null, fuelItem.count);

    // Cada item tarda ~10s en fundirse. Esperamos con margen y revisamos la salida.
    const maxWaitMs = oreItem.count * 11000 + 5000;
    const start = Date.now();
    let produced = 0;
    while (Date.now() - start < maxWaitMs) {
      await sleep(2000);
      const out = furnace.outputItem();
      produced = out ? out.count : produced;
      if (produced >= oreItem.count) break;
    }

    const taken = await furnace.takeOutput().catch(() => null);
    const total = taken ? taken.count : produced;
    bot.log?.(`Fundí ${total} ${outputName}.`);
    return total;
  } catch (err) {
    bot.log?.(`smelt error: ${err.message}`);
    return 0;
  } finally {
    furnace.close();
  }
}

/**
 * Craftea y equipa una espada con el mejor material disponible en inventario
 * (madera si no hay nada mejor). Requiere mesa de crafteo.
 */
async function ensureSword(bot) {
  if (bot.inventory.items().some((i) => i.name.endsWith('_sword'))) return true;

  const materialPriority = [
    { name: 'diamond', sword: 'diamond_sword' },
    { name: 'iron_ingot', sword: 'iron_sword' },
    { name: 'gold_ingot', sword: 'golden_sword' },
  ];
  let swordName = null;
  for (const m of materialPriority) {
    if (countItem(bot, m.name) >= 1) { swordName = m.sword; break; }
  }
  if (!swordName) {
    const plankItem = bot.inventory.items().find((i) => i.name.endsWith('_planks'));
    if (plankItem && plankItem.count >= 1) swordName = 'wooden_sword';
  }
  if (!swordName) {
    bot.log?.('No tengo material para craftear una espada.');
    return false;
  }

  const ok = await craftAndEquipStick(bot, 1);
  if (!ok) return false;

  const table = await placeCraftingTableNearby(bot);
  if (!table) return false;

  const crafted = await craftItem(bot, swordName, 1, table);
  if (!crafted) return false;

  const sword = bot.inventory.items().find((i) => i.name === swordName);
  if (sword) await bot.equip(sword, 'hand');
  bot.log?.(`Espada equipada: ${swordName}.`);
  return true;
}

/**
 * Craftea y equipa cada pieza de armadura con el mejor material disponible.
 * No sale a buscar materiales, solo usa lo que ya tiene el bot.
 */
async function ensureArmor(bot) {
  const table = await placeCraftingTableNearby(bot);
  if (!table) {
    bot.log?.('No tengo mesa de crafteo para hacer armadura.');
    return false;
  }

  const materialFor = (tier) => (tier === 'leather' ? 'leather' : tier === 'diamond' ? 'diamond' : `${tier}_ingot`);

  let equippedAny = false;
  for (const slot of ARMOR_SLOTS) {
    let materialTier = null;
    for (const tier of [...ARMOR_TIERS].reverse()) {
      if (hasItem(bot, materialFor(tier), 1)) { materialTier = tier; break; }
    }
    if (!materialTier) continue;

    const itemName = `${materialTier}_${slot.piece}`;
    const owned = bot.inventory.items().find((i) => i.name === itemName);
    let toEquip = owned;
    if (!toEquip) {
      const crafted = await craftItem(bot, itemName, 1, table);
      if (!crafted) continue;
      toEquip = bot.inventory.items().find((i) => i.name === itemName);
    }
    if (toEquip) {
      try {
        await bot.equip(toEquip, slot.dest);
        equippedAny = true;
        bot.log?.(`Equipado: ${itemName}.`);
      } catch (err) {
        bot.log?.(`no pude equipar ${itemName}: ${err.message}`);
      }
    }
  }
  return equippedAny;
}

/**
 * Craftea y equipa un escudo en la mano secundaria si tiene los materiales
 * (6 tablones + 1 lingote de hierro). No sale a buscar materiales.
 */
async function ensureShield(bot) {
  const owned = bot.inventory.items().find((i) => i.name === 'shield');
  if (owned) {
    try {
      await bot.equip(owned, 'off-hand');
      return true;
    } catch {
      return false;
    }
  }

  const plankItem = bot.inventory.items().find((i) => i.name.endsWith('_planks'));
  if (!plankItem || plankItem.count < 6 || countItem(bot, 'iron_ingot') < 1) return false;

  const table = await placeCraftingTableNearby(bot);
  if (!table) return false;

  const crafted = await craftItem(bot, 'shield', 1, table);
  if (!crafted) return false;

  const shield = bot.inventory.items().find((i) => i.name === 'shield');
  if (shield) {
    await bot.equip(shield, 'off-hand');
    bot.log?.('Escudo equipado.');
    return true;
  }
  return false;
}

// Orden real de daño/defensa en Minecraft (oro es débil pese a "sonar" bien).
const SWORD_TIER_RANK = { wooden: 0, golden: 0, stone: 1, iron: 2, diamond: 3, netherite: 4 };
const ARMOR_TIER_RANK = { leather: 0, golden: 1, iron: 2, diamond: 3, netherite: 4 };

/**
 * Compara lo que el bot tiene EQUIPADO contra lo mejor que tiene en el
 * inventario y cambia si hay algo superior — a diferencia de ensureSword/
 * ensureArmor, que solo llenan huecos, esto corrige el caso de "ya tenía
 * espada de madera y consiguió hierro pero se quedó con la de madera".
 */
async function upgradeSword(bot) {
  let best = null;
  let bestRank = -1;
  for (const item of bot.inventory.items()) {
    const match = item.name.match(/^(\w+)_sword$/);
    if (!match) continue;
    const rank = SWORD_TIER_RANK[match[1]];
    if (rank !== undefined && rank > bestRank) { bestRank = rank; best = item; }
  }
  if (!best) return false;
  if (bot.heldItem && bot.heldItem.name === best.name) return false;

  try {
    await bot.equip(best, 'hand');
    bot.log?.(`Cambié a mejor espada: ${best.name}.`);
    return true;
  } catch (err) {
    return false;
  }
}

async function upgradeArmor(bot) {
  let upgradedAny = false;
  for (const slot of ARMOR_SLOTS) {
    const owned = bot.inventory.items()
      .filter((i) => i.name.endsWith(`_${slot.piece}`))
      .sort((a, b) => {
        const tierOf = (item) => item.name.replace(`_${slot.piece}`, '');
        return (ARMOR_TIER_RANK[tierOf(b)] ?? -1) - (ARMOR_TIER_RANK[tierOf(a)] ?? -1);
      })[0];
    if (!owned) continue;

    const destSlot = bot.getEquipmentDestSlot(slot.dest);
    const worn = bot.inventory.slots[destSlot];
    if (worn && worn.name === owned.name) continue;

    try {
      await bot.equip(owned, slot.dest);
      upgradedAny = true;
      bot.log?.(`Mejoré armadura: ${owned.name}.`);
    } catch (err) {
      // sin espacio/alcance para esta pieza, se sigue con las demás
    }
  }
  return upgradedAny;
}

module.exports = {
  ensurePickaxe,
  upgradePickaxe,
  currentPickaxeTier,
  smeltOre,
  ensureSword,
  ensureArmor,
  ensureShield,
  upgradeSword,
  upgradeArmor,
  placeFurnaceNearby,
  placeCraftingTableNearby,
  hasItem,
  countItem,
  PICKAXE_TIERS,
  SMELT_MAP,
};
