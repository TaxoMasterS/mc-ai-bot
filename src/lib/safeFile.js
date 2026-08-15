const fs = require('fs');
const path = require('path');

function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/** Lee JSON tolerando archivo ausente o a medio escribir (nunca revienta el proceso). */
function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

/**
 * Escritura atómica: escribe a un archivo temporal y renombra. rename() es
 * atómico incluso con varios procesos escribiendo "al mismo tiempo" al mismo
 * archivo — el último en renombrar gana, pero ningún lector ve JSON a medio
 * escribir. Esto es lo que evitó el bug real que tuvimos con team-state.json
 * compartido antes de separar en un archivo por bot.
 */
function writeJsonAtomic(filePath, data) {
  ensureDir(filePath);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, filePath);
}

/**
 * Modifica un JSON compartido de forma "read-modify-write" con reintento
 * simple ante colisión: si el archivo cambió entre la lectura y la escritura
 * (otro proceso escribió primero), vuelve a leer y reintenta la función de
 * actualización unas pocas veces. No es un lock real, pero para este proyecto
 * (decenas de bots, escrituras poco frecuentes) es suficiente y no bloquea.
 */
function updateJsonAtomic(filePath, fallback, updateFn, retries = 3) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const before = fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : null;
    const data = readJson(filePath, fallback);
    const updated = updateFn(data);
    const after = fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : null;
    if (before === after || attempt === retries) {
      writeJsonAtomic(filePath, updated);
      return updated;
    }
    // el archivo cambió mientras decidíamos qué escribir: reintenta con datos frescos
  }
}

/** Append atómico de una línea a un archivo JSONL (para el bus de eventos). */
function appendLine(filePath, obj) {
  ensureDir(filePath);
  fs.appendFileSync(filePath, `${JSON.stringify(obj)}\n`);
}

module.exports = { ensureDir, readJson, writeJsonAtomic, updateJsonAtomic, appendLine };
