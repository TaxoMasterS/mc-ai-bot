/**
 * Genera un bot nuevo sin tocar los que ya están corriendo.
 * Uso: node src/spawn-bot.js <usuario> [clan]
 */
const { spawn } = require('child_process');
const path = require('path');

const username = process.argv[2];
const clanName = process.argv[3] || '';

if (!username) {
  console.error('Uso: node src/spawn-bot.js <usuario> [clan]');
  process.exit(1);
}

const entry = path.join(__dirname, 'index.js');
const env = { ...process.env, MC_USERNAME: username };
if (clanName) env.BOT_CLAN = clanName;

const child = spawn('node', [entry], { env, stdio: 'inherit', detached: true });
child.unref();

console.log(`[spawn-bot] iniciado ${username}${clanName ? ` (clan: ${clanName})` : ''} pid=${child.pid}`);
