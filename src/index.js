const mineflayer = require('mineflayer');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const collectBlock = require('mineflayer-collectblock').plugin;
const { loader: autoEat } = require('mineflayer-auto-eat');
const { plugin: pvp } = require('mineflayer-pvp');
const readline = require('readline');
const { spawn: spawnProcess } = require('child_process');
const config = require('./config');
const { createBrain } = require('./brain');
const { parseCommand, runCommand } = require('./commands');
const { notify } = require('./notify');
const { attachWaterdropWatcher } = require('./behaviors/waterdrop');
const { runConsoleCommand } = require('./serverConsole');

// Guardia de memoria: un bot que corre horas explorando acumula chunks en
// caché y puede terminar en un crash real de memoria (lo vimos hoy:
// node::OOMErrorHandler). En vez de esperar a que reviente, si la memoria
// del proceso pasa el umbral, se lanza una copia fresca de sí mismo (mismo
// usuario/clan por las mismas variables de entorno) y este proceso se
// retira solo — reinicio limpio antes del OOM, no después.
const MEMORY_LIMIT_MB = Number(process.env.BOT_MEMORY_LIMIT_MB || 1200);
function checkMemoryGuard() {
  const rssMB = process.memoryUsage().rss / 1024 / 1024;
  if (rssMB < MEMORY_LIMIT_MB) return;
  console.log(`[${config.username}] Memoria alta (${rssMB.toFixed(0)}MB) — reiniciando el proceso solo antes de un OOM.`);
  const child = spawnProcess(process.execPath, [__filename], { env: process.env, detached: true, stdio: 'ignore' });
  child.unref();
  setTimeout(() => process.exit(0), 800); // le da un instante al proceso nuevo para empezar a conectar antes de morir
}
setInterval(checkMemoryGuard, 60000);

const TEAM_COLORS = ['red', 'blue', 'green', 'yellow', 'aqua', 'light_purple', 'gold', 'dark_green', 'dark_aqua', 'dark_purple', 'gray', 'white'];

// Nombres de clan conocidos -> su color de verdad. Antes esto se elegía por
// hash del nombre, lo que podía asignarle "aqua" al clan "roja" y "red" al
// clan "azul" — técnicamente consistente (mismo clan, mismo color siempre)
// pero confuso de verdad para cualquiera mirando el juego.
const KNOWN_CLAN_COLORS = {
  roja: 'red', rojo: 'red', red: 'red',
  azul: 'blue', blue: 'blue',
};

function colorForClan(clanName) {
  const known = KNOWN_CLAN_COLORS[clanName.toLowerCase()];
  if (known) return known;

  let hash = 0;
  for (const ch of clanName) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return TEAM_COLORS[hash % TEAM_COLORS.length];
}

/** Crea/asegura el equipo (scoreboard) del clan con color y prefijo, y mete al bot ahí. */
async function setupClanTeam(bot) {
  const color = colorForClan(bot.myClan);
  const prefix = `[${bot.myClan.slice(0, 4).toUpperCase()}] `;
  await runConsoleCommand(`team add ${bot.myClan}`);
  await runConsoleCommand(`team modify ${bot.myClan} color ${color}`);
  await runConsoleCommand(`team modify ${bot.myClan} prefix {"text":"${prefix}","color":"${color}"}`);
  await runConsoleCommand(`team join ${bot.myClan} ${bot.username}`);
}

function log(...args) {
  console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args);
}

let currentBot = null;
let reconnectAttempts = 0;

function createBot() {
  const bot = mineflayer.createBot({
    host: config.host,
    port: config.port,
    username: config.username,
    version: config.version,
    auth: config.auth,
  });

  bot.log = log;
  bot.myClan = config.clan;
  bot.loadPlugin(pathfinder);
  bot.loadPlugin(collectBlock);
  bot.loadPlugin(autoEat);
  bot.loadPlugin(pvp);

  bot.once('spawn', () => {
    // Dos configuraciones de movimiento: la liviana (sin cavar/construir) es
    // la que se usa por defecto para tareas de rutina (ir a buscar un
    // recurso, explorar) — cavar/construir habilitado en TODO momento hacía
    // que el pathfinder tuviera que evaluar muchísimas más opciones en cada
    // cálculo de ruta, y con eso terminaba agotando el tiempo ("Took too
    // long to decide path to goal") incluso para caminar hasta un árbol
    // cercano. Esto era la razón real de que los bots casi nunca terminaran
    // de juntar recursos — nunca llegaban ni cerca de construir un castillo.
    // La versión pesada (con cavado/construcción) se activa solo cuando de
    // verdad hace falta: persiguiendo en combate, o yendo al sitio del
    // castillo si hay que cruzar un hueco.
    const lightMovements = new Movements(bot);
    lightMovements.allowParkour = true;

    const heavyMovements = new Movements(bot);
    heavyMovements.canDig = true;
    heavyMovements.allowParkour = true;
    heavyMovements.canPlace = true;

    bot.movements = { light: lightMovements, heavy: heavyMovements };
    bot.pathfinder.setMovements(lightMovements);
    bot.pathfinder.thinkTimeout = 8000; // algo más de margen que el default (5000ms) como red de seguridad extra

    bot.autoEat.setOpts({ priority: 'foodPoints', startAt: 14, bannedFood: [] });
    attachWaterdropWatcher(bot);
    setupClanTeam(bot).catch(() => {});

    reconnectAttempts = 0; // conexión exitosa, resetea el backoff
    log(`Bot conectado como ${bot.username} en ${config.host}:${config.port} (clan: ${bot.myClan})`);
    notify(`🟢 **${bot.username}** conectado en ${config.host}:${config.port}`);

    const brain = createBrain(bot);
    brain.start();
    bot.brain = brain;

    // Modo multi-bot: si viene con un rol fijo por variable de entorno, lo ejecuta al arrancar
    if (config.fixedRole) {
      const command = parseCommand(config.fixedRole);
      if (command) {
        log(`Rol fijo asignado: "${config.fixedRole}"`);
        runCommand(bot, brain, command);
      }
    }
  });

  bot.on('kicked', (reason) => {
    log('Expulsado del servidor:', reason);
    notify(`🔴 **${bot.username}** fue expulsado: ${reason}`);
  });
  bot.on('error', (err) => log('Error de conexión:', err.message));
  bot.on('death', () => {
    log('El bot murió. Respawneando...');
    notify(`💀 **${bot.username}** murió y va a respawnear.`);
    if (bot.myClan) {
      require('./events').publish(bot.myClan, 'BOT_DIED', { position: bot.entity?.position || null }, bot.username);
    }
  });
  bot.on('chat', (username, message) => {
    if (username === bot.username) return;
    log(`<${username}> ${message}`);
    const command = parseCommand(message, username);
    if (command && bot.brain) {
      runCommand(bot, bot.brain, command);
    }
  });

  bot.on('end', (reason) => {
    log(`Desconectado del servidor (${reason || 'sin motivo'}).`);
    if (currentBot === bot) currentBot = null;
    if (config.autoReconnect) {
      // Backoff progresivo con jitter: si el servidor está rechazando por
      // "throttled", reintentar cada 5s en bucle nunca funciona porque el
      // enfriamiento del servidor dura más que eso. Cada intento fallido
      // espera más (hasta un tope), y se resetea apenas conecta bien.
      reconnectAttempts += 1;
      const base = Math.min(config.reconnectDelayMs * 2 ** (reconnectAttempts - 1), 60000);
      const jitter = Math.floor(Math.random() * 1000);
      const delay = base + jitter;
      log(`Reconectando en ${(delay / 1000).toFixed(1)}s (intento ${reconnectAttempts})...`);
      setTimeout(() => {
        currentBot = createBot();
      }, delay);
    }
  });

  currentBot = bot;
  return bot;
}

createBot();

// Consola local: escribe comandos directamente aquí para probar sin
// necesidad de un cliente de Minecraft conectado (ej: "mina piedra", "tala", "para").
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const command = parseCommand(line);
  if (!command) {
    log(`Comando no reconocido: "${line}". Prueba: mina <recurso>, tala, explora, construye, funde <recurso>, espada, armadura, sigueme, ven aqui, deposita, dame <item>, recuerda <nombre>, ve a <nombre>, para, sigue, estado, equipo, clan, clanes, genera <nombre> [clan], guerra <clan>, paz <clan>.`);
    return;
  }
  if (!currentBot || !currentBot.brain) {
    log('El bot todavía no ha hecho spawn.');
    return;
  }
  runCommand(currentBot, currentBot.brain, command);
});
