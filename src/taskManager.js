/**
 * Task Manager compartido por clan (data/tasks/<clan>.json). Reemplaza
 * gradualmente el "cada bot elige su foco por su cuenta" (team.chooseFocus)
 * por tareas con dueño, prioridad, y recuperación automática si el bot que
 * la tomó murió, se desconectó, o se quedó atascado.
 *
 * No es un scheduler distribuido de verdad — es "read, decide, write
 * atómico" sobre un JSON compartido, con reintento ante colisión (ver
 * lib/safeFile.js). Para decenas de bots tomando una tarea cada pocos
 * segundos, es más que suficiente: alguna colisión ocasional se resuelve
 * sola porque completeTask/failTask son idempotentes.
 */
const path = require('path');
const { readJson, updateJsonAtomic } = require('./lib/safeFile');

const TASKS_DIR = path.join(__dirname, '..', 'data', 'tasks');
const DEFAULT_TIMEOUT_MS = 90 * 1000; // si un bot no toca su tarea en 90s, se asume atascado/muerto

function file(clan) {
  return path.join(TASKS_DIR, `${clan}.json`);
}

function empty() {
  return { tasks: [], nextId: 1 };
}

function distance(a, b) {
  if (!a || !b) return Infinity;
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);
}

/**
 * Libera tareas "claimed" cuyo dueño no dio señales de vida dentro del
 * timeout — así se recupera solo de bots muertos/desconectados/atascados
 * sin que nadie tenga que notarlo a mano.
 */
const MAX_FINISHED_KEPT = 50; // tareas 'done'/'failed' más allá de esto se descartan — es historial, no hace falta guardarlo para siempre

function reclaimStale(data) {
  const now = Date.now();
  for (const task of data.tasks) {
    if (task.status === 'claimed' && now - (task.touchedAt || task.claimedAt || 0) > (task.timeout || DEFAULT_TIMEOUT_MS)) {
      task.status = 'open';
      task.owner = null;
      task.claimedAt = null;
    }
  }

  // Poda: sin esto, el archivo de tareas crece para siempre (lo vimos hoy —
  // horas de reinicios dejaron miles de tareas 'done' acumuladas, y cada
  // tick de cada bot tenía que parsear y recorrer todo eso de nuevo).
  const active = data.tasks.filter((t) => t.status !== 'done' && t.status !== 'failed');
  const finished = data.tasks.filter((t) => t.status === 'done' || t.status === 'failed').slice(-MAX_FINISHED_KEPT);
  data.tasks = [...active, ...finished];

  return data;
}

/**
 * Crea una tarea, evitando duplicar si ya existe una abierta/en curso del
 * mismo tipo y ubicación cercana con capacidad libre (ej: no crear
 * "GET_IRON" de nuevo si ya hay una pidiendo 3 mineros y solo tiene 1).
 */
function createTask(clan, { type, priority = 0.5, location = null, requirements = {}, quantity = 1, timeout = DEFAULT_TIMEOUT_MS }) {
  let result = null;
  updateJsonAtomic(file(clan), empty(), (data) => {
    reclaimStale(data);
    const dup = data.tasks.find(
      (t) => t.type === type && t.status !== 'done' && t.status !== 'failed'
        && distance(t.location, location) < 24
        && (t.assignedCount || 0) < t.quantity,
    );
    if (dup) { result = dup; return data; } // ya hay lugar en una tarea equivalente, no crear otra

    const task = {
      id: data.nextId++,
      type, priority, location, requirements, quantity,
      assignedCount: 0,
      status: 'open',
      owner: null,
      createdAt: Date.now(),
      claimedAt: null,
      touchedAt: null,
      timeout,
    };
    data.tasks.push(task);
    result = task;
    return data;
  });
  return result;
}

/**
 * Toma la mejor tarea abierta que cumpla el filtro (tipo, distancia máxima
 * desde una posición). Devuelve la tarea asignada o null si no hay ninguna.
 */
function claimTask(clan, username, { types = null, fromPosition = null, maxDistance = Infinity } = {}) {
  let claimed = null;
  updateJsonAtomic(file(clan), empty(), (data) => {
    reclaimStale(data);
    const candidates = data.tasks.filter((t) => {
      if (t.status !== 'open') return false;
      if (types && !types.includes(t.type)) return false;
      if (fromPosition && t.location && distance(t.location, fromPosition) > maxDistance) return false;
      return true;
    });
    if (candidates.length === 0) return data;

    candidates.sort((a, b) => b.priority - a.priority
      || distance(a.location, fromPosition) - distance(b.location, fromPosition));
    const best = candidates[0];

    best.assignedCount = (best.assignedCount || 0) + 1;
    best.owner = username;
    best.status = best.assignedCount >= best.quantity ? 'claimed' : 'open'; // deja la tarea abierta si todavía admite más bots
    best.claimedAt = Date.now();
    best.touchedAt = Date.now();
    claimed = { ...best };
    return data;
  });
  return claimed;
}

/** Heartbeat: confirma que el bot sigue trabajando en la tarea (evita que se la reclamen por timeout). */
function touchTask(clan, taskId, username) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    const task = data.tasks.find((t) => t.id === taskId && t.owner === username);
    if (task) task.touchedAt = Date.now();
    return data;
  });
}

function completeTask(clan, taskId, username) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    const task = data.tasks.find((t) => t.id === taskId);
    if (task && (task.owner === username || task.status === 'open')) task.status = 'done';
    return data;
  });
}

function failTask(clan, taskId, username, reason = null) {
  updateJsonAtomic(file(clan), empty(), (data) => {
    const task = data.tasks.find((t) => t.id === taskId);
    if (task) {
      task.status = 'open'; // vuelve a quedar disponible para que otro bot lo intente
      task.owner = null;
      task.lastFailReason = reason;
    }
    return data;
  });
}

function listOpenTasks(clan) {
  const data = readJson(file(clan), empty());
  reclaimStale(data);
  return data.tasks.filter((t) => t.status !== 'done' && t.status !== 'failed');
}

module.exports = { createTask, claimTask, touchTask, completeTask, failTask, listOpenTasks };
