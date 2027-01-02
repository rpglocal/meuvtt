/**
 * Catálogo Oficial de Magias D&D 5e (2014) — 361 magias + Magias Criadas pelo Mestre.
 * Pop-up flutuante arrastável com filtros, conjuração integrada ao Chat 3D,
 * cálculo automático de CD/Ataque Mágico, escala por círculo superior e Grimório na Ficha.
 */

import { SPELLS_0_2_RAW } from '../data/spells_0_2.js';
import { SPELLS_3_5_RAW } from '../data/spells_3_5.js';
import { SPELLS_6_9_RAW } from '../data/spells_6_9.js';
import {
  state,
  getActiveScene,
  getSceneById,
  updatePin,
  getCombatTarget,
  addCustomSpell,
  removeCustomSpell,
  isPinHiddenForRole,
  addSpellZone,
  removeSpellZone,
  removeConcentrationZonesForCaster,
  clearSpellZones,
  subscribe
} from '../core/state.js';
import { rollMacroToChat, castTargetedSpellToChat, castAreaSpellToChat } from './chat.js';
import { showToast, showModalConfirm } from './ui.js';
import { getUiIcon } from './icons.js';

export const SPELL_CLASS_MAP = {
  Ba: 'Bardo',
  Br: 'Bruxo',
  Cl: 'Clérigo',
  Dr: 'Druida',
  Fe: 'Feiticeiro',
  Ma: 'Mago',
  Pa: 'Paladino',
  Pt: 'Patrulheiro'
};

export const SPELL_SCHOOLS = [
  'Abjuração',
  'Adivinhação',
  'Conjuração',
  'Encantamento',
  'Evocação',
  'Ilusão',
  'Necromancia',
  'Transmutação'
];

const CLASS_SPELL_ABILITY = {
  Ba: 'cha',
  Br: 'cha',
  Cl: 'wis',
  Dr: 'wis',
  Fe: 'cha',
  Ma: 'int',
  Pa: 'cha',
  Pt: 'wis',
  EK: 'int',
  AT: 'int'
};

const AB_SHORT = { str: 'FOR', dex: 'DES', con: 'CON', int: 'INT', wis: 'SAB', cha: 'CAR' };

const SVG_SPARKLE =
  '<svg class="ui-svg-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3l1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7L12 3z"/>' +
    '<path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>' +
  '</svg>';

const SVG_CAST =
  '<svg class="ui-svg-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>' +
  '</svg>';

function unpackRawSpell(row) {
  const [
    id, name, level, school, classesStr, castingTime, range,
    components, duration, action, save, formula, damageType, scale, summary, flags
  ] = row;
  const fl = String(flags || '');
  return {
    id,
    name,
    level: Number(level) || 0,
    school: school || 'Evocação',
    classes: String(classesStr || '').split(',').map((c) => c.trim()).filter(Boolean),
    castingTime: castingTime || '1 ação',
    range: range || 'Pessoal',
    components: components || 'V, S',
    duration: duration || 'Instantânea',
    action: action || 'util',
    save: save || '',
    formula: formula || '',
    damageType: damageType || '',
    scale: scale || '',
    summary: summary || '',
    ritual: fl.includes('R'),
    emitsLight: fl.includes('L'),
    concentration: String(duration || '').startsWith('Conc.'),
    isCustom: false
  };
}

export const OFFICIAL_SPELLS = [
  ...SPELLS_0_2_RAW,
  ...SPELLS_3_5_RAW,
  ...SPELLS_6_9_RAW
].map(unpackRawSpell);

let activeSpellPopupCleanup = null;

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normStr(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function fmtSigned(n) {
  return n >= 0 ? '+' + n : String(n);
}

function calcMod(score) {
  const n = Number(score);
  return Math.floor(((Number.isFinite(n) ? n : 10) - 10) / 2);
}

function calcProfBonus(level) {
  const lv = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  return Math.ceil(lv / 4) + 1;
}

export function getCustomSpells() {
  return Array.isArray(state.customSpells) ? state.customSpells : [];
}

export function getAllSpells() {
  return [...getCustomSpells(), ...OFFICIAL_SPELLS];
}

export function getSpellById(id) {
  if (!id) return null;
  return (
    getCustomSpells().find((s) => s.id === id) ||
    OFFICIAL_SPELLS.find((s) => s.id === id) ||
    null
  );
}

export function detectSpellClassCode(pin) {
  const raw = normStr(pin?.sheet?.classId || pin?.sheet?.className || '');
  if (raw.includes('bardo') || raw.includes('bard')) return 'Ba';
  if (raw.includes('bruxo') || raw.includes('warlock')) return 'Br';
  if (raw.includes('clerigo') || raw.includes('cleric')) return 'Cl';
  if (raw.includes('druida') || raw.includes('druid')) return 'Dr';
  if (raw.includes('feiticeiro') || raw.includes('sorcerer')) return 'Fe';
  if (raw.includes('mago') || raw.includes('wizard')) return 'Ma';
  if (raw.includes('paladino') || raw.includes('paladin')) return 'Pa';
  if (raw.includes('patrulheiro') || raw.includes('ranger')) return 'Pt';

  const sub = normStr(pin?.sheet?.subclassId || pin?.sheet?.subclassName || '');
  if (sub.includes('cavaleiro arcano') || sub.includes('eldritch')) return 'EK';
  if (sub.includes('trapaceiro arcano') || sub.includes('arcane trickster')) return 'AT';
  return '';
}
export function getCasterSpellStats(pin) {
  if (!pin) {
    return {
      level: 1,
      profBonus: 2,
      ability: 'int',
      abilityShort: 'INT',
      mod: 3,
      attackBonus: 5,
      saveDc: 13,
      classCode: ''
    };
  }
  const sheet = pin.sheet || {};
  const level = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
  const profBonus = calcProfBonus(level);
  const classCode = detectSpellClassCode(pin);
  const abs = sheet.abilities || { int: 10, wis: 10, cha: 10 };

  let ability = CLASS_SPELL_ABILITY[classCode] || '';
  if (!ability) {
    const candidates = ['int', 'wis', 'cha'];
    ability = candidates.reduce((best, k) => ((Number(abs[k]) || 10) > (Number(abs[best]) || 10) ? k : best), 'int');
  }
  const mod = calcMod(abs[ability] ?? 10);
  return {
    level,
    profBonus,
    ability,
    abilityShort: AB_SHORT[ability] || 'INT',
    mod,
    attackBonus: profBonus + mod,
    saveDc: 8 + profBonus + mod,
    classCode
  };
}

// ========================================================
// ESCALA DE FÓRMULAS (TRUQUES POR NÍVEL & CÍRCULO SUPERIOR)
// ========================================================
export function computeScaledSpellFormula(spell, castLevel, casterStats) {
  const raw = String(spell?.formula || '').trim();
  if (!raw) return { formula: '', extraNote: '' };

  const baseLvl = Number(spell.level) || 0;
  const effectiveCast = Math.max(baseLvl, Math.min(9, Number(castLevel) || baseLvl));
  const diff = Math.max(0, effectiveCast - baseLvl);
  const scale = String(spell.scale || '');
  let formula = raw;
  let extraNote = '';

  // Substitui MOD pelo modificador de conjuração real
  if (formula.includes('MOD')) {
    const m = Number(casterStats?.mod) || 0;
    if (m > 0) formula = formula.replace(/\+MOD/g, '+' + m).replace(/\bMOD\b/g, String(m));
    else if (m < 0) formula = formula.replace(/\+MOD/g, String(m)).replace(/\bMOD\b/g, String(m));
    else formula = formula.replace(/\+MOD/g, '').replace(/\bMOD\b/g, '0');
  }

  // Escala de Truques pelo nível do conjurador (5 / 11 / 17)
  if (baseLvl === 0 && scale === 'cantrip') {
    const lv = Number(casterStats?.level) || 1;
    const mult = lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 5 ? 2 : 1;
    if (mult > 1) {
      formula = formula.replace(/^(\d+)d(\d+)/i, (_, n, d) => (Number(n) * mult) + 'd' + d);
      extraNote = 'Nv ' + lv + ' (' + mult + '× dados)';
    }
  } else if (baseLvl === 0 && scale.startsWith('feixes:')) {
    const lv = Number(casterStats?.level) || 1;
    const beams = lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 5 ? 2 : 1;
    extraNote = beams + (beams === 1 ? ' feixe' : ' feixes (role cada ataque)');
  } else if (diff > 0 && scale) {
    // Casos especiais conhecidos do PHB 2014
    if (spell.id === 'arma-elemental') {
      if (effectiveCast >= 7) { formula = '3d4'; extraNote = '+3 ataque / +3d4'; }
      else if (effectiveCast >= 5) { formula = '2d4'; extraNote = '+2 ataque / +2d4'; }
    } else if (/^\+1d4\+1\/nv/i.test(scale)) {
      // Mísseis Mágicos: +1 dardo (1d4+1) por círculo
      const m = formula.match(/^(\d+)d4\+(\d+)$/i);
      if (m) {
        const cnt = Number(m[1]) + diff;
        const flat = Number(m[2]) + diff;
        formula = cnt + 'd4+' + flat;
        extraNote = cnt + ' dardos';
      }
    } else {
      const everyTwo = scale.match(/^\+(\d+)d(\d+)\s+a\s+cada\s+2/i);
      const perLvDice = scale.match(/^\+(\d+)d(\d+)/i);
      const perLvFlat = scale.match(/^\+(\d+)\s*PV/i);

      if (everyTwo) {
        const steps = Math.floor(diff / 2);
        if (steps > 0) {
          const addCnt = Number(everyTwo[1]) * steps;
          const die = everyTwo[2];
          formula = addDiceToFormula(formula, addCnt, die);
          extraNote = '+' + addCnt + 'd' + die;
        }
      } else if (perLvDice) {
        let addCnt = Number(perLvDice[1]) * diff;
        const die = perLvDice[2];
        const maxMatch = scale.match(/m[áa]x\s+(\d+)d/i);
        if (maxMatch) {
          const baseMatch = formula.match(new RegExp('(\\d+)d' + die, 'i'));
          const baseCnt = baseMatch ? Number(baseMatch[1]) : 0;
          addCnt = Math.max(0, Math.min(addCnt, Number(maxMatch[1]) - baseCnt));
        }
        if (addCnt > 0) {
          formula = addDiceToFormula(formula, addCnt, die);
          extraNote = '+' + addCnt + 'd' + die;
        }
      } else if (perLvFlat) {
        const addVal = Number(perLvFlat[1]) * diff;
        if (/^\d+$/.test(formula)) {
          formula = String(Number(formula) + addVal);
        } else {
          const flatMatch = formula.match(/\+(\d+)$/);
          if (flatMatch) {
            formula = formula.replace(/\+(\d+)$/, '+' + (Number(flatMatch[1]) + addVal));
          } else {
            formula += '+' + addVal;
          }
        }
        extraNote = '+' + addVal + ' PV';
      }
    }
  }

  return { formula, extraNote };
}

function addDiceToFormula(formula, addCount, dieSides) {
  const re = new RegExp('(\\d+)d' + dieSides + '\\b', 'i');
  if (re.test(formula)) {
    return formula.replace(re, (_, n) => (Number(n) + addCount) + 'd' + dieSides);
  }
  return formula + '+' + addCount + 'd' + dieSides;
}

function hasDiceTerm(formula) {
  return /\d*d\d+/i.test(String(formula || ''));
}

function postSpellCardToChat({ speaker, color, label, detailText, summary, secret = false }) {
  const body = [detailText, summary].filter(Boolean).join(' — ');
  const text = speaker + ' conjurou ' + label + (body ? ': ' + body : '');
  window.dispatchEvent(
    new CustomEvent('vtt:legacy-roll', {
      detail: {
        speaker,
        color,
        label,
        detailText: body,
        text,
        secret
      }
    })
  );
}

/**
 * Executa a ação real de qualquer magia do catálogo ou grimório, integrada ao Chat 3D e alvos.
 */
function findSceneIdForPin(pin, hintSceneId = null) {
  if (hintSceneId) return hintSceneId;
  if (!pin?.id) return null;
  const active = getActiveScene();
  if (active?.pins?.some((p) => p.id === pin.id)) return active.id;
  const found = (state.scenes || []).find((s) => (s.pins || []).some((p) => p.id === pin.id));
  return found?.id || null;
}

export function getPinCircleSlotStatus(pin, circle) {
  const c = Number(circle) || 0;
  if (!pin || c <= 0) return { tracked: false, max: Infinity, used: 0, remaining: Infinity, effectiveCircle: c };
  if (!isPinSpellcaster(pin)) return { tracked: false, max: Infinity, used: 0, remaining: Infinity, effectiveCircle: c };

  const sb = ensureSpellbookData(pin);
  const prog = getPinSpellProgression(pin);

  if (prog.isPactMagic && c <= prog.pactLevel) {
    const max = prog.pactMax;
    const used = Math.min(max, Math.max(0, Number(sb.pactUsed) || 0));
    return {
      tracked: true,
      isPact: true,
      max,
      used,
      remaining: Math.max(0, max - used),
      effectiveCircle: prog.pactLevel
    };
  }

  const max = Math.max(0, Number(prog.maxSlots[c]) || 0);
  const used = Math.min(max, Math.max(0, Number(sb.usedSlots[c]) || 0));
  return {
    tracked: true,
    isPact: false,
    max,
    used,
    remaining: Math.max(0, max - used),
    effectiveCircle: c
  };
}

export function spendPinSpellSlot(pin, circle, sceneId = null) {
  const st = getPinCircleSlotStatus(pin, circle);
  if (!st.tracked) return { ok: true, spent: false, ...st };

  if (st.max <= 0) {
    return {
      ok: false,
      spent: false,
      reason: 'O ' + circle + 'º círculo ainda não está liberado para ' + (pin.name || 'este personagem') + '.',
      ...st
    };
  }

  if (st.remaining <= 0) {
    return {
      ok: false,
      spent: false,
      reason: st.isPact
        ? 'Espaços de Pacto esgotados (' + st.used + '/' + st.max + ' usados)! Faça Descanso Curto ou Longo.'
        : 'Espaços do ' + circle + 'º círculo esgotados (' + st.used + '/' + st.max + ' usados)! Faça Descanso Longo ou use um círculo superior.',
      ...st
    };
  }

  const sb = ensureSpellbookData(pin);
  let nextUsed;
  if (st.isPact) {
    sb.pactUsed = st.used + 1;
    nextUsed = sb.pactUsed;
  } else {
    sb.usedSlots[circle] = st.used + 1;
    nextUsed = sb.usedSlots[circle];
  }

  const clonedSb = {
    ...sb,
    manualMaxSlots: { ...sb.manualMaxSlots },
    usedSlots: { ...sb.usedSlots }
  };
  pin.spellbook = clonedSb;

  const sid = findSceneIdForPin(pin, sceneId);
  if (sid) {
    updatePin(sid, pin.id, { spellbook: clonedSb });
  }
  window.dispatchEvent(new CustomEvent('vtt:spells-updated', { detail: { sceneId: sid, pinId: pin.id } }));

  return {
    ok: true,
    spent: true,
    isPact: st.isPact,
    effectiveCircle: st.effectiveCircle,
    max: st.max,
        used: nextUsed,
    remaining: Math.max(0, st.max - nextUsed)
  };
}

export function resetPinSpellSlots(pin, sceneId = null, type = 'long', source = null) {
  if (!pin) return null;
  const sid = findSceneIdForPin(pin, sceneId);
  const scenePin = sid
    ? (state.scenes || []).find((s) => s.id === sid)?.pins?.find((p) => p.id === pin.id)
    : null;

  const applyReset = (target) => {
    if (!target) return null;
    const sb = ensureSpellbookData(target);
    sb.pactUsed = 0;
    if (type !== 'short') {
      sb.usedSlots = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
    }
    const fresh = {
      ...sb,
      manualMaxSlots: { ...sb.manualMaxSlots },
      usedSlots: { ...sb.usedSlots }
    };
    target.spellbook = fresh;
    return fresh;
  };

  const freshSb = applyReset(pin);
  if (scenePin && scenePin !== pin) {
    applyReset(scenePin);
  }
  if (sid && freshSb) {
    updatePin(sid, pin.id, { spellbook: freshSb });
  }
  window.dispatchEvent(
    new CustomEvent('vtt:spells-updated', { detail: { sceneId: sid, pinId: pin.id, source } })
  );
  return freshSb;
}

// Base oficial D&D 5e (2014): efeito do sucesso na resistência sobre o dano ('half' | 'none' | 'full' | 'condition')
const SPELL_SAVE_DAMAGE_RULES = {
  'desintegrar': 'none',
  'cordao-de-flechas': 'none',
  'forca-fantasmagorica': 'none',
  'fome-de-hadar': 'none',
  'assassino-fantasmagorico': 'none',
  'tentaculos-negros-de-evard': 'none',
  'contato-extraplanar': 'none',
  'missao': 'none',
  'sonho': 'none',
  'encarnacao-fantasmagorica': 'none',
  'teia': 'none',
  'terremoto': 'none',
  'enfraquecer-intelecto': 'full',
  'destruicao-colerica': 'full',
  'destruicao-lancinante': 'full',
  'destruicao-trovejante': 'full',
  'destruicao-cegante': 'full',
  'destruicao-estonteante': 'full',
  'esquentar-metal': 'full',
  'golpe-constritor': 'full',
  'bracos-de-hadar': 'half',
  'maos-flamejantes': 'half',
  'onda-trovejante': 'half',
  'repreensao-infernal': 'half',
  'saraivada-de-espinhos': 'half',
  'sussurros-dissonantes': 'half',
  'despedacar': 'half',
  'esfera-flamejante': 'half',
  'raio-lunar': 'half',
  'bola-de-fogo': 'half',
  'conjurar-rajada': 'half',
  'convocar-relampagos': 'half',
  'espirito-guardiao': 'half',
  'flecha-relampejante': 'half',
  'glifo-de-vigilancia': 'half',
  'muralha-de-vento': 'half',
  'relampago': 'half',
  'controlar-a-agua': 'half',
  'guardiao-da-fe': 'half',
  'malogro': 'half',
  'muralha-de-fogo': 'half',
  'tempestade-de-gelo': 'half',
  'coluna-de-chamas': 'half',
  'cone-de-frio': 'half',
  'conjurar-saraivada': 'half',
  'enxame-de-insetos': 'half',
  'nevoa-mortal': 'half',
  'onda-destrutiva': 'half',
  'barreira-de-laminas': 'half',
  'circulo-da-morte': 'half',
  'corrente-de-relampagos': 'half',
  'doenca-plena': 'half',
  'esfera-congelante-de-otiluke': 'half',
  'muralha-de-espinhos': 'half',
  'muralha-de-gelo': 'half',
  'raio-solar': 'half',
  'bola-de-fogo-controlavel': 'half',
  'dedo-da-morte': 'half',
  'rajada-prismatica': 'half',
  'simbolo': 'half',
  'tempestade-de-fogo': 'half',
  'explosao-solar': 'half',
  'nuvem-incendiaria': 'half',
  'tsunami': 'half',
  'chuva-de-meteoros': 'half',
  'muralha-prismatica': 'half',
  'tempestade-da-vinganca': 'half'
};

const NON_DAMAGE_AUTO_SPELLS = new Set([
  'orientacao', 'resistencia', 'bencao', 'leque-cromatico', 'sono',
  'reflexos', 'contramagica', 'dissipar-magia', 'piscar',
  'reencarnacao', 'telecinese', 'teletransporte', 'parar-o-tempo'
]);

const TEMP_HP_AUTO_SPELLS = new Set([
  'vitalidade-falsa', 'aprimorar-habilidade', 'armadura-de-agathys'
]);

// Configurações oficiais D&D 5e (2014) para magias que emitem luz no mapa
const SPELL_LIGHT_CONFIGS = {
  'luz':               { bright: 6,  dim: 6,  shape: 'circle', color: '#fff4c2', flicker: false },
  'globos-de-luz':     { bright: 0,  dim: 3,  shape: 'circle', color: '#bae6fd', flicker: true },
  'produzir-chamas':   { bright: 3,  dim: 3,  shape: 'circle', color: '#ffa940', flicker: true },
  'fogo-das-fadas':    { bright: 0,  dim: 3,  shape: 'circle', color: '#c084fc', flicker: false },
  'chama-continua':    { bright: 6,  dim: 6,  shape: 'circle', color: '#ff922b', flicker: true },
  'esfera-flamejante': { bright: 6,  dim: 6,  shape: 'circle', color: '#ff7b29', flicker: true },
  'lamina-flamejante': { bright: 3,  dim: 3,  shape: 'circle', color: '#ff7b29', flicker: true },
  'marca-da-punicao':  { bright: 0,  dim: 1.5, shape: 'circle', color: '#fde047', flicker: false },
  'luz-do-dia':        { bright: 18, dim: 18, shape: 'circle', color: '#fff9db', flicker: false },
  'escudo-de-fogo':    { bright: 3,  dim: 3,  shape: 'circle', color: '#fb923c', flicker: true },
  'muralha-de-fogo':   { bright: 6,  dim: 6,  shape: 'circle', color: '#f97316', flicker: true },
  'aura-sagrada':      { bright: 0,  dim: 1.5, shape: 'circle', color: '#fef08a', flicker: false },
  'raio-solar':        { bright: 9,  dim: 9,  shape: 'circle', color: '#fef08a', flicker: false },
  'explosao-solar':    { bright: 18, dim: 18, shape: 'circle', color: '#fffbeb', flicker: false }
};

export function getSpellLightConfig(spell) {
  if (!spell) return null;
  if (SPELL_LIGHT_CONFIGS[spell.id]) return SPELL_LIGHT_CONFIGS[spell.id];
  if (spell.emitsLight) {
    return { bright: 6, dim: 6, shape: 'circle', color: '#fff4c2', flicker: false };
  }
  return null;
}

function applySpellLightIfNeeded(spell, targetPin, sceneId) {
  const cfg = getSpellLightConfig(spell);
  if (!cfg || !targetPin || !sceneId) return false;
  const payload = {
    spellId: spell.id,
    name: spell.name || 'Luz Mágica',
    bright: cfg.bright,
    dim: cfg.dim,
    shape: cfg.shape || 'circle',
    color: cfg.color || '#fff4c2',
    flicker: Boolean(cfg.flicker)
  };
  targetPin.spellLight = payload;
  updatePin(sceneId, targetPin.id, { spellLight: payload });
  return true;
}

export function getSpellSaveDamageRule(spell) {
  if (!spell || !spell.save) return 'none';
  if (!String(spell.formula || '').trim()) return 'condition';
  if (SPELL_SAVE_DAMAGE_RULES[spell.id]) return SPELL_SAVE_DAMAGE_RULES[spell.id];
  if (Number(spell.level) === 0) return 'none';
  const sum = String(spell.summary || '');
  if (/metade/i.test(sum)) return 'half';
  if (/anula|0 se passar|sem dano/i.test(sum)) return 'none';
  return 'half';
}

// ========================================================
// MOTOR DE MAGIAS EM ÁREA: ANÁLISE DE FORMA, ELEMENTO E MIRA NO MAPA
// ========================================================
let boundSpellsBoard = null;
let activeAoeAim = null;   // estado da mira ativa antes de clicar em "Lançar Magia"
const activeAoeBlasts = []; // explosões visuais ativas após lançar

const AOE_TOKEN_BASE_CELLS = {
  tiny: 0.5,
  small: 1.0,
  medium: 1.0,
  large: 2.0,
  huge: 3.0,
  gargantuan: 4.0
};

const AOE_FACING_RAD = {
  right: 0,
  front: Math.PI / 2,
  left: Math.PI,
  back: -Math.PI / 2
};

// Magias que citam medidas na descrição mas NÃO são magias táticas de área sobre alvos
const AOE_EXCLUDED_IDS = new Set([
  'ilusao-menor', 'luz', 'espirro-acido', 'alarme', 'imagem-silenciosa',
  'detectar-magia', 'detectar-o-bem-e-mal', 'detectar-veneno-e-doenca',
  'detectar-pensamentos', 'falar-com-plantas', 'forca-fantasmagorica',
  'imagem-maior', 'fabricar', 'santuario-particular-de-mordenkainen',
  'terreno-alucinogeno', 'criacao', 'desintegrar', 'ilusao-programada',
  'mover-terra', 'mansao-magnifica-de-mordenkainen', 'antipatia-simpatia',
  'controlar-o-clima', 'semiplano', 'globos-de-luz'
]);

// Ajustes finos D&D 5e (2014) para casos com forma ou origem específica
const AOE_OVERRIDES = {
  'bracos-de-hadar':              { shape: 'circle', radius: 3,   origin: 'self',      excludeCaster: true },
  'onda-trovejante':              { shape: 'cube',   size: 4.5,   origin: 'self-edge', excludeCaster: true },
  'maos-flamejantes':             { shape: 'cone',   length: 4.5, origin: 'self',      excludeCaster: true },
  'leque-cromatico':              { shape: 'cone',   length: 4.5, origin: 'self',      excludeCaster: true },
  'lufada-de-vento':              { shape: 'line',   length: 18,  width: 3,   origin: 'self', excludeCaster: true },
  'espirito-guardiao':            { shape: 'circle', radius: 4.5, origin: 'self',      excludeCaster: true },
  'conjurar-rajada':              { shape: 'cone',   length: 18,  origin: 'self',      excludeCaster: true },
  'medo':                         { shape: 'cone',   length: 9,   origin: 'self',      excludeCaster: true },
  'relampago':                    { shape: 'line',   length: 30,  width: 1.5, origin: 'self', excludeCaster: true },
  'muralha-de-vento':             { shape: 'line',   length: 15,  width: 1.5, origin: 'point', excludeCaster: false },
  'muralha-de-fogo':              { shape: 'line',   length: 18,  width: 3,   origin: 'point', excludeCaster: false },
  'cone-de-frio':                 { shape: 'cone',   length: 18,  origin: 'self',      excludeCaster: true },
  'onda-destrutiva':              { shape: 'circle', radius: 9,   origin: 'self',      excludeCaster: true },
  'barreira-de-laminas':          { shape: 'line',   length: 30,  width: 1.5, origin: 'point', excludeCaster: false },
  'muralha-de-espinhos':          { shape: 'line',   length: 18,  width: 3,   origin: 'point', excludeCaster: false },
  'muralha-de-gelo':              { shape: 'line',   length: 18,  width: 1.5, origin: 'point', excludeCaster: false },
  'raio-solar':                   { shape: 'line',   length: 18,  width: 1.5, origin: 'self', excludeCaster: true },
  'palavra-divina':               { shape: 'circle', radius: 9,   origin: 'self',      excludeCaster: true },
  'rajada-prismatica':            { shape: 'cone',   length: 18,  origin: 'self',      excludeCaster: true },
  'tempestade-de-fogo':           { shape: 'cube',   size: 9,     origin: 'point',     excludeCaster: false },
  'tsunami':                      { shape: 'line',   length: 90,  width: 15,  origin: 'point', excludeCaster: false },
  'muralha-prismatica':           { shape: 'line',   length: 27,  width: 1.5, origin: 'point', excludeCaster: false }
};

export const SPELL_ELEMENT_THEMES = {
  fogo:       { key: 'fogo',       label: 'Fogo',       color: '#f97316', glow: '#fb923c', fill: 'rgba(249, 115, 22, 0.24)', icon: '🔥' },
  frio:       { key: 'frio',       label: 'Frio',       color: '#38bdf8', glow: '#bae6fd', fill: 'rgba(56, 189, 248, 0.24)', icon: '❄' },
  eletrico:   { key: 'eletrico',   label: 'Elétrico',   color: '#facc15', glow: '#60a5fa', fill: 'rgba(250, 204, 21, 0.22)', icon: '⚡' },
  acido:      { key: 'acido',      label: 'Ácido',      color: '#84cc16', glow: '#bef264', fill: 'rgba(132, 204, 22, 0.24)', icon: '🧪' },
  veneno:     { key: 'veneno',     label: 'Veneno',     color: '#22c55e', glow: '#4ade80', fill: 'rgba(34, 197, 94, 0.24)',  icon: '☠' },
  radiante:   { key: 'radiante',   label: 'Radiante',   color: '#fde047', glow: '#fef08a', fill: 'rgba(253, 224, 71, 0.22)', icon: '☀' },
  necrotico:  { key: 'necrotico',  label: 'Necrótico',  color: '#a855f7', glow: '#c084fc', fill: 'rgba(168, 85, 247, 0.24)', icon: '💀' },
  trovejante: { key: 'trovejante', label: 'Trovejante', color: '#6366f1', glow: '#a5b4fc', fill: 'rgba(99, 102, 241, 0.24)', icon: '💥' },
  psiquico:   { key: 'psiquico',   label: 'Psíquico',   color: '#ec4899', glow: '#f9a8d4', fill: 'rgba(236, 72, 153, 0.22)', icon: '🧠' },
  energia:    { key: 'energia',    label: 'Energia',    color: '#3b82f6', glow: '#93c5fd', fill: 'rgba(59, 130, 246, 0.24)', icon: '✦' },
  cura:       { key: 'cura',       label: 'Cura',       color: '#10b981', glow: '#6ee7b7', fill: 'rgba(16, 185, 129, 0.24)', icon: '♥' },
  fisico:     { key: 'fisico',     label: 'Físico',     color: '#94a3b8', glow: '#e2e8f0', fill: 'rgba(148, 163, 184, 0.24)', icon: '⚔' },
  arcano:     { key: 'arcano',     label: 'Arcano',     color: '#8b5cf6', glow: '#c4b5fd', fill: 'rgba(139, 92, 246, 0.22)', icon: '✧' }
};

export function getSpellElementTheme(spell) {
  if (!spell) return SPELL_ELEMENT_THEMES.arcano;
  if (spell.action === 'heal') return SPELL_ELEMENT_THEMES.cura;
  const txt = normStr((spell.damageType || '') + ' ' + (spell.name || '') + ' ' + (spell.summary || ''));
  if (/fogo|chama|incend|meteoro/.test(txt)) return SPELL_ELEMENT_THEMES.fogo;
  if (/frio|gelo|nevasca|congel/.test(txt)) return SPELL_ELEMENT_THEMES.frio;
  if (/eletric|relampago|raio/.test(txt) && !/solar|lunar|enfraquec|adoec/.test(txt)) return SPELL_ELEMENT_THEMES.eletrico;
  if (/acido/.test(txt)) return SPELL_ELEMENT_THEMES.acido;
  if (/veneno|fetid|mortal/.test(txt)) return SPELL_ELEMENT_THEMES.veneno;
  if (/radiant|solar|lunar|luz|sagrad|esperanca/.test(txt)) return SPELL_ELEMENT_THEMES.radiante;
  if (/necrot|morte|hadar|escurid/.test(txt)) return SPELL_ELEMENT_THEMES.necrotico;
  if (/trovej|despedac|silencio/.test(txt)) return SPELL_ELEMENT_THEMES.trovejante;
  if (/psiquic|hipnot|medo|confus|sono|emoc/.test(txt)) return SPELL_ELEMENT_THEMES.psiquico;
  if (/energia|forca|prisao|globo|antimagia|cabana/.test(txt)) return SPELL_ELEMENT_THEMES.energia;
  if (/perfurant|cortant|contundent|espinh|lamina|vento|agua|tsunami|terremoto|teia|vinha/.test(txt)) {
    return SPELL_ELEMENT_THEMES.fisico;
  }
  return SPELL_ELEMENT_THEMES.arcano;
}

function parseMetersNumber(raw) {
  if (!raw) return 0;
  const n = parseFloat(String(raw).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseSpellRangeMeters(rangeStr) {
  const s = normStr(rangeStr);
  if (!s || s === 'pessoal') return 0;
  if (s === 'toque') return 3;
  if (s.includes('visao') || s.includes('ilimitado')) return 150;
  const kmMatch = s.match(/(\d+(?:[.,]\d+)?)\s*km/);
  if (kmMatch) return Math.min(300, parseMetersNumber(kmMatch[1]) * 1000);
  const mMatch = s.match(/(\d+(?:[.,]\d+)?)\s*m/);
  if (mMatch) return parseMetersNumber(mMatch[1]);
  return 18;
}

function fmtAreaMeters(m) {
  return String(Math.round(m * 10) / 10).replace('.', ',') + 'm';
}

/**
 * Analisa se a magia afeta área e retorna a geometria exata em metros (D&D 5e).
 */
export function getSpellAreaSpec(spell, castLevel = null) {
  if (!spell || AOE_EXCLUDED_IDS.has(spell.id)) return null;

  const baseLvl = Number(spell.level) || 0;
  const usedLvl = baseLvl === 0 ? 0 : Math.max(baseLvl, Math.min(9, Number(castLevel) || baseLvl));
  const upDiff = Math.max(0, usedLvl - baseLvl);
  const rangeStr = String(spell.range || '');
  const rangeNorm = normStr(rangeStr);
  const summaryNorm = normStr(spell.summary || '');
  const rangeMeters = parseSpellRangeMeters(rangeStr);

  let spec = null;

  if (AOE_OVERRIDES[spell.id]) {
    spec = { ...AOE_OVERRIDES[spell.id], rangeMeters };
  } else {
    // 1. Cone (ex.: "Cone de 18m")
    const coneM = summaryNorm.match(/cone\s+de\s+(\d+(?:[.,]\d+)?)\s*m/);
    if (coneM) {
      spec = {
        shape: 'cone',
        length: parseMetersNumber(coneM[1]),
        origin: 'self',
        rangeMeters: 0,
        excludeCaster: true
      };
    }

    // 2. Linha (ex.: "Linha de 30m×1,5m")
    if (!spec) {
      const lineM = summaryNorm.match(/linha\s+de\s+(\d+(?:[.,]\d+)?)\s*m(?:\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*m)?/);
      if (lineM) {
        spec = {
          shape: 'line',
          length: parseMetersNumber(lineM[1]),
          width: lineM[2] ? parseMetersNumber(lineM[2]) : 1.5,
          origin: rangeNorm.startsWith('pessoal') ? 'self' : 'point',
          rangeMeters,
          excludeCaster: rangeNorm.startsWith('pessoal')
        };
      }
    }

    // 3. Cubo ou Quadrado (ex.: "Cubo de 6m", "Quadrado de 3m")
    if (!spec) {
      const cubeM = summaryNorm.match(/(?:cubo|quadrado)\s+de\s+(\d+(?:[.,]\d+)?)\s*m/);
      if (cubeM) {
        const isSelfEdge = rangeNorm.startsWith('pessoal');
        spec = {
          shape: 'cube',
          size: parseMetersNumber(cubeM[1]),
          origin: isSelfEdge ? 'self-edge' : 'point',
          rangeMeters,
          excludeCaster: isSelfEdge
        };
      }
    }

    // 4. Esfera / Cilindro / Raio / Domo / Aura / Nuvem
    if (!spec) {
      const radM =
        summaryNorm.match(/(?:esfera|cilindro|domo|nuvem|tremor|area|glifo)(?:\s+[a-z]+){0,2}\s+de\s+(\d+(?:[.,]\d+)?)\s*m/) ||
        summaryNorm.match(/(\d+(?:[.,]\d+)?)\s*m\s+de\s+raio/) ||
        summaryNorm.match(/raio\s*(?:de\s*)?\(?(\d+(?:[.,]\d+)?)\s*m/);
      if (radM) {
        const isSelf = rangeNorm.startsWith('pessoal');
        spec = {
          shape: 'circle',
          radius: parseMetersNumber(radM[1]),
          origin: isSelf ? 'self' : 'point',
          rangeMeters: isSelf ? 0 : rangeMeters,
          excludeCaster: isSelf && spell.action === 'save'
        };
      }
    }

    // 5. Alcance "Pessoal (Xm)" com aura tática
    if (!spec) {
      const selfM = rangeNorm.match(/^pessoal\s*\((\d+(?:[.,]\d+)?)\s*m\)/);
      if (selfM) {
        spec = {
          shape: 'circle',
          radius: parseMetersNumber(selfM[1]),
          origin: 'self',
          rangeMeters: 0,
          excludeCaster: spell.action === 'save'
        };
      }
    }
  }

  if (!spec) return null;

  // Escala de raio por círculo superior (ex.: "+6m raio/nv", "+1,5m raio/nv")
  if (upDiff > 0 && spec.shape === 'circle' && spell.scale) {
    const scaleRadM = normStr(spell.scale).match(/\+(\d+(?:[.,]\d+)?)\s*m\s*raio/);
    if (scaleRadM) {
      spec.radius += parseMetersNumber(scaleRadM[1]) * upDiff;
    }
  }

  const theme = getSpellElementTheme(spell);
  const shapeLabel =
    spec.shape === 'circle'
      ? (spec.origin === 'self' ? 'Aura ' : 'Esfera ') + fmtAreaMeters(spec.radius)
      : spec.shape === 'cone'
      ? 'Cone ' + fmtAreaMeters(spec.length)
      : spec.shape === 'line'
      ? (spec.origin === 'point' ? 'Muralha ' : 'Linha ') + fmtAreaMeters(spec.length)
      : 'Cubo ' + fmtAreaMeters(spec.size);

  return {
    ...spec,
    element: theme,
    shapeLabel
  };
}

function getAoePxPerMeter(scene) {
  const cell = Math.max(24, Number(scene?.grid?.size) || 70);
  const cellMeters = Math.max(0.25, Number(scene?.grid?.cellMeters) || 1.5);
  return { cell, pxPerMeter: cell / cellMeters };
}

function normalizeAngleDiff(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function distPointToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// Regras oficiais D&D 5e (2014) para magias que criam Terreno Difícil (2× ou 4×)
export const DIFFICULT_TERRAIN_SPELLS = {
  'area-escorregadia':           { mult: 2, label: 'Terreno Difícil (Escorregadio)', onlyEnemies: false },
  'constricao':                  { mult: 2, label: 'Terreno Difícil (Vinhas)',       onlyEnemies: false },
  'teia':                        { mult: 2, label: 'Terreno Difícil (Teia)',         onlyEnemies: false },
  'crescer-espinhos':            { mult: 2, label: 'Terreno Difícil (Espinhos)',     onlyEnemies: false, spikeHazard: true },
  'ampliar-plantas':             { mult: 4, label: 'Matagal Denso (4× mov.)',        onlyEnemies: false },
  'espirito-guardiao':           { mult: 2, label: 'Aura Espiritual (½ desloc.)',    onlyEnemies: true },
  'nevasca':                     { mult: 2, label: 'Terreno Difícil (Nevasca)',      onlyEnemies: false },
  'tempestade-de-gelo':          { mult: 2, label: 'Terreno Difícil (Granizo)',      onlyEnemies: false },
  'tentaculos-negros-de-evard':  { mult: 2, label: 'Terreno Difícil (Tentáculos)',   onlyEnemies: false },
  'enxame-de-insetos':           { mult: 2, label: 'Terreno Difícil (Enxame)',       onlyEnemies: false },
  'barreira-de-laminas':         { mult: 2, label: 'Terreno Difícil (Lâminas)',      onlyEnemies: false },
  'muralha-de-espinhos':         { mult: 4, label: 'Muralha de Espinhos (4× mov.)',  onlyEnemies: false },
  'terremoto':                   { mult: 2, label: 'Terreno Difícil (Fissuras)',     onlyEnemies: false }
};

export function getSpellDifficultTerrainInfo(spell) {
  if (!spell) return null;
  if (DIFFICULT_TERRAIN_SPELLS[spell.id]) return DIFFICULT_TERRAIN_SPELLS[spell.id];
  const sum = normStr(spell.summary || '');
  if (/terreno dificil|4m\s*(?:de\s*)?mov/.test(sum)) {
    const isQuad = /4m\s*(?:de\s*)?mov/.test(sum);
    return {
      mult: isQuad ? 4 : 2,
      label: isQuad ? 'Terreno Extremo (4× mov.)' : 'Terreno Difícil (2× mov.)',
      onlyEnemies: false
    };
  }
  return null;
}

export function isPersistentAreaSpell(spell) {
  if (!spell) return false;
  if (getSpellDifficultTerrainInfo(spell)) return true;
  const dur = normStr(spell.duration || '');
  return Boolean(dur && dur !== 'instantanea');
}

function getZoneVisualKind(spellId, elementKey) {
  if (spellId === 'teia') return 'web';
  if (['constricao', 'ampliar-plantas', 'crescer-espinhos', 'muralha-de-espinhos'].includes(spellId)) return 'vines';
  if (spellId === 'area-escorregadia') return 'grease';
  if (['nevoa-obscurecente', 'nevoa-fetida', 'nevoa-mortal', 'nuvem-incendiaria'].includes(spellId)) return 'fog';
  if (['escuridao', 'fome-de-hadar'].includes(spellId)) return 'darkness';
  if (spellId === 'tentaculos-negros-de-evard') return 'tentacles';
  if (['barreira-de-laminas', 'nuvem-de-adagas'].includes(spellId)) return 'blades';
  if (spellId === 'silencio' || spellId === 'zona-da-verdade') return 'ring';
  return elementKey || 'arcano';
}

function resolveLiveZoneGeom(scene, zone) {
  const geom = { ...(zone?.geom || { x: 0, y: 0, angle: 0 }) };
  if ((zone?.spec?.origin === 'self' || zone?.spec?.origin === 'self-edge') && zone?.casterPinId && scene) {
    const caster = (scene.pins || []).find((p) => p.id === zone.casterPinId);
    if (caster) {
      geom.x = caster.x;
      geom.y = caster.y;
    }
  }
  return geom;
}

export function isPointInSpellGeometry(x, y, spec, geom, pxPerMeter, padPx = 0) {
  if (!spec || !geom) return false;
  if (spec.shape === 'circle') {
    const rPx = spec.radius * pxPerMeter;
    return Math.hypot(x - geom.x, y - geom.y) <= rPx + padPx;
  }
  if (spec.shape === 'cone') {
    const lenPx = spec.length * pxPerMeter;
    const dx = x - geom.x;
    const dy = y - geom.y;
    const dist = Math.hypot(dx, dy);
    if (dist > lenPx + padPx) return false;
    if (dist <= Math.max(4, padPx * 0.65)) return true;
    const halfAng = Math.atan(0.5);
    const diff = Math.abs(normalizeAngleDiff(Math.atan2(dy, dx) - geom.angle));
    const angPad = padPx > 0 ? Math.asin(Math.min(1, padPx / dist)) : 0;
    const forwardProj = dx * Math.cos(geom.angle) + dy * Math.sin(geom.angle);
    return forwardProj >= -padPx * 0.35 && diff <= halfAng + angPad;
  }
  if (spec.shape === 'line') {
    const lenPx = spec.length * pxPerMeter;
    const halfW = (spec.width * pxPerMeter) / 2;
    const cos = Math.cos(geom.angle);
    const sin = Math.sin(geom.angle);
    let x1, y1, x2, y2;
    if (spec.origin === 'point') {
      x1 = geom.x - cos * (lenPx / 2);
      y1 = geom.y - sin * (lenPx / 2);
      x2 = geom.x + cos * (lenPx / 2);
      y2 = geom.y + sin * (lenPx / 2);
    } else {
      x1 = geom.x;
      y1 = geom.y;
      x2 = geom.x + cos * lenPx;
      y2 = geom.y + sin * lenPx;
    }
    return distPointToSeg(x, y, x1, y1, x2, y2) <= halfW + padPx;
  }
  if (spec.shape === 'cube') {
    const sizePx = spec.size * pxPerMeter;
    const half = sizePx / 2;
    const cos = Math.cos(geom.angle);
    const sin = Math.sin(geom.angle);
    const cx = spec.origin === 'self-edge' ? geom.x + cos * half : geom.x;
    const cy = spec.origin === 'self-edge' ? geom.y + sin * half : geom.y;
    const dx = x - cx;
    const dy = y - cy;
    const lx = dx * cos + dy * sin;
    const ly = -dx * sin + dy * cos;
    return Math.abs(lx) <= half + padPx && Math.abs(ly) <= half + padPx;
  }
  return false;
}

function isZoneHostileToMover(scene, zone, moverPin) {
  if (!zone?.difficultOnlyEnemies) return true;
  if (!moverPin) return true;
  if (zone.casterPinId && moverPin.id === zone.casterPinId) return false;
  const caster = zone.casterPinId ? (scene?.pins || []).find((p) => p.id === zone.casterPinId) : null;
  if (!caster) return true;
  const casterIsParty = caster.type === 'player' || caster.roleTag === 'player' || caster.roleTag === 'ally' || caster.recruited;
  const moverIsParty = moverPin.type === 'player' || moverPin.roleTag === 'player' || moverPin.roleTag === 'ally' || moverPin.recruited;
  return casterIsParty !== moverIsParty;
}

/**
 * Consulta o multiplicador de terreno (1×, 2× ou 4×) e perigos (Crescer Espinhos) num ponto (x, y) do mapa.
 */
export function getPointTerrainMultiplier(scene, x, y, moverPin = null) {
  const zones = Array.isArray(scene?.spellZones) ? scene.spellZones : [];
  if (!zones.length) return { mult: 1, zones: [], spikeHazard: false };

  const { pxPerMeter } = getAoePxPerMeter(scene);
  let mult = 1;
  let spikeHazard = false;
  const hitNames = [];

  for (const z of zones) {
    const zMult = Number(z.difficultMult) || 1;
    if (zMult <= 1 && !z.spikeHazard) continue;
    if (z.secret && state.role !== 'gm') continue;
    if (!isZoneHostileToMover(scene, z, moverPin)) continue;

    const liveGeom = resolveLiveZoneGeom(scene, z);
    if (isPointInSpellGeometry(x, y, z.spec, liveGeom, pxPerMeter, 0)) {
      if (zMult > mult) mult = zMult;
      if (z.spikeHazard) spikeHazard = true;
      hitNames.push(z.spellName || 'Terreno Difícil');
    }
  }

  return { mult, zones: hitNames, spikeHazard };
}

export function findTokensInSpellArea(scene, spec, geom, casterPinId = null, role = state.role) {
  if (!scene || !spec || !geom) return [];
  const { cell, pxPerMeter } = getAoePxPerMeter(scene);
  const pins = (scene.pins || []).filter((p) => p.type === 'npc' || p.type === 'player');
  const hits = [];

  for (const p of pins) {
    if (role !== 'all' && isPinHiddenForRole(p, role)) continue;
    if (spec.excludeCaster && casterPinId && p.id === casterPinId) continue;

    const baseCells = AOE_TOKEN_BASE_CELLS[p.sizeKey] || 1.0;
    const tokenR = cell * baseCells * 0.42;
    let inside = false;

    if (spec.shape === 'circle') {
      const rPx = spec.radius * pxPerMeter;
      inside = Math.hypot(p.x - geom.x, p.y - geom.y) <= rPx + tokenR;
    } else if (spec.shape === 'cone') {
      const lenPx = spec.length * pxPerMeter;
      const dx = p.x - geom.x;
      const dy = p.y - geom.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= lenPx + tokenR) {
        if (dist <= tokenR * 0.65) {
          inside = true;
        } else {
          const halfAng = Math.atan(0.5); // cone oficial 5e (53,13°)
          const diff = Math.abs(normalizeAngleDiff(Math.atan2(dy, dx) - geom.angle));
          const angPad = Math.asin(Math.min(1, tokenR / dist));
          const forwardProj = dx * Math.cos(geom.angle) + dy * Math.sin(geom.angle);
          inside = forwardProj >= -tokenR * 0.35 && diff <= halfAng + angPad;
        }
      }
    } else if (spec.shape === 'line') {
      const lenPx = spec.length * pxPerMeter;
      const halfW = (spec.width * pxPerMeter) / 2;
      const cos = Math.cos(geom.angle);
      const sin = Math.sin(geom.angle);
      let x1, y1, x2, y2;
      if (spec.origin === 'point') {
        x1 = geom.x - cos * (lenPx / 2);
        y1 = geom.y - sin * (lenPx / 2);
        x2 = geom.x + cos * (lenPx / 2);
        y2 = geom.y + sin * (lenPx / 2);
      } else {
        x1 = geom.x;
        y1 = geom.y;
        x2 = geom.x + cos * lenPx;
        y2 = geom.y + sin * lenPx;
      }
      inside = distPointToSeg(p.x, p.y, x1, y1, x2, y2) <= halfW + tokenR;
    } else if (spec.shape === 'cube') {
      const sizePx = spec.size * pxPerMeter;
      const half = sizePx / 2;
      const cos = Math.cos(geom.angle);
      const sin = Math.sin(geom.angle);
      const cx = spec.origin === 'self-edge' ? geom.x + cos * half : geom.x;
      const cy = spec.origin === 'self-edge' ? geom.y + sin * half : geom.y;
      const dx = p.x - cx;
      const dy = p.y - cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      inside = Math.abs(lx) <= half + tokenR && Math.abs(ly) <= half + tokenR;
    }

    if (inside) hits.push(p);
  }

  return hits;
}

function ensureSpellAoeStyles() {
  if (document.getElementById('vtt-spell-aoe-css')) return;
  const st = document.createElement('style');
  st.id = 'vtt-spell-aoe-css';
  st.textContent = `
    .spell-aoe-bar {
      position: fixed;
      left: 50%;
      bottom: 62px;
      transform: translateX(-50%);
      z-index: 45;
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      justify-content: center;
      max-width: calc(100vw - 20px);
      padding: 8px 12px;
      border-radius: 14px;
      border: 1.5px solid var(--aoe-color, var(--accent-bright));
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.42), 0 0 18px color-mix(in srgb, var(--aoe-color, #a855f7) 30%, transparent);
    }
    .spell-aoe-bar-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .spell-aoe-bar-head {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      color: var(--text-strong);
      white-space: nowrap;
    }
    .spell-aoe-elem-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      color: #fff;
      background: var(--aoe-color, #a855f7);
    }
    .spell-aoe-bar-sub {
      font-size: 11px;
      color: var(--text-muted);
    }
    .spell-aoe-bar-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .spcat-aoe-pill {
      background: rgba(168, 85, 247, 0.16) !important;
      border-color: rgba(168, 85, 247, 0.4) !important;
    }
    .chat-aoe-head-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 6px;
      padding: 5px 8px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.35);
      border: 1px solid var(--border-subtle);
      font-size: 11.5px;
    }
    .chat-aoe-targets-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 6px;
    }
    .chat-aoe-target-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px 8px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.28);
      border: 1px solid var(--border-subtle);
      font-size: 11.5px;
    }
    .chat-aoe-target-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
  `;
  document.head.appendChild(st);
}

function getOrCreateSpellAoeBar() {
  ensureSpellAoeStyles();
  let el = document.getElementById('spell-aoe-bar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'spell-aoe-bar';
    el.className = 'spell-aoe-bar glass hidden';
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(el);
  }
  return el;
}

function updateSpellAoeBar() {
  const bar = document.getElementById('spell-aoe-bar');
  if (!activeAoeAim || !activeAoeAim.locked) {
    if (bar && !bar.classList.contains('hidden')) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
    }
    return;
  }

  const el = getOrCreateSpellAoeBar();
  const scene = getSceneById(activeAoeAim.sceneId) || getActiveScene();
  const hits = findTokensInSpellArea(
    scene,
    activeAoeAim.spec,
    activeAoeAim.geom,
    activeAoeAim.pin?.id || null,
    state.role
  );
  activeAoeAim.visibleHits = hits;

  const elem = activeAoeAim.spec.element;
  const isSelfCircle = activeAoeAim.spec.origin === 'self' && activeAoeAim.spec.shape === 'circle';
  const canRotate =
    (activeAoeAim.spec.shape === 'line' || activeAoeAim.spec.shape === 'cube') &&
    activeAoeAim.spec.origin === 'point';

  const hintTxt = isSelfCircle
    ? 'Centrada no conjurador'
    : 'Área fixada (clique no mapa para ajustar)';

  const targetSummary =
    hits.length === 0
      ? 'Nenhum alvo na área'
      : hits.length === 1
      ? '1 alvo: ' + (hits[0].name || 'Criatura')
      : hits.length + ' alvos: ' + hits.slice(0, 3).map((h) => h.name || 'Criatura').join(', ') + (hits.length > 3 ? '…' : '');

  el.style.setProperty('--aoe-color', elem.color);
  el.innerHTML =
    '<div class="spell-aoe-bar-info">' +
      '<div class="spell-aoe-bar-head">' +
        '<span class="spell-aoe-elem-pill">' + elem.icon + ' ' + escHtml(elem.label) + '</span>' +
        '<strong>' + escHtml(activeAoeAim.spell.name) + '</strong>' +
        '<span class="mini-badge">' + escHtml(activeAoeAim.spec.shapeLabel) + '</span>' +
      '</div>' +
      '<span class="spell-aoe-bar-sub">' + escHtml(targetSummary) + ' • ' + hintTxt + '</span>' +
    '</div>' +
    '<div class="spell-aoe-bar-actions">' +
      (canRotate
        ? '<button type="button" class="btn btn-secondary btn-sm" id="aoe-btn-rot" title="Girar área em 15°">↻ 15°</button>'
        : '') +
      (!isSelfCircle
        ? '<button type="button" class="btn btn-secondary btn-sm" id="aoe-btn-reaim" title="Soltar mira para posicionar de novo">Reposicionar</button>'
        : '') +
      '<button type="button" class="btn btn-primary btn-sm" id="aoe-btn-cast">' +
        SVG_CAST + '<span>Lançar Magia</span>' +
      '</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" id="aoe-btn-cancel">Cancelar</button>' +
    '</div>';

  el.classList.remove('hidden');

  const rotBtn = el.querySelector('#aoe-btn-rot');
  if (rotBtn) {
    rotBtn.onclick = () => {
      if (!activeAoeAim) return;
      activeAoeAim.geom.angle = (activeAoeAim.geom.angle + Math.PI / 12) % (Math.PI * 2);
      updateSpellAoeBar();
      activeAoeAim.board?.requestRender();
    };
  }

  const reaimBtn = el.querySelector('#aoe-btn-reaim');
  if (reaimBtn) {
    reaimBtn.onclick = () => {
      if (!activeAoeAim) return;
      activeAoeAim.locked = false;
      activeAoeAim.board?.canvas?.classList.add('placing-pin');
      updateSpellAoeBar();
      activeAoeAim.board?.requestRender();
    };
  }

  el.querySelector('#aoe-btn-cancel').onclick = () => {
    cancelSpellAreaTargeting();
    showToast('Mira da magia cancelada.');
  };

  el.querySelector('#aoe-btn-cast').onclick = () => {
    confirmSpellAreaCast();
  };
}

let aoeKeyBound = false;
function ensureAoeKeyBound() {
  if (aoeKeyBound) return;
  aoeKeyBound = true;
  window.addEventListener('keydown', (e) => {
    if (!activeAoeAim) return;
    if (e.key === 'Escape') {
      cancelSpellAreaTargeting();
      showToast('Mira da magia cancelada.');
    } else if (e.key === 'Enter') {
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        confirmSpellAreaCast();
      }
    } else if (e.key === 'r' || e.key === 'R') {
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        activeAoeAim.geom.angle = (activeAoeAim.geom.angle + Math.PI / 12) % (Math.PI * 2);
        updateSpellAoeBar();
        activeAoeAim.board?.requestRender();
      }
    }
  });
}

export function isSpellAreaTargeting() {
  return Boolean(activeAoeAim);
}

export function cancelSpellAreaTargeting() {
  const b = activeAoeAim?.board || boundSpellsBoard;
  activeAoeAim = null;
  if (b?.canvas) b.canvas.classList.remove('placing-pin');
  updateSpellAoeBar();
  if (b) b.requestRender();
}

export function triggerRemoteSpellAoeFx(fx) {
  if (!fx || !fx.sceneId || !fx.spec || !fx.geom) return;
  activeAoeBlasts.push({
    sceneId: fx.sceneId,
    spellId: fx.spellId || '',
    spec: fx.spec,
    geom: fx.geom,
    element: SPELL_ELEMENT_THEMES[fx.elementKey] || fx.spec.element || SPELL_ELEMENT_THEMES.arcano,
    spellName: fx.spellName || 'Magia',
    startedAt: performance.now(),
    duration: 1650
  });
  if (boundSpellsBoard) boundSpellsBoard.requestRender();
}

export function startSpellAreaTargeting({
  spell,
  areaSpec,
  pin = null,
  sceneId = null,
  board = null,
  castLevel = null,
  advMode = 'normal',
  secret = false,
  spendSlot = true,
  onSlotSpent = null
}) {
  const b = board || boundSpellsBoard;
  const scene = getSceneById(sceneId) || getActiveScene();
  if (!spell || !areaSpec || !b || !scene) return false;

  const { cell, pxPerMeter } = getAoePxPerMeter(scene);
  const casterLive = pin?.id ? (scene.pins || []).find((p) => p.id === pin.id) || pin : null;
  const aimedTarget = getCombatTarget();
  const aimedPin =
    aimedTarget && aimedTarget.sceneId === scene.id && aimedTarget.pin ? aimedTarget.pin : null;

  let initX;
  let initY;
  let initAngle = casterLive ? (AOE_FACING_RAD[casterLive.facing] ?? 0) : 0;

  if (areaSpec.origin === 'self' || areaSpec.origin === 'self-edge') {
    if (casterLive) {
      initX = casterLive.x;
      initY = casterLive.y;
      if (aimedPin && aimedPin.id !== casterLive.id) {
        initAngle = Math.atan2(aimedPin.y - casterLive.y, aimedPin.x - casterLive.x);
      }
    } else {
      const center = b.screenToWorld(b.viewW / 2, b.viewH / 2);
      initX = Math.max(0, Math.min(scene.width, center.x));
      initY = Math.max(0, Math.min(scene.height, center.y));
    }
  } else {
    const maxRangePx = areaSpec.rangeMeters > 0 ? areaSpec.rangeMeters * pxPerMeter : Infinity;
    if (aimedPin) {
      initX = aimedPin.x;
      initY = aimedPin.y;
    } else if (casterLive) {
      const step = Math.min(maxRangePx * 0.55, cell * 3);
      initX = casterLive.x + Math.cos(initAngle) * step;
      initY = casterLive.y + Math.sin(initAngle) * step;
    } else {
      const center = b.screenToWorld(b.viewW / 2, b.viewH / 2);
      initX = center.x;
      initY = center.y;
    }

    if (casterLive && Number.isFinite(maxRangePx)) {
      const dx = initX - casterLive.x;
      const dy = initY - casterLive.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRangePx && dist > 0.01) {
        initX = casterLive.x + (dx / dist) * maxRangePx;
        initY = casterLive.y + (dy / dist) * maxRangePx;
      }
    }
    initX = Math.max(0, Math.min(scene.width, initX));
    initY = Math.max(0, Math.min(scene.height, initY));
    initAngle = 0;
  }

  // Minimiza janelas abertas para liberar o mapa durante a mira (principalmente no celular/tablet)
  const hubEl = document.getElementById('player-hub-popup');
  if (hubEl && !hubEl.classList.contains('hidden')) hubEl.classList.add('minimized');
  const catEl = document.getElementById('spell-catalog-popup');
  if (catEl && !catEl.classList.contains('hidden')) catEl.classList.add('minimized');

    const isSelfCircle = areaSpec.origin === 'self' && areaSpec.shape === 'circle';
  b.setPlacementMode?.(null);
  b.canvas.classList.toggle('placing-pin', !isSelfCircle);

  activeAoeAim = {
    spell,
    spec: areaSpec,
    pin: casterLive || pin,
    sceneId: scene.id,
    board: b,
    castLevel,
    advMode,
    secret,
    spendSlot,
    onSlotSpent,
    pointerId: null,
    locked: isSelfCircle,
    geom: { x: initX, y: initY, angle: initAngle },
    visibleHits: []
  };

  ensureAoeKeyBound();
  updateSpellAoeBar();
  b.requestRender();
  showToast(
    isSelfCircle
      ? 'Área de "' + spell.name + '" pronta — clique em Lançar Magia.'
      : 'Clique no mapa para fixar a área de "' + spell.name + '" (Esc cancela).'
  );
    return true;
}

function updateAoeAimFromWorld(worldPos) {
  if (!activeAoeAim || !worldPos) return;
  const scene = getSceneById(activeAoeAim.sceneId) || getActiveScene();
  if (!scene) return;
  const { pxPerMeter } = getAoePxPerMeter(scene);
  const spec = activeAoeAim.spec;
  const caster = activeAoeAim.pin?.id
    ? (scene.pins || []).find((p) => p.id === activeAoeAim.pin.id) || activeAoeAim.pin
    : null;

  const wx = Math.max(0, Math.min(scene.width, worldPos.x));
  const wy = Math.max(0, Math.min(scene.height, worldPos.y));

  if (spec.origin === 'self' || spec.origin === 'self-edge') {
    if (caster) {
      activeAoeAim.geom.x = caster.x;
      activeAoeAim.geom.y = caster.y;
    }
    if (spec.shape !== 'circle') {
      const dx = wx - activeAoeAim.geom.x;
      const dy = wy - activeAoeAim.geom.y;
      if (Math.hypot(dx, dy) > 4) {
        activeAoeAim.geom.angle = Math.atan2(dy, dx);
      }
    }
  } else {
    let tx = wx;
    let ty = wy;
    if (caster && spec.rangeMeters > 0) {
      const maxPx = spec.rangeMeters * pxPerMeter;
      const dx = tx - caster.x;
      const dy = ty - caster.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxPx && dist > 0.01) {
        tx = caster.x + (dx / dist) * maxPx;
        ty = caster.y + (dy / dist) * maxPx;
      }
    }
    activeAoeAim.geom.x = Math.max(0, Math.min(scene.width, tx));
    activeAoeAim.geom.y = Math.max(0, Math.min(scene.height, ty));
  }

  updateSpellAoeBar();
  activeAoeAim.board?.requestRender();
}

function confirmSpellAreaCast() {
  if (!activeAoeAim) return;
  const aim = activeAoeAim;
  const scene = getSceneById(aim.sceneId) || getActiveScene();
  const targets = findTokensInSpellArea(scene, aim.spec, aim.geom, aim.pin?.id || null, state.role);
  const geomCopy = { ...aim.geom };
  const specCopy = { ...aim.spec };

  cancelSpellAreaTargeting();

  castSpellFromData(aim.spell, {
    pin: aim.pin,
    sceneId: aim.sceneId,
    board: aim.board,
    castLevel: aim.castLevel,
    advMode: aim.advMode,
    secret: aim.secret,
    spendSlot: aim.spendSlot,
    onSlotSpent: aim.onSlotSpent,
    skipAreaAim: true,
    aoeData: {
      spec: specCopy,
      geom: geomCopy,
      targets
    }
  });
}

export function handleSpellAoePointerDown(e, worldPos, board) {
  if (!activeAoeAim) return false;
  if (e.pointerType === 'mouse' && e.button !== 0) return false;
  if (board?.activePointers && board.activePointers.size > 0) return false;
  const scene = getActiveScene();
  if (!scene || activeAoeAim.sceneId !== scene.id) {
    cancelSpellAreaTargeting();
    return false;
  }
  activeAoeAim.pointerId = e.pointerId;
  board?.canvas?.setPointerCapture?.(e.pointerId);
  updateAoeAimFromWorld(worldPos);
  return true;
}

export function handleSpellAoePointerMove(e, worldPos, _board) {
  if (!activeAoeAim) return false;
  if (activeAoeAim.pointerId === e.pointerId) {
    updateAoeAimFromWorld(worldPos);
    return true;
  }
  // Acompanha o mouse apenas enquanto a área ainda não foi fixada no mapa
  if (!activeAoeAim.locked && e.pointerType === 'mouse' && activeAoeAim.pointerId === null) {
    updateAoeAimFromWorld(worldPos);
  }
  return false;
}

export function handleSpellAoePointerUp(e, worldPos, board) {
  if (!activeAoeAim) return false;
  if (activeAoeAim.pointerId !== e.pointerId) return false;
  updateAoeAimFromWorld(worldPos);
  activeAoeAim.pointerId = null;
  activeAoeAim.locked = true;
  board?.canvas?.classList.remove('placing-pin');
  board?.canvas?.releasePointerCapture?.(e.pointerId);
  updateSpellAoeBar();
  board?.requestRender();
  return true;
}

function ensureSpellZonesHudStyles() {
  if (document.getElementById('vtt-spell-zones-hud-css')) return;
  const st = document.createElement('style');
  st.id = 'vtt-spell-zones-hud-css';
  st.textContent = `
    .spell-zones-hud {
      position: fixed;
      top: 48px;
      right: 12px;
      z-index: 24;
      width: 224px;
      max-width: calc(100vw - 24px);
      border-radius: 12px;
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .spell-zones-hud-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      color: var(--text-strong);
      cursor: pointer;
      user-select: none;
    }
    .spell-zones-hud-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 190px;
      overflow-y: auto;
    }
    .spell-zones-hud.is-collapsed .spell-zones-hud-list {
      display: none;
    }
    .spell-zone-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.34);
      border: 1px solid var(--border-subtle);
      font-size: 11px;
    }
    .spell-zone-row-info {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1;
      gap: 1px;
    }
    .spell-zone-row-title {
      display: flex;
      align-items: center;
      gap: 4px;
      color: var(--text-strong);
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .spell-zone-row-meta {
      font-size: 9.5px;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .spell-zone-dt-tag {
      font-size: 9px;
      font-weight: 800;
      padding: 1px 4px;
      border-radius: 5px;
      background: rgba(245, 158, 11, 0.22);
      color: #fbbf24;
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(st);
}

let zonesHudCollapsed = false;

export function renderSpellZonesHud() {
  ensureSpellZonesHudStyles();
  const scene = getActiveScene();
  const isGM = state.role === 'gm';
  const zones = (Array.isArray(scene?.spellZones) ? scene.spellZones : []).filter(
    (z) => isGM || !z.secret
  );

  let hud = document.getElementById('spell-zones-hud');
  if (!zones.length) {
    if (hud) hud.classList.add('hidden');
    return;
  }

  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'spell-zones-hud';
    hud.className = 'spell-zones-hud glass';
    hud.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(hud);
  }

  hud.classList.remove('hidden');
  hud.classList.toggle('is-collapsed', zonesHudCollapsed);
  hud.innerHTML =
    '<div class="spell-zones-hud-head" id="sz-hud-toggle">' +
      '<span>✦ Áreas Ativas (' + zones.length + ')</span>' +
      '<div style="display:flex;align-items:center;gap:4px;">' +
        (isGM && zones.length > 1
          ? '<button type="button" class="mini-btn" id="sz-hud-clear-all" title="Dissipar todas as áreas">' + getUiIcon('trash', 10) + '</button>'
          : '') +
        '<span>' + (zonesHudCollapsed ? '▸' : '▾') + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="spell-zones-hud-list" id="sz-hud-list"></div>';

  hud.querySelector('#sz-hud-toggle').onclick = (e) => {
    if (e.target.closest('button')) return;
    zonesHudCollapsed = !zonesHudCollapsed;
    renderSpellZonesHud();
  };

  const clearBtn = hud.querySelector('#sz-hud-clear-all');
  if (clearBtn) {
    clearBtn.onclick = (e) => {
      e.stopPropagation();
      clearSpellZones(scene.id);
      boundSpellsBoard?.requestRender();
      showToast('Todas as áreas mágicas do mapa foram dissipadas.');
    };
  }

  const listEl = hud.querySelector('#sz-hud-list');
  zones.forEach((z) => {
    const elem = SPELL_ELEMENT_THEMES[z.elementKey] || SPELL_ELEMENT_THEMES.arcano;
    const canDismiss = isGM || (state.activePlayerPinId && z.casterPinId === state.activePlayerPinId);
    const dtMult = Number(z.difficultMult) || 1;
    const row = document.createElement('div');
    row.className = 'spell-zone-row';
    row.style.borderLeft = '3px solid ' + elem.color;
    row.innerHTML =
      '<div class="spell-zone-row-info">' +
        '<div class="spell-zone-row-title">' +
          '<span>' + elem.icon + '</span>' +
          '<span class="sz-name"></span>' +
          (dtMult > 1 ? '<span class="spell-zone-dt-tag">' + dtMult + '×</span>' : '') +
        '</div>' +
        '<span class="spell-zone-row-meta"></span>' +
      '</div>' +
      (canDismiss
        ? '<button type="button" class="mini-btn sz-del-btn" title="Dissipar área">' + getUiIcon('close', 10) + '</button>'
        : '');

    row.querySelector('.sz-name').textContent = z.spellName || 'Área Mágica';
    const metaBits = [
      z.casterName || '',
      z.concentration ? 'Conc.' : '',
      z.duration && z.duration !== 'Instantânea' ? z.duration : ''
    ].filter(Boolean);
    row.querySelector('.spell-zone-row-meta').textContent = metaBits.join(' • ') || (z.spec?.shapeLabel || 'Persistente');

    const delBtn = row.querySelector('.sz-del-btn');
    if (delBtn) {
      delBtn.onclick = () => {
        removeSpellZone(scene.id, z.id);
        window.dispatchEvent(
          new CustomEvent('vtt:spell-zone-sync', {
            detail: { action: 'remove', sceneId: scene.id, zoneId: z.id }
          })
        );
        boundSpellsBoard?.requestRender();
        showToast('"' + (z.spellName || 'Área') + '" dissipada.');
      };
    }

    listEl.appendChild(row);
  });
}

export function hasActiveSpellAoeVisuals(scene) {
  if (activeAoeAim && (!scene || activeAoeAim.sceneId === scene.id)) return true;
  if (activeAoeBlasts.some((b) => !scene || b.sceneId === scene.id)) return true;
  if (scene && Array.isArray(scene.spellZones) && scene.spellZones.length > 0) return true;
  return false;
}

function traceSpellAreaPath(ctx, spec, geom, pxPerMeter) {
  ctx.beginPath();
  if (spec.shape === 'circle') {
    const r = spec.radius * pxPerMeter;
    ctx.arc(geom.x, geom.y, r, 0, Math.PI * 2);
  } else if (spec.shape === 'cone') {
    const len = spec.length * pxPerMeter;
    const halfAng = Math.atan(0.5);
    ctx.moveTo(geom.x, geom.y);
    ctx.arc(geom.x, geom.y, len, geom.angle - halfAng, geom.angle + halfAng);
    ctx.closePath();
  } else if (spec.shape === 'line') {
    const len = spec.length * pxPerMeter;
    const halfW = (spec.width * pxPerMeter) / 2;
    ctx.save();
    ctx.translate(geom.x, geom.y);
    ctx.rotate(geom.angle);
    if (spec.origin === 'point') {
      ctx.rect(-len / 2, -halfW, len, halfW * 2);
    } else {
      ctx.rect(0, -halfW, len, halfW * 2);
    }
    ctx.restore();
  } else if (spec.shape === 'cube') {
    const size = spec.size * pxPerMeter;
    const half = size / 2;
    ctx.save();
    ctx.translate(geom.x, geom.y);
    ctx.rotate(geom.angle);
    if (spec.origin === 'self-edge') {
      ctx.rect(0, -half, size, size);
    } else {
      ctx.rect(-half, -half, size, size);
    }
    ctx.restore();
  }
}

function getAreaVisualCenterAndSpan(spec, geom, pxPerMeter) {
  if (spec.shape === 'circle') {
    const r = spec.radius * pxPerMeter;
    return { cx: geom.x, cy: geom.y, span: r };
  }
  if (spec.shape === 'cone') {
    const len = spec.length * pxPerMeter;
    return {
      cx: geom.x + Math.cos(geom.angle) * (len * 0.55),
      cy: geom.y + Math.sin(geom.angle) * (len * 0.55),
      span: len * 0.65
    };
  }
  if (spec.shape === 'line') {
    const len = spec.length * pxPerMeter;
    const offset = spec.origin === 'point' ? 0 : len / 2;
    return {
      cx: geom.x + Math.cos(geom.angle) * offset,
      cy: geom.y + Math.sin(geom.angle) * offset,
      span: len / 2
    };
  }
  const size = (spec.size || 4.5) * pxPerMeter;
  const offset = spec.origin === 'self-edge' ? size / 2 : 0;
  return {
    cx: geom.x + Math.cos(geom.angle) * offset,
    cy: geom.y + Math.sin(geom.angle) * offset,
    span: size * 0.72
  };
}

function hashSeed(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Desenha o interior temático recortado na geometria exata da magia (Fogo, Gelo, Raio, Teia, Vinhas, Névoa, etc.).
 */
function drawElementalZoneInterior(ctx, { spec, geom, elem, visualKind, pxPerMeter, invZ, t, intensity = 1, burstProg = null }) {
  const { cx, cy, span } = getAreaVisualCenterAndSpan(spec, geom, pxPerMeter);
  const safeSpan = Math.max(24, span);

  ctx.save();
  traceSpellAreaPath(ctx, spec, geom, pxPerMeter);
  ctx.clip();

  // Gradiente base suave de fundo
  const grad = ctx.createRadialGradient(cx, cy, safeSpan * 0.08, cx, cy, safeSpan * 1.1);
  if (visualKind === 'darkness') {
    grad.addColorStop(0, 'rgba(6, 7, 16, 0.88)');
    grad.addColorStop(0.75, 'rgba(18, 12, 34, 0.78)');
    grad.addColorStop(1, 'rgba(46, 16, 101, 0.52)');
  } else if (visualKind === 'fog') {
    grad.addColorStop(0, elem.key === 'veneno' ? 'rgba(34, 197, 94, 0.34)' : elem.key === 'fogo' ? 'rgba(234, 88, 12, 0.34)' : 'rgba(203, 213, 225, 0.38)');
    grad.addColorStop(1, elem.key === 'veneno' ? 'rgba(21, 128, 61, 0.16)' : 'rgba(148, 163, 184, 0.18)');
  } else if (visualKind === 'grease') {
    grad.addColorStop(0, 'rgba(30, 41, 59, 0.56)');
    grad.addColorStop(0.7, 'rgba(51, 65, 85, 0.42)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.28)');
  } else {
    grad.addColorStop(0, elem.fill);
    grad.addColorStop(0.75, elem.fill);
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.06)');
  }
  ctx.fillStyle = grad;
  ctx.globalAlpha = intensity;
  ctx.fillRect(cx - safeSpan * 1.6, cy - safeSpan * 1.6, safeSpan * 3.2, safeSpan * 3.2);

  // Textura e partículas por tema visual
  if (visualKind === 'web') {
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.62)';
    ctx.lineWidth = Math.max(0.9, 1.2 * invZ);
    const spokes = 10;
    for (let i = 0; i < spokes; i++) {
      const ang = (i / spokes) * Math.PI * 2 + 0.18;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * safeSpan * 1.2, cy + Math.sin(ang) * safeSpan * 1.2);
      ctx.stroke();
    }
    const rings = 5;
    for (let rIdx = 1; rIdx <= rings; rIdx++) {
      const rr = (rIdx / rings) * safeSpan * 0.96;
      ctx.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const ang = (i / spokes) * Math.PI * 2 + 0.18;
        const wobble = 1 + 0.04 * Math.sin(t * 1.5 + i + rIdx);
        const px = cx + Math.cos(ang) * rr * wobble;
        const py = cy + Math.sin(ang) * rr * wobble;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  } else if (visualKind === 'vines') {
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.68)';
    ctx.lineWidth = Math.max(1.3, 1.8 * invZ);
    const count = 10;
    for (let i = 0; i < count; i++) {
      const a0 = hashSeed(i + 3) * Math.PI * 2;
      const r0 = safeSpan * (0.15 + hashSeed(i + 19) * 0.75);
      const sx = cx + Math.cos(a0) * r0;
      const sy = cy + Math.sin(a0) * r0;
      const a1 = a0 + (hashSeed(i + 41) - 0.5) * 2.2;
      const ex = cx + Math.cos(a1) * safeSpan * 0.9;
      const ey = cy + Math.sin(a1) * safeSpan * 0.9;
      const mx = (sx + ex) / 2 + Math.sin(t * 1.6 + i) * (8 * invZ);
      const my = (sy + ey) / 2 + Math.cos(t * 1.4 + i) * (8 * invZ);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();

      // Espinhos triangulares
      ctx.fillStyle = 'rgba(134, 239, 172, 0.8)';
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(1.8, 2.5 * invZ), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (visualKind === 'grease') {
    for (let i = 0; i < 7; i++) {
      const ang = hashSeed(i + 7) * Math.PI * 2;
      const dist = hashSeed(i + 23) * safeSpan * 0.65;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const rx = safeSpan * (0.16 + hashSeed(i + 31) * 0.14);
      const ry = rx * 0.62;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.36)';
      ctx.fill();
    }
  } else if (visualKind === 'fog' || visualKind === 'darkness') {
    const puffs = 11;
    for (let i = 0; i < puffs; i++) {
      const baseA = (i / puffs) * Math.PI * 2 + t * (0.14 + (i % 3) * 0.05) * (i % 2 === 0 ? 1 : -1);
      const dist = safeSpan * (0.2 + hashSeed(i + 11) * 0.58);
      const px = cx + Math.cos(baseA) * dist;
      const py = cy + Math.sin(baseA) * dist;
      const pr = safeSpan * (0.24 + hashSeed(i + 53) * 0.2);
      const pg = ctx.createRadialGradient(px, py, pr * 0.1, px, py, pr);
      if (visualKind === 'darkness') {
        pg.addColorStop(0, 'rgba(3, 4, 10, 0.78)');
        pg.addColorStop(1, 'rgba(3, 4, 10, 0)');
      } else if (elem.key === 'veneno') {
        pg.addColorStop(0, 'rgba(74, 222, 128, 0.35)');
        pg.addColorStop(1, 'rgba(34, 197, 94, 0)');
      } else if (elem.key === 'fogo') {
        pg.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
        pg.addColorStop(1, 'rgba(234, 88, 12, 0)');
      } else {
        pg.addColorStop(0, 'rgba(226, 232, 240, 0.36)');
        pg.addColorStop(1, 'rgba(148, 163, 184, 0)');
      }
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (visualKind === 'fogo') {
    // Brasas e núcleo incandescente
    const embers = burstProg !== null ? 24 : 14;
    for (let i = 0; i < embers; i++) {
      const phase = (t * 0.85 + hashSeed(i + 5)) % 1;
      const ang = hashSeed(i + 17) * Math.PI * 2 + Math.sin(t * 2 + i) * 0.25;
      const dist = (burstProg !== null ? burstProg * 1.05 : phase) * safeSpan * 0.95;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist - phase * (10 * invZ);
      const r = Math.max(1.8, (3.8 - phase * 2.2) * invZ);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(254, 240, 138, 0.92)' : 'rgba(251, 146, 60, 0.86)';
      ctx.fill();
    }
  } else if (visualKind === 'frio') {
    // Cristais hexagonais de gelo
    const shards = 12;
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.lineWidth = Math.max(0.9, 1.2 * invZ);
    for (let i = 0; i < shards; i++) {
      const ang = hashSeed(i + 9) * Math.PI * 2 + t * 0.12;
      const dist = safeSpan * (0.18 + hashSeed(i + 29) * 0.72);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const sz = Math.max(3.5, 5.5 * invZ);
      for (let k = 0; k < 3; k++) {
        const ka = (k * Math.PI) / 3 + t * 0.4 + i;
        ctx.beginPath();
        ctx.moveTo(px - Math.cos(ka) * sz, py - Math.sin(ka) * sz);
        ctx.lineTo(px + Math.cos(ka) * sz, py + Math.sin(ka) * sz);
        ctx.stroke();
      }
    }
  } else if (visualKind === 'eletrico') {
    // Arcos elétricos em zigue-zague
    const step = Math.floor(t * 14);
    const bolts = 4;
    for (let b = 0; b < bolts; b++) {
      const a1 = hashSeed(step * 7 + b * 13) * Math.PI * 2;
      const a2 = a1 + Math.PI * (0.7 + hashSeed(step * 3 + b) * 0.6);
      const x1 = cx + Math.cos(a1) * safeSpan * 0.85;
      const y1 = cy + Math.sin(a1) * safeSpan * 0.85;
      const x2 = cx + Math.cos(a2) * safeSpan * 0.85;
      const y2 = cy + Math.sin(a2) * safeSpan * 0.85;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      const segs = 5;
      for (let s = 1; s < segs; s++) {
        const frac = s / segs;
        const jx = (hashSeed(step * 19 + b * 31 + s) - 0.5) * safeSpan * 0.34;
        const jy = (hashSeed(step * 23 + b * 37 + s) - 0.5) * safeSpan * 0.34;
        ctx.lineTo(x1 + (x2 - x1) * frac + jx, y1 + (y2 - y1) * frac + jy);
      }
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.92)';
      ctx.lineWidth = Math.max(1.2, 1.8 * invZ);
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10 * invZ;
      ctx.stroke();
    }
  } else if (visualKind === 'acido' || visualKind === 'veneno') {
    // Bolhas borbulhando
    for (let i = 0; i < 12; i++) {
      const phase = (t * 0.7 + hashSeed(i + 15)) % 1;
      const ang = hashSeed(i + 47) * Math.PI * 2;
      const dist = safeSpan * (0.12 + hashSeed(i + 61) * 0.75);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const r = Math.max(2, (2 + phase * 6.5) * invZ);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.strokeStyle = elem.glow;
      ctx.globalAlpha = intensity * (1 - phase);
      ctx.lineWidth = Math.max(1, 1.4 * invZ);
      ctx.stroke();
    }
  } else if (visualKind === 'radiante') {
    // Raios solares girando
    const rays = 8;
    ctx.strokeStyle = 'rgba(254, 249, 195, 0.42)';
    ctx.lineWidth = Math.max(2, 4 * invZ);
    for (let i = 0; i < rays; i++) {
      const ang = (i / rays) * Math.PI * 2 + t * 0.35;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * safeSpan * 1.15, cy + Math.sin(ang) * safeSpan * 1.15);
      ctx.stroke();
    }
  } else if (visualKind === 'trovejante' || visualKind === 'psiquico' || visualKind === 'ring') {
    // Ondas concêntricas pulsando
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.7 + k / 3) % 1;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, p * safeSpan), 0, Math.PI * 2);
      ctx.strokeStyle = elem.glow;
      ctx.globalAlpha = intensity * (1 - p) * 0.75;
      ctx.lineWidth = Math.max(1.2, 2 * invZ);
      ctx.stroke();
    }
  } else if (visualKind === 'cura') {
    // Sinais + subindo suavemente
    ctx.strokeStyle = 'rgba(167, 243, 208, 0.88)';
    ctx.lineWidth = Math.max(1.2, 1.8 * invZ);
    for (let i = 0; i < 10; i++) {
      const phase = (t * 0.55 + hashSeed(i + 21)) % 1;
      const ang = hashSeed(i + 71) * Math.PI * 2;
      const dist = safeSpan * (0.15 + hashSeed(i + 83) * 0.72);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist - phase * (12 * invZ);
      const s = Math.max(3, 4.5 * invZ);
      ctx.globalAlpha = intensity * (1 - phase);
      ctx.beginPath();
      ctx.moveTo(px - s, py);
      ctx.lineTo(px + s, py);
      ctx.moveTo(px, py - s);
      ctx.lineTo(px, py + s);
      ctx.stroke();
    }
  } else if (visualKind === 'blades' || visualKind === 'tentacles') {
    const count = 10;
    ctx.strokeStyle = visualKind === 'blades' ? 'rgba(226, 232, 240, 0.82)' : 'rgba(192, 132, 252, 0.75)';
    ctx.lineWidth = Math.max(1.3, 2 * invZ);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + t * (visualKind === 'blades' ? 3.2 : 0.9);
      const d = safeSpan * (0.25 + (i % 3) * 0.22);
      const px = cx + Math.cos(a) * d;
      const py = cy + Math.sin(a) * d;
      const len = Math.max(6, 10 * invZ);
      ctx.beginPath();
      ctx.moveTo(px - Math.cos(a) * len, py - Math.sin(a) * len);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    }
  } else {
    // Necrótico / Energia / Arcano: círculo rúnico giratório + partículas
    ctx.strokeStyle = elem.glow;
    ctx.globalAlpha = intensity * 0.45;
    ctx.lineWidth = Math.max(1, 1.4 * invZ);
    ctx.setLineDash([6 * invZ, 6 * invZ]);
    ctx.beginPath();
    ctx.arc(cx, cy, safeSpan * 0.72, t * 0.35, t * 0.35 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 10; i++) {
      const phase = (t * 0.6 + hashSeed(i + 13)) % 1;
      const ang = hashSeed(i + 37) * Math.PI * 2 + t * 0.2;
      const dist = safeSpan * (0.2 + hashSeed(i + 67) * 0.7);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, Math.max(1.6, 2.8 * invZ), 0, Math.PI * 2);
      ctx.fillStyle = elem.glow;
      ctx.globalAlpha = intensity * (1 - phase);
      ctx.fill();
    }
  }

  ctx.restore();
}

export function drawSpellAreaOverlay(ctx, board, scene, nowMs = performance.now()) {
  if (!ctx || !scene || !board) return;
  const { cell, pxPerMeter } = getAoePxPerMeter(scene);
  const invZ = 1 / Math.max(0.25, board.camera?.zoom || 1);
  const t = nowMs / 1000;

  // 0. Zonas Persistentes ativas no mapa (Teia, Névoa, Muralha, Espírito Guardião, etc.)
  const zones = Array.isArray(scene.spellZones) ? scene.spellZones : [];
  for (const z of zones) {
    if (z.secret && state.role !== 'gm') continue;
    if (!z.spec || !z.geom) continue;
    const liveGeom = resolveLiveZoneGeom(scene, z);
    const elem = SPELL_ELEMENT_THEMES[z.elementKey] || SPELL_ELEMENT_THEMES.arcano;
    const visualKind = z.visualKind || getZoneVisualKind(z.spellId, elem.key);

    drawElementalZoneInterior(ctx, {
      spec: z.spec,
      geom: liveGeom,
      elem,
      visualKind,
      pxPerMeter,
      invZ,
      t,
      intensity: 0.92
    });

    ctx.save();
    traceSpellAreaPath(ctx, z.spec, liveGeom, pxPerMeter);
    ctx.strokeStyle = elem.color;
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = Math.max(1.4, 2 * invZ);
    ctx.setLineDash([7 * invZ, 5 * invZ]);
    ctx.lineDashOffset = -t * 14 * invZ;
    ctx.stroke();
    ctx.restore();

    // Etiqueta discreta no centro da zona (nome + selo 2×/4× se for Terreno Difícil)
    const { cx, cy } = getAreaVisualCenterAndSpan(z.spec, liveGeom, pxPerMeter);
    const labelTxt = (z.spellName || 'Área') + (z.difficultMult > 1 ? ' (' + z.difficultMult + '×)' : '');
    const fs = Math.max(8.5, 10.5 * invZ);
    ctx.save();
    ctx.font = '700 ' + fs + 'px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(labelTxt).width + 12 * invZ;
    const th = fs + 6 * invZ;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(cx - tw / 2, cy - th / 2, tw, th, th / 2);
    } else {
      ctx.rect(cx - tw / 2, cy - th / 2, tw, th);
    }
    ctx.fillStyle = 'rgba(11, 15, 24, 0.82)';
    ctx.fill();
    ctx.strokeStyle = elem.color;
    ctx.lineWidth = Math.max(0.9, 1.1 * invZ);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelTxt, cx, cy + 0.5 * invZ);
    ctx.restore();
  }

  // 1. Explosões / Pulsos de magias recém-lançadas
  for (let i = activeAoeBlasts.length - 1; i >= 0; i--) {
    const b = activeAoeBlasts[i];
    const elapsed = nowMs - b.startedAt;
    if (elapsed >= b.duration) {
      activeAoeBlasts.splice(i, 1);
      continue;
    }
    if (b.sceneId !== scene.id) continue;

    const prog = elapsed / b.duration;
    const fade = 1 - prog;
    const elem = b.element || SPELL_ELEMENT_THEMES.arcano;
    const visualKind = getZoneVisualKind(b.spellId, elem.key);

    drawElementalZoneInterior(ctx, {
      spec: b.spec,
      geom: b.geom,
      elem,
      visualKind,
      pxPerMeter,
      invZ,
      t,
      intensity: Math.min(1, fade * 1.3),
      burstProg: prog
    });

    ctx.save();
    ctx.globalAlpha = Math.min(1, fade * 1.35);
    traceSpellAreaPath(ctx, b.spec, b.geom, pxPerMeter);
    ctx.lineWidth = Math.max(2, (5.2 - prog * 3) * invZ);
    ctx.strokeStyle = elem.color;
    ctx.shadowColor = elem.glow;
    ctx.shadowBlur = 22 * invZ;
    ctx.stroke();

    if (b.spec.shape === 'circle') {
      const r1 = b.spec.radius * pxPerMeter * (0.25 + prog * 0.85);
      ctx.beginPath();
      ctx.arc(b.geom.x, b.geom.y, r1, 0, Math.PI * 2);
      ctx.strokeStyle = elem.glow;
      ctx.lineWidth = Math.max(1.5, 3 * invZ);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Mira interativa ativa antes de lançar
  if (!activeAoeAim || activeAoeAim.sceneId !== scene.id) return;

  const spec = activeAoeAim.spec;
  const geom = activeAoeAim.geom;
  const elem = spec.element || SPELL_ELEMENT_THEMES.arcano;
  const visualKind = getZoneVisualKind(activeAoeAim.spell?.id, elem.key);
  const caster = activeAoeAim.pin?.id
    ? (scene.pins || []).find((p) => p.id === activeAoeAim.pin.id) || activeAoeAim.pin
    : null;

  if (caster && (spec.origin === 'self' || spec.origin === 'self-edge')) {
    geom.x = caster.x;
    geom.y = caster.y;
  }

  // 2A. Limite de alcance ao redor do conjurador
  if (caster && spec.origin === 'point' && spec.rangeMeters > 0) {
    const rangePx = spec.rangeMeters * pxPerMeter;
    ctx.save();
    ctx.beginPath();
    ctx.arc(caster.x, caster.y, rangePx, 0, Math.PI * 2);
    ctx.setLineDash([8 * invZ, 6 * invZ]);
    ctx.strokeStyle = elem.color;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = Math.max(1.1, 1.5 * invZ);
    ctx.stroke();
    ctx.restore();
  }

  // 2B. Prévia temática da área
  drawElementalZoneInterior(ctx, {
    spec,
    geom,
    elem,
    visualKind,
    pxPerMeter,
    invZ,
    t,
    intensity: 0.9
  });

  ctx.save();
  traceSpellAreaPath(ctx, spec, geom, pxPerMeter);
  ctx.globalAlpha = 0.96;
  ctx.strokeStyle = elem.color;
  ctx.lineWidth = Math.max(1.8, 2.5 * invZ);
  ctx.setLineDash([8 * invZ, 5 * invZ]);
  ctx.lineDashOffset = -t * 28 * invZ;
  ctx.shadowColor = elem.glow;
  ctx.shadowBlur = 14 * invZ;
  ctx.stroke();
  ctx.restore();

  // Ponto central / origem da área
  ctx.save();
  ctx.beginPath();
  ctx.arc(geom.x, geom.y, Math.max(4, 5.2 * invZ), 0, Math.PI * 2);
  ctx.fillStyle = elem.glow;
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, 1.6 * invZ);
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();
  ctx.restore();

  // 2C. Anéis pulsantes destacando cada token visível dentro da área
  const hits = findTokensInSpellArea(scene, spec, geom, caster?.id || null, state.role);
  for (const hp of hits) {
    const baseCells = AOE_TOKEN_BASE_CELLS[hp.sizeKey] || 1.0;
    const rr = cell * baseCells * 0.56 * (1 + 0.06 * Math.sin(t * 7));
    ctx.save();
    ctx.beginPath();
    ctx.arc(hp.x, hp.y, rr, 0, Math.PI * 2);
    ctx.strokeStyle = elem.glow;
    ctx.lineWidth = Math.max(2, 2.8 * invZ);
    ctx.shadowColor = elem.color;
    ctx.shadowBlur = 10 * invZ;
    ctx.stroke();
    ctx.restore();
  }
}

export function castSpellFromData(spell, {
  pin = null,
  sceneId = null,
  castLevel = null,
  advMode = 'normal',
  secret = false,
    board = null,
  spendSlot = true,
  onSlotSpent = null,
  skipAreaAim = false,
  aoeData = null
} = {}) {
  if (!spell) return false;
  const stats = getCasterSpellStats(pin);
  const speaker = pin?.name || (state.role === 'gm' ? 'Mestre' : 'Conjurador');
  const color = pin?.color || '#a855f7';
  const baseLvl = Number(spell.level) || 0;
  let usedLvl = baseLvl === 0 ? 0 : Math.max(baseLvl, Math.min(9, Number(castLevel) || baseLvl));

  const activeScene = getActiveScene();
  const liveBoard = board || boundSpellsBoard;

  // Se for magia de área e ainda não montou a área no mapa, entra no modo de mira antes de gastar espaço
  if (!skipAreaAim && !aoeData && liveBoard && activeScene) {
    const areaSpec = getSpellAreaSpec(spell, usedLvl);
    if (areaSpec) {
      if (spendSlot && pin && usedLvl > 0 && isPinSpellcaster(pin)) {
        const slotCheck = getPinCircleSlotStatus(pin, usedLvl);
        if (slotCheck.tracked && (slotCheck.max <= 0 || slotCheck.remaining <= 0)) {
          showToast(
            slotCheck.max <= 0
              ? 'O ' + usedLvl + 'º círculo ainda não está liberado.'
              : 'Sem espaços disponíveis no ' + usedLvl + 'º círculo!',
            'error'
          );
          return false;
        }
      }
      return startSpellAreaTargeting({
        spell,
        areaSpec,
        pin,
        sceneId: sceneId || activeScene.id,
        board: liveBoard,
        castLevel: usedLvl,
        advMode,
        secret,
        spendSlot,
        onSlotSpent
      });
    }
  }

  let slotRes = { ok: true, spent: false };
  if (spendSlot && pin && usedLvl > 0 && isPinSpellcaster(pin)) {
    slotRes = spendPinSpellSlot(pin, usedLvl, sceneId);
    if (!slotRes.ok) {
      showToast(slotRes.reason, 'error');
      return false;
    }
    if (slotRes.effectiveCircle && slotRes.effectiveCircle > usedLvl) {
      usedLvl = slotRes.effectiveCircle;
    }
    if (slotRes.spent) {
      onSlotSpent?.(slotRes);
    }
  }

  const lvlTag = usedLvl === 0 ? 'Truque' : usedLvl + 'º Círculo';
  const upcastTag = baseLvl > 0 && usedLvl > baseLvl ? ' (↑' + usedLvl + 'º)' : '';
  const spellTitle = spell.name + upcastTag;
  const slotToastSuffix = slotRes.spent
    ? ' • ' + slotRes.effectiveCircle + 'º: ' + slotRes.used + '/' + slotRes.max + ' usado' + (slotRes.used === 1 ? '' : 's')
    : '';

  const { formula, extraNote } = computeScaledSpellFormula(spell, usedLvl, stats);
  const targetInfo = getCombatTarget();
  const aimedPin =
    targetInfo && activeScene && targetInfo.sceneId === activeScene.id && targetInfo.pin
      ? targetInfo.pin
      : null;
  const targetSceneId = aimedPin ? targetInfo.sceneId : (sceneId || activeScene?.id || null);

  const saveNote = spell.save ? 'CD ' + stats.saveDc + ' ' + spell.save : '';
  const descMeta = [
    lvlTag,
    spell.school,
    saveNote,
    extraNote,
    spell.range,
    spell.duration
  ].filter(Boolean).join(' • ');

  // Se a magia emite luz (Luz, Luz do Dia, Chama Contínua, Fogo das Fadas, etc.), acende no motor de iluminação
  const lightTargetPin = aimedPin || pin;
  if (lightTargetPin && targetSceneId && getSpellLightConfig(spell)) {
    applySpellLightIfNeeded(spell, lightTargetPin, targetSceneId);
  }

  // 0. MAGIA EM ÁREA CONFIRMADA ("Lançar Magia") — afeta todos os tokens na área + pulso visual online
  if (aoeData && aoeData.spec && aoeData.geom) {
    const elem = aoeData.spec.element || getSpellElementTheme(spell);
    const fxPayload = {
      sceneId: targetSceneId || activeScene?.id,
      spellId: spell.id,
      spellName: spellTitle,
      casterPinId: pin?.id || null,
      elementKey: elem.key,
      spec: {
        shape: aoeData.spec.shape,
        radius: aoeData.spec.radius,
        length: aoeData.spec.length,
        width: aoeData.spec.width,
        size: aoeData.spec.size,
        origin: aoeData.spec.origin,
        excludeCaster: Boolean(aoeData.spec.excludeCaster),
        shapeLabel: aoeData.spec.shapeLabel
      },
      geom: aoeData.geom
    };

    triggerRemoteSpellAoeFx(fxPayload);

    // Se a magia tem duração ou cria Terreno Difícil, fixa a Zona Persistente no mapa
    if (isPersistentAreaSpell(spell) && fxPayload.sceneId) {
      const dtInfo = getSpellDifficultTerrainInfo(spell);
      const isConc = Boolean(spell.concentration);
      if (isConc && pin?.id) {
        const dropped = removeConcentrationZonesForCaster(fxPayload.sceneId, pin.id);
        if (dropped.length > 0) {
          showToast('Concentração encerrada em: ' + dropped.map((d) => d.spellName).join(', '));
        }
      }
      const zoneEntry = addSpellZone(fxPayload.sceneId, {
        id: 'sz_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        spellId: spell.id,
        spellName: spellTitle,
        casterPinId: pin?.id || null,
        casterName: speaker,
        elementKey: elem.key,
        visualKind: getZoneVisualKind(spell.id, elem.key),
        duration: spell.duration || '',
        concentration: isConc,
        difficultMult: dtInfo ? dtInfo.mult : 1,
        difficultLabel: dtInfo ? dtInfo.label : '',
        difficultOnlyEnemies: Boolean(dtInfo?.onlyEnemies),
        spikeHazard: Boolean(dtInfo?.spikeHazard),
        secret: Boolean(secret && state.role === 'gm'),
        spec: fxPayload.spec,
        geom: fxPayload.geom
      });
      if (zoneEntry) {
        window.dispatchEvent(
          new CustomEvent('vtt:spell-zone-sync', {
            detail: {
              action: 'add',
              sceneId: fxPayload.sceneId,
              zone: zoneEntry,
              replaceConcentrationFor: isConc ? (pin?.id || null) : null
            }
          })
        );
      }
      renderSpellZonesHud();
      liveBoard?.requestRender();
    }

    const aoeTargets = Array.isArray(aoeData.targets) ? aoeData.targets : [];
    const isHeal = spell.action === 'heal';
    const isSave = spell.action === 'save' && Boolean(spell.save);
    const isTemp = TEMP_HP_AUTO_SPELLS.has(spell.id) || /pv\s*temp/i.test(spell.damageType || '');
    const isAutoDmg = spell.action === 'auto' && !isTemp && !NON_DAMAGE_AUTO_SPELLS.has(spell.id);
    const aoeMode = isSave ? 'save' : isHeal ? 'heal' : isAutoDmg ? 'auto_damage' : 'util';
    const saveEffect = isSave ? getSpellSaveDamageRule(spell) : 'none';
    const headBits = [aoeData.spec.shapeLabel, saveNote, spell.damageType, extraNote].filter(Boolean).join(' • ');

    const entry = castAreaSpellToChat({
      speaker,
      color: elem.color || color,
      casterPinId: pin?.id || null,
      label: spellTitle + (headBits ? ' (' + headBits + ')' : ''),
      spellName: spellTitle,
      mode: aoeMode,
      formula,
      damageType: spell.damageType || elem.label,
      saveAbility: spell.save || '',
      saveDc: stats.saveDc,
      saveEffect,
      isTempHp: isTemp,
      isMaxHpBoost: /pv\s*m[áa]x/i.test(spell.damageType || ''),
      description: spell.summary || '',
      metaText: descMeta,
      targets: aoeTargets,
      targetSceneId: targetSceneId || activeScene?.id,
      aoeMeta: {
        shapeLabel: aoeData.spec.shapeLabel,
        elementLabel: elem.label,
        elementIcon: elem.icon,
        elementColor: elem.color
      },
      secret
    });

    window.dispatchEvent(
      new CustomEvent('vtt:spell-aoe-cast', {
        detail: {
          ...fxPayload,
          entryId: entry?.id || null,
          damageTotal: entry?.total || 0,
          damageType: spell.damageType || elem.label,
          saveAbility: spell.save || '',
          saveDc: stats.saveDc,
          secret: Boolean(secret && state.role === 'gm')
        }
      })
    );

    showToast(
      spellTitle +
        ' lançada (' +
        aoeData.spec.shapeLabel +
        ' • ' +
        (aoeTargets.length === 0
          ? 'nenhum alvo visível'
          : aoeTargets.length + (aoeTargets.length === 1 ? ' alvo' : ' alvos')) +
        ')!' +
        slotToastSuffix
    );
    return true;
  }

  // 1. ATAQUE MÁGICO (atk) — integrado à Mira, CA, Crítico 2×, Dano Manual e Save secundário
  if (spell.action === 'atk') {
    const dicePart = advMode === 'adv' ? '2d20kh1' : advMode === 'dis' ? '2d20kl1' : '1d20';
    const atkFormula = dicePart + (stats.attackBonus !== 0 ? fmtSigned(stats.attackBonus) : '');
    const modeTag = advMode === 'adv' ? ' • Vantagem' : advMode === 'dis' ? ' • Desvantagem' : '';
    const dmgSuffix = [spell.damageType, saveNote, extraNote].filter(Boolean).join(' • ');

    rollMacroToChat(
      speaker,
      {
        name: spellTitle + modeTag + (dmgSuffix ? ' [' + dmgSuffix + ']' : ''),
        formula: atkFormula,
        damage: formula || ''
      },
      {
        color,
        secret,
        attackerPinId: pin?.id || null,
        damageType: spell.damageType || '',
        description: spell.summary || '',
        metaText: descMeta,
        saveChallenge: spell.save
          ? { abilityShort: spell.save, dc: stats.saveDc, spellName: spellTitle }
          : null
      }
    );
    showToast('Conjurou ' + spellTitle + '!' + slotToastSuffix);
    return true;
  }

  // 2. TESTE DE RESISTÊNCIA (save) — envia botão de teste para o alvo mirado (Jogador ou Mestre)
  if (spell.action === 'save') {
    const saveEffect = getSpellSaveDamageRule(spell);
    const saveTarget = aimedPin && (!pin || aimedPin.id !== pin.id) ? aimedPin : aimedPin;
    const headInfo = [saveNote, spell.damageType, extraNote].filter(Boolean).join(' • ');

    castTargetedSpellToChat({
      speaker,
      color,
      casterPinId: pin?.id || null,
      label: spellTitle + (headInfo ? ' (' + headInfo + ')' : ''),
      spellName: spellTitle,
      mode: saveTarget && spell.save ? 'save' : 'util',
      formula,
      damageType: spell.damageType || '',
      saveAbility: spell.save || '',
      saveDc: stats.saveDc,
      saveEffect,
      description: spell.summary || '',
      metaText: descMeta,
      targetPin: saveTarget,
      targetSceneId,
      secret
    });
    showToast(
      spellTitle +
        (saveTarget ? ' → Teste ' + spell.save + ' enviado para ' + saveTarget.name : (saveNote ? ' — ' + saveNote : '')) +
        slotToastSuffix
    );
    return true;
  }

  // 3. CURA / VIDA (heal) — cura direto no alvo mirado (outro jogador, aliado ou em si mesmo)
  if (spell.action === 'heal') {
    const isMaxHpBoost = /pv\s*m[áa]x/i.test(spell.damageType || '');
    const healTarget = aimedPin || (spell.range === 'Pessoal' ? pin : null);
    const healLabel =
      spellTitle +
      ' — ' +
      (spell.damageType || 'Cura') +
      (extraNote ? ' (' + extraNote + ')' : '') +
      (healTarget ? ' → ' + healTarget.name : '');

    castTargetedSpellToChat({
      speaker,
      color,
      casterPinId: pin?.id || null,
      label: healLabel,
      spellName: spellTitle,
      mode: healTarget ? 'heal' : 'util',
      formula,
      damageType: spell.damageType || 'Cura',
      isMaxHpBoost,
      description: spell.summary || '',
      metaText: descMeta,
      targetPin: healTarget,
      targetSceneId,
      secret
    });
    showToast(
      'Conjurou ' +
        spellTitle +
        (healTarget ? ' em ' + healTarget.name : ' (mire um aliado para aplicar direto na vida)') +
        '!' +
        slotToastSuffix
    );
    return true;
  }

  // 4. DANO AUTOMÁTICO / PV TEMPORÁRIOS / ROLAGEM ESPECIAL (auto)
  if (spell.action === 'auto') {
    const isTemp = TEMP_HP_AUTO_SPELLS.has(spell.id) || /pv\s*temp/i.test(spell.damageType || '');
    const isAutoDmg = !isTemp && !NON_DAMAGE_AUTO_SPELLS.has(spell.id);
    const autoTarget = isTemp ? (aimedPin || pin) : (isAutoDmg ? aimedPin : null);

    const autoLabel =
      spellTitle +
      ' (' +
      [spell.damageType || 'Efeito', extraNote].filter(Boolean).join(' • ') +
      ')';

    castTargetedSpellToChat({
      speaker,
      color,
      casterPinId: pin?.id || null,
      label: autoLabel,
      spellName: spellTitle,
      mode: isTemp && autoTarget ? 'heal' : isAutoDmg && autoTarget ? 'auto_damage' : 'util',
      formula,
      damageType: spell.damageType || '',
      isTempHp: isTemp,
      description: spell.summary || '',
      metaText: descMeta,
      targetPin: autoTarget,
      targetSceneId,
      secret
    });
    showToast('Conjurou ' + spellTitle + '!' + slotToastSuffix);
    return true;
  }

  // 5. UTILIDADE / BUFF / CONTROLE (util)
  const isFullHealUtil = spell.id === 'palavra-de-poder-curar' && aimedPin;
  castTargetedSpellToChat({
    speaker,
    color,
    casterPinId: pin?.id || null,
    label: spellTitle + (aimedPin ? ' → ' + aimedPin.name : ''),
    spellName: spellTitle,
    mode: isFullHealUtil ? 'heal' : 'util',
    formula: isFullHealUtil ? String(Math.max(1, Number(aimedPin.maxHp) || 1)) : '',
    damageType: isFullHealUtil ? 'Cura Total' : '',
    description: spell.summary || '',
    metaText: descMeta,
    targetPin: aimedPin,
    targetSceneId,
    secret
  });
  showToast('Conjurou ' + spellTitle + '!' + slotToastSuffix);
  return true;
}

function addSpellToPinGrimoire(pin, sceneId, spellId) {
  if (!pin || !spellId) return false;
  if (!Array.isArray(pin.spells)) pin.spells = [];
  if (pin.spells.includes(spellId)) {
    showToast('"' + (getSpellById(spellId)?.name || 'Magia') + '" já está no grimório de ' + pin.name + '.');
    return false;
  }
  pin.spells.push(spellId);
  if (sceneId) {
    updatePin(sceneId, pin.id, { spells: [...pin.spells] });
  }
  window.dispatchEvent(new CustomEvent('vtt:spells-updated', { detail: { sceneId, pinId: pin.id } }));
  showToast('"' + (getSpellById(spellId)?.name || 'Magia') + '" adicionada ao grimório de ' + pin.name + '!');
  return true;
}

// ========================================================
// SIDEBAR ESQUERDA DO MESTRE
// ========================================================
export function bindSpellsSidebar(board) {
  boundSpellsBoard = board;
    if (!window.__vttSpellAoeNetBound) {
    window.__vttSpellAoeNetBound = true;
    window.addEventListener('vtt:remote-spell-aoe-fx', (ev) => {
      triggerRemoteSpellAoeFx(ev.detail);
    });
    window.addEventListener('vtt:remote-sync', () => renderSpellZonesHud());
    subscribe((_st, reason) => {
      if (reason === 'spellZones' || reason === 'activeScene' || reason === 'hydrate' || reason === 'role') {
        renderSpellZonesHud();
      }
    });
  }
  renderSpellZonesHud();
  const sec = document.getElementById('sidebar-spells-section');
  if (!sec) return;

  const btnOpen = document.getElementById('btn-open-spell-catalog');
  if (btnOpen) {
    btnOpen.onclick = () => openSpellCatalogModal({ board });
  }

  sec.querySelectorAll('[data-spell-range]').forEach((btn) => {
    btn.onclick = () =>
      openSpellCatalogModal({
        board,
        initialLevelFilter: btn.dataset.spellRange || 'all'
      });
  });

  const btnCustom = document.getElementById('btn-open-custom-spells');
  if (btnCustom) {
    btnCustom.onclick = () =>
      openSpellCatalogModal({
        board,
        initialLevelFilter: 'custom'
      });
  }
}

export function syncSpellsSidebar() {
  const totalEl = document.getElementById('sidebar-spells-total-count');
  if (totalEl) totalEl.textContent = String(OFFICIAL_SPELLS.length + getCustomSpells().length);

  const customEl = document.getElementById('sidebar-custom-spells-count');
  if (customEl) customEl.textContent = String(getCustomSpells().length);
}

// ========================================================
// POP-UP FLUTUANTE ARRASTÁVEL DO CATÁLOGO DE MAGIAS
// ========================================================
function getOrCreateSpellPopupRoot() {
  let el = document.getElementById('spell-catalog-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'spell-catalog-popup';
    el.className = 'catalog-popup spell-catalog-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function openSpellCatalogModal({
  pin = null,
  sceneId = null,
  board = null,
  initialLevelFilter = 'all',
  initialClassFilter = 'all',
  onAddSpell = null
} = {}) {
  if (activeSpellPopupCleanup) activeSpellPopupCleanup();
  const root = getOrCreateSpellPopupRoot();
  const isGM = state.role === 'gm';
  const scene = getActiveScene();
  const activeSceneId = sceneId || scene?.id || null;

  const sceneChars = (scene?.pins || []).filter((p) => p.type === 'player' || p.type === 'npc');
  let selectedCasterId =
    pin?.id ||
    (!isGM && state.activePlayerPinId) ||
    (isGM && state.selectedPinId && sceneChars.some((c) => c.id === state.selectedPinId) ? state.selectedPinId : '') ||
    '';

  const getSelectedPin = () => {
    if (pin && (!selectedCasterId || selectedCasterId === pin.id)) return pin;
    return (getActiveScene()?.pins || []).find((p) => p.id === selectedCasterId) || null;
  };

  let levelFilter = initialLevelFilter || 'all'; // 'all' | '0'..'9' | '1-3' | '4-6' | '7-9' | 'custom'
  let classFilter =
    initialClassFilter && initialClassFilter !== 'all'
      ? initialClassFilter
      : (pin ? detectSpellClassCode(pin) || 'all' : 'all');
  let schoolFilter = 'all';
  let searchTerm = '';
  let advMode = 'normal';
  let secretCast = false;
  const selectedCastLevels = new Map();
  let showCreatorForm = levelFilter === 'custom' && getCustomSpells().length === 0 && isGM;

  const LEVEL_TABS = [
    { key: 'all', label: 'Todas' },
    { key: '0', label: 'Truq.' },
    { key: '1', label: '1º' },
    { key: '2', label: '2º' },
    { key: '3', label: '3º' },
    { key: '4', label: '4º' },
    { key: '5', label: '5º' },
    { key: '6', label: '6º' },
    { key: '7', label: '7º' },
    { key: '8', label: '8º' },
    { key: '9', label: '9º' },
    { key: 'custom', label: 'Criadas' }
  ];

  const casterOptsHtml =
    '<option value="">' + (isGM ? 'Mestre / Conjuração Livre' : 'Conjuração Livre') + '</option>' +
    sceneChars
      .map(
        (c) =>
          '<option value="' + escHtml(c.id) + '"' + (c.id === selectedCasterId ? ' selected' : '') + '>' +
          escHtml(c.name || 'Personagem') +
          (c.sheet?.className ? ' (' + escHtml(c.sheet.className) + ' Nv ' + (c.sheet.level || 1) + ')' : '') +
          '</option>'
      )
      .join('');

  const classOptsHtml =
    '<option value="all">Todas Classes</option>' +
    Object.entries(SPELL_CLASS_MAP)
      .map(([k, lbl]) => '<option value="' + k + '"' + (k === classFilter ? ' selected' : '') + '>' + lbl + '</option>')
      .join('');

  const schoolOptsHtml =
    '<option value="all">Todas Escolas</option>' +
    SPELL_SCHOOLS.map((sc) => '<option value="' + sc + '">' + sc + '</option>').join('');

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card catalog-popup-card cat-compact spcat-card">' +
      '<div class="pin-viewer-header player-hub-header cat-compact-header" id="spcat-drag-handle" title="Arraste para mover o Catálogo de Magias">' +
        '<div class="cat-head-inline">' +
          '<span class="cat-head-icon spcat-head-icon">' + SVG_SPARKLE + '</span>' +
          '<h3>Catálogo de Magias 5e</h3>' +
          '<span class="mini-badge" id="spcat-total-badge">361</span>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          (isGM
            ? '<button type="button" class="btn btn-primary btn-sm pcat-head-btn" id="spcat-btn-new" title="Criar magia personalizada">' + getUiIcon('plus', 11) + '<span>Nova Magia</span></button>'
            : '') +
          '<button type="button" class="mini-btn" id="spcat-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="spcat-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="spcat-caster-bar">' +
        '<select id="spcat-caster-sel" class="modal-select" title="Conjurador ativo (define CD, Ataque Mágico e Grimório)">' +
          casterOptsHtml +
        '</select>' +
        '<span class="mini-badge spcat-stats-pill" id="spcat-stats-pill">CD 13 • Atq +5</span>' +
        '<div class="spcat-adv-group">' +
          '<button type="button" class="spcat-adv-btn active" data-sp-adv="normal" title="Rolagem Normal">N</button>' +
          '<button type="button" class="spcat-adv-btn" data-sp-adv="adv" title="Vantagem">V</button>' +
          '<button type="button" class="spcat-adv-btn" data-sp-adv="dis" title="Desvantagem">D</button>' +
        '</div>' +
        (isGM
          ? '<label class="spcat-sec-chk" title="Rolar oculto no Chat (visível só para o Mestre)"><input type="checkbox" id="spcat-secret-chk" /><span>Oculto</span></label>'
          : '') +
      '</div>' +

      '<div class="spcat-level-tabs" id="spcat-level-tabs" role="tablist">' +
        LEVEL_TABS.map(
          (t) =>
            '<button type="button" class="modal-tab' + (levelFilter === t.key ? ' active' : '') + '" data-sp-lvl="' + t.key + '">' +
              t.label +
            '</button>'
        ).join('') +
      '</div>' +

      '<div class="catalog-toolbar spcat-toolbar">' +
        '<input type="text" id="spcat-search" class="modal-input" placeholder="Buscar magia por nome, escola ou efeito..." />' +
        '<select id="spcat-class-sel" class="modal-select">' + classOptsHtml + '</select>' +
        '<select id="spcat-school-sel" class="modal-select">' + schoolOptsHtml + '</select>' +
      '</div>' +

      '<div class="modal-scroll-body catalog-scroll-body">' +
        '<div id="spcat-creator-panel" class="pcat-inline-panel hidden"></div>' +
        '<div id="spcat-list" class="spcat-grid"></div>' +
      '</div>' +

      '<div class="modal-actions modal-actions-spread cat-compact-footer">' +
        '<span class="hint-text" id="spcat-count-hint"></span>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="spcat-close-btn">Fechar</button>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const casterSel = document.getElementById('spcat-caster-sel');
  const statsPill = document.getElementById('spcat-stats-pill');
  const totalBadge = document.getElementById('spcat-total-badge');
  const levelTabsEl = document.getElementById('spcat-level-tabs');
  const searchInp = document.getElementById('spcat-search');
  const classSel = document.getElementById('spcat-class-sel');
  const schoolSel = document.getElementById('spcat-school-sel');
  const creatorPanel = document.getElementById('spcat-creator-panel');
  const listEl = document.getElementById('spcat-list');
  const countHint = document.getElementById('spcat-count-hint');

  const syncCasterStatsBadge = () => {
    const p = getSelectedPin();
    const st = getCasterSpellStats(p);
    statsPill.textContent = 'CD ' + st.saveDc + ' • Atq ' + fmtSigned(st.attackBonus) + ' (' + st.abilityShort + ')';
  };

  const renderCreator = () => {
    if (!showCreatorForm || !isGM) {
      creatorPanel.classList.add('hidden');
      creatorPanel.innerHTML = '';
      return;
    }
    creatorPanel.classList.remove('hidden');
    creatorPanel.innerHTML =
      '<div class="dnd-card pcat-panel-box">' +
        '<div class="dnd-card-title dnd-title-spread">' +
          '<span>Criar Nova Magia (Mestre)</span>' +
          '<button type="button" class="mini-btn" id="spcr-close">' + getUiIcon('close', 11) + '</button>' +
        '</div>' +
        '<div class="spcr-grid">' +
          '<label class="field"><span>Nome da Magia</span><input class="modal-input" id="spcr-name" type="text" placeholder="Ex.: Raio Solar Arcano" /></label>' +
          '<label class="field"><span>Círculo</span><select class="modal-select" id="spcr-lvl">' +
            '<option value="0">Truque (0)</option>' +
            [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<option value="' + n + '">' + n + 'º Círculo</option>').join('') +
          '</select></label>' +
          '<label class="field"><span>Escola</span><select class="modal-select" id="spcr-school">' +
            SPELL_SCHOOLS.map((s) => '<option value="' + s + '">' + s + '</option>').join('') +
          '</select></label>' +
          '<label class="field"><span>Tipo de Ação</span><select class="modal-select" id="spcr-action">' +
            '<option value="atk">Ataque Mágico</option>' +
            '<option value="save">Teste de Resistência</option>' +
            '<option value="heal">Cura</option>' +
            '<option value="auto">Dano / Dado Automático</option>' +
            '<option value="util">Utilidade / Efeito</option>' +
          '</select></label>' +
          '<label class="field"><span>Salvaguarda</span><select class="modal-select" id="spcr-save">' +
            '<option value="">Nenhuma</option><option value="FOR">FOR</option><option value="DES">DES</option><option value="CON">CON</option><option value="INT">INT</option><option value="SAB">SAB</option><option value="CAR">CAR</option>' +
          '</select></label>' +
          '<label class="field"><span>Fórmula (opcional)</span><input class="modal-input" id="spcr-formula" type="text" placeholder="Ex.: 3d8 ou 1d8+MOD" /></label>' +
          '<label class="field"><span>Tipo Dano / Efeito</span><input class="modal-input" id="spcr-dmgtype" type="text" placeholder="Ex.: Fogo, Cura" /></label>' +
          '<label class="field"><span>Escala (opcional)</span><input class="modal-input" id="spcr-scale" type="text" placeholder="Ex.: +1d6/nv ou cantrip" /></label>' +
          '<label class="field"><span>Tempo</span><input class="modal-input" id="spcr-time" type="text" value="1 ação" /></label>' +
          '<label class="field"><span>Alcance</span><input class="modal-input" id="spcr-range" type="text" value="18m" /></label>' +
          '<label class="field"><span>Duração</span><input class="modal-input" id="spcr-dur" type="text" value="Instantânea" /></label>' +
          '<label class="field"><span>Componentes</span><input class="modal-input" id="spcr-comp" type="text" value="V, S" /></label>' +
        '</div>' +
        '<div class="pcat-inline-row">' +
          '<input class="modal-input" id="spcr-summary" type="text" placeholder="Descrição / regras resumidas da magia..." style="flex:1;" />' +
          '<button type="button" class="btn btn-primary btn-sm" id="spcr-save-btn">Salvar Magia</button>' +
        '</div>' +
      '</div>';

    document.getElementById('spcr-close').onclick = () => {
      showCreatorForm = false;
      renderCreator();
    };
    document.getElementById('spcr-save-btn').onclick = () => {
      const name = document.getElementById('spcr-name').value.trim();
      if (!name) {
        showToast('Digite o nome da magia.', 'error');
        return;
      }
      const created = {
        id: 'cspell_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        name,
        level: Math.max(0, Math.min(9, Number(document.getElementById('spcr-lvl').value) || 0)),
        school: document.getElementById('spcr-school').value || 'Evocação',
        classes: Object.keys(SPELL_CLASS_MAP),
        castingTime: document.getElementById('spcr-time').value.trim() || '1 ação',
        range: document.getElementById('spcr-range').value.trim() || '18m',
        components: document.getElementById('spcr-comp').value.trim() || 'V, S',
        duration: document.getElementById('spcr-dur').value.trim() || 'Instantânea',
        action: document.getElementById('spcr-action').value || 'util',
        save: document.getElementById('spcr-save').value || '',
        formula: document.getElementById('spcr-formula').value.trim(),
        damageType: document.getElementById('spcr-dmgtype').value.trim(),
        scale: document.getElementById('spcr-scale').value.trim(),
        summary: document.getElementById('spcr-summary').value.trim() || 'Magia personalizada do Mestre.',
        ritual: false,
        emitsLight: false,
        concentration: /^conc/i.test(document.getElementById('spcr-dur').value.trim()),
        isCustom: true
      };
      addCustomSpell(created);
      showCreatorForm = false;
      levelFilter = 'custom';
      syncTabsAndRender();
      showToast('Magia "' + name + '" salva em Magias Criadas!');
    };
    document.getElementById('spcr-name').focus();
  };

  const renderList = () => {
    const all = getAllSpells();
    totalBadge.textContent = String(all.length);
    const activePin = getSelectedPin();
    const stats = getCasterSpellStats(activePin);
    const q = normStr(searchTerm);

    const filtered = all.filter((sp) => {
      if (levelFilter === 'custom') {
        if (!sp.isCustom) return false;
      } else if (levelFilter === '1-3') {
        if (sp.level < 1 || sp.level > 3) return false;
      } else if (levelFilter === '4-6') {
        if (sp.level < 4 || sp.level > 6) return false;
      } else if (levelFilter === '7-9') {
        if (sp.level < 7 || sp.level > 9) return false;
      } else if (levelFilter !== 'all') {
        if (sp.level !== Number(levelFilter)) return false;
      }

      if (classFilter !== 'all' && !sp.isCustom && !sp.classes.includes(classFilter)) {
        return false;
      }
      if (schoolFilter !== 'all' && sp.school !== schoolFilter) {
        return false;
      }
      if (q) {
        const hay = normStr(
          sp.name + ' ' + sp.school + ' ' + sp.damageType + ' ' + sp.summary + ' ' + sp.save
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'pt-BR'));

    countHint.textContent =
      filtered.length + (filtered.length === 1 ? ' magia encontrada' : ' magias encontradas');
    listEl.innerHTML = '';

    if (!filtered.length) {
      listEl.innerHTML =
        '<p class="hint-text" style="grid-column:1/-1;margin:8px 2px;">' +
        (levelFilter === 'custom'
          ? 'Nenhuma magia criada ainda. Clique em <strong>+ Nova Magia</strong> acima para adicionar.'
          : 'Nenhuma magia encontrada para este filtro.') +
        '</p>';
      return;
    }

    const frag = document.createDocumentFragment();

        const buildActionTag = (sp, castLvl) => {
      const { formula } = computeScaledSpellFormula(sp, castLvl, stats);
      if (sp.action === 'atk') {
        return 'Atq ' + fmtSigned(stats.attackBonus) + (formula ? ' • ' + formula : '');
      }
      if (sp.action === 'save') {
        return 'CD ' + stats.saveDc + ' ' + (sp.save || '') + (formula ? ' • ' + formula : '');
      }
      if (sp.action === 'heal') {
        return 'Cura ' + (formula || 'Total');
      }
      if (sp.action === 'auto') {
        return formula || 'Auto';
      }
      return 'Efeito';
    };

    filtered.forEach((sp) => {
      const inGrimoire = Boolean(activePin && Array.isArray(activePin.spells) && activePin.spells.includes(sp.id));
      const canUpcast = sp.level > 0 && sp.level < 9 && Boolean(sp.scale && sp.scale.trim());
      const chosenLevel = canUpcast
        ? Math.max(sp.level, Math.min(9, Number(selectedCastLevels.get(sp.id)) || sp.level))
        : sp.level;
      const actionTag = buildActionTag(sp, chosenLevel);
      const areaSpecCard = getSpellAreaSpec(sp, chosenLevel);
      let upcastSelectHtml = '';
      if (canUpcast) {
        const opts = [];
        for (let lv = sp.level; lv <= 9; lv++) {
          opts.push(
            '<option value="' + lv + '"' + (lv === chosenLevel ? ' selected' : '') + '>' +
              lv + 'º' +
            '</option>'
          );
        }
        upcastSelectHtml =
          '<select class="spcat-upcast-sel" title="Círculo de conjuração (' + escHtml(sp.scale) + ')">' +
            opts.join('') +
          '</select>';
      }

      const card = document.createElement('div');
      card.className = 'spcat-item-card';

      card.innerHTML =
        '<div class="spcat-card-top">' +
          '<div class="spcat-card-info">' +
            '<div class="spcat-head-row">' +
              '<strong class="spcat-spell-name"></strong>' +
              '<span class="spcat-lvl-pill">' + (sp.level === 0 ? 'Truque' : sp.level + 'º') + '</span>' +
              (sp.concentration ? '<span class="spcat-flag-pill" title="Requer Concentração">C</span>' : '') +
              (sp.ritual ? '<span class="spcat-flag-pill is-ritual" title="Ritual">R</span>' : '') +
              (sp.emitsLight ? '<span class="spcat-flag-pill is-light" title="Emite Luz">☀</span>' : '') +
            '</div>' +
            '<div class="spcat-stats-row">' +
              '<span class="cat-stat-pill">' + escHtml(sp.school) + '</span>' +
                            '<span class="cat-stat-pill spcat-act-pill is-' + escHtml(sp.action) + '">' + escHtml(actionTag) + '</span>' +
              (areaSpecCard
                ? '<span class="cat-stat-pill spcat-aoe-pill" style="color:' + areaSpecCard.element.color + '">' +
                    areaSpecCard.element.icon + ' ' + escHtml(areaSpecCard.shapeLabel) +
                  '</span>'
                : '') +
              '<span class="cat-stat-pill">' + escHtml(sp.castingTime) + ' • ' + escHtml(sp.range) + ' • ' + escHtml(sp.duration) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="spcat-card-actions">' +
            upcastSelectHtml +
            '<button type="button" class="btn btn-primary btn-sm spcat-cast-btn" title="Conjurar magia (rola no Chat 3D)">' +
              SVG_CAST + '<span>Conjurar</span>' +
            '</button>' +
            (activePin || onAddSpell
              ? '<button type="button" class="mini-btn spcat-add-btn' + (inGrimoire ? ' is-in-grim' : '') + '" title="' +
                  (inGrimoire ? 'Já está no grimório' : 'Adicionar ao grimório do personagem') + '">' +
                  (inGrimoire ? '✓' : getUiIcon('plus', 11)) +
                '</button>'
              : '') +
            (sp.isCustom && isGM
              ? '<button type="button" class="mini-btn spcat-del-btn" title="Excluir magia criada">' + getUiIcon('trash', 11) + '</button>'
              : '') +
          '</div>' +
        '</div>' +
        '<p class="spcat-summary"></p>' +
        (sp.scale
          ? '<span class="spcat-scale-hint">Círculo superior: ' + escHtml(sp.scale) + '</span>'
          : '');

      const nameEl = card.querySelector('.spcat-spell-name');
      nameEl.textContent = sp.name;
      nameEl.title = sp.name;

      card.querySelector('.spcat-summary').textContent = sp.summary;

            const upSel = card.querySelector('.spcat-upcast-sel');
      const castBtn = card.querySelector('.spcat-cast-btn');

      const syncCatalogCastBtnState = (lvl) => {
        if (!castBtn) return;
        const slotInfo = getPinCircleSlotStatus(activePin, lvl);
        if (slotInfo.tracked && slotInfo.remaining <= 0) {
          castBtn.disabled = true;
          castBtn.title =
            slotInfo.max <= 0
              ? lvl + 'º círculo bloqueado neste nível'
              : 'Sem espaços disponíveis (' + slotInfo.used + '/' + slotInfo.max + ' usados)';
          castBtn.querySelector('span').textContent = slotInfo.max <= 0 ? 'Bloq.' : '0/' + slotInfo.max;
        } else {
          castBtn.disabled = false;
          castBtn.title = 'Conjurar magia (rola no Chat 3D)';
          castBtn.querySelector('span').textContent =
            slotInfo.tracked ? 'Conjurar (' + slotInfo.remaining + '/' + slotInfo.max + ')' : 'Conjurar';
        }
      };
      syncCatalogCastBtnState(chosenLevel);

      if (upSel) {
        upSel.onchange = (e) => {
          e.stopPropagation();
          const nextLvl = Math.max(sp.level, Math.min(9, Number(upSel.value) || sp.level));
          selectedCastLevels.set(sp.id, nextLvl);
          const actPill = card.querySelector('.spcat-act-pill');
          if (actPill) actPill.textContent = buildActionTag(sp, nextLvl);
          syncCatalogCastBtnState(nextLvl);
        };
      }

      castBtn.onclick = (e) => {
        e.stopPropagation();
        const castLvl = upSel ? Number(upSel.value) : sp.level;
        const ok = castSpellFromData(sp, {
          pin: getSelectedPin(),
          sceneId: activeSceneId,
          castLevel: castLvl,
          advMode,
          secret: isGM && secretCast,
          spendSlot: true
        });
        if (ok) renderList();
      };

      const addBtn = card.querySelector('.spcat-add-btn');
      if (addBtn) {
        addBtn.onclick = (e) => {
          e.stopPropagation();
          if (typeof onAddSpell === 'function') {
            onAddSpell(sp);
            renderList();
            return;
          }
          const targetPin = getSelectedPin();
          if (targetPin) {
            addSpellToPinGrimoire(targetPin, activeSceneId, sp.id);
            renderList();
          }
        };
      }

      const delBtn = card.querySelector('.spcat-del-btn');
      if (delBtn) {
        delBtn.onclick = async (e) => {
          e.stopPropagation();
          const ok = await showModalConfirm({
            title: 'Excluir Magia Criada',
            message: 'Remover "' + sp.name + '" das Magias Criadas?',
            confirmText: 'Excluir'
          });
          if (ok) {
            removeCustomSpell(sp.id);
            renderList();
          }
        };
      }

      frag.appendChild(card);
    });

    listEl.appendChild(frag);
  };

  const syncTabsAndRender = () => {
    levelTabsEl.querySelectorAll('[data-sp-lvl]').forEach((b) => {
      b.classList.toggle('active', b.dataset.spLvl === levelFilter);
    });
    syncCasterStatsBadge();
    renderCreator();
    renderList();
  };

  levelTabsEl.querySelectorAll('[data-sp-lvl]').forEach((btn) => {
    btn.onclick = () => {
      levelFilter = btn.dataset.spLvl;
      if (levelFilter !== 'custom') showCreatorForm = false;
      syncTabsAndRender();
    };
  });

  casterSel.onchange = () => {
    selectedCasterId = casterSel.value;
    syncCasterStatsBadge();
    renderList();
  };

  classSel.onchange = () => {
    classFilter = classSel.value;
    renderList();
  };

  schoolSel.onchange = () => {
    schoolFilter = schoolSel.value;
    renderList();
  };

  searchInp.oninput = () => {
    searchTerm = searchInp.value;
    renderList();
  };

  root.querySelectorAll('[data-sp-adv]').forEach((btn) => {
    btn.onclick = () => {
      advMode = btn.dataset.spAdv || 'normal';
      root.querySelectorAll('[data-sp-adv]').forEach((b) => b.classList.toggle('active', b === btn));
    };
  });

  const secChk = document.getElementById('spcat-secret-chk');
  if (secChk) {
    secChk.onchange = () => {
      secretCast = secChk.checked;
    };
  }

  const newBtn = document.getElementById('spcat-btn-new');
  if (newBtn) {
    newBtn.onclick = () => {
      showCreatorForm = !showCreatorForm;
      renderCreator();
    };
  }

  syncTabsAndRender();

  // Posição inicial e arraste
  const isSmall = window.innerWidth <= 640;
  const popW = root.offsetWidth || Math.min(isSmall ? window.innerWidth - 16 : 660, window.innerWidth - 20);
  root.style.left = Math.max(8, Math.round((window.innerWidth - popW) / 2)) + 'px';
  root.style.top = '64px';

  const dragHandle = document.getElementById('spcat-drag-handle');
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  dragHandle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
    dragging = true;
    const rect = root.getBoundingClientRect();
    dragOffX = e.clientX - rect.left;
    dragOffY = e.clientY - rect.top;
    dragHandle.setPointerCapture?.(e.pointerId);
  });
  dragHandle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(60, window.innerHeight - 64);
    root.style.left = Math.max(8, Math.min(maxL, Math.round(e.clientX - dragOffX))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(e.clientY - dragOffY))) + 'px';
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    dragHandle.releasePointerCapture?.(e.pointerId);
  };
  dragHandle.addEventListener('pointerup', endDrag);
  dragHandle.addEventListener('pointercancel', endDrag);

  const minBtn = document.getElementById('spcat-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 13);
  };

    const onSpellsUpdated = () => {
    if (root.classList.contains('hidden')) return;
    syncCasterStatsBadge();
    renderList();
  };
  window.addEventListener('vtt:spells-updated', onSpellsUpdated);

  const close = () => {
    window.removeEventListener('vtt:spells-updated', onSpellsUpdated);
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activeSpellPopupCleanup === close) activeSpellPopupCleanup = null;
  };
  activeSpellPopupCleanup = close;

  document.getElementById('spcat-close-btn').onclick = close;
  document.getElementById('spcat-close-top').onclick = close;
}
// ========================================================
// TABELAS OFICIAIS D&D 5e (2014) E SUBABA GRIMÓRIO (CARDÁPIO)
// ========================================================
const FULL_CASTER_SLOTS = [
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 1
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 2
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 3
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 4
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 5
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 6
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 7
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // Nv 8
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // Nv 9
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // Nv 10
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // Nv 11
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // Nv 12
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // Nv 13
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // Nv 14
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // Nv 15
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // Nv 16
  [4, 3, 3, 3, 2, 1, 1, 1, 1], // Nv 17
  [4, 3, 3, 3, 3, 1, 1, 1, 1], // Nv 18
  [4, 3, 3, 3, 3, 2, 1, 1, 1], // Nv 19
  [4, 3, 3, 3, 3, 2, 2, 1, 1]  // Nv 20
];

const HALF_CASTER_SLOTS = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 1
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 2
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 4
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 5
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 6
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 7
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 8
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 9
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 10
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 11
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 12
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 13
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 14
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // Nv 15
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // Nv 16
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // Nv 17
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // Nv 18
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // Nv 19
  [4, 3, 3, 3, 2, 0, 0, 0, 0]  // Nv 20
];

const THIRD_CASTER_SLOTS = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 1
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 2
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 4
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 5
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 6
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 7
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 8
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 9
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 10
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 11
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 12
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 13
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 14
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 15
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 16
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 17
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 18
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 19
  [4, 3, 3, 1, 0, 0, 0, 0, 0]  // Nv 20
];

const WARLOCK_PACT_SLOTS = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4];
const WARLOCK_PACT_LEVEL = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];

const KNOWN_SPELLS_TABLE = {
  Ba: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
  Br: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  Fe: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
  Pt: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
  EK: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13],
  AT: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13]
};

const CANTRIPS_TABLE = {
  Ba: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  Br: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  Cl: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  Dr: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  Fe: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
  Ma: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  Pa: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Pt: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  EK: [0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  AT: [0, 0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
};

const CASTER_LABELS = {
  Ba: 'Bardo',
  Br: 'Bruxo',
  Cl: 'Clérigo',
  Dr: 'Druida',
  Fe: 'Feiticeiro',
  Ma: 'Mago',
  Pa: 'Paladino',
  Pt: 'Patrulheiro',
  EK: 'Cavaleiro Arcano',
  AT: 'Trapaceiro Arcano'
};

export function createDefaultSpellbook() {
  return {
    mode: 'auto', // 'auto' | 'manual'
    manualEnabled: false,
    manualMaxSlots: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 },
    usedSlots: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 },
    pactUsed: 0
  };
}

export function ensureSpellbookData(pin) {
  if (!pin) return createDefaultSpellbook();
  if (!Array.isArray(pin.spells)) pin.spells = [];
  const def = createDefaultSpellbook();
  if (!pin.spellbook || typeof pin.spellbook !== 'object') {
    pin.spellbook = def;
    return pin.spellbook;
  }
  const sb = pin.spellbook;
  sb.mode = sb.mode === 'manual' ? 'manual' : 'auto';
  sb.manualEnabled = Boolean(sb.manualEnabled);
  if (!sb.manualMaxSlots || typeof sb.manualMaxSlots !== 'object') {
    sb.manualMaxSlots = { ...def.manualMaxSlots };
  } else {
    for (let c = 1; c <= 9; c++) {
      if (sb.manualMaxSlots[c] === undefined) sb.manualMaxSlots[c] = 0;
    }
  }
  if (!sb.usedSlots || typeof sb.usedSlots !== 'object') {
    sb.usedSlots = { ...def.usedSlots };
  } else {
    for (let c = 1; c <= 9; c++) {
      if (sb.usedSlots[c] === undefined) sb.usedSlots[c] = 0;
    }
  }
  sb.pactUsed = Math.max(0, Number(sb.pactUsed) || 0);
  return sb;
}

export function isPinSpellcaster(pin) {
  if (!pin) return false;
  if (pin.spellbook?.manualEnabled) return true;
  return Boolean(detectSpellClassCode(pin));
}

export function getPinSpellProgression(pin) {
  const sb = ensureSpellbookData(pin);
  const stats = getCasterSpellStats(pin);
  const code = stats.classCode || '';
  const lv = stats.level;
  const idx = Math.max(0, Math.min(19, lv - 1));
  const isManual = sb.mode === 'manual';

  let maxSlots = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
  let isPactMagic = false;
  let pactMax = 0;
  let pactLevel = 0;
  let cantripsLimit = 0;
  let spellsLimit = 0;
  let spellsLimitLabel = 'Magias';
  let wizardBookCount = 0;
  let minSpellLevel = 1;
  let spellListCode = code === 'EK' || code === 'AT' ? 'Ma' : (SPELL_CLASS_MAP[code] ? code : 'all');

  if (code) {
    cantripsLimit = CANTRIPS_TABLE[code]?.[idx] ?? 0;
    if (['Ba', 'Cl', 'Dr', 'Fe', 'Ma'].includes(code)) {
      const row = FULL_CASTER_SLOTS[idx];
      for (let c = 1; c <= 9; c++) maxSlots[c] = row[c - 1];
    } else if (['Pa', 'Pt'].includes(code)) {
      minSpellLevel = 2;
      const row = HALF_CASTER_SLOTS[idx];
      for (let c = 1; c <= 9; c++) maxSlots[c] = row[c - 1];
    } else if (['EK', 'AT'].includes(code)) {
      minSpellLevel = 3;
      const row = THIRD_CASTER_SLOTS[idx];
      for (let c = 1; c <= 9; c++) maxSlots[c] = row[c - 1];
    } else if (code === 'Br') {
      isPactMagic = true;
      pactMax = WARLOCK_PACT_SLOTS[idx];
      pactLevel = WARLOCK_PACT_LEVEL[idx];
      if (lv >= 11) maxSlots[6] = 1;
      if (lv >= 13) maxSlots[7] = 1;
      if (lv >= 15) maxSlots[8] = 1;
      if (lv >= 17) maxSlots[9] = 1;
    }

    if (KNOWN_SPELLS_TABLE[code]) {
      spellsLimit = KNOWN_SPELLS_TABLE[code][idx];
      spellsLimitLabel = 'Conhecidas';
    } else if (code === 'Cl' || code === 'Dr') {
      spellsLimit = Math.max(1, lv + stats.mod);
      spellsLimitLabel = 'Preparadas';
    } else if (code === 'Ma') {
      spellsLimit = Math.max(1, lv + stats.mod);
      spellsLimitLabel = 'Preparadas';
      wizardBookCount = 6 + (lv - 1) * 2;
    } else if (code === 'Pa') {
      spellsLimit = lv < 2 ? 0 : Math.max(1, Math.floor(lv / 2) + stats.mod);
      spellsLimitLabel = 'Preparadas';
    }
  }

  if (isManual) {
    isPactMagic = false;
    pactMax = 0;
    pactLevel = 0;
    for (let c = 1; c <= 9; c++) {
      maxSlots[c] = Math.max(0, Math.min(9, Number(sb.manualMaxSlots[c]) || 0));
    }
  }

  let highestUnlockedCircle = 0;
  if (isPactMagic) {
    highestUnlockedCircle = pactLevel;
    for (let c = 6; c <= 9; c++) {
      if (maxSlots[c] > 0) highestUnlockedCircle = c;
    }
  } else {
    for (let c = 1; c <= 9; c++) {
      if (maxSlots[c] > 0) highestUnlockedCircle = c;
    }
  }

  return {
    code,
    classLabel: CASTER_LABELS[code] || pin?.sheet?.className || 'Conjurador',
    spellListCode,
    stats,
    isManual,
    isPactMagic,
    pactMax,
    pactLevel,
    maxSlots,
    highestUnlockedCircle,
    cantripsLimit,
    spellsLimit,
    spellsLimitLabel,
    wizardBookCount,
    minSpellLevel
  };
}

/**
 * Monta a subaba dedicada de Grimório (Cardápio de Magias vinculado aos espaços por círculo).
 */
export function mountGrimoireTab({
  container,
  pin,
  sceneId,
  board = null,
  getRollMode = () => 'normal',
  getSecret = () => false,
  onPersist
}) {
  if (!container || !pin) return { refresh() {} };
  ensureSpellbookData(pin);

  const selectedUpcast = new Map();

    const saveGrimoire = () => {
    const curSb = ensureSpellbookData(pin);
    const freshSb = {
      ...curSb,
      manualMaxSlots: { ...curSb.manualMaxSlots },
      usedSlots: { ...curSb.usedSlots }
    };
    pin.spellbook = freshSb;
    onPersist?.({
      spells: [...(pin.spells || [])],
      spellbook: freshSb
    });
    window.dispatchEvent(
      new CustomEvent('vtt:spells-updated', { detail: { sceneId, pinId: pin.id, source: container } })
    );
  };

  const render = () => {
    const sb = ensureSpellbookData(pin);
    const prog = getPinSpellProgression(pin);
    const st = prog.stats;

    const mySpells = (pin.spells || []).map((id) => getSpellById(id)).filter(Boolean);
    const cantripCount = mySpells.filter((s) => s.level === 0).length;
    const leveledCount = mySpells.filter((s) => s.level > 0).length;

    const getRemainingForCircle = (circle) => {
      if (circle === 0) return Infinity;
      if (prog.isPactMagic && circle <= prog.pactLevel) {
        return Math.max(0, prog.pactMax - Math.min(prog.pactMax, sb.pactUsed || 0));
      }
      const max = prog.maxSlots[circle] || 0;
      const used = Math.min(max, Math.max(0, Number(sb.usedSlots[circle]) || 0));
      return Math.max(0, max - used);
    };

    const getMaxForCircle = (circle) => {
      if (circle === 0) return Infinity;
      if (prog.isPactMagic && circle <= prog.pactLevel) return prog.pactMax;
      return prog.maxSlots[circle] || 0;
    };

    const spendCircleSlot = (circle) => {
      if (circle === 0) return true;
      if (prog.isPactMagic && circle <= prog.pactLevel) {
        if ((sb.pactUsed || 0) >= prog.pactMax) return false;
        sb.pactUsed = (sb.pactUsed || 0) + 1;
        return true;
      }
      const max = prog.maxSlots[circle] || 0;
      const used = Math.max(0, Number(sb.usedSlots[circle]) || 0);
      if (used >= max) return false;
      sb.usedSlots[circle] = used + 1;
      return true;
    };

    // Resumo oficial de limites
    const limitsParts = [];
    if (prog.cantripsLimit > 0 || cantripCount > 0) {
      limitsParts.push(
        'Truques: ' + cantripCount + (prog.cantripsLimit > 0 && !prog.isManual ? '/' + prog.cantripsLimit : '')
      );
    }
    if (prog.spellsLimit > 0 && !prog.isManual) {
      limitsParts.push(
        prog.spellsLimitLabel + ': ' + leveledCount + '/' + prog.spellsLimit +
        (prog.wizardBookCount > 0 ? ' (Livro: ' + prog.wizardBookCount + ')' : '')
      );
    } else {
      limitsParts.push('Magias: ' + leveledCount);
    }

    // Barra especial de Magia de Pacto do Bruxo
    let pactBarHtml = '';
    if (prog.isPactMagic && prog.pactMax > 0) {
      const pactUsed = Math.min(prog.pactMax, Math.max(0, sb.pactUsed || 0));
      const pactRem = prog.pactMax - pactUsed;
      const orbs = [];
      for (let i = 0; i < prog.pactMax; i++) {
        const isAvailable = i < pactRem;
        orbs.push(
          '<button type="button" class="grim-slot-orb is-pact' + (isAvailable ? ' is-avail' : ' is-spent') + '" data-pact-orb="' + i + '" title="' +
            (isAvailable ? 'Espaço de Pacto disponível (clique para marcar gasto)' : 'Espaço de Pacto gasto (clique para recuperar)') +
          '"></button>'
        );
      }
      pactBarHtml =
        '<div class="grim-pact-bar' + (pactRem === 0 ? ' is-empty' : '') + '">' +
          '<div class="grim-pact-info">' +
            '<strong>Magia de Pacto • ' + prog.pactLevel + 'º Círculo</strong>' +
            '<span class="hint-text">Todas as magias de 1º a ' + prog.pactLevel + 'º círculo usam estes espaços (recupera em Descanso Curto).</span>' +
          '</div>' +
          '<div class="grim-orbs-wrap">' +
            orbs.join('') +
            '<span class="grim-slot-num">' + pactRem + '/' + prog.pactMax + '</span>' +
          '</div>' +
        '</div>';
    }

    // Quais círculos mostrar no cardápio
    const circlesToShow = [];
    if (prog.isManual || prog.cantripsLimit > 0 || cantripCount > 0) {
      circlesToShow.push(0);
    }
    for (let c = 1; c <= 9; c++) {
      const hasSpellsHere = mySpells.some((s) => s.level === c);
      const unlocked = prog.isManual
        ? true
        : prog.isPactMagic
        ? c <= prog.pactLevel || (prog.maxSlots[c] || 0) > 0
        : (prog.maxSlots[c] || 0) > 0;
      if (unlocked || hasSpellsHere) {
        circlesToShow.push(c);
      }
    }

    const levelLockNotice =
      !prog.isManual && prog.highestUnlockedCircle === 0 && prog.code
        ? '<div class="grim-info-banner">' +
            '<strong>' + escHtml(prog.classLabel) + ' (Nv ' + st.level + ')</strong> libera espaços de magia oficialmente a partir do <strong>Nível ' + prog.minSpellLevel + '</strong>. ' +
            'Você pode subir o nível na Ficha ou clicar em <strong>Auto (Livro)</strong> para configurar espaços manualmente.' +
          '</div>'
        : '';

    const sectionsHtml = circlesToShow
      .map((c) => {
        const circleSpells = mySpells
          .filter((s) => s.level === c)
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

        const isCantrip = c === 0;
        const isPactTier = prog.isPactMagic && c >= 1 && c <= prog.pactLevel;
        const isArcanum = prog.isPactMagic && c >= 6;
        const max = getMaxForCircle(c);
        const rem = getRemainingForCircle(c);
        const isBlockedCircle = !isCantrip && rem <= 0;

        let slotTrackerHtml = '';
        if (isCantrip) {
          slotTrackerHtml = '<span class="grim-cantrip-inf">∞ À vontade</span>';
        } else if (isPactTier) {
          slotTrackerHtml =
            '<span class="grim-pact-chip' + (rem === 0 ? ' is-spent' : '') + '">' +
              (rem > 0 ? 'Usa Pacto (' + rem + '/' + max + ' • ' + prog.pactLevel + 'º)' : 'Pacto Esgotado (0/' + max + ')') +
            '</span>';
        } else if (prog.isManual) {
          const orbs = [];
          for (let i = 0; i < max; i++) {
            const avail = i < rem;
            orbs.push(
              '<button type="button" class="grim-slot-orb' + (avail ? ' is-avail' : ' is-spent') + '" data-orb-circle="' + c + '" data-orb-idx="' + i + '" title="' +
                (avail ? 'Disponível' : 'Gasto') +
              '"></button>'
            );
          }
          slotTrackerHtml =
            '<div class="grim-manual-slot-ctrl">' +
              '<button type="button" class="mini-btn grim-man-dec" data-man-c="' + c + '" title="Diminuir espaços">−</button>' +
              '<span class="grim-slot-num">' + rem + '/' + max + '</span>' +
              '<button type="button" class="mini-btn grim-man-inc" data-man-c="' + c + '" title="Aumentar espaços">+</button>' +
              '<div class="grim-orbs-wrap">' + orbs.join('') + '</div>' +
            '</div>';
        } else if (max > 0) {
          const orbs = [];
          for (let i = 0; i < max; i++) {
            const avail = i < rem;
            orbs.push(
              '<button type="button" class="grim-slot-orb' + (avail ? ' is-avail' : ' is-spent') + '" data-orb-circle="' + c + '" data-orb-idx="' + i + '" title="' +
                (avail ? 'Espaço disponível (clique para marcar gasto)' : 'Espaço gasto (clique para recuperar)') +
              '"></button>'
            );
          }
          slotTrackerHtml =
            '<div class="grim-orbs-wrap">' +
              orbs.join('') +
              '<span class="grim-slot-num">' + rem + '/' + max + '</span>' +
            '</div>';
        } else {
          slotTrackerHtml = '<span class="grim-locked-chip">Bloqueado neste nível</span>';
        }

        const cardsHtml = circleSpells.length
          ? '<div class="grim-menu-grid">' +
              circleSpells
                .map((sp) => {
                  // Opções de círculo disponíveis para conjurar esta magia
                  let castOptions = [];
                  if (isCantrip) {
                    castOptions = [0];
                  } else if (isPactTier) {
                    castOptions = [prog.pactLevel];
                  } else {
                    for (let lv = c; lv <= 9; lv++) {
                      if (lv === c || (prog.maxSlots[lv] || 0) > 0) {
                        castOptions.push(lv);
                      }
                    }
                  }

                  let chosenLvl = selectedUpcast.get(sp.id);
                  if (chosenLvl === undefined || !castOptions.includes(chosenLvl)) {
                    // Se o círculo base zerou mas existe círculo superior livre e a magia pode subir, mantém no base para mostrar bloqueio explícito (jogador escolhe se quer gastar superior)
                    chosenLvl = isPactTier ? prog.pactLevel : c;
                  }

                  const chosenRem = getRemainingForCircle(chosenLvl);
                  const canCastNow = isCantrip || chosenRem > 0;
                  const { formula } = computeScaledSpellFormula(sp, chosenLvl, st);

                  const metaBadge =
                    sp.action === 'atk'
                      ? 'Atq ' + fmtSigned(st.attackBonus) + (formula ? ' • ' + formula : '')
                      : sp.action === 'save'
                      ? 'CD ' + st.saveDc + ' ' + (sp.save || '') + (formula ? ' • ' + formula : '')
                      : sp.action === 'heal'
                      ? 'Cura ' + (formula || 'Total')
                      : sp.action === 'auto'
                      ? (formula || 'Auto')
                      : sp.duration;

                  const upSelectHtml =
                    !isCantrip && !isPactTier && castOptions.length > 1
                      ? '<select class="grim-upcast-sel" data-grim-up="' + escHtml(sp.id) + '" title="Escolher círculo do espaço">' +
                          castOptions
                            .map((lv) => {
                              const rLv = getRemainingForCircle(lv);
                              return (
                                '<option value="' + lv + '"' + (lv === chosenLvl ? ' selected' : '') + '>' +
                                  lv + 'º (' + rLv + ')' +
                                '</option>'
                              );
                            })
                            .join('') +
                        '</select>'
                      : '';

                  return (
                    '<div class="grim-spell-card' + (canCastNow ? '' : ' is-locked') + '">' +
                      '<button type="button" class="grim-spell-trigger" data-grim-cast="' + escHtml(sp.id) + '" data-grim-lvl="' + chosenLvl + '"' +
                        (canCastNow ? '' : ' disabled') +
                        ' title="' + (canCastNow ? 'Clique para conjurar ' + escHtml(sp.name) : 'Sem espaços disponíveis no ' + chosenLvl + 'º círculo') + '">' +
                        '<div class="grim-spell-head">' +
                          '<strong class="grim-spell-title">' + escHtml(sp.name) + '</strong>' +
                          (sp.concentration ? '<span class="spcat-flag-pill" title="Concentração">C</span>' : '') +
                          (sp.ritual ? '<span class="spcat-flag-pill is-ritual" title="Ritual">R</span>' : '') +
                        '</div>' +
                        '<span class="grim-spell-meta">' + escHtml(metaBadge) + '</span>' +
                        '<span class="grim-spell-foot">' +
                          (canCastNow
                            ? escHtml(sp.castingTime + ' • ' + sp.range)
                            : '🔒 Sem espaços no ' + chosenLvl + 'º círculo') +
                        '</span>' +
                      '</button>' +
                      '<div class="grim-spell-side">' +
                        upSelectHtml +
                        '<button type="button" class="mini-btn grim-spell-rem" data-grim-del="' + escHtml(sp.id) + '" title="Remover do grimório">' +
                          getUiIcon('close', 11) +
                        '</button>' +
                      '</div>' +
                    '</div>'
                  );
                })
                .join('') +
            '</div>'
          : '<p class="hint-text grim-empty-circle">Nenhuma magia adicionada neste círculo. Clique em <strong>+</strong> para escolher no Catálogo.</p>';

        return (
          '<div class="dnd-card grim-circle-card' + (isBlockedCircle ? ' is-exhausted' : '') + '">' +
            '<div class="grim-circle-head">' +
              '<div class="grim-circle-title-wrap">' +
                '<strong>' + (isCantrip ? 'Truques' : c + 'º Círculo' + (isArcanum ? ' (Arcana Mística)' : '')) + '</strong>' +
                (isBlockedCircle && max > 0 ? '<span class="grim-lock-badge">Bloqueado</span>' : '') +
              '</div>' +
              '<div class="grim-circle-right">' +
                slotTrackerHtml +
                '<button type="button" class="mini-btn grim-add-circle-btn" data-grim-add="' + c + '" title="Adicionar magia de ' + (isCantrip ? 'Truque' : c + 'º círculo') + '">' +
                  getUiIcon('plus', 11) +
                '</button>' +
              '</div>' +
            '</div>' +
            cardsHtml +
          '</div>'
        );
      })
      .join('');

    container.innerHTML =
      '<div class="dnd-card grim-top-bar">' +
        '<div class="grim-top-stats">' +
          '<span class="mini-badge spcat-stats-pill">' + escHtml(prog.classLabel) + ' Nv ' + st.level + '</span>' +
          '<span class="mini-badge">CD ' + st.saveDc + '</span>' +
          '<span class="mini-badge">Atq ' + fmtSigned(st.attackBonus) + ' (' + st.abilityShort + ')</span>' +
          '<span class="hint-text">' + escHtml(limitsParts.join(' • ')) + '</span>' +
        '</div>' +
        '<div class="grim-top-actions">' +
          '<button type="button" class="dnd-auto-ac-pill' + (!prog.isManual ? ' is-auto' : '') + '" id="grim-mode-btn" title="Alternar entre progressão oficial do livro e espaços manuais">' +
            (prog.isManual ? 'Manual' : 'Auto (Livro)') +
          '</button>' +
          (prog.isPactMagic
            ? '<button type="button" class="btn btn-secondary btn-sm" id="grim-short-rest" title="Recupera os espaços de Pacto do Bruxo">Desc. Curto</button>'
            : '') +
          '<button type="button" class="btn btn-secondary btn-sm" id="grim-long-rest" title="Restaura todos os espaços de magia">Descanso Longo</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="grim-open-cat">' + getUiIcon('plus', 11) + '<span>Catálogo</span></button>' +
        '</div>' +
      '</div>' +
      pactBarHtml +
      levelLockNotice +
      '<div class="grim-circles-stack">' + sectionsHtml + '</div>';

        // Alternar Auto (Livro) <-> Manual
    const modeBtn = container.querySelector('#grim-mode-btn');
    if (modeBtn) {
      modeBtn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        if (liveSb.mode !== 'manual') {
          for (let c = 1; c <= 9; c++) {
            liveSb.manualMaxSlots[c] = prog.isPactMagic && c === prog.pactLevel
              ? prog.pactMax
              : (prog.maxSlots[c] || 0);
          }
          liveSb.mode = 'manual';
          showToast('Grimório em modo Manual: use − e + para definir espaços em cada círculo.');
        } else {
          liveSb.mode = 'auto';
          showToast('Grimório em modo Automático (regras oficiais da classe).');
        }
        saveGrimoire();
        render();
      };
    }

        // Descanso Curto (Bruxo)
    const shortRestBtn = container.querySelector('#grim-short-rest');
    if (shortRestBtn) {
      shortRestBtn.onclick = () => {
        resetPinSpellSlots(pin, sceneId, 'short', container);
        selectedUpcast.clear();
        saveGrimoire();
        render();
        showToast('Descanso Curto: espaços de Pacto restaurados!');
      };
    }

    // Descanso Longo (todos os espaços)
    const longRestBtn = container.querySelector('#grim-long-rest');
    if (longRestBtn) {
      longRestBtn.onclick = () => {
        resetPinSpellSlots(pin, sceneId, 'long', container);
        selectedUpcast.clear();
        saveGrimoire();
        render();
        showToast('Descanso Longo: todos os espaços de magia restaurados!');
      };
    }

    // Abrir Catálogo completo filtrado para a classe
    const openCatBtn = container.querySelector('#grim-open-cat');
    if (openCatBtn) {
      openCatBtn.onclick = () => {
        openSpellCatalogModal({
          pin,
          sceneId,
          board,
          initialLevelFilter: 'all',
          initialClassFilter: prog.spellListCode || 'all',
          onAddSpell: (sp) => {
            if (!pin.spells.includes(sp.id)) {
              pin.spells.push(sp.id);
              saveGrimoire();
              render();
              showToast('"' + sp.name + '" adicionada ao grimório!');
            } else {
              showToast('"' + sp.name + '" já está no grimório.');
            }
          }
        });
      };
    }

    // Botão "+" de cada círculo (abre o Catálogo já filtrado naquele círculo e classe)
    container.querySelectorAll('[data-grim-add]').forEach((btn) => {
      btn.onclick = () => {
        const circle = btn.dataset.grimAdd;
        openSpellCatalogModal({
          pin,
          sceneId,
          board,
          initialLevelFilter: String(circle),
          initialClassFilter: prog.spellListCode || 'all',
          onAddSpell: (sp) => {
            if (!pin.spells.includes(sp.id)) {
              pin.spells.push(sp.id);
              saveGrimoire();
              render();
              showToast('"' + sp.name + '" adicionada ao grimório!');
            } else {
              showToast('"' + sp.name + '" já está no grimório.');
            }
          }
        });
      };
    });

    // Ajuste manual de espaços (− / +)
    container.querySelectorAll('.grim-man-dec').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const c = Number(btn.dataset.manC);
        const next = Math.max(0, (Number(liveSb.manualMaxSlots[c]) || 0) - 1);
        liveSb.manualMaxSlots[c] = next;
        liveSb.usedSlots[c] = Math.min(next, Math.max(0, Number(liveSb.usedSlots[c]) || 0));
        saveGrimoire();
        render();
      };
    });
    container.querySelectorAll('.grim-man-inc').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const c = Number(btn.dataset.manC);
        liveSb.manualMaxSlots[c] = Math.min(9, (Number(liveSb.manualMaxSlots[c]) || 0) + 1);
        saveGrimoire();
        render();
      };
    });

    // Clique manual nas bolinhas de espaço (para corrigir/ajustar rapidamente)
    container.querySelectorAll('[data-pact-orb]').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const idx = Number(btn.dataset.pactOrb);
        const rem = Math.max(0, prog.pactMax - (liveSb.pactUsed || 0));
        const nextRem = idx < rem ? idx : idx + 1;
        liveSb.pactUsed = Math.max(0, prog.pactMax - nextRem);
        saveGrimoire();
        render();
      };
    });
    container.querySelectorAll('[data-orb-circle]').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const c = Number(btn.dataset.orbCircle);
        const idx = Number(btn.dataset.orbIdx);
        const max = prog.maxSlots[c] || 0;
        const rem = Math.max(0, max - (Number(liveSb.usedSlots[c]) || 0));
        const nextRem = idx < rem ? idx : idx + 1;
        liveSb.usedSlots[c] = Math.max(0, max - nextRem);
        saveGrimoire();
        render();
      };
    });

    // Seletor de círculo superior em cada magia do cardápio
    container.querySelectorAll('[data-grim-up]').forEach((sel) => {
      sel.onchange = () => {
        selectedUpcast.set(sel.dataset.grimUp, Number(sel.value));
        render();
      };
    });

        // Atualiza rótulos dos contadores de espaço para exibir claramente "Usados: X/Y"
    container.querySelectorAll('.grim-circle-card').forEach((cardEl) => {
      const addBtn = cardEl.querySelector('[data-grim-add]');
      const c = Number(addBtn?.dataset.grimAdd);
      if (!c) return;
      const st = getPinCircleSlotStatus(pin, c);
      if (!st.tracked || st.max <= 0 || st.isPact) return;
      const numEl = cardEl.querySelector('.grim-slot-num');
      if (numEl) numEl.textContent = st.used + '/' + st.max + ' usados';
    });
    const pactNumEl = container.querySelector('.grim-pact-bar .grim-slot-num');
    if (pactNumEl && prog.isPactMagic && prog.pactMax > 0) {
      const pUsed = Math.min(prog.pactMax, Math.max(0, Number(sb.pactUsed) || 0));
      pactNumEl.textContent = pUsed + '/' + prog.pactMax + ' usados';
    }

    // CONJURAR DIRETAMENTE PELO CARDÁPIO (gasta o espaço e bloqueia ao zerar)
    container.querySelectorAll('[data-grim-cast]').forEach((btn) => {
      btn.onclick = () => {
        const sp = getSpellById(btn.dataset.grimCast);
        if (!sp) return;
        const castLvl = Number(btn.dataset.grimLvl) || 0;

        castSpellFromData(sp, {
          pin,
          sceneId,
          castLevel: castLvl,
          advMode: getRollMode(),
          secret: getSecret(),
          spendSlot: true,
          onSlotSpent: () => {
            saveGrimoire();
            render();
          }
        });
      };
    });

    // Remover magia do grimório
    container.querySelectorAll('[data-grim-del]').forEach((btn) => {
      btn.onclick = () => {
        const sid = btn.dataset.grimDel;
        pin.spells = (pin.spells || []).filter((id) => id !== sid);
        saveGrimoire();
        render();
      };
    });
  };

  // Mantém o Grimório sincronizado automaticamente se a magia for conjurada pelo Catálogo
  const onExternalSpellsUpdated = (ev) => {
    if (!container.isConnected) {
      window.removeEventListener('vtt:spells-updated', onExternalSpellsUpdated);
      return;
    }
    if (ev.detail?.pinId === pin.id) {
      render();
    }
  };
  window.addEventListener('vtt:spells-updated', onExternalSpellsUpdated);

  render();
  return { refresh: render };
}
// FIM DO SPELLS.JS
