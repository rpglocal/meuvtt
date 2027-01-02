/**
 * Motor do Tabuleiro (Canvas 2D + Câmera Pan/Zoom com Mouse e Multi-touch).
 * Preparado para receber camadas futuras (Tokens, Régua, Névoa de Guerra).
 */

import { state, getActiveScene, setSelectedPin, isOwnPlayerPin, moveDroppedLight } from '../core/state.js';
import { getMediaRecord } from '../core/storage.js';
import { drawGrid, drawCellHighlight, worldToCell } from './grid.js';
import { drawPins, hitTestPin, hasAnimatedPins } from './pins.js';
import { drawDocumentPins, hitTestDocumentPin } from './documents.js';
import { drawItemPins, hitTestItemPin } from './items.js';
import {
  drawNpcPins,
  hitTestNpcPin,
  updatePinFacing,
  updateNpcFollowers,
  hasActiveFollowers,
    syncGmPinFloatBar
} from './npcs.js';
import { drawEquippedWeaponOrbs, bindWeaponOrbInteractions } from './catalog.js';
import {
  drawPinMovementTrail,
  drawPinMovementBadge,
  bindPinMovementRuler
} from './movement.js';
import { initCombatTracker } from './combat.js';
import {
  drawSceneLighting,
  drawPlayerAwareGrid,
  drawDroppedLights,
  hitTestDroppedLight,
  openDroppedLightModal,
  hasAnimatedLights,
  isPointVisibleToPlayer,
  handleLightingPointerDown,
  handleLightingPointerMove,
  handleLightingPointerUp,
  constrainMovementByWalls,
  hitTestLightingOpening,
  handleLightingOpeningClick
} from './lighting.js';
import {
  drawSpellAreaOverlay,
  hasActiveSpellAoeVisuals,
  handleSpellAoePointerDown,
  handleSpellAoePointerMove,
  handleSpellAoePointerUp
} from './spells.js';
export class BoardEngine {
  constructor(canvas, { onCameraChange, onCellHover, onPinClick, onPinMoved, onPlacePin } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onCameraChange = onCameraChange || (() => {});
    this.onCellHover = onCellHover || (() => {});
    this.onPinClick = onPinClick || (() => {});
    this.onPinMoved = onPinMoved || (() => {});
    this.onPlacePin = onPlacePin || (() => {});

    this.camera = { x: 0, y: 0, zoom: 1 };
    this.minZoom = 0.15;
    this.maxZoom = 4;

    this.activePointers = new Map();
    this.lastPinchDist = null;
    this.lastPinchMid = null;
    this.hoveredCell = null;
    this.placementMode = null;
    this.pointerPinState = null;
    this.pointerDropState = null;
    this.lastPinTap = { id: null, time: 0 };

    this.loadedImageId = null;
    this.loadedImage = null;
    this.loadedImageUrl = null;
    this.rafPending = false;

    this._bindEvents();
    this._setupResize();
    window.addEventListener('vtt:catalog-image-updated', () => this.requestRender());
        bindWeaponOrbInteractions(this.canvas, () => this.requestRender());
        bindPinMovementRuler(this.canvas, () => this.requestRender());
    initCombatTracker(this);
  }

  _setupResize() {
    const resize = () => {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.viewW = Math.max(1, rect.width);
      this.viewH = Math.max(1, rect.height);
      this.canvas.width = Math.round(this.viewW * dpr);
      this.canvas.height = Math.round(this.viewH * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.requestRender();
    };

    this.resizeObserver = new ResizeObserver(resize);
    this.resizeObserver.observe(this.canvas.parentElement);
    resize();
  }

    screenToWorld(sx, sy) {
    return {
      x: (sx - this.camera.x) / this.camera.zoom,
      y: (sy - this.camera.y) / this.camera.zoom
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: wx * this.camera.zoom + this.camera.x,
      y: wy * this.camera.zoom + this.camera.y
    };
  }

  _getLocalPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

    setPlacementMode(mode) {
    this.placementMode = mode || null;
    this.canvas.classList.toggle('placing-pin', Boolean(this.placementMode));
  }

  _bindEvents() {
    const el = this.canvas;

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const pos = this._getLocalPos(e);
      const scene = getActiveScene();

      // Modo de mira de Magia em Área
      if (scene && handleSpellAoePointerDown(e, this.screenToWorld(pos.x, pos.y), this)) {
        return;
      }

      // Modo de desenho de área escura parcial (Mestre)
      if (scene && handleLightingPointerDown(e, this.screenToWorld(pos.x, pos.y), this)) {
        return;
      }

      // Modo de posicionar novo Pin Local
      if (this.placementMode && scene) {
        const world = this.screenToWorld(pos.x, pos.y);
        const clamped = {
          x: Math.max(0, Math.min(scene.width, world.x)),
          y: Math.max(0, Math.min(scene.height, world.y))
        };
        const mode = this.placementMode;
        this.setPlacementMode(null);
        this.onPlacePin(mode, clamped);
        return;
      }

      // Interação com Portas e Janelas (abrir/fechar para passagem de feixes de luz)
      if (scene && this.activePointers.size === 0) {
        const worldOpen = this.screenToWorld(pos.x, pos.y);
        const hitOpening = hitTestLightingOpening(
          worldOpen.x,
          worldOpen.y,
          scene,
          this.camera.zoom
        );
        if (hitOpening) {
          const hitNpcCheck = hitTestNpcPin(worldOpen.x, worldOpen.y, scene);
          if (!hitNpcCheck || !hitOpening.open) {
            handleLightingOpeningClick(hitOpening, scene, this, e.shiftKey);
            return;
          }
        }
      }

      el.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, pos);

      if (this.activePointers.size === 1 && scene) {
        const world = this.screenToWorld(pos.x, pos.y);
                const hitNpc = hitTestNpcPin(world.x, world.y, scene);
        let hitDrop = hitNpc ? null : hitTestDroppedLight(world.x, world.y, scene);
        if (hitDrop && state.role !== 'gm' && !hitDrop.lit && !isPointVisibleToPlayer(hitDrop.x, hitDrop.y, scene)) {
          hitDrop = null;
        }
        if (hitDrop) {
          this.pointerDropState = {
            pointerId: e.pointerId,
            drop: hitDrop,
            startScreen: pos,
            moved: false
          };
          return;
        }

        const hitItem = hitNpc ? null : hitTestItemPin(world.x, world.y, scene);
        const hitDoc = (hitNpc || hitItem) ? null : hitTestDocumentPin(world.x, world.y, scene, this.camera.zoom);
        const hitLocal = (hitNpc || hitItem || hitDoc) ? null : hitTestPin(world.x, world.y, scene.pins, scene.grid);
        let hit = hitNpc || hitItem || hitDoc || hitLocal;
        if (hit && state.role !== 'gm' && !isOwnPlayerPin(hit) && !isPointVisibleToPlayer(hit.x, hit.y, scene)) {
          hit = null;
        }

        if (hit) {
          this.pointerPinState = {
            pointerId: e.pointerId,
            pin: hit,
            startScreen: pos,
            moved: false
          };
          return;
        }
          if (state.selectedPinId) {
          setSelectedPin(null);
        }
      }

      // Se entrar um 2º dedo (pinça), cancela arraste de pin
      if (this.activePointers.size === 2) {
        this.pointerPinState = null;
        const pts = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.lastPinchMid = {
          x: (pts[0].x + pts[1].x) / 2,
          y: (pts[0].y + pts[1].y) / 2
        };
      }

      el.classList.add('dragging');
      this._updateHover(pos);
    });

        el.addEventListener('pointermove', (e) => {
      const pos = this._getLocalPos(e);

            if (handleSpellAoePointerMove(e, this.screenToWorld(pos.x, pos.y), this)) {
        return;
      }
      if (handleLightingPointerMove(e, this.screenToWorld(pos.x, pos.y), this)) {
        return;
      }

            // Arraste de equipamento de luz solto no chão (Mestre reposiciona livremente)
      if (this.pointerDropState && this.pointerDropState.pointerId === e.pointerId) {
        const drop = this.pointerDropState.drop;
        const dist = Math.hypot(
          pos.x - this.pointerDropState.startScreen.x,
          pos.y - this.pointerDropState.startScreen.y
        );
        if (dist > 6 && state.role === 'gm') {
          this.pointerDropState.moved = true;
          const scene = getActiveScene();
          if (scene) {
            const world = this.screenToWorld(pos.x, pos.y);
            drop.x = Math.max(0, Math.min(scene.width, world.x));
            drop.y = Math.max(0, Math.min(scene.height, world.y));
            this.requestRender();
          }
        }
        return;
      }

      // Arraste exclusivo de PIN (Mestre move todos; Jogador move pins da categoria Jogador)
      if (this.pointerPinState && this.pointerPinState.pointerId === e.pointerId) {
        const pin = this.pointerPinState.pin;
        const canDrag = state.role === 'gm' || isOwnPlayerPin(pin);

        const dist = Math.hypot(
          pos.x - this.pointerPinState.startScreen.x,
          pos.y - this.pointerPinState.startScreen.y
        );
        if (dist > 6 && canDrag) {
          this.pointerPinState.moved = true;
          const scene = getActiveScene();
          if (scene) {
            const world = this.screenToWorld(pos.x, pos.y);
            const rawX = Math.max(0, Math.min(scene.width, world.x));
            const rawY = Math.max(0, Math.min(scene.height, world.y));
            const moved = constrainMovementByWalls(scene, pin.x, pin.y, rawX, rawY);
            const nextX = moved.x;
            const nextY = moved.y;
            if (pin.type === 'npc' || pin.type === 'player') {
              updatePinFacing(pin, nextX - pin.x, nextY - pin.y);
              if (pin.type === 'player' || pin.roleTag === 'player') state.lastMovedPlayerId = pin.id;
            }
            pin.x = nextX;
            pin.y = nextY;
            window.dispatchEvent(new CustomEvent('vtt:pin-drag', { detail: { sceneId: scene.id, pin } }));
            this.requestRender();
          }
        }
        return;
      }

      if (!this.activePointers.has(e.pointerId)) {
        this._updateHover(pos);
        return;
      }

      const prev = this.activePointers.get(e.pointerId);
      this.activePointers.set(e.pointerId, pos);

      if (this.activePointers.size === 1) {
        this.camera.x += pos.x - prev.x;
        this.camera.y += pos.y - prev.y;
        this.onCameraChange(this.camera);
        this.requestRender();
      } else if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = {
          x: (pts[0].x + pts[1].x) / 2,
          y: (pts[0].y + pts[1].y) / 2
        };

        if (this.lastPinchDist && this.lastPinchMid) {
          const factor = dist / this.lastPinchDist;
          this.camera.x += mid.x - this.lastPinchMid.x;
          this.camera.y += mid.y - this.lastPinchMid.y;
          this.zoomAt(mid.x, mid.y, this.camera.zoom * factor);
        }

        this.lastPinchDist = dist;
        this.lastPinchMid = mid;
      }
    });

    const releasePointer = (e) => {
      const relPos = this._getLocalPos(e);
            if (handleSpellAoePointerUp(e, this.screenToWorld(relPos.x, relPos.y), this)) {
        return;
      }
      if (handleLightingPointerUp(e, this.screenToWorld(relPos.x, relPos.y), this)) {
        return;
      }

            const dropAction =
        this.pointerDropState && this.pointerDropState.pointerId === e.pointerId
          ? this.pointerDropState
          : null;
      if (dropAction) {
        this.pointerDropState = null;
        this.activePointers.delete(e.pointerId);
        if (this.activePointers.size === 0) el.classList.remove('dragging');
        const scene = getActiveScene();
        if (scene && e.type === 'pointerup') {
          if (dropAction.moved) {
            moveDroppedLight(scene.id, dropAction.drop.id, dropAction.drop.x, dropAction.drop.y);
          } else {
            openDroppedLightModal({ drop: dropAction.drop, sceneId: scene.id, board: this });
          }
        }
        return;
      }

      const pinAction =
        this.pointerPinState && this.pointerPinState.pointerId === e.pointerId
          ? this.pointerPinState
          : null;
      if (pinAction) this.pointerPinState = null;

      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = null;
        this.lastPinchMid = null;
      }
      if (this.activePointers.size === 0) {
        el.classList.remove('dragging');
      }

        if (pinAction && e.type === 'pointerup') {
        if (pinAction.moved) {
          this.lastPinTap = { id: null, time: 0 };
          this.onPinMoved(pinAction.pin);
        } else {
          const now = performance.now();
          const isDoubleTap =
            this.lastPinTap.id === pinAction.pin.id &&
            now - this.lastPinTap.time <= 380;

          if (isDoubleTap) {
            this.lastPinTap = { id: null, time: 0 };
            this.onPinClick(pinAction.pin);
          } else {
            this.lastPinTap = { id: pinAction.pin.id, time: now };
            setSelectedPin(pinAction.pin.id);
            this.requestRender();
          }
        }
      }
    };

    el.addEventListener('pointerup', releasePointer);
    el.addEventListener('pointercancel', releasePointer);
    el.addEventListener('pointerleave', () => {
      if (this.activePointers.size === 0) {
        this.hoveredCell = null;
        this.onCellHover(null);
        this.requestRender();
      }
    });

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const pos = this._getLocalPos(e);
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.zoomAt(pos.x, pos.y, this.camera.zoom * factor);
      },
      { passive: false }
    );
  }

  _updateHover(pos) {
    const scene = getActiveScene();
    if (!scene) return;
    const world = this.screenToWorld(pos.x, pos.y);
    const inside =
      world.x >= 0 && world.x <= scene.width && world.y >= 0 && world.y <= scene.height;

    const cell = inside ? worldToCell(world.x, world.y, scene.grid) : null;
    const changed =
      cell?.col !== this.hoveredCell?.col || cell?.row !== this.hoveredCell?.row;

    if (changed) {
      this.hoveredCell = cell;
      this.onCellHover(cell);
      this.requestRender();
    }
  }

  zoomAt(screenX, screenY, nextZoom) {
    const clamped = Math.min(this.maxZoom, Math.max(this.minZoom, nextZoom));
    const worldBefore = this.screenToWorld(screenX, screenY);

    this.camera.zoom = clamped;
    this.camera.x = screenX - worldBefore.x * clamped;
    this.camera.y = screenY - worldBefore.y * clamped;

    this.onCameraChange(this.camera);
    this.requestRender();
  }

  zoomBy(factor) {
    this.zoomAt(this.viewW / 2, this.viewH / 2, this.camera.zoom * factor);
  }

  fitToScreen() {
    const scene = getActiveScene();
    if (!scene || !this.viewW || !this.viewH) return;

    const pad = 48;
    const scaleX = (this.viewW - pad * 2) / scene.width;
    const scaleY = (this.viewH - pad * 2) / scene.height;
    const zoom = Math.min(this.maxZoom, Math.max(this.minZoom, Math.min(scaleX, scaleY, 1)));

    this.camera.zoom = zoom;
    this.camera.x = (this.viewW - scene.width * zoom) / 2;
    this.camera.y = (this.viewH - scene.height * zoom) / 2;

    this.onCameraChange(this.camera);
    this.requestRender();
  }

  async syncSceneImage() {
    const scene = getActiveScene();
    const targetId = scene?.imageId || null;

    if (targetId === this.loadedImageId) {
      this.requestRender();
      return;
    }

    if (this.loadedImageUrl) {
      URL.revokeObjectURL(this.loadedImageUrl);
      this.loadedImageUrl = null;
    }
    this.loadedImage = null;
    this.loadedImageId = targetId;

    if (!targetId) {
      this.requestRender();
      return;
    }

    const record = await getMediaRecord(targetId);
    if (!record?.blob || getActiveScene()?.imageId !== targetId) {
      this.requestRender();
      return;
    }

    const url = URL.createObjectURL(record.blob);
    const img = new Image();
    img.onload = () => {
      if (this.loadedImageId !== targetId) {
        URL.revokeObjectURL(url);
        return;
      }
      this.loadedImageUrl = url;
      this.loadedImage = img;
      this.requestRender();
    };
    img.src = url;
  }

  requestRender() {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.render();
    });
  }

  render() {
    const ctx = this.ctx;
    const scene = getActiveScene();
    ctx.clearRect(0, 0, this.viewW, this.viewH);
    if (!scene) return;

    const topLeft = this.screenToWorld(0, 0);
    const bottomRight = this.screenToWorld(this.viewW, this.viewH);
    const viewRect = {
      minX: topLeft.x,
      minY: topLeft.y,
      maxX: bottomRight.x,
      maxY: bottomRight.y
    };

    ctx.save();
    ctx.translate(this.camera.x, this.camera.y);
    ctx.scale(this.camera.zoom, this.camera.zoom);

    // 1. Sombra e base do mapa
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 32 / this.camera.zoom;
    ctx.fillStyle = scene.bgColor || '#1b2230';
    ctx.fillRect(0, 0, scene.width, scene.height);
    ctx.restore();

    // 2. Imagem do mapa (se houver)
    if (this.loadedImage) {
      ctx.drawImage(this.loadedImage, 0, 0, scene.width, scene.height);
    }

    // 3. Borda limpa do mapa
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1, 1.5 / this.camera.zoom);
    ctx.strokeRect(0, 0, scene.width, scene.height);

        // 4 e 5. Camada do Grid e destaque da célula (ocultos nas áreas escuras para jogadores)
    drawPlayerAwareGrid(ctx, scene, () => {
      drawGrid(ctx, scene.grid, scene.width, scene.height, viewRect, this.camera.zoom);
      if (this.hoveredCell) {
        drawCellHighlight(
          ctx,
          scene.grid,
          this.hoveredCell,
          scene.width,
          scene.height,
          this.camera.zoom
        );
      }
    });

        const now = performance.now();
    const dtSec = this._lastFrameTime ? (now - this._lastFrameTime) / 1000 : 0.016;
    this._lastFrameTime = now;

    // Atualiza movimento suave de aliados recrutados
    const followersMoving = updateNpcFollowers(scene, dtSec);

    // 6. Camada de PINs Locais (com efeitos animados)
    drawPins(
      ctx,
      scene.pins || [],
      scene.grid,
      now,
      state.role,
      () => this.requestRender()
    );

            // 6.5. Camada de PINs Documento
    drawDocumentPins(ctx, scene, this.camera.zoom, state.role, () => this.requestRender());

    // 6.6. Camada de PINs Itens (baús, loot e itens soltos)
    drawItemPins(ctx, scene, this.camera.zoom, state.role, () => this.requestRender());

    // 6.7. Equipamentos de luz soltos no chão do cenário
    drawDroppedLights(ctx, scene, this.camera.zoom, state.role, now, () => this.requestRender());
    // 6.9. Rastro de deslocamento (azul no limite, vermelho ao ultrapassar)
    drawPinMovementTrail(ctx, scene, this.camera.zoom);

    // 7. Camada de PINs Personagens / NPCs / Inimigos
    drawNpcPins(ctx, scene, this.camera.zoom, state.role, () => this.requestRender());

    // 7.5. Esferas de armas equipadas ao redor do token (.png transparente)
    drawEquippedWeaponOrbs(ctx, scene, this.camera.zoom, state.role, () => this.requestRender());

        // 7.6. Etiqueta flutuante da distância percorrida
    drawPinMovementBadge(ctx, scene, this.camera.zoom);

    // 7.7. Área de Magias (mira interativa + pulso de lançamento)
    drawSpellAreaOverlay(ctx, this, scene, now);
    ctx.restore();

        // 8. Camada de Iluminação, Escuridão (Normal / Escuro Total / Breu) e Visão no Escuro
    drawSceneLighting(ctx, this, scene, now);

    // Sincroniza barra flutuante do Mestre acima do pin selecionado
    syncGmPinFloatBar(this);

    // Loop suave se houver pins animados, aliados seguindo ou chamas tremulando
        if (hasAnimatedPins(scene) || followersMoving || hasActiveFollowers(scene) || hasAnimatedLights(scene) || hasActiveSpellAoeVisuals(scene)) {
      this.requestRender();
    }
  }
}
