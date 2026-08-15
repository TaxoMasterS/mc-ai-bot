/**
 * Aprendizaje compartido entre todos los bots: una red neuronal real
 * (brain.js) que decide "pelear o huir" ante una amenaza, entrenada con la
 * experiencia acumulada de TODOS los bots del servidor.
 *
 * Cómo funciona (honesto, sin exagerar):
 *  - Cada bot, cuando enfrenta una amenaza, calcula un vector de estado
 *    (vida, comida, cuántos enemigos hay, si tiene arma/armadura, etc.) y le
 *    pregunta a la red qué conviene hacer.
 *  - Después de que la situación se resuelve, registra qué pasó (sobrevivió
 *    bien, salió lastimado, murió...) como una fila de experiencia en un
 *    archivo compartido (data/experience.jsonl) — esto es lo que comparten
 *    TODOS los bots, no solo su propia experiencia.
 *  - Un proceso aparte (train-brain.js) relee esa experiencia acumulada cada
 *    cierto tiempo, reentrena la red, y guarda el modelo actualizado
 *    (data/brain-model.json). Los bots recargan ese modelo periódicamente.
 *
 * No es una IA general que "entiende" Minecraft — es una red chica enfocada
 * en una decisión (pelear/huir), que mejora con el tiempo según qué
 * decisiones tuvieron buen o mal resultado en la práctica.
 */
const fs = require('fs');
const path = require('path');
const brain = require('brain.js');

const EXPERIENCE_FILE = path.join(__dirname, '..', 'data', 'experience.jsonl');
const MODEL_FILE = path.join(__dirname, '..', 'data', 'brain-model.json');
const MODEL_RELOAD_MS = 20000;

let cachedNet = null;
let lastModelLoad = 0;
let lastModelMtime = 0;

function ensureDataDir() {
  const dir = path.dirname(EXPERIENCE_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/**
 * Convierte el estado del bot ante una amenaza en un vector numérico
 * normalizado (0-1) que la red puede usar como entrada.
 */
function extractState(bot, threatDistance, nearbyHostileCount) {
  const hasWeapon = bot.inventory.items().some((i) => i.name.endsWith('_sword')) ? 1 : 0;
  const hasArmor = bot.inventory.items().some((i) => /helmet|chestplate|leggings|boots/.test(i.name)) ? 1 : 0;
  return {
    health: bot.health / 20,
    food: bot.food / 20,
    threatDistance: Math.min(threatDistance / 16, 1),
    nearbyHostiles: Math.min(nearbyHostileCount / 5, 1),
    hasWeapon,
    hasArmor,
    isNight: bot.time?.isDay === false ? 1 : 0,
  };
}

function loadModel() {
  const now = Date.now();
  if (cachedNet && now - lastModelLoad < MODEL_RELOAD_MS) return cachedNet;
  lastModelLoad = now;

  if (!fs.existsSync(MODEL_FILE)) return cachedNet;

  try {
    const stat = fs.statSync(MODEL_FILE);
    if (cachedNet && stat.mtimeMs === lastModelMtime) return cachedNet; // sin cambios, no recargar

    const json = JSON.parse(fs.readFileSync(MODEL_FILE, 'utf8'));
    const net = new brain.NeuralNetwork();
    net.fromJSON(json);
    cachedNet = net;
    lastModelMtime = stat.mtimeMs;
  } catch {
    // modelo corrupto o a medio escribir, seguimos con el que había (o ninguno)
  }
  return cachedNet;
}

/**
 * Decide pelear o huir. Si todavía no hay un modelo entrenado (arranque en
 * frío), usa una regla simple de respaldo para no quedarse sin decidir.
 */
function predictAction(state) {
  return predictWithDetail(state).action;
}

/**
 * Igual que predictAction, pero además devuelve los puntajes crudos de la
 * red (fight/flee) y si vino del modelo entrenado o del respaldo — lo usa
 * el cerebro visual (telemetry.js) para mostrar la red de verdad, no una
 * inventada.
 */
function predictWithDetail(state) {
  const net = loadModel();
  if (!net) {
    const action = state.health > 0.6 && state.nearbyHostiles < 0.4 ? 'fight' : 'flee';
    return { action, output: null, usedFallback: true };
  }
  const output = net.run(state);
  const action = output.fight >= output.flee ? 'fight' : 'flee';
  return { action, output, usedFallback: false };
}

/**
 * Registra una experiencia real (estado, qué se decidió, cómo salió) para
 * que el entrenador la use más tarde. outcome es un número de -1 (muy mal,
 * casi muere) a 1 (salió perfecto).
 */
function recordExperience(username, state, action, outcome) {
  ensureDataDir();
  const row = { t: Date.now(), username, state, action, outcome };
  try {
    fs.appendFileSync(EXPERIENCE_FILE, `${JSON.stringify(row)}\n`);
  } catch {
    // si falla el registro no debe tumbar al bot, se pierde esa fila y ya
  }
}

/** Expone los pesos/bias reales del modelo cargado, para dibujar la red tal cual es. */
function getModelWeights() {
  const net = loadModel();
  if (!net) return null;
  try {
    return net.toJSON();
  } catch {
    return null;
  }
}

module.exports = {
  extractState, predictAction, predictWithDetail, recordExperience, getModelWeights, EXPERIENCE_FILE, MODEL_FILE,
};
