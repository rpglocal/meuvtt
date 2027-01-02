/**
 * Barra Vertical Esquerda: Chat, Histórico de Rolagens, Bandeja de Dados 3D
 * + Resolução Automática de Ataques contra Alvo Mirado (CA anti-spoiler, Crítico 2x Dados,
 *   tag Rejeitado no erro e Aprovação Flutuante do Mestre: Aceitar / ½ Resist. / 2× Fraq. / Recusar).
 */

import {
  state,
  getActiveScene,
  getSceneById,
  getCombatTarget,
  applyDamageToPin,
  applyHealToPin
} from '../core/state.js';
import { getUiIcon } from './icons.js';
import { showToast } from './ui.js';
import { rollDiceOnBoard3D, preloadDice3D } from './dice3d.js';
import { resolveTargetDamageAffinity } from './dnd5e.js';

const TRAY_DICE = [2, 3, 4, 6, 8, 10, 12, 20];
const MAX_HISTORY = 120;

const chatState = {
  entries: [],
  filter: 'all', // 'all' | 'roll' | 'msg'
  isOpen: false,
  trayOpen: false,
  unreadCount: 0,
  qty: 1,
  mod: 0,
  advMode: 'normal', // 'normal' | 'adv' | 'dis'
  secretMode: false,
  initialized: false,
  animTimer: null
};

const PURE_DICE_REGEX =
  /^[+-]?\s*(?:\d*d\d+(?:k[hl]\d+)?)(?:\s*[+-]\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+))*$/i;

function fmtSigned(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function nowTimeStr() {
  const d = new Date();
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function getDefaultSpeaker() {
  if (state.role === 'gm') {
    return { name: 'Mestre', color: '#d4a64f', role: 'gm' };
  }
  const scene = getActiveScene();
  const owned = scene?.pins?.find((p) => p.id === state.activePlayerPinId);
  if (owned) {
    return { name: owned.name || 'Jogador', color: owned.color || '#2563eb', role: 'player' };
  }
  const nick = (localStorage.getItem('vtt_net_nick') || 'Jogador').trim() || 'Jogador';
  return { name: nick, color: '#2563eb', role: 'player' };
}

/**
 * Dobra APENAS a quantidade de dados da fórmula de dano (regra oficial D&D 5e de Crítico).
 * Modificadores fixos (+3, +5, etc.) permanecem intactos.
 */
function doubleDiceInFormula(rawExpr) {
  return String(rawExpr || '').replace(/(\d*)d(\d+)/gi, (_m, cnt, sides) => {
    const n = cnt ? Math.max(1, Number(cnt)) : 1;
    return Math.min(100, n * 2) + 'd' + sides;
  });
}

/**
 * Parser e avaliador de qualquer fórmula de dados (ex.: 2d6+1d4-1, 4d6kh3, 1d100+10).
 */
export function evaluateDiceFormula(rawExpr, { critMin = 20 } = {}) {
  const clean = String(rawExpr || '').replace(/\s+/g, '').replace(/−/g, '-');
  if (!clean) return null;
  const safeCritMin = Math.max(2, Math.min(20, Math.floor(Number(critMin) || 20)));

  const tokenRegex = /([+-]?)(\d*d\d+(?:k[hl]\d+)?|\d+)/gi;
  let match;
  let consumed = 0;
  const terms = [];
  const visualDice = [];
  let total = 0;
  let hasDice = false;
  let hasCrit = false;
  let hasFumble = false;

  while ((match = tokenRegex.exec(clean)) !== null) {
    if (match.index !== consumed) return null;
    consumed = tokenRegex.lastIndex;

    const sign = match[1] === '-' ? -1 : 1;
    const body = match[2];

    if (/d/i.test(body)) {
      hasDice = true;
      const m = /^(\d*)d(\d+)(?:k([hl])(\d+))?$/i.exec(body);
      if (!m) return null;
      const count = Math.max(1, Math.min(50, m[1] ? Number(m[1]) : 1));
      const sides = Math.max(2, Math.min(1000, Number(m[2])));
      const keepMode = m[3] ? m[3].toLowerCase() : null;
      const keepCount = m[4] ? Math.max(1, Math.min(count, Number(m[4]))) : count;

      const rolls = [];
      for (let i = 0; i < count; i++) {
        rolls.push({ val: 1 + Math.floor(Math.random() * sides), kept: true, idx: i });
      }

      if (keepMode && keepCount < count) {
        const sorted = [...rolls].sort((a, b) => (keepMode === 'h' ? b.val - a.val : a.val - b.val));
        const keptSet = new Set(sorted.slice(0, keepCount).map((r) => r.idx));
        rolls.forEach((r) => {
          r.kept = keptSet.has(r.idx);
        });
      }

      let subtotal = 0;
            rolls.forEach((r) => {
        if (r.kept) {
          subtotal += r.val;
          if (sides === 20 && r.val >= safeCritMin) hasCrit = true;
          if (sides === 20 && r.val === 1) hasFumble = true;
        }
        visualDice.push({
          sides,
          value: r.val,
          kept: r.kept,
          crit: r.kept && (sides === 20 ? r.val >= safeCritMin : (r.val === sides && sides >= 4)),
          fumble: r.kept && r.val === 1 && sides >= 4
        });
      });

      total += sign * subtotal;
      terms.push({
        kind: 'dice',
        sign,
        count,
        sides,
        keepMode,
        keepCount,
        rolls: rolls.map(({ val, kept }) => ({ val, kept })),
        subtotal
      });
    } else {
      const value = Number(body);
      if (!Number.isFinite(value)) return null;
      total += sign * value;
      terms.push({ kind: 'mod', sign, value });
    }

    if (terms.length >= 12) break;
  }

  if (consumed !== clean.length || !hasDice || terms.length === 0) return null;

  return {
    formula: clean,
    total,
    terms,
    visualDice,
    hasCrit,
    hasFumble
  };
}

/**
 * Avalia dano com suporte a texto de tipo ("1d8+3 Cortante"), dano fixo ("5")
 * e dobra automática apenas dos dados em caso de Acerto Crítico (20 Natural).
 */
function parseDamageInput(rawDamage, isCrit = false, fallbackType = '') {
  const str = String(rawDamage || '').trim();
  if (!str) return { result: null, note: '', damageType: fallbackType || '' };

  const m =
    /^([+-]?\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+)(?:\s*[+-]\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+))*)\s*(.*)$/i.exec(str);
  if (!m) {
    return { result: null, note: str, damageType: fallbackType || '' };
  }

  const expr = m[1].trim();
  const trailingType = (m[2] || '').trim() || fallbackType || '';

  if (/d/i.test(expr)) {
    const finalExpr = isCrit ? doubleDiceInFormula(expr) : expr;
    const res = evaluateDiceFormula(finalExpr);
    if (res) {
      res.isCritDoubled = Boolean(isCrit);
      res.damageType = trailingType;
    }
    return { result: res, note: '', damageType: trailingType };
  }

  const flatVal = Number(expr.replace(/\s+/g, ''));
  if (Number.isFinite(flatVal)) {
    return {
      result: {
        formula: String(flatVal),
        total: Math.max(0, flatVal),
        terms: [{ kind: 'mod', sign: flatVal < 0 ? -1 : 1, value: Math.abs(flatVal) }],
        visualDice: [],
        hasCrit: false,
        hasFumble: false,
        isCritDoubled: false,
        damageType: trailingType
      },
      note: '',
      damageType: trailingType
    };
  }

  return { result: null, note: str, damageType: trailingType };
}

/**
 * SVG facetado de poliedro para a bandeja 3D (D3, D4, D8, D10, D12, D20 e custom).
 */
function getPolyhedronSvg(sides) {
  switch (sides) {
    case 3:
      return '<polygon points="50,6 92,30 92,70 50,94 8,70 8,30" class="die-face-poly"/><path d="M50,6 L50,94 M8,30 L92,30 M8,70 L92,70" class="die-facet-line"/>';
    case 4:
      return '<polygon points="50,6 95,88 5,88" class="die-face-poly"/><path d="M50,6 L50,58 M5,88 L50,58 M95,88 L50,58" class="die-facet-line"/>';
    case 8:
      return '<polygon points="50,4 94,50 50,96 6,50" class="die-face-poly"/><polygon points="50,20 78,50 50,80 22,50" class="die-facet-inner"/><path d="M50,4 L50,20 M94,50 L78,50 M50,96 L50,80 M6,50 L22,50" class="die-facet-line"/>';
    case 10:
      return '<polygon points="50,4 92,42 74,94 26,94 8,42" class="die-face-poly"/><path d="M50,4 L50,94 M8,42 L50,56 L92,42 M26,94 L50,56 L74,94" class="die-facet-line"/>';
    case 12:
      return '<polygon points="50,4 93,35 77,88 23,88 7,35" class="die-face-poly"/><polygon points="50,20 76,39 66,70 34,70 24,39" class="die-facet-inner"/><path d="M50,4 L50,20 M93,35 L76,39 M77,88 L66,70 M23,88 L34,70 M7,35 L24,39" class="die-facet-line"/>';
    case 20:
      return '<polygon points="50,4 92,27 92,73 50,96 8,73 8,27" class="die-face-poly"/><polygon points="50,20 78,68 22,68" class="die-facet-inner"/><path d="M50,4 L50,20 M92,27 L78,68 M8,27 L22,68 M50,96 L22,68 M50,96 L78,68 M92,73 L78,68 M8,73 L22,68" class="die-facet-line"/>';
    default:
      return '<polygon points="30,6 70,6 94,30 94,70 70,94 30,94 6,70 6,30" class="die-face-poly"/><polygon points="36,20 64,20 80,36 80,64 64,80 36,80 20,64 20,36" class="die-facet-inner"/>';
  }
}

function animate3DDiceStage(visualDice = []) {
  const stage = document.getElementById('dice-3d-stage');
  if (!stage || !visualDice.length) return;

  clearTimeout(chatState.animTimer);
  stage.classList.remove('is-empty');
  stage.innerHTML = '';

  const maxShow = 6;
  const shown = visualDice.slice(0, maxShow);
  const overflow = visualDice.length - shown.length;

  shown.forEach((d, i) => {
    const wrap = document.createElement('div');
    wrap.className = `die3d-wrap ${d.crit ? 'is-crit' : ''} ${d.fumble ? 'is-fumble' : ''} ${d.kept === false ? 'is-dropped' : ''}`;
    wrap.style.setProperty('--delay', `${i * 55}ms`);

    if (d.sides === 6) {
      const f1 = d.value;
      const f2 = (d.value % 6) + 1;
      const f3 = ((d.value + 1) % 6) + 1;
      const f4 = ((d.value + 2) % 6) + 1;
      const f5 = ((d.value + 3) % 6) + 1;
      const f6 = ((d.value + 4) % 6) + 1;
      wrap.innerHTML = `
        <div class="die3d-cube rolling">
          <div class="cube-face face-front">${f1}</div>
          <div class="cube-face face-back">${f6}</div>
          <div class="cube-face face-right">${f2}</div>
          <div class="cube-face face-left">${f5}</div>
          <div class="cube-face face-top">${f3}</div>
          <div class="cube-face face-bottom">${f4}</div>
        </div>
        <span class="die3d-caption">D6</span>
      `;
    } else if (d.sides === 2) {
      wrap.innerHTML = `
        <div class="die3d-coin rolling">
          <div class="coin-face coin-front">${d.value}</div>
          <div class="coin-face coin-back">${d.value === 1 ? 2 : 1}</div>
        </div>
        <span class="die3d-caption">D2</span>
      `;
    } else {
      wrap.innerHTML = `
        <div class="die3d-poly die-s${d.sides} rolling">
          <div class="poly-back">
            <svg viewBox="0 0 100 100" aria-hidden="true">${getPolyhedronSvg(d.sides)}</svg>
          </div>
          <div class="poly-front">
            <svg viewBox="0 0 100 100" aria-hidden="true">${getPolyhedronSvg(d.sides)}</svg>
            <span class="poly-val">${d.value}</span>
          </div>
        </div>
        <span class="die3d-caption">D${d.sides}</span>
      `;
    }

    stage.appendChild(wrap);
  });

  if (overflow > 0) {
    const more = document.createElement('span');
    more.className = 'die3d-more-badge';
    more.textContent = `+${overflow}`;
    stage.appendChild(more);
  }

  chatState.animTimer = setTimeout(() => {
    stage.querySelectorAll('.rolling').forEach((el) => {
      el.classList.remove('rolling');
      el.classList.add('settled');
    });
  }, 680);
}

let boardDiceFadeTimer = null;
let boardDiceClearTimer = null;

function getOrCreateBoardDiceOverlay() {
  let el = document.getElementById('board-dice-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'board-dice-overlay';
    el.className = 'board-dice-overlay hidden';
    el.setAttribute('aria-hidden', 'true');
    const stageHost = document.querySelector('.board-stage') || document.body;
    stageHost.appendChild(el);
  }
  return el;
}

function animateBoard3DDice(visualDice = [], entry = null) {
  if (!visualDice.length) return;
  const overlay = getOrCreateBoardDiceOverlay();

  clearTimeout(boardDiceFadeTimer);
  clearTimeout(boardDiceClearTimer);

  overlay.classList.remove('hidden', 'fading-out');
  overlay.innerHTML = '';

  const cluster = document.createElement('div');
  cluster.className = 'board-dice-cluster';
  overlay.appendChild(cluster);

  const maxShow = 8;
  const shown = visualDice.slice(0, maxShow);
  const overflow = visualDice.length - shown.length;

  const hostW = overlay.clientWidth || window.innerWidth;
  const hostH = overlay.clientHeight || window.innerHeight;
  const cols = shown.length <= 4 ? shown.length : Math.ceil(shown.length / 2);
  const rows = Math.ceil(shown.length / cols);
  const gapX = hostW < 520 ? 64 : 84;
  const gapY = hostW < 520 ? 68 : 84;
  const throwDir = Math.random() < 0.5 ? 1 : -1;

  shown.forEach((d, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? shown.length - row * cols : cols;

    const jitterX = Math.round((Math.random() - 0.5) * 14);
    const jitterY = Math.round((Math.random() - 0.5) * 12);
    const landX = Math.round((col - (itemsInRow - 1) / 2) * gapX + jitterX);
    const landY = Math.round((row - (rows - 1) / 2) * gapY - 14 + jitterY);

    const startX = Math.round(throwDir * Math.min(480, hostW * 0.48) + (Math.random() - 0.5) * 110);
    const startY = Math.round(Math.min(260, hostH * 0.34) + (Math.random() - 0.5) * 90);
    const finalTilt = Math.round((Math.random() - 0.5) * 24);
    const delayMs = i * 70;

    const mover = document.createElement('div');
    mover.className = 'board-die-mover';
    mover.style.setProperty('--sx', startX + 'px');
    mover.style.setProperty('--sy', startY + 'px');
    mover.style.setProperty('--ex', landX + 'px');
    mover.style.setProperty('--ey', landY + 'px');
    mover.style.setProperty('--delay', delayMs + 'ms');
    mover.style.setProperty('--tilt', finalTilt + 'deg');

    const stateCls =
      (d.crit ? ' is-crit' : '') +
      (d.fumble ? ' is-fumble' : '') +
      (d.kept === false ? ' is-dropped' : '');

    let dieHtml = '';
    if (d.sides === 6) {
      const f1 = d.value;
      const f2 = (d.value % 6) + 1;
      const f3 = ((d.value + 1) % 6) + 1;
      const f4 = ((d.value + 2) % 6) + 1;
      const f5 = ((d.value + 3) % 6) + 1;
      const f6 = ((d.value + 4) % 6) + 1;
      dieHtml =
        '<div class="board-die-cube' + stateCls + '">' +
          '<div class="bd-cube-face bd-front">' + f1 + '</div>' +
          '<div class="bd-cube-face bd-back">' + f6 + '</div>' +
          '<div class="bd-cube-face bd-right">' + f2 + '</div>' +
          '<div class="bd-cube-face bd-left">' + f5 + '</div>' +
          '<div class="bd-cube-face bd-top">' + f3 + '</div>' +
          '<div class="bd-cube-face bd-bottom">' + f4 + '</div>' +
        '</div>';
    } else if (d.sides === 2) {
      const backVal = d.value === 1 ? 2 : 1;
      dieHtml =
        '<div class="board-die-coin' + stateCls + '">' +
          '<div class="bd-coin-face bd-coin-front">' + d.value + '</div>' +
          '<div class="bd-coin-face bd-coin-back">' + backVal + '</div>' +
        '</div>';
    } else {
      const svg = getPolyhedronSvg(d.sides);
      dieHtml =
        '<div class="board-die-poly' + stateCls + '">' +
          '<div class="bd-poly-layer bd-poly-back"><svg viewBox="0 0 100 100" aria-hidden="true">' + svg + '</svg></div>' +
          '<div class="bd-poly-layer bd-poly-mid"><svg viewBox="0 0 100 100" aria-hidden="true">' + svg + '</svg></div>' +
          '<div class="bd-poly-layer bd-poly-front">' +
            '<svg viewBox="0 0 100 100" aria-hidden="true">' + svg + '</svg>' +
            '<span class="bd-poly-val">' + d.value + '</span>' +
          '</div>' +
        '</div>';
    }

    mover.innerHTML =
      '<div class="board-die-shadow"></div>' +
      '<div class="board-die-bouncer">' + dieHtml + '</div>' +
      '<span class="board-die-tag">D' + d.sides + '</span>';

    cluster.appendChild(mover);
  });

  if (entry) {
    const banner = document.createElement('div');
    const bannerTone = entry.hasCrit ? ' crit' : entry.hasFumble ? ' fumble' : '';
    banner.className = 'board-dice-banner glass' + bannerTone;
    banner.style.setProperty('--banner-y', Math.round((rows * gapY) / 2 + 34) + 'px');

    const titleSpan = document.createElement('span');
    titleSpan.className = 'bd-banner-title';
    const extraTxt = overflow > 0 ? ' (+' + overflow + ' dados)' : '';
    titleSpan.textContent =
      (entry.speaker || 'Mesa') + ' • ' + (entry.label || entry.formula || 'Rolagem') + extraTxt;

    const totalStrong = document.createElement('strong');
    totalStrong.className = 'bd-banner-total';
    totalStrong.textContent = String(entry.total ?? 0);

    banner.appendChild(titleSpan);
    banner.appendChild(totalStrong);

    if (entry.attackResolution) {
      const ar = entry.attackResolution;
      const verdictBadge = document.createElement('span');
      verdictBadge.className = 'bd-banner-dmg ' + (ar.hit ? 'is-hit' : 'is-miss');
      verdictBadge.textContent = ar.hit ? 'ACERTOU ' + ar.targetName : 'ERROU ' + ar.targetName;
      banner.appendChild(verdictBadge);
    }

    if (entry.damageResult) {
      const dmgBadge = document.createElement('span');
      dmgBadge.className = 'bd-banner-dmg';
      const rejected = entry.attackResolution && !entry.attackResolution.hit;
      dmgBadge.textContent = rejected
        ? 'Dano: ' + entry.damageResult.total + ' (Rejeitado)'
        : 'Dano: ' + entry.damageResult.total;
      banner.appendChild(dmgBadge);
    }
    if (entry.secret) {
      const secBadge = document.createElement('span');
      secBadge.className = 'bd-banner-secret';
      secBadge.textContent = 'Só Mestre';
      banner.appendChild(secBadge);
    }

    overlay.appendChild(banner);
  }

  boardDiceFadeTimer = setTimeout(() => {
    overlay.classList.add('fading-out');
  }, 3800);

  boardDiceClearTimer = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('fading-out');
    overlay.innerHTML = '';
  }, 4350);
}

// ========================================================
// AVISO FLUTUANTE DE APROVAÇÃO DE DANO AUTOMÁTICO (MESTRE)
// ========================================================
function getOrCreateGmDamageQueue() {
  let el = document.getElementById('gm-dmg-approval-stack');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gm-dmg-approval-stack';
    el.className = 'gm-dmg-approval-stack';
    const host = document.querySelector('.board-stage') || document.body;
    host.appendChild(el);
  }
  return el;
}

function dismissGmDamageCard(entryId) {
  const card = document.querySelector('.gm-dmg-card[data-entry-id="' + entryId + '"]');
  if (card) card.remove();
}

const SAVE_AB_MAP = {
  FOR: 'str',
  DES: 'dex',
  CON: 'con',
  INT: 'int',
  SAB: 'wis',
  CAR: 'cha'
};

function formatAppliedModeLabel(mode) {
  if (mode === 'half') return 'Metade ½';
  if (mode === 'double') return 'Dobro 2×';
  if (mode === 'immune') return 'Imune 0';
  if (mode === 'saved_none') return 'Anulado 0';
  if (mode === 'manual') return 'Manual';
  return 'Completo';
}

function isTargetOwnedByCurrentPlayer(sceneId, targetPinId) {
  if (state.role === 'gm') return false;
  if (state.activePlayerPinId) {
    return state.activePlayerPinId === targetPinId;
  }
  const scene = getSceneById(sceneId) || getActiveScene();
  const players = (scene?.pins || []).filter(
    (p) => p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')
  );
  return players.length === 1 && players[0].id === targetPinId;
}

function canCurrentUserResolveDamage(ar) {
  if (!ar || !ar.hit || ar.status !== 'pending' || !(ar.damageAmount > 0)) return false;
  if (ar.targetIsPlayer) return isTargetOwnedByCurrentPlayer(ar.sceneId, ar.targetPinId);
  return state.role === 'gm';
}

function canCurrentUserActOnSpellSave(ss) {
  if (!ss) return false;
  if (ss.status !== 'awaiting_save' && ss.status !== 'awaiting_damage') return false;
  if (ss.targetIsPlayer) return isTargetOwnedByCurrentPlayer(ss.sceneId, ss.targetPinId);
  return state.role === 'gm';
}

function canCurrentUserApplySpellHeal(sh) {
  if (!sh || sh.status !== 'pending' || !(sh.healAmount > 0)) return false;
  if (state.role === 'gm') return true;
  if (sh.targetIsPlayer && isTargetOwnedByCurrentPlayer(sh.sceneId, sh.targetPinId)) return true;
  if (sh.casterPinId && state.activePlayerPinId === sh.casterPinId) return true;
  return false;
}

function getPinSaveBonus(pin, abKey) {
  const sheet = pin?.sheet || {};
  const score = Number(sheet.abilities?.[abKey]);
  const mod = Math.floor(((Number.isFinite(score) ? score : 10) - 10) / 2);
  const lv = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
  const prof = Math.ceil(lv / 4) + 1;
  const isProf = Boolean(sheet.saves?.[abKey]);
  return { bonus: mod + (isProf ? prof : 0), isProf };
}

function enrichAttackAffinityForGm(entry) {
  if (state.role !== 'gm') return;
  const ar = entry?.attackResolution;
  if (!ar || ar.targetIsPlayer || !ar.hit || !(ar.damageAmount > 0) || ar.status !== 'pending') return;

  const scene = getSceneById(ar.sceneId) || getActiveScene();
  const targetPin = scene?.pins?.find((p) => p.id === ar.targetPinId);
  if (!targetPin) return;

  const res = resolveTargetDamageAffinity(targetPin, ar.damageType || '', ar.damageAmount);
  ar.autoResolved = Boolean(res.autoResolved);
  ar.autoAffinity = res.affinity || 'normal';
  ar.autoAffinityLabel = res.label || '';
  ar.suggestedMode = res.mode || 'full';
  ar.suggestedDamage = res.finalDamage;
}

function computeSpellSaveSuggestedDamage(ss) {
  const base = Math.max(0, Number(ss.baseDamage) || 0);
  const success = Boolean(ss.saveRoll?.success);
  let ruleDmg = base;
  let ruleMode = 'full';

  if (success) {
    if (ss.saveEffect === 'half') {
      ruleDmg = Math.floor(base / 2);
      ruleMode = 'half';
    } else if (ss.saveEffect === 'none') {
      ruleDmg = 0;
      ruleMode = 'saved_none';
    }
  }

  let finalDmg = ruleDmg;
  let affinityLabel = '';
  let affinity = 'normal';

  if (state.role === 'gm' && !ss.targetIsPlayer && ruleDmg > 0) {
    const scene = getSceneById(ss.sceneId) || getActiveScene();
    const targetPin = scene?.pins?.find((p) => p.id === ss.targetPinId);
    if (targetPin) {
      const aff = resolveTargetDamageAffinity(targetPin, ss.damageType || '', ruleDmg);
      if (aff.autoResolved) {
        finalDmg = aff.finalDamage;
        affinity = aff.affinity || 'normal';
        affinityLabel = aff.label || '';
        if (aff.mode === 'immune') ruleMode = 'immune';
        else if (aff.mode === 'half' && ruleMode === 'full') ruleMode = 'half';
        else if (aff.mode === 'double' && ruleMode === 'full') ruleMode = 'double';
      }
    }
  }

  return { base, ruleDmg, finalDmg, ruleMode, affinity, affinityLabel };
}

function resolveAttackDamage(entryId, decision, manualAmount = null) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const ar = entry?.attackResolution;
  if (!canCurrentUserResolveDamage(ar)) {
    dismissGmDamageCard(entryId);
    return;
  }

  if (decision === 'decline') {
    ar.status = 'declined';
    ar.appliedDamage = 0;
    ar.appliedMode = 'decline';
    ar.tempAbsorbed = 0;
    showToast(
      ar.targetIsPlayer
        ? 'Dano recusado — ajuste sua vida manualmente na barra ou ficha.'
        : 'Dano recusado — ajuste manual na barra ou ficha de ' + ar.targetName + '.'
    );
  } else {
    const base = Math.max(0, Number(ar.damageAmount) || 0);
    const finalDmg =
      decision === 'manual' && manualAmount !== null
        ? Math.max(0, Math.floor(Number(manualAmount) || 0))
        : decision === 'immune'
        ? 0
        : decision === 'half'
        ? Math.floor(base / 2)
        : decision === 'double'
        ? base * 2
        : base;

    const out = applyDamageToPin(ar.sceneId, ar.targetPinId, finalDmg);
    if (!out) {
      showToast('Alvo "' + ar.targetName + '" não encontrado no mapa.', 'error');
      return;
    }

    ar.status = 'accepted';
    ar.appliedDamage = finalDmg;
    ar.appliedMode = decision;
    ar.tempAbsorbed = out.absorbed || 0;

    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: {
          sceneId: ar.sceneId,
          pinId: ar.targetPinId,
          hp: out.newHp,
          maxHp: out.maxHp,
          ac: out.ac
        }
      })
    );

    const tempTxt = out.absorbed > 0 ? ' (' + out.absorbed + ' absorvido por HP Temp.)' : '';
    const modeTxt = decision === 'full' ? '' : ' [' + formatAppliedModeLabel(decision) + ']';
    showToast(
      finalDmg === 0
        ? ar.targetName + ' sofreu 0 de dano!'
        : 'Dano aplicado em ' + ar.targetName + ': −' + finalDmg + ' PV' + modeTxt + tempTxt
    );
  }

  dismissGmDamageCard(entryId);
  renderChatFeed();

  window.dispatchEvent(
    new CustomEvent('vtt:chat-resolve', {
      detail: {
        entryId,
        status: ar.status,
        appliedDamage: ar.appliedDamage,
        appliedMode: ar.appliedMode,
        tempAbsorbed: ar.tempAbsorbed || 0,
        targetIsPlayer: Boolean(ar.targetIsPlayer)
      }
    })
  );
}

function executeSpellSaveRoll(entryId, advMode = 'normal') {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const ss = entry?.spellSave;
  if (!ss || ss.status !== 'awaiting_save' || !canCurrentUserActOnSpellSave(ss)) return;

  const scene = getSceneById(ss.sceneId) || getActiveScene();
  const targetPin = scene?.pins?.find((p) => p.id === ss.targetPinId);
  const abKey = ss.abilityKey || SAVE_AB_MAP[ss.abilityShort] || 'dex';
  const { bonus, isProf } = getPinSaveBonus(targetPin, abKey);

  const dicePart = advMode === 'adv' ? '2d20kh1' : advMode === 'dis' ? '2d20kl1' : '1d20';
  const formula = dicePart + (bonus === 0 ? '' : fmtSigned(bonus));
  const res = evaluateDiceFormula(formula);
  if (!res) return;

  const success = res.total >= Number(ss.dc || 10);
  ss.saveRoll = {
    total: res.total,
    bonus,
    isProf,
    advMode,
    formula: res.formula,
    terms: res.terms,
    hasCrit: res.hasCrit,
    hasFumble: res.hasFumble,
    success
  };

  // Anima o D20 em 3D no tabuleiro
  if (Array.isArray(res.visualDice) && res.visualDice.length) {
    const fakeEntry = {
      speaker: ss.targetName,
      label: 'Resistência ' + ss.abilityShort + ' (CD ' + ss.dc + ') — ' + (success ? 'SUCESSO!' : 'FALHA!'),
      total: res.total,
      hasCrit: res.hasCrit,
      hasFumble: res.hasFumble
    };
    rollDiceOnBoard3D(res.visualDice, fakeEntry).then((ok) => {
      if (!ok) {
        animate3DDiceStage(res.visualDice);
        animateBoard3DDice(res.visualDice, fakeEntry);
      } else {
        animate3DDiceStage(res.visualDice);
      }
    });
  }

  const hasDamage = Number(ss.baseDamage) > 0 && ss.saveEffect !== 'condition';
  if (!hasDamage) {
    ss.status = 'resolved';
    ss.appliedDamage = 0;
    ss.appliedMode = success ? 'saved_none' : 'effect';
    showToast(
      ss.targetName +
        ': ' +
        (success ? 'SUCESSO' : 'FALHA') +
        ' na resistência de ' +
        ss.abilityShort +
        ' (' +
        res.total +
        ' vs CD ' +
        ss.dc +
        ')!'
    );
  } else {
    ss.status = 'awaiting_damage';
    const sug = computeSpellSaveSuggestedDamage(ss);
    ss.suggestedDamage = sug.finalDmg;
    ss.suggestedMode = sug.ruleMode;
    ss.affinity = sug.affinity;
    ss.affinityLabel = sug.affinityLabel;
    showToast(
      ss.targetName +
        ': ' +
        (success ? 'SUCESSO' : 'FALHA') +
        ' (' +
        res.total +
        ' vs CD ' +
        ss.dc +
        ') — dano sugerido: ' +
        sug.finalDmg +
        ' PV.'
    );
  }

  dismissGmDamageCard(entryId);
  renderChatFeed();
  if (canCurrentUserActOnSpellSave(ss)) {
    showSpellActionFloatingCard(entry);
  }

  window.dispatchEvent(
    new CustomEvent('vtt:chat-resolve', {
      detail: {
        entryId,
        resolveKind: 'spellSave',
        spellSave: {
          ...ss,
          affinity: 'normal',
          affinityLabel: ''
        }
      }
    })
  );
}

function resolveSpellSaveDamage(entryId, decision, manualAmount = null) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const ss = entry?.spellSave;
  if (!ss || ss.status !== 'awaiting_damage' || !canCurrentUserActOnSpellSave(ss)) {
    dismissGmDamageCard(entryId);
    return;
  }

  if (decision === 'decline') {
    ss.status = 'declined';
    ss.appliedDamage = 0;
    ss.appliedMode = 'decline';
    ss.tempAbsorbed = 0;
    showToast('Dano da magia recusado (ajuste manual).');
  } else {
    const base = Math.max(0, Number(ss.baseDamage) || 0);
    const finalDmg =
      decision === 'manual' && manualAmount !== null
        ? Math.max(0, Math.floor(Number(manualAmount) || 0))
        : decision === 'saved_none' || decision === 'immune'
        ? 0
        : decision === 'half'
        ? Math.floor(base / 2)
        : decision === 'double'
        ? base * 2
        : decision === 'suggested'
        ? Math.max(0, Number(ss.suggestedDamage ?? base))
        : base;

    const out = finalDmg > 0 ? applyDamageToPin(ss.sceneId, ss.targetPinId, finalDmg) : { absorbed: 0 };
    if (finalDmg > 0 && !out) {
      showToast('Alvo "' + ss.targetName + '" não encontrado no mapa.', 'error');
      return;
    }

    ss.status = 'resolved';
    ss.appliedDamage = finalDmg;
    ss.appliedMode = decision === 'suggested' ? (ss.suggestedMode || 'full') : decision;
    ss.tempAbsorbed = out?.absorbed || 0;

    if (finalDmg > 0 && out) {
      window.dispatchEvent(
        new CustomEvent('vtt:pin-stats-changed', {
          detail: {
            sceneId: ss.sceneId,
            pinId: ss.targetPinId,
            hp: out.newHp,
            maxHp: out.maxHp,
            ac: out.ac
          }
        })
      );
    }

    const tempTxt = out?.absorbed > 0 ? ' (' + out.absorbed + ' absorvido por HP Temp.)' : '';
    showToast(
      finalDmg === 0
        ? ss.targetName + ' sofreu 0 de dano!'
        : 'Dano de ' + ss.spellName + ' em ' + ss.targetName + ': −' + finalDmg + ' PV' + tempTxt
    );
  }

  dismissGmDamageCard(entryId);
  renderChatFeed();

  window.dispatchEvent(
    new CustomEvent('vtt:chat-resolve', {
      detail: {
        entryId,
        resolveKind: 'spellSave',
        spellSave: {
          ...ss,
          affinity: 'normal',
          affinityLabel: ''
        }
      }
    })
  );
}

function resolveSpellHeal(entryId, decision, manualAmount = null) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const sh = entry?.spellHeal;
  if (!sh || sh.status !== 'pending' || !canCurrentUserApplySpellHeal(sh)) {
    dismissGmDamageCard(entryId);
    return;
  }

  if (decision === 'decline') {
    sh.status = 'declined';
    sh.appliedHeal = 0;
    showToast('Cura não aplicada automaticamente.');
  } else {
    const val =
      decision === 'manual' && manualAmount !== null
        ? Math.max(0, Math.floor(Number(manualAmount) || 0))
        : Math.max(0, Number(sh.healAmount) || 0);

    const out = applyHealToPin(sh.sceneId, sh.targetPinId, val, {
      isTempHp: Boolean(sh.isTempHp),
      isMaxHpBoost: Boolean(sh.isMaxHpBoost)
    });
    if (!out) {
      showToast('Alvo "' + sh.targetName + '" não encontrado no mapa.', 'error');
      return;
    }

    sh.status = 'accepted';
    sh.appliedHeal = val;
    sh.gainedHeal = out.gained;

    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: {
          sceneId: sh.sceneId,
          pinId: sh.targetPinId,
          hp: out.newHp,
          maxHp: out.maxHp,
          ac: out.ac
        }
      })
    );

    const kindLbl = sh.isTempHp
      ? 'PV Temporários'
      : sh.isMaxHpBoost
      ? 'PV Máx/Atual'
      : 'PV';
    showToast(sh.targetName + ' recebeu +' + val + ' ' + kindLbl + '!');
  }

  dismissGmDamageCard(entryId);
  renderChatFeed();

  window.dispatchEvent(
    new CustomEvent('vtt:chat-resolve', {
      detail: {
        entryId,
        resolveKind: 'spellHeal',
        spellHeal: { ...sh }
      }
    })
  );
}

function showGmDamageApprovalCard(entry) {
  const ar = entry?.attackResolution;
  if (!canCurrentUserResolveDamage(ar)) return;
  if (document.querySelector('.gm-dmg-card[data-entry-id="' + entry.id + '"]')) return;

  const stack = getOrCreateGmDamageQueue();
  const base = Math.max(0, Number(ar.damageAmount) || 0);
  const half = Math.floor(base / 2);
  const dbl = base * 2;
  const dmgTypeTxt = ar.damageType ? ' ' + ar.damageType : '';

  const isAuto = !ar.targetIsPlayer && Boolean(ar.autoResolved);
  const sugDmg = Number.isFinite(Number(ar.suggestedDamage)) ? Number(ar.suggestedDamage) : base;
  const sugMode = ar.suggestedMode || 'full';

  const autoPillHtml =
    isAuto && ar.autoAffinityLabel
      ? '<div class="gm-dmg-auto-pill aff-tag-' + (ar.autoAffinity || 'normal') + '">' +
          ar.autoAffinityLabel +
        '</div>'
      : '';

  const actionsHtml = isAuto
    ? '<button type="button" class="btn btn-primary btn-sm" data-dec="' + sugMode + '">' +
        (sugDmg === 0 ? 'Aceitar (0 PV)' : 'Aceitar (−' + sugDmg + ')') +
      '</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" data-dec="decline" title="Não aplicar automaticamente">Recusar</button>'
    : '<button type="button" class="btn btn-primary btn-sm" data-dec="full">Aceitar (−' + base + ')</button>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-dec="half" title="Resistência (metade)">½ (−' + half + ')</button>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-dec="double" title="Fraqueza (dobro)">2× (−' + dbl + ')</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" data-dec="decline" title="Não aplicar automaticamente">Recusar</button>';

  const titleTxt = ar.targetIsPlayer
    ? 'Você foi atingido! Confirmar Dano'
    : 'Confirmar Dano Automático';

  const card = document.createElement('div');
  card.className = 'gm-dmg-card glass' + (ar.isCrit ? ' is-crit' : '');
  card.dataset.entryId = entry.id;
  card.innerHTML =
    '<div class="gm-dmg-head">' +
      '<strong>' + getUiIcon('swords', 14) + '<span>' + titleTxt + '</span></strong>' +
      (ar.isCrit ? '<span class="gm-dmg-crit-pill">CRÍTICO 2×</span>' : '') +
    '</div>' +
    '<div class="gm-dmg-summary"></div>' +
    '<div class="gm-dmg-meta"></div>' +
    autoPillHtml +
    '<div class="gm-dmg-actions">' + actionsHtml + '</div>' +
    '<div class="dmg-manual-row">' +
      '<input type="number" class="dmg-manual-input" min="0" max="9999" value="' + sugDmg + '" title="Dano manual (modificadores/habilidades)" />' +
      '<button type="button" class="btn btn-secondary btn-sm dmg-manual-apply">Aplicar Manual</button>' +
    '</div>';

  card.querySelector('.gm-dmg-summary').textContent =
    (entry.speaker || 'Atacante') +
    ' acertou ' +
    ar.targetName +
    ' • ' +
    (isAuto && sugDmg !== base ? base + ' → ' + sugDmg : base) +
    dmgTypeTxt;
    card.querySelector('.gm-dmg-meta').textContent = ar.autoHit
    ? 'Acerto Automático (' + (entry.label || 'Magia') + ')'
    : 'Ataque ' + (entry.total ?? 0) + ' vs CA ' + ar.targetAc +
      (ar.isCrit ? (ar.critMin && ar.critMin < 20 ? ' (Crítico ' + ar.critMin + '–20)' : ' (20 Natural)') : '');

  card.querySelectorAll('button[data-dec]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      resolveAttackDamage(entry.id, btn.dataset.dec);
    };
  });
  const manInp = card.querySelector('.dmg-manual-input');
  card.querySelector('.dmg-manual-apply').onclick = (e) => {
    e.stopPropagation();
    resolveAttackDamage(entry.id, 'manual', manInp.value);
  };

  stack.appendChild(card);
}

function showSpellActionFloatingCard(entry) {
  const ss = entry?.spellSave;
  const sh = entry?.spellHeal;
  if (document.querySelector('.gm-dmg-card[data-entry-id="' + entry.id + '"]')) return;
  const stack = getOrCreateGmDamageQueue();

  // 1. Card Flutuante de Teste de Resistência / Dano de Magia
  if (ss && canCurrentUserActOnSpellSave(ss)) {
    const card = document.createElement('div');
    card.className = 'gm-dmg-card glass is-save';
    card.dataset.entryId = entry.id;

    if (ss.status === 'awaiting_save') {
      const scene = getSceneById(ss.sceneId) || getActiveScene();
      const targetPin = scene?.pins?.find((p) => p.id === ss.targetPinId);
      const { bonus } = getPinSaveBonus(targetPin, ss.abilityKey || SAVE_AB_MAP[ss.abilityShort] || 'dex');
      let localAdv = 'normal';

      card.innerHTML =
        '<div class="gm-dmg-head">' +
          '<strong>' + getUiIcon('d20', 14) + '<span>Teste de Resistência (' + ss.abilityShort + ')</span></strong>' +
          '<span class="mini-badge">CD ' + ss.dc + '</span>' +
        '</div>' +
        '<div class="gm-dmg-summary"></div>' +
        '<div class="gm-dmg-meta"></div>' +
        '<div class="gm-dmg-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" id="fl-roll-save-btn">Rolar ' + ss.abilityShort + ' (' + fmtSigned(bonus) + ')</button>' +
          '<div class="spcat-adv-group">' +
            '<button type="button" class="spcat-adv-btn active" data-sadv="normal" title="Normal">N</button>' +
            '<button type="button" class="spcat-adv-btn" data-sadv="adv" title="Vantagem">V</button>' +
            '<button type="button" class="spcat-adv-btn" data-sadv="dis" title="Desvantagem">D</button>' +
          '</div>' +
        '</div>';

      card.querySelector('.gm-dmg-summary').textContent =
        ss.targetName + ' atingido por ' + ss.spellName + ' (' + (entry.speaker || 'Conjurador') + ')';
      const ruleTxt =
        ss.baseDamage > 0
          ? 'Dano base: ' + ss.baseDamage + (ss.damageType ? ' ' + ss.damageType : '') +
            (ss.saveEffect === 'half' ? ' • Sucesso: metade' : ss.saveEffect === 'none' ? ' • Sucesso: anula' : '')
          : 'Resistir ao efeito da magia';
      card.querySelector('.gm-dmg-meta').textContent = ruleTxt;

      card.querySelectorAll('[data-sadv]').forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          localAdv = b.dataset.sadv || 'normal';
          card.querySelectorAll('[data-sadv]').forEach((x) => x.classList.toggle('active', x === b));
        };
      });
      card.querySelector('#fl-roll-save-btn').onclick = (e) => {
        e.stopPropagation();
        executeSpellSaveRoll(entry.id, localAdv);
      };
      stack.appendChild(card);
      return;
    }

    if (ss.status === 'awaiting_damage') {
      const sug = computeSpellSaveSuggestedDamage(ss);
      ss.suggestedDamage = sug.finalDmg;
      ss.suggestedMode = sug.ruleMode;
      const base = sug.base;
      const half = Math.floor(base / 2);
      const isSuccess = Boolean(ss.saveRoll?.success);

      const affHtml = sug.affinityLabel
        ? '<div class="gm-dmg-auto-pill aff-tag-' + sug.affinity + '">' + sug.affinityLabel + '</div>'
        : '';

      card.innerHTML =
        '<div class="gm-dmg-head">' +
          '<strong>' + getUiIcon('swords', 14) + '<span>' + (isSuccess ? '✓ SUCESSO' : '✕ FALHA') + ' — Aplicar Dano</span></strong>' +
          '<span class="mini-badge">' + (ss.saveRoll?.total ?? 0) + ' vs CD ' + ss.dc + '</span>' +
        '</div>' +
        '<div class="gm-dmg-summary"></div>' +
        affHtml +
        '<div class="gm-dmg-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" data-sdec="suggested">' +
            (sug.finalDmg === 0 ? 'Confirmar (0 PV)' : 'Aplicar (−' + sug.finalDmg + ')') +
          '</button>' +
          (sug.finalDmg !== base
            ? '<button type="button" class="btn btn-secondary btn-sm" data-sdec="full">Cheio (−' + base + ')</button>'
            : '') +
          (sug.finalDmg !== half
            ? '<button type="button" class="btn btn-secondary btn-sm" data-sdec="half">½ (−' + half + ')</button>'
            : '') +
          '<button type="button" class="btn btn-danger-ghost btn-sm" data-sdec="decline">Recusar</button>' +
        '</div>' +
        '<div class="dmg-manual-row">' +
          '<input type="number" class="dmg-manual-input" min="0" max="9999" value="' + sug.finalDmg + '" title="Dano manual (modificadores/habilidades)" />' +
          '<button type="button" class="btn btn-secondary btn-sm dmg-manual-apply">Aplicar Manual</button>' +
        '</div>';

      card.querySelector('.gm-dmg-summary').textContent =
        ss.targetName + ' • ' + ss.spellName + ' (' + base + (ss.damageType ? ' ' + ss.damageType : '') + ')';

      card.querySelectorAll('button[data-sdec]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          resolveSpellSaveDamage(entry.id, btn.dataset.sdec);
        };
      });
      const manInp = card.querySelector('.dmg-manual-input');
      card.querySelector('.dmg-manual-apply').onclick = (e) => {
        e.stopPropagation();
        resolveSpellSaveDamage(entry.id, 'manual', manInp.value);
      };
      stack.appendChild(card);
      return;
    }
  }

  // 2. Card Flutuante de Cura / PV Temporários no Alvo
  if (sh && canCurrentUserApplySpellHeal(sh)) {
    const val = Math.max(0, Number(sh.healAmount) || 0);
    const kindLbl = sh.isTempHp ? 'PV Temp.' : sh.isMaxHpBoost ? 'PV Máx/Atual' : 'PV';
    const card = document.createElement('div');
    card.className = 'gm-dmg-card glass is-heal';
    card.dataset.entryId = entry.id;
    card.innerHTML =
      '<div class="gm-dmg-head">' +
        '<strong>' + getUiIcon('heart', 14) + '<span>Confirmar Cura em ' + sh.targetName + '</span></strong>' +
      '</div>' +
      '<div class="gm-dmg-summary"></div>' +
      '<div class="gm-dmg-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-hdec="accept">Curar (+' + val + ' ' + kindLbl + ')</button>' +
        '<button type="button" class="btn btn-danger-ghost btn-sm" data-hdec="decline">Ignorar</button>' +
      '</div>' +
      '<div class="dmg-manual-row">' +
        '<input type="number" class="dmg-manual-input" min="0" max="9999" value="' + val + '" title="Ajuste manual de cura" />' +
        '<button type="button" class="btn btn-secondary btn-sm dmg-manual-apply">Aplicar Manual</button>' +
      '</div>';

    card.querySelector('.gm-dmg-summary').textContent =
      (entry.speaker || 'Conjurador') + ' conjurou ' + sh.spellName + ' em ' + sh.targetName;

    card.querySelectorAll('button[data-hdec]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        resolveSpellHeal(entry.id, btn.dataset.hdec);
      };
    });
    const manInp = card.querySelector('.dmg-manual-input');
    card.querySelector('.dmg-manual-apply').onclick = (e) => {
      e.stopPropagation();
      resolveSpellHeal(entry.id, 'manual', manInp.value);
    };
    stack.appendChild(card);
  }
}

function canCurrentUserActOnAoeTarget(t, mode) {
  if (!t) return false;
  if (mode === 'save') {
    if (t.status !== 'awaiting_save' && t.status !== 'awaiting_damage') return false;
    return t.targetIsPlayer ? isTargetOwnedByCurrentPlayer(t.sceneId, t.targetPinId) : state.role === 'gm';
  }
  if (mode === 'heal') {
    if (t.status !== 'pending' || !(t.healAmount > 0)) return false;
    if (state.role === 'gm') return true;
    if (t.targetIsPlayer && isTargetOwnedByCurrentPlayer(t.sceneId, t.targetPinId)) return true;
    return Boolean(t.casterPinId && state.activePlayerPinId === t.casterPinId);
  }
  if (mode === 'auto_damage') {
    if (t.status !== 'pending' || !(t.baseDamage > 0)) return false;
    return t.targetIsPlayer ? isTargetOwnedByCurrentPlayer(t.sceneId, t.targetPinId) : state.role === 'gm';
  }
  return false;
}

function emitAoeTargetResolve(entryId, target) {
  window.dispatchEvent(
    new CustomEvent('vtt:chat-resolve', {
      detail: {
        entryId,
        resolveKind: 'spellAoe',
        targetPinId: target.targetPinId,
        targetPatch: {
          status: target.status,
          saveRoll: target.saveRoll || null,
          appliedDamage: target.appliedDamage || 0,
          appliedMode: target.appliedMode || null,
          appliedHeal: target.appliedHeal || 0,
          tempAbsorbed: target.tempAbsorbed || 0
        }
      }
    })
  );
}

function executeAoeTargetSaveRoll(entryId, targetPinId, advMode = 'normal', silent = false) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const aoe = entry?.spellAoe;
  const t = aoe?.targets?.find((x) => x.targetPinId === targetPinId);
  if (!t || t.status !== 'awaiting_save' || !canCurrentUserActOnAoeTarget(t, 'save')) return;

  const scene = getSceneById(t.sceneId) || getActiveScene();
  const targetPin = scene?.pins?.find((p) => p.id === t.targetPinId);
  const abKey = aoe.abilityKey || SAVE_AB_MAP[aoe.abilityShort] || 'dex';
  const { bonus, isProf } = getPinSaveBonus(targetPin, abKey);

  const dicePart = advMode === 'adv' ? '2d20kh1' : advMode === 'dis' ? '2d20kl1' : '1d20';
  const res = evaluateDiceFormula(dicePart + (bonus === 0 ? '' : fmtSigned(bonus)));
  if (!res) return;

  const success = res.total >= Number(aoe.dc || 10);
  t.saveRoll = {
    total: res.total,
    bonus,
    isProf,
    advMode,
    terms: res.terms,
    success
  };

  const hasDamage = Number(t.baseDamage) > 0 && aoe.saveEffect !== 'condition';
  if (!hasDamage) {
    t.status = 'resolved';
    t.appliedDamage = 0;
    t.appliedMode = success ? 'saved_none' : 'effect';
  } else {
    t.status = 'awaiting_damage';
    const sug = computeSpellSaveSuggestedDamage({
      ...t,
      saveEffect: aoe.saveEffect,
      damageType: aoe.damageType
    });
    t.suggestedDamage = sug.finalDmg;
    t.suggestedMode = sug.ruleMode;
    t.affinity = sug.affinity;
    t.affinityLabel = sug.affinityLabel;
  }

  if (!silent) {
    showToast(t.targetName + ': ' + (success ? 'SUCESSO' : 'FALHA') + ' (' + res.total + ' vs CD ' + aoe.dc + ')');
  }

  emitAoeTargetResolve(entryId, t);
  syncPendingApprovalCards();
  renderChatFeed();
}

function resolveAoeTargetDamage(entryId, targetPinId, decision, manualAmount = null, silent = false) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const aoe = entry?.spellAoe;
  const t = aoe?.targets?.find((x) => x.targetPinId === targetPinId);
  if (!t || !canCurrentUserActOnAoeTarget(t, aoe.mode)) return;

  if (decision === 'decline') {
    t.status = 'declined';
    t.appliedDamage = 0;
    t.appliedMode = 'decline';
  } else {
    const base = Math.max(0, Number(t.baseDamage) || 0);
    const sug =
      aoe.mode === 'save'
        ? computeSpellSaveSuggestedDamage({ ...t, saveEffect: aoe.saveEffect, damageType: aoe.damageType })
        : { finalDmg: t.suggestedDamage ?? base, ruleMode: t.suggestedMode || 'full' };

    const finalDmg =
      decision === 'manual' && manualAmount !== null
        ? Math.max(0, Math.floor(Number(manualAmount) || 0))
        : decision === 'half'
        ? Math.floor(base / 2)
        : decision === 'double'
        ? base * 2
        : decision === 'suggested'
        ? Math.max(0, Number(sug.finalDmg))
        : base;

    const out = finalDmg > 0 ? applyDamageToPin(t.sceneId, t.targetPinId, finalDmg) : { absorbed: 0 };
    if (finalDmg > 0 && !out) {
      if (!silent) showToast('Alvo "' + t.targetName + '" não encontrado.', 'error');
      return;
    }

    t.status = 'resolved';
    t.appliedDamage = finalDmg;
    t.appliedMode = decision === 'suggested' ? sug.ruleMode : decision;
    t.tempAbsorbed = out?.absorbed || 0;

    if (finalDmg > 0 && out) {
      window.dispatchEvent(
        new CustomEvent('vtt:pin-stats-changed', {
          detail: { sceneId: t.sceneId, pinId: t.targetPinId, hp: out.newHp, maxHp: out.maxHp, ac: out.ac }
        })
      );
    }
    if (!silent) {
      showToast(finalDmg === 0 ? t.targetName + ': 0 de dano.' : t.targetName + ': −' + finalDmg + ' PV');
    }
  }

  emitAoeTargetResolve(entryId, t);
  syncPendingApprovalCards();
  renderChatFeed();
}

function resolveAoeTargetHeal(entryId, targetPinId, decision, manualAmount = null, silent = false) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const aoe = entry?.spellAoe;
  const t = aoe?.targets?.find((x) => x.targetPinId === targetPinId);
  if (!t || !canCurrentUserActOnAoeTarget(t, 'heal')) return;

  if (decision === 'decline') {
    t.status = 'declined';
    t.appliedHeal = 0;
  } else {
    const val =
      decision === 'manual' && manualAmount !== null
        ? Math.max(0, Math.floor(Number(manualAmount) || 0))
        : Math.max(0, Number(t.healAmount) || 0);
    const out = applyHealToPin(t.sceneId, t.targetPinId, val, {
      isTempHp: Boolean(aoe.isTempHp),
      isMaxHpBoost: Boolean(aoe.isMaxHpBoost)
    });
    if (!out) return;
    t.status = 'resolved';
    t.appliedHeal = val;
    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: { sceneId: t.sceneId, pinId: t.targetPinId, hp: out.newHp, maxHp: out.maxHp, ac: out.ac }
      })
    );
    if (!silent) showToast(t.targetName + ' recebeu +' + val + ' PV!');
  }

  emitAoeTargetResolve(entryId, t);
  syncPendingApprovalCards();
  renderChatFeed();
}

function showSpellAoeFloatingCard(entry) {
  const aoe = entry?.spellAoe;
  if (!aoe || !Array.isArray(aoe.targets) || !aoe.targets.length) return;
  const myPending = aoe.targets.filter((t) => canCurrentUserActOnAoeTarget(t, aoe.mode));
  if (!myPending.length) return;
  if (document.querySelector('.gm-dmg-card[data-entry-id="' + entry.id + '"]')) return;

  const stack = getOrCreateGmDamageQueue();
  const card = document.createElement('div');
  card.className = 'gm-dmg-card glass ' + (aoe.mode === 'heal' ? 'is-heal' : 'is-save');
  card.dataset.entryId = entry.id;

  const elemIcon = aoe.aoeMeta?.elementIcon || '✧';
  const shapeLbl = aoe.aoeMeta?.shapeLabel || 'Área';
  const needSave = myPending.filter((t) => t.status === 'awaiting_save');
  const needDmg = myPending.filter((t) => t.status === 'awaiting_damage' || (aoe.mode === 'auto_damage' && t.status === 'pending'));
  const needHeal = myPending.filter((t) => aoe.mode === 'heal' && t.status === 'pending');

  let actionsHtml = '';
  if (needSave.length === 1) {
    actionsHtml = '<button type="button" class="btn btn-primary btn-sm" id="aoe-fl-save-one">Rolar ' + aoe.abilityShort + ' (' + needSave[0].targetName + ')</button>';
  } else if (needSave.length > 1) {
    actionsHtml = '<button type="button" class="btn btn-primary btn-sm" id="aoe-fl-save-all">Rolar Todos (' + needSave.length + ')</button>';
  }
  if (needDmg.length === 1) {
    const sug = aoe.mode === 'save'
      ? computeSpellSaveSuggestedDamage({ ...needDmg[0], saveEffect: aoe.saveEffect, damageType: aoe.damageType }).finalDmg
      : needDmg[0].baseDamage;
    actionsHtml +=
      '<button type="button" class="btn btn-primary btn-sm" id="aoe-fl-dmg-one">Aplicar em ' + needDmg[0].targetName + ' (−' + sug + ')</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" id="aoe-fl-dec-one">Recusar</button>';
  } else if (needDmg.length > 1) {
    actionsHtml += '<button type="button" class="btn btn-primary btn-sm" id="aoe-fl-dmg-all">Aplicar Dano em Todos (' + needDmg.length + ')</button>';
  }
  if (needHeal.length > 0) {
    actionsHtml += '<button type="button" class="btn btn-primary btn-sm" id="aoe-fl-heal-all">Curar Todos (' + needHeal.length + ')</button>';
  }

  card.innerHTML =
    '<div class="gm-dmg-head">' +
      '<strong><span>' + elemIcon + ' ' + aoe.spellName + ' (' + shapeLbl + ')</span></strong>' +
      (aoe.mode === 'save' ? '<span class="mini-badge">CD ' + aoe.dc + ' ' + aoe.abilityShort + '</span>' : '') +
    '</div>' +
    '<div class="gm-dmg-summary"></div>' +
    '<div class="gm-dmg-actions">' + actionsHtml + '</div>';

  card.querySelector('.gm-dmg-summary').textContent =
    myPending.map((t) => t.targetName).join(', ') +
    (aoe.baseDamage > 0 ? ' • ' + aoe.baseDamage + ' ' + (aoe.damageType || '') : '');

  card.querySelector('#aoe-fl-save-one')?.addEventListener('click', (e) => {
    e.stopPropagation();
    executeAoeTargetSaveRoll(entry.id, needSave[0].targetPinId, 'normal');
  });
  card.querySelector('#aoe-fl-save-all')?.addEventListener('click', (e) => {
    e.stopPropagation();
    needSave.forEach((t) => executeAoeTargetSaveRoll(entry.id, t.targetPinId, 'normal', true));
    showToast('Resistências roladas para ' + needSave.length + ' alvos.');
  });
  card.querySelector('#aoe-fl-dmg-one')?.addEventListener('click', (e) => {
    e.stopPropagation();
    resolveAoeTargetDamage(entry.id, needDmg[0].targetPinId, 'suggested');
  });
  card.querySelector('#aoe-fl-dec-one')?.addEventListener('click', (e) => {
    e.stopPropagation();
    resolveAoeTargetDamage(entry.id, needDmg[0].targetPinId, 'decline');
  });
  card.querySelector('#aoe-fl-dmg-all')?.addEventListener('click', (e) => {
    e.stopPropagation();
    needDmg.forEach((t) => resolveAoeTargetDamage(entry.id, t.targetPinId, 'suggested', null, true));
    showToast('Dano aplicado em ' + needDmg.length + ' alvos.');
  });
  card.querySelector('#aoe-fl-heal-all')?.addEventListener('click', (e) => {
    e.stopPropagation();
    needHeal.forEach((t) => resolveAoeTargetHeal(entry.id, t.targetPinId, 'accept', null, true));
    showToast('Cura aplicada em ' + needHeal.length + ' alvos.');
  });

  stack.appendChild(card);
}

function syncPendingApprovalCards() {
  const stack = document.getElementById('gm-dmg-approval-stack');
  if (stack) stack.innerHTML = '';
  chatState.entries.forEach((entry) => {
    if (canCurrentUserResolveDamage(entry.attackResolution)) {
      showGmDamageApprovalCard(entry);
    } else if (canCurrentUserActOnSpellSave(entry.spellSave) || canCurrentUserApplySpellHeal(entry.spellHeal)) {
      showSpellActionFloatingCard(entry);
    } else if (entry.spellAoe) {
      showSpellAoeFloatingCard(entry);
    }
  });
}
function syncUnreadBadge() {
  const badge = document.getElementById('chat-unread-badge');
  if (!badge) return;
  badge.textContent = chatState.unreadCount > 99 ? '99+' : String(chatState.unreadCount);
  badge.classList.toggle('hidden', chatState.isOpen || chatState.unreadCount === 0);
}

function syncGmSecretControls() {
  const row = document.getElementById('chat-secret-wrap');
  if (row) row.classList.toggle('hidden', state.role !== 'gm');
  if (state.role !== 'gm') {
    chatState.secretMode = false;
    const chk = document.getElementById('chat-secret-check');
    if (chk) chk.checked = false;
  }
  syncPendingApprovalCards();
  renderChatFeed();
}
function buildRollBreakdownHtml(terms = [], critMin = 20) {
  if (!terms.length) return '';
  const safeCritMin = Math.max(2, Math.min(20, Math.floor(Number(critMin) || 20)));
  return terms
    .map((t, idx) => {
      const prefix = idx === 0 ? (t.sign < 0 ? '-' : '') : t.sign < 0 ? ' - ' : ' + ';
      if (t.kind === 'mod') {
        return '<span class="roll-mod-chip">' + prefix + t.value + '</span>';
      }
      const list = Array.isArray(t.rolls) ? t.rolls : [];
      const chips = list
        .map((r) => {
          const isCrit = r.kept && (t.sides === 20 ? r.val >= safeCritMin : (r.val === t.sides && t.sides >= 4));
          const isFumble = r.kept && r.val === 1 && t.sides >= 4;
          const cls =
            'roll-die-chip' +
            (r.kept ? '' : ' dropped') +
            (isCrit ? ' crit' : '') +
            (isFumble ? ' fumble' : '');
          return '<span class="' + cls + '" title="D' + t.sides + '">' + r.val + '</span>';
        })
        .join('');
      const keepTag = t.keepMode ? 'k' + t.keepMode + t.keepCount : '';
      return (
        '<span class="roll-term-group">' +
        prefix +
        '<em class="roll-term-tag">' +
        t.count +
        'd' +
        t.sides +
        keepTag +
        '</em>' +
        chips +
        '</span>'
      );
    })
    .join('');
}

function renderChatFeed() {
  const feed = document.getElementById('chat-feed-list');
  if (!feed) return;

  const isGM = state.role === 'gm';
  const visible = chatState.entries.filter((e) => {
    if (e.secret && !isGM) return false;
    if (chatState.filter === 'all') return true;
    return e.kind === chatState.filter;
  });

  if (!visible.length) {
    feed.innerHTML = `
      <div class="chat-empty-state">
        ${getUiIcon('d20', 24)}
        <p>Sem mensagens ou rolagens ainda.</p>
        <span>Use a bandeja 3D abaixo, role direto na Ficha 5e ou digite algo como <strong>2d8+3</strong>.</span>
      </div>
    `;
    return;
  }

  feed.innerHTML = '';
  visible.forEach((entry) => {
    const card = document.createElement('div');
    card.className = `chat-entry chat-entry-${entry.kind}${entry.secret ? ' is-secret' : ''}`;

    const header = document.createElement('div');
    header.className = 'chat-entry-head';
    header.innerHTML = `
      <span class="chat-speaker-dot" style="background:${entry.color || 'var(--accent-bright)'}"></span>
      <strong class="chat-speaker-name"></strong>
      ${entry.secret ? `<span class="chat-secret-tag">${getUiIcon('eyeOff', 11)}<span>Só Mestre</span></span>` : ''}
      <span class="chat-entry-time">${entry.time || ''}</span>
    `;
    header.querySelector('.chat-speaker-name').textContent = entry.speaker || 'Mesa';
    card.appendChild(header);

    if (entry.kind === 'msg') {
      const p = document.createElement('p');
      p.className = 'chat-msg-text';
      p.textContent = entry.text || '';
      card.appendChild(p);
    } else {
      const body = document.createElement('div');
      body.className = 'chat-roll-body';

      if (entry.label) {
        const lbl = document.createElement('div');
        lbl.className = 'chat-roll-label';
        lbl.textContent = entry.label;
        body.appendChild(lbl);
      }

      if (entry.legacyText) {
        const leg = document.createElement('div');
        leg.className = 'chat-roll-legacy';
        leg.textContent = entry.legacyText;
        body.appendChild(leg);
      } else {
        const mainRow = document.createElement('div');
        mainRow.className = 'chat-roll-main';

        const breakdown = document.createElement('div');
        breakdown.className = 'chat-roll-breakdown';
        breakdown.innerHTML = buildRollBreakdownHtml(entry.terms || [], entry.critMin || 20);

        const totalBox = document.createElement('div');
        totalBox.className =
          'chat-roll-total' +
          (entry.hasCrit ? ' crit' : '') +
          (entry.hasFumble ? ' fumble' : '');
        totalBox.textContent = String(entry.total ?? 0);

        mainRow.appendChild(breakdown);
        mainRow.appendChild(totalBox);
        body.appendChild(mainRow);

        if (entry.hasCrit || entry.hasFumble) {
          const badge = document.createElement('div');
          badge.className = 'chat-roll-callout ' + (entry.hasCrit ? 'crit' : 'fumble');
          const cMin = Number(entry.critMin) || 20;
          badge.textContent = entry.hasCrit
            ? (cMin < 20 ? 'ACERTO CRÍTICO (CAMPEÃO ' + cMin + '–20)' : 'ACERTO CRÍTICO (20 NATURAL)')
            : 'FALHA CRÍTICA (1 NATURAL)';
          body.appendChild(badge);
        }

        // Resultado contra o alvo mirado (CA visível APENAS para o Mestre!)
        const ar = entry.attackResolution;
        if (ar) {
          const verdict = document.createElement('div');
          verdict.className = 'chat-target-verdict ' + (ar.hit ? 'is-hit' : 'is-miss');
                    const showAc = isGM || Boolean(ar.targetIsPlayer);
          const acDetail = showAc ? ' (' + (entry.total ?? 0) + ' vs CA ' + ar.targetAc + ')' : '';
            verdict.textContent =
            ar.targetName +
            acDetail +
            ' • ' +
            (ar.hit ? 'ACERTOU' : 'ERROU');
          body.appendChild(verdict);
        }

        // Linha de dano (com tag "(Rejeitado)" se errou ou controles de aprovação se acertou)
        if (entry.damageResult) {
          const isRejected = Boolean(ar && !ar.hit);
          const dmgBox = document.createElement('div');
          dmgBox.className = 'chat-damage-row' + (isRejected ? ' is-rejected' : '');
          const critTag =
            entry.damageResult.isCritDoubled && !isRejected
              ? '<span class="chat-dmg-crit-tag">Dados 2×</span>'
              : '';
          const typeTxt = entry.damageResult.damageType
            ? '<span class="chat-dmg-type">' + entry.damageResult.damageType + '</span>'
            : '';
          const rejTag = isRejected ? '<span class="chat-dmg-rejected-tag">(Rejeitado)</span>' : '';

          dmgBox.innerHTML =
            '<span class="chat-dmg-tag">' + getUiIcon('swords', 12) + ' Dano</span>' +
            critTag +
            '<div class="chat-roll-breakdown">' + buildRollBreakdownHtml(entry.damageResult.terms || []) + '</div>' +
            '<strong class="chat-dmg-total">' + entry.damageResult.total + '</strong>' +
            typeTxt +
            rejTag;
          body.appendChild(dmgBox);
        } else if (entry.damageText) {
          const isRejected = Boolean(ar && !ar.hit);
          const dmgNote = document.createElement('div');
          dmgNote.className = 'chat-damage-row' + (isRejected ? ' is-rejected' : '');
          dmgNote.innerHTML =
            '<span class="chat-dmg-tag">' + getUiIcon('swords', 12) + ' Efeito</span>' +
            '<span class="chat-dmg-note"></span>' +
            (isRejected ? '<span class="chat-dmg-rejected-tag">(Rejeitado)</span>' : '');
          dmgNote.querySelector('.chat-dmg-note').textContent = entry.damageText;
          body.appendChild(dmgNote);
        }

                // Status / Botões de confirmação de dano automático (+ campo manual)
        if (ar && ar.hit && ar.damageAmount > 0) {
          const statusRow = document.createElement('div');
          statusRow.className = 'chat-dmg-status-row';

          if (ar.status === 'pending') {
            if (canCurrentUserResolveDamage(ar)) {
              const base = Math.max(0, Number(ar.damageAmount) || 0);
              const half = Math.floor(base / 2);
              const dbl = base * 2;
              const isAuto = !ar.targetIsPlayer && Boolean(ar.autoResolved);
              const sugDmg = Number.isFinite(Number(ar.suggestedDamage)) ? Number(ar.suggestedDamage) : base;
              const sugMode = ar.suggestedMode || 'full';

              const autoTagHtml =
                isAuto && ar.autoAffinityLabel
                  ? '<div class="gm-dmg-auto-pill aff-tag-' + (ar.autoAffinity || 'normal') + '">' +
                      ar.autoAffinityLabel +
                    '</div>'
                  : '';

              const btnsHtml = isAuto
                ? '<button type="button" class="chat-ap-btn is-accept" data-dec="' + sugMode + '">' +
                    (sugDmg === 0 ? 'Aceitar (0 PV)' : 'Aceitar (−' + sugDmg + ')') +
                  '</button>' +
                  '<button type="button" class="chat-ap-btn is-decline" data-dec="decline">Recusar</button>'
                : '<button type="button" class="chat-ap-btn is-accept" data-dec="full">Aceitar (−' + base + ')</button>' +
                  '<button type="button" class="chat-ap-btn" data-dec="half" title="Resistência (½)">½ (−' + half + ')</button>' +
                  '<button type="button" class="chat-ap-btn" data-dec="double" title="Fraqueza (2×)">2× (−' + dbl + ')</button>' +
                  '<button type="button" class="chat-ap-btn is-decline" data-dec="decline">Recusar</button>';

              statusRow.innerHTML =
                autoTagHtml +
                '<div class="chat-gm-approve-bar">' + btnsHtml + '</div>' +
                '<div class="dmg-manual-row">' +
                  '<input type="number" class="dmg-manual-input" min="0" max="9999" value="' + sugDmg + '" title="Dano manual" />' +
                  '<button type="button" class="chat-ap-btn dmg-manual-apply">Manual</button>' +
                '</div>';
              statusRow.querySelectorAll('button[data-dec]').forEach((btn) => {
                btn.onclick = () => resolveAttackDamage(entry.id, btn.dataset.dec);
              });
              const mInp = statusRow.querySelector('.dmg-manual-input');
              statusRow.querySelector('.dmg-manual-apply').onclick = () =>
                resolveAttackDamage(entry.id, 'manual', mInp.value);
            } else {
              const waitTxt = ar.targetIsPlayer
                ? 'Aguardando ' + ar.targetName + ' confirmar o dano...'
                : 'Aguardando confirmação do Mestre...';
              statusRow.innerHTML = '<span class="chat-dmg-status-pill is-pending">' + waitTxt + '</span>';
            }
          } else if (ar.status === 'accepted') {
            if (isGM || ar.targetIsPlayer) {
              const modePart =
                ar.appliedMode && ar.appliedMode !== 'full'
                  ? ' • ' + formatAppliedModeLabel(ar.appliedMode)
                  : '';
              const tempPart = ar.tempAbsorbed > 0 ? ' (' + ar.tempAbsorbed + ' HP Temp.)' : '';
              statusRow.innerHTML =
                '<span class="chat-dmg-status-pill is-accepted">✓ Dano aplicado: −' +
                ar.appliedDamage +
                ' PV' +
                modePart +
                tempPart +
                '</span>';
            } else {
              statusRow.innerHTML =
                '<span class="chat-dmg-status-pill is-accepted">✓ Dano aplicado: −' +
                ar.damageAmount +
                ' PV</span>';
            }
          } else if (ar.status === 'declined') {
            const decTxt = ar.targetIsPlayer
              ? 'Recusado por ' + ar.targetName + ' (ajuste manual)'
              : 'Recusado pelo Mestre (aplicar manualmente)';
            statusRow.innerHTML =
              '<span class="chat-dmg-status-pill is-declined">' + decTxt + '</span>';
          }

          body.appendChild(statusRow);
        }
      }

      // Descrição integrada da magia (recolhível para manter o chat compacto)
      if (entry.spellDescription) {
        const descBox = document.createElement('details');
        descBox.className = 'chat-spell-desc';
        const sumHead = document.createElement('summary');
        sumHead.className = 'chat-spell-meta';
        sumHead.textContent = entry.spellMeta || 'Ver descrição';
        descBox.appendChild(sumHead);
        const sumEl = document.createElement('p');
        sumEl.textContent = entry.spellDescription;
        descBox.appendChild(sumEl);
        body.appendChild(descBox);
      }

      // Bloco de Teste de Resistência de Magia no Alvo Mirado
      const ss = entry.spellSave;
      if (ss) {
        const saveBox = document.createElement('div');
        saveBox.className = 'chat-save-box';

        if (ss.status === 'awaiting_save') {
          if (canCurrentUserActOnSpellSave(ss)) {
            const scene = getSceneById(ss.sceneId) || getActiveScene();
            const tPin = scene?.pins?.find((p) => p.id === ss.targetPinId);
            const { bonus } = getPinSaveBonus(tPin, ss.abilityKey || SAVE_AB_MAP[ss.abilityShort] || 'dex');
            let localAdv = 'normal';

            saveBox.innerHTML =
              '<div class="chat-save-prompt-head">' +
                '<span>Alvo: <strong></strong> • CD ' + ss.dc + ' ' + ss.abilityShort + '</span>' +
                '<div class="spcat-adv-group">' +
                  '<button type="button" class="spcat-adv-btn active" data-csadv="normal">N</button>' +
                  '<button type="button" class="spcat-adv-btn" data-csadv="adv">V</button>' +
                  '<button type="button" class="spcat-adv-btn" data-csadv="dis">D</button>' +
                '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-primary btn-sm chat-save-roll-btn">' +
                getUiIcon('d20', 13) + '<span>Rolar Resistência ' + ss.abilityShort + ' (' + fmtSigned(bonus) + ')</span>' +
              '</button>';

            saveBox.querySelector('.chat-save-prompt-head strong').textContent = ss.targetName;
            saveBox.querySelectorAll('[data-csadv]').forEach((b) => {
              b.onclick = () => {
                localAdv = b.dataset.csadv || 'normal';
                saveBox.querySelectorAll('[data-csadv]').forEach((x) => x.classList.toggle('active', x === b));
              };
            });
            saveBox.querySelector('.chat-save-roll-btn').onclick = () =>
              executeSpellSaveRoll(entry.id, localAdv);
          } else {
            const waitWho = ss.targetIsPlayer ? ss.targetName : 'o Mestre';
            saveBox.innerHTML =
              '<span class="chat-dmg-status-pill is-pending">Aguardando ' +
              waitWho +
              ' rolar resistência de ' +
              ss.abilityShort +
              ' (CD ' +
              ss.dc +
              ')...</span>';
          }
        } else {
          // Mostra resultado analisado do teste (Sucesso ou Falha)
          const sr = ss.saveRoll;
          if (sr) {
            const resLine = document.createElement('div');
            resLine.className = 'chat-save-result ' + (sr.success ? 'is-success' : 'is-fail');
            const advLbl = sr.advMode === 'adv' ? ' (V)' : sr.advMode === 'dis' ? ' (D)' : '';
            resLine.innerHTML =
              '<strong>' + (sr.success ? '✓ SUCESSO' : '✕ FALHA') + '</strong>' +
              '<span></span>' +
              '<div class="chat-roll-breakdown">' + buildRollBreakdownHtml(sr.terms || []) + '</div>';
            resLine.querySelector('span').textContent =
              ss.targetName + ' • ' + ss.abilityShort + advLbl + ': ' + sr.total + ' vs CD ' + ss.dc;
            saveBox.appendChild(resLine);
          }

          if (ss.status === 'awaiting_damage') {
            if (canCurrentUserActOnSpellSave(ss)) {
              const sug = computeSpellSaveSuggestedDamage(ss);
              ss.suggestedDamage = sug.finalDmg;
              ss.suggestedMode = sug.ruleMode;
              const base = sug.base;
              const half = Math.floor(base / 2);

              const dmgCtrl = document.createElement('div');
              dmgCtrl.className = 'chat-dmg-status-row';
              dmgCtrl.innerHTML =
                (sug.affinityLabel
                  ? '<div class="gm-dmg-auto-pill aff-tag-' + sug.affinity + '">' + sug.affinityLabel + '</div>'
                  : '') +
                '<div class="chat-gm-approve-bar">' +
                  '<button type="button" class="chat-ap-btn is-accept" data-sdec="suggested">' +
                    (sug.finalDmg === 0 ? 'Confirmar (0 PV)' : 'Aplicar (−' + sug.finalDmg + ')') +
                  '</button>' +
                  (sug.finalDmg !== base
                    ? '<button type="button" class="chat-ap-btn" data-sdec="full">Cheio (−' + base + ')</button>'
                    : '') +
                  (sug.finalDmg !== half
                    ? '<button type="button" class="chat-ap-btn" data-sdec="half">½ (−' + half + ')</button>'
                    : '') +
                  '<button type="button" class="chat-ap-btn is-decline" data-sdec="decline">Recusar</button>' +
                '</div>' +
                '<div class="dmg-manual-row">' +
                  '<input type="number" class="dmg-manual-input" min="0" max="9999" value="' + sug.finalDmg + '" title="Dano manual" />' +
                  '<button type="button" class="chat-ap-btn dmg-manual-apply">Manual</button>' +
                '</div>';

              dmgCtrl.querySelectorAll('button[data-sdec]').forEach((b) => {
                b.onclick = () => resolveSpellSaveDamage(entry.id, b.dataset.sdec);
              });
              const mInp = dmgCtrl.querySelector('.dmg-manual-input');
              dmgCtrl.querySelector('.dmg-manual-apply').onclick = () =>
                resolveSpellSaveDamage(entry.id, 'manual', mInp.value);
              saveBox.appendChild(dmgCtrl);
            } else {
              const p = document.createElement('span');
              p.className = 'chat-dmg-status-pill is-pending';
              p.textContent =
                'Aguardando ' + (ss.targetIsPlayer ? ss.targetName : 'o Mestre') + ' confirmar o dano...';
              saveBox.appendChild(p);
            }
          } else if (ss.status === 'resolved') {
            const p = document.createElement('span');
            p.className = 'chat-dmg-status-pill is-accepted';
            if (ss.saveEffect === 'condition' && !(ss.baseDamage > 0)) {
              p.textContent = sr?.success
                ? '✓ ' + ss.targetName + ' resistiu ao efeito.'
                : '⚠ ' + ss.targetName + ' sofreu o efeito de ' + ss.spellName + '.';
            } else {
              const modePart =
                ss.appliedMode && ss.appliedMode !== 'full'
                  ? ' • ' + formatAppliedModeLabel(ss.appliedMode)
                  : '';
              const tempPart = ss.tempAbsorbed > 0 ? ' (' + ss.tempAbsorbed + ' HP Temp.)' : '';
              p.textContent =
                ss.appliedDamage === 0
                  ? '✓ 0 de dano aplicado em ' + ss.targetName + modePart
                  : '✓ Dano aplicado em ' + ss.targetName + ': −' + ss.appliedDamage + ' PV' + modePart + tempPart;
            }
            saveBox.appendChild(p);
          } else if (ss.status === 'declined') {
            const p = document.createElement('span');
            p.className = 'chat-dmg-status-pill is-declined';
            p.textContent = 'Dano recusado (ajuste manual)';
            saveBox.appendChild(p);
          }
        }

        body.appendChild(saveBox);
      }

            // Bloco de Magia em Área (múltiplos alvos)
      const aoe = entry.spellAoe;
      if (aoe) {
        const aoeWrap = document.createElement('div');
        const targets = Array.isArray(aoe.targets) ? aoe.targets : [];
        const myNeedSave = targets.filter((t) => t.status === 'awaiting_save' && canCurrentUserActOnAoeTarget(t, 'save'));
        const myNeedDmg = targets.filter(
          (t) => (t.status === 'awaiting_damage' || (aoe.mode === 'auto_damage' && t.status === 'pending')) && canCurrentUserActOnAoeTarget(t, aoe.mode)
        );
        const myNeedHeal = targets.filter((t) => aoe.mode === 'heal' && t.status === 'pending' && canCurrentUserActOnAoeTarget(t, 'heal'));

        const headBar = document.createElement('div');
        headBar.className = 'chat-aoe-head-bar';
        headBar.innerHTML =
          '<span><strong>' + (aoe.aoeMeta?.elementIcon || '✧') + ' ' + (aoe.aoeMeta?.shapeLabel || 'Área') + '</strong> • ' +
            targets.length + (targets.length === 1 ? ' alvo' : ' alvos') +
          '</span>' +
          '<div class="chat-gm-approve-bar">' +
            (myNeedSave.length > 1 ? '<button type="button" class="chat-ap-btn is-accept" data-aoe-all="save">Rolar Todos (' + myNeedSave.length + ')</button>' : '') +
            (myNeedDmg.length > 1 ? '<button type="button" class="chat-ap-btn is-accept" data-aoe-all="dmg">Aplicar Todos (' + myNeedDmg.length + ')</button>' : '') +
            (myNeedHeal.length > 1 ? '<button type="button" class="chat-ap-btn is-accept" data-aoe-all="heal">Curar Todos (' + myNeedHeal.length + ')</button>' : '') +
          '</div>';

        headBar.querySelector('[data-aoe-all="save"]')?.addEventListener('click', () => {
          myNeedSave.forEach((t) => executeAoeTargetSaveRoll(entry.id, t.targetPinId, 'normal', true));
          showToast('Resistências roladas para ' + myNeedSave.length + ' alvos.');
        });
        headBar.querySelector('[data-aoe-all="dmg"]')?.addEventListener('click', () => {
          myNeedDmg.forEach((t) => resolveAoeTargetDamage(entry.id, t.targetPinId, 'suggested', null, true));
          showToast('Dano aplicado em ' + myNeedDmg.length + ' alvos.');
        });
        headBar.querySelector('[data-aoe-all="heal"]')?.addEventListener('click', () => {
          myNeedHeal.forEach((t) => resolveAoeTargetHeal(entry.id, t.targetPinId, 'accept', null, true));
          showToast('Cura aplicada em ' + myNeedHeal.length + ' alvos.');
        });
        aoeWrap.appendChild(headBar);

        if (!targets.length) {
          const empty = document.createElement('span');
          empty.className = 'chat-dmg-status-pill';
          empty.textContent = 'Nenhum alvo visível dentro da área.';
          aoeWrap.appendChild(empty);
        } else {
          const listBox = document.createElement('div');
          listBox.className = 'chat-aoe-targets-list';

          targets.forEach((t) => {
            const row = document.createElement('div');
            row.className = 'chat-aoe-target-row';

            const top = document.createElement('div');
            top.className = 'chat-aoe-target-top';
            const nameEl = document.createElement('strong');
            nameEl.textContent = t.targetName;
            top.appendChild(nameEl);

            if (t.saveRoll) {
              const tag = document.createElement('span');
              tag.className = 'chat-dmg-status-pill ' + (t.saveRoll.success ? 'is-accepted' : 'is-declined');
              tag.textContent = (t.saveRoll.success ? '✓ Passou' : '✕ Falhou') + ' (' + t.saveRoll.total + ' vs CD ' + aoe.dc + ')';
              top.appendChild(tag);
            }
            row.appendChild(top);

            if (aoe.mode === 'save') {
              if (t.status === 'awaiting_save') {
                if (canCurrentUserActOnAoeTarget(t, 'save')) {
                  const sc = getSceneById(t.sceneId) || getActiveScene();
                  const tPin = sc?.pins?.find((p) => p.id === t.targetPinId);
                  const { bonus } = getPinSaveBonus(tPin, aoe.abilityKey || SAVE_AB_MAP[aoe.abilityShort] || 'dex');
                  const ctrl = document.createElement('div');
                  ctrl.className = 'chat-gm-approve-bar';
                  ctrl.innerHTML =
                    '<button type="button" class="chat-ap-btn is-accept" data-ar="normal">Rolar ' + aoe.abilityShort + ' (' + fmtSigned(bonus) + ')</button>' +
                    '<button type="button" class="chat-ap-btn" data-ar="adv" title="Vantagem">V</button>' +
                    '<button type="button" class="chat-ap-btn" data-ar="dis" title="Desvantagem">D</button>';
                  ctrl.querySelectorAll('[data-ar]').forEach((b) => {
                    b.onclick = () => executeAoeTargetSaveRoll(entry.id, t.targetPinId, b.dataset.ar);
                  });
                  row.appendChild(ctrl);
                } else {
                  const wait = document.createElement('span');
                  wait.className = 'chat-dmg-status-pill is-pending';
                  wait.textContent = 'Aguardando ' + (t.targetIsPlayer ? t.targetName : 'Mestre') + ' rolar ' + aoe.abilityShort + '...';
                  row.appendChild(wait);
                }
              } else if (t.status === 'awaiting_damage') {
                if (canCurrentUserActOnAoeTarget(t, 'save')) {
                  const sug = computeSpellSaveSuggestedDamage({ ...t, saveEffect: aoe.saveEffect, damageType: aoe.damageType });
                  const ctrl = document.createElement('div');
                  ctrl.innerHTML =
                    (sug.affinityLabel ? '<div class="gm-dmg-auto-pill aff-tag-' + sug.affinity + '">' + sug.affinityLabel + '</div>' : '') +
                    '<div class="chat-gm-approve-bar">' +
                      '<button type="button" class="chat-ap-btn is-accept" data-ad="suggested">' + (sug.finalDmg === 0 ? 'Confirmar (0)' : 'Aplicar (−' + sug.finalDmg + ')') + '</button>' +
                      '<button type="button" class="chat-ap-btn" data-ad="half">½ (−' + Math.floor(t.baseDamage / 2) + ')</button>' +
                      '<button type="button" class="chat-ap-btn is-decline" data-ad="decline">Recusar</button>' +
                    '</div>';
                  ctrl.querySelectorAll('[data-ad]').forEach((b) => {
                    b.onclick = () => resolveAoeTargetDamage(entry.id, t.targetPinId, b.dataset.ad);
                  });
                  row.appendChild(ctrl);
                } else {
                  const wait = document.createElement('span');
                  wait.className = 'chat-dmg-status-pill is-pending';
                  wait.textContent = 'Aguardando confirmação do dano...';
                  row.appendChild(wait);
                }
              } else if (t.status === 'resolved') {
                const done = document.createElement('span');
                done.className = 'chat-dmg-status-pill is-accepted';
                done.textContent =
                  aoe.saveEffect === 'condition' && !(t.baseDamage > 0)
                    ? (t.saveRoll?.success ? '✓ Resistiu ao efeito' : '⚠ Afetado por ' + aoe.spellName)
                    : (t.appliedDamage === 0 ? '✓ 0 de dano' : '✓ Dano aplicado: −' + t.appliedDamage + ' PV');
                row.appendChild(done);
              } else if (t.status === 'declined') {
                const dec = document.createElement('span');
                dec.className = 'chat-dmg-status-pill is-declined';
                dec.textContent = 'Recusado (ajuste manual)';
                row.appendChild(dec);
              }
            } else if (aoe.mode === 'heal') {
              if (t.status === 'pending' && canCurrentUserActOnAoeTarget(t, 'heal')) {
                const ctrl = document.createElement('div');
                ctrl.className = 'chat-gm-approve-bar';
                ctrl.innerHTML =
                  '<button type="button" class="chat-ap-btn is-accept" data-ah="accept">Curar (+' + t.healAmount + ' PV)</button>' +
                  '<button type="button" class="chat-ap-btn is-decline" data-ah="decline">Ignorar</button>';
                ctrl.querySelectorAll('[data-ah]').forEach((b) => {
                  b.onclick = () => resolveAoeTargetHeal(entry.id, t.targetPinId, b.dataset.ah);
                });
                row.appendChild(ctrl);
              } else if (t.status === 'resolved') {
                const done = document.createElement('span');
                done.className = 'chat-dmg-status-pill is-accepted';
                done.textContent = '✓ Curado: +' + t.appliedHeal + ' PV';
                row.appendChild(done);
              } else if (t.status === 'declined') {
                const dec = document.createElement('span');
                dec.className = 'chat-dmg-status-pill is-declined';
                dec.textContent = 'Cura ignorada';
                row.appendChild(dec);
              }
            } else if (aoe.mode === 'auto_damage') {
              if (t.status === 'pending' && canCurrentUserActOnAoeTarget(t, 'auto_damage')) {
                const ctrl = document.createElement('div');
                ctrl.className = 'chat-gm-approve-bar';
                ctrl.innerHTML =
                  '<button type="button" class="chat-ap-btn is-accept" data-ad="full">Aplicar (−' + t.baseDamage + ')</button>' +
                  '<button type="button" class="chat-ap-btn" data-ad="half">½ (−' + Math.floor(t.baseDamage / 2) + ')</button>' +
                  '<button type="button" class="chat-ap-btn is-decline" data-ad="decline">Recusar</button>';
                ctrl.querySelectorAll('[data-ad]').forEach((b) => {
                  b.onclick = () => resolveAoeTargetDamage(entry.id, t.targetPinId, b.dataset.ad);
                });
                row.appendChild(ctrl);
              } else if (t.status === 'resolved') {
                const done = document.createElement('span');
                done.className = 'chat-dmg-status-pill is-accepted';
                done.textContent = '✓ Dano aplicado: −' + t.appliedDamage + ' PV';
                row.appendChild(done);
              }
            } else {
              const eff = document.createElement('span');
              eff.className = 'chat-dmg-status-pill';
              eff.textContent = 'Dentro da área de ' + aoe.spellName;
              row.appendChild(eff);
            }

            listBox.appendChild(row);
          });

          aoeWrap.appendChild(listBox);
        }

        body.appendChild(aoeWrap);
      }

      // Bloco de Cura / PV Temporários no Alvo Mirado
      const sh = entry.spellHeal;
      if (sh) {
        const healBox = document.createElement('div');
        healBox.className = 'chat-heal-box';
        const kindLbl = sh.isTempHp ? 'PV Temp.' : sh.isMaxHpBoost ? 'PV Máx/Atual' : 'PV';

        if (sh.status === 'pending') {
          if (canCurrentUserApplySpellHeal(sh)) {
            const val = Math.max(0, Number(sh.healAmount) || 0);
            healBox.innerHTML =
              '<div class="chat-gm-approve-bar">' +
                '<button type="button" class="chat-ap-btn is-accept" data-hdec="accept">Curar ' + sh.targetName + ' (+' + val + ' ' + kindLbl + ')</button>' +
                '<button type="button" class="chat-ap-btn is-decline" data-hdec="decline">Ignorar</button>' +
              '</div>' +
              '<div class="dmg-manual-row">' +
                '<input type="number" class="dmg-manual-input" min="0" max="9999" value="' + val + '" title="Cura manual" />' +
                '<button type="button" class="chat-ap-btn dmg-manual-apply">Manual</button>' +
              '</div>';
            healBox.querySelectorAll('button[data-hdec]').forEach((b) => {
              b.onclick = () => resolveSpellHeal(entry.id, b.dataset.hdec);
            });
            const mInp = healBox.querySelector('.dmg-manual-input');
            healBox.querySelector('.dmg-manual-apply').onclick = () =>
              resolveSpellHeal(entry.id, 'manual', mInp.value);
          } else {
            healBox.innerHTML =
              '<span class="chat-dmg-status-pill is-pending">Aguardando aplicação da cura em ' + sh.targetName + '...</span>';
          }
        } else if (sh.status === 'accepted') {
          healBox.innerHTML =
            '<span class="chat-dmg-status-pill is-accepted">✓ Cura aplicada em ' + sh.targetName + ': +' + sh.appliedHeal + ' ' + kindLbl + '</span>';
        } else if (sh.status === 'declined') {
          healBox.innerHTML =
            '<span class="chat-dmg-status-pill is-declined">Cura ignorada (ajuste manual)</span>';
        }

        body.appendChild(healBox);
      }

            card.appendChild(body);
    }

    feed.appendChild(card);
  });

  feed.scrollTop = feed.scrollHeight;
}

function appendEntry(entry, { broadcast = true, animate3d = false } = {}) {
  if (!entry) return;
  if (entry.secret && state.role !== 'gm') return;

  chatState.entries.push(entry);
  if (chatState.entries.length > MAX_HISTORY) {
    chatState.entries.shift();
  }

  if (!chatState.isOpen) {
    chatState.unreadCount += 1;
    syncUnreadBadge();
  }

      // Calcula automaticamente Resistência / Fraqueza / Imunidade de NPCs apenas no navegador do Mestre
  if (
    state.role === 'gm' &&
    entry.attackResolution &&
    !entry.attackResolution.targetIsPlayer &&
    entry.attackResolution.hit &&
    entry.attackResolution.status === 'pending'
  ) {
    enrichAttackAffinityForGm(entry);
  }

  renderChatFeed();

      if (canCurrentUserResolveDamage(entry.attackResolution)) {
    showGmDamageApprovalCard(entry);
  } else if (
    canCurrentUserActOnSpellSave(entry.spellSave) ||
    canCurrentUserApplySpellHeal(entry.spellHeal)
  ) {
    showSpellActionFloatingCard(entry);
  } else if (entry.spellAoe) {
    showSpellAoeFloatingCard(entry);
  }
  if (animate3d && entry.kind === 'roll' && Array.isArray(entry.visualDice) && entry.visualDice.length) {
    rollDiceOnBoard3D(entry.visualDice, entry).then((ok) => {
      if (!ok) {
        animate3DDiceStage(entry.visualDice);
        animateBoard3DDice(entry.visualDice, entry);
      } else {
        animate3DDiceStage(entry.visualDice);
        const stage = document.getElementById('dice-3d-stage');
        if (stage) {
          stage.querySelectorAll('.rolling').forEach((el) => {
            el.classList.remove('rolling');
            el.classList.add('settled');
          });
        }
      }
    });
  }

  if (broadcast && !entry.secret) {
    // Anti-spoiler: nunca envia dados de resistência/fraqueza no pacote de chat
    const outbound = entry.attackResolution
      ? {
          ...entry,
          attackResolution: {
            ...entry.attackResolution,
            autoResolved: false,
            autoAffinity: 'normal',
            autoAffinityLabel: '',
            suggestedMode: 'full',
            suggestedDamage: entry.attackResolution.damageAmount
          }
        }
      : entry;

    window.dispatchEvent(
      new CustomEvent('vtt:chat-send', {
        detail: { kind: entry.kind, entry: outbound }
      })
    );
  }
}

export function rollD20ToChat({ speaker, color, label, bonus = 0, advMode = 'normal', secret = false }) {
  const sp = speaker ? { name: speaker, color: color || '#2563eb' } : getDefaultSpeaker();
  const dicePart = advMode === 'adv' ? '2d20kh1' : advMode === 'dis' ? '2d20kl1' : '1d20';
  const modPart = bonus === 0 ? '' : fmtSigned(bonus);
  const formula = `${dicePart}${modPart}`;
  const res = evaluateDiceFormula(formula);
  if (!res) return null;

  const modeTag = advMode === 'adv' ? ' • Vantagem' : advMode === 'dis' ? ' • Desvantagem' : '';
  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: `${label}${modeTag}`,
    formula: res.formula,
    total: res.total,
    terms: res.terms,
    visualDice: res.visualDice,
    hasCrit: res.hasCrit,
    hasFumble: res.hasFumble,
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: true });
  return entry;
}

export function rollFormulaToChat({ speaker, color, label, formula, secret = false }) {
  const res = evaluateDiceFormula(formula);
  if (!res) return null;
  const sp = speaker ? { name: speaker, color: color || '#2563eb' } : getDefaultSpeaker();

  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: label || res.formula,
    formula: res.formula,
    total: res.total,
    terms: res.terms,
    visualDice: res.visualDice,
    hasCrit: res.hasCrit,
    hasFumble: res.hasFumble,
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: true });
  return entry;
}

/**
 * Rola uma Macro / Ataque (fórmula principal + dano opcional) com checagem automática de Alvo/CA
 * e dobra de dados de dano em Acerto Crítico (20 Natural).
 */
export function rollMacroToChat(
  speaker,
  macro,
  {
    color = null,
    secret = false,
    attackerPinId = null,
    damageType = '',
    description = '',
    metaText = '',
    saveChallenge = null,
    critMin = 20
  } = {}
) {
  if (!macro) return null;
  const sp = speaker ? { name: speaker, color: color || '#2563eb' } : getDefaultSpeaker();
  const safeCritMin = Math.max(2, Math.min(20, Math.floor(Number(critMin) || 20)));
  const mainRes = macro.formula ? evaluateDiceFormula(macro.formula, { critMin: safeCritMin }) : null;

  const isD20Attack = Boolean(
    mainRes && Array.isArray(mainRes.terms) && mainRes.terms.some((t) => t.kind === 'dice' && t.sides === 20)
  );
  const isCrit = Boolean(isD20Attack && mainRes.hasCrit);
  const isFumble = Boolean(isD20Attack && mainRes.hasFumble);

  // Dobra APENAS os dados de dano se for 20 natural (regra D&D 5e)
  const parsedDmg = macro.damage ? parseDamageInput(macro.damage, isCrit, damageType) : { result: null, note: '', damageType };
  const dmgRes = parsedDmg.result;

  if (!mainRes && !dmgRes) {
    const entry = {
      id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'roll',
      speaker: sp.name,
      color: sp.color,
      label: macro.name || 'Habilidade',
      legacyText: [macro.formula, macro.damage].filter(Boolean).join(' • ') || 'Habilidade usada',
      spellDescription: description || '',
      spellMeta: metaText || '',
      secret: Boolean(secret && state.role === 'gm'),
      time: nowTimeStr()
    };
    appendEntry(entry, { broadcast: true, animate3d: false });
    return entry;
  }

  // Checagem automática contra o alvo mirado (se for ataque com d20)
  let attackResolution = null;
  let spellSave = null;
  const activeScene = getActiveScene();
  if (isD20Attack && activeScene) {
    const targetInfo = getCombatTarget();
    if (
      targetInfo &&
      targetInfo.sceneId === activeScene.id &&
      targetInfo.pin &&
      (!attackerPinId || targetInfo.pin.id !== attackerPinId)
    ) {
      const targetPin = targetInfo.pin;
      const targetAc = Number(targetPin.ac ?? 10);
      const hit = isCrit ? true : isFumble ? false : mainRes.total >= targetAc;
      const dmgVal = dmgRes ? Math.max(0, Number(dmgRes.total) || 0) : 0;
      const targetIsPlayer = Boolean(
        targetPin.type === 'player' || (targetPin.type === 'npc' && targetPin.roleTag === 'player')
      );

      attackResolution = {
        sceneId: activeScene.id,
        targetPinId: targetPin.id,
        targetName: targetPin.name || 'Alvo',
        targetIsPlayer,
        targetAc,
        hit,
        isCrit,
        critMin: safeCritMin,
        isFumble,
        damageAmount: dmgVal,
        damageType: parsedDmg.damageType || '',
        status: hit ? (dmgVal > 0 ? 'pending' : 'accepted') : 'rejected',
        appliedDamage: 0,
        appliedMode: null,
        tempAbsorbed: 0
      };

      // Se a magia de ataque também exigir Teste de Resistência no acerto (ex.: Raio Adoecente)
      if (hit && saveChallenge && saveChallenge.abilityShort) {
        spellSave = {
          sceneId: activeScene.id,
          targetPinId: targetPin.id,
          targetName: targetPin.name || 'Alvo',
          targetIsPlayer,
          abilityKey: SAVE_AB_MAP[saveChallenge.abilityShort] || 'con',
          abilityShort: saveChallenge.abilityShort,
          dc: Number(saveChallenge.dc) || 12,
          saveEffect: 'condition',
          baseDamage: 0,
          damageType: '',
          spellName: saveChallenge.spellName || macro.name || 'Magia',
          status: 'awaiting_save',
          saveRoll: null,
          appliedDamage: 0,
          appliedMode: null,
          tempAbsorbed: 0
        };
      }

      if (hit) {
        showToast(
          state.role === 'gm'
            ? 'ACERTOU ' + attackResolution.targetName + ' (' + mainRes.total + ' vs CA ' + targetAc + ')'
            : 'ACERTOU ' + attackResolution.targetName + '!'
        );
      } else {
        showToast(
          state.role === 'gm'
            ? 'ERROU ' + attackResolution.targetName + ' (' + mainRes.total + ' vs CA ' + targetAc + ') — dano rejeitado.'
            : 'ERROU ' + attackResolution.targetName + ' — dano rejeitado.'
        );
      }
    }
  }

  const primary = mainRes || dmgRes;
  const secondaryDmg = mainRes && dmgRes ? dmgRes : null;
  const includeDmgDice3D = Boolean(secondaryDmg && (!attackResolution || attackResolution.hit));
  const visual = [
    ...(primary.visualDice || []),
    ...(includeDmgDice3D ? secondaryDmg.visualDice || [] : [])
  ];

  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: macro.name || primary.formula,
    formula: primary.formula,
    total: primary.total,
    terms: primary.terms,
    visualDice: visual,
    hasCrit: primary.hasCrit,
    hasFumble: primary.hasFumble,
    critMin: safeCritMin,
    damageResult: secondaryDmg,
    damageText: !secondaryDmg && mainRes && parsedDmg.note ? parsedDmg.note : '',
    attackResolution,
    spellSave,
    spellDescription: description || '',
    spellMeta: metaText || '',
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: true });
  return entry;
}

/**
 * Publica no Chat 3D uma magia vinculada ao Alvo Mirado:
 * - 'save': Teste de Resistência direcionado ao alvo (Jogador ou Mestre) + dano completo/metade/manual.
 * - 'heal': Cura / PV Temporários / Aumento de PV Máximo no alvo mirado (com campo manual).
 * - 'auto_damage': Dano direto automático (ex.: Mísseis Mágicos) no alvo mirado.
 * - 'util': Efeito / rolagem livre com descrição integrada no mesmo card.
 */
export function castTargetedSpellToChat({
  speaker,
  color,
  casterPinId = null,
  label,
  spellName,
  mode = 'util', // 'save' | 'heal' | 'auto_damage' | 'util'
  formula = '',
  damageType = '',
  saveAbility = '',
  saveDc = 12,
  saveEffect = 'half',
  isTempHp = false,
  isMaxHpBoost = false,
  description = '',
  metaText = '',
  targetPin = null,
  targetSceneId = null,
  secret = false
}) {
  const sp = speaker ? { name: speaker, color: color || '#a855f7' } : getDefaultSpeaker();
  const cleanFormula = String(formula || '').trim();
  const parsed = cleanFormula ? parseDamageInput(cleanFormula, false, damageType) : { result: null };
  const rollRes = parsed.result;
  const numericVal = rollRes ? Math.max(0, Number(rollRes.total) || 0) : 0;

  const targetIsPlayer = Boolean(
    targetPin && (targetPin.type === 'player' || (targetPin.type === 'npc' && targetPin.roleTag === 'player'))
  );

  let spellSave = null;
  let spellHeal = null;
  let attackResolution = null;

  if (mode === 'save' && targetPin && targetSceneId && saveAbility) {
    spellSave = {
      sceneId: targetSceneId,
      targetPinId: targetPin.id,
      targetName: targetPin.name || 'Alvo',
      targetIsPlayer,
      abilityKey: SAVE_AB_MAP[saveAbility] || 'dex',
      abilityShort: saveAbility,
      dc: Number(saveDc) || 12,
      saveEffect: numericVal > 0 ? saveEffect : 'condition',
      baseDamage: numericVal,
      damageType: damageType || '',
      spellName: spellName || label || 'Magia',
      status: 'awaiting_save',
      saveRoll: null,
      appliedDamage: 0,
      appliedMode: null,
      tempAbsorbed: 0
    };
  } else if (mode === 'heal' && targetPin && targetSceneId && numericVal > 0) {
    spellHeal = {
      sceneId: targetSceneId,
      targetPinId: targetPin.id,
      targetName: targetPin.name || 'Alvo',
      targetIsPlayer,
      casterPinId: casterPinId || null,
      healAmount: numericVal,
      isTempHp: Boolean(isTempHp),
      isMaxHpBoost: Boolean(isMaxHpBoost),
      spellName: spellName || label || 'Cura',
      status: 'pending',
      appliedHeal: 0
    };
  } else if (mode === 'auto_damage' && targetPin && targetSceneId && numericVal > 0) {
    attackResolution = {
      sceneId: targetSceneId,
      targetPinId: targetPin.id,
      targetName: targetPin.name || 'Alvo',
      targetIsPlayer,
      targetAc: Number(targetPin.ac ?? 10),
      hit: true,
      autoHit: true,
      isCrit: false,
      isFumble: false,
      damageAmount: numericVal,
      damageType: damageType || '',
      status: 'pending',
      appliedDamage: 0,
      appliedMode: null,
      tempAbsorbed: 0
    };
  }

  const hasVisualDice = Boolean(rollRes && Array.isArray(rollRes.visualDice) && rollRes.visualDice.length > 0);
  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: label || spellName || 'Magia',
    formula: rollRes ? rollRes.formula : '',
    total: rollRes ? rollRes.total : 0,
    terms: rollRes ? rollRes.terms : [],
    visualDice: hasVisualDice ? rollRes.visualDice : [],
    hasCrit: Boolean(rollRes?.hasCrit),
    hasFumble: Boolean(rollRes?.hasFumble),
    legacyText: rollRes ? '' : (targetPin ? 'Alvo: ' + (targetPin.name || 'Alvo') : 'Magia conjurada'),
    attackResolution,
    spellSave,
    spellHeal,
    spellDescription: description || '',
    spellMeta: metaText || '',
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: hasVisualDice });
  return entry;
}

export function castAreaSpellToChat({
  speaker,
  color,
  casterPinId = null,
  label,
  spellName,
  mode = 'save',
  formula = '',
  damageType = '',
  saveAbility = '',
  saveDc = 12,
  saveEffect = 'half',
  isTempHp = false,
  isMaxHpBoost = false,
  description = '',
  metaText = '',
  targets = [],
  targetSceneId = null,
  aoeMeta = null,
  secret = false
}) {
  const sp = speaker ? { name: speaker, color: color || '#a855f7' } : getDefaultSpeaker();
  const cleanFormula = String(formula || '').trim();
  const parsed = cleanFormula ? parseDamageInput(cleanFormula, false, damageType) : { result: null };
  const rollRes = parsed.result;
  const numericVal = rollRes ? Math.max(0, Number(rollRes.total) || 0) : 0;

  const builtTargets = (Array.isArray(targets) ? targets : []).map((tPin) => {
    const targetIsPlayer = Boolean(
      tPin.type === 'player' || (tPin.type === 'npc' && tPin.roleTag === 'player')
    );
    return {
      sceneId: targetSceneId,
      targetPinId: tPin.id,
      targetName: tPin.name || 'Alvo',
      targetIsPlayer,
      casterPinId: casterPinId || null,
      baseDamage: numericVal,
      healAmount: mode === 'heal' ? numericVal : 0,
      status: mode === 'save' ? 'awaiting_save' : mode === 'heal' || mode === 'auto_damage' ? 'pending' : 'affected',
      saveRoll: null,
      appliedDamage: 0,
      appliedMode: null,
      appliedHeal: 0,
      tempAbsorbed: 0
    };
  });

  const hasVisualDice = Boolean(rollRes && Array.isArray(rollRes.visualDice) && rollRes.visualDice.length > 0);
  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: label || spellName || 'Magia em Área',
    formula: rollRes ? rollRes.formula : '',
    total: rollRes ? rollRes.total : 0,
    terms: rollRes ? rollRes.terms : [],
    visualDice: hasVisualDice ? rollRes.visualDice : [],
    hasCrit: Boolean(rollRes?.hasCrit),
    hasFumble: Boolean(rollRes?.hasFumble),
    legacyText: rollRes ? '' : ((aoeMeta?.shapeLabel || 'Área') + ' lançada'),
    spellAoe: {
      mode,
      spellName: spellName || label || 'Magia',
      abilityKey: SAVE_AB_MAP[saveAbility] || 'dex',
      abilityShort: saveAbility || '',
      dc: Number(saveDc) || 12,
      saveEffect: numericVal > 0 ? saveEffect : 'condition',
      baseDamage: numericVal,
      damageType: damageType || '',
      isTempHp: Boolean(isTempHp),
      isMaxHpBoost: Boolean(isMaxHpBoost),
      aoeMeta: aoeMeta || null,
      targets: builtTargets
    },
    spellDescription: description || '',
    spellMeta: metaText || '',
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: hasVisualDice });
  return entry;
}

export function openChatDrawer() {
  const drawer = document.getElementById('chat-drawer');
  if (!drawer) return;
  chatState.isOpen = true;
  chatState.unreadCount = 0;
  drawer.classList.remove('collapsed');
  syncUnreadBadge();
  const toggleBtn = document.getElementById('btn-toggle-chat');
  if (toggleBtn) {
    toggleBtn.querySelector('.chat-toggle-arrow').innerHTML = getUiIcon('chevronRight', 14);
  }
}

export function initChat() {
  if (chatState.initialized) return;
  const drawer = document.getElementById('chat-drawer');
  if (!drawer) return;
  chatState.initialized = true;

  drawer.innerHTML = `
    <button type="button" id="btn-toggle-chat" class="chat-edge-toggle glass" title="Abrir/Fechar Chat e Dados 3D">
      ${getUiIcon('chat', 16)}
      <span class="chat-toggle-arrow">${getUiIcon('chevronLeft', 14)}</span>
      <span id="chat-unread-badge" class="chat-unread-badge hidden">0</span>
    </button>

    <div class="chat-panel-inner">
      <div class="chat-panel-header">
        <div class="chat-panel-title">
          ${getUiIcon('d20', 16)}
          <strong>Chat & Dados 3D</strong>
        </div>
        <div class="chat-header-actions">
          <button type="button" class="mini-btn" id="chat-btn-clear" title="Limpar histórico local">${getUiIcon('trash', 13)}</button>
          <button type="button" class="mini-btn" id="chat-btn-close" title="Recolher barra">${getUiIcon('chevronRight', 14)}</button>
        </div>
      </div>

      <div class="chat-filter-bar" role="tablist">
        <button type="button" class="chat-filter-btn active" data-filter="all">Todos</button>
        <button type="button" class="chat-filter-btn" data-filter="roll">Rolagens</button>
        <button type="button" class="chat-filter-btn" data-filter="msg">Chat</button>
      </div>

      <div id="chat-feed-list" class="chat-feed-list"></div>

            <!-- BANDEJA DE DADOS 3D -->
      <div class="dice-tray-section" id="dice-tray-section">
        <button type="button" class="dice-tray-header" id="btn-toggle-tray" aria-expanded="false" title="Clique para minimizar ou expandir a bandeja de dados">
          <span class="dice-tray-title">${getUiIcon('d20', 13)} Bandeja de Dados 3D</span>
          <span class="dice-tray-header-right">
            <span class="dice-tray-preview" id="dice-tray-preview">1D20</span>
            <span class="dice-tray-min-pill" id="dice-tray-min-pill">
              ${getUiIcon('plus', 11)}<span>Expandir</span>
            </span>
          </span>
        </button>

        <div class="dice-tray-body hidden" id="dice-tray-body">
          <div id="dice-3d-stage" class="dice-3d-stage is-empty"></div>

          <div class="dice-controls-row">
            <div class="dice-stepper">
              <span class="dice-ctrl-lbl">Qtd</span>
              <div class="dice-step-box">
                <button type="button" class="mini-btn" id="tray-qty-minus">${getUiIcon('minus', 10)}</button>
                <input type="number" id="tray-qty-input" min="1" max="20" value="1" />
                <button type="button" class="mini-btn" id="tray-qty-plus">${getUiIcon('plus', 10)}</button>
              </div>
            </div>

            <div class="dice-stepper">
              <span class="dice-ctrl-lbl">Mod</span>
              <div class="dice-step-box">
                <button type="button" class="mini-btn" id="tray-mod-minus">${getUiIcon('minus', 10)}</button>
                <input type="number" id="tray-mod-input" min="-99" max="99" value="0" />
                <button type="button" class="mini-btn" id="tray-mod-plus">${getUiIcon('plus', 10)}</button>
              </div>
            </div>
          </div>

          <div class="dice-adv-row">
            <button type="button" class="dice-adv-btn active" data-adv="normal">Normal</button>
            <button type="button" class="dice-adv-btn" data-adv="adv">Vant.</button>
            <button type="button" class="dice-adv-btn" data-adv="dis">Desv.</button>
          </div>

          <label class="chat-secret-row" id="chat-secret-wrap">
            <input type="checkbox" id="chat-secret-check" />
            <span>Oculto (só Mestre)</span>
          </label>

          <div class="dice-grid-8" id="dice-tray-buttons">
            ${TRAY_DICE.map(
              (s) => `<button type="button" class="dice-pick-btn" data-sides="${s}" title="Rolar D${s}">
                        <span class="dice-pick-tag">D${s}</span>
                      </button>`
            ).join('')}
          </div>
        </div>
      </div>

      <!-- INPUT DE CHAT & DADOS LIVRES -->
      <form id="chat-input-form" class="chat-input-form" autocomplete="off">
        <input
          type="text"
          id="chat-text-input"
          class="modal-input"
          placeholder="Mensagem ou dado (ex: 3d100+5, /r 4d6kh3)"
          maxlength="320"
        />
        <button type="submit" class="btn btn-primary btn-sm chat-send-btn" title="Enviar / Rolar">
          ${getUiIcon('send', 14)}
        </button>
      </form>
    </div>
  `;

  const toggleDrawer = () => {
    chatState.isOpen = !chatState.isOpen;
    drawer.classList.toggle('collapsed', !chatState.isOpen);
    if (chatState.isOpen) chatState.unreadCount = 0;
    syncUnreadBadge();
    const arrow = document.querySelector('#btn-toggle-chat .chat-toggle-arrow');
    if (arrow) arrow.innerHTML = getUiIcon(chatState.isOpen ? 'chevronRight' : 'chevronLeft', 14);
  };

  document.getElementById('btn-toggle-chat').onclick = toggleDrawer;
  document.getElementById('chat-btn-close').onclick = toggleDrawer;

    document.getElementById('chat-btn-clear').onclick = () => {
    chatState.entries = [];
    const stack = document.getElementById('gm-dmg-approval-stack');
    if (stack) stack.innerHTML = '';
    const stage = document.getElementById('dice-3d-stage');
    if (stage) {
      stage.innerHTML = '';
      stage.classList.add('is-empty');
    }
    renderChatFeed();
  };

  drawer.querySelectorAll('.chat-filter-btn').forEach((btn) => {
    btn.onclick = () => {
      chatState.filter = btn.dataset.filter;
      drawer.querySelectorAll('.chat-filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderChatFeed();
    };
  });

  const trayBody = document.getElementById('dice-tray-body');
  const trayToggleBtn = document.getElementById('btn-toggle-tray');
  const trayMinPill = document.getElementById('dice-tray-min-pill');
  trayToggleBtn.onclick = () => {
    chatState.trayOpen = !chatState.trayOpen;
    trayBody.classList.toggle('hidden', !chatState.trayOpen);
    trayToggleBtn.setAttribute('aria-expanded', String(chatState.trayOpen));
    if (trayMinPill) {
      trayMinPill.innerHTML = chatState.trayOpen
        ? getUiIcon('minus', 11) + '<span>Minimizar</span>'
        : getUiIcon('plus', 11) + '<span>Expandir</span>';
    }
  };

  const qtyInp = document.getElementById('tray-qty-input');
  const modInp = document.getElementById('tray-mod-input');
  const previewEl = document.getElementById('dice-tray-preview');

  const syncTrayPreview = () => {
    qtyInp.value = String(chatState.qty);
    modInp.value = String(chatState.mod);
    const modTxt = chatState.mod === 0 ? '' : fmtSigned(chatState.mod);
    const advTxt = chatState.advMode === 'adv' ? ' (V)' : chatState.advMode === 'dis' ? ' (D)' : '';
    previewEl.textContent = `${chatState.qty}D•${modTxt}${advTxt}`;
  };

  document.getElementById('tray-qty-minus').onclick = () => {
    chatState.qty = Math.max(1, chatState.qty - 1);
    syncTrayPreview();
  };
  document.getElementById('tray-qty-plus').onclick = () => {
    chatState.qty = Math.min(20, chatState.qty + 1);
    syncTrayPreview();
  };
  qtyInp.oninput = () => {
    chatState.qty = Math.max(1, Math.min(20, Math.floor(Number(qtyInp.value) || 1)));
    syncTrayPreview();
  };

  document.getElementById('tray-mod-minus').onclick = () => {
    chatState.mod = Math.max(-99, chatState.mod - 1);
    syncTrayPreview();
  };
  document.getElementById('tray-mod-plus').onclick = () => {
    chatState.mod = Math.min(99, chatState.mod + 1);
    syncTrayPreview();
  };
  modInp.oninput = () => {
    chatState.mod = Math.max(-99, Math.min(99, Math.trunc(Number(modInp.value) || 0)));
    syncTrayPreview();
  };

  drawer.querySelectorAll('.dice-adv-btn').forEach((btn) => {
    btn.onclick = () => {
      chatState.advMode = btn.dataset.adv;
      drawer.querySelectorAll('.dice-adv-btn').forEach((b) => b.classList.toggle('active', b === btn));
      syncTrayPreview();
    };
  });

  const secretChk = document.getElementById('chat-secret-check');
  secretChk.onchange = () => {
    chatState.secretMode = secretChk.checked && state.role === 'gm';
  };
  syncGmSecretControls();

  drawer.querySelectorAll('.dice-pick-btn').forEach((btn) => {
    btn.onclick = () => {
      const sides = Number(btn.dataset.sides);
      const sp = getDefaultSpeaker();
      const modStr = chatState.mod === 0 ? '' : fmtSigned(chatState.mod);

      if (sides === 20 && chatState.qty === 1 && chatState.advMode !== 'normal') {
        rollD20ToChat({
          speaker: sp.name,
          color: sp.color,
          label: 'Rolagem D20' + modStr,
          bonus: chatState.mod,
          advMode: chatState.advMode,
          secret: chatState.secretMode
        });
      } else {
        const formula = chatState.qty + 'd' + sides + modStr;
        rollFormulaToChat({
          speaker: sp.name,
          color: sp.color,
          label: 'Bandeja (' + formula.toUpperCase() + ')',
          formula,
          secret: chatState.secretMode
        });
      }
    };
  });

  const chatForm = document.getElementById('chat-input-form');
  const chatInput = document.getElementById('chat-text-input');
  const cmdRegex = new RegExp('^/(r|roll|rolar|gm|s)\\s+(.+)$', 'i');
  const splitLabelRegex = new RegExp('\\s+#\\s*|\\s+-\\s+');

  chatForm.onsubmit = (e) => {
    e.preventDefault();
    const raw = chatInput.value.trim();
    if (!raw) return;
    chatInput.value = '';

    const sp = getDefaultSpeaker();
    let isSecretCmd = false;
    let formulaCandidate = null;
    let customLabel = '';

    const cmdMatch = cmdRegex.exec(raw);
    if (cmdMatch) {
      const cmd = cmdMatch[1].toLowerCase();
      isSecretCmd = (cmd === 'gm' || cmd === 's') && state.role === 'gm';
      const rest = cmdMatch[2].trim();
      const parts = rest.split(splitLabelRegex);
      formulaCandidate = parts[0].trim();
      customLabel = parts[1] ? parts[1].trim() : '';
    } else if (PURE_DICE_REGEX.test(raw)) {
      formulaCandidate = raw;
    }

    if (formulaCandidate) {
      const rolled = rollFormulaToChat({
        speaker: sp.name,
        color: sp.color,
        label: customLabel || 'Rolagem (' + formulaCandidate.toUpperCase() + ')',
        formula: formulaCandidate,
        secret: isSecretCmd || chatState.secretMode
      });
      if (rolled) return;
    }

    appendEntry(
      {
        id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        kind: 'msg',
        speaker: sp.name,
        color: sp.color,
        text: raw,
        secret: false,
        time: nowTimeStr()
      },
      { broadcast: true, animate3d: false }
    );
  };

  window.addEventListener('vtt:chat-incoming', (ev) => {
    const entry = ev.detail?.entry;
    if (!entry) return;
    appendEntry(entry, { broadcast: false, animate3d: entry.kind === 'roll' });
  });

      window.addEventListener('vtt:chat-resolve-incoming', (ev) => {
    const d = ev.detail || {};
    const entry = chatState.entries.find((e) => e.id === d.entryId);
    if (!entry) return;

    if (d.resolveKind === 'spellSave' && d.spellSave && entry.spellSave) {
      Object.assign(entry.spellSave, d.spellSave);
      dismissGmDamageCard(d.entryId);
      renderChatFeed();
      if (canCurrentUserActOnSpellSave(entry.spellSave)) {
        showSpellActionFloatingCard(entry);
      }
      return;
    }

        if (d.resolveKind === 'spellHeal' && d.spellHeal && entry.spellHeal) {
      Object.assign(entry.spellHeal, d.spellHeal);
      dismissGmDamageCard(d.entryId);
      renderChatFeed();
      return;
    }

    if (d.resolveKind === 'spellAoe' && d.targetPinId && entry.spellAoe?.targets) {
      const target = entry.spellAoe.targets.find((t) => t.targetPinId === d.targetPinId);
      if (target && d.targetPatch) {
        Object.assign(target, d.targetPatch);
      }
      syncPendingApprovalCards();
      renderChatFeed();
      return;
    }

    if (!entry.attackResolution) return;
    entry.attackResolution.status = d.status;
    if (state.role === 'gm' || entry.attackResolution.targetIsPlayer) {
      entry.attackResolution.appliedDamage = d.appliedDamage ?? entry.attackResolution.damageAmount ?? 0;
      entry.attackResolution.appliedMode = d.appliedMode || 'full';
      entry.attackResolution.tempAbsorbed = d.tempAbsorbed || 0;
    } else {
      entry.attackResolution.appliedDamage = entry.attackResolution.damageAmount ?? 0;
      entry.attackResolution.appliedMode = 'full';
      entry.attackResolution.tempAbsorbed = 0;
    }
    dismissGmDamageCard(d.entryId);
    renderChatFeed();
  });

  window.addEventListener('vtt:legacy-roll', (ev) => {
    const d = ev.detail || {};
    appendEntry(
      {
        id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'roll',
        speaker: d.speaker || 'Mesa',
        color: d.color || '#d4a64f',
        label: d.label || 'Rolagem',
        legacyText: d.detailText || d.text || '',
        secret: Boolean(d.secret && state.role === 'gm'),
        time: nowTimeStr()
      },
      { broadcast: true, animate3d: false }
    );
  });

  const roleObserver = new MutationObserver(syncGmSecretControls);
  roleObserver.observe(document.body, { attributes: true, attributeFilter: ['data-role'] });

  syncTrayPreview();
  renderChatFeed();

  setTimeout(() => {
    preloadDice3D();
  }, 1200);
}
// FIM DO CHAT.JS
