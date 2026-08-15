/**
 * Servidor del "cerebro visual": junta la telemetría real que cada bot va
 * escribiendo (data/telemetry/*.json) más el estado de clanes/escuadrones/
 * eventos/red neuronal, y lo transmite por WebSocket a quien esté mirando
 * la página. No inventa nada — todo lo que llega al navegador es exactamente
 * lo que los bots calcularon.
 *
 * Corre como proceso aparte: node src/visualServer.js
 * Página en: http://localhost:8090
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const team = require('./team');
const clan = require('./clan');
const events = require('./events');
const learning = require('./learning');
const panelCommands = require('./panelCommands');
const { readJson } = require('./lib/safeFile');

const PORT = Number(process.env.VISUAL_PORT || 8090);
const TELEMETRY_DIR = path.join(__dirname, '..', 'data', 'telemetry');
const SQUADS_DIR = path.join(__dirname, '..', 'data', 'squads');
const TASKS_DIR = path.join(__dirname, '..', 'data', 'tasks');
const POLL_MS = 1000;

const HTML_FILE = path.join(__dirname, '..', 'public', 'brain.html');

function readAllTelemetry() {
  if (!fs.existsSync(TELEMETRY_DIR)) return {};
  const out = {};
  for (const file of fs.readdirSync(TELEMETRY_DIR)) {
    if (!file.endsWith('.json')) continue;
    const username = file.slice(0, -5);
    const data = readJson(path.join(TELEMETRY_DIR, file), null);
    if (data) out[username] = data;
  }
  return out;
}

function readAllSquads() {
  if (!fs.existsSync(SQUADS_DIR)) return {};
  const out = {};
  for (const file of fs.readdirSync(SQUADS_DIR)) {
    if (!file.endsWith('.json')) continue;
    const clanName = file.slice(0, -5);
    out[clanName] = readJson(path.join(SQUADS_DIR, file), { squads: [] }).squads || [];
  }
  return out;
}

function readAllTasks() {
  if (!fs.existsSync(TASKS_DIR)) return {};
  const out = {};
  for (const file of fs.readdirSync(TASKS_DIR)) {
    if (!file.endsWith('.json')) continue;
    const clanName = file.slice(0, -5);
    out[clanName] = (readJson(path.join(TASKS_DIR, file), { tasks: [] }).tasks || [])
      .filter((t) => t.status !== 'done' && t.status !== 'failed');
  }
  return out;
}

function buildSnapshot() {
  const clanNames = team.allClanNames();
  const clans = {};
  for (const name of clanNames) {
    clans[name] = {
      totals: team.clanTotals(name),
      score: team.clanScore(name),
      members: (clan.listClans()[name] || []),
    };
  }

  const eventsByClan = {};
  for (const name of clanNames) {
    eventsByClan[name] = events.readAll(name).slice(-30);
  }

  return {
    timestamp: Date.now(),
    bots: readAllTelemetry(),
    clans,
    squads: readAllSquads(),
    tasks: readAllTasks(),
    events: eventsByClan,
    neuralNetwork: learning.getModelWeights(),
  };
}

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/brain.html') {
    fs.readFile(HTML_FILE, (err, content) => {
      if (err) { res.writeHead(500); res.end('No se encontró public/brain.html'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(content);
    });
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify(buildSnapshot()));

  // El panel manda comandos DESDE el navegador: se encolan para que cada
  // bot los recoja en su propio tick (mismo parser que el chat del juego,
  // ver panelCommands.js + brain.js).
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'command' && msg.text) {
        panelCommands.enqueue(msg.target || 'todos', msg.text, 'panel');
        console.log(`[visualServer] Comando encolado: [${msg.target || 'todos'}] "${msg.text}"`);
      }
    } catch (err) {
      console.log(`[visualServer] mensaje inválido del panel: ${err.message}`);
    }
  });
});

setInterval(() => {
  if (wss.clients.size === 0) return; // nadie mirando, no gastes en armar el snapshot
  const payload = JSON.stringify(buildSnapshot());
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(payload);
  }
}, POLL_MS);

server.listen(PORT, () => {
  console.log(`[visualServer] Cerebro visual en http://localhost:${PORT}`);
});
