/**
 * Reentrena la red neuronal compartida (pelear/huir) con toda la experiencia
 * acumulada por TODOS los bots en data/experience.jsonl, y guarda el modelo
 * actualizado en data/brain-model.json para que todos los bots lo recarguen.
 *
 * Corre una sola vez: node src/train-brain.js
 * Corre en bucle, reentrenando cada 30s con la experiencia nueva: node src/train-brain.js --watch
 */
const path = require('path');
const fs = require('fs');
const brain = require('brain.js');
const { EXPERIENCE_FILE, MODEL_FILE } = require('./learning');

const SIM_FILE = path.join(__dirname, '..', 'data', 'experience-sim.jsonl');

function loadJsonl(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const rows = [];
  for (const line of lines) {
    try {
      rows.push(JSON.parse(line));
    } catch {
      // línea corrupta (escritura a medias de algún bot), se ignora
    }
  }
  return rows;
}

function loadExperience() {
  // La experiencia simulada (offline, generada por simulate-brain.js) sirve
  // de base amplia; la experiencia real de juego siempre se suma encima y,
  // al haber muchas más filas reales con el tiempo, termina dominando el
  // aprendizaje en las situaciones que de verdad ocurren en el servidor.
  return [...loadJsonl(SIM_FILE), ...loadJsonl(EXPERIENCE_FILE)];
}

function buildTrainingSet(rows) {
  // Cada fila se convierte en un ejemplo: la acción que se tomó recibe un
  // "puntaje" según qué tan bien salió; la otra acción recibe lo contrario.
  // Así la red aprende a preferir la acción que en la práctica dio mejor
  // resultado en situaciones parecidas.
  return rows.map((row) => {
    const goodScore = (row.outcome + 1) / 2; // de [-1,1] a [0,1]
    const badScore = 1 - goodScore;
    const output = row.action === 'fight'
      ? { fight: goodScore, flee: badScore }
      : { fight: badScore, flee: goodScore };
    return { input: row.state, output };
  });
}

function trainOnce() {
  const rows = loadExperience();
  if (rows.length < 10) {
    console.log(`[train-brain] Solo hay ${rows.length} experiencias registradas, esperando al menos 10 para entrenar.`);
    return false;
  }

  const trainingData = buildTrainingSet(rows);
  const net = new brain.NeuralNetwork({ hiddenLayers: [6] });
  // Con datasets grandes (pre-entrenamiento simulado) hacen falta muchas
  // menos pasadas por fila para converger, así que bajamos iteraciones para
  // que no tarde una eternidad; con pocos datos usamos las 500 de siempre.
  const iterations = rows.length > 5000 ? 150 : 500;
  const started = Date.now();
  const result = net.train(trainingData, { iterations, errorThresh: 0.01, log: false });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  fs.writeFileSync(MODEL_FILE, JSON.stringify(net.toJSON()));
  console.log(`[train-brain] Modelo actualizado con ${rows.length} experiencias (error final: ${result.error.toFixed(4)}, ${seconds}s, ${iterations} iteraciones).`);
  return true;
}

const watch = process.argv.includes('--watch');

if (watch) {
  console.log('[train-brain] Modo continuo: reentrenando cada 30s con experiencia nueva.');
  trainOnce();
  setInterval(trainOnce, 30000);
} else {
  trainOnce();
}
