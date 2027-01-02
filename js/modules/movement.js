/**
 * Medidor e Rastro de Deslocamento em Tempo Real para Pins (Jogadores, NPCs e Inimigos).
 * - Fora de combate: mede o movimento livre (Azul até o deslocamento base, Laranja na Disparada, Vermelho além).
 * - Em combate: acumula quantos metros o pin já andou naquele turno; se esgotou o movimento base,
 *   o próximo movimento já começa direto no Laranja (e após a Disparada, direto no Vermelho).
 * - Zera automaticamente quando o turno avança ou o combate termina.
 */

import {
  state,
  getActiveScene,
  getPinCombatIndex,
  getPinTurnMovement,
  addPinTurnMovement
} from '../core/state.js';
import { hitTestNpcPin } from './npcs.js';
import { computeStrictDnd5eAc } from './dnd5e.js';
import { getPointTerrainMultiplier } from './spells.js';
import { showToast } from './ui.js';

let lastWorldMatrix = null;
let pointerDown = false;
let candidatePinId = null;
let downWorld = null;
let startSnapshots = new Map(); // pinId -> { x, y }
let activeTrail = null;         // { sceneId, pinId, points: [{x, y}], pinRef, priorMeters, inCombat }
let fadeTrail = null;           // { sceneId, points, speedInfo, priorMeters, inCombat, endedAt, duration }
let fadeRafId = null;
const remoteTrails = new Map(); // pinId -> { sceneId, pinId, points, priorMeters, inCombat, updatedAt, endedAt, duration }
let lastTrailEmitAt = 0;
let remoteFadeRafId = null;

function emitLocalTrail(trail, ended = false, force = false) {
  if (!trail || !trail.pinRef) return;
  const now = performance.now();
  if (!ended && !force && now - lastTrailEmitAt < 55) return;
  lastTrailEmitAt = now;
  const pts = [...trail.points, { x: trail.pinRef.x, y: trail.pinRef.y }];
  window.dispatchEvent(
    new CustomEvent('vtt:movement-trail', {
      detail: {
        sceneId: trail.sceneId,
        pinId: trail.pinId,
        points: pts,
        priorMeters: trail.priorMeters,
        inCombat: trail.inCombat,
        ended
      }
    })
  );
}

function isMovableCharPin(pin) {
  return Boolean(pin && (pin.type === 'player' || pin.type === 'npc'));
}

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}

/**
 * Lê o deslocamento configurado na Ficha 5e do personagem/inimigo (em metros).
 * Aceita formatos como "9m", "7,5m", "10.5m", "12" ou "30ft", e aplica −3m se houver penalidade de Armadura Pesada.
 */
export function getPinSpeedInfo(pin) {
  const raw = String(pin?.sheet?.speed || '9m').trim();
  const normalized = raw.replace(',', '.').toLowerCase();
  const match = normalized.match(/(\d+(?:\.\d+)?)/);

  let baseMeters = match ? parseFloat(match[1]) : 9;
  if (!Number.isFinite(baseMeters) || baseMeters <= 0) baseMeters = 9;

  if (normalized.includes('ft') || normalized.includes('pés') || normalized.includes('pes') || normalized.includes("'")) {
    baseMeters = Math.round((baseMeters * 0.3) * 2) / 2;
  }

  let penalty = 0;
  try {
    const acData = computeStrictDnd5eAc(pin);
    if (acData?.warnings?.some((w) => String(w).includes('−3m no deslocamento'))) {
      penalty = 3;
    }
  } catch {
    // ignora caso a ficha ainda não tenha sido inicializada
  }

  const effective = Math.max(1.5, baseMeters - penalty);
  return {
    base: baseMeters,
    effective,
    penalty
  };
}

export function formatMeters(m) {
  const rounded = Math.round(m * 10) / 10;
  const fixed = Math.abs(rounded - Math.round(rounded)) < 0.05
    ? String(Math.round(rounded))
    : rounded.toFixed(1).replace('.', ',');
  return fixed + 'm';
}

function getSegmentMeters(a, b, cell, isIso) {
  const dx = b.x - a.x;
  const dy = (b.y - a.y) * (isIso ? 2 : 1);
  return (Math.hypot(dx, dy) / cell) * 1.5;
}

/**
 * Divide o trajeto em Azul (<= maxSpeed), Laranja (Disparada <= 2x maxSpeed) e Vermelho (> 2x maxSpeed),
 * partindo de priorMeters (o que o personagem já gastou no turno atual em combate).
 */
function computeTrailGeometry(points, maxSpeed, scene, priorMeters = 0, pin = null) {
  const cell = Math.max(24, Number(scene?.grid?.size || scene?.grid?.cellSize || 70));
  const gridType = scene?.grid?.type || 'square-flat';
  const isIso = gridType === 'square-iso' || gridType === 'hex-iso';
  const dashLimit = maxSpeed * 2;
  const startOffset = Math.max(0, Number(priorMeters) || 0);
  const hasZones = Array.isArray(scene?.spellZones) && scene.spellZones.length > 0;

  const blueSegs = [];
  const orangeSegs = [];
  const redSegs = [];
  const ticks = [];
  let splitDashPoint = null;
  let splitOverPoint = null;
  let totalMeters = startOffset;
  let dragMeters = 0;
  let physicalMeters = 0;
  let spikeMeters = 0;
  let maxTerrainMult = 1;
  let nextTickDrag = 1.5;

  const pushSubSeg = (p1, p2, d1, d2) => {
    const midD = (d1 + d2) / 2;
    if (midD <= maxSpeed) blueSegs.push([p1, p2]);
    else if (midD <= dashLimit) orangeSegs.push([p1, p2]);
    else redSegs.push([p1, p2]);
  };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const rawSegM = getSegmentMeters(a, b, cell, isIso);
    if (rawSegM < 0.001) continue;

    // Quando há zonas de magia na cena, amostra em passos curtos (~0,25m) para detectar entrada/saída de Terreno Difícil
    const steps = hasZones ? Math.max(1, Math.min(80, Math.ceil(rawSegM / 0.25))) : 1;

    for (let s = 0; s < steps; s++) {
      const f0 = s / steps;
      const f1 = (s + 1) / steps;
      const p0 = { x: a.x + (b.x - a.x) * f0, y: a.y + (b.y - a.y) * f0 };
      const p1 = { x: a.x + (b.x - a.x) * f1, y: a.y + (b.y - a.y) * f1 };
      const physStep = rawSegM / steps;

      let mult = 1;
      if (hasZones) {
        const terr = getPointTerrainMultiplier(scene, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2, pin);
        mult = terr.mult;
        if (mult > maxTerrainMult) maxTerrainMult = mult;
        if (terr.spikeHazard) spikeMeters += physStep;
      }

      const costStep = physStep * mult;
      const accBefore = totalMeters;
      const accAfter = totalMeters + costStep;
      const dragBefore = dragMeters;
      const dragAfter = dragMeters + costStep;

      while (nextTickDrag <= dragAfter - 0.05) {
        const tTick = (nextTickDrag - dragBefore) / costStep;
        const cumAtTick = startOffset + nextTickDrag;
        const zone =
          cumAtTick > dashLimit + 0.01
            ? 'red'
            : cumAtTick > maxSpeed + 0.01
            ? 'orange'
            : 'blue';
        ticks.push({
          x: p0.x + (p1.x - p0.x) * tTick,
          y: p0.y + (p1.y - p0.y) * tTick,
          zone
        });
        nextTickDrag += 1.5;
      }

      const cuts = [{ d: accBefore, pt: p0 }];
      if (accBefore < maxSpeed - 0.01 && accAfter > maxSpeed + 0.01) {
        const t1 = (maxSpeed - accBefore) / costStep;
        const cp1 = { x: p0.x + (p1.x - p0.x) * t1, y: p0.y + (p1.y - p0.y) * t1 };
        splitDashPoint = cp1;
        cuts.push({ d: maxSpeed, pt: cp1 });
      }
      if (accBefore < dashLimit - 0.01 && accAfter > dashLimit + 0.01) {
        const t2 = (dashLimit - accBefore) / costStep;
        const cp2 = { x: p0.x + (p1.x - p0.x) * t2, y: p0.y + (p1.y - p0.y) * t2 };
        splitOverPoint = cp2;
        cuts.push({ d: dashLimit, pt: cp2 });
      }
      cuts.push({ d: accAfter, pt: p1 });

      for (let c = 0; c < cuts.length - 1; c++) {
        pushSubSeg(cuts[c].pt, cuts[c + 1].pt, cuts[c].d, cuts[c + 1].d);
      }

      totalMeters = accAfter;
      dragMeters = dragAfter;
      physicalMeters += physStep;
    }
  }

  return {
    blueSegs,
    orangeSegs,
    redSegs,
    ticks,
    splitDashPoint,
    splitOverPoint,
    dashLimit,
    priorMeters: startOffset,
    dragMeters,
    physicalMeters,
    spikeMeters,
    maxTerrainMult,
    totalMeters,
    squares: totalMeters / 1.5,
    cell
  };
}

function resolveActiveTrail(scene) {
  if (!pointerDown || !scene || !Array.isArray(scene.pins)) return null;

  if (activeTrail && activeTrail.sceneId === scene.id) {
    const livePin = scene.pins.find((p) => p.id === activeTrail.pinId);
    if (!livePin) {
      activeTrail = null;
      return null;
    }
    activeTrail.pinRef = livePin;
    return activeTrail;
  }

  const checkPin = (pin) => {
    if (!isMovableCharPin(pin)) return false;
    const snap = startSnapshots.get(pin.id);
    if (!snap) return false;
    return Math.hypot(pin.x - snap.x, pin.y - snap.y) >= 4;
  };

  let movedPin = null;
  if (candidatePinId) {
    const cand = scene.pins.find((p) => p.id === candidatePinId);
    if (checkPin(cand)) movedPin = cand;
  }

  if (!movedPin) {
    const nonFollowers = scene.pins.filter((p) => isMovableCharPin(p) && !p.recruited && checkPin(p));
    if (nonFollowers.length === 1) {
      movedPin = nonFollowers[0];
    } else if (nonFollowers.length > 1) {
      movedPin =
        nonFollowers.find((p) => p.id === state.selectedPinId || p.id === state.activePlayerPinId) ||
        nonFollowers[0];
    }
  }

  if (!movedPin) return null;

  const snap = startSnapshots.get(movedPin.id);
  const inCombat = getPinCombatIndex(scene.id, movedPin.id) > 0;
  const priorMeters = inCombat ? getPinTurnMovement(scene.id, movedPin.id) : 0;

  activeTrail = {
    sceneId: scene.id,
    pinId: movedPin.id,
    pinRef: movedPin,
    inCombat,
    priorMeters,
    points: [{ x: snap.x, y: snap.y }]
  };
  return activeTrail;
}

function getRenderPayload(scene) {
  const active = resolveActiveTrail(scene);
  if (active && active.pinRef) {
    const pts = [...active.points, { x: active.pinRef.x, y: active.pinRef.y }];
    const speedInfo = getPinSpeedInfo(active.pinRef);
    const geom = computeTrailGeometry(pts, speedInfo.effective, scene, active.priorMeters, active.pinRef);
    if (geom.dragMeters < 0.15) return null;
    emitLocalTrail(active, false, false);
    return {
      points: pts,
      speedInfo,
      geom,
      alpha: 1,
      inCombat: active.inCombat,
      pin: active.pinRef
    };
  }

  if (fadeTrail && fadeTrail.sceneId === scene?.id) {
    const elapsed = performance.now() - fadeTrail.endedAt;
    if (elapsed >= fadeTrail.duration) {
      fadeTrail = null;
      return null;
    }
    const alpha = Math.max(0, 1 - elapsed / fadeTrail.duration);
    const geom = computeTrailGeometry(
      fadeTrail.points,
      fadeTrail.speedInfo.effective,
      scene,
      fadeTrail.priorMeters,
      fadeTrail.pinRef || null
    );
    if (geom.dragMeters < 0.15) return null;
    return {
      points: fadeTrail.points,
      speedInfo: fadeTrail.speedInfo,
      geom,
      alpha,
      inCombat: fadeTrail.inCombat,
      pin: fadeTrail.pinRef || null
    };
  }

  return null;
}

function getAllRenderPayloads(scene) {
  const list = [];
  const local = getRenderPayload(scene);
  if (local) list.push(local);

  if (scene && remoteTrails.size > 0) {
    const now = performance.now();
    for (const [pid, tr] of remoteTrails.entries()) {
      if (tr.sceneId !== scene.id) continue;
      if (local && activeTrail && activeTrail.pinId === pid) continue;

      let alpha = 1;
      if (tr.endedAt) {
        const elapsed = now - tr.endedAt;
        if (elapsed >= tr.duration) {
          remoteTrails.delete(pid);
          continue;
        }
        alpha = Math.max(0, 1 - elapsed / tr.duration);
      }

      const pin = (scene.pins || []).find((p) => p.id === pid) || null;
      const speedInfo = getPinSpeedInfo(pin);
      const pts =
        !tr.endedAt && pin
          ? [...tr.points.slice(0, -1), { x: pin.x, y: pin.y }]
          : tr.points;
      const geom = computeTrailGeometry(pts, speedInfo.effective, scene, tr.priorMeters, pin);
      if (geom.dragMeters < 0.15) continue;

      list.push({
        points: pts,
        speedInfo,
        geom,
        alpha,
        inCombat: tr.inCombat,
        pin,
        isRemote: true
      });
    }
  }

  return list;
}

function strokeSegments(ctx, segs, strokeColor, glowColor, lineW, dash) {
  if (!segs.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  segs.forEach(([a, b]) => {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  });
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = lineW * 1.5;
  ctx.stroke();

  ctx.beginPath();
  segs.forEach(([a, b]) => {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  });
  ctx.setLineDash(dash);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  ctx.stroke();
  ctx.restore();
}

/**
 * Desenha o rastro de movimento no chão (chame ANTES de drawNpcPins para ficar sob o token).
 */
export function drawPinMovementTrail(ctx, scene, zoom) {
  if (ctx?.getTransform) {
    lastWorldMatrix = ctx.getTransform();
  }
  const payloads = getAllRenderPayloads(scene);
  if (!payloads.length) return;
  for (const data of payloads) {

  const { points, speedInfo, geom, alpha } = data;
  const safeZoom = Math.max(0.25, Number(zoom) || 1);
    const lineW = Math.max(1.3, Math.min(3, 1.9 / safeZoom));
  const dash = [Math.max(5, 7 / safeZoom), Math.max(4, 6 / safeZoom)];
  const startPt = points[0];

  // Cor do ponto de origem reflete a faixa em que este movimento já começa (Azul, Laranja ou Vermelho)
  const startsRed = geom.priorMeters >= geom.dashLimit - 0.01;
  const startsOrange = !startsRed && geom.priorMeters >= speedInfo.effective - 0.01;
  const originFill = startsRed
    ? 'rgba(239, 68, 68, 0.16)'
    : startsOrange
    ? 'rgba(245, 158, 11, 0.16)'
    : 'rgba(56, 189, 248, 0.15)';
  const originStroke = startsRed ? '#ef4444' : startsOrange ? '#f59e0b' : '#38bdf8';
  const originCore = startsRed ? '#fecaca' : startsOrange ? '#fef3c7' : '#e0f2fe';

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Círculo de origem (discreto)
  const originR = Math.max(4.5, Math.min(9.5, geom.cell * 0.11));
  ctx.beginPath();
  ctx.arc(startPt.x, startPt.y, originR, 0, Math.PI * 2);
  ctx.fillStyle = originFill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.3 / safeZoom);
  ctx.strokeStyle = originStroke;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(startPt.x, startPt.y, Math.max(1.6, originR * 0.3), 0, Math.PI * 2);
  ctx.fillStyle = originCore;
  ctx.fill();

  // 2. Trecho Azul (deslocamento normal restante)
  strokeSegments(
    ctx,
    geom.blueSegs,
    '#38bdf8',
    'rgba(37, 99, 235, 0.18)',
    lineW,
    dash
  );

  // 3. Trecho Laranja (Disparada — até 2x o deslocamento)
  strokeSegments(
    ctx,
    geom.orangeSegs,
    '#f59e0b',
    'rgba(245, 158, 11, 0.2)',
    lineW,
    dash
  );

  // 4. Trecho Vermelho (além da Disparada)
  strokeSegments(
    ctx,
    geom.redSegs,
    '#ef4444',
    'rgba(220, 38, 38, 0.22)',
    lineW,
    dash
  );

  // 5. Pontos de marcação a cada 1,5m (1 quadrado)
  const tickR = Math.max(1.4, 2 / safeZoom);
  geom.ticks.forEach((tk) => {
    ctx.beginPath();
    ctx.arc(tk.x, tk.y, tickR, 0, Math.PI * 2);
    ctx.fillStyle = tk.zone === 'red' ? '#fecaca' : tk.zone === 'orange' ? '#fef3c7' : '#e0f2fe';
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, 1 / safeZoom);
    ctx.strokeStyle = tk.zone === 'red' ? '#dc2626' : tk.zone === 'orange' ? '#d97706' : '#0284c7';
    ctx.stroke();
  });

  // 6. Pontos de curva fixados com Espaço (se houver)
  for (let i = 1; i < points.length - 1; i++) {
    ctx.beginPath();
    ctx.arc(points[i].x, points[i].y, Math.max(2.6, 3.3 / safeZoom), 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.3 / safeZoom);
    ctx.strokeStyle = originStroke;
    ctx.stroke();
  }

  const drawSplitMarker = (sp, dotColor, borderColor, textColor, label) => {
    if (!sp) return;
    const splitR = Math.max(3.8, 4.8 / safeZoom);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, splitR, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();
    ctx.lineWidth = Math.max(1.6, 2.2 / safeZoom);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    const limFs = Math.max(8.5, 10 / safeZoom);
    ctx.font = '800 ' + limFs + 'px Inter, system-ui, sans-serif';
    const limW = ctx.measureText(label).width + 10 / safeZoom;
    const limH = limFs + 6 / safeZoom;
    const lx = sp.x - limW / 2;
    const ly = sp.y - splitR - limH - 4 / safeZoom;

    drawRoundRect(ctx, lx, ly, limW, limH, limH / 2);
    ctx.fillStyle = 'rgba(12, 16, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = Math.max(1, 1.2 / safeZoom);
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sp.x, ly + limH / 2 + 0.5 / safeZoom);
  };

  // 7. Marcadores visuais dos limites (Normal → Disparada e Disparada → Além)
    drawSplitMarker(
    geom.splitOverPoint,
    '#ef4444',
    'rgba(239, 68, 68, 0.9)',
    '#fca5a5',
    formatMeters(geom.dashLimit)
  );

  ctx.restore();
  }
}

/**
 * Desenha a etiqueta flutuante com a distância percorrida ACIMA dos tokens.
 */
export function drawPinMovementBadge(ctx, scene, zoom) {
  const payloads = getAllRenderPayloads(scene);
  if (!payloads.length) return;

  for (const data of payloads) {
  const { points, speedInfo, geom, alpha, inCombat } = data;
  const safeZoom = Math.max(0.25, Number(zoom) || 1);
  const endPt = points[points.length - 1];
  const isBeyondDash = geom.totalMeters > geom.dashLimit + 0.05;
  const isDash = !isBeyondDash && geom.totalMeters > speedInfo.effective + 0.05;
  const overDashMeters = Math.max(0, geom.totalMeters - geom.dashLimit);

  const quadCount = Math.round(geom.squares * 10) / 10;
  const quadTxt =
    Math.abs(quadCount - Math.round(quadCount)) < 0.05
      ? String(Math.round(quadCount))
      : quadCount.toFixed(1).replace('.', ',');

  let mainText;
  let stateNote = '';
  if (isBeyondDash) {
    mainText =
      formatMeters(geom.totalMeters) +
      ' / ' +
      formatMeters(geom.dashLimit) +
      ' (+' +
      formatMeters(overDashMeters) +
      ')';
    stateNote = ' • Além da Disparada';
  } else if (isDash) {
    mainText = formatMeters(geom.totalMeters) + ' / ' + formatMeters(geom.dashLimit);
    stateNote = ' • Disparada';
  } else {
    mainText = formatMeters(geom.totalMeters) + ' / ' + formatMeters(speedInfo.effective);
  }

    const subParts = [];
  if (data.isRemote && data.pin?.name) {
    subParts.push(data.pin.name);
  }
  if (inCombat && geom.priorMeters > 0.05) {
    subParts.push('+' + formatMeters(geom.dragMeters) + ' agora');
  }
  subParts.push(quadTxt + ' quad.' + (inCombat ? ' no turno' : ''));
    if (geom.maxTerrainMult > 1) {
    subParts.push('Terreno ' + geom.maxTerrainMult + '× (real ' + formatMeters(geom.physicalMeters) + ')');
  }
  if (stateNote) subParts.push(stateNote.replace(/^ • /, ''));
  if (speedInfo.penalty > 0) subParts.push('−' + speedInfo.penalty + 'm FOR');
  const subText = subParts.join(' • ');

  const fsMain = Math.max(10.5, 13 / safeZoom);
  const fsSub = Math.max(8.5, 10 / safeZoom);
  const padX = 11 / safeZoom;
  const padY = 6 / safeZoom;
  const gap = 2 / safeZoom;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.font = '800 ' + fsMain + 'px Inter, system-ui, sans-serif';
  const wMain = ctx.measureText(mainText).width;
  ctx.font = '600 ' + fsSub + 'px Inter, system-ui, sans-serif';
  const wSub = ctx.measureText(subText).width;

  const boxW = Math.max(wMain, wSub) + padX * 2;
  const boxH = fsMain + fsSub + gap + padY * 2;
  const bx = endPt.x - boxW / 2;
  const by = endPt.y + geom.cell * 0.62;

  const shadowCol = isBeyondDash
    ? 'rgba(220, 38, 38, 0.45)'
    : isDash
    ? 'rgba(245, 158, 11, 0.42)'
    : 'rgba(37, 99, 235, 0.42)';
  const bgCol = isBeyondDash
    ? 'rgba(38, 12, 16, 0.94)'
    : isDash
    ? 'rgba(38, 24, 8, 0.94)'
    : 'rgba(11, 20, 36, 0.94)';
  const strokeCol = isBeyondDash ? '#ef4444' : isDash ? '#f59e0b' : '#38bdf8';
  const mainCol = isBeyondDash ? '#fca5a5' : isDash ? '#fde68a' : '#bae6fd';
  const subCol = isBeyondDash ? '#fecaca' : isDash ? '#fef3c7' : '#cbd5e1';

  ctx.shadowColor = shadowCol;
  ctx.shadowBlur = 10 / safeZoom;
  drawRoundRect(ctx, bx, by, boxW, boxH, 9 / safeZoom);
  ctx.fillStyle = bgCol;
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.lineWidth = Math.max(1.3, 1.8 / safeZoom);
  ctx.strokeStyle = strokeCol;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = '800 ' + fsMain + 'px Inter, system-ui, sans-serif';
  ctx.fillStyle = mainCol;
  ctx.fillText(mainText, endPt.x, by + padY + fsMain / 2);

  ctx.font = '600 ' + fsSub + 'px Inter, system-ui, sans-serif';
  ctx.fillStyle = subCol;
  ctx.fillText(subText, endPt.x, by + padY + fsMain + gap + fsSub / 2);

  ctx.restore();
  }
}
function clientToWorld(canvas, clientX, clientY) {
  if (!canvas || !lastWorldMatrix) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const px = (clientX - rect.left) * (canvas.width / rect.width);
  const py = (clientY - rect.top) * (canvas.height / rect.height);
  try {
    const inv = lastWorldMatrix.inverse();
    return {
      x: inv.a * px + inv.c * py + inv.e,
      y: inv.b * px + inv.d * py + inv.f
    };
  } catch {
    return null;
  }
}

/**
 * Conecta o rastreador de deslocamento ao canvas do tabuleiro sem interferir no arraste original.
 */
export function bindPinMovementRuler(canvas, requestRender) {
  if (!canvas || canvas.dataset.moveRulerBound === '1') return;
  canvas.dataset.moveRulerBound = '1';

  const stopFadeLoop = () => {
    if (fadeRafId) {
      cancelAnimationFrame(fadeRafId);
      fadeRafId = null;
    }
    fadeTrail = null;
  };

  const startFadeLoop = () => {
    if (fadeRafId) cancelAnimationFrame(fadeRafId);
    const tick = () => {
      if (!fadeTrail) {
        fadeRafId = null;
        return;
      }
      if (typeof requestRender === 'function') requestRender();
      if (performance.now() - fadeTrail.endedAt < fadeTrail.duration) {
        fadeRafId = requestAnimationFrame(tick);
      } else {
        fadeTrail = null;
        fadeRafId = null;
        if (typeof requestRender === 'function') requestRender();
      }
    };
    fadeRafId = requestAnimationFrame(tick);
  };

  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const scene = getActiveScene();
      if (!scene || !Array.isArray(scene.pins)) return;

      stopFadeLoop();
      pointerDown = true;
      activeTrail = null;
      startSnapshots.clear();

      for (const p of scene.pins) {
        if (isMovableCharPin(p)) {
          startSnapshots.set(p.id, { x: p.x, y: p.y });
        }
      }

      downWorld = clientToWorld(canvas, e.clientX, e.clientY);
      if (downWorld) {
        const hit = hitTestNpcPin(downWorld.x, downWorld.y, scene);
        candidatePinId = hit ? hit.id : null;
      } else {
        candidatePinId = null;
      }
    },
    { capture: true }
  );

    const startRemoteFadeLoop = () => {
    if (remoteFadeRafId) return;
    const tick = () => {
      const now = performance.now();
      let needsMore = false;
      for (const [pid, tr] of remoteTrails.entries()) {
        if (!tr.endedAt && now - tr.updatedAt > 3000) {
          tr.endedAt = now;
        }
        if (tr.endedAt) {
          if (now - tr.endedAt >= tr.duration) {
            remoteTrails.delete(pid);
          } else {
            needsMore = true;
          }
        }
      }
      if (typeof requestRender === 'function') requestRender();
      if (needsMore) {
        remoteFadeRafId = requestAnimationFrame(tick);
      } else {
        remoteFadeRafId = null;
      }
    };
    remoteFadeRafId = requestAnimationFrame(tick);
  };

  const finishDrag = () => {
    if (!pointerDown) return;
    pointerDown = false;

    const scene = getActiveScene();
    if (activeTrail && activeTrail.pinRef && scene && activeTrail.sceneId === scene.id) {
      emitLocalTrail(activeTrail, true, true);
      const pts = [...activeTrail.points, { x: activeTrail.pinRef.x, y: activeTrail.pinRef.y }];
      const speedInfo = getPinSpeedInfo(activeTrail.pinRef);
            const geom = computeTrailGeometry(pts, speedInfo.effective, scene, activeTrail.priorMeters, activeTrail.pinRef);

      if (geom.dragMeters >= 0.3) {
        if (activeTrail.inCombat) {
          addPinTurnMovement(scene.id, activeTrail.pinId, geom.dragMeters);
          window.dispatchEvent(
            new CustomEvent('vtt:turn-move-added', {
              detail: {
                sceneId: scene.id,
                pinId: activeTrail.pinId,
                meters: geom.dragMeters
              }
            })
          );
        }

        if (geom.spikeMeters >= 1.45) {
          const steps = Math.max(1, Math.floor(geom.spikeMeters / 1.5));
          showToast(
            '⚠ ' +
              (activeTrail.pinRef.name || 'Criatura') +
              ' atravessou ' +
              formatMeters(geom.spikeMeters) +
              ' em Crescer Espinhos (' +
              (steps * 2) +
              'd4 perfurante)!'
          );
        }

        fadeTrail = {
          sceneId: scene.id,
          points: pts,
          speedInfo,
          priorMeters: activeTrail.priorMeters,
          inCombat: activeTrail.inCombat,
          pinRef: activeTrail.pinRef,
          endedAt: performance.now(),
          duration: 750
        };
        startFadeLoop();
      }
    }

    activeTrail = null;
    candidatePinId = null;
    downWorld = null;
    startSnapshots.clear();
    if (typeof requestRender === 'function') requestRender();
  };

  window.addEventListener('pointerup', finishDrag, { capture: true });
  window.addEventListener('pointercancel', finishDrag, { capture: true });

  // Tecla Espaço durante o arraste fixa um ponto de curva para contornar paredes/obstáculos
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || !pointerDown || !activeTrail || !activeTrail.pinRef) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    const lastPt = activeTrail.points[activeTrail.points.length - 1];
    const curX = activeTrail.pinRef.x;
    const curY = activeTrail.pinRef.y;
    if (Math.hypot(curX - lastPt.x, curY - lastPt.y) >= 8) {
      activeTrail.points.push({ x: curX, y: curY });
      emitLocalTrail(activeTrail, false, true);
      if (typeof requestRender === 'function') requestRender();
    }
  });

  // Recebe rastros de deslocamento ao vivo de jogadores / Mestre pelo Multiplayer
  window.addEventListener('vtt:remote-movement-trail', (ev) => {
    const d = ev.detail || {};
    if (!d.sceneId || !d.pinId || !Array.isArray(d.points) || d.points.length < 2) return;
    const now = performance.now();
    remoteTrails.set(d.pinId, {
      sceneId: d.sceneId,
      pinId: d.pinId,
      points: d.points,
      priorMeters: Number(d.priorMeters) || 0,
      inCombat: Boolean(d.inCombat),
      updatedAt: now,
      endedAt: d.ended ? now : null,
      duration: 900
    });
    if (typeof requestRender === 'function') requestRender();
    if (d.ended) {
      startRemoteFadeLoop();
    } else {
      setTimeout(() => {
        const cur = remoteTrails.get(d.pinId);
        if (cur && !cur.endedAt && performance.now() - cur.updatedAt >= 2800) {
          cur.endedAt = performance.now();
          startRemoteFadeLoop();
        }
      }, 3000);
    }
  });
}
// FIM DO MOVEMENT.JS
