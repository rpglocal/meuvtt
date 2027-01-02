/**
 * Interface do usuário, painéis de calibração do grid,
 * gerenciador de cenas e modais/toasts próprios do sistema.
 */

import {
  state,
  getActiveScene,
  getSceneById,
  getSceneBreadcrumb,
  setRole,
  selectScene,
  updateActiveScene,
  updateActiveGrid,
  updatePin,
  setSelectedPin,
  canPinBeHidden,
  nextCombatTurn,
  clearCombat,
  getSerializableProject,
  hydrateProject
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import {
  saveMediaRecord,
  exportBundleJSON,
  importBundleJSON
} from '../core/storage.js';
import { GRID_LABELS } from './grid.js';
import { openPinEditor, openPinViewer } from './pins.js';
import { openNpcEditor, openNpcViewer, syncGmPinFloatBar } from './npcs.js';
import { openDocumentEditor, openDocumentViewer, openInventoryModal } from './documents.js';
import { openItemPinEditor, openItemPinViewer } from './items.js';
import { openPlayerEditor, openPlayerHub, openPlayerJoinModal, openNpcSheetPopup } from './players.js';
import { initMultiplayer, openMultiplayerModal } from './multiplayer.js';
import { initChat } from './chat.js';
import { openCatalogModal } from './catalog.js';
import { openPinCatalogModal, syncPinCatalogSidebar } from './pinCatalog.js';
import { bindLightingSidebar, syncLightingSidebar } from './lighting.js';
import { bindSpellsSidebar, syncSpellsSidebar } from './spells.js';
import { attachColorPicker, syncAllColorPickers } from './colorpicker.js';
import { getUiIcon } from './icons.js';

export function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

export function showModalPrompt({ title, message = '', defaultValue = '', confirmText = 'Salvar' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-card">
        <h3>${title}</h3>
        ${message ? `<p>${message}</p>` : ''}
        <input class="modal-input" id="modal-prompt-input" type="text" />
        <div class="modal-actions">
          <button class="btn btn-secondary" id="modal-cancel">Cancelar</button>
          <button class="btn btn-primary" id="modal-confirm">${confirmText}</button>
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');

    const input = document.getElementById('modal-prompt-input');
    input.value = defaultValue;
    input.focus();
    input.select();

    const close = (val) => {
      root.classList.add('hidden');
      root.setAttribute('aria-hidden', 'true');
      root.innerHTML = '';
      resolve(val);
    };

    document.getElementById('modal-cancel').onclick = () => close(null);
    document.getElementById('modal-confirm').onclick = () => close(input.value);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') close(input.value);
      if (e.key === 'Escape') close(null);
    };
  });
}

export function showModalConfirm({ title, message, confirmText = 'Confirmar' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-card">
        <h3>${title}</h3>
        <p>${message}</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" id="modal-cancel">Cancelar</button>
          <button class="btn btn-danger-ghost" id="modal-confirm">${confirmText}</button>
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');

    const close = (val) => {
      root.classList.add('hidden');
      root.setAttribute('aria-hidden', 'true');
      root.innerHTML = '';
      resolve(val);
    };

    document.getElementById('modal-cancel').onclick = () => close(false);
    document.getElementById('modal-confirm').onclick = () => close(true);
  });
}

export function initUI(board) {
  const sidebar = document.getElementById('sidebar');
  const playerSidebar = document.getElementById('player-sidebar');
  const pinListEl = document.getElementById('pin-list');
  const btnAddPinLocal = document.getElementById('btn-add-pin-local');
  const btnAddPinNpc = document.getElementById('btn-add-pin-npc');
  const btnAddPinDoc = document.getElementById('btn-add-pin-doc');
  const btnAddPinPlayer = document.getElementById('btn-add-pin-player');
  const btnAddPinItem = document.getElementById('btn-add-pin-item');
  const btnOpenInventory = document.getElementById('btn-open-inventory');
  const inventoryCountBadge = document.getElementById('inventory-count-badge');
  const pinPlaceHint = document.getElementById('pin-place-hint');
  const gmCombatBar = document.getElementById('gm-combat-bar');
  const btnMapBack = document.getElementById('btn-map-back');
  const breadcrumbEl = document.getElementById('map-breadcrumb');
  const inputMapName = document.getElementById('input-map-name');
  const mapMediaInfo = document.getElementById('map-media-info');

  const inputMapWidth = document.getElementById('input-map-width');
  const inputMapHeight = document.getElementById('input-map-height');
  const inputMapBg = document.getElementById('input-map-bg');

  const selectGridType = document.getElementById('select-grid-type');
  const inputGridSize = document.getElementById('input-grid-size');
  const inputGridOx = document.getElementById('input-grid-ox');
  const inputGridOy = document.getElementById('input-grid-oy');
  const inputGridColor = document.getElementById('input-grid-color');
  const inputGridOpacity = document.getElementById('input-grid-opacity');
  const checkGridHover = document.getElementById('check-grid-hover');

  const valGridSize = document.getElementById('val-grid-size');
  const valGridOx = document.getElementById('val-grid-ox');
  const valGridOy = document.getElementById('val-grid-oy');
  const valGridOpacity = document.getElementById('val-grid-opacity');
  const hudGridMode = document.getElementById('hud-grid-mode');

        // Botão recolhível lateral esquerdo (Mestre e Jogador) no padrão da barra direita
  const SIDEBAR_ICON_GM =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="3" y="4" width="18" height="16" rx="2"/>' +
      '<line x1="9" y1="4" x2="9" y2="20"/>' +
    '</svg>';
  const SIDEBAR_ICON_PLAYER =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M9 18V5l12-2v13"/>' +
      '<circle cx="6" cy="18" r="3"/>' +
      '<circle cx="18" cy="16" r="3"/>' +
    '</svg>';

  let edgeToggle = document.getElementById('btn-sidebar-edge-toggle');
  if (!edgeToggle) {
    edgeToggle = document.createElement('button');
    edgeToggle.type = 'button';
    edgeToggle.id = 'btn-sidebar-edge-toggle';
    edgeToggle.className = 'sidebar-edge-toggle glass';
    edgeToggle.innerHTML =
      '<span class="sidebar-edge-icon"></span>' +
      '<span class="sidebar-edge-arrow"></span>';
    const ws = document.querySelector('.workspace') || document.body;
    ws.appendChild(edgeToggle);
  }

  const getActiveLeftSidebar = () =>
    state.role === 'gm' ? sidebar : (playerSidebar || sidebar);

  const syncLeftEdgeToggle = () => {
    const target = getActiveLeftSidebar();
    const isCollapsed = !target || target.classList.contains('collapsed');
    const isGM = state.role === 'gm';
    edgeToggle.classList.toggle('is-collapsed', isCollapsed);
    edgeToggle.title = isCollapsed
      ? (isGM ? 'Abrir painel do Mestre' : 'Abrir menu do Jogador')
      : (isGM ? 'Recolher painel do Mestre' : 'Recolher menu do Jogador');
    const ico = edgeToggle.querySelector('.sidebar-edge-icon');
    const arr = edgeToggle.querySelector('.sidebar-edge-arrow');
    if (ico) ico.innerHTML = isGM ? SIDEBAR_ICON_GM : SIDEBAR_ICON_PLAYER;
    if (arr) arr.innerHTML = getUiIcon(isCollapsed ? 'chevronRight' : 'chevronLeft', 14);
  };

  const toggleActiveLeftSidebar = () => {
    const target = getActiveLeftSidebar();
    if (!target) return;
    target.classList.toggle('collapsed');
    syncLeftEdgeToggle();
  };

  edgeToggle.onclick = toggleActiveLeftSidebar;
  const legacyToggleBtn = document.getElementById('btn-toggle-sidebar');
  if (legacyToggleBtn) legacyToggleBtn.onclick = toggleActiveLeftSidebar;

  const sidebarObserver = new MutationObserver(syncLeftEdgeToggle);
  sidebarObserver.observe(document.body, { attributes: true, attributeFilter: ['data-role'] });
  if (sidebar) sidebarObserver.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
  if (playerSidebar) sidebarObserver.observe(playerSidebar, { attributes: true, attributeFilter: ['class'] });
  syncLeftEdgeToggle();

  // Alternância de tema: Padrão (Azul & Branco) <-> Escuro (Preto, Cinza & Dourado Escuro)
  const btnToggleTheme = document.getElementById('btn-toggle-theme');
  const applyTheme = (theme) => {
    const mode = theme === 'dark' ? 'dark' : 'light';
    document.body.dataset.theme = mode;
    localStorage.setItem('vtt_theme', mode);
    if (btnToggleTheme) {
      btnToggleTheme.textContent = mode === 'dark' ? '☀ Claro' : '☾ Escuro';
    }
  };
  applyTheme(localStorage.getItem('vtt_theme') || 'light');
  if (btnToggleTheme) {
    btnToggleTheme.onclick = () => {
      const next = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      showToast(next === 'dark' ? 'Tema Escuro (Preto & Dourado)' : 'Tema Padrão (Azul & Branco)');
    };
  }

  // Alternar Mestre / Jogador
  document.querySelectorAll('.role-btn').forEach((btn) => {
    btn.onclick = () => {
      setRole(btn.dataset.role);
      document.querySelectorAll('.role-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.role === state.role)
      );
      showToast(state.role === 'gm' ? 'Modo Mestre ativado' : 'Modo Jogador ativado');
    };
  });

  // Câmera
  document.getElementById('btn-zoom-in').onclick = () => board.zoomBy(1.2);
  document.getElementById('btn-zoom-out').onclick = () => board.zoomBy(1 / 1.2);
  document.getElementById('btn-zoom-fit').onclick = () => board.fitToScreen();

        function syncPlacementUI(mode) {
    const active = typeof mode === 'string' ? mode : null;
    pinPlaceHint.classList.toggle('hidden', !active);
    btnAddPinLocal.textContent = active === 'local' ? 'Cancelar' : '+ Pin Local';
    if (btnAddPinNpc) {
      btnAddPinNpc.textContent = active === 'npc' ? 'Cancelar' : '+ NPC / Inimigo';
    }
        if (btnAddPinDoc) {
      btnAddPinDoc.textContent = active === 'document' ? 'Cancelar' : '+ Documento';
    }
        if (btnAddPinPlayer) {
      btnAddPinPlayer.textContent = active === 'player' ? 'Cancelar' : '+ Jogador';
    }
    if (btnAddPinItem) {
      btnAddPinItem.textContent = active === 'item' ? 'Cancelar' : '+ Item';
    }
    if (active === 'local') {
      pinPlaceHint.textContent = 'Clique ou toque no mapa para posicionar o Pin Local.';
    } else if (active === 'npc') {
      pinPlaceHint.textContent = 'Clique ou toque no mapa para posicionar o Pin Personagem / Inimigo.';
    } else if (active === 'document') {
      pinPlaceHint.textContent = 'Clique ou toque no mapa para posicionar o Pin Documento.';
    } else if (active === 'player') {
      pinPlaceHint.textContent = 'Clique ou toque no mapa para posicionar o Personagem (Jogador).';
    } else if (active === 'item') {
      pinPlaceHint.textContent = 'Clique ou toque no mapa para posicionar o Pin Itens (baú/loot).';
    }
  }

  btnAddPinLocal.onclick = () => {
    const next = board.placementMode === 'local' ? null : 'local';
    board.setPlacementMode(next);
    syncPlacementUI(next);
  };

  if (btnAddPinNpc) {
    btnAddPinNpc.onclick = () => {
      const next = board.placementMode === 'npc' ? null : 'npc';
      board.setPlacementMode(next);
      syncPlacementUI(next);
    };
  }

  if (btnAddPinDoc) {
    btnAddPinDoc.onclick = () => {
      const next = board.placementMode === 'document' ? null : 'document';
      board.setPlacementMode(next);
      syncPlacementUI(next);
    };
  }

  if (btnAddPinPlayer) {
    btnAddPinPlayer.onclick = () => {
      const next = board.placementMode === 'player' ? null : 'player';
      board.setPlacementMode(next);
      syncPlacementUI(next);
    };
  }

  if (btnAddPinItem) {
    btnAddPinItem.onclick = () => {
      const next = board.placementMode === 'item' ? null : 'item';
      board.setPlacementMode(next);
      syncPlacementUI(next);
    };
  }

    if (btnOpenInventory) {
    btnOpenInventory.onclick = () => openInventoryModal({ board });
  }

    const btnMultiplayer = document.getElementById('btn-multiplayer');
  if (btnMultiplayer) {
    btnMultiplayer.onclick = () => openMultiplayerModal();
  }
    initChat();
    sidebar.querySelectorAll('[data-catalog-tab]').forEach((btn) => {
    btn.onclick = () =>
      openCatalogModal({
        board,
        initialTab: btn.dataset.catalogTab || 'weapon'
      });
  });

  const btnOpenPinCat = document.getElementById('btn-open-pin-catalog');
  if (btnOpenPinCat) {
    btnOpenPinCat.onclick = () => openPinCatalogModal({ board });
  }
  sidebar.querySelectorAll('[data-pin-cat-filter]').forEach((btn) => {
    btn.onclick = () =>
      openPinCatalogModal({
        board,
        initialCategory: btn.dataset.pinCatFilter || 'all'
      });
  });
    const btnNewPinAlbum = document.getElementById('btn-side-new-pin-album');
  if (btnNewPinAlbum) {
    btnNewPinAlbum.onclick = () => openPinCatalogModal({ board, openAlbumForm: true });
  }
  bindLightingSidebar(board);
  bindSpellsSidebar(board);
  initMultiplayer(board);

    const findOwnedPlayerPin = () => {
    if (!state.activePlayerPinId) return null;
    const isOwned = (p) =>
      p.id === state.activePlayerPinId && (p.type === 'player' || p.roleTag === 'player');
    const activeSc = getActiveScene();
    if (activeSc) {
      const localPin = (activeSc.pins || []).find(isOwned);
      if (localPin) return { pin: localPin, sceneId: activeSc.id };
    }
    for (const sc of state.scenes || []) {
      const found = (sc.pins || []).find(isOwned);
      if (found) return { pin: found, sceneId: sc.id };
    }
    return null;
  };

  const btnPlayerChar = document.getElementById('btn-player-character');
  if (btnPlayerChar) {
    btnPlayerChar.onclick = () => {
      const scene = getActiveScene();
      if (!scene) return;
      const owned = findOwnedPlayerPin();
      if (owned) {
        openPlayerHub({ pin: owned.pin, sceneId: owned.sceneId, board });
      } else {
        openPlayerJoinModal({ sceneId: scene.id, board });
      }
    };
  }

  const btnOpenJournal = document.getElementById('btn-open-journal');
  if (btnOpenJournal) {
    btnOpenJournal.onclick = () => {
      const scene = getActiveScene();
      if (!scene) return;
      const owned = findOwnedPlayerPin();
      if (owned) {
        openPlayerHub({ pin: owned.pin, sceneId: owned.sceneId, board, initialTab: 'journal' });
      } else {
        showToast('Selecione ou crie seu personagem para abrir o Diário de Campanha.');
        openPlayerJoinModal({ sceneId: scene.id, board });
      }
    };
  }

  window.addEventListener('vtt:guest-joined', (ev) => {
    const scene = getSceneById(ev.detail?.sceneId) || getActiveScene();
    if (!scene || state.role === 'gm') return;
    const alreadyOwned = (scene.pins || []).some((p) => p.id === state.activePlayerPinId);
    if (!alreadyOwned) {
      openPlayerJoinModal({ sceneId: scene.id, board });
    }
  });

    // Botão "← Voltar" para o mapa pai (exclusivo do Mestre)
  btnMapBack.onclick = async () => {
    if (state.role !== 'gm') return;
    const scene = getActiveScene();
    if (!scene?.parentId) return;
    selectScene(scene.parentId);
    await board.syncSceneImage();
    board.fitToScreen();
  };

  // Renomear mapa atual
  inputMapName.onchange = () => {
    const next = inputMapName.value.trim();
    if (next) updateActiveScene({ name: next });
  };

  // Upload de Mapa com Compressão WebP + IndexedDB
  const inputUploadMap = document.getElementById('input-upload-map');
  document.getElementById('btn-upload-map').onclick = () => inputUploadMap.click();

  inputUploadMap.onchange = async (e) => {
    const file = e.target.files?.[0];
    inputUploadMap.value = '';
    if (!file) return;

    try {
      showToast('Comprimindo mapa para WebP...');
      const media = await compressImage(file, { maxSide: 2048, quality: 0.82 });
      await saveMediaRecord(media);

      updateActiveScene({
        imageId: media.id,
        width: media.width,
        height: media.height,
        imageMeta: {
          originalSize: media.originalSize,
          compressedSize: media.compressedSize,
          width: media.width,
          height: media.height
        }
      });

      await board.syncSceneImage();
      board.fitToScreen();
      showToast(
        `Mapa salvo em WebP: ${formatBytes(media.originalSize)} → ${formatBytes(media.compressedSize)}`
      );
    } catch (err) {
      console.error(err);
      showToast('Erro ao processar a imagem do mapa.', 'error');
    }
  };

  document.getElementById('btn-clear-map').onclick = async () => {
    const scene = getActiveScene();
    if (!scene?.imageId) return;
    updateActiveScene({ imageId: null, imageMeta: null });
    await board.syncSceneImage();
    showToast('Imagem removida da cena.');
  };

  // Dimensões e Cor de fundo
  inputMapWidth.onchange = () => {
    const w = Math.max(400, Math.min(8000, Number(inputMapWidth.value) || 1600));
    updateActiveScene({ width: w });
  };

  inputMapHeight.onchange = () => {
    const h = Math.max(400, Math.min(8000, Number(inputMapHeight.value) || 1000));
    updateActiveScene({ height: h });
  };

    inputMapBg.oninput = () => updateActiveScene({ bgColor: inputMapBg.value });
  attachColorPicker(inputMapBg);
  attachColorPicker(inputGridColor);

  // Controles de Grid
  selectGridType.onchange = () => updateActiveGrid({ type: selectGridType.value });
  inputGridSize.oninput = () => updateActiveGrid({ size: Number(inputGridSize.value) });
  inputGridOx.oninput = () => updateActiveGrid({ offsetX: Number(inputGridOx.value) });
  inputGridOy.oninput = () => updateActiveGrid({ offsetY: Number(inputGridOy.value) });
  inputGridColor.oninput = () => updateActiveGrid({ color: inputGridColor.value });
  inputGridOpacity.oninput = () => updateActiveGrid({ opacity: Number(inputGridOpacity.value) });
  checkGridHover.onchange = () => updateActiveGrid({ showHover: checkGridHover.checked });

  // Botões de ajuste fino (-1 / +1)
  document.querySelectorAll('.step-btn').forEach((btn) => {
    btn.onclick = () => {
      const target = document.getElementById(btn.dataset.stepTarget);
      if (!target) return;
      const step = Number(btn.dataset.step);
      const next = Math.min(
        Number(target.max),
        Math.max(Number(target.min), Number(target.value) + step)
      );
      target.value = next;
      target.dispatchEvent(new Event('input'));
    };
  });

  // Exportar / Importar .json
  document.getElementById('btn-export-json').onclick = async () => {
    try {
      await exportBundleJSON(getSerializableProject());
      showToast('Backup .json exportado com sucesso.');
    } catch (err) {
      console.error(err);
      showToast('Falha ao exportar backup.', 'error');
    }
  };

  const inputImportJson = document.getElementById('input-import-json');
  document.getElementById('btn-import-json').onclick = () => inputImportJson.click();

  inputImportJson.onchange = async (e) => {
    const file = e.target.files?.[0];
    inputImportJson.value = '';
    if (!file) return;

    try {
      const imported = await importBundleJSON(file);
      hydrateProject(imported);
      await board.syncSceneImage();
      board.fitToScreen();
      showToast('Campanha importada e salva no IndexedDB.');
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Erro ao importar arquivo .json.', 'error');
    }
  };

    // Renderização da UI quando o estado mudar
  function syncUI() {
    const scene = getActiveScene();
    if (!scene) return;

    inputMapName.value = scene.name;
    inputMapWidth.value = scene.width;

        // Atualiza botão Voltar e trilha de navegação (trava total no Mestre)
    const isGM = state.role === 'gm';
    const trail = getSceneBreadcrumb(scene.id);
    btnMapBack.classList.toggle('hidden', !isGM || trail.length <= 1);
    breadcrumbEl.innerHTML = '';

    if (!isGM) {
      const label = document.createElement('span');
      label.className = 'crumb-btn active';
      label.style.cursor = 'default';
      label.textContent = scene.name;
      breadcrumbEl.appendChild(label);
    } else {
      trail.forEach((sc, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span');
          sep.className = 'crumb-sep';
          sep.textContent = '›';
          breadcrumbEl.appendChild(sep);
        }
        const btn = document.createElement('button');
        btn.className = `crumb-btn ${sc.id === scene.id ? 'active' : ''}`;
        btn.textContent = sc.name;
        btn.onclick = async () => {
          if (sc.id === state.activeSceneId) return;
          selectScene(sc.id);
          await board.syncSceneImage();
          board.fitToScreen();
        };
        breadcrumbEl.appendChild(btn);
      });
    }
    inputMapHeight.value = scene.height;
    inputMapBg.value = scene.bgColor || '#1b2230';

    if (scene.imageId && scene.imageMeta) {
      mapMediaInfo.textContent = `WebP salvo (${scene.imageMeta.width}×${scene.imageMeta.height} • ${formatBytes(scene.imageMeta.compressedSize)})`;
    } else if (scene.imageId) {
      mapMediaInfo.textContent = 'Imagem WebP ativa no IndexedDB.';
    } else {
      mapMediaInfo.textContent = 'Sem imagem carregada (usando fundo chapado).';
    }

    const g = scene.grid;
    selectGridType.value = g.type;
    inputGridSize.value = g.size;
    inputGridOx.value = g.offsetX;
    inputGridOy.value = g.offsetY;
    inputGridColor.value = g.color;
    inputGridOpacity.value = g.opacity;
    syncAllColorPickers();
    checkGridHover.checked = g.showHover !== false;

    valGridSize.textContent = `${g.size} px`;
    valGridOx.textContent = `${g.offsetX} px`;
    valGridOy.textContent = `${g.offsetY} px`;
    valGridOpacity.textContent = `${Math.round(g.opacity * 100)}%`;
    const meters = String(g.cellMeters ?? 1.5).replace('.', ',');
    hudGridMode.textContent =
      g.type === 'none'
        ? GRID_LABELS.none
        : `${GRID_LABELS[g.type] || g.type} (${meters}m)`;

        // Lista de PINs do mapa atual
    pinListEl.innerHTML = '';
    const pins = scene.pins || [];

    if (pins.length === 0) {
      pinListEl.innerHTML = `<p class="hint-text">Nenhum pin neste mapa. Clique em "+ Pin Local" para criar um submapa.</p>`;
    } else {
            for (const pin of pins) {
        const item = document.createElement('div');
        item.className = `scene-item ${state.selectedPinId === pin.id ? 'active' : ''}`;

                        if (pin.type === 'player') {
          item.innerHTML = `
            <span class="pin-dot-swatch"></span>
            <span class="scene-item-name"></span>
            <div class="scene-item-actions">
              <button class="mini-btn btn-open-player" title="Abrir Ficha, Inventário, Diário e Pin">${getUiIcon('fileText', 13)}</button>
            </div>
          `;
          item.querySelector('.pin-dot-swatch').style.background = pin.color || '#2563eb';
          item.querySelector('.scene-item-name').textContent = `${pin.name} (${pin.hp}/${pin.maxHp})`;

          item.onclick = () => {
            setSelectedPin(pin.id);
            board.requestRender();
          };
          item.querySelector('.btn-open-player').onclick = (ev) => {
            ev.stopPropagation();
            setSelectedPin(pin.id);
            openPlayerHub({ pin, sceneId: scene.id, board });
          };
        } else if (pin.type === 'npc') {
          item.innerHTML = `
            <span class="pin-dot-swatch"></span>
            <span class="scene-item-name"></span>
            <div class="scene-item-actions">
              <button class="mini-btn btn-edit-pin" title="Editar NPC/Inimigo">✎</button>
            </div>
          `;
          item.querySelector('.pin-dot-swatch').style.background = pin.color || '#ef4444';
          const hiddenMark = canPinBeHidden(pin) && pin.hidden ? '🙈 ' : '';
          item.querySelector('.scene-item-name').textContent =
            `${hiddenMark}${pin.recruited ? '★ ' : ''}${pin.name} (${pin.hp}/${pin.maxHp})`;

          item.onclick = () => {
            setSelectedPin(pin.id);
            board.requestRender();
          };
          item.querySelector('.btn-edit-pin').onclick = (ev) => {
            ev.stopPropagation();
            openNpcEditor({ mode: 'edit', sceneId: scene.id, pin, board });
          };
                } else if (pin.type === 'item') {
          item.innerHTML = `
            <span class="pin-dot-swatch"></span>
            <span class="scene-item-name"></span>
            <div class="scene-item-actions">
              <button class="mini-btn btn-edit-pin" title="Editar Pin Itens">✎</button>
            </div>
          `;
          item.querySelector('.pin-dot-swatch').style.background = pin.color || '#f59e0b';
          const cnt = Array.isArray(pin.items) ? pin.items.length : 0;
          item.querySelector('.scene-item-name').textContent =
            `${pin.hidden ? '🙈 ' : ''}🎒 ${pin.name} (${cnt})`;

          item.onclick = () => openItemPinViewer({ pin, sceneId: scene.id, board });
          item.querySelector('.btn-edit-pin').onclick = (ev) => {
            ev.stopPropagation();
            openItemPinEditor({ mode: 'edit', sceneId: scene.id, pin, board });
          };
        } else if (pin.type === 'document') {
          item.innerHTML = `
            <span class="pin-dot-swatch"></span>
            <span class="scene-item-name"></span>
            <div class="scene-item-actions">
              <button class="mini-btn btn-edit-pin" title="Editar Documento">✎</button>
            </div>
          `;
          item.querySelector('.pin-dot-swatch').style.background = pin.color || '#d4a64f';
          item.querySelector('.scene-item-name').textContent = `${pin.hidden ? '🙈 ' : ''}📄 ${pin.name}`;

          item.onclick = () => openDocumentViewer({ pin, sceneId: scene.id, board });
          item.querySelector('.btn-edit-pin').onclick = (ev) => {
            ev.stopPropagation();
            openDocumentEditor({ mode: 'edit', sceneId: scene.id, pin, board });
          };
        } else {
          item.innerHTML = `
            <span class="pin-dot-swatch"></span>
            <span class="scene-item-name"></span>
            <div class="scene-item-actions">
              <button class="mini-btn btn-toggle-pin" title="${pin.isOpen ? 'Liberado (clique para fechar)' : 'Fechado (clique para liberar)'}">${pin.isOpen ? '🔓' : '🔒'}</button>
              <button class="mini-btn btn-enter-pin" title="Entrar no local">→</button>
              <button class="mini-btn btn-edit-pin" title="Editar pin">✎</button>
            </div>
          `;
          item.querySelector('.pin-dot-swatch').style.background = pin.color || '#7c9cff';
          item.querySelector('.scene-item-name').textContent =
            (pin.hidden ? '🙈 ' : '') + (pin.password ? '🔑 ' : '') + pin.name;

          item.onclick = () => openPinViewer({ pin, sceneId: scene.id, board });

          item.querySelector('.btn-toggle-pin').onclick = (ev) => {
            ev.stopPropagation();
            const nextOpen = !pin.isOpen;
            updatePin(scene.id, pin.id, { isOpen: nextOpen });
            showToast(nextOpen ? `"${pin.name}" liberado!` : `"${pin.name}" fechado.`);
          };

          item.querySelector('.btn-enter-pin').onclick = async (ev) => {
            ev.stopPropagation();
            if (pin.targetSceneId) {
              selectScene(pin.targetSceneId);
              await board.syncSceneImage();
              board.fitToScreen();
            }
          };

          item.querySelector('.btn-edit-pin').onclick = (ev) => {
            ev.stopPropagation();
            openPinEditor({ mode: 'edit', sceneId: scene.id, pin, board });
          };
        }

        pinListEl.appendChild(item);
      }
    }

        // Atualiza contador de PINs, Itens Criados e Inventário
    const pinsCountEl = document.getElementById('sidebar-pins-count');
    if (pinsCountEl) pinsCountEl.textContent = String((scene.pins || []).length);
    const customCatCountEl = document.getElementById('sidebar-custom-cat-count');
    if (customCatCountEl) {
      customCatCountEl.textContent = String((state.customCatalog || []).length);
    }
    syncPinCatalogSidebar(board);
    syncLightingSidebar(board);
    syncSpellsSidebar();
      if (inventoryCountBadge) {
      inventoryCountBadge.textContent = String((state.inventory || []).length);
    }
        const ownedEntry = findOwnedPlayerPin();
    const ownedPin = ownedEntry?.pin || null;
    const playerCharLabel = document.getElementById('player-char-btn-label');
    if (playerCharLabel) {
      playerCharLabel.textContent = ownedPin ? ownedPin.name : 'Criar Personagem';
    }
    const journalCountBadge = document.getElementById('journal-count-badge');
    if (journalCountBadge) {
      journalCountBadge.textContent = String((ownedPin?.journal || []).length);
    }

    // Barra flutuante de Combate (somente Mestre quando há pins no turno)
    if (gmCombatBar) {
      const order = state.combat?.order || [];
      if (state.role !== 'gm' || order.length === 0) {
        gmCombatBar.classList.add('hidden');
      } else {
        const cur = order[state.combat.turnIndex] || order[0];
        const curPin = getSceneById(cur.sceneId)?.pins?.find((p) => p.id === cur.pinId);
        gmCombatBar.classList.remove('hidden');
        gmCombatBar.innerHTML = `
          <span class="combat-badge">${getUiIcon('swords', 14)}<span>Turno #${state.combat.turnIndex + 1}/${order.length}</span></span>
          <strong class="combat-active-name"></strong>
          <button type="button" class="btn btn-primary btn-sm" id="btn-combat-next"><span>Próximo</span>${getUiIcon('arrowRight', 13)}</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-combat-clear" title="Encerrar combate">${getUiIcon('close', 13)}</button>
        `;
        gmCombatBar.querySelector('.combat-active-name').textContent = curPin?.name || 'Combatente';
        gmCombatBar.querySelector('#btn-combat-next').onclick = () => nextCombatTurn();
        gmCombatBar.querySelector('#btn-combat-clear').onclick = () => {
          clearCombat();
          showToast('Combate encerrado.');
        };
      }
    }
  }

    // Organiza as seções da barra lateral em submenus recolhíveis
  const savedAccordions = (() => {
    try {
      return JSON.parse(localStorage.getItem('vtt_sidebar_accordions') || '{}');
    } catch {
      return {};
    }
  })();

  sidebar.querySelectorAll(':scope > .panel-section').forEach((section, idx) => {
    if (section.classList.contains('panel-accordion')) return;

    const heading = section.querySelector('h2');
    const rawTitle = heading ? heading.textContent.trim() : `Seção ${idx + 1}`;
    const isPinsSection = Boolean(section.querySelector('#pin-list'));
    const key = isPinsSection ? 'pins' : `sec_${idx}`;

    const headerWrapper = heading?.closest('.section-header');
    if (headerWrapper && headerWrapper.children.length === 1) {
      headerWrapper.remove();
    } else if (heading) {
      heading.remove();
    }

    const body = document.createElement('div');
    body.className = 'accordion-body';
    while (section.firstChild) {
      body.appendChild(section.firstChild);
    }

    const initCount = getActiveScene()?.pins?.length || 0;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'accordion-trigger';
    trigger.innerHTML = `
      <span class="accordion-title-group">
        <span class="accordion-accent"></span>
        <span class="accordion-title"></span>
        ${isPinsSection ? `<span class="accordion-badge" id="sidebar-pins-count">${initCount}</span>` : ''}
      </span>
      <span class="accordion-chevron" aria-hidden="true">▾</span>
    `;
    trigger.querySelector('.accordion-title').textContent = rawTitle;

    // PINs começa aberto; Mapa e Grid começam recolhidos
    const isOpen = key in savedAccordions ? Boolean(savedAccordions[key]) : isPinsSection;

    const applyOpenState = (open) => {
      section.classList.toggle('is-open', open);
      trigger.setAttribute('aria-expanded', String(open));
    };

    section.classList.add('panel-accordion');
    section.append(trigger, body);
    applyOpenState(isOpen);

    trigger.onclick = () => {
      const nextOpen = !section.classList.contains('is-open');
      applyOpenState(nextOpen);
      savedAccordions[key] = nextOpen;
      localStorage.setItem('vtt_sidebar_accordions', JSON.stringify(savedAccordions));
    };
  });

      // Conecta o botão "Abrir" da barra flutuante a qualquer tipo de PIN
  window.addEventListener('vtt:open-pin', (ev) => {
    const { pin, sceneId } = ev.detail || {};
    if (!pin || !sceneId) return;
    if (pin.type === 'player' || (pin.type === 'npc' && pin.roleTag === 'player')) {
      openPlayerHub({ pin, sceneId, board });
    } else if (pin.type === 'npc') {
      openNpcViewer({ pin, sceneId, board });
        } else if (pin.type === 'item') {
      openItemPinViewer({ pin, sceneId, board });
    } else if (pin.type === 'document') {
      openDocumentViewer({ pin, sceneId, board });
    } else {
      openPinViewer({ pin, sceneId, board });
    }
  });
    window.addEventListener('vtt:open-npc-sheet', (ev) => {
    const { pin, sceneId } = ev.detail || {};
    if (!pin || !sceneId) return;
    openNpcSheetPopup({ pin, sceneId, board });
  });

  window.addEventListener('vtt:remote-sync', () => {
    syncUI();
    syncGmPinFloatBar(board);
    board.requestRender();
  });
  return { syncUI, syncPlacementUI };
}
