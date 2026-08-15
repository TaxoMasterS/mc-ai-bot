/**
 * Utility AI genérico: puntúa opciones en vez de encadenar if/else. Cada
 * factor va de 0 a 1; la fórmula es multiplicativa a propósito — si algo es
 * IMPOSIBLE (feasibility=0) o MORTAL (safety=0), el puntaje tiene que
 * colapsar a 0 sin importar cuánta falta haga, no promediarse con el resto.
 *
 *   score = need * importance * urgency * feasibility * safety * domainWeight
 *
 * domainWeight es configurable por tipo de tarea (ver config.js) para poder
 * ajustar sin tocar código cuánto le importa al clan cada categoría.
 */
const config = require('./config');

function clamp01(n) {
  return Math.max(0, Math.min(1, n ?? 1));
}

function utilityScore(factors = {}, domainKey = null) {
  const need = clamp01(factors.need);
  const importance = clamp01(factors.importance);
  const urgency = clamp01(factors.urgency);
  const feasibility = clamp01(factors.feasibility);
  const safety = clamp01(factors.safety);

  const raw = need * importance * urgency * feasibility * safety;
  const weight = domainKey ? (config.utilityWeights?.[domainKey] ?? 1) : 1;
  return raw * weight;
}

/** Puntúa una lista de opciones y devuelve la de mejor score (o null si todas dieron 0). */
function pickBest(options) {
  let best = null;
  let bestScore = -1;
  for (const opt of options) {
    const score = utilityScore(opt.factors, opt.domainKey);
    if (score > bestScore) { bestScore = score; best = { ...opt, score }; }
  }
  return bestScore > 0 ? best : null;
}

module.exports = { utilityScore, pickBest, clamp01 };
