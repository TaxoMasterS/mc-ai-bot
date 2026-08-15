const { goals } = require('mineflayer-pathfinder');

function getPlayerEntity(bot, username) {
  const player = bot.players[username];
  return player?.entity || null;
}

/**
 * Sigue a un jugador de forma continua (se mueve conforme el jugador se mueve).
 * Devuelve una función stop() para cancelar el seguimiento.
 */
function followPlayer(bot, username, range = 2) {
  const entity = getPlayerEntity(bot, username);
  if (!entity) return null;
  bot.pathfinder.setGoal(new goals.GoalFollow(entity, range), true);
  return () => bot.pathfinder.setGoal(null);
}

/**
 * Va una sola vez hacia la posición actual de un jugador (no lo sigue después).
 */
async function goToPlayer(bot, username, range = 2) {
  const entity = getPlayerEntity(bot, username);
  if (!entity) return false;
  const { x, y, z } = entity.position;
  await bot.pathfinder.goto(new goals.GoalNear(x, y, z, range));
  return true;
}

/**
 * Deposita items en el cofre más cercano. Si se pasa un nombre, solo deposita
 * ese tipo de item; si no, deposita todo lo que no sean herramientas/armadura equipadas.
 */
async function depositItems(bot, itemName = null) {
  const chestBlock = bot.findBlock({ matching: (b) => b.name === 'chest' || b.name === 'barrel', maxDistance: 6 });
  if (!chestBlock) return { ok: false, reason: 'no-chest' };

  await bot.pathfinder.goto(new goals.GoalGetToBlock(chestBlock.position.x, chestBlock.position.y, chestBlock.position.z));
  const container = await bot.openContainer(chestBlock);

  let deposited = 0;
  try {
    const toDeposit = itemName
      ? bot.inventory.items().filter((i) => i.name === itemName)
      : bot.inventory.items().filter((i) => !i.name.match(/pickaxe|sword|helmet|chestplate|leggings|boots|axe|hoe|shovel/));

    for (const item of toDeposit) {
      try {
        await container.deposit(item.type, null, item.count);
        deposited += item.count;
      } catch (err) {
        bot.log?.(`no se pudo depositar ${item.name}: ${err.message}`);
      }
    }
  } finally {
    container.close();
  }
  return { ok: deposited > 0, deposited };
}

/**
 * Le entrega (tira al piso cerca) un item a un jugador.
 */
async function giveItem(bot, itemName, count = 1) {
  const item = bot.inventory.items().find((i) => i.name === itemName);
  if (!item) return false;
  const toGive = Math.min(count, item.count);
  try {
    await bot.toss(item.type, null, toGive);
    return true;
  } catch (err) {
    bot.log?.(`no se pudo entregar ${itemName}: ${err.message}`);
    return false;
  }
}

module.exports = { followPlayer, goToPlayer, depositItems, giveItem, getPlayerEntity };
