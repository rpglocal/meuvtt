/**
 * Ponto de entrada do VTT Modular.
 * Conecta IndexedDB, Estado, Motor de Tabuleiro e Interface.
 */

import {
  state,
  getActiveScene,
  movePin,
  setSelectedPin,
  hydrateProject,
  subscribe,
  getSerializableProject,
  isPlayerCharacterPin,
  isOwnPlayerPin
} from './core/state.js';
import {
  initStorage,
  loadProjectState,
  saveProjectState
} from './core/storage.js';
import { BoardEngine } from './modules/board.js';
import { initUI, showToast } from './modules/ui.js';
import { openPinViewer, openPinEditor } from './modules/pins.js';
import { openNpcViewer, openNpcEditor } from './modules/npcs.js';
import { openDocumentViewer, openDocumentEditor } from './modules/documents.js';
import { openItemPinViewer, openItemPinEditor } from './modules/items.js';
import { openPlayerHub, openPlayerEditor, openPlayerJoinModal } from './modules/players.js';
import { initDashboard, openDashboard } from './modules/dashboard.js';
import { handleCatalogPlacement } from './modules/pinCatalog.js';
import { initAudioSystem } from './modules/audio.js';

let saveTimer = null;

function scheduleAutoSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveProjectState(getSerializableProject()).catch((err) => {
      console.error('Erro no auto-save:', err);
    });
  }, 250);
}

async function bootstrap() {
  const canvas = document.getElementById('board-canvas');
  const hudZoom = document.getElementById('hud-zoom');
  const hudCoords = document.getElementById('hud-cell-coords');

  let ui = null;

  const board = new BoardEngine(canvas, {
    onCameraChange: (cam) => {
      hudZoom.textContent = `${Math.round(cam.zoom * 100)}%`;
    },
    onCellHover: (cell) => {
      hudCoords.textContent = cell
        ? `Célula: Col ${cell.col}, Lin ${cell.row}`
        : 'Célula: —';
    },
    onPlacePin: (mode, worldPos) => {
      if (ui) ui.syncPlacementUI(null);
      if (handleCatalogPlacement(mode, worldPos, board)) return;
      const scene = getActiveScene();
      if (!scene) return;
      if (mode === 'player') {
        openPlayerEditor({ mode: 'create', sceneId: scene.id, position: worldPos, board });
      } else if (mode === 'npc') {
        openNpcEditor({ mode: 'create', sceneId: scene.id, position: worldPos, board });
      } else if (mode === 'item') {
        openItemPinEditor({ mode: 'create', sceneId: scene.id, position: worldPos, board });
      } else if (mode === 'document') {
        openDocumentEditor({ mode: 'create', sceneId: scene.id, position: worldPos, board });
      } else {
        openPinEditor({ mode: 'create', sceneId: scene.id, position: worldPos, board });
      }
    },
    onPinClick: (pin) => {
      const scene = getActiveScene();
      if (!scene) return;
      const openByType = () => {
        if (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player')) {
          openPlayerHub({ pin, sceneId: scene.id, board });
        } else if (pin.type === 'npc') {
          openNpcViewer({ pin, sceneId: scene.id, board });
        } else if (pin.type === 'item') {
          openItemPinViewer({ pin, sceneId: scene.id, board });
        } else if (pin.type === 'document') {
          openDocumentViewer({ pin, sceneId: scene.id, board });
        } else {
          openPinViewer({ pin, sceneId: scene.id, board });
        }
      };
      if (state.role === 'gm') {
        if (state.selectedPinId === pin.id) {
          openByType();
        } else {
          setSelectedPin(pin.id);
          board.requestRender();
        }
      } else if (isPlayerCharacterPin(pin)) {
        if (isOwnPlayerPin(pin)) {
          if (state.selectedPinId === pin.id) {
            openByType();
          } else {
            setSelectedPin(pin.id);
            board.requestRender();
          }
        } else if (!state.activePlayerPinId) {
          openPlayerJoinModal({ sceneId: scene.id, board });
        } else {
          setSelectedPin(null);
          board.requestRender();
        }
      } else {
        openByType();
      }
    },
    onPinMoved: (pin) => {
      const scene = getActiveScene();
      if (!scene) return;
      movePin(scene.id, pin.id, pin.x, pin.y);
    }
  });

  ui = initUI(board);
    subscribe((_state, reason) => {
    ui.syncUI();
    board.requestRender();
    if (reason !== 'hydrate' && reason !== 'role') {
      scheduleAutoSave();
    }
  });

  window.addEventListener('vtt:force-save', () => {
    scheduleAutoSave();
  });

  try {
    await initStorage();
    const saved = await loadProjectState();
    hydrateProject(saved);
  } catch (err) {
    console.error(err);
    hydrateProject(null);
    showToast('IndexedDB indisponível; rodando em memória.', 'error');
  }

  initAudioSystem();
  initDashboard(board);
  openDashboard({ isInitial: true });

  const bootVeil = document.getElementById('vtt-boot-veil');
  if (bootVeil) {
    requestAnimationFrame(() => {
      bootVeil.style.opacity = '0';
      setTimeout(() => bootVeil.remove(), 180);
    });
  }

  board.syncSceneImage().then(() => board.fitToScreen());
}

bootstrap();
