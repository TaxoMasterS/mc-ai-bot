module.exports = {
  host: process.env.MC_HOST || 'localhost',
  port: Number(process.env.MC_PORT || 25565),
  username: process.env.MC_USERNAME || 'AIBot',
  version: process.env.MC_VERSION || '1.21.1',
  auth: 'offline',

  // RCON: reemplaza el viejo mecanismo de pipe con nombre para mandarle
  // comandos a la consola del servidor — ese pipe era frágil (si el proceso
  // que lo sostenía se reciclaba, Java interpretaba el EOF como "cerraron la
  // consola" y apagaba el server solo, cosa que pasó de verdad una vez).
  rconHost: process.env.RCON_HOST || 'localhost',
  rconPort: Number(process.env.RCON_PORT || 25575),
  rconPassword: process.env.RCON_PASSWORD || '',

  // Comportamiento
  decisionIntervalMs: 3000,
  lowHealth: 10,       // de 20
  lowFood: 14,          // de 20
  wanderRadius: 24,
  fleeDistance: 12,
  woodTargets: ['oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log', 'dark_oak_log'],
  stoneTargets: ['stone', 'cobblestone', 'coal_ore', 'iron_ore', 'copper_ore'],

  // Reconexión automática si se cae del servidor
  autoReconnect: process.env.MC_NO_RECONNECT !== 'true',
  reconnectDelayMs: 5000,

  // Notificaciones (Discord webhook opcional)
  discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL || null,

  // Rol fijo opcional para modo multi-bot (ej: "mina piedra", "tala")
  fixedRole: process.env.BOT_ROLE || null,

  // Clan al que pertenece el bot (para coordinación de equipo y guerras)
  clan: process.env.BOT_CLAN || 'sinclan',

  // Salud crítica: por debajo de esto, huye de todo sin importar qué esté haciendo
  criticalHealth: 6,

  // Pesos del sistema de Utility AI por categoría de tarea (sección 10 del
  // spec de arquitectura): multiplican el score base (need*importance*
  // urgency*feasibility*safety). Ajustables sin tocar código.
  utilityWeights: {
    comida: 0.8,
    hierro: 0.5,
    diamante: 0.9,
    defensa: 0.85,
    exploracion: 0.3,
    construccion: 0.4,
  },

  // Cuánto tarda una tarea del Task Manager en considerarse abandonada
  // (bot muerto/desconectado/atascado) y volver a quedar disponible.
  taskTimeoutMs: 90 * 1000,

  // Modo debug: activa logging estructurado extra ([STRATEGY]/[COMBAT]/
  // [MEMORY]) sin llenar la consola en producción por defecto.
  debug: process.env.BOT_DEBUG === 'true',
};
