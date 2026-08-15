const fs = require('fs');
const path = require('path');

const VICTORY_FILE = path.join(__dirname, '..', '..', 'data', 'victory.json');

function alreadyDeclared() {
  return fs.existsSync(VICTORY_FILE);
}

/**
 * Condición de victoria: el primer clan que consiga un élitro gana. Se
 * anuncia UNA sola vez (queda un archivo marcador) para no spamear el chat
 * cada vez que el cerebro vuelve a revisar el inventario.
 */
function checkElytraVictory(bot) {
  if (alreadyDeclared()) return false;
  const hasElytra = bot.inventory.items().some((i) => i.name === 'elytra');
  if (!hasElytra) return false;

  fs.writeFileSync(VICTORY_FILE, JSON.stringify({
    clan: bot.myClan, winner: bot.username, at: Date.now(),
  }, null, 2));

  bot.chat(`¡El clan ${bot.myClan} consiguió un élitro primero! GANAMOS.`);
  bot.log(`🏆 Victoria del clan ${bot.myClan} (élitro conseguido por ${bot.username}).`);
  return true;
}

module.exports = { checkElytraVictory, alreadyDeclared };
