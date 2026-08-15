/**
 * Envía comandos a la consola del servidor por RCON. Reemplaza el viejo
 * mecanismo de pipe con nombre (named pipe como stdin de Java) — ese pipe
 * era frágil: si el proceso que lo sostenía abierto se reciclaba (lo cual
 * pasa naturalmente con tareas de fondo), Java interpretaba el EOF como
 * "se cerró la consola" y apagaba el servidor entero solo. Ya pasó de
 * verdad una vez en producción. RCON es una conexión TCP normal, sin ese
 * problema.
 */
const { Rcon } = require('rcon-client');
const config = require('./config');

let client = null;
let connecting = null;

async function getClient() {
  if (client && client.authenticated) return client;
  if (connecting) return connecting;

  connecting = Rcon.connect({
    host: config.rconHost,
    port: config.rconPort,
    password: config.rconPassword,
    timeout: 4000,
  }).then((c) => {
    c.on('end', () => { if (client === c) client = null; });
    c.on('error', () => { if (client === c) client = null; });
    client = c;
    return c;
  }).finally(() => { connecting = null; });

  return connecting;
}

async function runConsoleCommand(cmd) {
  try {
    const rcon = await getClient();
    await rcon.send(cmd);
    return true;
  } catch (err) {
    client = null; // fuerza reconexión en el próximo intento
    return false;
  }
}

module.exports = { runConsoleCommand };
