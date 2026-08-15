/**
 * Genera experiencia SINTÉTICA de combate (sin Minecraft real) para
 * pre-entrenar la red antes de que los bots vivan encuentros reales.
 *
 * No es un simulador físico exacto: es un modelo heurístico basado en cómo
 * funciona el combate en Minecraft (vida, armadura, espada, cantidad de
 * enemigos, distancia, de noche o de día) que produce resultados plausibles
 * para CUALQUIER combinación de esos factores, incluyendo combinaciones que
 * casi nunca ocurren en juego real (ej: vida llena + full equipo + 4
 * enemigos), para que la red vea el espacio completo de decisiones de una
 * vez en lugar de esperar a que ocurran por casualidad.
 *
 * Corre una vez: node src/simulate-brain.js [cantidadDeEstados]
 */
const fs = require('fs');
const path = require('path');

const OUT_FILE = path.join(__dirname, '..', 'data', 'experience-sim.jsonl');
const STATE_COUNT = parseInt(process.argv[2], 10) || 100000;

function randomState() {
  return {
    health: Math.random(),
    food: Math.random(),
    threatDistance: Math.random() * 0.625, // 0-10 bloques normalizado /16, el único rango que la red ve en juego real
    nearbyHostiles: Math.floor(Math.random() * 6) / 5, // 0 a 5 hostiles cercanos
    hasWeapon: Math.random() < 0.6 ? 1 : 0,
    hasArmor: Math.random() < 0.5 ? 1 : 0,
    isNight: Math.random() < 0.5 ? 1 : 0,
  };
}

/** Probabilidad heurística de ganar una pelea dado el estado. */
function winProbability(state) {
  let p = 0.35
    + state.hasWeapon * 0.30
    + state.hasArmor * 0.20
    + state.health * 0.25
    - state.nearbyHostiles * 0.5
    - (state.isNight ? 0.05 : 0)
    + (state.threatDistance > 0.3 ? 0.05 : 0);
  return Math.min(0.97, Math.max(0.03, p));
}

/** Simula el resultado de pelear, replicando el rango de recompensa real usado en brain.js. */
function simulateFight(state) {
  const win = Math.random() < winProbability(state);
  if (win) return 0.6 + Math.random() * 0.4; // 0.6 a 1.0, como las peleas ganadas reales
  return Math.random() < 0.85 ? -1 : -0.4 - Math.random() * 0.4; // casi siempre -1, como las derrotas reales
}

/** Probabilidad heurística de escapar sin daño. */
function fleeSuccessProbability(state) {
  let p = 0.85
    - state.nearbyHostiles * 0.3
    - (state.isNight ? 0.05 : 0)
    + (state.threatDistance > 0.4 ? 0.1 : 0);
  return Math.min(0.98, Math.max(0.1, p));
}

/** Simula el resultado de huir: en brain.js real solo hay dos valores posibles. */
function simulateFlee(state) {
  return Math.random() < fleeSuccessProbability(state) ? 0.6 : -0.3;
}

function main() {
  const lines = [];
  for (let i = 0; i < STATE_COUNT; i++) {
    const state = randomState();
    lines.push(JSON.stringify({ t: 0, username: 'SIM', state, action: 'fight', outcome: simulateFight(state) }));
    lines.push(JSON.stringify({ t: 0, username: 'SIM', state, action: 'flee', outcome: simulateFlee(state) }));
  }
  fs.writeFileSync(OUT_FILE, lines.join('\n') + '\n');
  console.log(`[simulate-brain] ${STATE_COUNT} estados simulados (${lines.length} filas de entrenamiento) escritos en ${OUT_FILE}.`);
}

main();
