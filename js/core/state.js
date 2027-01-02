/**
 * Fonte única da verdade do VTT.
 * Preparado para receber novos módulos (tokens, névoa, fichas, rede)
 * mantendo compatibilidade com saves .json.
 */

const listeners = new Set();

export function createDefaultLighting() {
  return {
    mode: 'normal', // 'normal' | 'dark' | 'pitch'
    scope: 'full',  // 'full' | 'partial'
    zones: [],      // [{ id, name, type: 'rect' | 'poly', x, y, w, h, points }]
    walls: [],      // [{ id, type: 'wall'|'door'|'window', x1, y1, x2, y2, open, locked }]
    blockMovement: true
  };
}

export function normalizeSceneLighting(raw) {
  const base = createDefaultLighting();
  if (!raw || typeof raw !== 'object') return base;
  const mode = raw.mode === 'dark' || raw.mode === 'pitch' ? raw.mode : 'normal';
  const scope = raw.scope === 'partial' ? 'partial' : 'full';
  const zones = Array.isArray(raw.zones) ? raw.zones : [];
  const walls = Array.isArray(raw.walls) ? raw.walls : [];
  const blockMovement = raw.blockMovement !== false;
  return { mode, scope, zones, walls, blockMovement };
}

export function createDefaultScene(name = 'Mapa Principal', parentId = null, parentPinId = null) {
  return {
    id: `scene_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    parentId,
    parentPinId,
    width: 1600,
    height: 1000,
    bgColor: '#1b2230',
    imageId: null,
    imageMeta: null, // { originalSize, compressedSize, width, height }
    grid: {
      type: 'square-flat', // none | square-flat | square-iso | hex-flat | hex-iso
      size: 70,
      cellMeters: 1.5,
      offsetX: 0,
      offsetY: 0,
      color: '#9fb8ff',
      opacity: 0.4,
      showHover: true
    },
    lighting: createDefaultLighting(),
    droppedLights: [],
    spellZones: [],
    pins: [],
    tokens: [], // Reservado para a próxima etapa
    fog: null   // Reservado para a próxima etapa
  };
}

export const state = {
  version: 1,
  role: 'gm', // 'gm' | 'player'
  activeSceneId: null,
  selectedPinId: null,
  lastMovedPlayerId: null,
  activePlayerPinId: null,
  combat: { order: [], turnIndex: 0, round: 1, started: false, turnMovement: {} },
  targets: {},
  inventory: [],
  customCatalog: [],
  customSpells: [],
  catalogImages: {},
  pinCatalog: { albums: [], templates: [] },
  scenes: [],
  sheets: [] // Reservado para o módulo de fichas genéricas
};
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(reason = 'state') {
  for (const fn of listeners) {
    fn(state, reason);
  }
}

export function getActiveScene() {
  return state.scenes.find((s) => s.id === state.activeSceneId) || state.scenes[0] || null;
}

export function setRole(role) {
  state.role = role === 'player' ? 'player' : 'gm';
  document.body.dataset.role = state.role;
  notify('role');
}

export function hydrateProject(data) {
  if (data && Array.isArray(data.scenes) && data.scenes.length > 0) {
    state.version = data.version || 1;
        state.scenes = data.scenes.map((s) => ({
      parentId: null,
      parentPinId: null,
      pins: [],
      ...s,
      grid: { cellMeters: 1.5, ...(s.grid || {}) },
      lighting: normalizeSceneLighting(s.lighting),
      droppedLights: Array.isArray(s.droppedLights) ? s.droppedLights : [],
      spellZones: Array.isArray(s.spellZones) ? s.spellZones : []
    }));

    for (const sc of state.scenes) {
      if (sc.parentId && !sc.exitPinRemoved) {
        const parent = state.scenes.find((p) => p.id === sc.parentId);
        if (parent && !(sc.pins || []).some((p) => p.isExit)) {
          if (!Array.isArray(sc.pins)) sc.pins = [];
          sc.pins.push(createExitPinForScene(sc, parent));
        }
      }
    }
    state.activeSceneId = state.scenes.some((s) => s.id === data.activeSceneId)
      ? data.activeSceneId
      : state.scenes[0].id;
        state.sheets = Array.isArray(data.sheets) ? data.sheets : [];
        state.combat = data.combat?.order
      ? {
          order: Array.isArray(data.combat.order) ? data.combat.order : [],
          turnIndex: Number(data.combat.turnIndex) || 0,
          round: Math.max(1, Number(data.combat.round) || 1),
          started: Boolean(data.combat.started),
          turnMovement:
            data.combat.turnMovement && typeof data.combat.turnMovement === 'object'
              ? { ...data.combat.turnMovement }
              : {}
        }
      : { order: [], turnIndex: 0, round: 1, started: false, turnMovement: {} };
    state.inventory = Array.isArray(data.inventory) ? data.inventory : [];
    state.customCatalog = Array.isArray(data.customCatalog) ? data.customCatalog : [];
    state.customSpells = Array.isArray(data.customSpells) ? data.customSpells : [];
    state.catalogImages =
    data.catalogImages && typeof data.catalogImages === 'object'
      ? { ...data.catalogImages }
      : {};
    state.targets =
    data.targets && typeof data.targets === 'object'
      ? { ...data.targets }
      : {};
  state.pinCatalog =
    data.pinCatalog && typeof data.pinCatalog === 'object'
      ? {
          albums: Array.isArray(data.pinCatalog.albums) ? data.pinCatalog.albums : [],
          templates: Array.isArray(data.pinCatalog.templates) ? data.pinCatalog.templates : []
        }
      : { albums: [], templates: [] };
  } else {
    const initial = createDefaultScene('Mapa Principal');
    state.scenes = [initial];
    state.activeSceneId = initial.id;
    state.sheets = [];
    state.combat = { order: [], turnIndex: 0, round: 1, started: false, turnMovement: {} };
    state.inventory = [];
    state.customCatalog = [];
    state.customSpells = [];
    state.catalogImages = {};
    state.targets = {};
    state.pinCatalog = { albums: [], templates: [] };
  }
  state.selectedPinId = null;
  notify('hydrate');
}

export function addScene(name) {
  const scene = createDefaultScene(name);
  state.scenes.push(scene);
  state.activeSceneId = scene.id;
  notify('scenes');
  return scene;
}

export function selectScene(sceneId) {
  if (state.scenes.some((s) => s.id === sceneId)) {
    state.activeSceneId = sceneId;
    notify('activeScene');
  }
}

export function renameScene(sceneId, newName) {
  const scene = state.scenes.find((s) => s.id === sceneId);
  if (scene && newName.trim()) {
    scene.name = newName.trim();
    notify('scenes');
  }
}

export function removeScene(sceneId) {
  if (state.scenes.length <= 1) return false;
  state.scenes = state.scenes.filter((s) => s.id !== sceneId);
  if (state.activeSceneId === sceneId) {
    state.activeSceneId = state.scenes[0].id;
  }
  notify('scenes');
  return true;
}

export function updateActiveScene(patch) {
  const scene = getActiveScene();
  if (!scene) return;
  Object.assign(scene, patch);
  notify('sceneUpdate');
}

export function updateActiveGrid(patch) {
  const scene = getActiveScene();
  if (!scene) return;
  Object.assign(scene.grid, patch);
  notify('gridUpdate');
}

export function updateActiveLighting(patch) {
  const scene = getActiveScene();
  if (!scene) return;
  scene.lighting = normalizeSceneLighting({ ...scene.lighting, ...patch });
  notify('lightingUpdate');
}

export function addActiveLightingZone(zone) {
  const scene = getActiveScene();
  if (!scene || !zone) return null;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  const entry = {
    id: zone.id || `lz_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: zone.name || `Área ${scene.lighting.zones.length + 1}`,
    ...zone
  };
  scene.lighting.zones.push(entry);
  notify('lightingUpdate');
  return entry;
}

export function removeActiveLightingZone(zoneId) {
  const scene = getActiveScene();
  if (!scene) return;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  scene.lighting.zones = scene.lighting.zones.filter((z) => z.id !== zoneId);
  notify('lightingUpdate');
}

export function clearActiveLightingZones() {
  const scene = getActiveScene();
  if (!scene) return;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  scene.lighting.zones = [];
  notify('lightingUpdate');
}

export function addActiveLightingWall(wall) {
  const scene = getActiveScene();
  if (!scene || !wall) return null;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  const type = wall.type === 'door' || wall.type === 'window' ? wall.type : 'wall';
  const entry = {
    id: wall.id || `lw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    x1: Math.round(Number(wall.x1) || 0),
    y1: Math.round(Number(wall.y1) || 0),
    x2: Math.round(Number(wall.x2) || 0),
    y2: Math.round(Number(wall.y2) || 0),
    open: Boolean(wall.open),
    locked: Boolean(wall.locked)
  };
  scene.lighting.walls.push(entry);
  notify('lightingUpdate');
  return entry;
}

export function setActiveLightingWalls(walls) {
  const scene = getActiveScene();
  if (!scene || !Array.isArray(walls)) return;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  scene.lighting.walls = walls;
  notify('lightingUpdate');
}

export function updateActiveLightingWall(wallId, patch) {
  const scene = getActiveScene();
  if (!scene) return null;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  const found = scene.lighting.walls.find((w) => w.id === wallId);
  if (!found) return null;
  Object.assign(found, patch);
  notify('lightingUpdate');
  return found;
}

export function removeActiveLightingWall(wallId) {
  const scene = getActiveScene();
  if (!scene) return;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  const prev = scene.lighting.walls.length;
  scene.lighting.walls = scene.lighting.walls.filter((w) => w.id !== wallId);
  if (scene.lighting.walls.length !== prev) {
    notify('lightingUpdate');
  }
}

export function clearActiveLightingWalls() {
  const scene = getActiveScene();
  if (!scene) return;
  scene.lighting = normalizeSceneLighting(scene.lighting);
  scene.lighting.walls = [];
  notify('lightingUpdate');
}

export function addDroppedLight(sceneId, payload) {
  const scene = getSceneById(sceneId);
  if (!scene || !payload) return null;
  if (!Array.isArray(scene.droppedLights)) scene.droppedLights = [];
  const entry = {
    id: payload.id || `dlight_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ...payload
  };
  scene.droppedLights.push(entry);
  notify('lightingUpdate');
  return entry;
}

export function updateDroppedLight(sceneId, dropId, patch) {
  const scene = getSceneById(sceneId);
  const entry = scene?.droppedLights?.find((d) => d.id === dropId);
  if (!entry) return null;
  Object.assign(entry, patch);
  notify('lightingUpdate');
  return entry;
}

export function moveDroppedLight(sceneId, dropId, x, y) {
  const scene = getSceneById(sceneId);
  const entry = scene?.droppedLights?.find((d) => d.id === dropId);
  if (!entry) return;
  entry.x = x;
  entry.y = y;
  notify('pinMove');
}

export function removeDroppedLight(sceneId, dropId) {
  const scene = getSceneById(sceneId);
  if (!scene || !Array.isArray(scene.droppedLights)) return;
  const prev = scene.droppedLights.length;
  scene.droppedLights = scene.droppedLights.filter((d) => d.id !== dropId);
  if (scene.droppedLights.length !== prev) {
    notify('lightingUpdate');
  }
}

export function addSpellZone(sceneId, zone) {
  const scene = getSceneById(sceneId);
  if (!scene || !zone) return null;
  if (!Array.isArray(scene.spellZones)) scene.spellZones = [];
  const entry = {
    id: zone.id || `sz_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    ...zone
  };
  if (!scene.spellZones.some((z) => z.id === entry.id)) {
    scene.spellZones.push(entry);
    notify('spellZones');
  }
  return entry;
}

export function removeSpellZone(sceneId, zoneId) {
  const scene = getSceneById(sceneId);
  if (!scene || !Array.isArray(scene.spellZones)) return false;
  const prev = scene.spellZones.length;
  scene.spellZones = scene.spellZones.filter((z) => z.id !== zoneId);
  if (scene.spellZones.length !== prev) {
    notify('spellZones');
    return true;
  }
  return false;
}

export function removeConcentrationZonesForCaster(sceneId, casterPinId) {
  if (!casterPinId) return [];
  const scene = getSceneById(sceneId);
  if (!scene || !Array.isArray(scene.spellZones)) return [];
  const removed = scene.spellZones.filter(
    (z) => z.concentration && z.casterPinId && z.casterPinId === casterPinId
  );
  if (!removed.length) return [];
  scene.spellZones = scene.spellZones.filter(
    (z) => !(z.concentration && z.casterPinId && z.casterPinId === casterPinId)
  );
  notify('spellZones');
  return removed;
}

export function clearSpellZones(sceneId) {
  const scene = getSceneById(sceneId);
  if (!scene || !Array.isArray(scene.spellZones) || !scene.spellZones.length) return;
  scene.spellZones = [];
  notify('spellZones');
}

export function getSerializableProject() {
  return {
    version: state.version,
    activeSceneId: state.activeSceneId,
    combat: state.combat,
    inventory: state.inventory,
    customCatalog: state.customCatalog || [],
    customSpells: state.customSpells || [],
    catalogImages: state.catalogImages || {},
    pinCatalog: state.pinCatalog || { albums: [], templates: [] },
    targets: state.targets || {},
    scenes: state.scenes,
    sheets: state.sheets
  };
}
export function getSceneById(sceneId) {
  return state.scenes.find((s) => s.id === sceneId) || null;
}

export function getSceneBreadcrumb(sceneId = state.activeSceneId) {
  const trail = [];
  const visited = new Set();
  let current = getSceneById(sceneId);

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    trail.unshift(current);
    current = current.parentId ? getSceneById(current.parentId) : null;
  }
  return trail;
}

export function updateSceneById(sceneId, patch) {
  const scene = getSceneById(sceneId);
  if (!scene) return;
  Object.assign(scene, patch);
  notify('sceneUpdate');
}

export function createExitPinForScene(subScene, parentScene) {
  const parentName = parentScene?.name || 'Mapa Anterior';
  const w = Number(subScene?.width) || 1600;
  const h = Number(subScene?.height) || 1000;
  return {
    id: `pin_exit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'local',
    isExit: true,
    name: `Saída → ${parentName}`,
    x: Math.round(w / 2),
    y: Math.round(h - Math.max(70, h * 0.1)),
    color: '#10b981',
    imageId: null,
    description: `Retorna para ${parentName}.`,
    password: '',
    effect: 'float',
    iconId: 'compass',
    isOpen: true,
    hidden: false,
    targetSceneId: parentScene.id
  };
}

export function addLocalPin(parentSceneId, config) {
  const parentScene = getSceneById(parentSceneId);
  if (!parentScene) return null;

  const pinId = `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const subScene = createDefaultScene(
    config.name || 'Novo Local',
    parentScene.id,
    pinId
  );

  // Herda o tipo e estilo de grid do mapa pai como ponto de partida
  subScene.grid = { ...parentScene.grid };

  if (config.submapImage) {
    subScene.imageId = config.submapImage.id;
    subScene.width = config.submapImage.width || subScene.width;
    subScene.height = config.submapImage.height || subScene.height;
    subScene.imageMeta = config.submapImage.meta || null;
  }

  subScene.pins.push(createExitPinForScene(subScene, parentScene));

  const pin = {
    id: pinId,
    type: 'local',
    name: config.name || 'Novo Local',
    x: config.x ?? parentScene.width / 2,
    y: config.y ?? parentScene.height / 2,
    color: config.color || '#7c9cff',
    imageId: config.imageId || null,
    description: config.description || '',
    password: config.password || '',
    effect: config.effect || 'float',
    iconId: config.iconId || 'compass',
    isOpen: Boolean(config.isOpen),
    hidden: Boolean(config.hidden),
    targetSceneId: subScene.id
  };

  if (!Array.isArray(parentScene.pins)) parentScene.pins = [];
  parentScene.pins.push(pin);
  state.scenes.push(subScene);

  notify('pins');
  return { pin, subScene };
}

export function updatePin(sceneId, pinId, patch) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return;

  Object.assign(pin, patch);

    if (patch.name && pin.targetSceneId && !pin.isExit) {
    const sub = getSceneById(pin.targetSceneId);
    if (sub) sub.name = patch.name;
  }
  notify('pins');
}

export function movePin(sceneId, pinId, x, y) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return;
  pin.x = x;
  pin.y = y;
  notify('pinMove');
}

function collectDescendantSceneIds(rootSceneId, outSet) {
  if (!rootSceneId || outSet.has(rootSceneId)) return;
  outSet.add(rootSceneId);
  const sc = getSceneById(rootSceneId);
  if (!sc) return;
  for (const p of sc.pins || []) {
    if (p.targetSceneId && !p.isExit) {
      collectDescendantSceneIds(p.targetSceneId, outSet);
    }
  }
}

export function removePin(sceneId, pinId) {
  const scene = getSceneById(sceneId);
  if (!scene?.pins) return;

  const pin = scene.pins.find((p) => p.id === pinId);
  if (!pin) return;

  scene.pins = scene.pins.filter((p) => p.id !== pinId);

  if (state.targets && typeof state.targets === 'object') {
    for (const [key, t] of Object.entries(state.targets)) {
      if (t && t.sceneId === sceneId && t.targetPinId === pinId) {
        delete state.targets[key];
      }
    }
  }

  if (Array.isArray(state.combat?.order) && state.combat.order.length > 0) {
    state.combat.order = state.combat.order.filter(
      (item) => !(item.sceneId === sceneId && item.pinId === pinId)
    );
    if (state.combat.order.length === 0) {
      state.combat.turnIndex = 0;
      state.combat.round = 1;
      state.combat.started = false;
    } else if (state.combat.turnIndex >= state.combat.order.length) {
      state.combat.turnIndex = 0;
    }
  }

  if (pin.isExit) {
    scene.exitPinRemoved = true;
  } else if (pin.targetSceneId) {
    const toDelete = new Set();
    collectDescendantSceneIds(pin.targetSceneId, toDelete);
    state.scenes = state.scenes.filter((s) => !toDelete.has(s.id));

    if (toDelete.has(state.activeSceneId)) {
      state.activeSceneId = scene.id;
    }
  }

  notify('pins');
}
export function setSelectedPin(pinId) {
  if (state.selectedPinId === pinId) return;
  state.selectedPinId = pinId || null;
  notify('selection');
}

export function addNpcPin(sceneId, config) {
  const scene = getSceneById(sceneId);
  if (!scene) return null;

  const pin = {
    id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'npc',
    roleTag: config.roleTag || 'enemy',
    name: config.name || 'Criatura',
    x: config.x ?? scene.width / 2,
    y: config.y ?? scene.height / 2,
    color: config.color || '#ef4444',
    sizeKey: config.sizeKey || 'medium',
    description: config.description || '',
    gmNotes: config.gmNotes || '',
    iconId: config.iconId || (config.roleTag === 'player' ? 'star' : config.roleTag === 'npc' ? 'hood' : 'skull'),
    sprites: {
      front: config.sprites?.front || null,
      back: config.sprites?.back || null,
      left: config.sprites?.left || null,
      right: config.sprites?.right || null
    },
    facing: 'front',
    hp: Number(config.hp ?? 20),
    maxHp: Math.max(1, Number(config.maxHp ?? 20)),
    ac: Number(config.ac ?? 12),
        macros: Array.isArray(config.macros) ? config.macros : [],
    damageAffinities:
      config.damageAffinities && typeof config.damageAffinities === 'object'
        ? { ...config.damageAffinities }
        : {},
    recruitable: Boolean(config.recruitable),
    recruited: Boolean(config.recruited),
    hidden: config.roleTag === 'player' ? false : Boolean(config.hidden)
  };

  if (!Array.isArray(scene.pins)) scene.pins = [];
  scene.pins.push(pin);
  notify('pins');
  return pin;
}

export function adjustPinHp(sceneId, pinId, delta) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return;
  const maxHp = Math.max(1, Number(pin.maxHp) || 1);
  pin.hp = Math.max(0, Math.min(maxHp, (Number(pin.hp) || 0) + delta));
  notify('pins');
}

function pruneCombatOrderForScene(sceneId) {
  if (!Array.isArray(state.combat.order)) state.combat.order = [];
  const scene = getSceneById(sceneId);
  if (!scene) return;
  const validIds = new Set((scene.pins || []).map((p) => p.id));
  state.combat.order = state.combat.order.filter(
    (item) => item.sceneId === sceneId && validIds.has(item.pinId)
  );
}

export function getPinCombatIndex(sceneId, pinId) {
  const idx = state.combat.order.findIndex(
    (item) => item.sceneId === sceneId && item.pinId === pinId
  );
  return idx >= 0 ? idx + 1 : 0;
}

export function togglePinCombat(sceneId, pinId, initiative = null, dex = 10) {
  pruneCombatOrderForScene(sceneId);

  const prevActive = state.combat.order[state.combat.turnIndex] || null;
  const idx = state.combat.order.findIndex(
    (item) => item.sceneId === sceneId && item.pinId === pinId
  );

  if (idx >= 0) {
    state.combat.order.splice(idx, 1);
    if (state.combat.order.length === 0) {
      state.combat.turnIndex = 0;
      state.combat.round = 1;
      state.combat.started = false;
    } else if (state.combat.started && prevActive && prevActive.pinId !== pinId) {
      const keptIdx = state.combat.order.findIndex(
        (item) => item.sceneId === prevActive.sceneId && item.pinId === prevActive.pinId
      );
      state.combat.turnIndex = keptIdx >= 0 ? keptIdx : 0;
    } else {
      state.combat.turnIndex = 0;
    }
    notify('combat');
    return false;
  }

  const parsedInit = Number(initiative);
  state.combat.order.push({
    sceneId,
    pinId,
    initiative: Number.isFinite(parsedInit) ? parsedInit : null,
    dex: Number.isFinite(Number(dex)) ? Number(dex) : 10
  });

  // Ordena do maior valor de iniciativa para o menor (desempate por Destreza)
  state.combat.order.sort((a, b) => {
    const initA = a.initiative !== null && a.initiative !== undefined ? Number(a.initiative) : -999;
    const initB = b.initiative !== null && b.initiative !== undefined ? Number(b.initiative) : -999;
    if (initB !== initA) return initB - initA;
    return (Number(b.dex) || 10) - (Number(a.dex) || 10);
  });

  if (!state.combat.round || state.combat.round < 1) {
    state.combat.round = 1;
  }

  // Antes do Mestre clicar em "Próximo", a estrela SEMPRE vai para o #1 (maior iniciativa)
  if (state.combat.started && prevActive) {
    const keptIdx = state.combat.order.findIndex(
      (item) => item.sceneId === prevActive.sceneId && item.pinId === prevActive.pinId
    );
    state.combat.turnIndex = keptIdx >= 0 ? keptIdx : 0;
  } else {
    state.combat.turnIndex = 0;
  }

  notify('combat');
  return true;
}

export function nextCombatTurn() {
  if (!state.combat.order.length) return;
  const nextIdx = (state.combat.turnIndex + 1) % state.combat.order.length;
  state.combat.turnIndex = nextIdx;
  state.combat.started = true;
  if (nextIdx === 0) {
    state.combat.round = Math.max(1, Number(state.combat.round) || 1) + 1;
  }
  // Limpa todas as miras e zera o deslocamento gasto ao passar o turno
  state.targets = {};
  state.combat.turnMovement = {};
  notify('combat');
}

export function clearCombat() {
  state.combat.order = [];
  state.combat.turnIndex = 0;
  state.combat.round = 1;
  state.combat.started = false;
  state.combat.turnMovement = {};
  state.targets = {};
  notify('combat');
}
export function addDocumentPin(sceneId, config) {
  const scene = getSceneById(sceneId);
  if (!scene) return null;

  const pin = {
    id: config.id || `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'document',
    name: config.name || 'Documento',
    x: config.x ?? scene.width / 2,
    y: config.y ?? scene.height / 2,
    color: config.color || '#d4a64f',
    description: config.description || '',
    iconId: config.iconId || 'scroll',
    imageId: config.imageId || null,
    hideAfterCollect: Boolean(config.hideAfterCollect),
    collected: false,
    hidden: Boolean(config.hidden)
  };

  if (!Array.isArray(scene.pins)) scene.pins = [];
  scene.pins.push(pin);
  notify('pins');
  return pin;
}

export function addItemPin(sceneId, config) {
  const scene = getSceneById(sceneId);
  if (!scene) return null;

  const pin = {
    id: config.id || `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'item',
    name: config.name || 'Baú / Itens',
    x: config.x ?? scene.width / 2,
    y: config.y ?? scene.height / 2,
    color: config.color || '#f59e0b',
    description: config.description || '',
    password: String(config.password || '').trim(),
    iconId: config.iconId || 'backpack',
    imageId: config.imageId || null,
    items: Array.isArray(config.items) ? JSON.parse(JSON.stringify(config.items)) : [],
    coins: {
      cp: Math.max(0, Number(config.coins?.cp) || 0),
      sp: Math.max(0, Number(config.coins?.sp) || 0),
      ep: Math.max(0, Number(config.coins?.ep) || 0),
      gp: Math.max(0, Number(config.coins?.gp) || 0),
      pp: Math.max(0, Number(config.coins?.pp) || 0)
    },
    removeWhenEmpty: config.removeWhenEmpty !== false,
    isDropped: Boolean(config.isDropped),
    hidden: Boolean(config.hidden)
  };

  if (!Array.isArray(scene.pins)) scene.pins = [];
  if (!scene.pins.some((p) => p.id === pin.id)) {
    scene.pins.push(pin);
    notify('pins');
  }
  return pin;
}

export function lootFromItemPin(sceneId, itemPinId, { receiverPinId, itemIds = null, takeCoins = false } = {}) {
  const scene = getSceneById(sceneId);
  if (!scene) return { ok: false, reason: 'no-scene' };
  const itemPin = (scene.pins || []).find((p) => p.id === itemPinId && p.type === 'item');
  const receiver = (scene.pins || []).find(
    (p) => p.id === receiverPinId && (p.type === 'player' || p.type === 'npc')
  );
  if (!itemPin) return { ok: false, reason: 'already-taken' };
  if (!receiver) return { ok: false, reason: 'no-receiver' };

  if (!receiver.bag) receiver.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
  if (!receiver.bag.coins) receiver.bag.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  if (!Array.isArray(receiver.bag.items)) receiver.bag.items = [];
  if (!Array.isArray(itemPin.items)) itemPin.items = [];
  if (!itemPin.coins) itemPin.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

  const takenItems = [];
  const takeAllItems = itemIds === null;
  const idSet = Array.isArray(itemIds) ? new Set(itemIds) : null;

  const remaining = [];
  for (const it of itemPin.items) {
    if (takeAllItems || (idSet && idSet.has(it.id))) {
      const cloned = JSON.parse(JSON.stringify(it));
      cloned.id = 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      cloned.equipped = false;
      cloned.lit = false;
      receiver.bag.items.push(cloned);
      takenItems.push(cloned);
    } else {
      remaining.push(it);
    }
  }
  itemPin.items = remaining;

  const takenCoins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  let tookAnyCoin = false;
  if (takeCoins) {
    for (const k of ['cp', 'sp', 'ep', 'gp', 'pp']) {
      const v = Math.max(0, Number(itemPin.coins[k]) || 0);
      if (v > 0) {
        takenCoins[k] = v;
        receiver.bag.coins[k] = (Number(receiver.bag.coins[k]) || 0) + v;
        itemPin.coins[k] = 0;
        tookAnyCoin = true;
      }
    }
  }

  if (!takenItems.length && !tookAnyCoin) {
    return { ok: false, reason: 'already-taken' };
  }

  const stillHasCoins = ['cp', 'sp', 'ep', 'gp', 'pp'].some((k) => (Number(itemPin.coins[k]) || 0) > 0);
  const isNowEmpty = itemPin.items.length === 0 && !stillHasCoins;
  let pinRemoved = false;

  if (isNowEmpty && itemPin.removeWhenEmpty !== false) {
    scene.pins = scene.pins.filter((p) => p.id !== itemPin.id);
    if (state.selectedPinId === itemPin.id) state.selectedPinId = null;
    pinRemoved = true;
  }

  notify('pins');
  return {
    ok: true,
    itemPinId: itemPin.id,
    receiverPinId: receiver.id,
    receiverName: receiver.name || 'Personagem',
    takenItems,
    takenCoins: tookAnyCoin ? takenCoins : null,
    pinRemoved
  };
}

export function isDocumentInInventory(sourcePinId) {
  if (!sourcePinId) return false;
  return state.inventory.some((item) => item.sourcePinId === sourcePinId || item.id === sourcePinId);
}

export function addToInventory(item) {
  if (item.sourcePinId && isDocumentInInventory(item.sourcePinId)) {
    return false;
  }
  state.inventory.push({
    id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    collectedAt: Date.now(),
    ...item
  });
  notify('inventory');
  return true;
}

export function removeFromInventory(itemId) {
  const prevLen = state.inventory.length;
  state.inventory = state.inventory.filter((item) => item.id !== itemId);
  if (state.inventory.length !== prevLen) {
    notify('inventory');
  }
}
export function canPinBeHidden(pin) {
  if (!pin) return false;
  return !(pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player'));
}

export function isPinHiddenForRole(pin, role) {
  if (role === 'gm') return false;
  if (!canPinBeHidden(pin)) return false;
  return Boolean(pin?.hidden);
}

export function togglePinHidden(sceneId, pinId) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin || !canPinBeHidden(pin)) return false;
  pin.hidden = !pin.hidden;
  notify('pins');
  return pin.hidden;
}
export function addPlayerPin(sceneId, config) {
  const scene = getSceneById(sceneId);
  if (!scene) return null;

  const pin = {
    id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'player',
    roleTag: 'player',
    name: config.name || 'Personagem',
    x: config.x ?? scene.width / 2,
    y: config.y ?? scene.height / 2,
    color: config.color || '#2563eb',
    sizeKey: config.sizeKey || 'medium',
    description: config.description || '',
    gmNotes: config.gmNotes || '',
    iconId: config.iconId || 'star',
    dialogueImageId: config.dialogueImageId || null,
    sprites: {
      front: config.sprites?.front || null,
      back: config.sprites?.back || null,
      left: config.sprites?.left || null,
      right: config.sprites?.right || null
    },
    facing: 'front',
    hp: Number(config.hp ?? 20),
    maxHp: Math.max(1, Number(config.maxHp ?? 20)),
    ac: Number(config.ac ?? 14),
    macros: Array.isArray(config.macros) ? config.macros : [],
    sheet: config.sheet || null,
    bag: config.bag || { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] },
    journal: Array.isArray(config.journal) ? config.journal : [],
    spells: Array.isArray(config.spells) ? [...config.spells] : [],
    spellbook: config.spellbook || null,
    accessPin: String(config.accessPin || '').trim(),
    hidden: false
  };

  if (!Array.isArray(scene.pins)) scene.pins = [];
  scene.pins.push(pin);
  notify('pins');
  return pin;
}
export function setActivePlayerPin(pinId) {
  state.activePlayerPinId = pinId || null;
  notify('selection');
}
export function isPlayerCharacterPin(pin) {
  return Boolean(pin && (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player')));
}

export function isOwnPlayerPin(pin) {
  if (!isPlayerCharacterPin(pin)) return false;
  if (state.role === 'gm') return true;
  return Boolean(state.activePlayerPinId && pin.id === state.activePlayerPinId);
}
export function addCustomCatalogItem(item) {
  if (!Array.isArray(state.customCatalog)) state.customCatalog = [];
  state.customCatalog.unshift(item);
  notify('catalog');
  return item;
}

export function removeCustomCatalogItem(itemId) {
  if (!Array.isArray(state.customCatalog)) return;
  state.customCatalog = state.customCatalog.filter((it) => it.id !== itemId);
  notify('catalog');
}

export function addCustomSpell(spell) {
  if (!Array.isArray(state.customSpells)) state.customSpells = [];
  state.customSpells.unshift(spell);
  notify('spells');
  return spell;
}

export function removeCustomSpell(spellId) {
  if (!Array.isArray(state.customSpells)) return;
  state.customSpells = state.customSpells.filter((sp) => sp.id !== spellId);
  notify('spells');
}
export function setCatalogItemImage(itemId, mediaId) {
  if (!itemId) return;
  if (!state.catalogImages || typeof state.catalogImages !== 'object') {
    state.catalogImages = {};
  }
  if (mediaId) {
    state.catalogImages[itemId] = mediaId;
  } else {
    delete state.catalogImages[itemId];
  }
  if (Array.isArray(state.customCatalog)) {
    const custom = state.customCatalog.find((it) => it.id === itemId);
    if (custom) custom.imageId = mediaId || null;
  }
  notify('catalog');
}
export function getCurrentTargetKey() {
  if (state.role === 'gm') return 'gm';
  if (state.activePlayerPinId) return state.activePlayerPinId;
  const nick = (localStorage.getItem('vtt_net_nick') || 'player').trim().toLowerCase();
  return 'player_' + nick;
}

export function getCombatTarget(sourceKey = null) {
  const key = sourceKey || getCurrentTargetKey();
  const entry = state.targets?.[key];
  if (!entry) return null;
  const scene = getSceneById(entry.sceneId);
  const pin = scene?.pins?.find((p) => p.id === entry.targetPinId);
  if (!pin) return null;
  return { ...entry, pin };
}

export function getTargetsOnPin(sceneId, pinId) {
  if (!state.targets || typeof state.targets !== 'object') return [];
  return Object.entries(state.targets)
    .filter(([, t]) => t && t.sceneId === sceneId && t.targetPinId === pinId)
    .map(([sourceKey, t]) => ({ sourceKey, ...t }));
}

export function toggleCombatTarget(sceneId, targetPinId, meta = {}) {
  if (!state.targets || typeof state.targets !== 'object') state.targets = {};
  const key = meta.sourceKey || getCurrentTargetKey();
  const current = state.targets[key];

  if (current && current.sceneId === sceneId && current.targetPinId === targetPinId) {
    delete state.targets[key];
    notify('target');
    window.dispatchEvent(new CustomEvent('vtt:target-changed', { detail: { sourceKey: key, target: null } }));
    return null;
  }

  const next = {
    sceneId,
    targetPinId,
    color: meta.color || (state.role === 'gm' ? '#ef4444' : '#38bdf8'),
    label: meta.label || (state.role === 'gm' ? 'Mestre' : 'Jogador')
  };
  state.targets[key] = next;
  notify('target');
  window.dispatchEvent(new CustomEvent('vtt:target-changed', { detail: { sourceKey: key, target: next } }));
  return next;
}

/**
 * Aplica dano seguindo D&D 5e (PHB p. 198): consome HP Temporário primeiro, depois HP Atual.
 */
export function applyDamageToPin(sceneId, pinId, rawDamage) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return null;

  const dmg = Math.max(0, Math.floor(Number(rawDamage) || 0));
  const curTemp = Math.max(0, Number(pin.sheet?.tempHp) || 0);
  const absorbed = Math.min(curTemp, dmg);
  const hpLoss = dmg - absorbed;

  if (pin.sheet && absorbed > 0) {
    pin.sheet.tempHp = curTemp - absorbed;
  }
  const curHp = Math.max(0, Number(pin.hp) || 0);
  pin.hp = Math.max(0, curHp - hpLoss);

  notify('pins');
    return {
    applied: dmg,
    absorbed,
    hpLoss,
    newHp: pin.hp,
    maxHp: Math.max(1, Number(pin.maxHp) || 1),
    ac: Number(pin.ac ?? 10)
  };
}

/**
 * Aplica cura, PV Temporários (D&D 5e: mantém o maior) ou aumento de PV Máximo em um pin.
 */
export function applyHealToPin(sceneId, pinId, rawAmount, { isTempHp = false, isMaxHpBoost = false } = {}) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return null;

  const amount = Math.max(0, Math.floor(Number(rawAmount) || 0));
  let maxHp = Math.max(1, Number(pin.maxHp) || 1);
  let curHp = Math.max(0, Number(pin.hp) || 0);
  let tempHp = Math.max(0, Number(pin.sheet?.tempHp) || 0);
  let gained = 0;

  if (isTempHp) {
    if (!pin.sheet) pin.sheet = {};
    const nextTemp = Math.max(tempHp, amount);
    gained = Math.max(0, nextTemp - tempHp);
    pin.sheet.tempHp = nextTemp;
    tempHp = nextTemp;
  } else if (isMaxHpBoost) {
    maxHp += amount;
    curHp += amount;
    pin.maxHp = maxHp;
    pin.hp = curHp;
    gained = amount;
  } else {
    const nextHp = Math.min(maxHp, curHp + amount);
    gained = Math.max(0, nextHp - curHp);
    pin.hp = nextHp;
    curHp = nextHp;
  }

  notify('pins');
  return {
    applied: amount,
    gained,
    newHp: curHp,
    maxHp,
    tempHp,
    ac: Number(pin.ac ?? 10)
  };
}
export function getPinTurnMovement(sceneId, pinId) {
  if (!sceneId || !pinId) return 0;
  if (getPinCombatIndex(sceneId, pinId) <= 0) return 0;
  const map = state.combat?.turnMovement;
  if (!map || typeof map !== 'object') return 0;
  const val = Number(map[pinId]);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function addPinTurnMovement(sceneId, pinId, meters) {
  if (!sceneId || !pinId) return 0;
  if (getPinCombatIndex(sceneId, pinId) <= 0) return 0;
  const add = Number(meters);
  if (!Number.isFinite(add) || add <= 0) return getPinTurnMovement(sceneId, pinId);
  if (!state.combat.turnMovement || typeof state.combat.turnMovement !== 'object') {
    state.combat.turnMovement = {};
  }
  const prev = Number(state.combat.turnMovement[pinId]) || 0;
  const next = Math.round((prev + add) * 100) / 100;
  state.combat.turnMovement[pinId] = next;
  notify('combat');
  return next;
}

export function resetPinTurnMovement(pinId = null) {
  if (!state.combat.turnMovement || typeof state.combat.turnMovement !== 'object') {
    state.combat.turnMovement = {};
  }
    if (pinId) {
    delete state.combat.turnMovement[pinId];
  } else {
    state.combat.turnMovement = {};
  }
  notify('combat');
}

// ========================================================
// CATÁLOGO DE PINS DO MESTRE (MOLDES & ÁLBUNS)
// ========================================================
function ensurePinCatalog() {
  if (!state.pinCatalog || typeof state.pinCatalog !== 'object') {
    state.pinCatalog = { albums: [], templates: [] };
  }
  if (!Array.isArray(state.pinCatalog.albums)) state.pinCatalog.albums = [];
  if (!Array.isArray(state.pinCatalog.templates)) state.pinCatalog.templates = [];
  return state.pinCatalog;
}

function deepCloneSafe(obj) {
  if (obj === null || obj === undefined) return obj;
  try {
    return typeof structuredClone === 'function'
      ? structuredClone(obj)
      : JSON.parse(JSON.stringify(obj));
  } catch {
    return JSON.parse(JSON.stringify(obj));
  }
}

export function resolvePinCatalogCategory(pin) {
  if (!pin) return 'local';
  if (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player')) return 'player';
  if (pin.type === 'npc') return 'npc';
  if (pin.type === 'item') return 'item';
  if (pin.type === 'document') return 'document';
  return 'local';
}

export function sanitizePinForCatalog(pin, forcedCategory = null) {
  const category = forcedCategory || resolvePinCatalogCategory(pin);
  const data = deepCloneSafe(pin || {});

  delete data.id;
  delete data.x;
  delete data.y;
  delete data.targetSceneId;
  delete data.isExit;
  delete data.collected;

  data.type = category;

  if (category === 'npc' || category === 'player') {
    const maxHp = Math.max(1, Number(data.maxHp ?? data.hp ?? 20));
    data.maxHp = maxHp;
    data.hp = maxHp;
    data.facing = 'front';
    if (!data.sprites || typeof data.sprites !== 'object') {
      data.sprites = { front: null, back: null, left: null, right: null };
    }
    if (category === 'player') {
      data.roleTag = 'player';
      data.accessPin = '';
      data.hidden = false;
    }
    } else if (category === 'item') {
    delete data.isDropped;
    data.items = Array.isArray(data.items)
      ? data.items.map((it) => ({ ...it, equipped: false, lit: false }))
      : [];
    data.coins = {
      cp: Math.max(0, Number(data.coins?.cp) || 0),
      sp: Math.max(0, Number(data.coins?.sp) || 0),
      ep: Math.max(0, Number(data.coins?.ep) || 0),
      gp: Math.max(0, Number(data.coins?.gp) || 0),
      pp: Math.max(0, Number(data.coins?.pp) || 0)
    };
    data.removeWhenEmpty = data.removeWhenEmpty !== false;
  } else if (category === 'document') {
    data.collected = false;
  }

  return { category, data };
}

export function getPinCatalog() {
  return ensurePinCatalog();
}

export function addPinCatalogAlbum(name, color = '#d4a64f') {
  const cat = ensurePinCatalog();
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;

  const album = {
    id: `alb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    color: color || '#d4a64f'
  };
  cat.albums.push(album);
  notify('pinCatalog');
  return album;
}

export function updatePinCatalogAlbum(albumId, patch = {}) {
  const cat = ensurePinCatalog();
  const album = cat.albums.find((a) => a.id === albumId);
  if (!album) return null;
  if (typeof patch.name === 'string' && patch.name.trim()) {
    album.name = patch.name.trim();
  }
  if (typeof patch.color === 'string' && patch.color.trim()) {
    album.color = patch.color.trim();
  }
  notify('pinCatalog');
  return album;
}

export function removePinCatalogAlbum(albumId) {
  const cat = ensurePinCatalog();
  const prevLen = cat.albums.length;
  cat.albums = cat.albums.filter((a) => a.id !== albumId);
  if (cat.albums.length === prevLen) return false;

  // Regra de segurança: excluir um álbum nunca apaga os pins — move para "Sem Álbum"
  cat.templates.forEach((tpl) => {
    if (tpl.albumId === albumId) tpl.albumId = null;
  });
  notify('pinCatalog');
  return true;
}

export function addPinCatalogTemplate({ pin, category = null, albumId = null }) {
  const cat = ensurePinCatalog();
  const sanitized = sanitizePinForCatalog(pin, category);
  const validAlbumId =
    albumId && cat.albums.some((a) => a.id === albumId) ? albumId : null;

  const template = {
    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    albumId: validAlbumId,
    category: sanitized.category,
    name: String(sanitized.data.name || 'Pin sem nome').trim(),
    createdAt: Date.now(),
    data: sanitized.data
  };

  cat.templates.unshift(template);
  notify('pinCatalog');
  return template;
}

export function updatePinCatalogTemplate(templateId, patch = {}) {
  const cat = ensurePinCatalog();
  const tpl = cat.templates.find((t) => t.id === templateId);
  if (!tpl) return null;

  if (patch.pin) {
    const sanitized = sanitizePinForCatalog(patch.pin, patch.category || tpl.category);
    tpl.category = sanitized.category;
    tpl.data = sanitized.data;
    tpl.name = String(sanitized.data.name || tpl.name || 'Pin sem nome').trim();
  }
  if (typeof patch.name === 'string' && patch.name.trim()) {
    tpl.name = patch.name.trim();
    if (tpl.data) tpl.data.name = tpl.name;
  }
  if (patch.albumId !== undefined) {
    tpl.albumId =
      patch.albumId && cat.albums.some((a) => a.id === patch.albumId)
        ? patch.albumId
        : null;
  }

  notify('pinCatalog');
  return tpl;
}

export function removePinCatalogTemplate(templateId) {
  const cat = ensurePinCatalog();
  const prevLen = cat.templates.length;
  cat.templates = cat.templates.filter((t) => t.id !== templateId);
  if (cat.templates.length === prevLen) return false;
  notify('pinCatalog');
  return true;
}

export function spawnPinFromCatalogTemplate(sceneId, templateId, position = null) {
  const cat = ensurePinCatalog();
  const tpl = cat.templates.find((t) => t.id === templateId);
  const scene = getSceneById(sceneId);
  if (!tpl || !scene) return null;

  const cloned = deepCloneSafe(tpl.data || {});
  const x = position?.x ?? scene.width / 2;
  const y = position?.y ?? scene.height / 2;
  const cfg = { ...cloned, x, y };

  let createdPin = null;

    if (tpl.category === 'player') {
    createdPin = addPlayerPin(sceneId, cfg);
    if (createdPin) {
      if (cloned.equipment) createdPin.equipment = deepCloneSafe(cloned.equipment);
      if (Array.isArray(cloned.spells)) createdPin.spells = deepCloneSafe(cloned.spells);
      if (cloned.spellbook) createdPin.spellbook = deepCloneSafe(cloned.spellbook);
      if (cloned.damageAffinities) {
        createdPin.damageAffinities = deepCloneSafe(cloned.damageAffinities);
      }
      notify('pins');
    }
    } else if (tpl.category === 'item') {
    if (Array.isArray(cfg.items)) {
      cfg.items = cfg.items.map((it, idx) => ({
        ...it,
        id: `item_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        equipped: false,
        lit: false
      }));
    }
    createdPin = addItemPin(sceneId, cfg);
  } else if (tpl.category === 'document') {
    createdPin = addDocumentPin(sceneId, cfg);
    if (createdPin) {
      if (cloned.dialogueImageId) createdPin.dialogueImageId = cloned.dialogueImageId;
      if (cloned.sheet) createdPin.sheet = deepCloneSafe(cloned.sheet);
      if (cloned.bag) createdPin.bag = deepCloneSafe(cloned.bag);
      if (cloned.equipment) createdPin.equipment = deepCloneSafe(cloned.equipment);
      if (Array.isArray(cloned.spells)) createdPin.spells = deepCloneSafe(cloned.spells);
      if (cloned.spellbook) createdPin.spellbook = deepCloneSafe(cloned.spellbook);
      notify('pins');
    }
  } else if (tpl.category === 'document') {
    createdPin = addDocumentPin(sceneId, cfg);
  } else {
    const res = addLocalPin(sceneId, cfg);
    createdPin = res?.pin || null;
  }

  return createdPin;
}
