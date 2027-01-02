/**
 * Módulo de Pin Itens (baús, pilhas de loot e itens soltos no mapa).
 * - Permite ao Mestre criar pins com itens do Catálogo 5e, itens rápidos, moedas e senha opcional.
 * - Permite aos jogadores soltar itens da mochila no mapa e pegar itens/moedas direto para o inventário.
 * - Integrado ao Multiplayer com validação no Host para impedir duplicação de loot.
 */

import {
  state,
  getSceneById,
  getActiveScene,
  addItemPin,
  updatePin,
  removePin,
  lootFromItemPin,
  isPinHiddenForRole
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';
import { openSavePinToCatalogModal } from './pinCatalog.js';
import { attachColorPicker } from './colorpicker.js';
import {
  drawPinIconMedallion,
  renderIconPicker,
  getIconMarkup,
  getDefaultIconForPin,
  getUiIcon
} from './icons.js';
import { acquireFloatingPopupRoot, setupPopupWindowBehavior } from './players.js';
import {
  openCatalogModal,
  unequipItemFromBody,
  getItemEquippedLocationLabel
} from './catalog.js';

const itemPinImageCache = new Map();
const sessionUnlockedItemPins = new Set();

window.addEventListener('vtt:media-arrived', (e) => {
  if (e.detail?.id) itemPinImageCache.delete(e.detail.id);
});

const COIN_DEFS = [
  ['cp', 'PC'],
  ['sp', 'PP'],
  ['ep', 'PE'],
  ['gp', 'PO'],
  ['pp', 'PL']
];

function getItemPinMetrics(grid) {
  const cell = Math.max(24, grid?.size || 70);
  const gridType = grid?.type || 'square-flat';
  const isHex = gridType === 'hex-flat' || gridType === 'hex-iso';
  const boxSize = cell * (isHex ? 0.48 : 0.56);
  return { boxSize, radius: boxSize / 2 };
}

function getCachedItemPinImage(imageId, onReady) {
  if (!imageId) return null;
  const cached = itemPinImageCache.get(imageId);
  if (cached) return cached.status === 'ready' ? cached.img : null;

  itemPinImageCache.set(imageId, { status: 'loading', img: null });
  getMediaRecord(imageId)
    .then((rec) => {
      if (!rec?.blob) return itemPinImageCache.set(imageId, { status: 'error', img: null });
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        itemPinImageCache.set(imageId, { status: 'ready', img });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        itemPinImageCache.set(imageId, { status: 'error', img: null });
      };
      img.src = url;
    })
    .catch(() => itemPinImageCache.set(imageId, { status: 'error', img: null }));
  return null;
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#f59e0b').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

async function getItemPreviewUrl(imageId) {
  if (!imageId) return null;
  const rec = await getMediaRecord(imageId);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

function getPinHeroImageId(pin) {
  if (pin?.imageId) return pin.imageId;
  if (Array.isArray(pin?.items) && pin.items.length === 1 && pin.items[0]?.imageId) {
    return pin.items[0].imageId;
  }
  return null;
}

function hasAnyCoins(coins) {
  if (!coins || typeof coins !== 'object') return false;
  return COIN_DEFS.some(([k]) => (Number(coins[k]) || 0) > 0);
}

function formatCoinsText(coins) {
  if (!coins || typeof coins !== 'object') return '';
  return COIN_DEFS
    .filter(([k]) => (Number(coins[k]) || 0) > 0)
    .map(([k, lbl]) => `${Number(coins[k])} ${lbl}`)
    .join(' • ');
}

function resolveReceiverPin(scene, preferredId = null) {
  if (!scene) return null;
  const chars = (scene.pins || []).filter((p) => p.type === 'player' || p.type === 'npc');
  if (preferredId) {
    const exact = chars.find((p) => p.id === preferredId);
    if (exact) return exact;
  }
  if (state.activePlayerPinId) {
    const own = chars.find((p) => p.id === state.activePlayerPinId);
    if (own) return own;
  }
  const players = chars.filter((p) => p.type === 'player' || p.roleTag === 'player');
  if (players.length === 1) return players[0];
  return null;
}

export function hitTestItemPin(worldX, worldY, scene) {
  const pins = (scene?.pins || []).filter((p) => p.type === 'item');
  if (!pins.length) return null;
  const { radius } = getItemPinMetrics(scene?.grid);
  const hitR = Math.max(radius * 1.28, 12);

  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i];
    if (isPinHiddenForRole(pin, state.role)) continue;
    if (Math.hypot(worldX - pin.x, worldY - pin.y) <= hitR) return pin;
  }
  return null;
}

export function drawItemPins(ctx, scene, _zoom, role, onImageReady) {
  const pins = (scene?.pins || []).filter((p) => p.type === 'item');
  if (!pins.length) return;

  const cell = Math.max(24, scene?.grid?.size || 70);
  const { boxSize, radius: r } = getItemPinMetrics(scene?.grid);

  for (const pin of pins) {
    if (isPinHiddenForRole(pin, role)) continue;

    const color = pin.color || '#f59e0b';
    const cx = pin.x;
    const cy = pin.y;
    const isHiddenGM = role === 'gm' && Boolean(pin.hidden);
    const itemsArr = Array.isArray(pin.items) ? pin.items : [];
    const totalCount = itemsArr.reduce((acc, it) => acc + Math.max(1, Number(it.qty) || 1), 0);
    const coinsPresent = hasAnyCoins(pin.coins);

    ctx.save();
    if (isHiddenGM) ctx.globalAlpha = 0.42;

    const heroImgId = getPinHeroImageId(pin);
    const customImg = heroImgId ? getCachedItemPinImage(heroImgId, onImageReady) : null;

    if (customImg) {
      const scale = Math.min(boxSize / customImg.width, boxSize / customImg.height);
      const dw = customImg.width * scale;
      const dh = customImg.height * scale;

      ctx.beginPath();
      ctx.ellipse(cx, cy + dh * 0.46, dw * 0.42, Math.max(2.5, r * 0.18), 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.fill();

      ctx.save();
      ctx.shadowColor = hexToRgba(color, 0.55);
      ctx.shadowBlur = r * 0.42;
      ctx.drawImage(customImg, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.92, r * 0.68, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.fill();

      drawPinIconMedallion(ctx, {
        x: cx,
        y: cy,
        radius: r,
        color,
        iconId: pin.iconId || getDefaultIconForPin(pin),
        onReady: onImageReady
      });
    }

    // Selo superior direito: cadeado (se tiver senha) ou contador de itens
    const hasPass = Boolean(pin.password && pin.password.trim());
    if (hasPass) {
      const unlocked = role === 'player' && sessionUnlockedItemPins.has(pin.id);
      const bx = cx + r * 0.72;
      const by = cy - r * 0.7;
      const br = r * 0.38;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = unlocked ? '#10b981' : '#1e293b';
      ctx.fill();
      ctx.strokeStyle = unlocked ? '#a7f3d0' : '#f8fafc';
      ctx.lineWidth = Math.max(0.8, r * 0.08);
      ctx.stroke();
      ctx.font = `${br * 1.05}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(unlocked ? '🔓' : '🔒', bx, by + br * 0.05);
    } else if (totalCount > 1 || (totalCount >= 1 && coinsPresent)) {
      const bx = cx + r * 0.72;
      const by = cy - r * 0.7;
      const br = r * 0.36;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.9, r * 0.08);
      ctx.stroke();
      ctx.font = `800 ${br * 1.05}px Inter, sans-serif`;
      ctx.fillStyle = '#fef3c7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(totalCount > 99 ? '99+' : String(totalCount), bx, by + br * 0.04);
    }

    // Nome abaixo do pin travado à escala do mapa
    if (pin.name) {
      const fs = cell * 0.15;
      ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(pin.name).width;
      const lw = tw + fs * 1.25;
      const lh = fs * 1.6;
      const lx = cx - lw / 2;
      const ly = cy + r * 1.14;

      ctx.beginPath();
      ctx.roundRect(lx, ly, lw, lh, lh / 2);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.86)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, 0.65);
      ctx.lineWidth = Math.max(0.8, cell * 0.016);
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.name, cx, ly + lh / 2 + fs * 0.04);
    }

    if (isHiddenGM) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.setLineDash([r * 0.28, r * 0.2]);
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(1.1, r * 0.1);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}

/**
 * Executa coleta (offline/GM direto no estado; Guest online pede validação atômica ao Mestre).
 */
async function executeLootAction({ sceneId, itemPinId, receiverPinId, itemIds = null, takeCoins = false }) {
  const isGuestOnline = document.body?.dataset?.netRole === 'guest';

  if (isGuestOnline) {
    return new Promise((resolve) => {
      const reqId = 'loot_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        window.removeEventListener('vtt:item-pin-loot-response', onResp);
        resolve({ ok: false, reason: 'timeout' });
      }, 6500);

      const onResp = (ev) => {
        if (ev.detail?.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener('vtt:item-pin-loot-response', onResp);
        resolve(ev.detail);
      };

      window.addEventListener('vtt:item-pin-loot-response', onResp);
      window.dispatchEvent(
        new CustomEvent('vtt:item-pin-loot-request', {
          detail: { reqId, sceneId, itemPinId, receiverPinId, itemIds, takeCoins }
        })
      );
    });
  }

  const res = lootFromItemPin(sceneId, itemPinId, { receiverPinId, itemIds, takeCoins });
  if (res.ok) {
    window.dispatchEvent(new CustomEvent('vtt:bag-updated', { detail: { sceneId, pinId: receiverPinId } }));
  }
  return res;
}

/**
 * Solta 1 unidade (ou o item único) da mochila do personagem direto no chão do mapa como Pin Item.
 */
export function dropBagItemToScene({ pin, sceneId, item, board, onDropped }) {
  if (!pin || !item) return null;
  const sc = getSceneById(sceneId) || getActiveScene();
  if (!sc) return null;

  const bagItems = Array.isArray(pin.bag?.items) ? pin.bag.items : [];
  const idx = bagItems.findIndex((it) => it.id === item.id);
  if (idx < 0) return null;

  const qty = Math.max(1, Number(item.qty) || 1);
  const droppedItem = JSON.parse(JSON.stringify(item));
  droppedItem.id = 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
  droppedItem.qty = 1;
  droppedItem.equipped = false;
  droppedItem.lit = false;

  if (qty > 1) {
    item.qty = qty - 1;
  } else {
    if (getItemEquippedLocationLabel(pin, item.id)) {
      unequipItemFromBody(pin, item.id);
    }
    bagItems.splice(idx, 1);
  }

  const cell = Math.max(24, Number(sc.grid?.size) || 70);
  const angle = Math.random() * Math.PI * 2;
  const dist = cell * 0.65;
  const dropX = Math.max(24, Math.min((sc.width || 1200) - 24, (pin.x || 300) + Math.cos(angle) * dist));
  const dropY = Math.max(24, Math.min((sc.height || 800) - 24, (pin.y || 300) + Math.sin(angle) * dist));

  const created = addItemPin(sc.id, {
    id: 'pin_item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name: droppedItem.name || 'Item',
    color: '#f59e0b',
    description: droppedItem.props || droppedItem.notes || 'Item solto no chão.',
    iconId: 'backpack',
    imageId: droppedItem.imageId || null,
    items: [droppedItem],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    removeWhenEmpty: true,
    isDropped: true,
    x: dropX,
    y: dropY
  });

  onDropped?.();
  if (board) board.requestRender();

  if (created) {
    const mediaIds = [created.imageId, droppedItem.imageId].filter(Boolean);
    window.dispatchEvent(
      new CustomEvent('vtt:item-pin-drop', {
        detail: { sceneId: sc.id, pin: created, mediaIds }
      })
    );
    showToast(`"${droppedItem.name}" solto no mapa!`);
  }
  return created;
}

/**
 * Visualizador Flutuante do Pin Itens (Mestre e Jogadores — sem bloquear o fundo).
 */
export async function openItemPinViewer({ pin, sceneId, board }) {
  const root = acquireFloatingPopupRoot();
  const isGM = state.role === 'gm';
  const scene = getSceneById(sceneId) || getActiveScene();
  const tempUrls = [];
  let closed = false;
  let busy = false;

  const getLivePin = () =>
    (getSceneById(sceneId)?.pins || []).find((p) => p.id === pin.id) || null;

  const heroImgId = getPinHeroImageId(pin);
  const heroUrl = await getItemPreviewUrl(heroImgId);
  if (heroUrl) tempUrls.push(heroUrl);

  const charsOnScene = (scene?.pins || []).filter((p) => p.type === 'player' || p.type === 'npc');
  let selectedReceiverId = resolveReceiverPin(scene)?.id || (isGM && charsOnScene[0]?.id) || '';

  const renderViewer = () => {
    const live = getLivePin();
    if (!live) {
      close();
      return;
    }

    const itemsArr = Array.isArray(live.items) ? live.items : [];
    const coins = live.coins || {};
    const coinsStr = formatCoinsText(coins);
    const hasPass = Boolean(live.password && live.password.trim());
    const needsPass = !isGM && hasPass && !sessionUnlockedItemPins.has(live.id);
    const color = live.color || '#f59e0b';
    const hasLoot = itemsArr.length > 0 || Boolean(coinsStr);

    const receiverSelectHtml = isGM && charsOnScene.length > 0
      ? '<label class="field" style="margin-bottom:6px;">' +
          '<span>Entregar itens para:</span>' +
          '<select id="item-v-receiver" class="modal-select">' +
            charsOnScene
              .map(
                (c) =>
                  '<option value="' + c.id + '"' + (c.id === selectedReceiverId ? ' selected' : '') + '>' +
                  (c.name || 'Personagem') +
                  (c.type === 'player' || c.roleTag === 'player' ? ' (Jogador)' : '') +
                  '</option>'
              )
              .join('') +
          '</select>' +
        '</label>'
      : '';

    root.innerHTML =
      '<div class="modal-card player-hub-card">' +
        '<div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">' +
          '<div class="pin-avatar" style="border-color:' + color + '; background:' + color + '22;">' +
            (heroUrl
              ? '<img src="' + heroUrl + '" alt="" />'
              : '<span class="pin-avatar-svg" style="color:' + color + '">' + getIconMarkup(live.iconId || getDefaultIconForPin(live), 22) + '</span>') +
          '</div>' +
          '<div class="pin-viewer-title">' +
            '<h3 id="item-v-title"></h3>' +
            '<div class="pin-badges">' +
              '<span class="mini-badge">Pin Itens</span>' +
              '<span class="mini-badge">' + itemsArr.length + (itemsArr.length === 1 ? ' item' : ' itens') + '</span>' +
              (coinsStr ? '<span class="mini-badge">' + coinsStr + '</span>' : '') +
              (hasPass ? '<span class="mini-badge badge-lock">' + (needsPass ? '🔒 Trancado' : '🔓 Destrancado') + '</span>' : '') +
            '</div>' +
          '</div>' +
          '<div class="player-hub-win-controls">' +
            '<button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
            '<button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
          '</div>' +
        '</div>' +

        '<div class="modal-scroll-body">' +
          (live.description?.trim() ? '<div class="pin-description-box" id="item-v-desc"></div>' : '') +
          (needsPass
            ? '<div class="pin-password-box">' +
                '<label class="field">' +
                  '<span>Este compartimento está trancado por senha</span>' +
                  '<input class="modal-input" id="item-v-pass" type="password" placeholder="Digite a senha..." />' +
                '</label>' +
                '<p id="item-v-pass-err" class="error-text hidden">Senha incorreta.</p>' +
                '<button type="button" class="btn btn-primary btn-sm" id="item-v-unlock">Destrancar</button>' +
              '</div>'
            : receiverSelectHtml +
              (coinsStr
                ? '<div class="scene-item" style="margin-bottom:8px;">' +
                    '<div class="macro-row-info"><strong>' + getUiIcon('coins', 13) + ' Moedas</strong><span class="hint-text">' + coinsStr + '</span></div>' +
                    '<button type="button" class="btn btn-primary btn-sm" id="item-v-take-coins">Pegar Moedas</button>' +
                  '</div>'
                : '') +
              '<div id="item-v-list" class="bag-items-list"></div>') +
        '</div>' +

        '<div class="modal-actions modal-actions-spread">' +
        '<div class="modal-actions-group">' +
            (isGM
              ? '<button type="button" class="btn btn-secondary btn-sm" id="item-v-edit">Editar</button>' +
                '<button type="button" class="btn btn-secondary btn-sm" id="item-v-save-cat" title="Salvar este Pin Itens no Catálogo de Pins">★ Catálogo</button>'
              : '') +
          '</div>' +
          '<div class="modal-actions-group">' +
            '<button type="button" class="btn btn-secondary btn-sm" id="pl-hub-close">Fechar</button>' +
            (!needsPass && hasLoot
              ? '<button type="button" class="btn btn-primary btn-sm" id="item-v-take-all">' + getUiIcon('backpack', 13) + '<span>Pegar Tudo</span></button>'
              : '') +
          '</div>' +
        '</div>' +
      '</div>';

    root.querySelector('#item-v-title').textContent = live.name || 'Itens';
    const descEl = root.querySelector('#item-v-desc');
    if (descEl) descEl.textContent = live.description;

    const closeTop = root.querySelector('#pl-hub-close-top');
    const closeBottom = root.querySelector('#pl-hub-close');
    if (closeTop) closeTop.onclick = close;
    if (closeBottom) closeBottom.onclick = close;

    const minBtn = root.querySelector('#pl-hub-minimize');
    if (minBtn) {
      minBtn.onclick = () => {
        const minimized = root.classList.toggle('minimized');
        minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 13);
      };
    }

    const editBtn = root.querySelector('#item-v-edit');
    if (editBtn) {
      editBtn.onclick = () => {
        close();
        openItemPinEditor({ mode: 'edit', sceneId, pin: live, board });
      };
    }

    const saveCatBtn = root.querySelector('#item-v-save-cat');
    if (saveCatBtn) {
      saveCatBtn.onclick = () => {
        openSavePinToCatalogModal({ pin: live, board });
      };
    }

    if (needsPass) {
      const passInp = root.querySelector('#item-v-pass');
      const errEl = root.querySelector('#item-v-pass-err');
      const tryUnlock = () => {
        if ((passInp.value || '').trim() === live.password.trim()) {
          sessionUnlockedItemPins.add(live.id);
          showToast(`"${live.name}" destrancado!`);
          renderViewer();
        } else {
          errEl.classList.remove('hidden');
          passInp.focus();
        }
      };
      root.querySelector('#item-v-unlock').onclick = tryUnlock;
      passInp.onkeydown = (e) => { if (e.key === 'Enter') tryUnlock(); };
      setTimeout(() => passInp.focus(), 20);
      return;
    }

    const recSel = root.querySelector('#item-v-receiver');
    if (recSel) {
      recSel.onchange = () => { selectedReceiverId = recSel.value; };
    }

    const getTargetReceiver = () => {
      const scNow = getSceneById(sceneId) || getActiveScene();
      const target = resolveReceiverPin(scNow, isGM ? selectedReceiverId : null);
      if (!target) {
        showToast(
          isGM
            ? 'Adicione pelo menos um personagem neste mapa para receber o item.'
            : 'Assuma ou crie seu personagem antes de pegar itens para a mochila.',
          'error'
        );
        return null;
      }
      return target;
    };

    const runLoot = async ({ itemIds = null, takeCoins = false }) => {
      if (busy) return;
      const target = getTargetReceiver();
      if (!target) return;
      busy = true;
      try {
        const res = await executeLootAction({
          sceneId,
          itemPinId: live.id,
          receiverPinId: target.id,
          itemIds,
          takeCoins
        });
        if (!res.ok) {
          showToast(
            res.reason === 'already-taken' || res.reason === 'empty'
              ? 'Este item já foi pego por outro jogador.'
              : 'Não foi possível coletar agora. Tente novamente.',
            'error'
          );
        } else {
          const parts = [];
          if (res.takenItems?.length) {
            parts.push(res.takenItems.map((it) => (it.qty > 1 ? `${it.qty}× ` : '') + it.name).join(', '));
          }
          const cTxt = formatCoinsText(res.takenCoins);
          if (cTxt) parts.push(cTxt);
          showToast(`${target.name} pegou: ${parts.join(' • ') || 'item'}!`);
        }
        if (board) board.requestRender();
        if (!closed) {
          if (res.pinRemoved || !getLivePin()) close();
          else renderViewer();
        }
      } finally {
        busy = false;
      }
    };

    const takeCoinsBtn = root.querySelector('#item-v-take-coins');
    if (takeCoinsBtn) {
      takeCoinsBtn.onclick = () => runLoot({ itemIds: [], takeCoins: true });
    }

    const takeAllBtn = root.querySelector('#item-v-take-all');
    if (takeAllBtn) {
      takeAllBtn.onclick = () => runLoot({ itemIds: null, takeCoins: true });
    }

    const listEl = root.querySelector('#item-v-list');
    if (!itemsArr.length) {
      listEl.innerHTML = coinsStr
        ? ''
        : '<p class="hint-text">Nenhum item dentro deste pin no momento.</p>';
    } else {
      itemsArr.forEach((it) => {
        const qty = Math.max(1, Number(it.qty) || 1);
        const meta = [];
        if (it.damage) meta.push(it.damage + (it.damageType ? ' ' + it.damageType : ''));
        if (it.acBase) meta.push('CA ' + it.acBase);
        else if (it.acBonus) meta.push('+' + it.acBonus + ' CA');
        if (Number(it.weight) > 0) meta.push((qty * Number(it.weight)).toFixed(1).replace('.', ',') + ' kg');
        if (it.props) meta.push(it.props);

        const row = document.createElement('div');
        row.className = 'scene-item bag-item-row';
        row.innerHTML =
          '<div class="macro-row-info">' +
            '<strong></strong>' +
            '<span class="hint-text"></span>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-sm itv-take-one">Pegar</button>';

        row.querySelector('strong').textContent = (qty > 1 ? qty + '× ' : '') + (it.name || 'Item');
        row.querySelector('.hint-text').textContent = meta.join(' • ') || 'Item';
        row.querySelector('.itv-take-one').onclick = () => runLoot({ itemIds: [it.id], takeCoins: false });
        listEl.appendChild(row);
      });
    }
  };

  const onSync = () => {
    if (!closed) renderViewer();
  };
  window.addEventListener('vtt:remote-sync', onSync);

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  // Render inicial antes de registrar arraste (garante #pl-hub-drag-handle presente)
  let close = () => {};
  renderViewer();

  close = setupPopupWindowBehavior({
    root,
    pin,
    board,
    isGM,
    onExtraCleanup: () => {
      closed = true;
      window.removeEventListener('vtt:remote-sync', onSync);
      tempUrls.forEach((u) => URL.revokeObjectURL(u));
    }
  });
  // Rebind fechar com a função real de cleanup
  const cTop = root.querySelector('#pl-hub-close-top');
  const cBot = root.querySelector('#pl-hub-close');
  if (cTop) cTop.onclick = close;
  if (cBot) cBot.onclick = close;
}

/**
 * Editor Flutuante de Criação/Edição do Pin Itens (Mestre).
 */
export async function openItemPinEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = acquireFloatingPopupRoot();
  const isEdit = mode === 'edit' && Boolean(pin);
  const tempUrls = [];

  let draftIconId = isEdit ? pin.iconId || getDefaultIconForPin(pin) : 'backpack';
  let draftImageId = isEdit ? pin.imageId || null : null;
  let draftImageUrl = await getItemPreviewUrl(draftImageId);
  if (draftImageUrl) tempUrls.push(draftImageUrl);

  const draftItems = isEdit && Array.isArray(pin.items) ? JSON.parse(JSON.stringify(pin.items)) : [];
  const draftCoins = {
    cp: Number(pin?.coins?.cp) || 0,
    sp: Number(pin?.coins?.sp) || 0,
    ep: Number(pin?.coins?.ep) || 0,
    gp: Number(pin?.coins?.gp) || 0,
    pp: Number(pin?.coins?.pp) || 0
  };

  const coinsInputsHtml = COIN_DEFS
    .map(
      ([k, lbl]) =>
        '<label class="bag-coin-chip"><span>' + lbl + '</span>' +
          '<input class="modal-input ited-coin-inp" data-coin="' + k + '" type="number" min="0" value="' + draftCoins[k] + '" />' +
        '</label>'
    )
    .join('');

  root.innerHTML =
    '<div class="modal-card player-hub-card">' +
      '<div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover">' +
        '<div class="pin-avatar" style="border-color:var(--accent-bright); background:var(--accent-soft);">' +
          '<span class="pin-avatar-svg" style="color:var(--accent-bright)">' + getUiIcon('backpack', 20) + '</span>' +
        '</div>' +
        '<div class="pin-viewer-title">' +
          '<h3>' + (isEdit ? 'Editar Pin Itens' : 'Novo Pin Itens') + '</h3>' +
          '<div class="pin-badges"><span class="mini-badge">Baú / Loot / Item no Mapa</span></div>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="modal-scroll-body">' +
        '<div class="field-grid-2">' +
          '<label class="field">' +
            '<span>Nome do Pin</span>' +
            '<input class="modal-input" id="ited-name" type="text" placeholder="Ex.: Baú de Ferro / Espada no Chão" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Senha (opcional)</span>' +
            '<input class="modal-input" id="ited-pass" type="text" maxlength="20" placeholder="Livre se vazio" />' +
          '</label>' +
        '</div>' +

        '<label class="field field-inline">' +
          '<span>Cor do Pin</span>' +
          '<input type="color" id="ited-color" />' +
        '</label>' +

        '<label class="field">' +
          '<span>Descrição (opcional)</span>' +
          '<textarea class="modal-textarea" id="ited-desc" rows="2" placeholder="Detalhes do baú, mochila ou objeto..."></textarea>' +
        '</label>' +

        '<div class="dnd-card">' +
          '<div class="dnd-card-title dnd-title-spread">' +
            '<span>Itens Armazenados (<strong id="ited-count">0</strong>)</span>' +
            '<button type="button" class="btn btn-primary btn-sm" id="ited-open-cat">' + getUiIcon('swords', 12) + '<span>+ Catálogo 5e</span></button>' +
          '</div>' +
          '<div class="bag-add-row" style="margin-bottom:6px;">' +
            '<input class="modal-input" id="ited-q-name" type="text" placeholder="Item rápido (ex.: Chave Antiga)" />' +
            '<input class="modal-input" id="ited-q-qty" type="number" min="1" value="1" placeholder="Qtd" />' +
            '<input class="modal-input" id="ited-q-weight" type="number" min="0" step="0.1" placeholder="kg" />' +
            '<button type="button" class="btn btn-secondary btn-sm" id="ited-q-add">' + getUiIcon('plus', 12) + '</button>' +
          '</div>' +
          '<div id="ited-items-list" class="bag-items-list"></div>' +
          '<div class="bag-coins-inline" style="margin-top:8px;">' +
            '<span class="bag-coins-ico" title="Moedas no Pin">' + getUiIcon('coins', 12) + '</span>' +
            '<div class="bag-coins-grid">' + coinsInputsHtml + '</div>' +
          '</div>' +
        '</div>' +

        '<div class="media-upload-card">' +
          '<div class="media-thumb doc-thumb-checkered" id="ited-img-prev"></div>' +
          '<div class="media-upload-info">' +
            '<strong>Imagem do Pin (opcional)</strong>' +
            '<span class="hint-text" id="ited-img-status"></span>' +
            '<div class="btn-row">' +
              '<button type="button" class="btn btn-primary btn-sm" id="ited-img-up">Escolher</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-sm" id="ited-img-clr">Remover</button>' +
              '<input type="file" id="ited-img-file" accept="image/*" hidden />' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<details class="dnd-extra-details">' +
          '<summary>Ícone Exclusivo (usado sem imagem)</summary>' +
          '<div id="ited-icon-picker" style="margin-top:6px;"></div>' +
        '</details>' +

        '<label class="checkbox-row">' +
          '<input type="checkbox" id="ited-rem-empty" />' +
          '<span>Remover pin do mapa automaticamente quando todos os itens forem pegos</span>' +
        '</label>' +
      '</div>' +

      '<div class="modal-actions modal-actions-spread">' +
        '<div>' + (isEdit ? '<button type="button" class="btn btn-danger-ghost btn-sm" id="ited-del">Excluir Pin</button>' : '') + '</div>' +
        '<div class="modal-actions-group">' +
          '<button type="button" class="btn btn-secondary btn-sm" id="pl-hub-close">Cancelar</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="ited-save">' + (isEdit ? 'Salvar Alterações' : 'Criar Pin Itens') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const nameInp = root.querySelector('#ited-name');
  const passInp = root.querySelector('#ited-pass');
  const colorInp = root.querySelector('#ited-color');
  const descInp = root.querySelector('#ited-desc');
  const remEmptyChk = root.querySelector('#ited-rem-empty');
  const itemsListEl = root.querySelector('#ited-items-list');
  const countEl = root.querySelector('#ited-count');
  const imgPrev = root.querySelector('#ited-img-prev');
  const imgStatus = root.querySelector('#ited-img-status');

  nameInp.value = isEdit ? pin.name || '' : 'Baú / Itens';
  passInp.value = isEdit ? pin.password || '' : '';
  colorInp.value = isEdit ? pin.color || '#f59e0b' : '#f59e0b';
  descInp.value = isEdit ? pin.description || '' : '';
  remEmptyChk.checked = isEdit ? pin.removeWhenEmpty !== false : true;
  attachColorPicker(colorInp);

  renderIconPicker(root.querySelector('#ited-icon-picker'), {
    selectedId: draftIconId,
    defaultCategory: 'local',
    onChange: (id) => (draftIconId = id)
  });

  const renderImgPrev = () => {
    imgPrev.innerHTML = draftImageUrl
      ? '<img src="' + draftImageUrl + '" alt="" />'
      : '<span class="thumb-empty">ITEM</span>';
    imgStatus.textContent = draftImageUrl
      ? 'Imagem personalizada ativa.'
      : 'Sem imagem — usa o ícone ou a imagem do item único.';
  };
  renderImgPrev();

  const renderDraftItems = () => {
    countEl.textContent = String(draftItems.length);
    itemsListEl.innerHTML = '';
    if (!draftItems.length) {
      itemsListEl.innerHTML = '<p class="hint-text">Adicione itens pelo <strong>Catálogo 5e</strong> ou pelo campo rápido acima.</p>';
      return;
    }
    draftItems.forEach((it, idx) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const row = document.createElement('div');
      row.className = 'scene-item bag-item-row';
      row.innerHTML =
        '<div class="macro-row-info"><strong></strong><span class="hint-text"></span></div>' +
        '<div class="bag-row-controls">' +
          '<button type="button" class="mini-btn ited-dec">' + getUiIcon('minus', 11) + '</button>' +
          '<span class="bag-qty-pill">' + qty + '</span>' +
          '<button type="button" class="mini-btn ited-inc">' + getUiIcon('plus', 11) + '</button>' +
          '<button type="button" class="mini-btn ited-rem" title="Remover">' + getUiIcon('trash', 11) + '</button>' +
        '</div>';
      row.querySelector('strong').textContent = it.name || 'Item';
      row.querySelector('.hint-text').textContent = it.damage || (it.acBase ? 'CA ' + it.acBase : it.props || 'Item');
      row.querySelector('.ited-dec').onclick = () => { it.qty = Math.max(1, qty - 1); renderDraftItems(); };
      row.querySelector('.ited-inc').onclick = () => { it.qty = qty + 1; renderDraftItems(); };
      row.querySelector('.ited-rem').onclick = () => { draftItems.splice(idx, 1); renderDraftItems(); };
      itemsListEl.appendChild(row);
    });
  };
  renderDraftItems();

  root.querySelector('#ited-open-cat').onclick = () => {
    openCatalogModal({
      pin: null,
      board,
      onAddToBag: (bagItem) => {
        draftItems.push({ ...bagItem, equipped: false, lit: false });
        renderDraftItems();
        showToast(`"${bagItem.name}" adicionado ao Pin!`);
      }
    });
  };

  root.querySelector('#ited-q-add').onclick = () => {
    const qName = root.querySelector('#ited-q-name').value.trim();
    const qQty = Math.max(1, Number(root.querySelector('#ited-q-qty').value) || 1);
    const qWeight = Math.max(0, Number(root.querySelector('#ited-q-weight').value) || 0);
    if (!qName) {
      showToast('Digite o nome do item.', 'error');
      return;
    }
    draftItems.push({
      id: 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      name: qName,
      category: 'gear',
      slotType: 'bag',
      qty: qQty,
      weight: qWeight,
      equipped: false
    });
    root.querySelector('#ited-q-name').value = '';
    root.querySelector('#ited-q-qty').value = '1';
    root.querySelector('#ited-q-weight').value = '';
    renderDraftItems();
  };

  root.querySelectorAll('.ited-coin-inp').forEach((inp) => {
    inp.oninput = () => {
      draftCoins[inp.dataset.coin] = Math.max(0, Number(inp.value) || 0);
    };
  });

  const fileInp = root.querySelector('#ited-img-file');
  root.querySelector('#ited-img-up').onclick = () => fileInp.click();
  fileInp.onchange = async (e) => {
    const file = e.target.files?.[0];
    fileInp.value = '';
    if (!file) return;
    try {
      const media = await compressImage(file, { maxSide: 512, quality: 0.88 });
      await saveMediaRecord(media);
      draftImageId = media.id;
      itemPinImageCache.delete(media.id);
      draftImageUrl = URL.createObjectURL(media.blob);
      tempUrls.push(draftImageUrl);
      renderImgPrev();
      showToast(`Imagem salva (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao processar imagem.', 'error');
    }
  };
  root.querySelector('#ited-img-clr').onclick = () => {
    draftImageId = null;
    draftImageUrl = null;
    renderImgPrev();
  };

  const close = setupPopupWindowBehavior({
    root,
    pin: pin || position || { x: 0, y: 0 },
    board,
    isGM: true,
    onExtraCleanup: () => {
      tempUrls.forEach((u) => URL.revokeObjectURL(u));
    }
  });

  const delBtn = root.querySelector('#ited-del');
  if (delBtn) {
    delBtn.onclick = async () => {
      const ok = await showModalConfirm({
        title: 'Excluir Pin Itens',
        message: `Remover "${pin.name}" e os itens dentro dele deste mapa?`,
        confirmText: 'Excluir'
      });
      if (ok) {
        close();
        removePin(sceneId, pin.id);
        board?.requestRender();
        showToast(`Pin "${pin.name}" removido.`);
      }
    };
  }

  root.querySelector('#ited-save').onclick = () => {
    const cleanName = nameInp.value.trim() || (draftItems.length === 1 ? draftItems[0].name : 'Baú / Itens');
    const payload = {
      name: cleanName,
      color: colorInp.value,
      description: descInp.value.trim(),
      password: passInp.value.trim(),
      iconId: draftIconId,
      imageId: draftImageId,
      items: JSON.parse(JSON.stringify(draftItems)),
      coins: { ...draftCoins },
      removeWhenEmpty: remEmptyChk.checked
    };

    if (isEdit) {
      updatePin(sceneId, pin.id, payload);
      showToast(`Pin "${cleanName}" atualizado.`);
    } else {
      addItemPin(sceneId, {
        ...payload,
        x: position?.x ?? 400,
        y: position?.y ?? 300
      });
      showToast(`Pin Itens "${cleanName}" criado!`);
    }
    close();
    board?.requestRender();
  };

  nameInp.focus();
  nameInp.select();
}
// FIM DO ITEMS.JS
