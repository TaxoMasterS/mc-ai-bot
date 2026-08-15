/**
 * Lanza varios bots a la vez. Cada entrada puede ser solo un nombre (string)
 * o un objeto { username, clan } para asignarle clan directamente.
 * Todos corren la misma IA autónoma; se coordinan entre sí solo con los de
 * su mismo clan (ver team.js) para no duplicar recurso, y pueden pelear
 * contra clanes rivales en guerra (ver clan.js / comando "guerra <clan>").
 *
 * También puedes generar bots sin reiniciar los que ya corren:
 *   node src/spawn-bot.js <usuario> [clan]
 * o desde el chat del juego: "genera NuevoBot [clan]"
 *
 * Edita la lista BOTS abajo y corre: node src/launch-multi.js
 */
const { spawn } = require('child_process');
const path = require('path');

// 3 vs 3 (6 bots): último intento local mínimo tras una racha larga de
// caídas de WSL2 por vías distintas (EOF de consola, SIGTERM externo,
// servicio de WSL colgado) que ni bajar la carga ni RCON ni el fix de
// stdin lograron frenar del todo. Si esto tampoco aguanta, el problema es
// de WSL2/la máquina, no de código.
const TEAM_SIZE = 3;
const BOTS = [
  ...Array.from({ length: TEAM_SIZE }, (_, i) => ({ username: `Roja${i + 1}`, clan: 'roja' })),
  ...Array.from({ length: TEAM_SIZE }, (_, i) => ({ username: `Azul${i + 1}`, clan: 'azul' })),
];

const entry = path.join(__dirname, 'index.js');

// Espacia las conexiones ~2s entre cada bot: conectar muchos a la vez
// dispara el "connection throttled" del servidor y todos terminan
// reintentando en bucle en vez de simplemente entrar uno por uno.
BOTS.forEach((entryDef, i) => {
  setTimeout(() => {
    const username = typeof entryDef === 'string' ? entryDef : entryDef.username;
    const clanName = typeof entryDef === 'string' ? null : entryDef.clan;

    const env = { ...process.env, MC_USERNAME: username };
    if (clanName) env.BOT_CLAN = clanName;

    const child = spawn('node', [entry], { env, stdio: 'inherit' });
    console.log(`[launcher] iniciado ${username}${clanName ? ` (clan: ${clanName})` : ''} pid=${child.pid}`);
  }, i * 2500);
});
