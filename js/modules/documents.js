/**
 * Módulo de Pin Documento e Inventário do Jogador.
 * Suporta imagens .png com transparência preservada, visualização em tela cheia
 * e envio direto ao inventário via botão "Guardar".
 */

import {
  state,
  getSceneById,
  getActiveScene,
  addDocumentPin,
  updatePin,
  removePin,
  addToInventory,
  removeFromInventory,
  isDocumentInInventory,
  isPinHiddenForRole
} from '../core/state.js';
import { formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';
import { attachColorPicker } from './colorpicker.js';
import { drawPinIconMedallion, renderIconPicker, getIconMarkup, getDefaultIconForPin, getUiIcon } from './icons.js';
import { acquireFloatingPopupRoot, setupPopupWindowBehavior } from './players.js';

const docImageCache = new Map();
window.addEventListener('vtt:media-arrived', (e) => {
  if (e.detail?.id) docImageCache.delete(e.detail.id);
});

function getDocGridMetrics(grid) {
  const cell = Math.max(24, grid?.size || 70);
  const gridType = grid?.type || 'square-flat';
  const isHex = gridType === 'hex-flat' || gridType === 'hex-iso';
  // Metade de uma célula padrão de 1,5m (quadrado: 0.5; hexágono: 0.5 * 0.866)
  const boxSize = cell * (isHex ? 0.433 : 0.5);
  return {
    boxSize,
    radius: boxSize / 2
  };
}

function getCachedDocImage(imageId, onReady) {
  if (!imageId) return null;
  const cached = docImageCache.get(imageId);
  if (cached) return cached.status === 'ready' ? cached.img : null;

  docImageCache.set(imageId, { status: 'loading', img: null });
  getMediaRecord(imageId)
    .then((rec) => {
      if (!rec?.blob) return docImageCache.set(imageId, { status: 'error', img: null });
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        docImageCache.set(imageId, { status: 'ready', img });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        docImageCache.set(imageId, { status: 'error', img: null });
      };
      img.src = url;
    })
    .catch(() => docImageCache.set(imageId, { status: 'error', img: null }));
  return null;
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#d4a64f').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

/**
 * Processa imagem do documento preservando transparência de arquivos .png.
 * PNGs leves são mantidos originais; imagens maiores são redimensionadas mantendo canal alfa.
 */
async function processDocumentImage(file) {
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  const imgUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao ler imagem.'));
      el.src = imgUrl;
    });

    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Mantém PNG original intacto quando já está em tamanho adequado
    if (isPng && scale === 1 && file.size <= 900 * 1024) {
      return {
        id,
        blob: file,
        mimeType: 'image/png',
        width,
        height,
        originalSize: file.size,
        compressedSize: file.size
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height); // Preserva transparência do .png
    ctx.drawImage(img, 0, 0, width, height);

    const targetMime = isPng ? 'image/png' : 'image/webp';
    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), targetMime, isPng ? undefined : 0.88)
    );

    const finalBlob = blob || file;
    return {
      id,
      blob: finalBlob,
      mimeType: finalBlob.type || targetMime,
      width,
      height,
      originalSize: file.size,
      compressedSize: finalBlob.size
    };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

async function getDocPreviewUrl(imageId) {
  if (!imageId) return null;
  const rec = await getMediaRecord(imageId);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

export function hitTestDocumentPin(worldX, worldY, scene, zoom) {
  const docs = (scene?.pins || []).filter((p) => p.type === 'document');
  if (!docs.length) return null;
  const { radius } = getDocGridMetrics(scene?.grid);
  const hitR = Math.max(radius * 1.25, 10);

    for (let i = docs.length - 1; i >= 0; i--) {
    const pin = docs[i];
    if (isPinHiddenForRole(pin, state.role)) continue;
    if (state.role !== 'gm' && pin.hideAfterCollect && pin.collected) continue;
    if (Math.hypot(worldX - pin.x, worldY - pin.y) <= hitR) return pin;
  }
  return null;
}

export function drawDocumentPins(ctx, scene, _zoom, role, onImageReady) {
  const docs = (scene?.pins || []).filter((p) => p.type === 'document');
  if (!docs.length) return;

  const cell = Math.max(24, scene?.grid?.size || 70);
  const { boxSize, radius: r } = getDocGridMetrics(scene?.grid);

  for (const pin of docs) {
    if (isPinHiddenForRole(pin, role)) continue;
    if (role !== 'gm' && pin.hideAfterCollect && pin.collected) continue;

    const color = pin.color || '#d4a64f';
    const cx = pin.x;
    const cy = pin.y;
    const isHiddenGM = role === 'gm' && Boolean(pin.hidden);

    ctx.save();
    if (isHiddenGM || (role === 'gm' && pin.hideAfterCollect && pin.collected)) {
      ctx.globalAlpha = 0.42;
    }

    const customImg = pin.imageId ? getCachedDocImage(pin.imageId, onImageReady) : null;

    if (customImg) {
      const scale = Math.min(boxSize / customImg.width, boxSize / customImg.height);
      const dw = customImg.width * scale;
      const dh = customImg.height * scale;

      ctx.beginPath();
      ctx.ellipse(cx, cy + dh * 0.46, dw * 0.42, Math.max(2.5, r * 0.18), 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.fill();

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.46)';
      ctx.shadowBlur = r * 0.35;
      ctx.shadowOffsetY = r * 0.12;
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

    // Selo discreto se já foi guardado no inventário (escala de mundo)
    if (isDocumentInInventory(pin.id)) {
      const bx = cx + r * 0.72;
      const by = cy - r * 0.7;
      const br = r * 0.36;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.8, r * 0.08);
      ctx.stroke();
      ctx.font = `800 ${br * 1.15}px sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓', bx, by + br * 0.05);
    }

    // Nome abaixo do pin (100% travado à escala do mapa)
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
 * Visualizador do Pin Documento (funciona tanto clicando no mapa quanto abrindo do Inventário).
 */
export async function openDocumentViewer({ pin, sceneId = null, board = null, fromInventory = false }) {
  const root = acquireFloatingPopupRoot();
  const isGM = state.role === 'gm';
  const docKey = fromInventory ? pin.sourcePinId || pin.id : pin.id;
  const alreadySaved = fromInventory ? true : isDocumentInInventory(docKey);
  const imgUrl = await getDocPreviewUrl(pin.imageId);

  root.innerHTML = `
    <div class="modal-card player-hub-card">
      <div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">
        <div class="pin-avatar doc-avatar" style="border-color:${pin.color || '#d4a64f'}; background:${pin.color || '#d4a64f'}22;">
          <span class="pin-avatar-svg" style="color:${pin.color || '#d4a64f'}">${getIconMarkup(pin.iconId || getDefaultIconForPin(pin), 22)}</span>
        </div>
        <div class="pin-viewer-title">
          <h3></h3>
          <div class="pin-badges">
            <span class="mini-badge">Pin Documento</span>
            ${alreadySaved ? `<span class="mini-badge badge-ally">✓ No Inventário</span>` : ''}
          </div>
        </div>
        <div class="player-hub-win-controls">
          <button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">${getUiIcon('minus', 13)}</button>
          <button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">${getUiIcon('close', 13)}</button>
        </div>
      </div>

      <div class="modal-scroll-body">
        ${
          imgUrl
            ? `<div class="doc-image-stage" id="doc-image-stage" title="Clique para ampliar ou reduzir">
                 <img src="${imgUrl}" alt="" />
               </div>`
            : ''
        }
        <div class="pin-description-box" id="doc-view-desc"></div>
      </div>

      <div class="modal-actions modal-actions-spread">
        <div class="modal-actions-group">
          ${
            !fromInventory && isGM
              ? `<button class="btn btn-secondary btn-sm" id="doc-v-edit">Editar</button>`
              : ''
          }
                    ${
            fromInventory
              ? `<button class="btn btn-primary btn-sm" id="doc-v-drop-map">Soltar no Mapa</button>
                 <button class="btn btn-danger-ghost btn-sm" id="doc-v-del-inv">Descartar</button>`
              : ''
          }
        </div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary btn-sm" id="doc-v-close">${fromInventory ? 'Voltar' : 'Fechar'}</button>
          ${
            !fromInventory
              ? alreadySaved
                ? `<button class="btn btn-primary btn-sm" id="doc-v-open-inv"><svg class="ui-svg-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/></svg><span>Abrir Inventário</span></button>`
                : `<button class="btn btn-primary btn-sm" id="doc-v-store">Guardar</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('.pin-viewer-title h3').textContent = pin.name || 'Documento';
  const descEl = document.getElementById('doc-view-desc');
  if (pin.description?.trim()) {
    descEl.textContent = pin.description;
  } else {
    descEl.textContent = 'Sem descrição registrada.';
    descEl.classList.add('empty');
  }

  const imgStage = document.getElementById('doc-image-stage');
  if (imgStage) {
    imgStage.onclick = () => imgStage.classList.toggle('expanded');
  }

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const close = setupPopupWindowBehavior({
    root,
    pin: pin || { x: 0, y: 0 },
    board: fromInventory ? null : board,
    isGM,
    onExtraCleanup: () => {
      if (imgUrl) URL.revokeObjectURL(imgUrl);
    }
  });

  document.getElementById('doc-v-close').onclick = () => {
    close();
    if (fromInventory) openInventoryModal({ board });
  };

  const editBtn = document.getElementById('doc-v-edit');
  if (editBtn && sceneId) {
    editBtn.onclick = () => {
      close();
      openDocumentEditor({ mode: 'edit', sceneId, pin, board });
    };
  }

    const storeBtn = document.getElementById('doc-v-store');
  if (storeBtn) {
    storeBtn.onclick = () => {
      const added = addToInventory({
        sourcePinId: pin.id,
        sceneId,
        type: 'document',
        name: pin.name || 'Documento',
        description: pin.description || '',
        iconId: pin.iconId || getDefaultIconForPin(pin),
        imageId: pin.imageId || null,
        color: pin.color || '#d4a64f'
      });

      if (sceneId) {
        updatePin(sceneId, pin.id, { collected: true });
      }
      if (board) board.requestRender();

      if (added) {
        showToast(`"${pin.name}" guardado no inventário!`);
      } else {
        showToast(`"${pin.name}" já está no inventário.`);
      }
      close();
    };
  }

  const openInvBtn = document.getElementById('doc-v-open-inv');
  if (openInvBtn) {
    openInvBtn.onclick = () => {
      close();
      openInventoryModal({ board });
    };
  }

    const dropMapBtn = document.getElementById('doc-v-drop-map');
  if (dropMapBtn) {
    dropMapBtn.onclick = () => {
      const sc = getActiveScene();
      if (!sc) return;

      const ownerPin = state.activePlayerPinId
        ? (sc.pins || []).find((p) => p.id === state.activePlayerPinId)
        : null;
      const cell = Math.max(24, Number(sc.grid?.size) || 70);
      const ang = Math.random() * Math.PI * 2;
      const dropX = ownerPin
        ? Math.max(24, Math.min((sc.width || 1200) - 24, ownerPin.x + Math.cos(ang) * cell * 0.65))
        : (sc.width || 1200) / 2;
      const dropY = ownerPin
        ? Math.max(24, Math.min((sc.height || 800) - 24, ownerPin.y + Math.sin(ang) * cell * 0.65))
        : (sc.height || 800) / 2;

      removeFromInventory(pin.id);

      const existing = pin.sourcePinId
        ? (sc.pins || []).find((p) => p.id === pin.sourcePinId && p.type === 'document')
        : null;

      let droppedPin;
      if (existing) {
        updatePin(sc.id, existing.id, {
          x: dropX,
          y: dropY,
          collected: false,
          hidden: false,
          hideAfterCollect: true
        });
        droppedPin = existing;
      } else {
        droppedPin = addDocumentPin(sc.id, {
          id: 'pin_doc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          name: pin.name || 'Documento',
          color: pin.color || '#d4a64f',
          description: pin.description || '',
          iconId: pin.iconId || getDefaultIconForPin(pin),
          imageId: pin.imageId || null,
          hideAfterCollect: true,
          collected: false,
          hidden: false,
          x: dropX,
          y: dropY
        });
      }

      if (droppedPin) {
        window.dispatchEvent(
          new CustomEvent('vtt:doc-drop', {
            detail: {
              sceneId: sc.id,
              pin: droppedPin,
              reusedExisting: Boolean(existing),
              mediaIds: droppedPin.imageId ? [droppedPin.imageId] : []
            }
          })
        );
      }

      if (board) board.requestRender();
      showToast(`"${pin.name || 'Documento'}" solto no mapa!`);
      close();
    };
  }

  const delInvBtn = document.getElementById('doc-v-del-inv');
  if (delInvBtn) {
    delInvBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: 'Descartar do Inventário',
        message: `Remover "${pin.name}" do inventário do jogador?`,
        confirmText: 'Descartar'
      });
      if (ok) {
        removeFromInventory(pin.id);
        if (pin.sceneId && pin.sourcePinId) {
          updatePin(pin.sceneId, pin.sourcePinId, { collected: false });
        }
        if (board) board.requestRender();
        showToast(`"${pin.name}" removido do inventário.`);
      }
      openInventoryModal({ board });
    };
  }
}

/**
 * Editor de criação/edição do Pin Documento (Mestre).
 */
export async function openDocumentEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = document.getElementById('modal-root');
  const isEdit = mode === 'edit' && Boolean(pin);

  let draftIconId = isEdit ? pin.iconId || getDefaultIconForPin(pin) : 'scroll';
  let draftImageId = isEdit ? pin.imageId || null : null;
  let draftImageUrl = await getDocPreviewUrl(draftImageId);
  const tempUrls = draftImageUrl ? [draftImageUrl] : [];

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <h3>${isEdit ? 'Editar Pin Documento' : 'Novo Pin Documento'}</h3>
      <div class="modal-scroll-body">
        <div class="field">
          <span>Ícone Exclusivo (usado quando não há imagem)</span>
          <div id="doc-ed-icon-picker"></div>
        </div>

        <label class="field">
          <span>Descrição / Texto do Documento</span>
          <input class="modal-input" id="doc-ed-name" type="text" placeholder="Ex.: Carta Lacrada / Mapa do Tesouro" />
        </label>

        <label class="field field-inline">
          <span>Cor do Pin</span>
          <input type="color" id="doc-ed-color" />
        </label>

        <label class="field">
          <span>Descrição / Texto do Documento</span>
          <textarea class="modal-textarea" id="doc-ed-desc" rows="4" placeholder="Conteúdo, pistas ou anotações do documento..."></textarea>
        </label>

        <div class="media-upload-card">
          <div class="media-thumb media-thumb-wide doc-thumb-checkered" id="doc-ed-img-preview"></div>
          <div class="media-upload-info">
            <strong>Imagem do Documento (PNG, WebP, JPG)</strong>
            <span class="hint-text" id="doc-ed-img-status"></span>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="btn-upload-doc-img">Escolher Imagem</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-doc-img">Remover</button>
              <input type="file" id="input-upload-doc-img" accept="image/png,image/webp,image/jpeg,image/*" hidden />
            </div>
          </div>
        </div>

        <label class="checkbox-row">
          <input type="checkbox" id="doc-ed-hide-collect" />
          <span>Ocultar do mapa para jogadores após clicar em "Guardar"</span>
        </label>
      </div>

      <div class="modal-actions modal-actions-spread">
        <div>${isEdit ? `<button class="btn btn-danger-ghost" id="doc-ed-delete">Excluir Pin</button>` : ''}</div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="doc-ed-cancel">Cancelar</button>
          <button class="btn btn-primary" id="doc-ed-save">${isEdit ? 'Salvar Alterações' : 'Criar Documento'}</button>
        </div>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const nameInput = document.getElementById('doc-ed-name');
  const colorInput = document.getElementById('doc-ed-color');
  const descInput = document.getElementById('doc-ed-desc');
  const hideCheck = document.getElementById('doc-ed-hide-collect');
  const imgPreview = document.getElementById('doc-ed-img-preview');
  const imgStatus = document.getElementById('doc-ed-img-status');

  nameInput.value = isEdit ? pin.name : `Documento ${(getSceneById(sceneId)?.pins?.length || 0) + 1}`;
  colorInput.value = isEdit ? pin.color || '#d4a64f' : '#d4a64f';
    attachColorPicker(colorInput);
  renderIconPicker(document.getElementById('doc-ed-icon-picker'), {
    selectedId: draftIconId,
    defaultCategory: 'document',
    onChange: (id) => (draftIconId = id)
  });
  descInput.value = isEdit ? pin.description || '' : '';
  hideCheck.checked = isEdit ? Boolean(pin.hideAfterCollect) : false;

  const renderPreview = () => {
    imgPreview.innerHTML = draftImageUrl
      ? `<img src="${draftImageUrl}" alt="" />`
      : `<span class="thumb-empty">DOC</span>`;
    imgStatus.textContent = draftImageUrl
      ? 'Imagem pronta (transparência .png preservada).'
      : 'Opcional: suba uma imagem, carta, selo ou pergaminho.';
  };
  renderPreview();

  const fileInput = document.getElementById('input-upload-doc-img');
  document.getElementById('btn-upload-doc-img').onclick = () => fileInput.click();
  fileInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const media = await processDocumentImage(file);
      await saveMediaRecord(media);
      draftImageId = media.id;
      draftImageUrl = URL.createObjectURL(media.blob);
      tempUrls.push(draftImageUrl);
      renderPreview();
      showToast(`Imagem do documento salva (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao carregar imagem do documento.', 'error');
    }
  };

  document.getElementById('btn-clear-doc-img').onclick = () => {
    draftImageId = null;
    draftImageUrl = null;
    renderPreview();
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('doc-ed-cancel').onclick = close;

  const delBtn = document.getElementById('doc-ed-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: 'Excluir Pin Documento',
        message: `Deseja remover "${pin.name}" deste mapa?`,
        confirmText: 'Excluir'
      });
      if (ok) {
        removePin(sceneId, pin.id);
        board.requestRender();
        showToast(`Documento "${pin.name}" removido.`);
      }
    };
  }

  document.getElementById('doc-ed-save').onclick = () => {
    const payload = {
      name: nameInput.value.trim() || 'Documento sem título',
      color: colorInput.value,
      description: descInput.value.trim(),
      iconId: draftIconId,
      imageId: draftImageId,
      hideAfterCollect: hideCheck.checked
    };

    if (isEdit) {
      updatePin(sceneId, pin.id, payload);
      showToast(`Documento "${payload.name}" atualizado.`);
    } else {
      addDocumentPin(sceneId, {
        ...payload,
        x: position?.x ?? 400,
        y: position?.y ?? 300
      });
      showToast(`Pin Documento "${payload.name}" criado!`);
    }

    close();
    board.requestRender();
  };

  nameInput.focus();
  nameInput.select();
}

/**
 * Modal do Inventário do Jogador (exibe todos os documentos guardados).
 */
export async function openInventoryModal({ board = null } = {}) {
  const root = acquireFloatingPopupRoot();
  const items = Array.isArray(state.inventory) ? state.inventory : [];
  const tempUrls = [];

  const thumbs = new Map();
  for (const item of items) {
    if (item.imageId) {
      const url = await getDocPreviewUrl(item.imageId);
      if (url) {
        thumbs.set(item.id, url);
        tempUrls.push(url);
      }
    }
  }

  const scrollSvg =
    '<svg class="ui-svg-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/></svg>';

  root.innerHTML = `
    <div class="modal-card player-hub-card">
      <div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">
        <div class="pin-avatar doc-avatar" style="border-color:var(--accent-bright); background:var(--accent-soft);">
          <span class="pin-avatar-svg" style="color:var(--accent-bright)">${scrollSvg}</span>
        </div>
        <div class="pin-viewer-title">
          <h3>Documentos &amp; Pistas Guardadas</h3>
          <div class="pin-badges">
            <span class="mini-badge">${items.length} ${items.length === 1 ? 'documento' : 'documentos'}</span>
          </div>
        </div>
        <div class="player-hub-win-controls">
          <button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">${getUiIcon('minus', 13)}</button>
          <button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">${getUiIcon('close', 13)}</button>
        </div>
      </div>

      <div class="modal-scroll-body">
        <div id="inventory-grid" class="inventory-grid"></div>
      </div>

      <div class="modal-actions">
        <button class="btn btn-secondary btn-sm" id="inv-close-btn">Fechar</button>
      </div>
    </div>
  `;

  const gridEl = document.getElementById('inventory-grid');
  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const close = setupPopupWindowBehavior({
    root,
    pin: { x: 0, y: 0 },
    board: null,
    isGM: state.role === 'gm',
    onExtraCleanup: () => {
      tempUrls.forEach((u) => URL.revokeObjectURL(u));
    }
  });

  if (!items.length) {
    gridEl.innerHTML = `<p class="hint-text">Nenhum documento guardado ainda. Clique em um Pin Documento no mapa e use o botão <strong>Guardar</strong>.</p>`;
  } else {
    items.forEach((item) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'inventory-card';
      const thumbUrl = thumbs.get(item.id);
      const itemColor = item.color || '#d4a64f';
      card.innerHTML = `
        <div class="inventory-thumb doc-thumb-checkered" style="border-color:${itemColor}">
          ${
            thumbUrl
              ? `<img src="${thumbUrl}" alt="" />`
              : `<span class="pin-avatar-svg" style="color:${itemColor}">${getIconMarkup(item.iconId || 'scroll', 22)}</span>`
          }
        </div>
        <div class="inventory-info">
          <strong></strong>
          <span class="hint-text"></span>
        </div>
      `;
      card.querySelector('strong').textContent = item.name || 'Documento';
      const snippet = (item.description || '').trim();
      card.querySelector('.hint-text').textContent = snippet
        ? snippet.slice(0, 72) + (snippet.length > 72 ? '…' : '')
        : 'Clique para abrir o documento';

      card.onclick = () => {
        close();
        openDocumentViewer({ pin: item, board, fromInventory: true });
      };
      gridEl.appendChild(card);
    });
  }

  document.getElementById('inv-close-btn').onclick = close;
}
// FIM DO DOCUMENTS.JS
