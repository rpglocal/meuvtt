/**
 * Módulo de Multiplayer Online P2P via PeerJS.
 * Topologia Estrela: Mestre (Host) autoritativo <-> Jogadores (Convidados).
 * Inclui servidores STUN redundantes, reconexão automática do Host,
 * etapas de diagnóstico em tempo real e transferência de mídia do IndexedDB.
 */

import {
  state,
  getActiveScene,
  getSceneById,
  setRole,
  hydrateProject,
  getSerializableProject,
  subscribe,
  canPinBeHidden,
  updatePin,
  addPinTurnMovement,
  resetPinTurnMovement,
  togglePinCombat,
  getPinCombatIndex,
  normalizeSceneLighting,
  updateDroppedLight,
  removeDroppedLight,
  addSpellZone,
  removeSpellZone,
  removeConcentrationZonesForCaster,
  addItemPin,
  lootFromItemPin
} from '../core/state.js';
import { getMediaRecord, saveMediaRecord } from '../core/storage.js';
import { showToast } from './ui.js';
import { getUiIcon } from './icons.js';
import { findTokensInSpellArea } from './spells.js';

const PEER_PREFIX = 'vttmod-room-';

const PEER_CONFIG = {
  debug: 1,
  pingInterval: 5000,
  config: {
    bundlePolicy: 'max-bundle',
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  }
};

const net = {
  mode: 'offline', // 'offline' | 'host' | 'guest'
  status: 'offline', // 'offline' | 'connecting' | 'online'
  statusDetail: '',
  roomCode: '',
  nickname: localStorage.getItem('vtt_net_nick') || 'Jogador',
  peer: null,
  hostConn: null,
  clients: new Map(), // peerId -> { conn, name }
  board: null,
  isApplyingRemote: false,
  hasInitialSync: false,
  pendingMedia: new Set(),
  broadcastTimer: null,
  guestSyncTimer: null,
  connectTimeout: null,
  helloRetryTimer: null,
  lastDragSentAt: 0,
  lastSyncedSceneId: null,
  lastSyncedImageId: null,
  autoSelectedPinId: null
};
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'VTT-';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function normalizeCode(raw) {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function codeToPeerId(code) {
  return `${PEER_PREFIX}${normalizeCode(code).toLowerCase()}`;
}

function buildInviteUrl(code) {
  const url = new URL(window.location.href);
  url.searchParams.set('room', normalizeCode(code));
  return url.toString();
}

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(okMsg);
  }
}

/**
 * Remove segredos do Mestre (notas secretas e pins ocultos) antes de enviar aos jogadores.
 */
function buildSanitizedProjectForPlayers() {
  const raw = JSON.parse(JSON.stringify(getSerializableProject()));
  raw.scenes = (raw.scenes || []).map((scene) => ({
    ...scene,
    spellZones: (scene.spellZones || []).filter((z) => !z.secret),
    pins: (scene.pins || [])
      .filter((pin) => !(canPinBeHidden(pin) && pin.hidden))
      .map((pin) => {
        const clean = { ...pin };
        delete clean.gmNotes;
                        if (clean.type === 'npc' && clean.roleTag !== 'player') {
          delete clean.sheet;
          delete clean.damageAffinities;
          delete clean.spells;
          delete clean.spellbook;
        }
        return clean;
            })
  }));
  if (state.combat && typeof state.combat === 'object') {
    raw.combat = JSON.parse(JSON.stringify(state.combat));
  }
  return raw;
}

function collectMediaIdsPriority(project) {
  const ids = [];
  const seen = new Set();
  const add = (id) => {
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };

  const scenes = project?.scenes || [];
  const active = scenes.find((s) => s.id === project.activeSceneId);
  const ordered = active ? [active, ...scenes.filter((s) => s.id !== active.id)] : scenes;

  for (const scene of ordered) {
    add(scene.imageId);
    for (const pin of scene.pins || []) {
      add(pin.imageId);
      add(pin.dialogueImageId);
      if (pin.sprites) {
        for (const sid of Object.values(pin.sprites)) add(sid);
      }
    }
  }
    for (const item of project?.inventory || []) {
    add(item.imageId);
  }
  if (project?.catalogImages && typeof project.catalogImages === 'object') {
    for (const mid of Object.values(project.catalogImages)) {
      add(mid);
    }
  }
  for (const item of project?.customCatalog || []) {
    add(item.imageId);
  }
    for (const scene of ordered) {
    for (const pin of scene.pins || []) {
      for (const bagItem of pin.bag?.items || []) {
        add(bagItem.imageId);
      }
    }
    for (const drop of scene.droppedLights || []) {
      add(drop.imageId);
      add(drop.itemSnapshot?.imageId);
    }
  }
  return ids;
}

function updateTopbarBadge() {
  document.body.dataset.netRole = net.mode;
  const btn = document.getElementById('btn-multiplayer');
  if (!btn) return;

  const label = btn.querySelector('.net-btn-label');
  const dot = btn.querySelector('.net-status-dot');

  btn.classList.toggle('is-online', net.status === 'online');
  btn.classList.toggle('is-connecting', net.status === 'connecting');
  if (dot) {
    dot.dataset.status = net.status;
  }

  if (label) {
    if (net.mode === 'host' && net.status === 'online') {
      label.textContent = `Sala (${net.clients.size})`;
    } else if (net.mode === 'guest' && net.status === 'online') {
      label.textContent = 'Conectado';
    } else if (net.status === 'connecting') {
      label.textContent = 'Conectando...';
    } else {
      label.textContent = 'Online';
    }
  }

    window.dispatchEvent(
    new CustomEvent('vtt:net-status', {
      detail: {
        mode: net.mode,
        status: net.status,
        statusDetail: net.statusDetail,
        roomCode: net.roomCode
      }
    })
  );

  if (document.getElementById('mp-modal-root')) {
    renderMultiplayerModalContent();
  }
}
function safeSend(conn, payload) {
  if (conn && conn.open) {
    try {
      conn.send(payload);
    } catch {
      // Ignora erro transitório de canal fechado
    }
  }
}

function broadcastFromHost(payload, excludePeerId = null) {
  for (const [peerId, client] of net.clients.entries()) {
    if (peerId === excludePeerId) continue;
    safeSend(client.conn, payload);
  }
}

function scheduleHostStateBroadcast(excludePeerId = null) {
  if (net.mode !== 'host' || net.clients.size === 0) return;
  clearTimeout(net.broadcastTimer);
  net.broadcastTimer = setTimeout(() => {
    const project = buildSanitizedProjectForPlayers();
    broadcastFromHost({ type: 'SYNC_STATE', project }, excludePeerId);
  }, 75);
}

const OFFLINE_EDITS_KEY = 'vtt_offline_player_edits_v1';
const LAST_PLAYER_PIN_KEY = 'vtt_last_player_pin_id_v1';
const PLAYER_VAULT_KEY = 'vtt_player_vault_v1';
let offlineNoticeShown = false;

function readOfflinePlayerEdits() {
  try {
    const raw = JSON.parse(localStorage.getItem(OFFLINE_EDITS_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeOfflinePlayerEdits(map) {
  try {
    const keys = Object.keys(map || {});
    if (!keys.length) localStorage.removeItem(OFFLINE_EDITS_KEY);
    else localStorage.setItem(OFFLINE_EDITS_KEY, JSON.stringify(map));
  } catch {
    // Ignora erro de quota do localStorage
  }
}

function readPlayerVaultMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYER_VAULT_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writePlayerVaultMap(map) {
  try {
    const keys = Object.keys(map || {});
    if (!keys.length) localStorage.removeItem(PLAYER_VAULT_KEY);
    else localStorage.setItem(PLAYER_VAULT_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('vtt:vault-updated'));
  } catch {
    // Ignora erro de quota do localStorage
  }
}

function getCampaignDisplayName(projectLike = null) {
  const scenes = projectLike?.scenes || state.scenes || [];
  const root = scenes.find((s) => !s.parentId) || scenes[0];
  return (root?.name || 'Campanha').trim() || 'Campanha';
}

function isPlayerPinObj(p) {
  return Boolean(p && (p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')));
}

function findPlayerPinAcrossScenes(pinId) {
  if (!pinId) return null;
  for (const sc of state.scenes || []) {
    const found = (sc.pins || []).find((p) => p.id === pinId && isPlayerPinObj(p));
    if (found) return { scene: sc, pin: found };
  }
  return null;
}

function extractPlayerSheetPayload(p) {
  return JSON.parse(JSON.stringify({
    name: p.name,
    color: p.color,
    sizeKey: p.sizeKey,
    description: p.description,
    iconId: p.iconId,
    dialogueImageId: p.dialogueImageId || null,
    sprites: p.sprites ? { ...p.sprites } : { front: null, back: null, left: null, right: null },
    hp: p.hp,
    maxHp: p.maxHp,
    ac: p.ac,
    sheet: p.sheet || null,
    bag: p.bag || null,
    equipment: p.equipment || null,
    journal: Array.isArray(p.journal) ? p.journal : [],
    macros: Array.isArray(p.macros) ? p.macros : [],
    spells: Array.isArray(p.spells) ? [...p.spells] : [],
    spellbook: p.spellbook || null,
    spellLight: p.spellLight || null,
    lightAngle: p.lightAngle ?? null,
    quickSlots: Array.isArray(p.quickSlots) ? [...p.quickSlots] : null,
    accessPin: p.accessPin || ''
  }));
}

function buildGuestSyncPin(p) {
  return {
    id: p.id,
    type: 'player',
    roleTag: 'player',
    ...extractPlayerSheetPayload(p),
    x: p.x,
    y: p.y,
    facing: p.facing || 'front'
  };
}

export function getPlayerVaultCharacters() {
  const map = readPlayerVaultMap();
  return Object.values(map)
    .filter((entry) => entry && entry.pinId && entry.pin)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function savePlayerVaultCharacter({
  pin,
  sceneId = '',
  campaignName = '',
  roomCode = '',
  pendingSync = null,
  queueOffline = false
} = {}) {
  if (!pin?.id) return null;
  const vault = readPlayerVaultMap();
  const prev = vault[pin.id] || null;
  const payload = extractPlayerSheetPayload(pin);
  const prevJson = prev?.pin ? JSON.stringify(extractPlayerSheetPayload(prev.pin)) : '';
  const nextJson = JSON.stringify(payload);
  const hasChanged = !prev || prevJson !== nextJson;

  const resolvedPending =
    pendingSync === false
      ? false
      : pendingSync === true
      ? Boolean(prev?.pendingSync || hasChanged)
      : Boolean(prev?.pendingSync);

  const entry = {
    pinId: pin.id,
    sceneId: sceneId || prev?.sceneId || state.activeSceneId || '',
    campaignName: (campaignName || prev?.campaignName || getCampaignDisplayName()).trim(),
    roomCode: normalizeCode(roomCode || prev?.roomCode || (net.mode === 'guest' ? net.roomCode : '')),
    pendingSync: resolvedPending,
    updatedAt: hasChanged || pendingSync === false ? Date.now() : prev?.updatedAt || Date.now(),
    pin: {
      id: pin.id,
      type: 'player',
      roleTag: 'player',
      ...payload
    }
  };

  vault[pin.id] = entry;
  writePlayerVaultMap(vault);

  const edits = readOfflinePlayerEdits();
  if (resolvedPending && (queueOffline || hasChanged)) {
    edits[pin.id] = {
      pinId: pin.id,
      sceneId: entry.sceneId,
      updatedAt: entry.updatedAt,
      data: payload
    };
    writeOfflinePlayerEdits(edits);
  } else if (!resolvedPending && edits[pin.id]) {
    delete edits[pin.id];
    writeOfflinePlayerEdits(edits);
  }

  return entry;
}

export function removePlayerVaultCharacter(pinId) {
  if (!pinId) return;
  const vault = readPlayerVaultMap();
  if (vault[pinId]) {
    delete vault[pinId];
    writePlayerVaultMap(vault);
  }
  const edits = readOfflinePlayerEdits();
  if (edits[pinId]) {
    delete edits[pinId];
    writeOfflinePlayerEdits(edits);
  }
}

function captureVaultCharactersFromProject(project) {
  if (!project || !Array.isArray(project.scenes)) return;
  const vault = readPlayerVaultMap();
  const campaignName = getCampaignDisplayName(project);
  const activeId = state.activePlayerPinId || localStorage.getItem(LAST_PLAYER_PIN_KEY) || null;
  let changed = false;

  for (const sc of project.scenes) {
    for (const p of sc.pins || []) {
      if (!isPlayerPinObj(p)) continue;
      if (p.id === activeId || vault[p.id]) {
        const prev = vault[p.id];
        vault[p.id] = {
          pinId: p.id,
          sceneId: sc.id,
          campaignName,
          roomCode: normalizeCode(net.roomCode || prev?.roomCode || ''),
          pendingSync: false,
          updatedAt: Date.now(),
          pin: {
            id: p.id,
            type: 'player',
            roleTag: 'player',
            ...extractPlayerSheetPayload(p)
          }
        };
        changed = true;
      }
    }
  }

  if (changed) writePlayerVaultMap(vault);
}

/**
 * Envia o sinal de atualização de um personagem do cofre direto para a campanha do Mestre.
 * Se o Mestre estiver offline, mantém salvo como pendente para sincronizar ao entrar na sala.
 */
export async function syncVaultCharacterToHost(pinId, overrideRoomCode = '') {
  const vault = readPlayerVaultMap();
  const entry = vault[pinId];
  if (!entry?.pin) return { ok: false, reason: 'missing' };

  const targetCode = normalizeCode(overrideRoomCode || entry.roomCode || '');
  const payload = extractPlayerSheetPayload(entry.pin);

  // Caso 1: Jogador já está conectado na sala do Mestre agora
  if (net.mode === 'guest' && net.status === 'online' && net.hostConn?.open) {
    const hit = findPlayerPinAcrossScenes(pinId);
    if (hit) {
      net.isApplyingRemote = true;
      try {
        Object.assign(hit.pin, JSON.parse(JSON.stringify(payload)));
        updatePin(hit.scene.id, hit.pin.id, {});
      } finally {
        net.isApplyingRemote = false;
      }
      safeSend(net.hostConn, {
        type: 'GUEST_SYNC',
        sceneId: hit.scene.id,
        playerPins: [buildGuestSyncPin(hit.pin)],
        recruits: [],
        collectedIds: []
      });
      savePlayerVaultCharacter({
        pin: hit.pin,
        sceneId: hit.scene.id,
        campaignName: getCampaignDisplayName(),
        roomCode: net.roomCode,
        pendingSync: false
      });
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
      return { ok: true, mode: 'online', roomCode: net.roomCode };
    }
  }

  // Sem código de sala salvo ainda -> fica na fila para a próxima entrada
  if (!targetCode || typeof window.Peer !== 'function') {
    savePlayerVaultCharacter({
      pin: entry.pin,
      sceneId: entry.sceneId,
      campaignName: entry.campaignName,
      roomCode: targetCode,
      pendingSync: true,
      queueOffline: true
    });
    return { ok: false, reason: 'no-room' };
  }

  // Caso 2: Conexão rápida em segundo plano para enviar a ficha ao Mestre se a sala estiver aberta
  return new Promise((resolve) => {
    let settled = false;
    let tempPeer = null;
    let tempConn = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { tempConn?.close(); } catch {}
      try { tempPeer?.destroy(); } catch {}
      if (!result.ok) {
        savePlayerVaultCharacter({
          pin: entry.pin,
          sceneId: entry.sceneId,
          campaignName: entry.campaignName,
          roomCode: targetCode,
          pendingSync: true,
          queueOffline: true
        });
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish({ ok: false, reason: 'host-offline' }), 8500);

    try {
      tempPeer = new window.Peer(undefined, PEER_CONFIG);
    } catch {
      finish({ ok: false, reason: 'host-offline' });
      return;
    }

    tempPeer.on('open', () => {
      tempConn = tempPeer.connect(codeToPeerId(targetCode), {
        reliable: true,
        metadata: { kind: 'vault-sync' }
      });

      const sendVaultPacket = () => {
        safeSend(tempConn, {
          type: 'SYNC_VAULT_CHAR',
          sceneId: entry.sceneId,
          pin: buildGuestSyncPin(entry.pin),
          senderName: net.nickname || entry.pin.name || 'Jogador'
        });
      };

      if (tempConn.open) sendVaultPacket();
      else tempConn.on('open', sendVaultPacket);

      tempConn.on('data', async (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'REQUEST_MEDIA' && Array.isArray(msg.ids)) {
          await handleMediaRequestFromGuest(tempConn, msg.ids);
          safeSend(tempConn, { type: 'SYNC_VAULT_MEDIA_DONE', pinId: entry.pinId });
        } else if (msg.type === 'SYNC_VAULT_ACK') {
          if (msg.ok) {
            savePlayerVaultCharacter({
              pin: entry.pin,
              sceneId: msg.sceneId || entry.sceneId,
              campaignName: msg.campaignName || entry.campaignName,
              roomCode: targetCode,
              pendingSync: false
            });
            finish({ ok: true, mode: 'direct', roomCode: targetCode, campaignName: msg.campaignName || entry.campaignName });
          } else {
            finish({ ok: false, reason: msg.reason || 'not-found' });
          }
        }
      });

      tempConn.on('error', () => finish({ ok: false, reason: 'host-offline' }));
      tempConn.on('close', () => {
        if (!settled) finish({ ok: false, reason: 'host-offline' });
      });
    });

    tempPeer.on('error', () => finish({ ok: false, reason: 'host-offline' }));
  });
}

function recordOfflinePlayerEdit(explicitPinId = null) {
  if (net.mode !== 'offline' || state.role !== 'player') return;
  const savedPinId = localStorage.getItem(LAST_PLAYER_PIN_KEY) || null;
  const targetId = explicitPinId || state.activePlayerPinId || state.selectedPinId || savedPinId;
  const hit = findPlayerPinAcrossScenes(targetId);
  if (!hit) return;

  localStorage.setItem(LAST_PLAYER_PIN_KEY, hit.pin.id);

  const edits = readOfflinePlayerEdits();
  const isFirstQueue = !edits[hit.pin.id];
  savePlayerVaultCharacter({
    pin: hit.pin,
    sceneId: hit.scene.id,
    campaignName: getCampaignDisplayName(),
    pendingSync: true,
    queueOffline: true
  });

  if (isFirstQueue && !offlineNoticeShown) {
    offlineNoticeShown = true;
    showToast(`Ficha de ${hit.pin.name || 'Personagem'} salva offline — será enviada ao reconectar.`);
  }
}

function mergeOfflinePlayerEditsAfterSync() {
  const edits = readOfflinePlayerEdits();
  const entries = Object.values(edits);
  if (!entries.length) return [];

  const synced = [];
  for (const entry of entries) {
    const hit = findPlayerPinAcrossScenes(entry.pinId);
    if (!hit || !entry.data) continue;

    // Aplica alterações da ficha preservando posição (x, y, facing) definida pelo Mestre
    Object.assign(hit.pin, JSON.parse(JSON.stringify(entry.data)));
    synced.push({ scene: hit.scene, pin: hit.pin });
    delete edits[entry.pinId];
  }

  if (synced.length > 0) {
    writeOfflinePlayerEdits(edits);
    offlineNoticeShown = false;
  }
  return synced;
}

function pushOfflineEditsToHost(syncedList) {
  if (net.mode !== 'guest' || !net.hostConn?.open || !syncedList.length) return;
  for (const item of syncedList) {
    safeSend(net.hostConn, {
      type: 'GUEST_SYNC',
      sceneId: item.scene.id,
      playerPins: [buildGuestSyncPin(item.pin)],
      recruits: [],
      collectedIds: []
    });
    savePlayerVaultCharacter({
      pin: item.pin,
      sceneId: item.scene.id,
      campaignName: getCampaignDisplayName(),
      roomCode: net.roomCode,
      pendingSync: false
    });
  }
  const names = syncedList.map((s) => s.pin.name || 'Personagem').join(', ');
  showToast(`Ficha offline sincronizada com o Mestre: ${names}!`);
}

function scheduleGuestSync(reason) {
  if (net.mode !== 'guest' || !net.hostConn?.open) return;
  clearTimeout(net.guestSyncTimer);
  net.guestSyncTimer = setTimeout(() => {
    const scene = getActiveScene();
    if (!scene) return;

    if (reason === 'inventory') {
      safeSend(net.hostConn, {
        type: 'GUEST_INVENTORY',
        inventory: state.inventory,
      customCatalog: state.customCatalog || [],
    catalogImages: state.catalogImages || {},
        collectedIds: (scene.pins || [])
          .filter((p) => p.type === 'document' && p.collected)
          .map((p) => p.id),
        sceneId: scene.id
      });
      return;
    }

      const playerPins = (scene.pins || [])
      .filter((p) => {
        const isPl = p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player');
        if (!isPl) return false;
        return state.activePlayerPinId ? p.id === state.activePlayerPinId : true;
      })
      .map((p) => ({
        id: p.id,
        type: 'player',
        roleTag: 'player',
        name: p.name,
        color: p.color,
        sizeKey: p.sizeKey,
        description: p.description,
        iconId: p.iconId,
        dialogueImageId: p.dialogueImageId || null,
        sprites: p.sprites ? { ...p.sprites } : { front: null, back: null, left: null, right: null },
        x: p.x,
        y: p.y,
        facing: p.facing || 'front',
        hp: p.hp,
        maxHp: p.maxHp,
        ac: p.ac,
        sheet: p.sheet,
        bag: p.bag,
        equipment: p.equipment || null,
        journal: p.journal,
        macros: p.macros,
        spells: Array.isArray(p.spells) ? [...p.spells] : [],
        spellbook: p.spellbook || null,
        spellLight: p.spellLight || null,
        quickSlots: Array.isArray(p.quickSlots) ? [...p.quickSlots] : null,
        accessPin: p.accessPin || ''
      }));

    const recruits = (scene.pins || [])
      .filter((p) => p.type === 'npc' && p.recruitable)
      .map((p) => ({ id: p.id, recruited: Boolean(p.recruited) }));

    const collectedIds = (scene.pins || [])
      .filter((p) => p.type === 'document' && p.collected)
      .map((p) => p.id);

    safeSend(net.hostConn, {
      type: 'GUEST_SYNC',
      sceneId: scene.id,
      playerPins,
      recruits,
      collectedIds
    });
  }, 90);
}

async function handleMediaRequestFromGuest(conn, mediaIds) {
  if (!Array.isArray(mediaIds)) return;
  for (const id of mediaIds) {
    if (!conn.open) break;
    try {
      const rec = await getMediaRecord(id);
      if (!rec?.blob) continue;
      const buffer = await rec.blob.arrayBuffer();
      safeSend(conn, {
        type: 'MEDIA_DATA',
        id: rec.id,
        mimeType: rec.mimeType || rec.blob.type || 'image/webp',
        width: rec.width || 0,
        height: rec.height || 0,
        buffer
      });
    } catch {
      // Segue para a próxima mídia
    }
  }
}

async function requestMissingMedia(project) {
  if (net.mode !== 'guest' || !net.hostConn?.open) return;
  const allIds = collectMediaIdsPriority(project);
  const missing = [];

  for (const id of allIds) {
    if (net.pendingMedia.has(id)) continue;
    const exists = await getMediaRecord(id);
    if (!exists?.blob) {
      net.pendingMedia.add(id);
      missing.push(id);
    }
  }

  if (missing.length > 0) {
    safeSend(net.hostConn, { type: 'REQUEST_MEDIA', ids: missing });
  }
}

async function handleIncomingMediaData(msg, relayExcludePeerId = null) {
  if (!msg?.id || !msg?.buffer) return;
  try {
    const blob = new Blob([msg.buffer], { type: msg.mimeType || 'image/webp' });
    await saveMediaRecord({
      id: msg.id,
      blob,
      mimeType: msg.mimeType || 'image/webp',
      width: msg.width || 0,
      height: msg.height || 0,
      originalSize: blob.size,
      compressedSize: blob.size
    });
    net.pendingMedia.delete(msg.id);
    window.dispatchEvent(new CustomEvent('vtt:media-arrived', { detail: { id: msg.id } }));

    const active = getActiveScene();
    if (active && active.imageId === msg.id && net.board) {
      await net.board.syncSceneImage();
      net.board.fitToScreen();
    } else if (net.board) {
      net.board.requestRender();
    }

    // Se o Mestre recebeu imagem de um Jogador, repassa aos outros Jogadores
    if (net.mode === 'host' && relayExcludePeerId) {
      broadcastFromHost(msg, relayExcludePeerId);
    }
  } catch {
    net.pendingMedia.delete(msg.id);
  }
}

function applyRemotePinMove(msg, senderPeerId = null) {
  const scene = getSceneById(msg.sceneId);
  const pin = scene?.pins?.find((p) => p.id === msg.pinId);
  if (!pin) return;

  if (net.mode === 'host' && senderPeerId) {
    const isPlayerPin = pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player');
    if (!isPlayerPin) return;
  }

  pin.x = msg.x;
  pin.y = msg.y;
  if (msg.facing) pin.facing = msg.facing;
    if (pin.type === 'player' || pin.roleTag === 'player') {
    state.lastMovedPlayerId = pin.id;
    // Mostra a barra flutuante acima do personagem no Mestre (sem roubar se o Mestre selecionou outro pin)
    if (net.mode === 'host' && (!state.selectedPinId || state.selectedPinId === net.autoSelectedPinId)) {
      state.selectedPinId = pin.id;
      net.autoSelectedPinId = pin.id;
    }
  }

  if (net.board) net.board.requestRender();

    if (net.mode === 'host' && senderPeerId) {
    broadcastFromHost(msg, senderPeerId);
  }
}

function applyRemotePinStats(msg, senderPeerId = null) {
  const scene = getSceneById(msg.sceneId);
  const pin = scene?.pins?.find((p) => p.id === msg.pinId);
  if (!pin) return;

  if (net.mode === 'host' && senderPeerId) {
    const isPlayerPin = pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player');
    const curHp = Number(pin.hp ?? 0);
    const curMax = Number(pin.maxHp ?? 1);
    const curTemp = Number(pin.sheet?.tempHp ?? 0);
    // Jogadores podem curar/dar PV Temp. a aliados NPCs, mas não reduzir vida ou alterar CA de NPCs
    const isHealingOnly =
      (msg.hp === undefined || Number(msg.hp) >= curHp) &&
      (msg.maxHp === undefined || Number(msg.maxHp) >= curMax) &&
      (msg.tempHp === undefined || Number(msg.tempHp) >= curTemp) &&
      (msg.ac === undefined || Number(msg.ac) === Number(pin.ac ?? 10));
    if (!isPlayerPin && !isHealingOnly) return;
  }

  net.isApplyingRemote = true;
  try {
    const patch = {};
    if (msg.maxHp !== undefined) patch.maxHp = Math.max(1, Number(msg.maxHp) || 1);
    if (msg.hp !== undefined) patch.hp = Math.max(0, Number(msg.hp) || 0);
    if (msg.ac !== undefined) patch.ac = Math.max(0, Number(msg.ac) || 0);
    if (msg.tempHp !== undefined) {
      if (!pin.sheet || typeof pin.sheet !== 'object') pin.sheet = {};
      pin.sheet.tempHp = Math.max(0, Number(msg.tempHp) || 0);
      patch.sheet = pin.sheet;
    }
    updatePin(scene.id, pin.id, patch);
  } finally {
    net.isApplyingRemote = false;
  }

  if (net.board) net.board.requestRender();
  window.dispatchEvent(new CustomEvent('vtt:remote-sync'));

  if (net.mode === 'host' && senderPeerId) {
    broadcastFromHost(msg, senderPeerId);
  }
}

function handleHostIncoming(conn, msg) {
  if (!msg || typeof msg !== 'object') return;
  const senderId = conn.peer;

  if (msg.type === 'HELLO') {
    const cleanName = (msg.name || 'Jogador').trim().slice(0, 28) || 'Jogador';
    const prev = net.clients.get(senderId);
    net.clients.set(senderId, { conn, name: cleanName });
    updateTopbarBadge();
    if (!prev || prev.name === 'Conectando...') {
      showToast(`${cleanName} entrou na sala.`);
    }
        safeSend(conn, { type: 'SYNC_STATE', project: buildSanitizedProjectForPlayers() });
    window.dispatchEvent(new CustomEvent('vtt:audio-host-sync-request', { detail: { peerId: senderId } }));
    return;
  }

  if (msg.type === 'AUDIO_REQUEST' && msg.trackId) {
    window.dispatchEvent(
      new CustomEvent('vtt:audio-host-send-track', {
        detail: { peerId: senderId, trackId: msg.trackId }
      })
    );
    return;
  }

  if (msg.type === 'REQUEST_MEDIA') {
    handleMediaRequestFromGuest(conn, msg.ids);
    return;
  }

  if (msg.type === 'MEDIA_DATA') {
    handleIncomingMediaData(msg, senderId);
    return;
  }

    if (msg.type === 'PIN_MOVE') {
    applyRemotePinMove(msg, senderId);
    return;
  }

    if (msg.type === 'PIN_STATS') {
    applyRemotePinStats(msg, senderId);
    return;
  }

      if (msg.type === 'MOVEMENT_TRAIL' && msg.sceneId && msg.pinId) {
    const sc = getSceneById(msg.sceneId);
    const pin = sc?.pins?.find((p) => p.id === msg.pinId);
    const isPlayerPin = pin && (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player'));
    if (isPlayerPin) {
      window.dispatchEvent(new CustomEvent('vtt:remote-movement-trail', { detail: msg }));
      broadcastFromHost(msg, senderId);
    }
    return;
  }

  if (msg.type === 'PIN_SELECT' && msg.sceneId) {
    if (msg.pinId) {
      const sc = getSceneById(msg.sceneId);
      const pin = sc?.pins?.find((p) => p.id === msg.pinId);
      const isPlayerPin = pin && (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player'));
      if (isPlayerPin && (!state.selectedPinId || state.selectedPinId === net.autoSelectedPinId)) {
        state.selectedPinId = pin.id;
        net.autoSelectedPinId = pin.id;
        window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
      }
    } else if (net.autoSelectedPinId && state.selectedPinId === net.autoSelectedPinId) {
      state.selectedPinId = null;
      net.autoSelectedPinId = null;
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    }
    return;
  }

    if (msg.type === 'GUEST_COMBAT_TOGGLE' && msg.sceneId && msg.pinId) {
    const sc = getSceneById(msg.sceneId);
    const pin = sc?.pins?.find((p) => p.id === msg.pinId);
    if (!isPlayerPinObj(pin)) return;

    const alreadyIn = getPinCombatIndex(sc.id, pin.id) > 0;
    let changed = false;

    net.isApplyingRemote = true;
    try {
      if (msg.inCombat && !alreadyIn) {
        const initVal = Number.isFinite(Number(msg.initiative)) ? Number(msg.initiative) : 10;
        const dexVal = Number.isFinite(Number(msg.dexScore))
          ? Number(msg.dexScore)
          : Number(pin?.sheet?.abilities?.dex ?? 10);
        togglePinCombat(sc.id, pin.id, initVal, dexVal);
        showToast(`${pin.name || 'Personagem'} entrou no combate (Iniciativa ${initVal})!`);
        changed = true;
      } else if (!msg.inCombat && alreadyIn) {
        togglePinCombat(sc.id, pin.id);
        showToast(`${pin.name || 'Personagem'} saiu do combate.`);
        changed = true;
      }
    } finally {
      net.isApplyingRemote = false;
    }

    if (changed) {
      window.dispatchEvent(new CustomEvent('vtt:force-save'));
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
      scheduleHostStateBroadcast();
    }
    return;
  }

  if (msg.type === 'TURN_MOVE' && msg.sceneId && msg.pinId) {
    const sc = getSceneById(msg.sceneId);
    const pin = sc?.pins?.find((p) => p.id === msg.pinId);
    const isPlayerPin = pin && (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player'));
    if (isPlayerPin) {
      addPinTurnMovement(msg.sceneId, msg.pinId, msg.meters);
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
      broadcastFromHost(msg, senderId);
    }
    return;
  }

    if (msg.type === 'GUEST_OPENING_TOGGLE' && msg.sceneId && msg.wallId) {
    const sc = getSceneById(msg.sceneId);
    if (!sc) return;
    const lighting = normalizeSceneLighting(sc.lighting);
    const wall = lighting.walls.find((w) => w.id === msg.wallId);
    // Segurança: jogador só pode abrir/fechar portas ou janelas destrancadas
    if (!wall || (wall.type !== 'door' && wall.type !== 'window') || wall.locked) return;

    net.isApplyingRemote = true;
    try {
      wall.open = Boolean(msg.open);
      sc.lighting = lighting;
    } finally {
      net.isApplyingRemote = false;
    }

    const actor = net.clients.get(senderId)?.name || 'Jogador';
    const lbl = wall.type === 'door' ? 'porta' : 'janela';
    showToast(`${actor} ${wall.open ? 'abriu' : 'fechou'} uma ${lbl}.`);
    window.dispatchEvent(new CustomEvent('vtt:force-save'));
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast(senderId);
    return;
  }

  if (msg.type === 'GUEST_DROPPED_LIGHT' && msg.sceneId && msg.action) {
    const sc = getSceneById(msg.sceneId);
    if (!sc) return;
    const actor = net.clients.get(senderId)?.name || 'Jogador';
    let changed = false;
    const checkMediaIds = new Set();

    net.isApplyingRemote = true;
    try {
      if (msg.action === 'add' && msg.drop?.id) {
        if (!Array.isArray(sc.droppedLights)) sc.droppedLights = [];
        const d = msg.drop;
        if (!sc.droppedLights.some((ex) => ex.id === d.id)) {
          const safeDrop = {
            id: String(d.id),
            x: Math.max(0, Math.min(sc.width || 4000, Number(d.x) || 0)),
            y: Math.max(0, Math.min(sc.height || 4000, Number(d.y) || 0)),
            name: String(d.name || 'Fonte de Luz').slice(0, 60),
            catalogId: d.catalogId || null,
            imageId: d.imageId || null,
            light: d.light || null,
            lit: Boolean(d.lit),
            hooded: Boolean(d.hooded),
            angle: Number.isFinite(Number(d.angle)) ? Number(d.angle) : 90,
            droppedByPinId: d.droppedByPinId || null,
            itemSnapshot: d.itemSnapshot || null
          };
          sc.droppedLights.push(safeDrop);
          if (safeDrop.imageId) checkMediaIds.add(safeDrop.imageId);
          if (safeDrop.itemSnapshot?.imageId) checkMediaIds.add(safeDrop.itemSnapshot.imageId);
          showToast(`${actor} soltou "${safeDrop.name}" no chão.`);
          changed = true;
        }
      } else if (msg.action === 'update' && msg.dropId && msg.patch) {
        const safePatch = {};
        if (msg.patch.lit !== undefined) safePatch.lit = Boolean(msg.patch.lit);
        if (msg.patch.hooded !== undefined) safePatch.hooded = Boolean(msg.patch.hooded);
        if (msg.patch.angle !== undefined && Number.isFinite(Number(msg.patch.angle))) {
          safePatch.angle = Number(msg.patch.angle) % 360;
        }
        if (Object.keys(safePatch).length > 0) {
          updateDroppedLight(sc.id, msg.dropId, safePatch);
          changed = true;
        }
      } else if (msg.action === 'remove' && msg.dropId) {
        const existing = (sc.droppedLights || []).find((d) => d.id === msg.dropId);
        if (existing) {
          removeDroppedLight(sc.id, msg.dropId);
          showToast(`${actor} pegou "${existing.name || msg.dropName || 'Fonte de Luz'}" do chão.`);
          changed = true;
        }
      }
    } finally {
      net.isApplyingRemote = false;
    }

    if (changed) {
      window.dispatchEvent(new CustomEvent('vtt:force-save'));
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
      scheduleHostStateBroadcast(senderId);
    }

    if (checkMediaIds.size > 0) {
      (async () => {
        const missing = [];
        for (const id of checkMediaIds) {
          const rec = await getMediaRecord(id);
          if (!rec?.blob) missing.push(id);
        }
        if (missing.length > 0) {
          safeSend(conn, { type: 'REQUEST_MEDIA', ids: missing });
        }
      })();
    }
    return;
  }

  if (msg.type === 'SET_TARGET' && msg.sourceKey) {
    if (!state.targets || typeof state.targets !== 'object') state.targets = {};
    if (msg.target) state.targets[msg.sourceKey] = msg.target;
    else delete state.targets[msg.sourceKey];
    if (net.board) net.board.requestRender();
    broadcastFromHost(msg, senderId);
    return;
  }

        if (msg.type === 'GUEST_DROP_ITEM' && msg.sceneId && msg.pin?.id) {
    const sc = getSceneById(msg.sceneId);
    if (!sc) return;
    net.isApplyingRemote = true;
    try {
      addItemPin(sc.id, { ...msg.pin, hidden: false });
    } finally {
      net.isApplyingRemote = false;
    }
    showToast(`Item solto no mapa: "${msg.pin.name || 'Item'}"`);
    window.dispatchEvent(new CustomEvent('vtt:force-save'));
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast();
    if (net.board) net.board.requestRender();
    return;
  }

  if (msg.type === 'GUEST_DROP_DOC' && msg.sceneId && msg.pin?.id) {
    const sc = getSceneById(msg.sceneId);
    if (!sc) return;
    net.isApplyingRemote = true;
    try {
      const existing = (sc.pins || []).find((p) => p.id === msg.pin.id && p.type === 'document');
      if (existing) {
        updatePin(sc.id, existing.id, {
          x: msg.pin.x,
          y: msg.pin.y,
          collected: false,
          hidden: false,
          hideAfterCollect: true
        });
      } else {
        if (!Array.isArray(sc.pins)) sc.pins = [];
        sc.pins.push({
          ...msg.pin,
          type: 'document',
          collected: false,
          hidden: false,
          hideAfterCollect: true
        });
        updatePin(sc.id, msg.pin.id, {});
      }
    } finally {
      net.isApplyingRemote = false;
    }
    showToast(`Documento solto no mapa: "${msg.pin.name || 'Documento'}"`);
    window.dispatchEvent(new CustomEvent('vtt:force-save'));
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast();
    if (net.board) net.board.requestRender();
    return;
  }

  if (msg.type === 'GUEST_LOOT_ITEM' && msg.sceneId && msg.itemPinId && msg.receiverPinId) {
    let res;
    net.isApplyingRemote = true;
    try {
      res = lootFromItemPin(msg.sceneId, msg.itemPinId, {
        receiverPinId: msg.receiverPinId,
        itemIds: msg.itemIds ?? null,
        takeCoins: Boolean(msg.takeCoins)
      });
    } finally {
      net.isApplyingRemote = false;
    }

    safeSend(conn, {
      type: 'LOOT_RESULT',
      reqId: msg.reqId || null,
      sceneId: msg.sceneId,
      ...res
    });

    if (res.ok) {
      const summary = (res.takenItems || []).map((it) => it.name).join(', ');
      showToast(`${res.receiverName || 'Jogador'} coletou ${summary || 'moedas'} do mapa!`);
      window.dispatchEvent(
        new CustomEvent('vtt:bag-updated', { detail: { sceneId: msg.sceneId, pinId: msg.receiverPinId } })
      );
      window.dispatchEvent(new CustomEvent('vtt:force-save'));
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
      scheduleHostStateBroadcast();
      if (net.board) net.board.requestRender();
    }
    return;
  }

  if (msg.type === 'GUEST_SPELL_ZONE' && msg.sceneId && msg.action) {
    const sc = getSceneById(msg.sceneId);
    if (!sc) return;
    net.isApplyingRemote = true;
    try {
      if (msg.action === 'add' && msg.zone?.id) {
        if (msg.replaceConcentrationFor) {
          removeConcentrationZonesForCaster(sc.id, msg.replaceConcentrationFor);
        }
        addSpellZone(sc.id, { ...msg.zone, secret: false });
      } else if (msg.action === 'remove' && msg.zoneId) {
        removeSpellZone(sc.id, msg.zoneId);
      }
    } finally {
      net.isApplyingRemote = false;
    }
    window.dispatchEvent(new CustomEvent('vtt:force-save'));
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast();
    if (net.board) net.board.requestRender();
    return;
  }

  if (msg.type === 'SPELL_AOE_CAST' && msg.sceneId && msg.spec && msg.geom) {
    window.dispatchEvent(new CustomEvent('vtt:remote-spell-aoe-fx', { detail: msg }));
    broadcastFromHost({ type: 'SPELL_AOE_FX', ...msg }, senderId);

    // Anti-spoiler: verifica no Mestre se algum NPC oculto estava dentro da área lançada
    const sc = getSceneById(msg.sceneId);
    if (sc) {
      const allHits = findTokensInSpellArea(sc, msg.spec, msg.geom, msg.casterPinId || null, 'all');
      const hiddenHits = allHits.filter((p) => canPinBeHidden(p) && p.hidden);
      if (hiddenHits.length > 0) {
        const names = hiddenHits.map((p) => p.name || 'Oculto').join(', ');
        const dmgInfo = msg.damageTotal > 0 ? ` (${msg.damageTotal} ${msg.damageType || ''})` : '';
        showToast(`⚠ Oculto atingido por ${msg.spellName || 'magia'}: ${names}${dmgInfo}`);
      }
    }
    return;
  }

  if (msg.type === 'CHAT_RESOLVE' && msg.entryId) {
    window.dispatchEvent(new CustomEvent('vtt:chat-resolve-incoming', { detail: msg }));
    broadcastFromHost(msg, senderId);
    return;
  }

  if (msg.type === 'CHAT_MSG' || msg.type === 'CHAT_ROLL') {
    if (msg.entry) {
      // Mestre sempre vê (inclusive rolagens secretas do jogador); só repassa a outros jogadores se não for secreta
      window.dispatchEvent(new CustomEvent('vtt:chat-incoming', { detail: { entry: msg.entry } }));
      if (!msg.entry.secret) {
        broadcastFromHost(msg, senderId);
      }
    }
    return;
  }

  if (msg.type === 'DICE_ROLL') {
    if (msg.text) {
      showToast(msg.text);
      broadcastFromHost({ type: 'DICE_ROLL', text: msg.text }, senderId);
    }
    return;
  }

  if (msg.type === 'GUEST_INVENTORY') {
    net.isApplyingRemote = true;
    try {
      if (Array.isArray(msg.inventory)) {
        state.inventory = msg.inventory;
      }
      if (Array.isArray(msg.customCatalog)) {
        state.customCatalog = msg.customCatalog;
      }
      if (msg.catalogImages && typeof msg.catalogImages === 'object') {
        state.catalogImages = { ...(state.catalogImages || {}), ...msg.catalogImages };
      }
      const sc = getSceneById(msg.sceneId);
      if (sc && Array.isArray(msg.collectedIds)) {
        for (const pin of sc.pins || []) {
          if (pin.type === 'document' && msg.collectedIds.includes(pin.id)) {
            pin.collected = true;
          }
        }
      }
      const dummy = sc?.pins?.[0];
      if (dummy) updatePin(sc.id, dummy.id, {});
    } finally {
      net.isApplyingRemote = false;
    }
    if (net.board) net.board.requestRender();
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast(senderId);
    return;
  }

      if (msg.type === 'SYNC_VAULT_MEDIA_DONE' && msg.pinId) {
    safeSend(conn, {
      type: 'SYNC_VAULT_ACK',
      ok: true,
      pinId: msg.pinId,
      campaignName: getCampaignDisplayName()
    });
    return;
  }

  if (msg.type === 'SYNC_VAULT_CHAR' && msg.pin?.id) {
    const pData = msg.pin;
    const hit = findPlayerPinAcrossScenes(pData.id);
    if (!hit) {
      safeSend(conn, { type: 'SYNC_VAULT_ACK', ok: false, reason: 'not-found' });
      return;
    }

    const { scene: sc, pin: target } = hit;
    const checkMediaIds = new Set();

    net.isApplyingRemote = true;
    try {
      if (pData.name !== undefined) target.name = pData.name;
      if (pData.color !== undefined) target.color = pData.color;
      if (pData.sizeKey !== undefined) target.sizeKey = pData.sizeKey;
      if (pData.description !== undefined) target.description = pData.description;
      if (pData.iconId !== undefined) target.iconId = pData.iconId;
      if (pData.dialogueImageId !== undefined) target.dialogueImageId = pData.dialogueImageId;
      if (pData.sprites) target.sprites = pData.sprites;
      if (pData.hp !== undefined) target.hp = pData.hp;
      if (pData.maxHp !== undefined) target.maxHp = pData.maxHp;
      if (pData.ac !== undefined) target.ac = pData.ac;
      if (pData.sheet) target.sheet = pData.sheet;
      if (pData.bag) target.bag = pData.bag;
      if (pData.equipment !== undefined) target.equipment = pData.equipment;
      if (pData.journal) target.journal = pData.journal;
      if (pData.macros) target.macros = pData.macros;
      if (Array.isArray(pData.spells)) target.spells = [...pData.spells];
      if (pData.spellbook !== undefined) target.spellbook = pData.spellbook;
      if (pData.spellLight !== undefined) target.spellLight = pData.spellLight;
      if (pData.lightAngle !== undefined) target.lightAngle = pData.lightAngle;
      if (pData.quickSlots !== undefined) target.quickSlots = pData.quickSlots;
      if (pData.accessPin !== undefined) target.accessPin = String(pData.accessPin || '').trim();
      updatePin(sc.id, target.id, {});
    } finally {
      net.isApplyingRemote = false;
    }

    if (target.dialogueImageId) checkMediaIds.add(target.dialogueImageId);
    if (target.sprites) {
      Object.values(target.sprites).forEach((sid) => sid && checkMediaIds.add(sid));
    }
    for (const bagItem of target.bag?.items || []) {
      if (bagItem?.imageId) checkMediaIds.add(bagItem.imageId);
    }

    showToast(`Ficha de "${target.name || 'Personagem'}" sincronizada pela Dashboard!`);
    window.dispatchEvent(new CustomEvent('vtt:spells-updated', { detail: { sceneId: sc.id, pinId: target.id } }));
    window.dispatchEvent(new CustomEvent('vtt:force-save'));
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast(senderId);

    (async () => {
      const missing = [];
      for (const id of checkMediaIds) {
        const rec = await getMediaRecord(id);
        if (!rec?.blob) missing.push(id);
      }
      if (missing.length > 0) {
        safeSend(conn, { type: 'REQUEST_MEDIA', ids: missing });
      } else {
        safeSend(conn, {
          type: 'SYNC_VAULT_ACK',
          ok: true,
          pinId: target.id,
          sceneId: sc.id,
          campaignName: getCampaignDisplayName()
        });
      }
    })();
    return;
  }

  if (msg.type === 'GUEST_SYNC') {
    const sc = getSceneById(msg.sceneId);
    if (!sc) return;
    if (!Array.isArray(sc.pins)) sc.pins = [];

    const checkMediaIds = new Set();
    net.isApplyingRemote = true;
    try {
      for (const pData of msg.playerPins || []) {
        let target = sc.pins.find(
          (p) => p.id === pData.id && (p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player'))
        );
        if (!target) {
          // Jogador criou um personagem novo na sala
          target = {
            id: pData.id,
            type: 'player',
            roleTag: 'player',
            name: pData.name || 'Personagem',
            color: pData.color || '#2563eb',
            sizeKey: pData.sizeKey || 'medium',
            description: pData.description || '',
            gmNotes: '',
            iconId: pData.iconId || 'star',
            dialogueImageId: pData.dialogueImageId || null,
            sprites: pData.sprites || { front: null, back: null, left: null, right: null },
            x: pData.x ?? sc.width / 2,
            y: pData.y ?? sc.height / 2,
            facing: pData.facing || 'front',
            hp: Number(pData.hp ?? 20),
            maxHp: Math.max(1, Number(pData.maxHp ?? 20)),
            ac: Number(pData.ac ?? 12),
            sheet: pData.sheet || null,
            bag: pData.bag || { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] },
            equipment: pData.equipment || null,
            journal: Array.isArray(pData.journal) ? pData.journal : [],
            macros: Array.isArray(pData.macros) ? pData.macros : [],
            spells: Array.isArray(pData.spells) ? [...pData.spells] : [],
            spellbook: pData.spellbook || null,
            spellLight: pData.spellLight || null,
            lightAngle: pData.lightAngle ?? null,
            quickSlots: Array.isArray(pData.quickSlots) ? [...pData.quickSlots] : null,
            accessPin: String(pData.accessPin || '').trim(),
            hidden: false
          };
          sc.pins.push(target);
          showToast(`${target.name} entrou no mapa!`);
        } else {
          if (pData.name !== undefined) target.name = pData.name;
          if (pData.color !== undefined) target.color = pData.color;
          if (pData.sizeKey !== undefined) target.sizeKey = pData.sizeKey;
          if (pData.description !== undefined) target.description = pData.description;
          if (pData.iconId !== undefined) target.iconId = pData.iconId;
          if (pData.dialogueImageId !== undefined) target.dialogueImageId = pData.dialogueImageId;
          if (pData.sprites) target.sprites = pData.sprites;
          target.x = pData.x;
          target.y = pData.y;
          if (pData.facing) target.facing = pData.facing;
          target.hp = pData.hp;
          target.maxHp = pData.maxHp;
          target.ac = pData.ac;
          if (pData.sheet) target.sheet = pData.sheet;
          if (pData.bag) target.bag = pData.bag;
          if (pData.equipment) target.equipment = pData.equipment;
          if (pData.journal) target.journal = pData.journal;
          if (pData.macros) target.macros = pData.macros;
          if (Array.isArray(pData.spells)) target.spells = [...pData.spells];
          if (pData.spellbook !== undefined) target.spellbook = pData.spellbook;
          if (pData.spellLight !== undefined) target.spellLight = pData.spellLight;
          if (pData.lightAngle !== undefined) target.lightAngle = pData.lightAngle;
          if (pData.quickSlots !== undefined) target.quickSlots = pData.quickSlots;
          if (pData.accessPin !== undefined) {
            target.accessPin = String(pData.accessPin || '').trim();
          }
          window.dispatchEvent(
            new CustomEvent('vtt:spells-updated', { detail: { sceneId: sc.id, pinId: target.id } })
          );
        }

        if (target.dialogueImageId) checkMediaIds.add(target.dialogueImageId);
        if (target.sprites) {
          Object.values(target.sprites).forEach((sid) => sid && checkMediaIds.add(sid));
        }
      }
      for (const rec of msg.recruits || []) {
        const npc = (sc.pins || []).find((p) => p.id === rec.id && p.type === 'npc' && p.recruitable);
        if (npc) npc.recruited = Boolean(rec.recruited);
      }

      for (const docId of msg.collectedIds || []) {
        const doc = (sc.pins || []).find((p) => p.id === docId && p.type === 'document');
        if (doc) doc.collected = true;
      }

      const first = sc.pins?.[0];
      if (first) updatePin(sc.id, first.id, {});
    } finally {
      net.isApplyingRemote = false;
    }

    if (net.board) net.board.requestRender();
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    scheduleHostStateBroadcast(senderId);

    // Pede ao jogador os sprites/retrato novos que o Mestre ainda não tem no IndexedDB
    (async () => {
      const missing = [];
      for (const id of checkMediaIds) {
        const rec = await getMediaRecord(id);
        if (!rec?.blob) missing.push(id);
      }
      if (missing.length > 0) {
        safeSend(conn, { type: 'REQUEST_MEDIA', ids: missing });
      }
    })();
  }
}

async function handleGuestIncoming(msg) {
  if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'SYNC_STATE' && msg.project) {
    const wasFirstSync = !net.hasInitialSync;
    net.hasInitialSync = true;
    clearTimeout(net.helloRetryTimer);
    net.statusDetail = 'Sincronizado com o Mestre.';

    const prevSceneId = net.lastSyncedSceneId;
    const prevImageId = net.lastSyncedImageId;

            let syncedOffline = [];
    net.isApplyingRemote = true;
    try {
      hydrateProject(msg.project);
      if (msg.project.combat && typeof msg.project.combat === 'object') {
        if (state.combat && typeof state.combat === 'object') {
          Object.assign(state.combat, JSON.parse(JSON.stringify(msg.project.combat)));
        } else {
          state.combat = JSON.parse(JSON.stringify(msg.project.combat));
        }
      }
      if (state.role !== 'player') setRole('player');
      if (wasFirstSync) {
        syncedOffline = mergeOfflinePlayerEditsAfterSync();
      }
    } finally {
      net.isApplyingRemote = false;
    }

    // Salva automaticamente o estado sincronizado no IndexedDB do celular
    window.dispatchEvent(new CustomEvent('vtt:force-save'));

    const active = getActiveScene();
    const nextSceneId = active?.id || null;
    const nextImageId = active?.imageId || null;
    net.lastSyncedSceneId = nextSceneId;
    net.lastSyncedImageId = nextImageId;

    if (net.board) {
      if (nextSceneId !== prevSceneId || nextImageId !== prevImageId) {
        await net.board.syncSceneImage();
        if (nextSceneId !== prevSceneId) net.board.fitToScreen();
      } else {
        net.board.requestRender();
      }
    }

      if (syncedOffline.length > 0) {
      pushOfflineEditsToHost(syncedOffline);
    }
    captureVaultCharactersFromProject(msg.project);
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));

    requestMissingMedia(msg.project);
    closeMultiplayerModal();
    updateTopbarBadge();

    if (wasFirstSync) {
      window.dispatchEvent(new CustomEvent('vtt:guest-joined', { detail: { sceneId: nextSceneId } }));
    }
    return;
  }

  if (msg.type === 'REQUEST_MEDIA') {
    handleMediaRequestFromGuest(net.hostConn, msg.ids);
    return;
  }

  if (msg.type === 'MEDIA_DATA') {
    await handleIncomingMediaData(msg);
    return;
  }

    if (msg.type === 'PIN_MOVE') {
    applyRemotePinMove(msg);
    return;
  }

  if (msg.type === 'MOVEMENT_TRAIL' && msg.sceneId && msg.pinId) {
    window.dispatchEvent(new CustomEvent('vtt:remote-movement-trail', { detail: msg }));
    return;
  }

    if (msg.type === 'TURN_MOVE' && msg.sceneId && msg.pinId) {
    net.isApplyingRemote = true;
    try {
      addPinTurnMovement(msg.sceneId, msg.pinId, msg.meters);
    } finally {
      net.isApplyingRemote = false;
    }
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    return;
  }

  if (msg.type === 'TURN_MOVE_RESET' && msg.pinId) {
    net.isApplyingRemote = true;
    try {
      resetPinTurnMovement(msg.pinId);
    } finally {
      net.isApplyingRemote = false;
    }
    window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    return;
  }

  if (msg.type === 'PIN_STATS') {
    applyRemotePinStats(msg);
    return;
  }

      if (msg.type === 'SET_TARGET' && msg.sourceKey) {
    if (!state.targets || typeof state.targets !== 'object') state.targets = {};
    if (msg.target) state.targets[msg.sourceKey] = msg.target;
    else delete state.targets[msg.sourceKey];
    if (net.board) net.board.requestRender();
    return;
  }

    if (msg.type === 'LOOT_RESULT') {
    if (msg.ok && msg.sceneId && msg.receiverPinId) {
      const sc = getSceneById(msg.sceneId);
      const receiver = sc?.pins?.find((p) => p.id === msg.receiverPinId);
      const itemPin = sc?.pins?.find((p) => p.id === msg.itemPinId && p.type === 'item');
      net.isApplyingRemote = true;
      try {
        if (receiver) {
          if (!receiver.bag) receiver.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
          if (!receiver.bag.coins) receiver.bag.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
          if (!Array.isArray(receiver.bag.items)) receiver.bag.items = [];
          for (const it of msg.takenItems || []) {
            if (!receiver.bag.items.some((x) => x.id === it.id)) {
              receiver.bag.items.push(it);
            }
          }
          if (msg.takenCoins) {
            for (const k of ['cp', 'sp', 'ep', 'gp', 'pp']) {
              receiver.bag.coins[k] = (Number(receiver.bag.coins[k]) || 0) + (Number(msg.takenCoins[k]) || 0);
            }
          }
          updatePin(sc.id, receiver.id, {});
        }
        if (itemPin && msg.pinRemoved) {
          sc.pins = sc.pins.filter((p) => p.id !== itemPin.id);
        }
      } finally {
        net.isApplyingRemote = false;
      }
      window.dispatchEvent(
        new CustomEvent('vtt:bag-updated', { detail: { sceneId: msg.sceneId, pinId: msg.receiverPinId } })
      );
      window.dispatchEvent(new CustomEvent('vtt:remote-sync'));
    }
    window.dispatchEvent(new CustomEvent('vtt:item-pin-loot-response', { detail: msg }));
    return;
  }

  if (msg.type === 'SPELL_AOE_FX' && msg.sceneId && msg.spec && msg.geom) {
    window.dispatchEvent(new CustomEvent('vtt:remote-spell-aoe-fx', { detail: msg }));
    return;
  }

  if (msg.type === 'CHAT_RESOLVE' && msg.entryId) {
    window.dispatchEvent(new CustomEvent('vtt:chat-resolve-incoming', { detail: msg }));
    return;
  }

  if ((msg.type === 'CHAT_MSG' || msg.type === 'CHAT_ROLL') && msg.entry) {
    window.dispatchEvent(new CustomEvent('vtt:chat-incoming', { detail: { entry: msg.entry } }));
    return;
  }

    if (msg.type === 'AUDIO_STATE') {
    window.dispatchEvent(new CustomEvent('vtt:audio-remote-state', { detail: { audio: msg.audio || null } }));
    return;
  }

  if (msg.type === 'AUDIO_CHUNK' && msg.trackId && msg.data) {
    let slot = incomingAudioChunks.get(msg.trackId);
    if (!slot || slot.total !== msg.total) {
      slot = {
        chunks: new Array(msg.total),
        received: 0,
        total: msg.total,
        mimeType: msg.mimeType || 'audio/mpeg',
        title: msg.title || 'Música do Mestre'
      };
      incomingAudioChunks.set(msg.trackId, slot);
    }
    if (!slot.chunks[msg.index]) {
      slot.chunks[msg.index] = msg.data;
      slot.received++;
    }
    const pct = Math.round((slot.received / Math.max(1, slot.total)) * 100);
    window.dispatchEvent(
      new CustomEvent('vtt:audio-track-progress', { detail: { trackId: msg.trackId, pct } })
    );
    if (slot.received >= slot.total) {
      incomingAudioChunks.delete(msg.trackId);
      const blob = new Blob(slot.chunks, { type: slot.mimeType });
      window.dispatchEvent(
        new CustomEvent('vtt:audio-track-arrived', {
          detail: { trackId: msg.trackId, blob, title: slot.title }
        })
      );
    }
    return;
  }

  if (msg.type === 'DICE_ROLL' && msg.text) {
    showToast(msg.text);
    return;
  }

  if (msg.type === 'KICKED') {
    showToast('Você foi desconectado da sala pelo Mestre.', 'error');
    disconnectMultiplayer(true);
  }
}

export function disconnectMultiplayer(silent = false) {
  clearTimeout(net.broadcastTimer);
  clearTimeout(net.guestSyncTimer);
  clearTimeout(net.connectTimeout);
  clearTimeout(net.helloRetryTimer);

  for (const { conn } of net.clients.values()) {
    try { conn.close(); } catch {}
  }
  net.clients.clear();

  if (net.hostConn) {
    try { net.hostConn.close(); } catch {}
    net.hostConn = null;
  }

  if (net.peer) {
    try { net.peer.destroy(); } catch {}
    net.peer = null;
  }

  net.mode = 'offline';
  net.status = 'offline';
  net.statusDetail = '';
  net.roomCode = '';
  net.hasInitialSync = false;
  net.pendingMedia.clear();
  incomingAudioChunks.clear();
  net.lastSyncedSceneId = null;
  net.lastSyncedImageId = null;

  updateTopbarBadge();
  if (!silent) showToast('Desconectado do modo online.');
}

export function hostMultiplayerRoom(customCode = '') {
  if (typeof window.Peer !== 'function') {
    showToast('Biblioteca PeerJS não carregou. Recarregue a página.', 'error');
    return;
  }

  disconnectMultiplayer(true);

  const code = normalizeCode(customCode) || generateRoomCode();
  const peerId = codeToPeerId(code);

  net.mode = 'host';
  net.status = 'connecting';
  net.statusDetail = '1/2 Registrando sala no servidor PeerJS...';
  net.roomCode = code;
  setRole('gm');
  updateTopbarBadge();

  net.connectTimeout = setTimeout(() => {
    if (net.mode === 'host' && net.status === 'connecting') {
      showToast('Servidor PeerJS demorou a responder. Verifique sua internet e tente novamente.', 'error');
      disconnectMultiplayer(true);
    }
  }, 15000);

  const peer = new window.Peer(peerId, PEER_CONFIG);
  net.peer = peer;

  peer.on('open', () => {
    clearTimeout(net.connectTimeout);
    net.status = 'online';
    net.statusDetail = 'Sala aberta e aguardando jogadores.';
    updateTopbarBadge();
    showToast(`Sala ${code} aberta! Compartilhe o link com os jogadores.`);
  });

  // Mantém a sala viva caso o Wi-Fi oscile ou a aba vá para segundo plano
  peer.on('disconnected', () => {
    if (net.mode === 'host' && net.peer && !net.peer.destroyed) {
      net.statusDetail = 'Reconectando sinal da sala...';
      updateTopbarBadge();
      setTimeout(() => {
        if (net.peer && !net.peer.destroyed && net.peer.disconnected) {
          try { net.peer.reconnect(); } catch {}
        }
      }, 1500);
    }
  });

      peer.on('connection', (conn) => {
    if (conn.metadata?.kind === 'vault-sync') {
      conn.on('data', (msg) => handleHostIncoming(conn, msg));
      return;
    }

    let initialSyncSent = false;
    const sendInitialSync = () => {
      if (!conn.open || initialSyncSent) return;
      initialSyncSent = true;
      safeSend(conn, { type: 'SYNC_STATE', project: buildSanitizedProjectForPlayers() });
    };

    const onConnOpen = () => {
      if (!net.clients.has(conn.peer)) {
        net.clients.set(conn.peer, { conn, name: 'Conectando...' });
        updateTopbarBadge();
      }
      sendInitialSync();
    };

    if (conn.open) {
      onConnOpen();
    } else {
      conn.on('open', onConnOpen);
    }

    conn.on('data', (msg) => handleHostIncoming(conn, msg));

    conn.on('close', () => {
      const info = net.clients.get(conn.peer);
      net.clients.delete(conn.peer);
      updateTopbarBadge();
      if (info?.name && info.name !== 'Conectando...') {
        showToast(`${info.name} saiu da sala.`);
      }
    });

    conn.on('error', () => {
      net.clients.delete(conn.peer);
      updateTopbarBadge();
    });

    // Fallback único: só dispara se o canal abriu sem acionar onConnOpen
    setTimeout(() => {
      if (conn.open && net.mode === 'host' && !initialSyncSent) {
        sendInitialSync();
      }
    }, 1200);
  });

  peer.on('error', (err) => {
    clearTimeout(net.connectTimeout);
    if (err.type === 'unavailable-id') {
      showToast('Esse código já está em uso. Tente gerar outro.', 'error');
    } else {
      showToast(`Erro na sala P2P: ${err.type || 'conexão'}`, 'error');
    }
    disconnectMultiplayer(true);
  });
}

export function joinMultiplayerRoom(rawCode, nickname = '') {
  if (typeof window.Peer !== 'function') {
    showToast('Biblioteca PeerJS não carregou. Recarregue a página.', 'error');
    return;
  }

  const code = normalizeCode(rawCode);
  if (!code) {
    showToast('Digite o código da sala do Mestre.', 'error');
    return;
  }

  const cleanNick = (nickname || net.nickname || 'Jogador').trim().slice(0, 28) || 'Jogador';
  net.nickname = cleanNick;
  localStorage.setItem('vtt_net_nick', cleanNick);

  disconnectMultiplayer(true);

  net.mode = 'guest';
  net.status = 'connecting';
  net.statusDetail = '1/3 Conectando ao servidor PeerJS...';
  net.roomCode = code;
  net.hasInitialSync = false;
  setRole('player');
  updateTopbarBadge();

    net.connectTimeout = setTimeout(() => {
    if (net.mode === 'guest' && net.status === 'connecting') {
      const etapa = net.statusDetail || 'conexão P2P';
      showToast(
        `Tempo esgotado em: ${etapa}. Confirme se a aba do Mestre está aberta e online.`,
        'error'
      );
      disconnectMultiplayer(true);
    }
  }, 25000);

  const peer = new window.Peer(undefined, PEER_CONFIG);
  net.peer = peer;

    peer.on('open', () => {
    const startConnectAttempt = (attempt) => {
      if (net.mode !== 'guest' || net.peer !== peer) return;

      net.statusDetail =
        attempt === 1
          ? `2/3 Localizando sala ${code} e abrindo túnel P2P...`
          : `2/3 Nova tentativa de túnel P2P (${attempt}/2)...`;
      updateTopbarBadge();

      const conn = peer.connect(codeToPeerId(code), { reliable: true });
      net.hostConn = conn;

      let helloSent = false;
      let retryDone = false;
      let stallTimer = null;
      const seenRoutes = new Set();

      const isCurrent = () => net.mode === 'guest' && net.hostConn === conn;

      const sendHelloOnce = (force = false) => {
        if (!isCurrent() || !conn.open) return;
        if (helloSent && !force) return;
        helloSent = true;
        safeSend(conn, { type: 'HELLO', name: cleanNick });
      };

      const retryOnce = () => {
        if (retryDone || attempt >= 2 || !isCurrent() || net.hasInitialSync) return false;
        retryDone = true;
        clearTimeout(stallTimer);
        net.hostConn = null;
        try { conn.close(); } catch {}
        setTimeout(() => startConnectAttempt(attempt + 1), 400);
        return true;
      };

      const pc = conn.peerConnection;
      if (pc) {
        pc.addEventListener('icecandidate', (ev) => {
          const c = ev.candidate?.candidate || '';
          if (!c) return;
          if (c.includes('.local')) seenRoutes.add('mDNS');
          else if (c.includes('typ host')) seenRoutes.add('LAN');
          else if (c.includes('typ srflx')) seenRoutes.add('STUN');
        });
      }

      conn.on('iceStateChanged', (iceState) => {
        if (!isCurrent()) return;
        if (iceState === 'checking') {
          const routes = seenRoutes.size ? ` [${[...seenRoutes].join('/')}]` : '';
          net.statusDetail = `3/3 Negociando rota P2P${routes}...`;
          updateTopbarBadge();

          // Se travar em checking na 1ª tentativa (comum na mesma Wi-Fi), tenta reconectar 1 vez
          clearTimeout(stallTimer);
          if (attempt === 1) {
            stallTimer = setTimeout(() => {
              if (isCurrent() && !conn.open && !net.hasInitialSync) {
                retryOnce();
              }
            }, 8500);
          }
        } else if (iceState === 'connected' || iceState === 'completed') {
          clearTimeout(stallTimer);
          net.statusDetail = '3/3 Túnel aberto! Aguardando dados do Mestre...';
          updateTopbarBadge();
          sendHelloOnce(false);
        } else if (iceState === 'failed') {
          clearTimeout(stallTimer);
          if (retryOnce()) return;
          const routes = seenRoutes.size ? ` (${[...seenRoutes].join('/')})` : '';
          showToast(
            `Rota WebRTC bloqueada nesta Wi-Fi${routes}. Verifique se ambos estão na mesma banda (2.4G ou 5G).`,
            'error'
          );
          disconnectMultiplayer(true);
        }
      });

      const onOpen = () => {
        if (!isCurrent()) return;
        clearTimeout(stallTimer);
        clearTimeout(net.connectTimeout);
        net.status = 'online';
        net.statusDetail = '3/3 Canal aberto! Recebendo mapa do Mestre...';
        updateTopbarBadge();

        sendHelloOnce(true);

        net.helloRetryTimer = setTimeout(() => {
          if (isCurrent() && !net.hasInitialSync && conn.open) {
            net.statusDetail = '3/3 Reenviando pedido do mapa ao Mestre...';
            updateTopbarBadge();
            safeSend(conn, { type: 'HELLO', name: cleanNick });
          }
        }, 2500);

        net.connectTimeout = setTimeout(() => {
          if (isCurrent() && !net.hasInitialSync) {
            showToast(
              'Canal abriu, mas o mapa não chegou. Verifique se o Mestre está na tela do VTT e tente novamente.',
              'error'
            );
            disconnectMultiplayer(true);
          }
        }, 14000);

        showToast(`Conectado à sala ${code}!`);
      };

      if (conn.open) {
        onOpen();
      } else {
        conn.on('open', onOpen);
      }

      conn.on('data', (msg) => {
        if (!isCurrent()) return;
        handleGuestIncoming(msg);
      });

      conn.on('close', () => {
        clearTimeout(stallTimer);
        if (!isCurrent()) return;
        showToast('A conexão com o Mestre foi encerrada.', 'error');
        disconnectMultiplayer(true);
      });

      conn.on('error', () => {
        clearTimeout(stallTimer);
        if (!isCurrent()) return;
        if (retryOnce()) return;
        showToast('Não foi possível conectar ao Mestre.', 'error');
        disconnectMultiplayer(true);
      });
    };

    startConnectAttempt(1);
  });

  peer.on('error', (err) => {
    clearTimeout(net.connectTimeout);
    if (err.type === 'peer-unavailable') {
      showToast(`Sala "${code}" não encontrada. Verifique se o Mestre está com a sala aberta.`, 'error');
    } else {
      showToast(`Erro ao conectar: ${err.type || 'rede'}`, 'error');
    }
    disconnectMultiplayer(true);
  });
}

function closeMultiplayerModal() {
  const root = document.getElementById('modal-root');
  if (!root || !document.getElementById('mp-modal-root')) return;
  root.classList.add('hidden');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';
}

function renderMultiplayerModalContent(prefillCode = '') {
  const root = document.getElementById('modal-root');
  if (!root) return;

  const isConnecting = net.status === 'connecting';
  const isHostOnline = net.mode === 'host' && net.status === 'online';
  const isGuestOnline = net.mode === 'guest' && net.status === 'online';
  const inviteUrl = isHostOnline ? buildInviteUrl(net.roomCode) : '';

  root.innerHTML = `
    <div class="modal-card modal-card-wide" id="mp-modal-root">
      <div class="pin-viewer-header">
        <div class="pin-avatar doc-avatar">
          <span class="pin-avatar-svg" style="color:var(--accent-bright)">${getUiIcon('wifi', 26)}</span>
        </div>
        <div class="pin-viewer-title">
          <h3>Multiplayer Online (PeerJS)</h3>
          <div class="pin-badges">
            <span class="mini-badge ${net.status === 'online' ? 'badge-ally' : ''}">
              ${
                isHostOnline
                  ? `Host ativo • ${net.roomCode}`
                  : isGuestOnline
                    ? `Conectado • ${net.roomCode}`
                    : isConnecting
                      ? `Conectando • ${net.roomCode}`
                      : 'Offline'
              }
            </span>
          </div>
        </div>
      </div>

      <div class="modal-scroll-body">
        ${
          isConnecting
            ? `
              <div class="mp-card">
                <div class="dnd-card-title">${getUiIcon('wifi', 14)}<span>Estabelecendo Conexão</span></div>
                <p class="hint-text"><strong>${net.statusDetail || 'Conectando...'}</strong></p>
                <p class="hint-text">Mantenha a aba do Mestre aberta e ativa enquanto o jogador conecta.</p>
              </div>
            `
            : isHostOnline
              ? `
                <div class="mp-card">
                  <div class="dnd-card-title">${getUiIcon('link', 14)}<span>Convite da Mesa</span></div>
                  <div class="mp-code-row">
                    <strong class="mp-room-code">${net.roomCode}</strong>
                    <div class="modal-actions-group">
                      <button type="button" class="btn btn-secondary btn-sm" id="mp-copy-code">${getUiIcon('copy', 13)}<span>Copiar Código</span></button>
                      <button type="button" class="btn btn-primary btn-sm" id="mp-copy-link">${getUiIcon('link', 13)}<span>Copiar Link</span></button>
                    </div>
                  </div>
                  <p class="hint-text">Os jogadores entram direto em Visão Jogador. Mapas, sprites e documentos são enviados automaticamente do seu navegador.</p>
                </div>

                <div class="mp-card">
                  <div class="dnd-card-title dnd-title-spread">
                    <span>${getUiIcon('users', 14)} Jogadores Conectados (${net.clients.size})</span>
                    <button type="button" class="btn btn-secondary btn-sm" id="mp-force-sync">Forçar Sincronização</button>
                  </div>
                  <div id="mp-clients-list" class="bag-items-list"></div>
                </div>
              `
              : isGuestOnline
                ? `
                  <div class="mp-card">
                    <div class="dnd-card-title">${getUiIcon('wifi', 14)}<span>Sessão Ativa</span></div>
                    <p class="hint-text">Você está conectado à sala <strong>${net.roomCode}</strong> como <strong>${net.nickname}</strong>. ${net.statusDetail || ''}</p>
                  </div>
                `
                : `
                  <div class="dnd-columns-2">
                    <div class="mp-card">
                      <div class="dnd-card-title">${getUiIcon('wifi', 14)}<span>Criar Sala (Mestre)</span></div>
                      <p class="hint-text">Abre sua mesa atual para jogadores entrarem por código ou link direto.</p>
                      <label class="field">
                        <span>Código da Sala (opcional)</span>
                        <input class="modal-input" id="mp-host-code" type="text" placeholder="Automático (ex.: VTT-4K9P)" maxlength="12" />
                      </label>
                      <button type="button" class="btn btn-primary" id="mp-btn-host">${getUiIcon('wifi', 14)}<span>Abrir Sala Online</span></button>
                    </div>

                    <div class="mp-card">
                      <div class="dnd-card-title">${getUiIcon('users', 14)}<span>Entrar em Sala (Jogador)</span></div>
                      <p class="hint-text">Conecte-se à mesa do Mestre usando o código ou link recebido.</p>
                      <label class="field">
                        <span>Seu Nome</span>
                        <input class="modal-input" id="mp-guest-nick" type="text" placeholder="Ex.: Jogador" maxlength="28" />
                      </label>
                      <label class="field">
                        <span>Código da Sala</span>
                        <input class="modal-input" id="mp-guest-code" type="text" placeholder="Ex.: VTT-4K9P" maxlength="12" />
                      </label>
                      <button type="button" class="btn btn-primary" id="mp-btn-join">${getUiIcon('link', 14)}<span>Conectar à Mesa</span></button>
                    </div>
                  </div>
                `
        }
      </div>

      <div class="modal-actions modal-actions-spread">
        <div>
          ${
            net.mode !== 'offline'
              ? `<button type="button" class="btn btn-danger-ghost" id="mp-btn-disconnect">${getUiIcon('logOut', 14)}<span>${isConnecting ? 'Cancelar' : isHostOnline ? 'Fechar Sala' : 'Sair da Sala'}</span></button>`
              : ''
          }
        </div>
        <button type="button" class="btn btn-secondary" id="mp-btn-close">Fechar</button>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  document.getElementById('mp-btn-close').onclick = closeMultiplayerModal;

  const discBtn = document.getElementById('mp-btn-disconnect');
  if (discBtn) {
    discBtn.onclick = () => {
      disconnectMultiplayer(false);
      renderMultiplayerModalContent();
    };
  }

  if (isHostOnline) {
    document.getElementById('mp-copy-code').onclick = () => copyText(net.roomCode, 'Código copiado!');
    document.getElementById('mp-copy-link').onclick = () => copyText(inviteUrl, 'Link de convite copiado!');
    document.getElementById('mp-force-sync').onclick = () => {
      broadcastFromHost({ type: 'SYNC_STATE', project: buildSanitizedProjectForPlayers() });
      showToast('Mapa e pins reenviados aos jogadores.');
    };

    const listEl = document.getElementById('mp-clients-list');
    if (net.clients.size === 0) {
      listEl.innerHTML = `<p class="hint-text">Aguardando jogadores entrarem pelo link ou código...</p>`;
    } else {
      for (const [peerId, client] of net.clients.entries()) {
        const row = document.createElement('div');
        row.className = 'scene-item';
        row.innerHTML = `
          <span class="scene-item-name"></span>
          <button type="button" class="mini-btn" title="Remover da sala">${getUiIcon('close', 12)}</button>
        `;
        row.querySelector('.scene-item-name').textContent = client.name;
        row.querySelector('.mini-btn').onclick = () => {
          safeSend(client.conn, { type: 'KICKED' });
          setTimeout(() => {
            try { client.conn.close(); } catch {}
            net.clients.delete(peerId);
            updateTopbarBadge();
          }, 120);
        };
        listEl.appendChild(row);
      }
    }
  } else if (!isGuestOnline && !isConnecting) {
    const nickInp = document.getElementById('mp-guest-nick');
    const codeInp = document.getElementById('mp-guest-code');
    const hostCodeInp = document.getElementById('mp-host-code');

    nickInp.value = net.nickname || '';
    if (prefillCode) codeInp.value = normalizeCode(prefillCode);

    document.getElementById('mp-btn-host').onclick = () => {
      hostMultiplayerRoom(hostCodeInp.value);
    };

    document.getElementById('mp-btn-join').onclick = () => {
      joinMultiplayerRoom(codeInp.value, nickInp.value);
    };

    codeInp.onkeydown = (e) => {
      if (e.key === 'Enter') joinMultiplayerRoom(codeInp.value, nickInp.value);
    };
  }
}

export function openMultiplayerModal(prefillCode = '') {
  renderMultiplayerModalContent(prefillCode);
}

export function initMultiplayer(board) {
  if (net.board) return;
  net.board = board;
  updateTopbarBadge();

      subscribe((_st, reason) => {
    if (state.activePlayerPinId) {
      localStorage.setItem(LAST_PLAYER_PIN_KEY, state.activePlayerPinId);
    }
    if (net.isApplyingRemote) return;
    if (reason === 'selection' || reason === 'role' || reason === 'camera') return;

    if (net.status !== 'online') {
      if (net.mode === 'offline' && state.role === 'player' && reason !== 'hydrate') {
        recordOfflinePlayerEdit();
      }
      return;
    }

    if (net.mode === 'host') {
      scheduleHostStateBroadcast();
    } else if (net.mode === 'guest') {
      scheduleGuestSync(reason);
    }
  });

  window.addEventListener('vtt:pin-stats-changed', (ev) => {
    if (net.isApplyingRemote) return;
    const d = ev.detail || {};
    if (net.status !== 'online') {
      if (net.mode === 'offline' && state.role === 'player' && d.pinId) {
        recordOfflinePlayerEdit(d.pinId);
      }
      return;
    }
    if (!d.sceneId || !d.pinId) return;
    const sc = getSceneById(d.sceneId);
    const livePin = sc?.pins?.find((p) => p.id === d.pinId);
    const packet = {
      type: 'PIN_STATS',
      sceneId: d.sceneId,
      pinId: d.pinId,
      hp: d.hp,
      maxHp: d.maxHp,
      ac: d.ac,
      ...(d.tempHp !== undefined
        ? { tempHp: d.tempHp }
        : livePin?.sheet?.tempHp !== undefined
        ? { tempHp: livePin.sheet.tempHp }
        : {})
    };
    if (net.mode === 'host') {
      broadcastFromHost(packet);
    } else if (net.mode === 'guest') {
      safeSend(net.hostConn, packet);
    }
  });

  window.addEventListener('vtt:pin-drag', (ev) => {
    if (net.status !== 'online' || net.isApplyingRemote) return;
    const now = performance.now();
    if (now - net.lastDragSentAt < 45) return;
    net.lastDragSentAt = now;

    const { sceneId, pin } = ev.detail || {};
    if (!sceneId || !pin) return;

    const packet = {
      type: 'PIN_MOVE',
      sceneId,
      pinId: pin.id,
      x: pin.x,
      y: pin.y,
      facing: pin.facing || null
    };

    if (net.mode === 'host') {
      broadcastFromHost(packet);
    } else if (net.mode === 'guest') {
      safeSend(net.hostConn, packet);
    }
  });

      window.addEventListener('vtt:turn-move-added', (ev) => {
    if (net.status !== 'online') return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.pinId || !(d.meters > 0)) return;
    const packet = {
      type: 'TURN_MOVE',
      sceneId: d.sceneId,
      pinId: d.pinId,
      meters: d.meters
    };
    if (net.mode === 'guest') {
      safeSend(net.hostConn, packet);
    } else if (net.mode === 'host') {
      const sc = getSceneById(d.sceneId);
      const pin = sc?.pins?.find((p) => p.id === d.pinId);
      if (pin && !(canPinBeHidden(pin) && pin.hidden)) {
        broadcastFromHost(packet);
      }
    }
  });

    window.addEventListener('vtt:turn-move-reset', (ev) => {
    if (net.status !== 'online' || net.mode !== 'host') return;
    const d = ev.detail || {};
    if (!d.pinId) return;
    broadcastFromHost({
      type: 'TURN_MOVE_RESET',
      sceneId: d.sceneId || null,
      pinId: d.pinId
    });
  });

  window.addEventListener('vtt:combat-toggle', (ev) => {
    if (net.status !== 'online' || net.mode !== 'guest' || !net.hostConn?.open) return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.pinId) return;
    safeSend(net.hostConn, {
      type: 'GUEST_COMBAT_TOGGLE',
      sceneId: d.sceneId,
      pinId: d.pinId,
      inCombat: Boolean(d.inCombat),
      initiative: d.initiative,
      dexScore: d.dexScore
    });
  });

  window.addEventListener('vtt:target-changed', (ev) => {
    if (net.status !== 'online') return;
    const { sourceKey, target } = ev.detail || {};
    if (!sourceKey) return;
    const packet = { type: 'SET_TARGET', sourceKey, target: target || null };
    if (net.mode === 'host') {
      broadcastFromHost(packet);
    } else if (net.mode === 'guest') {
      safeSend(net.hostConn, packet);
    }
  });

        window.addEventListener('vtt:chat-resolve', (ev) => {
    if (net.status !== 'online') return;
    const d = ev.detail || {};
    if (!d.entryId) return;

    // 1. Resolução de Teste de Resistência de Magia (Sucesso/Falha + Dano)
    if (d.resolveKind === 'spellSave' && d.spellSave) {
      const packet = {
        type: 'CHAT_RESOLVE',
        entryId: d.entryId,
        resolveKind: 'spellSave',
        spellSave: d.spellSave
      };
      if (net.mode === 'host') {
        broadcastFromHost(packet);
      } else if (net.mode === 'guest') {
        safeSend(net.hostConn, packet);
      }
      return;
    }

        // 2. Resolução de Cura / PV Temporários em Alvo Mirado
    if (d.resolveKind === 'spellHeal' && d.spellHeal) {
      const packet = {
        type: 'CHAT_RESOLVE',
        entryId: d.entryId,
        resolveKind: 'spellHeal',
        spellHeal: d.spellHeal
      };
      if (net.mode === 'host') {
        broadcastFromHost(packet);
      } else if (net.mode === 'guest') {
        safeSend(net.hostConn, packet);
      }
      return;
    }

    // 2.5. Resolução de alvo individual em Magia em Área
    if (d.resolveKind === 'spellAoe' && d.targetPinId) {
      const packet = {
        type: 'CHAT_RESOLVE',
        entryId: d.entryId,
        resolveKind: 'spellAoe',
        targetPinId: d.targetPinId,
        targetPatch: d.targetPatch || {}
      };
      if (net.mode === 'host') {
        broadcastFromHost(packet);
      } else if (net.mode === 'guest') {
        safeSend(net.hostConn, packet);
      }
      return;
    }

    // 3. Resolução padrão de Ataque contra CA
    if (net.mode === 'host') {
      // Anti-spoiler para NPCs: envia aos jogadores apenas se foi aceito ou recusado
      broadcastFromHost({
        type: 'CHAT_RESOLVE',
        entryId: d.entryId,
        status: d.status
      });
    } else if (net.mode === 'guest' && d.targetIsPlayer) {
      // Jogador confirmando ou recusando dano no próprio personagem
      safeSend(net.hostConn, {
        type: 'CHAT_RESOLVE',
        entryId: d.entryId,
        status: d.status,
        appliedDamage: d.appliedDamage,
        appliedMode: d.appliedMode,
        tempAbsorbed: d.tempAbsorbed || 0,
        targetIsPlayer: true
      });
    }
  });

    window.addEventListener('vtt:chat-send', (ev) => {
    if (net.status !== 'online') return;
    const { kind, entry } = ev.detail || {};
    if (!entry) return;
    // Rolagens secretas do Mestre nunca vão para os jogadores; as do jogador vão apenas para o Mestre
    if (net.mode === 'host' && entry.secret) return;
    const packet = { type: kind === 'roll' ? 'CHAT_ROLL' : 'CHAT_MSG', entry };
    if (net.mode === 'host') {
      broadcastFromHost(packet);
    } else if (net.mode === 'guest') {
      safeSend(net.hostConn, packet);
    }
  });

  // Rastro de deslocamento em tempo real (Jogador <-> Mestre)
  window.addEventListener('vtt:movement-trail', (ev) => {
    if (net.status !== 'online') return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.pinId) return;
    const packet = { type: 'MOVEMENT_TRAIL', ...d };
    if (net.mode === 'guest') {
      safeSend(net.hostConn, packet);
    } else if (net.mode === 'host') {
      const sc = getSceneById(d.sceneId);
      const pin = sc?.pins?.find((p) => p.id === d.pinId);
      if (pin && !(canPinBeHidden(pin) && pin.hidden)) {
        broadcastFromHost(packet);
      }
    }
  });

  // Envia seleção do personagem do jogador para exibir a barra flutuante no Mestre
  let lastSentSelPinId = null;
  subscribe((_st, reason) => {
    if (reason !== 'selection' || net.mode !== 'guest' || net.status !== 'online' || net.isApplyingRemote) return;
    const sc = getActiveScene();
    if (!sc) return;
    const selPin = (sc.pins || []).find((p) => p.id === state.selectedPinId);
    const isOwn =
      selPin &&
      (selPin.type === 'player' || (selPin.type === 'npc' && selPin.roleTag === 'player')) &&
      (!state.activePlayerPinId || selPin.id === state.activePlayerPinId);
    const nextId = isOwn ? selPin.id : null;
    if (nextId === lastSentSelPinId) return;
    lastSentSelPinId = nextId;
    safeSend(net.hostConn, { type: 'PIN_SELECT', sceneId: sc.id, pinId: nextId });
  });

  window.addEventListener('vtt:dice-roll', (ev) => {
    if (net.status !== 'online') return;
    const text = ev.detail?.text;
    if (!text) return;
    if (net.mode === 'host') {
      broadcastFromHost({ type: 'DICE_ROLL', text });
    } else if (net.mode === 'guest') {
      safeSend(net.hostConn, { type: 'DICE_ROLL', text });
    }
  });
      window.addEventListener('vtt:player-pin-claimed', (ev) => {
    const { pin, sceneId } = ev.detail || {};
    if (!pin?.id) return;
    localStorage.setItem(LAST_PLAYER_PIN_KEY, pin.id);
    if (state.role !== 'gm' || net.mode === 'guest') {
      savePlayerVaultCharacter({
        pin,
        sceneId: sceneId || state.activeSceneId,
        campaignName: getCampaignDisplayName(),
        roomCode: net.mode === 'guest' ? net.roomCode : '',
        pendingSync: false
      });
    }
  });

  window.addEventListener('vtt:player-pin-saved', (ev) => {
    const savedPin = ev.detail?.pin || null;
    if (savedPin?.id && (state.role !== 'gm' || net.mode === 'guest')) {
      savePlayerVaultCharacter({
        pin: savedPin,
        sceneId: ev.detail?.sceneId || state.activeSceneId,
        campaignName: getCampaignDisplayName(),
        roomCode: net.mode === 'guest' ? net.roomCode : '',
        pendingSync: net.status !== 'online',
        queueOffline: net.status !== 'online'
      });
    }

    if (net.status !== 'online') {
      if (net.mode === 'offline' && state.role === 'player') {
        recordOfflinePlayerEdit(ev.detail?.pinId || savedPin?.id || null);
      }
      return;
    }
    if (net.mode === 'guest' && net.hostConn?.open) {
      const mediaIds = ev.detail?.mediaIds || [];
      if (mediaIds.length) handleMediaRequestFromGuest(net.hostConn, mediaIds);
      scheduleGuestSync('pins');
    } else if (net.mode === 'host') {
      scheduleHostStateBroadcast();
    }
  });
      // Sincronia de Áudio MP3 (Host -> Jogadores)
  window.addEventListener('vtt:audio-state-changed', (ev) => {
    if (net.mode !== 'host' || net.status !== 'online') return;
    const { audio, targetPeerId } = ev.detail || {};
    const packet = { type: 'AUDIO_STATE', audio: audio || null };
    if (targetPeerId) {
      const client = net.clients.get(targetPeerId);
      if (client) safeSend(client.conn, packet);
    } else {
      broadcastFromHost(packet);
    }
  });

  window.addEventListener('vtt:audio-host-track-ready', async (ev) => {
    if (net.mode !== 'host' || net.status !== 'online') return;
    const { peerId, trackId, title, mimeType, buffer } = ev.detail || {};
    const client = net.clients.get(peerId);
    if (!client?.conn?.open || !buffer) return;

    const CHUNK_SIZE = 64 * 1024;
    const total = Math.max(1, Math.ceil(buffer.byteLength / CHUNK_SIZE));
    for (let i = 0; i < total; i++) {
      if (!client.conn.open) break;
      const slice = buffer.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      safeSend(client.conn, {
        type: 'AUDIO_CHUNK',
        trackId,
        title,
        mimeType,
        index: i,
        total,
        data: slice
      });
      if ((i + 1) % 4 === 0) {
        await new Promise((r) => setTimeout(r, 12));
      }
    }
  });

  window.addEventListener('vtt:audio-request-track', (ev) => {
    if (net.mode !== 'guest' || net.status !== 'online' || !net.hostConn?.open) return;
    const trackId = ev.detail?.trackId;
    if (trackId) {
      safeSend(net.hostConn, { type: 'AUDIO_REQUEST', trackId });
    }
  });

    // Reativa o sinal do Mestre automaticamente se a aba voltou de segundo plano
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && net.mode === 'host' && net.peer && !net.peer.destroyed && net.peer.disconnected) {
      try { net.peer.reconnect(); } catch {}
    }
  });

    // Sincronia de Portas, Janelas e Luzes Soltas no Chão (Jogador -> Mestre)
  window.addEventListener('vtt:opening-toggled', (ev) => {
    if (net.mode !== 'guest' || net.status !== 'online' || !net.hostConn?.open) return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.wallId) return;
    safeSend(net.hostConn, {
      type: 'GUEST_OPENING_TOGGLE',
      sceneId: d.sceneId,
      wallId: d.wallId,
      open: Boolean(d.open)
    });
  });

  window.addEventListener('vtt:dropped-light-sync', (ev) => {
    if (net.mode !== 'guest' || net.status !== 'online' || !net.hostConn?.open) return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.action) return;
    safeSend(net.hostConn, {
      type: 'GUEST_DROPPED_LIGHT',
      action: d.action,
      sceneId: d.sceneId,
      dropId: d.dropId || null,
      dropName: d.dropName || '',
      drop: d.drop || null,
      patch: d.patch || null
    });
  });

      // Pulso visual e checagem de área de Magias em Área (Jogador <-> Mestre)
  window.addEventListener('vtt:spell-aoe-cast', (ev) => {
    if (net.status !== 'online') return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.spec || !d.geom) return;
    if (net.mode === 'guest' && net.hostConn?.open) {
      safeSend(net.hostConn, { type: 'SPELL_AOE_CAST', ...d });
    } else if (net.mode === 'host' && !d.secret) {
      broadcastFromHost({ type: 'SPELL_AOE_FX', ...d });
    }
  });

  // Drop de item da mochila no mapa (Jogador -> Mestre)
  window.addEventListener('vtt:item-pin-drop', (ev) => {
    if (net.status !== 'online' || net.mode !== 'guest' || !net.hostConn?.open) return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.pin?.id) return;
    if (Array.isArray(d.mediaIds) && d.mediaIds.length) {
      handleMediaRequestFromGuest(net.hostConn, d.mediaIds);
    }
    safeSend(net.hostConn, { type: 'GUEST_DROP_ITEM', sceneId: d.sceneId, pin: d.pin });
    scheduleGuestSync('pins');
  });

  // Drop de documento do inventário no mapa (Jogador -> Mestre)
  window.addEventListener('vtt:doc-drop', (ev) => {
    if (net.status !== 'online' || net.mode !== 'guest' || !net.hostConn?.open) return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.pin?.id) return;
    if (Array.isArray(d.mediaIds) && d.mediaIds.length) {
      handleMediaRequestFromGuest(net.hostConn, d.mediaIds);
    }
    safeSend(net.hostConn, { type: 'GUEST_DROP_DOC', sceneId: d.sceneId, pin: d.pin });
  });

  // Pedido atômico de coleta de Pin Itens (Jogador -> Mestre)
  window.addEventListener('vtt:item-pin-loot-request', (ev) => {
    const d = ev.detail || {};
    if (net.status !== 'online' || net.mode !== 'guest' || !net.hostConn?.open) {
      window.dispatchEvent(
        new CustomEvent('vtt:item-pin-loot-response', {
          detail: { reqId: d.reqId, ok: false, reason: 'offline' }
        })
      );
      return;
    }
    safeSend(net.hostConn, {
      type: 'GUEST_LOOT_ITEM',
      reqId: d.reqId,
      sceneId: d.sceneId,
      itemPinId: d.itemPinId,
      receiverPinId: d.receiverPinId,
      itemIds: d.itemIds ?? null,
      takeCoins: Boolean(d.takeCoins)
    });
  });

  // Zonas persistentes criadas ou dissipadas pelo jogador
  window.addEventListener('vtt:spell-zone-sync', (ev) => {
    if (net.status !== 'online' || net.mode !== 'guest' || !net.hostConn?.open) return;
    const d = ev.detail || {};
    if (!d.sceneId || !d.action) return;
    safeSend(net.hostConn, {
      type: 'GUEST_SPELL_ZONE',
      action: d.action,
      sceneId: d.sceneId,
      zone: d.zone || null,
      zoneId: d.zoneId || null,
      replaceConcentrationFor: d.replaceConcentrationFor || null
    });
  });

  // Convites ?room= agora são preenchidos direto na Dashboard inicial
}

const incomingAudioChunks = new Map();
// FIM DO MULTIPLAYER.JS
