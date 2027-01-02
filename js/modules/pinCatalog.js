/**
 * Catálogo de Pins do Mestre (Moldes reutilizáveis + Álbuns + Busca e Filtros).
 * Pop-up flutuante arrastável e compacto conectado à barra lateral esquerda.
 */

import {
  state,
  getActiveScene,
  setSelectedPin,
  getPinCatalog,
  addPinCatalogAlbum,
  updatePinCatalogAlbum,
  removePinCatalogAlbum,
  addPinCatalogTemplate,
  updatePinCatalogTemplate,
  removePinCatalogTemplate,
  spawnPinFromCatalogTemplate,
  resolvePinCatalogCategory
} from '../core/state.js';
import { getMediaRecord } from '../core/storage.js';
import { getUiIcon, getIconMarkup, getDefaultIconForPin } from './icons.js';
import { showToast, showModalConfirm } from './ui.js';

const CATEGORY_META = {
  all:      { label: 'Todos',     short: 'Todos',  color: '#94a3b8' },
  local:    { label: 'Locais',    short: 'Local',  color: '#7c9cff' },
  npc:      { label: 'NPCs',      short: 'NPC',    color: '#ef4444' },
  document: { label: 'Docs',      short: 'Doc',    color: '#d4a64f' },
  item:     { label: 'Itens',     short: 'Item',   color: '#f59e0b' },
  player:   { label: 'Jogadores', short: 'Jogad.', color: '#38bdf8' }
};

const ALBUM_COLORS = ['#d4a64f', '#ef4444', '#38bdf8', '#10b981', '#a855f7', '#f97316', '#ec4899'];

const SVG_BOOKMARK =
  '<svg class="ui-svg-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
const SVG_FOLDER =
  '<svg class="ui-svg-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
const SVG_MAP_PIN =
  '<svg class="ui-svg-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';
const SVG_EDIT =
  '<svg class="ui-svg-icon" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';

let activePopupCleanup = null;
let activeRefreshPopup = null;
let activePlacement = null;
let escListenerBound = false;

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getTemplatePreviewMediaId(tpl) {
  const d = tpl?.data;
  if (!d) return null;
  if (tpl.category === 'item') {
    if (d.imageId) return d.imageId;
    if (Array.isArray(d.items) && d.items.length === 1 && d.items[0]?.imageId) {
      return d.items[0].imageId;
    }
    return null;
  }
  return (
    d.dialogueImageId ||
    d.sprites?.front ||
    d.sprites?.right ||
    d.sprites?.left ||
    d.sprites?.back ||
    d.imageId ||
    null
  );
}

function getTemplateSummary(tpl) {
  const d = tpl?.data || {};
  if (tpl.category === 'npc' || tpl.category === 'player') {
    const parts = ['HP ' + (d.maxHp ?? d.hp ?? 20), 'CA ' + (d.ac ?? 12)];
    if (d.sheet?.className) parts.push(d.sheet.className);
    else if (d.roleTag === 'npc') parts.push('Aliado/NPC');
    else if (d.roleTag === 'enemy') parts.push('Inimigo');
    return parts.join(' • ');
  }
  if (tpl.category === 'item') {
    const itemsArr = Array.isArray(d.items) ? d.items : [];
    const parts = [];
    if (itemsArr.length === 1) {
      const q = Math.max(1, Number(itemsArr[0].qty) || 1);
      parts.push((q > 1 ? q + '× ' : '') + (itemsArr[0].name || 'Item'));
    } else if (itemsArr.length > 1) {
      parts.push(itemsArr.length + ' itens');
    }
    const coinDefs = [['pp', 'PL'], ['gp', 'PO'], ['ep', 'PE'], ['sp', 'PP'], ['cp', 'PC']];
    const coinsTxt = coinDefs
      .filter(([k]) => (Number(d.coins?.[k]) || 0) > 0)
      .map(([k, lbl]) => Number(d.coins[k]) + ' ' + lbl)
      .join(' ');
    if (coinsTxt) parts.push(coinsTxt);
    if (d.password) parts.push('🔒 Senha');
    return parts.join(' • ') || (d.description?.trim()?.slice(0, 48) || 'Baú / Loot vazio');
  }
  if (tpl.category === 'document') {
    return d.description?.trim()
      ? d.description.trim().slice(0, 48)
      : 'Documento / Pista';
  }
  if (d.password) return 'Submapa com senha';
  return d.description?.trim()
    ? d.description.trim().slice(0, 48)
    : 'Cria novo submapa ao soltar';
}

// ========================================================
// BANNER FLUTUANTE DE POSICIONAMENTO NO MAPA
// ========================================================
function getOrCreatePlaceBanner() {
  let el = document.getElementById('pcat-place-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pcat-place-banner';
    el.className = 'pcat-place-banner glass hidden';
    const stage = document.querySelector('.board-stage') || document.body;
    stage.appendChild(el);
  }
  return el;
}

export function cancelCatalogPlacement() {
  if (activePlacement?.board) {
    if (String(activePlacement.board.placementMode || '').startsWith('catalog_tpl:')) {
      activePlacement.board.setPlacementMode(null);
    }
  }
  activePlacement = null;
  const banner = document.getElementById('pcat-place-banner');
  if (banner) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
  }
}

function startCatalogPlacement(templateId, board, { multi = false } = {}) {
  const cat = getPinCatalog();
  const tpl = cat.templates.find((t) => t.id === templateId);
  if (!tpl || !board) return;

  activePlacement = {
    templateId: tpl.id,
    name: tpl.name || 'Pin',
    multi: Boolean(multi),
    board
  };

  board.setPlacementMode('catalog_tpl:' + tpl.id);

  // Minimiza o catálogo para o Mestre enxergar o mapa livremente
  const pop = document.getElementById('pin-catalog-popup');
  if (pop && !pop.classList.contains('hidden')) {
    pop.classList.add('minimized');
    const minBtn = document.getElementById('pcat-minimize');
    if (minBtn) minBtn.innerHTML = getUiIcon('plus', 13);
  }

  const banner = getOrCreatePlaceBanner();
  banner.innerHTML =
    '<span class="pcat-place-dot" style="background:' + escHtml(tpl.data?.color || '#d4a64f') + '"></span>' +
    '<span class="pcat-place-text">Clique no mapa para posicionar <strong>' + escHtml(tpl.name) + '</strong></span>' +
    '<label class="pcat-multi-toggle" title="Manter ativo para posicionar várias cópias seguidas">' +
      '<input type="checkbox" id="pcat-multi-chk"' + (activePlacement.multi ? ' checked' : '') + ' />' +
      '<span>Vários</span>' +
    '</label>' +
    '<button type="button" class="btn btn-danger-ghost btn-sm" id="pcat-place-cancel">Cancelar</button>';

  banner.classList.remove('hidden');

  banner.querySelector('#pcat-multi-chk').onchange = (e) => {
    if (activePlacement) activePlacement.multi = e.target.checked;
  };
  banner.querySelector('#pcat-place-cancel').onclick = () => {
    cancelCatalogPlacement();
    showToast('Posicionamento cancelado.');
  };

  if (!escListenerBound) {
    escListenerBound = true;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activePlacement) {
        cancelCatalogPlacement();
        showToast('Posicionamento cancelado.');
      }
    });
  }
}

/**
 * Intercepta `onPlacePin` em `main.js` quando o modo for um molde do Catálogo de Pins.
 */
export function handleCatalogPlacement(mode, worldPos, board) {
  if (typeof mode !== 'string' || !mode.startsWith('catalog_tpl:')) return false;

  const templateId = mode.slice('catalog_tpl:'.length);
  const scene = getActiveScene();
  if (!scene) {
    cancelCatalogPlacement();
    return true;
  }

  const created = spawnPinFromCatalogTemplate(scene.id, templateId, worldPos);
  if (created) {
    setSelectedPin(created.id);
    board.requestRender();
    showToast('"' + created.name + '" adicionado ao mapa!');
  } else {
    showToast('Molde não encontrado no Catálogo de Pins.', 'error');
    cancelCatalogPlacement();
    return true;
  }

  if (activePlacement && activePlacement.templateId === templateId && activePlacement.multi) {
    board.setPlacementMode(mode);
  } else {
    cancelCatalogPlacement();
  }
  return true;
}

// ========================================================
// MODAL RÁPIDO: SALVAR UM PIN DO MAPA NO CATÁLOGO
// ========================================================
export function openSavePinToCatalogModal({ pin, board = null } = {}) {
  if (!pin) return;
  const root = document.getElementById('modal-root');
  if (!root) return;

  const cat = getPinCatalog();
  const category = resolvePinCatalogCategory(pin);
  const catLabel = CATEGORY_META[category]?.short || 'Pin';

  const albumOpts =
    '<option value="">Sem Álbum</option>' +
    cat.albums
      .map((a) => '<option value="' + escHtml(a.id) + '">' + escHtml(a.name) + '</option>')
      .join('');

  root.innerHTML =
    '<div class="modal-card">' +
      '<h3>Salvar Pin no Catálogo</h3>' +
      '<p class="hint-text">Salva uma cópia limpa de <strong>' + escHtml(pin.name || 'Pin') + '</strong> (' + catLabel + ') para reutilizar em qualquer mapa.</p>' +
      '<label class="field">' +
        '<span>Nome no Catálogo</span>' +
        '<input class="modal-input" id="spc-name" type="text" maxlength="60" />' +
      '</label>' +
      '<label class="field">' +
        '<span>Álbum</span>' +
        '<select class="modal-select" id="spc-album">' + albumOpts + '</select>' +
      '</label>' +
      '<label class="field">' +
        '<span>Ou criar novo álbum agora (opcional)</span>' +
        '<input class="modal-input" id="spc-new-album" type="text" maxlength="40" placeholder="Ex.: Masmorra dos Goblins" />' +
      '</label>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary btn-sm" id="spc-cancel">Cancelar</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="spc-save">Salvar no Catálogo</button>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const nameInp = document.getElementById('spc-name');
  const albumSel = document.getElementById('spc-album');
  const newAlbInp = document.getElementById('spc-new-album');
  nameInp.value = pin.name || 'Pin';
  nameInp.focus();
  nameInp.select();

  const close = () => {
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('spc-cancel').onclick = close;
  document.getElementById('spc-save').onclick = () => {
    let targetAlbumId = albumSel.value || null;
    const newAlbumName = newAlbInp.value.trim();
    if (newAlbumName) {
      const createdAlb = addPinCatalogAlbum(
        newAlbumName,
        ALBUM_COLORS[cat.albums.length % ALBUM_COLORS.length]
      );
      if (createdAlb) targetAlbumId = createdAlb.id;
    }

    const customName = nameInp.value.trim() || pin.name || 'Pin';
    const copyPin = { ...pin, name: customName };
    addPinCatalogTemplate({ pin: copyPin, category, albumId: targetAlbumId });
    close();
    if (activeRefreshPopup) activeRefreshPopup();
    showToast('"' + customName + '" salvo no Catálogo de Pins!');
  };
}

// ========================================================
// SINCRONIZAÇÃO DA SANFONA NA BARRA LATERAL ESQUERDA
// ========================================================
export function syncPinCatalogSidebar(board) {
  const cat = getPinCatalog();
  const countEl = document.getElementById('sidebar-pin-cat-count');
  if (countEl) countEl.textContent = String(cat.templates.length);

  const albumsEl = document.getElementById('sidebar-pin-albums-list');
  if (!albumsEl) return;

  albumsEl.innerHTML = '';
  if (!cat.albums.length) {
    albumsEl.innerHTML = '<p class="hint-text" style="margin:2px 0 0;">Nenhum álbum criado ainda.</p>';
    return;
  }

  cat.albums.forEach((alb) => {
    const count = cat.templates.filter((t) => t.albumId === alb.id).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pcat-side-album-btn';
    btn.innerHTML =
      '<span class="pcat-alb-dot" style="background:' + escHtml(alb.color || '#d4a64f') + '"></span>' +
      '<span class="pcat-side-album-name"></span>' +
      '<span class="pcat-side-album-count">' + count + '</span>';
    btn.querySelector('.pcat-side-album-name').textContent = alb.name;
    btn.onclick = () => openPinCatalogModal({ board, initialAlbumId: alb.id });
    albumsEl.appendChild(btn);
  });
}

// ========================================================
// POP-UP FLUTUANTE ARRASTÁVEL DO CATÁLOGO DE PINS
// ========================================================
function getOrCreatePinCatalogPopupRoot() {
  let el = document.getElementById('pin-catalog-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pin-catalog-popup';
    el.className = 'catalog-popup pin-catalog-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function openPinCatalogModal({
  board = null,
  initialCategory = 'all',
  initialAlbumId = 'all',
  openAlbumForm = false
} = {}) {
  if (activePopupCleanup) activePopupCleanup();
  const root = getOrCreatePinCatalogPopupRoot();

  let activeCategory = CATEGORY_META[initialCategory] ? initialCategory : 'all';
  let activeAlbumId = initialAlbumId || 'all'; // 'all' | 'none' | album.id
  let searchTerm = '';
  let activeInlinePanel = openAlbumForm ? 'album' : null; // null | 'album' | 'create' | 'fromMap' | 'editAlbum'
  let editingAlbumId = null;

  const tempUrls = [];
  const thumbCache = new Map();

  const loadThumbUrl = async (mediaId) => {
    if (!mediaId) return null;
    if (thumbCache.has(mediaId)) return thumbCache.get(mediaId);
    const rec = await getMediaRecord(mediaId);
    if (!rec?.blob) return null;
    const url = URL.createObjectURL(rec.blob);
    tempUrls.push(url);
    thumbCache.set(mediaId, url);
    return url;
  };

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card catalog-popup-card cat-compact pcat-card">' +
      '<div class="pin-viewer-header player-hub-header cat-compact-header" id="pcat-drag-handle" title="Arraste para mover o Catálogo de Pins">' +
        '<div class="cat-head-inline">' +
          '<span class="cat-head-icon">' + SVG_BOOKMARK + '</span>' +
          '<h3>Catálogo de Pins</h3>' +
          '<span class="mini-badge" id="pcat-total-badge">0</span>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="btn btn-secondary btn-sm pcat-head-btn" id="pcat-btn-from-map" title="Salvar um Pin que já está no mapa atual">+ Do Mapa</button>' +
          '<button type="button" class="btn btn-primary btn-sm pcat-head-btn" id="pcat-btn-new-pin" title="Criar um novo molde de Pin">' + getUiIcon('plus', 11) + '<span>Novo Pin</span></button>' +
          '<button type="button" class="mini-btn" id="pcat-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="pcat-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="pcat-cat-tabs" id="pcat-cat-tabs" role="tablist"></div>' +

      '<div class="pcat-albums-bar" id="pcat-albums-bar"></div>' +

      '<div class="catalog-toolbar pcat-toolbar">' +
        '<input type="text" id="pcat-search-input" class="modal-input" placeholder="Buscar pin por nome, tipo ou descrição..." />' +
      '</div>' +

      '<div class="modal-scroll-body catalog-scroll-body">' +
        '<div id="pcat-inline-panel" class="pcat-inline-panel hidden"></div>' +
        '<div id="pcat-grid" class="catalog-items-grid pcat-grid"></div>' +
      '</div>' +

      '<div class="modal-actions modal-actions-spread cat-compact-footer">' +
        '<span class="hint-text" id="pcat-count-hint"></span>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="pcat-close-btn">Fechar</button>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const totalBadge = document.getElementById('pcat-total-badge');
  const catTabsEl = document.getElementById('pcat-cat-tabs');
  const albumsBarEl = document.getElementById('pcat-albums-bar');
  const searchInp = document.getElementById('pcat-search-input');
  const inlinePanelEl = document.getElementById('pcat-inline-panel');
  const gridEl = document.getElementById('pcat-grid');
  const countHint = document.getElementById('pcat-count-hint');

  const renderCategoryTabs = () => {
    const cat = getPinCatalog();
    const albumFiltered = cat.templates.filter((t) => {
      if (activeAlbumId === 'all') return true;
      if (activeAlbumId === 'none') return !t.albumId;
      return t.albumId === activeAlbumId;
    });

    catTabsEl.innerHTML = Object.entries(CATEGORY_META)
      .map(([key, meta]) => {
        const cnt =
          key === 'all'
            ? albumFiltered.length
            : albumFiltered.filter((t) => t.category === key).length;
        return (
          '<button type="button" class="modal-tab' +
          (activeCategory === key ? ' active' : '') +
          '" data-pcat="' +
          key +
          '">' +
          '<span>' + meta.label + '</span>' +
          '<span class="pcat-tab-cnt">' + cnt + '</span>' +
          '</button>'
        );
      })
      .join('');

    catTabsEl.querySelectorAll('[data-pcat]').forEach((btn) => {
      btn.onclick = () => {
        activeCategory = btn.dataset.pcat;
        renderAll();
      };
    });
  };

  const renderAlbumsBar = () => {
    const cat = getPinCatalog();
    if (
      activeAlbumId !== 'all' &&
      activeAlbumId !== 'none' &&
      !cat.albums.some((a) => a.id === activeAlbumId)
    ) {
      activeAlbumId = 'all';
    }

    const totalAll = cat.templates.length;
    const totalNone = cat.templates.filter((t) => !t.albumId).length;

    albumsBarEl.innerHTML = '';

    const makeChip = ({ id, label, count, color = null, editable = false }) => {
      const wrap = document.createElement('div');
      wrap.className = 'pcat-album-chip' + (activeAlbumId === id ? ' active' : '');

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'pcat-album-chip-btn';
      mainBtn.innerHTML =
        (color
          ? '<span class="pcat-alb-dot" style="background:' + escHtml(color) + '"></span>'
          : SVG_FOLDER) +
        '<span class="pcat-alb-name"></span>' +
        '<span class="pcat-alb-cnt">' + count + '</span>';
      mainBtn.querySelector('.pcat-alb-name').textContent = label;
      mainBtn.onclick = () => {
        activeAlbumId = id;
        renderAll();
      };
      wrap.appendChild(mainBtn);

      if (editable && activeAlbumId === id) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'pcat-alb-action';
        editBtn.title = 'Editar ou excluir álbum';
        editBtn.innerHTML = SVG_EDIT;
        editBtn.onclick = (e) => {
          e.stopPropagation();
          editingAlbumId = id;
          activeInlinePanel = activeInlinePanel === 'editAlbum' ? null : 'editAlbum';
          renderInlinePanel();
        };
        wrap.appendChild(editBtn);
      }

      return wrap;
    };

    albumsBarEl.appendChild(makeChip({ id: 'all', label: 'Todos Álbuns', count: totalAll }));
    albumsBarEl.appendChild(makeChip({ id: 'none', label: 'Sem Álbum', count: totalNone }));

    cat.albums.forEach((alb) => {
      const cnt = cat.templates.filter((t) => t.albumId === alb.id).length;
      albumsBarEl.appendChild(
        makeChip({ id: alb.id, label: alb.name, count: cnt, color: alb.color, editable: true })
      );
    });

    const addAlbBtn = document.createElement('button');
    addAlbBtn.type = 'button';
    addAlbBtn.className = 'pcat-add-album-btn';
    addAlbBtn.innerHTML = getUiIcon('plus', 10) + '<span>Álbum</span>';
    addAlbBtn.onclick = () => {
      activeInlinePanel = activeInlinePanel === 'album' ? null : 'album';
      renderInlinePanel();
    };
    albumsBarEl.appendChild(addAlbBtn);
  };

  const renderInlinePanel = () => {
    const cat = getPinCatalog();
    if (!activeInlinePanel) {
      inlinePanelEl.classList.add('hidden');
      inlinePanelEl.innerHTML = '';
      return;
    }

    inlinePanelEl.classList.remove('hidden');

    if (activeInlinePanel === 'album') {
      let pickedColor = ALBUM_COLORS[cat.albums.length % ALBUM_COLORS.length];
      inlinePanelEl.innerHTML =
        '<div class="dnd-card pcat-panel-box">' +
          '<div class="dnd-card-title dnd-title-spread">' +
            '<span>Novo Álbum de Pins</span>' +
            '<button type="button" class="mini-btn" id="pcat-panel-close">' + getUiIcon('close', 11) + '</button>' +
          '</div>' +
          '<div class="pcat-inline-row">' +
            '<input type="text" class="modal-input" id="pcat-new-alb-name" maxlength="40" placeholder="Ex.: Masmorra, Taverna, Chefes..." />' +
            '<div class="pcat-color-dots" id="pcat-alb-colors"></div>' +
            '<button type="button" class="btn btn-primary btn-sm" id="pcat-new-alb-save">Criar</button>' +
          '</div>' +
        '</div>';

      const colorsEl = document.getElementById('pcat-alb-colors');
      ALBUM_COLORS.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pcat-color-dot-btn' + (c === pickedColor ? ' active' : '');
        b.style.background = c;
        b.onclick = () => {
          pickedColor = c;
          colorsEl.querySelectorAll('.pcat-color-dot-btn').forEach((x) => x.classList.toggle('active', x === b));
        };
        colorsEl.appendChild(b);
      });

      const nameInp = document.getElementById('pcat-new-alb-name');
      const saveAlb = () => {
        const nm = nameInp.value.trim();
        if (!nm) {
          showToast('Digite o nome do álbum.', 'error');
          nameInp.focus();
          return;
        }
        const created = addPinCatalogAlbum(nm, pickedColor);
        if (created) {
          activeAlbumId = created.id;
          activeInlinePanel = null;
          showToast('Álbum "' + nm + '" criado!');
          renderAll();
        }
      };

      document.getElementById('pcat-panel-close').onclick = () => {
        activeInlinePanel = null;
        renderInlinePanel();
      };
      document.getElementById('pcat-new-alb-save').onclick = saveAlb;
      nameInp.onkeydown = (e) => {
        if (e.key === 'Enter') saveAlb();
      };
      nameInp.focus();
      return;
    }

    if (activeInlinePanel === 'editAlbum') {
      const alb = cat.albums.find((a) => a.id === editingAlbumId);
      if (!alb) {
        activeInlinePanel = null;
        renderInlinePanel();
        return;
      }
      let pickedColor = alb.color || '#d4a64f';
      inlinePanelEl.innerHTML =
        '<div class="dnd-card pcat-panel-box">' +
          '<div class="dnd-card-title dnd-title-spread">' +
            '<span>Editar Álbum</span>' +
            '<button type="button" class="mini-btn" id="pcat-panel-close">' + getUiIcon('close', 11) + '</button>' +
          '</div>' +
          '<div class="pcat-inline-row">' +
            '<input type="text" class="modal-input" id="pcat-ed-alb-name" maxlength="40" />' +
            '<div class="pcat-color-dots" id="pcat-ed-alb-colors"></div>' +
            '<button type="button" class="btn btn-primary btn-sm" id="pcat-ed-alb-save">Salvar</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm" id="pcat-ed-alb-del" title="Excluir álbum (pins vão para Sem Álbum)">' + getUiIcon('trash', 12) + '</button>' +
          '</div>' +
        '</div>';

      const nameInp = document.getElementById('pcat-ed-alb-name');
      nameInp.value = alb.name;
      const colorsEl = document.getElementById('pcat-ed-alb-colors');
      ALBUM_COLORS.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pcat-color-dot-btn' + (c === pickedColor ? ' active' : '');
        b.style.background = c;
        b.onclick = () => {
          pickedColor = c;
          colorsEl.querySelectorAll('.pcat-color-dot-btn').forEach((x) => x.classList.toggle('active', x === b));
        };
        colorsEl.appendChild(b);
      });

      document.getElementById('pcat-panel-close').onclick = () => {
        activeInlinePanel = null;
        renderInlinePanel();
      };
      document.getElementById('pcat-ed-alb-save').onclick = () => {
        const nm = nameInp.value.trim();
        if (!nm) return showToast('Digite o nome do álbum.', 'error');
        updatePinCatalogAlbum(alb.id, { name: nm, color: pickedColor });
        activeInlinePanel = null;
        showToast('Álbum atualizado.');
        renderAll();
      };
      document.getElementById('pcat-ed-alb-del').onclick = async () => {
        const ok = await showModalConfirm({
          title: 'Excluir Álbum',
          message: 'Excluir o álbum "' + alb.name + '"? Os pins dentro dele NÃO serão apagados (irão para "Sem Álbum").',
          confirmText: 'Excluir Álbum'
        });
        if (ok) {
          removePinCatalogAlbum(alb.id);
          activeAlbumId = 'all';
          activeInlinePanel = null;
          showToast('Álbum removido.');
          renderAll();
        }
      };
      nameInp.focus();
      return;
    }

    if (activeInlinePanel === 'fromMap') {
      const scene = getActiveScene();
      const mapPins = scene?.pins || [];
      const defaultAlbum =
        activeAlbumId !== 'all' && activeAlbumId !== 'none' ? activeAlbumId : '';
      const albOpts =
        '<option value="">Sem Álbum</option>' +
        cat.albums
          .map(
            (a) =>
              '<option value="' + escHtml(a.id) + '"' + (a.id === defaultAlbum ? ' selected' : '') + '>' +
              escHtml(a.name) +
              '</option>'
          )
          .join('');

      inlinePanelEl.innerHTML =
        '<div class="dnd-card pcat-panel-box">' +
          '<div class="dnd-card-title dnd-title-spread">' +
            '<span>Salvar Pin do Mapa Atual (' + escHtml(scene?.name || 'Mapa') + ')</span>' +
            '<button type="button" class="mini-btn" id="pcat-panel-close">' + getUiIcon('close', 11) + '</button>' +
          '</div>' +
          (mapPins.length
            ? '<div class="pcat-inline-row">' +
                '<select class="modal-select" id="pcat-map-pin-sel" style="flex:1;min-width:0;">' +
                  mapPins
                    .map((p) => {
                      const cKey = resolvePinCatalogCategory(p);
                      return (
                        '<option value="' + escHtml(p.id) + '">' +
                        '[' + (CATEGORY_META[cKey]?.short || 'Pin') + '] ' + escHtml(p.name || 'Pin') +
                        '</option>'
                      );
                    })
                    .join('') +
                '</select>' +
                '<select class="modal-select" id="pcat-map-alb-sel" style="max-width:140px;">' + albOpts + '</select>' +
                '<button type="button" class="btn btn-primary btn-sm" id="pcat-map-pin-save">Salvar</button>' +
              '</div>'
            : '<p class="hint-text" style="margin:0;">Nenhum pin posicionado neste mapa ainda.</p>') +
        '</div>';

      document.getElementById('pcat-panel-close').onclick = () => {
        activeInlinePanel = null;
        renderInlinePanel();
      };
      const saveBtn = document.getElementById('pcat-map-pin-save');
      if (saveBtn) {
        saveBtn.onclick = () => {
          const pinId = document.getElementById('pcat-map-pin-sel').value;
          const albId = document.getElementById('pcat-map-alb-sel').value || null;
          const found = mapPins.find((p) => p.id === pinId);
          if (!found) return;
          addPinCatalogTemplate({ pin: found, albumId: albId });
          activeInlinePanel = null;
          showToast('"' + found.name + '" salvo no Catálogo de Pins!');
          renderAll();
        };
      }
      return;
    }

    if (activeInlinePanel === 'create') {
      const defCat = activeCategory !== 'all' ? activeCategory : 'npc';
      const defaultAlbum =
        activeAlbumId !== 'all' && activeAlbumId !== 'none' ? activeAlbumId : '';
      const albOpts =
        '<option value="">Sem Álbum</option>' +
        cat.albums
          .map(
            (a) =>
              '<option value="' + escHtml(a.id) + '"' + (a.id === defaultAlbum ? ' selected' : '') + '>' +
              escHtml(a.name) +
              '</option>'
          )
          .join('');

      inlinePanelEl.innerHTML =
        '<div class="dnd-card pcat-panel-box">' +
          '<div class="dnd-card-title dnd-title-spread">' +
            '<span>Criar Novo Molde de Pin</span>' +
            '<button type="button" class="mini-btn" id="pcat-panel-close">' + getUiIcon('close', 11) + '</button>' +
          '</div>' +
          '<div class="pcat-create-grid">' +
            '<label class="field">' +
              '<span>Categoria</span>' +
              '<select class="modal-select" id="pcat-cr-cat">' +
                '<option value="npc"' + (defCat === 'npc' ? ' selected' : '') + '>NPC / Inimigo</option>' +
                '<option value="local"' + (defCat === 'local' ? ' selected' : '') + '>Pin Local</option>' +
                '<option value="document"' + (defCat === 'document' ? ' selected' : '') + '>Documento</option>' +
                '<option value="item"' + (defCat === 'item' ? ' selected' : '') + '>Pin Itens (Baú / Loot)</option>' +
                '<option value="player"' + (defCat === 'player' ? ' selected' : '') + '>Jogador</option>' +
              '</select>' +
            '</label>' +
            '<label class="field">' +
              '<span>Nome do Pin</span>' +
              '<input class="modal-input" id="pcat-cr-name" type="text" maxlength="60" placeholder="Ex.: Goblin Arqueiro / Taverna" />' +
            '</label>' +
            '<label class="field">' +
              '<span>Álbum</span>' +
              '<select class="modal-select" id="pcat-cr-alb">' + albOpts + '</select>' +
            '</label>' +
            '<label class="field">' +
              '<span>Cor</span>' +
              '<input type="color" id="pcat-cr-color" value="#ef4444" style="width:100%;height:28px;border:none;background:transparent;cursor:pointer;" />' +
            '</label>' +
          '</div>' +
          '<div class="pcat-create-stats-row" id="pcat-cr-stats-row">' +
            '<label class="field"><span>HP Máx</span><input class="modal-input" id="pcat-cr-hp" type="number" min="1" value="20" /></label>' +
            '<label class="field"><span>CA</span><input class="modal-input" id="pcat-cr-ac" type="number" min="1" value="12" /></label>' +
            '<label class="field">' +
              '<span>Tamanho</span>' +
              '<select class="modal-select" id="pcat-cr-size">' +
                '<option value="tiny">Miúdo</option>' +
                '<option value="small">Pequeno</option>' +
                '<option value="medium" selected>Médio</option>' +
                '<option value="large">Grande</option>' +
                '<option value="huge">Enorme</option>' +
              '</select>' +
            '</label>' +
            '<label class="field" id="pcat-cr-role-wrap">' +
              '<span>Tipo</span>' +
              '<select class="modal-select" id="pcat-cr-role">' +
                '<option value="enemy">Inimigo</option>' +
                '<option value="npc">NPC / Aliado</option>' +
              '</select>' +
            '</label>' +
          '</div>' +
                    '<div class="pcat-create-stats-row" id="pcat-cr-item-row" style="display:none;">' +
            '<label class="field" style="grid-column:span 2;">' +
              '<span>Itens rápidos (separados por vírgula)</span>' +
              '<input class="modal-input" id="pcat-cr-items" type="text" placeholder="Ex.: Poção de Cura, Chave de Bronze" />' +
            '</label>' +
            '<label class="field">' +
              '<span>Ouro (PO)</span>' +
              '<input class="modal-input" id="pcat-cr-gp" type="number" min="0" value="0" />' +
            '</label>' +
            '<label class="field">' +
              '<span>Senha (opc.)</span>' +
              '<input class="modal-input" id="pcat-cr-pass" type="text" maxlength="20" placeholder="Livre" />' +
            '</label>' +
          '</div>' +
          '<div class="pcat-inline-row">' +
            '<input class="modal-input" id="pcat-cr-desc" type="text" placeholder="Descrição ou notas breves (opcional)..." style="flex:1;" />' +
            '<button type="button" class="btn btn-primary btn-sm" id="pcat-cr-save">Salvar Molde</button>' +
          '</div>' +
        '</div>';

      const catSel = document.getElementById('pcat-cr-cat');
      const colorInp = document.getElementById('pcat-cr-color');
      const statsRow = document.getElementById('pcat-cr-stats-row');
      const roleWrap = document.getElementById('pcat-cr-role-wrap');
      const itemRow = document.getElementById('pcat-cr-item-row');

      const syncCatFields = () => {
        const c = catSel.value;
        const isChar = c === 'npc' || c === 'player';
        statsRow.style.display = isChar ? '' : 'none';
        roleWrap.style.display = c === 'npc' ? '' : 'none';
        itemRow.style.display = c === 'item' ? '' : 'none';
        colorInp.value = CATEGORY_META[c]?.color || '#d4a64f';
      };
      catSel.onchange = syncCatFields;
      syncCatFields();

      document.getElementById('pcat-panel-close').onclick = () => {
        activeInlinePanel = null;
        renderInlinePanel();
      };

      const nameInp = document.getElementById('pcat-cr-name');
      document.getElementById('pcat-cr-save').onclick = () => {
        const c = catSel.value;
        const nm = nameInp.value.trim();
        if (!nm) {
          showToast('Digite o nome do pin.', 'error');
          nameInp.focus();
          return;
        }
        const hp = Math.max(1, Number(document.getElementById('pcat-cr-hp').value) || 20);
        const ac = Math.max(1, Number(document.getElementById('pcat-cr-ac').value) || 12);
        const sizeKey = document.getElementById('pcat-cr-size').value || 'medium';
        const roleTag = c === 'player' ? 'player' : document.getElementById('pcat-cr-role').value;
        const desc = document.getElementById('pcat-cr-desc').value.trim();
        const albId = document.getElementById('pcat-cr-alb').value || null;

        const basePin = {
          type: c,
          name: nm,
          color: colorInp.value,
          description: desc,
          iconId: c === 'item' ? 'backpack' : getDefaultIconForPin({ type: c, roleTag })
        };
        if (c === 'npc' || c === 'player') {
          basePin.hp = hp;
          basePin.maxHp = hp;
          basePin.ac = ac;
          basePin.sizeKey = sizeKey;
          basePin.roleTag = roleTag;
        } else if (c === 'item') {
          const rawItems = document.getElementById('pcat-cr-items').value || '';
          const parsedItems = rawItems
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((itemName, idx) => ({
              id: 'item_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 5),
              name: itemName,
              category: 'gear',
              slotType: 'bag',
              qty: 1,
              weight: 0,
              equipped: false
            }));
          const gp = Math.max(0, Number(document.getElementById('pcat-cr-gp').value) || 0);
          basePin.items = parsedItems;
          basePin.coins = { cp: 0, sp: 0, ep: 0, gp, pp: 0 };
          basePin.password = (document.getElementById('pcat-cr-pass').value || '').trim();
          basePin.removeWhenEmpty = true;
        }

        addPinCatalogTemplate({ pin: basePin, category: c, albumId: albId });
        activeInlinePanel = null;
        showToast('Molde "' + nm + '" criado no Catálogo!');
        renderAll();
      };
      nameInp.focus();
    }
  };

  const renderGrid = () => {
    const cat = getPinCatalog();
    totalBadge.textContent = String(cat.templates.length);
    const albumById = new Map(cat.albums.map((a) => [a.id, a]));
    const q = searchTerm.trim().toLowerCase();

    const filtered = cat.templates.filter((tpl) => {
      if (activeAlbumId === 'none' && tpl.albumId) return false;
      if (activeAlbumId !== 'all' && activeAlbumId !== 'none' && tpl.albumId !== activeAlbumId) {
        return false;
      }
      if (activeCategory !== 'all' && tpl.category !== activeCategory) return false;
      if (!q) return true;

      const albName = tpl.albumId ? albumById.get(tpl.albumId)?.name || '' : '';
      const catLbl = CATEGORY_META[tpl.category]?.label || '';
      const nestedItemNames = Array.isArray(tpl.data?.items)
        ? tpl.data.items.map((it) => it?.name).filter(Boolean).join(' ')
        : '';
      const hay = [
        tpl.name,
        tpl.data?.description,
        tpl.data?.sheet?.className,
        tpl.data?.sheet?.race,
        nestedItemNames,
        catLbl,
        albName
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    countHint.textContent =
      filtered.length + (filtered.length === 1 ? ' pin encontrado' : ' pins encontrados');
    gridEl.innerHTML = '';

    if (!filtered.length) {
      gridEl.innerHTML =
        '<p class="hint-text" style="grid-column:1/-1;margin:8px 2px;">' +
        (cat.templates.length === 0
          ? 'Seu Catálogo de Pins está vazio. Clique em <strong>+ Novo Pin</strong> ou <strong>+ Do Mapa</strong> para salvar moldes reutilizáveis.'
          : 'Nenhum pin encontrado para esta busca/filtro.') +
        '</p>';
      return;
    }

    filtered.forEach((tpl) => {
      const card = document.createElement('div');
      card.className = 'catalog-item-card pcat-item-card';

      const color = tpl.data?.color || CATEGORY_META[tpl.category]?.color || '#d4a64f';
      const alb = tpl.albumId ? albumById.get(tpl.albumId) : null;
      const catShort = CATEGORY_META[tpl.category]?.short || 'Pin';
      const summary = getTemplateSummary(tpl);
      const iconId =
        tpl.data?.iconId ||
        (tpl.category === 'item' ? 'backpack' : getDefaultIconForPin(tpl.data || { type: tpl.category }));

      const moveOptions =
        '<option value="">Sem Álbum</option>' +
        cat.albums
          .map(
            (a) =>
              '<option value="' + escHtml(a.id) + '"' + (tpl.albumId === a.id ? ' selected' : '') + '>' +
              escHtml(a.name) +
              '</option>'
          )
          .join('');

      card.innerHTML =
        '<div class="cat-thumb-col">' +
          '<div class="cat-item-thumb pcat-thumb" style="border-color:' + escHtml(color) + ';">' +
            '<span class="pin-avatar-svg" style="color:' + escHtml(color) + '">' + getIconMarkup(iconId, 18) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="catalog-item-main">' +
          '<div class="catalog-item-head">' +
            '<strong class="catalog-item-name"></strong>' +
          '</div>' +
          '<div class="catalog-item-stats">' +
            '<span class="cat-stat-pill pcat-pill-' + escHtml(tpl.category) + '">' + escHtml(catShort) + '</span>' +
            (alb
              ? '<span class="cat-stat-pill pcat-pill-alb" style="border-color:' + escHtml(alb.color || '#d4a64f') + ';">' + escHtml(alb.name) + '</span>'
              : '') +
          '</div>' +
          '<p class="catalog-item-props"></p>' +
          '<div class="pcat-card-move">' +
            '<select class="pcat-move-select" title="Mover para outro álbum">' + moveOptions + '</select>' +
          '</div>' +
        '</div>' +
        '<div class="catalog-item-actions pcat-card-actions">' +
          '<button type="button" class="btn btn-primary btn-sm pcat-spawn-btn" title="Posicionar este Pin no mapa atual">' + SVG_MAP_PIN + '</button>' +
          '<button type="button" class="mini-btn pcat-del-btn" title="Remover do Catálogo">' + getUiIcon('trash', 11) + '</button>' +
        '</div>';

      const nameEl = card.querySelector('.catalog-item-name');
      nameEl.textContent = tpl.name || 'Pin';
      nameEl.title = tpl.name || 'Pin';

      const propsEl = card.querySelector('.catalog-item-props');
      propsEl.textContent = summary;
      propsEl.title = summary;

      const mediaId = getTemplatePreviewMediaId(tpl);
      const thumbEl = card.querySelector('.pcat-thumb');
      if (mediaId) {
        loadThumbUrl(mediaId).then((url) => {
          if (url && thumbEl.isConnected) {
            thumbEl.innerHTML = '<img src="' + url + '" alt="" />';
          }
        });
      }

      card.querySelector('.pcat-move-select').onchange = (e) => {
        const nextAlb = e.target.value || null;
        updatePinCatalogTemplate(tpl.id, { albumId: nextAlb });
        renderAll();
      };

      card.querySelector('.pcat-spawn-btn').onclick = () => {
        startCatalogPlacement(tpl.id, board, { multi: false });
      };

      card.querySelector('.pcat-del-btn').onclick = async () => {
        const ok = await showModalConfirm({
          title: 'Remover do Catálogo',
          message: 'Remover "' + tpl.name + '" do Catálogo de Pins? Pins já posicionados nos mapas não serão afetados.',
          confirmText: 'Remover'
        });
        if (ok) {
          removePinCatalogTemplate(tpl.id);
          renderAll();
        }
      };

      gridEl.appendChild(card);
    });
  };

  const renderAll = () => {
    renderCategoryTabs();
    renderAlbumsBar();
    renderInlinePanel();
    renderGrid();
  };

  activeRefreshPopup = renderAll;

  document.getElementById('pcat-btn-new-pin').onclick = () => {
    activeInlinePanel = activeInlinePanel === 'create' ? null : 'create';
    renderInlinePanel();
  };

  document.getElementById('pcat-btn-from-map').onclick = () => {
    activeInlinePanel = activeInlinePanel === 'fromMap' ? null : 'fromMap';
    renderInlinePanel();
  };

  searchInp.oninput = () => {
    searchTerm = searchInp.value;
    renderGrid();
  };

  renderAll();

  // Posicionamento inicial e arraste da janela flutuante
  const isSmall = window.innerWidth <= 640;
  const popW = root.offsetWidth || Math.min(isSmall ? window.innerWidth - 16 : 620, window.innerWidth - 20);
  const initLeft = Math.max(8, Math.round((window.innerWidth - popW) / 2));
  root.style.left = initLeft + 'px';
  root.style.top = '66px';

  const dragHandle = document.getElementById('pcat-drag-handle');
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  const onDragStart = (e) => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
    dragging = true;
    const rect = root.getBoundingClientRect();
    dragOffX = e.clientX - rect.left;
    dragOffY = e.clientY - rect.top;
    dragHandle.setPointerCapture?.(e.pointerId);
  };
  const onDragMove = (e) => {
    if (!dragging) return;
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(60, window.innerHeight - 64);
    root.style.left = Math.max(8, Math.min(maxL, Math.round(e.clientX - dragOffX))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(e.clientY - dragOffY))) + 'px';
  };
  const onDragEnd = (e) => {
    if (!dragging) return;
    dragging = false;
    dragHandle.releasePointerCapture?.(e.pointerId);
  };

  dragHandle.addEventListener('pointerdown', onDragStart);
  dragHandle.addEventListener('pointermove', onDragMove);
  dragHandle.addEventListener('pointerup', onDragEnd);
  dragHandle.addEventListener('pointercancel', onDragEnd);

  const minBtn = document.getElementById('pcat-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 13);
    minBtn.title = minimized ? 'Expandir catálogo' : 'Minimizar catálogo';
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activePopupCleanup === close) activePopupCleanup = null;
    if (activeRefreshPopup === renderAll) activeRefreshPopup = null;
  };
  activePopupCleanup = close;

  document.getElementById('pcat-close-btn').onclick = close;
  document.getElementById('pcat-close-top').onclick = close;
}
// FIM DO PINCATALOG.JS
