const fs = require('fs');
const path = require('path');

const FILE_PATH = path.join(__dirname, '..', 'data', 'locations.json');

function ensureDataDir() {
  const dir = path.dirname(FILE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadLocations() {
  ensureDataDir();
  if (!fs.existsSync(FILE_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(FILE_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function saveLocationsFile(data) {
  ensureDataDir();
  fs.writeFileSync(FILE_PATH, JSON.stringify(data, null, 2));
}

function saveLocation(name, position) {
  const data = loadLocations();
  data[name] = { x: Math.floor(position.x), y: Math.floor(position.y), z: Math.floor(position.z) };
  saveLocationsFile(data);
  return data[name];
}

function getLocation(name) {
  const data = loadLocations();
  return data[name] || null;
}

function listLocationNames() {
  return Object.keys(loadLocations());
}

module.exports = { saveLocation, getLocation, listLocationNames };
