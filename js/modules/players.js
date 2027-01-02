/**
 * Módulo Unificado de Personagens (Jogadores) e Ficha D&D 5e (2014) para Jogadores & NPCs.
 * - Criação Rápida (1 tela) para Jogadores.
 * - Pop-up Flutuante Unificado para Jogadores:
 *   1. Ficha 5e | 2. Inventário & Corpo Humano | 3. Diário | 4. Pin & Perfil
 * - Pop-up Flutuante para NPCs / Inimigos com a MESMA Ficha 5e + Inventário & Corpo Humano
 *   (incluindo Classes/Subclasses/Raças, CA Automática/Manual, DESV automático, Catálogo e rolagem oculta do Mestre).
 */

import {
  state,
  getSceneById,
  addPlayerPin,
  updatePin,
  removePin,
  getPinCombatIndex,
  setSelectedPin,
  setActivePlayerPin
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';
import { attachColorPicker } from './colorpicker.js';
import { renderIconPicker, getIconMarkup, getDefaultIconForPin, getUiIcon } from './icons.js';
import { DND_SIZES } from './npcs.js';
import { openDocumentViewer } from './documents.js';
import { rollD20ToChat, rollFormulaToChat, rollMacroToChat } from './chat.js';
import {
  DND_RACES,
  DND_CLASSES,
  getClassById,
  getRaceById,
  getSubclassById,
  resolveSheetClassAndRace,
  computeStrictDnd5eAc,
  getRollRuleModifiers,
  mountDamageAffinitiesPanel
} from './dnd5e.js';
import {
  BODY_SLOTS,
  ensureEquipmentMap,
  getItemHands,
  getItemSlotLabel,
  canEquipItemInSlot,
  getCompatibleSlotsForItem,
  getItemBodySlot,
  getItemEquippedLocationLabel,
  isItemEquipped,
  canItemAttack,
    getPreferredSlotForItem,
  getItemLightConfig,
  formatLightLabel,
  equipItemToBodySlot,
  unequipBodySlot,
  unequipItemFromBody,
  computeItemAttackStats,
  computeEquippedAc,
  triggerEquippedItemAttack,
  isHealingConsumableItem,
  useHealingConsumableItem,
  openCatalogModal
} from './catalog.js';

import { dropLightItemToScene } from './lighting.js';
import { dropBagItemToScene } from './items.js';
import {
  mountGrimoireTab,
  isPinSpellcaster,
  ensureSpellbookData,
  resetPinSpellSlots
} from './spells.js';
import {
  mountClassFeaturesPanel,
  resetClassFeaturesOnRest,
  getPinFeatIds
} from './classFeatures.js';

const FLAME_ICON_SVG =
  '<svg class="ui-svg-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 2c.5 4-3 6.2-3 10a5 5 0 0 0 10 0c0-3.2-2.2-5.6-3.5-7-.2 1.6-1 2.7-2 3.2.2-2.1-.3-4.3-1.5-6.2z"/>' +
  '</svg>';
export const DND_ABILITIES = [
  { key: 'str', short: 'FOR', label: 'Força' },
  { key: 'dex', short: 'DES', label: 'Destreza' },
  { key: 'con', short: 'CON', label: 'Constituição' },
  { key: 'int', short: 'INT', label: 'Inteligência' },
  { key: 'wis', short: 'SAB', label: 'Sabedoria' },
  { key: 'cha', short: 'CAR', label: 'Carisma' }
];

export const DND_SKILLS = [
  { key: 'acrobatics',     label: 'Acrobacia',         ab: 'dex' },
  { key: 'arcana',         label: 'Arcanismo',         ab: 'int' },
  { key: 'athletics',      label: 'Atletismo',         ab: 'str' },
  { key: 'performance',    label: 'Atuação',           ab: 'cha' },
  { key: 'deception',      label: 'Enganação',         ab: 'cha' },
  { key: 'stealth',        label: 'Furtividade',       ab: 'dex' },
  { key: 'history',        label: 'História',          ab: 'int' },
  { key: 'intimidation',   label: 'Intimidação',       ab: 'cha' },
  { key: 'insight',        label: 'Intuição',          ab: 'wis' },
  { key: 'investigation',  label: 'Investigação',      ab: 'int' },
  { key: 'animalHandling', label: 'Lidar com Animais', ab: 'wis' },
  { key: 'medicine',       label: 'Medicina',          ab: 'wis' },
  { key: 'nature',         label: 'Natureza',          ab: 'int' },
  { key: 'perception',     label: 'Percepção',         ab: 'wis' },
  { key: 'persuasion',     label: 'Persuasão',         ab: 'cha' },
  { key: 'sleightOfHand',  label: 'Prestidigitação',   ab: 'dex' },
  { key: 'religion',       label: 'Religião',          ab: 'int' },
  { key: 'survival',       label: 'Sobrevivência',     ab: 'wis' }
];

export function createDefaultDnd5eSheet() {
  return {
    system: 'dnd5e-2014',
    classId: '',
    className: '',
    subclassId: '',
    subclassName: '',
    level: 1,
    raceId: '',
    race: '',
    background: '',
    alignment: '',
    xp: 0,
    speed: '9m',
    tempHp: 0,
    hitDice: '1d8',
    inspiration: false,
    initMisc: 0,
    autoAc: true,
    acMiscBonus: 0,
    darkvision: { mode: 'auto', enabled: false, range: 18 },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: { str: false, dex: false, con: false, int: false, wis: false, cha: false },
    skills: {},
    deathSaves: { success: 0, fail: 0 },
    proficiencies: '',
    features: '',
    classFeatures: {}
  };
}

function normalizeRaceKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getAutoDarkvisionFromRace(sheet) {
  if (!sheet) return { enabled: false, range: 0, source: 'Sem raça' };
  const raceObj = getRaceById(sheet.raceId);
  const idNorm = normalizeRaceKey(sheet.raceId);
  const nameNorm = normalizeRaceKey(sheet.race || raceObj?.name || '');
  const traitsNorm = normalizeRaceKey(raceObj?.traits || '');
  const sourceLabel = raceObj?.name || sheet.race || 'Raça';

  // Drow / Elfo Negro tem Visão no Escuro Superior (36m / 120 pés)
  if (nameNorm.includes('drow') || nameNorm.includes('elfo negro') || traitsNorm.includes('36m')) {
    return { enabled: true, range: 36, source: sourceLabel };
  }

  // Detecta pelos traços oficiais cadastrados no dnd5e.js
  if (traitsNorm.includes('visao no escuro')) {
    const match = traitsNorm.match(/visao no escuro[^\d]*(\d+(?:[.,]\d+)?)\s*m/);
    const parsed = match ? Number(match[1].replace(',', '.')) : 18;
    return {
      enabled: true,
      range: Number.isFinite(parsed) && parsed > 0 ? parsed : 18,
      source: sourceLabel
    };
  }

  // Regras oficiais D&D 5e (2014): 18m (60 pés)
  const races18m = [
    'anao', 'dwarf', 'elfo', 'elf', 'gnomo', 'gnome',
    'meio-elfo', 'half-elf', 'meio-orc', 'half-orc', 'tiefling', 'tiferino'
  ];
  if (races18m.some((k) => idNorm === k || nameNorm.includes(k))) {
    return { enabled: true, range: 18, source: sourceLabel };
  }

  return { enabled: false, range: 0, source: nameNorm ? sourceLabel : 'Sem raça' };
}

export function resolvePinDarkvision(pin) {
  const dv = pin?.sheet?.darkvision;
  const mode = dv?.mode === 'manual' ? 'manual' : 'auto';
  if (mode === 'manual') {
    const enabled = Boolean(dv?.enabled);
    const range = enabled ? Math.max(1.5, Number(dv?.range) || 18) : 0;
    return { mode: 'manual', enabled, range, source: 'Manual' };
  }
  const auto = getAutoDarkvisionFromRace(pin?.sheet);
  return { mode: 'auto', ...auto };
}

export function ensureDndSheetData(pin) {
  const def = createDefaultDnd5eSheet();
  if (!pin.sheet) {
    pin.sheet = def;
  } else {
    pin.sheet = {
      ...def,
      ...pin.sheet,
      darkvision: { ...def.darkvision, ...(pin.sheet.darkvision || {}) },
      abilities: { ...def.abilities, ...(pin.sheet.abilities || {}) },
      saves: { ...def.saves, ...(pin.sheet.saves || {}) },
      skills: { ...(pin.sheet.skills || {}) },
      deathSaves: { ...def.deathSaves, ...(pin.sheet.deathSaves || {}) },
      classFeatures:
        pin.sheet.classFeatures && typeof pin.sheet.classFeatures === 'object'
          ? pin.sheet.classFeatures
          : {}
    };
    if (pin.sheet.autoAc === undefined) pin.sheet.autoAc = true;
    resolveSheetClassAndRace(pin.sheet);
  }
  if (!Array.isArray(pin.macros)) pin.macros = [];
}

function ensurePlayerData(pin) {
  ensureDndSheetData(pin);
  if (!pin.bag) {
    pin.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
  } else {
    pin.bag.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...(pin.bag.coins || {}) };
        if (!Array.isArray(pin.bag.items)) pin.bag.items = [];
  }
  pin.bag.items.forEach((it) => {
    if (it && getItemLightConfig(it) && (!it.slotType || it.slotType === 'bag')) {
      it.slotType = 'hand';
      if (!it.hands) it.hands = 1;
    }
  });
  ensureEquipmentMap(pin);
  if (!pin.sprites) {
    pin.sprites = { front: null, back: null, left: null, right: null };
  }
    if (!Array.isArray(pin.journal)) pin.journal = [];
    ensureSpellbookData(pin);
}

function calcMod(score) {
  const n = Number(score);
  return Math.floor(((Number.isFinite(n) ? n : 10) - 10) / 2);
}

function calcProfBonus(level) {
  const lv = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  return Math.ceil(lv / 4) + 1;
}

function fmtSigned(n) {
  return n >= 0 ? '+' + n : String(n);
}

/**
 * Processa a Imagem para Conversa preservando transparência de .png.
 */
async function processDialogueImage(file) {
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao ler imagem.'));
      el.src = imgUrl;
    });

    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const id = 'media_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

    if (isPng && scale === 1 && file.size <= 700 * 1024) {
      return { id, blob: file, mimeType: 'image/png', width, height, originalSize: file.size, compressedSize: file.size };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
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

async function getMediaPreviewUrl(id) {
  if (!id) return null;
  const rec = await getMediaRecord(id);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

let activePlayerHubCleanup = null;

function getOrCreatePlayerPopupRoot() {
  let el = document.getElementById('player-hub-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'player-hub-popup';
    el.className = 'player-hub-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function acquireFloatingPopupRoot() {
  if (activePlayerHubCleanup) activePlayerHubCleanup();
  const root = getOrCreatePlayerPopupRoot();
  root.classList.remove('minimized', 'is-standalone-sheet');
  return root;
}
/**
 * Monta a Ficha Automática D&D 5e (2014) completa — idêntica para Jogadores e NPCs.
 * Todas as rolagens vão direto para o Chat & Dados 3D com rastreamento estrito de regras.
 */
export function mountDnd5eSheet({
  container,
  pin,
  sceneId,
  isNpc = false,
  getSecret = () => false,
  onPersist,
  onHeaderRefresh
}) {
  ensurePlayerData(pin);

  const classOptionsHtml =
    '<option value="">— Selecione a Classe —</option>' +
    DND_CLASSES.map((c) => '<option value="' + c.id + '">' + c.name + '</option>').join('');

  const raceOptionsHtml =
    '<option value="">— Selecione a Raça —</option>' +
    DND_RACES.map((r) => '<option value="' + r.id + '">' + r.name + '</option>').join('');

  const featuresLabel = isNpc
    ? 'Características, Ações & Traços'
    : 'Características, Talentos & Traços';

    container.innerHTML =
    '<!-- ZONA 1: VIDA, DESCANSO & VITAIS DE COMBATE -->' +
    '<div class="dnd-hp-panel dnd-hp-compact">' +
      '<div class="dnd-hp-top-grid">' +
        '<div class="dnd-hp-pair">' +
          '<span class="dnd-mini-lbl">PV (Atual / Máx)</span>' +
          '<div class="dnd-hp-slash-row">' +
            '<input class="modal-input" id="sh-hp" type="number" min="0" max="9999" title="HP Atual" />' +
            '<span class="dnd-hp-slash">/</span>' +
            '<input class="modal-input" id="sh-maxhp" type="number" min="1" max="9999" title="HP Máximo" />' +
          '</div>' +
        '</div>' +
        '<label class="dnd-hp-mini-field">' +
          '<span class="dnd-mini-lbl">Temp.</span>' +
          '<input class="modal-input" id="sh-temphp" type="number" min="0" max="9999" />' +
        '</label>' +
        '<div class="dnd-hp-mini-field dnd-hd-field">' +
          '<span class="dnd-mini-lbl">Dado Vida</span>' +
          '<div class="dnd-inline-roll">' +
            '<input class="modal-input" id="sh-hitdice" type="text" placeholder="1d10" />' +
            '<button type="button" class="mini-btn" id="sh-hitdice-roll" title="Rolar Dado de Vida no Chat">' + getUiIcon('d20', 12) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="dnd-hp-rest-actions">' +
          '<button type="button" class="btn btn-secondary btn-sm" id="sh-short-rest" title="Descanso Curto: restaura espaços de Pacto (Bruxo)">Curto</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="sh-long-rest" title="Descanso Longo: PV ao máximo, zera morte e recupera espaços de magia">Longo</button>' +
          '<button type="button" class="mini-btn dnd-death-toggle-btn" id="sh-death-toggle" title="Testes contra a Morte (abre automaticamente com 0 PV)">☠</button>' +
        '</div>' +
      '</div>' +
      '<div class="dnd-death-row hidden" id="sh-death-row">' +
        '<div class="dnd-death-group">' +
          '<span>Sucessos</span>' +
          '<div class="death-dots" id="sh-ds-success"></div>' +
        '</div>' +
        '<div class="dnd-death-group">' +
          '<span>Falhas</span>' +
          '<div class="death-dots" id="sh-ds-fail"></div>' +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="sh-death-roll" title="Rolar Teste contra a Morte (d20)">' +
          getUiIcon('d20', 12) + '<span>Rolar Morte</span>' +
        '</button>' +
      '</div>' +
    '</div>' +

    '<div class="dnd-vitals-strip dnd-vitals-compact">' +
      '<div class="dnd-stat-box dnd-ac-box">' +
        '<div class="dnd-ac-head-row">' +
          '<span class="dnd-stat-label">CA</span>' +
          '<button type="button" class="dnd-auto-ac-pill" id="sh-ac-auto-toggle" title="Alternar CA Automática / Manual">Auto</button>' +
        '</div>' +
        '<input class="dnd-stat-input" id="sh-ac" type="number" min="0" max="99" />' +
      '</div>' +
      '<button type="button" class="dnd-stat-box dnd-stat-roll" id="sh-init-roll" title="Rolar Iniciativa no Chat">' +
        '<span class="dnd-stat-label">' + getUiIcon('d20', 11) + ' Inic.</span>' +
        '<strong class="dnd-stat-big" id="sh-init-val">+0</strong>' +
      '</button>' +
      '<div class="dnd-stat-box">' +
        '<span class="dnd-stat-label">Desloc.</span>' +
        '<input class="dnd-stat-input" id="sh-speed" type="text" placeholder="9m" />' +
      '</div>' +
      '<div class="dnd-stat-box">' +
        '<span class="dnd-stat-label">Prof.</span>' +
        '<strong class="dnd-stat-big" id="sh-prof-val">+2</strong>' +
      '</div>' +
      '<div class="dnd-stat-box">' +
        '<span class="dnd-stat-label">Perc.</span>' +
        '<strong class="dnd-stat-big" id="sh-passive-perc">10</strong>' +
      '</div>' +
      '<label class="dnd-stat-box dnd-insp-box">' +
        '<span class="dnd-stat-label">Insp.</span>' +
        '<input type="checkbox" id="sh-inspiration" />' +
      '</label>' +
    '</div>' +

    '<div class="dnd-status-bar">' +
      '<div class="dnd-status-pills">' +
        '<button type="button" class="dnd-meta-pill" id="sh-pill-ac" title="Clique para ver regra de CA, bônus extra e Classe/Raça">CA Auto</button>' +
        '<button type="button" class="dnd-meta-pill" id="sh-pill-dv" title="Clique para configurar Visão no Escuro">Visão: Off</button>' +
      '</div>' +
      '<div class="dnd-roll-mode-group">' +
        '<button type="button" class="dnd-roll-mode-btn active" data-rmode="normal" title="Rolagem Normal">Normal</button>' +
        '<button type="button" class="dnd-roll-mode-btn" data-rmode="adv" title="Vantagem">Vant.</button>' +
        '<button type="button" class="dnd-roll-mode-btn" data-rmode="dis" title="Desvantagem">Desv.</button>' +
      '</div>' +
    '</div>' +
    '<div id="sh-ac-alerts" class="dnd-ac-alerts"></div>' +

    '<!-- ZONA 2: ATRIBUTOS, ATAQUES, RESISTÊNCIAS & PERÍCIAS -->' +
    '<div class="dnd-abilities-grid dnd-abilities-compact" id="sh-abilities-grid"></div>' +

    '<div class="dnd-card dnd-attacks-card">' +
      '<div class="dnd-card-title dnd-title-spread">' +
        '<span>Ataques &amp; Macros</span>' +
        '<button type="button" class="mini-btn" id="sh-atk-form-toggle" title="Adicionar ataque ou macro manual">+ Macro</button>' +
      '</div>' +
      '<div id="sh-equipped-attacks" class="macro-roll-list equipped-atk-list"></div>' +
      '<div id="sh-attacks-list" class="macro-roll-list"></div>' +
      '<div class="dnd-quick-atk hidden" id="sh-quick-atk-box">' +
        '<input class="modal-input" id="sh-atk-name" type="text" placeholder="Ataque / Magia" />' +
        '<input class="modal-input" id="sh-atk-form" type="text" placeholder="1d20+5" />' +
        '<input class="modal-input" id="sh-atk-dmg" type="text" placeholder="1d8+3" />' +
        '<button type="button" class="btn btn-primary btn-sm" id="sh-atk-add" title="Adicionar ataque ou macro">' + getUiIcon('plus', 12) + '<span>Salvar</span></button>' +
      '</div>' +
    '</div>' +

    '<div id="sh-class-features-mount"></div>' +

    '<div class="dnd-card dnd-saves-card">' +
      '<div class="dnd-card-title">Testes de Resistência</div>' +
      '<div id="sh-saves-list" class="dnd-check-list dnd-saves-grid"></div>' +
    '</div>' +

    '<div class="dnd-card dnd-skills-card">' +
      '<div class="dnd-card-title dnd-title-spread">' +
        '<span>Perícias</span>' +
        '<span class="hint-text" style="font-size:10px;font-weight:500;">bolinha: prof. / 2×</span>' +
      '</div>' +
      '<div id="sh-skills-list" class="dnd-check-list dnd-skills-grid"></div>' +
    '</div>' +

    '<!-- ZONA 3: CONSTRUÇÃO, REGRAS & ANOTAÇÕES (RECOLHIDAS) -->' +
    '<details class="dnd-extra-details" id="sh-build-details">' +
      '<summary>Classe, Raça, Nível, Regras de CA &amp; Visão no Escuro</summary>' +
      '<div class="dnd-header-grid dnd-header-compact" style="margin-top:6px;">' +
        '<label class="field">' +
          '<span>Classe</span>' +
          '<select class="modal-select" id="sh-class-select">' + classOptionsHtml + '</select>' +
          '<input class="modal-input dnd-custom-inline hidden" id="sh-class-custom" type="text" placeholder="Classe personalizada" />' +
        '</label>' +
        '<label class="field">' +
          '<span id="sh-subclass-label">Subclasse</span>' +
          '<select class="modal-select" id="sh-subclass-select"></select>' +
          '<input class="modal-input dnd-custom-inline hidden" id="sh-subclass-custom" type="text" placeholder="Subclasse personalizada" />' +
        '</label>' +
        '<label class="field">' +
          '<span>Raça</span>' +
          '<select class="modal-select" id="sh-race-select">' + raceOptionsHtml + '</select>' +
          '<input class="modal-input dnd-custom-inline hidden" id="sh-race-custom" type="text" placeholder="Raça personalizada" />' +
        '</label>' +
        '<label class="field">' +
          '<span>' + (isNpc ? 'Nv / ND' : 'Nível') + '</span>' +
          '<input class="modal-input" id="sh-level" type="number" min="1" max="20" />' +
        '</label>' +
      '</div>' +
      '<div class="dnd-extra-grid">' +
        '<label class="field">' +
          '<span>Antecedente</span>' +
          '<input class="modal-input" id="sh-bg" type="text" placeholder="Ex.: Soldado, Acólito" />' +
        '</label>' +
        '<label class="field">' +
          '<span>Tendência</span>' +
          '<input class="modal-input" id="sh-align" type="text" placeholder="Ex.: Neutro e Bom" />' +
        '</label>' +
        '<label class="field">' +
          '<span>XP</span>' +
          '<input class="modal-input" id="sh-xp" type="number" min="0" />' +
        '</label>' +
      '</div>' +
      '<div class="dnd-ac-rule-box" id="sh-ac-rule-box">' +
        '<div class="dnd-ac-rule-top">' +
          '<div class="dnd-ac-rule-info">' +
            '<strong id="sh-ac-formula-lbl">CA Automática</strong>' +
            '<span class="hint-text" id="sh-ac-prof-lbl"></span>' +
          '</div>' +
          '<label class="dnd-ac-misc-wrap" title="Bônus extra de CA (ex.: Estilo Defesa +1, Escudo da Fé +2)">' +
            '<span>+Extra</span>' +
            '<input type="number" id="sh-ac-misc" min="-10" max="20" value="0" />' +
          '</label>' +
        '</div>' +
        '<div id="sh-race-trait-line" class="dnd-race-trait-line"></div>' +
      '</div>' +
      '<div class="dnd-dv-bar" id="sh-dv-bar">' +
        '<div class="dnd-dv-head">' +
          '<span class="dnd-dv-title">' + getUiIcon('eye', 12) + '<span>Visão no Escuro</span></span>' +
          '<button type="button" class="dnd-auto-ac-pill" id="sh-dv-mode-toggle" title="Alternar entre detecção automática pela Raça ou controle Manual">Auto (Raça)</button>' +
        '</div>' +
        '<div class="dnd-dv-controls">' +
          '<span class="hint-text dnd-dv-auto-status" id="sh-dv-auto-status"></span>' +
          '<div class="dnd-dv-manual-row hidden" id="sh-dv-manual-row">' +
            '<label class="dnd-dv-chk-lbl"><input type="checkbox" id="sh-dv-enabled" /><span>Ativa</span></label>' +
            '<input class="modal-input dnd-dv-range" id="sh-dv-range" type="number" min="1.5" max="90" step="1.5" value="18" />' +
            '<span class="hint-text">m</span>' +
            '<button type="button" class="mini-btn dnd-dv-preset" data-dv="18" title="18m (60 pés — padrão)">18m</button>' +
            '<button type="button" class="mini-btn dnd-dv-preset" data-dv="36" title="36m (120 pés — superior)">36m</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<label class="checkbox-row" style="margin-top:6px;" title="Libera a aba Grimório mesmo para classes não mágicas">' +
        '<input type="checkbox" id="sh-manual-grimoire" />' +
        '<span>Habilitar subaba Grimório manualmente</span>' +
      '</label>' +
    '</details>' +

    '<details class="dnd-extra-details" id="sh-notes-details">' +
      '<summary>Proficiências, Idiomas &amp; ' + featuresLabel + '</summary>' +
      '<div class="dnd-columns-2" style="margin-top:6px;">' +
        '<label class="field">' +
          '<span>Idiomas &amp; Proficiências</span>' +
          '<textarea class="modal-textarea" id="sh-proficiencies" rows="3" placeholder="Armas simples, armaduras leves, Comum, Élfico..."></textarea>' +
        '</label>' +
        '<label class="field">' +
          '<span>' + featuresLabel + '</span>' +
          '<textarea class="modal-textarea" id="sh-features" rows="3" placeholder="Visão no Escuro, Ataque Múltiplo, Retomar Fôlego..."></textarea>' +
        '</label>' +
      '</div>' +
    '</details>';

  const q = (sel) => container.querySelector(sel);
  const clsSel = q('#sh-class-select');
  const clsCust = q('#sh-class-custom');
  const subSel = q('#sh-subclass-select');
  const subCust = q('#sh-subclass-custom');
  const subLbl = q('#sh-subclass-label');
  const raceSel = q('#sh-race-select');
  const raceCust = q('#sh-race-custom');
  const acMiscInp = q('#sh-ac-misc');
  const acAutoBtn = q('#sh-ac-auto-toggle');

  const shLevel = q('#sh-level');
  const shBg = q('#sh-bg');
  const shAlign = q('#sh-align');
  const shXp = q('#sh-xp');
  const shAc = q('#sh-ac');
  const shSpeed = q('#sh-speed');
  const shInsp = q('#sh-inspiration');
  const shHp = q('#sh-hp');
  const shMaxHp = q('#sh-maxhp');
  const shTempHp = q('#sh-temphp');
  const shHitDice = q('#sh-hitdice');
  const shProfText = q('#sh-proficiencies');
  const shFeatures = q('#sh-features');

  shLevel.value = pin.sheet.level || 1;
  shBg.value = pin.sheet.background || '';
  shAlign.value = pin.sheet.alignment || '';
  shXp.value = pin.sheet.xp || 0;
  shAc.value = pin.ac ?? 12;
  shSpeed.value = pin.sheet.speed || '9m';
  shInsp.checked = Boolean(pin.sheet.inspiration);
  shHp.value = pin.hp ?? 20;
  shMaxHp.value = pin.maxHp ?? 20;
  shTempHp.value = pin.sheet.tempHp || 0;
  shHitDice.value = pin.sheet.hitDice || '1d8';
  shProfText.value = pin.sheet.proficiencies || '';
  shFeatures.value = pin.sheet.features || '';

  let sheetRollMode = 'normal';
  let classFeaturesHandle = null;
  container.querySelectorAll('.dnd-roll-mode-btn').forEach((btn) => {
    btn.onclick = () => {
      sheetRollMode = btn.dataset.rmode || 'normal';
      container.querySelectorAll('.dnd-roll-mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
    };
  });

  const emitSheetStats = () => {
    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: {
          sceneId,
          pinId: pin.id,
          hp: pin.hp,
          maxHp: pin.maxHp,
          ac: pin.ac
        }
      })
    );
  };

  // Marca visualmente todos os testes sob Desvantagem automática (FOR/DES, Furtividade, Iniciativa)
  function syncRollRuleBadges() {
    const applyBadge = (el, ruleCtx, defaultTitle) => {
      if (!el) return;
      const mods = getRollRuleModifiers(pin, { ...ruleCtx, manualMode: 'normal' });
      el.classList.toggle('dnd-has-auto-dis', mods.hasAutoDis);
      const oldTag = el.querySelector('.dnd-auto-dis-tag');
      if (oldTag) oldTag.remove();

      if (mods.hasAutoDis) {
        const tag = document.createElement('span');
        tag.className = 'dnd-auto-dis-tag';
        tag.textContent = 'DESV';
        el.appendChild(tag);
        el.title = 'Desvantagem automática: ' + mods.autoDisReasons.join(' + ');
      } else if (mods.situationalHints.length > 0) {
        el.title = defaultTitle + ' • ' + mods.situationalHints[0];
      } else {
        el.title = defaultTitle;
      }
    };

    applyBadge(q('#sh-init-roll'), { kind: 'initiative', ability: 'dex' }, 'Rolar Iniciativa no Chat');

    DND_ABILITIES.forEach((ab) => {
      applyBadge(q('#sh-mod-' + ab.key), { kind: 'ability', ability: ab.key }, 'Rolar teste de ' + ab.label);
      applyBadge(q('#sh-save-roll-' + ab.key), { kind: 'save', ability: ab.key }, 'Rolar resistência de ' + ab.label);
    });

    DND_SKILLS.forEach((sk) => {
      applyBadge(
        q('#sh-sk-roll-' + sk.key),
        { kind: 'skill', ability: sk.ab, skillKey: sk.key },
        'Rolar ' + sk.label
      );
    });
  }

  // Rastreamento Automático Estrito da CA (para Jogadores e NPCs)
  function syncAutoAc(shouldPersist = false) {
    const acData = computeStrictDnd5eAc(pin);
    const isAuto = pin.sheet.autoAc !== false;

    if (acAutoBtn) {
      acAutoBtn.textContent = isAuto ? 'Auto' : 'Manual';
      acAutoBtn.classList.toggle('is-auto', isAuto);
    }
    shAc.readOnly = isAuto;
    shAc.classList.toggle('is-auto-locked', isAuto);

    const formulaLbl = q('#sh-ac-formula-lbl');
    if (formulaLbl) {
      formulaLbl.textContent =
        (isAuto ? 'CA ' + acData.total : 'CA Manual (' + (pin.ac ?? 10) + ') • Regra: ' + acData.total) +
        ' = ' +
        acData.formulaText;
    }

    const profLbl = q('#sh-ac-prof-lbl');
    if (profLbl) {
      profLbl.textContent =
        'Regra ativa: ' + acData.sourceLabel + ' • Proficiências: ' + acData.proficiencies.label;
    }

    const alertsBox = q('#sh-ac-alerts');
    if (alertsBox) {
      alertsBox.innerHTML = '';
      acData.warnings.forEach((w) => {
        const div = document.createElement('div');
        div.className = 'dnd-rule-alert is-warn';
        div.textContent = '⚠ ' + w;
        alertsBox.appendChild(div);
      });
      acData.notes.forEach((n) => {
        const div = document.createElement('div');
        div.className = 'dnd-rule-alert is-note';
        div.textContent = '• ' + n;
        alertsBox.appendChild(div);
      });
    }

    const traitLine = q('#sh-race-trait-line');
    if (traitLine) {
      const raceObj = getRaceById(pin.sheet.raceId);
      traitLine.textContent = raceObj && raceObj.id !== 'custom' ? raceObj.name + ': ' + raceObj.traits : '';
      traitLine.style.display = traitLine.textContent ? '' : 'none';
    }

    if (isAuto && Number(pin.ac) !== acData.total) {
      pin.ac = acData.total;
      shAc.value = acData.total;
      if (shouldPersist) {
        onPersist({ ac: acData.total });
        emitSheetStats();
      }
    } else if (isAuto) {
      shAc.value = acData.total;
    }

    const acPill = q('#sh-pill-ac');
    if (acPill) {
      const misc = Number(pin.sheet.acMiscBonus) || 0;
      acPill.textContent =
        (isAuto ? 'CA Auto' : 'CA Manual') + (misc !== 0 ? ' (' + fmtSigned(misc) + ')' : '');
      acPill.title = acData.formulaText + ' • Clique para ajustar regras/classe';
    }

    syncDeathSavesVisibility();
    syncRollRuleBadges();
    renderEquippedAttacks();
  }

  const populateSubclasses = () => {
    const clsObj = getClassById(pin.sheet.classId);
    if (subLbl) {
      subLbl.textContent =
        clsObj && !clsObj.isCustom
          ? clsObj.subclassTitle + ' (Nv ' + clsObj.subclassLevel + ')'
          : 'Subclasse';
    }

    if (!clsObj) {
      subSel.innerHTML = '<option value="">— Escolha uma Classe primeiro —</option>';
      subSel.disabled = true;
      subCust.classList.add('hidden');
      return;
    }

    subSel.disabled = false;
    if (clsObj.isCustom) {
      subSel.innerHTML =
        '<option value="">— Sem subclasse —</option>' +
        '<option value="custom">Personalizada...</option>';
    } else {
      subSel.innerHTML =
        '<option value="">— Selecione (' + clsObj.subclassTitle + ') —</option>' +
        clsObj.subclasses.map((s) => '<option value="' + s.id + '">' + s.name + '</option>').join('') +
        '<option value="custom">Personalizada...</option>';
    }

    const valid =
      pin.sheet.subclassId === 'custom' ||
      (clsObj.subclasses || []).some((s) => s.id === pin.sheet.subclassId);
    subSel.value = valid ? pin.sheet.subclassId : '';
    subCust.classList.toggle('hidden', subSel.value !== 'custom');
    subCust.value = pin.sheet.subclassName || '';
  };

  clsSel.value = pin.sheet.classId || '';
  clsCust.value = pin.sheet.className || '';
  clsCust.classList.toggle('hidden', clsSel.value !== 'custom');

  raceSel.value = pin.sheet.raceId || '';
  raceCust.value = pin.sheet.race || '';
  raceCust.classList.toggle('hidden', raceSel.value !== 'custom');

  acMiscInp.value = pin.sheet.acMiscBonus || 0;
  populateSubclasses();

  clsSel.onchange = () => {
    const nextId = clsSel.value;
    pin.sheet.classId = nextId;
    pin.sheet.subclassId = '';
    pin.sheet.subclassName = '';

    const clsObj = getClassById(nextId);
    clsCust.classList.toggle('hidden', nextId !== 'custom');

    if (clsObj && !clsObj.isCustom) {
      pin.sheet.className = clsObj.name;
      const lv = Math.max(1, Number(pin.sheet.level) || 1);
      pin.sheet.hitDice = lv + 'd' + clsObj.hitDie;
      shHitDice.value = pin.sheet.hitDice;

      DND_ABILITIES.forEach((ab) => {
        pin.sheet.saves[ab.key] = clsObj.saves.includes(ab.key);
      });
      recalcSheetDom();
    } else if (!nextId) {
      pin.sheet.className = '';
    } else {
      pin.sheet.className = clsCust.value.trim() || 'Personalizada';
    }

    populateSubclasses();
    onHeaderRefresh?.();
    syncAutoAc(true);
    onPersist({ ac: pin.ac });
  };

  clsCust.oninput = () => {
    pin.sheet.className = clsCust.value;
    onHeaderRefresh?.();
    onPersist();
  };

  subSel.onchange = () => {
    const sid = subSel.value;
    pin.sheet.subclassId = sid;
    subCust.classList.toggle('hidden', sid !== 'custom');
    const subObj = getSubclassById(pin.sheet.classId, sid);
    if (subObj) {
      pin.sheet.subclassName = subObj.name;
    } else if (sid === 'custom') {
      pin.sheet.subclassName = subCust.value.trim();
    } else {
      pin.sheet.subclassName = '';
    }
    classFeaturesHandle?.refresh();
    onHeaderRefresh?.();
    syncAutoAc(true);
    onPersist({ ac: pin.ac });
  };

  subCust.oninput = () => {
    pin.sheet.subclassName = subCust.value;
    onHeaderRefresh?.();
    onPersist();
  };

    const dvModeBtn = q('#sh-dv-mode-toggle');
  const dvAutoStatus = q('#sh-dv-auto-status');
  const dvManualRow = q('#sh-dv-manual-row');
  const dvEnabledChk = q('#sh-dv-enabled');
  const dvRangeInp = q('#sh-dv-range');

  const syncDarkvisionUI = () => {
    if (!pin.sheet.darkvision) {
      pin.sheet.darkvision = { mode: 'auto', enabled: false, range: 18 };
    }
    const dv = pin.sheet.darkvision;
    const isAuto = dv.mode !== 'manual';
    const resolved = resolvePinDarkvision(pin);

    if (dvModeBtn) {
      dvModeBtn.textContent = isAuto ? 'Auto (Raça)' : 'Manual';
      dvModeBtn.classList.toggle('is-auto', isAuto);
    }
    if (dvAutoStatus) {
      dvAutoStatus.classList.toggle('hidden', !isAuto);
      if (isAuto) {
        const rangeTxt = String(resolved.range).replace('.', ',');
        dvAutoStatus.textContent = resolved.enabled
          ? 'Ativa • ' + rangeTxt + 'm (' + resolved.source + ')'
          : 'Desativada (' + resolved.source + ')';
        dvAutoStatus.classList.toggle('is-dv-on', resolved.enabled);
      }
    }
    if (dvManualRow) {
      dvManualRow.classList.toggle('hidden', isAuto);
    }
    if (dvEnabledChk) dvEnabledChk.checked = Boolean(dv.enabled);
      if (dvRangeInp) {
      dvRangeInp.value = dv.range || 18;
      dvRangeInp.disabled = !dv.enabled;
    }
    const dvPill = q('#sh-pill-dv');
    if (dvPill) {
      const rTxt = String(resolved.range).replace('.', ',');
      dvPill.innerHTML =
        getUiIcon('eye', 11) +
        '<span>' +
        (resolved.enabled ? rTxt + 'm' : 'Sem Visão') +
        '</span>';
      dvPill.classList.toggle('is-on', resolved.enabled);
    }
  };

  if (dvModeBtn) {
    dvModeBtn.onclick = () => {
      const cur = pin.sheet.darkvision || { mode: 'auto', enabled: false, range: 18 };
      if (cur.mode !== 'manual') {
        const auto = getAutoDarkvisionFromRace(pin.sheet);
        pin.sheet.darkvision = {
          mode: 'manual',
          enabled: auto.enabled,
          range: auto.range || 18
        };
      } else {
        pin.sheet.darkvision = { ...cur, mode: 'auto' };
      }
      syncDarkvisionUI();
      onPersist();
    };
  }
  if (dvEnabledChk) {
    dvEnabledChk.onchange = () => {
      pin.sheet.darkvision = {
        ...(pin.sheet.darkvision || {}),
        mode: 'manual',
        enabled: dvEnabledChk.checked,
        range: Math.max(1.5, Number(dvRangeInp?.value) || 18)
      };
      syncDarkvisionUI();
      onPersist();
    };
  }
  if (dvRangeInp) {
    dvRangeInp.oninput = () => {
      pin.sheet.darkvision = {
        ...(pin.sheet.darkvision || {}),
        mode: 'manual',
        enabled: Boolean(dvEnabledChk?.checked),
        range: Math.max(1.5, Math.min(90, Number(dvRangeInp.value) || 18))
      };
      onPersist();
    };
  }
  container.querySelectorAll('.dnd-dv-preset').forEach((btn) => {
    btn.onclick = () => {
      const val = Number(btn.dataset.dv) || 18;
      pin.sheet.darkvision = { mode: 'manual', enabled: true, range: val };
      syncDarkvisionUI();
      onPersist();
    };
  });
  syncDarkvisionUI();

  raceSel.onchange = () => {
    const rid = raceSel.value;
    pin.sheet.raceId = rid;
    raceCust.classList.toggle('hidden', rid !== 'custom');
    const rObj = getRaceById(rid);
    if (rObj && rid !== 'custom') {
      pin.sheet.race = rObj.name;
      pin.sheet.speed = rObj.speed;
      shSpeed.value = rObj.speed;
    } else if (!rid) {
      pin.sheet.race = '';
    } else {
      pin.sheet.race = raceCust.value.trim();
    }
    syncDarkvisionUI();
    syncAutoAc(true);
    onPersist({ ac: pin.ac });
  };

  raceCust.oninput = () => {
    pin.sheet.race = raceCust.value;
    syncDarkvisionUI();
    onPersist();
  };

  acMiscInp.oninput = () => {
    pin.sheet.acMiscBonus = Math.trunc(Number(acMiscInp.value) || 0);
    syncAutoAc(true);
    onPersist({ ac: pin.ac });
  };

  acAutoBtn.onclick = () => {
    pin.sheet.autoAc = !(pin.sheet.autoAc !== false);
    syncAutoAc(true);
    onPersist({ ac: pin.ac });
  };

  const rollWithPin = (label, bonus, ruleCtx = {}) => {
    const mods = getRollRuleModifiers(pin, { ...ruleCtx, manualMode: sheetRollMode });
    const advMode = mods.effectiveMode;
    let finalLabel = label;

    if (mods.cancelled) {
      finalLabel += ' (Normal: Vantagem anulou Desvantagem)';
      showToast('Vantagem e Desvantagem se anularam (' + mods.disReasons.join(' + ') + ') → Rolagem Normal.');
    } else if (mods.hasAutoDis && advMode === 'dis') {
      finalLabel += ' — ' + mods.autoDisReasons.join(' + ');
      showToast('Desvantagem aplicada automaticamente: ' + mods.autoDisReasons.join(' + '));
    } else if (mods.situationalHints.length > 0 && advMode === 'normal') {
      showToast(mods.situationalHints[0]);
    }

    rollD20ToChat({
      speaker: pin.name || 'Personagem',
      color: pin.color || '#2563eb',
      label: finalLabel,
      bonus,
      advMode,
      secret: getSecret()
    });
  };

  // 6 Atributos
  const abGrid = q('#sh-abilities-grid');
  DND_ABILITIES.forEach((ab) => {
    const card = document.createElement('div');
    card.className = 'dnd-ability-card';
    card.innerHTML =
      '<span class="dnd-ab-short">' + ab.short + '</span>' +
      '<button type="button" class="dnd-ab-mod" id="sh-mod-' + ab.key + '" title="Rolar teste de ' + ab.label + ' no Chat">+0</button>' +
      '<input class="dnd-ab-score" id="sh-score-' + ab.key + '" type="number" min="1" max="30" />';
    abGrid.appendChild(card);
    const input = card.querySelector('#sh-score-' + ab.key);
    input.value = pin.sheet.abilities[ab.key] ?? 10;
    input.oninput = () => {
      pin.sheet.abilities[ab.key] = Math.max(1, Math.min(30, Number(input.value) || 10));
      recalcSheetDom();
      syncAutoAc(true);
      onPersist();
    };
    card.querySelector('#sh-mod-' + ab.key).onclick = () => {
      rollWithPin('Atributo: ' + ab.label, calcMod(pin.sheet.abilities[ab.key]), {
        kind: 'ability',
        ability: ab.key
      });
    };
  });

  // 6 Salvaguardas
  const savesList = q('#sh-saves-list');
  DND_ABILITIES.forEach((ab) => {
    const row = document.createElement('div');
    row.className = 'dnd-check-row';
    row.innerHTML =
      '<button type="button" class="dnd-prof-dot" id="sh-save-prof-' + ab.key + '" title="Alternar proficiência"></button>' +
      '<button type="button" class="dnd-check-roll" id="sh-save-roll-' + ab.key + '">' +
        '<span>' + ab.label + '</span>' +
        '<strong id="sh-save-val-' + ab.key + '">+0</strong>' +
      '</button>';
    savesList.appendChild(row);
    row.querySelector('#sh-save-prof-' + ab.key).onclick = () => {
      pin.sheet.saves[ab.key] = !pin.sheet.saves[ab.key];
      recalcSheetDom();
      onPersist();
    };
    row.querySelector('#sh-save-roll-' + ab.key).onclick = () => {
      const pb = calcProfBonus(pin.sheet.level);
      const total = calcMod(pin.sheet.abilities[ab.key]) + (pin.sheet.saves[ab.key] ? pb : 0);
      rollWithPin('Resistência (' + ab.short + ')', total, {
        kind: 'save',
        ability: ab.key
      });
    };
  });

  // 18 Perícias
  const skillsList = q('#sh-skills-list');
  const abShortMap = Object.fromEntries(DND_ABILITIES.map((a) => [a.key, a.short]));
  DND_SKILLS.forEach((sk) => {
    const row = document.createElement('div');
    row.className = 'dnd-check-row';
    row.innerHTML =
      '<button type="button" class="dnd-prof-dot" id="sh-sk-prof-' + sk.key + '" title="Clique: Sem proficiência / Proficiente / Especialista (2x)"></button>' +
      '<button type="button" class="dnd-check-roll" id="sh-sk-roll-' + sk.key + '">' +
        '<span>' + sk.label + ' <em class="dnd-sk-ab">(' + abShortMap[sk.ab] + ')</em></span>' +
        '<strong id="sh-sk-val-' + sk.key + '">+0</strong>' +
      '</button>';
    skillsList.appendChild(row);
    row.querySelector('#sh-sk-prof-' + sk.key).onclick = () => {
      const cur = Number(pin.sheet.skills[sk.key] || 0);
      pin.sheet.skills[sk.key] = (cur + 1) % 3;
      recalcSheetDom();
      onPersist();
    };
    row.querySelector('#sh-sk-roll-' + sk.key).onclick = () => {
      const pb = calcProfBonus(pin.sheet.level);
      const rank = Number(pin.sheet.skills[sk.key] || 0);
      const total = calcMod(pin.sheet.abilities[sk.ab]) + pb * rank;
      rollWithPin(sk.label + ' (' + abShortMap[sk.ab] + ')', total, {
        kind: 'skill',
        ability: sk.ab,
        skillKey: sk.key
      });
    };
  });

  // Testes contra a morte
  const renderDeathSaves = () => {
    for (const kind of ['success', 'fail']) {
      const box = q('#sh-ds-' + kind);
      box.innerHTML = '';
      const count = Number(pin.sheet.deathSaves[kind] || 0);
      for (let i = 1; i <= 3; i++) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'death-dot ' + kind + (i <= count ? ' filled' : '');
        dot.onclick = () => {
          pin.sheet.deathSaves[kind] = count === i ? i - 1 : i;
          renderDeathSaves();
          onPersist();
        };
        box.appendChild(dot);
      }
    }
  };
    function syncDeathSavesVisibility() {
    const row = q('#sh-death-row');
    const toggleBtn = q('#sh-death-toggle');
    if (!row) return;
    const hpZero = (Number(pin.hp) || 0) <= 0;
    const hasDots =
      (Number(pin.sheet?.deathSaves?.success) || 0) > 0 ||
      (Number(pin.sheet?.deathSaves?.fail) || 0) > 0;
    const manual = row.dataset.manualOpen === '1';
    const show = hpZero || hasDots || manual;
    row.classList.toggle('hidden', !show);
    if (toggleBtn) toggleBtn.classList.toggle('active', show);
  }

  const deathToggleBtn = q('#sh-death-toggle');
  if (deathToggleBtn) {
    deathToggleBtn.onclick = () => {
      const row = q('#sh-death-row');
      if (!row) return;
      row.dataset.manualOpen = row.classList.contains('hidden') ? '1' : '0';
      syncDeathSavesVisibility();
    };
  }

  const buildDetails = q('#sh-build-details');
  if (buildDetails && !pin.sheet.classId && !pin.sheet.className) {
    buildDetails.open = true;
  }

  const openBuildSection = () => {
    if (!buildDetails) return;
    buildDetails.open = !buildDetails.open;
    if (buildDetails.open) buildDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  const pillAcBtn = q('#sh-pill-ac');
  if (pillAcBtn) pillAcBtn.onclick = openBuildSection;
  const pillDvBtn = q('#sh-pill-dv');
  if (pillDvBtn) pillDvBtn.onclick = openBuildSection;

  const atkFormToggle = q('#sh-atk-form-toggle');
  const quickAtkBox = q('#sh-quick-atk-box');
  if (atkFormToggle && quickAtkBox) {
    atkFormToggle.onclick = () => {
      const isOpen = !quickAtkBox.classList.toggle('hidden');
      atkFormToggle.textContent = isOpen ? 'Fechar' : '+ Macro';
      if (isOpen) q('#sh-atk-name')?.focus();
    };
  }

  shHp.addEventListener('input', syncDeathSavesVisibility);
  q('#sh-long-rest')?.addEventListener('click', () => {
    const row = q('#sh-death-row');
    if (row) row.dataset.manualOpen = '0';
    setTimeout(syncDeathSavesVisibility, 0);
  });

  renderDeathSaves();
  syncDeathSavesVisibility();

  q('#sh-death-roll').onclick = () => {
    const entry = rollD20ToChat({
      speaker: pin.name || 'Personagem',
      color: pin.color || '#2563eb',
      label: 'Teste contra a Morte',
      bonus: 0,
      secret: getSecret()
    });
    if (!entry) return;
    const val = entry.total;
    if (val >= 10) {
      pin.sheet.deathSaves.success = Math.min(3, (pin.sheet.deathSaves.success || 0) + 1);
    } else {
      pin.sheet.deathSaves.fail = Math.min(3, (pin.sheet.deathSaves.fail || 0) + (val === 1 ? 2 : 1));
    }
    renderDeathSaves();
    onPersist();
  };

  q('#sh-hitdice-roll').onclick = () => {
    const raw = (shHitDice.value || '1d8').trim();
    const conMod = calcMod(pin.sheet.abilities.con);
    const formula = /[+-]\d+$/.test(raw) ? raw : raw + (conMod === 0 ? '' : fmtSigned(conMod));
    const rolled = rollFormulaToChat({
      speaker: pin.name || 'Personagem',
      color: pin.color || '#2563eb',
      label: 'Dado de Vida (' + formula + ')',
      formula,
      secret: getSecret()
    });
        if (!rolled) showToast('Use uma fórmula válida de Dado de Vida (ex.: 1d10).', 'error');
  };

    q('#sh-short-rest').onclick = () => {
    const hasMagic = isPinSpellcaster(pin);
    if (hasMagic) {
      resetPinSpellSlots(pin, sceneId, 'short');
    }
    const restoredCf = resetClassFeaturesOnRest(pin, 'short');
    classFeaturesHandle?.refresh();
    onPersist(hasMagic ? { spellbook: pin.spellbook } : {});
    const extraTxt = restoredCf.length ? ' • Restaurado: ' + restoredCf.join(', ') : '';
    showToast(
      (hasMagic
        ? 'Descanso Curto: espaços de Pacto restaurados'
        : 'Descanso Curto concluído') +
      extraTxt + '.'
    );
  };

  q('#sh-long-rest').onclick = () => {
    const maxHp = Math.max(1, Number(pin.maxHp) || 1);
    pin.hp = maxHp;
    shHp.value = maxHp;
    pin.sheet.deathSaves = { success: 0, fail: 0 };
    renderDeathSaves();

    const hasMagic = isPinSpellcaster(pin);
    if (hasMagic) {
      resetPinSpellSlots(pin, sceneId, 'long');
    }
    const restoredCf = resetClassFeaturesOnRest(pin, 'long');
    classFeaturesHandle?.refresh();
    onPersist({ hp: maxHp, ...(hasMagic ? { spellbook: pin.spellbook } : {}) });
    emitSheetStats();
    const extraTxt = restoredCf.length ? ' • Recursos: ' + restoredCf.join(', ') : '';
    showToast(
      (hasMagic
        ? 'Descanso Longo: PV no máximo e espaços de magia restaurados'
        : 'Descanso Longo: PV restaurado ao máximo') +
      extraTxt + '!'
    );
  };

  function recalcSheetDom() {
    const pb = calcProfBonus(pin.sheet.level);
    q('#sh-prof-val').textContent = fmtSigned(pb);

    const featIds = getPinFeatIds(pin);
    const dexMod = calcMod(pin.sheet.abilities.dex);
    const alertBonus = featIds.includes('alert') ? 5 : 0;
    const initTotal = dexMod + (Number(pin.sheet.initMisc) || 0) + alertBonus;
    q('#sh-init-val').textContent = fmtSigned(initTotal);

    DND_ABILITIES.forEach((ab) => {
      const mod = calcMod(pin.sheet.abilities[ab.key]);
      q('#sh-mod-' + ab.key).textContent = fmtSigned(mod);

      const isSaveProf = Boolean(pin.sheet.saves[ab.key]);
      const saveTotal = mod + (isSaveProf ? pb : 0);
      q('#sh-save-val-' + ab.key).textContent = fmtSigned(saveTotal);
      q('#sh-save-prof-' + ab.key).classList.toggle('is-prof', isSaveProf);
    });

    let percTotal = 0;
    DND_SKILLS.forEach((sk) => {
      const rank = Number(pin.sheet.skills[sk.key] || 0);
      const total = calcMod(pin.sheet.abilities[sk.ab]) + pb * rank;
      if (sk.key === 'perception') percTotal = total;
      q('#sh-sk-val-' + sk.key).textContent = fmtSigned(total);
      const kDot = q('#sh-sk-prof-' + sk.key);
      kDot.classList.toggle('is-prof', rank === 1);
      kDot.classList.toggle('is-expert', rank === 2);
    });

    const observantBonus = featIds.includes('observant') ? 5 : 0;
    q('#sh-passive-perc').textContent = String(10 + percTotal + observantBonus);
    classFeaturesHandle?.refresh();
  }
  recalcSheetDom();

    q('#sh-init-roll').onclick = () => {
    const alertBonus = getPinFeatIds(pin).includes('alert') ? 5 : 0;
    const initTotal = calcMod(pin.sheet.abilities.dex) + (Number(pin.sheet.initMisc) || 0) + alertBonus;
    rollWithPin('Iniciativa' + (alertBonus ? ' (Alerta +5)' : ''), initTotal, { kind: 'initiative', ability: 'dex' });
  };
  shLevel.oninput = () => {
    pin.sheet.level = Math.max(1, Math.min(20, Number(shLevel.value) || 1));
    const clsObj = getClassById(pin.sheet.classId);
    if (clsObj && !clsObj.isCustom) {
      pin.sheet.hitDice = pin.sheet.level + 'd' + clsObj.hitDie;
      shHitDice.value = pin.sheet.hitDice;
    }
    onHeaderRefresh?.();
    recalcSheetDom();
    syncAutoAc(true);
    onPersist();
  };
  shBg.oninput = () => { pin.sheet.background = shBg.value; onPersist(); };
  shAlign.oninput = () => { pin.sheet.alignment = shAlign.value; onPersist(); };
  shXp.oninput = () => { pin.sheet.xp = Math.max(0, Number(shXp.value) || 0); onPersist(); };
  shSpeed.oninput = () => { pin.sheet.speed = shSpeed.value; onPersist(); };
  shInsp.onchange = () => { pin.sheet.inspiration = shInsp.checked; onPersist(); };
  shTempHp.oninput = () => { pin.sheet.tempHp = Math.max(0, Number(shTempHp.value) || 0); onPersist(); };
  shHitDice.oninput = () => { pin.sheet.hitDice = shHitDice.value; onPersist(); };
  shProfText.oninput = () => { pin.sheet.proficiencies = shProfText.value; onPersist(); };
  shFeatures.oninput = () => { pin.sheet.features = shFeatures.value; onPersist(); };

  shAc.oninput = () => {
    if (pin.sheet.autoAc !== false) return;
    const ac = Math.max(0, Number(shAc.value) || 10);
    pin.ac = ac;
    onPersist({ ac });
    emitSheetStats();
    syncAutoAc(false);
  };
  shHp.oninput = () => {
    const maxHp = Math.max(1, Number(pin.maxHp) || 1);
    const hp = Math.max(0, Math.min(maxHp, Number(shHp.value) || 0));
    pin.hp = hp;
    onPersist({ hp });
    emitSheetStats();
  };
  shMaxHp.oninput = () => {
    const maxHp = Math.max(1, Number(shMaxHp.value) || 1);
    pin.maxHp = maxHp;
    if (pin.hp > maxHp) {
      pin.hp = maxHp;
      shHp.value = maxHp;
    }
    onPersist({ maxHp, hp: pin.hp });
    emitSheetStats();
  };

  // Ataques Automáticos (Corpo Humano + Equipados na mochila)
  function renderEquippedAttacks() {
    const eqBox = q('#sh-equipped-attacks');
    if (!eqBox) return;
    eqBox.innerHTML = '';

    const bagItems = Array.isArray(pin.bag?.items) ? pin.bag.items : [];
    const equippedWeapons = bagItems.filter((it) => isItemEquipped(pin, it) && canItemAttack(it));
    if (!equippedWeapons.length) return;

    equippedWeapons.forEach((it) => {
      const stats = computeItemAttackStats(it, pin);
      const locLabel = getItemEquippedLocationLabel(pin, it.id);
      const atkMods = stats.isPureEffect
        ? { hasAutoDis: false, autoDisReasons: [] }
        : getRollRuleModifiers(pin, { kind: 'attack', ability: stats.usedAbility, item: it });
      const row = document.createElement('div');
      row.className = 'macro-roll-wrap equipped-atk-row';
      row.innerHTML =
        '<button type="button" class="macro-roll-btn equipped-atk-btn' + (atkMods.hasAutoDis ? ' dnd-has-auto-dis' : '') + '">' +
          '<strong>' +
            getUiIcon('swords', 14) +
            '<span></span>' +
            '<em class="eq-origin-pill"></em>' +
            (atkMods.hasAutoDis ? '<em class="dnd-auto-dis-tag">DESV</em>' : '') +
          '</strong>' +
          '<span class="macro-formula-lbl"></span>' +
        '</button>';
      const btn = row.querySelector('.macro-roll-btn');
      btn.title = atkMods.hasAutoDis
        ? 'Desvantagem automática: ' + atkMods.autoDisReasons.join(' + ')
        : 'Atacar / Rolar no Chat 3D';
      btn.querySelector('strong span').textContent = it.name;
      row.querySelector('.eq-origin-pill').textContent = locLabel || 'Mochila';
      row.querySelector('.macro-formula-lbl').textContent = stats.summary || 'Atacar';
      btn.onclick = () =>
        triggerEquippedItemAttack(pin, it, {
          manualMode: sheetRollMode,
          secret: getSecret()
        });
      eqBox.appendChild(row);
    });
  }

  // Ataques & Macros manuais
  const renderAttackMacros = () => {
    const box = q('#sh-attacks-list');
    if (!box) return;
    box.innerHTML = '';
    if (!pin.macros.length) {
      const hasEq = q('#sh-equipped-attacks')?.children.length > 0;
      box.innerHTML = hasEq
        ? ''
        : '<p class="hint-text">Equipe uma arma no Corpo Humano/Mochila ou adicione um macro abaixo.</p>';
      return;
    }
    pin.macros.forEach((m, idx) => {
      const row = document.createElement('div');
      row.className = 'macro-roll-wrap';
      row.innerHTML =
        '<button type="button" class="macro-roll-btn">' +
          '<strong>' + getUiIcon('d20', 14) + '<span></span></strong>' +
          '<span class="macro-formula-lbl"></span>' +
        '</button>' +
        '<button type="button" class="mini-btn" title="Remover ataque">' + getUiIcon('close', 12) + '</button>';
      row.querySelector('.macro-roll-btn strong span').textContent = m.name;
      row.querySelector('.macro-formula-lbl').textContent = [m.formula, m.damage].filter(Boolean).join(' • ');
      row.querySelector('.macro-roll-btn').onclick = () => {
        rollMacroToChat(pin.name, m, { color: pin.color, secret: getSecret() });
      };
      row.querySelector('.mini-btn').onclick = () => {
        pin.macros.splice(idx, 1);
        renderAttackMacros();
        onPersist();
      };
      box.appendChild(row);
    });
  };

  q('#sh-atk-add').onclick = () => {
    const name = q('#sh-atk-name').value.trim();
    const formula = q('#sh-atk-form').value.trim();
    const damage = q('#sh-atk-dmg').value.trim();
    if (!name) {
      showToast('Informe o nome do ataque ou magia.', 'error');
      return;
    }
    pin.macros.push({ id: 'mac_' + Date.now(), name, formula, damage });
    q('#sh-atk-name').value = '';
    q('#sh-atk-form').value = '';
    q('#sh-atk-dmg').value = '';
    renderAttackMacros();
    onPersist();
  };

      const manualGrimChk = q('#sh-manual-grimoire');
  if (manualGrimChk) {
    manualGrimChk.checked = Boolean(pin.spellbook?.manualEnabled);
    manualGrimChk.onchange = () => {
      ensureSpellbookData(pin);
      pin.spellbook.manualEnabled = manualGrimChk.checked;
      onHeaderRefresh?.();
      onPersist({ spellbook: pin.spellbook });
    };
  }

    classFeaturesHandle = mountClassFeaturesPanel({
    container: q('#sh-class-features-mount'),
    pin,
    getSecret,
    onPersist: () => {
      syncAutoAc(true);
      onPersist();
    }
  });

  syncAutoAc(true);
  renderAttackMacros();
  return {
    getRollMode() {
      return sheetRollMode;
    },
    refreshEquippedAttacks() {
      syncAutoAc(true);
      renderAttackMacros();
    },
    syncExternalStats() {
      const live = getSceneById(sceneId)?.pins?.find((p) => p.id === pin.id);
      if (!live) return;
      pin.hp = live.hp;
      pin.maxHp = live.maxHp;
      pin.ac = live.ac;
      if (document.activeElement !== shHp) shHp.value = live.hp ?? 20;
      if (document.activeElement !== shMaxHp) shMaxHp.value = live.maxHp ?? 20;
      if (document.activeElement !== shTempHp && live.sheet) shTempHp.value = live.sheet.tempHp ?? 0;
      if (document.activeElement !== shAc) shAc.value = live.ac ?? 12;
      syncAutoAc(false);
    }
  };
}

/**
 * Monta a subaba Inventário & Corpo Humano (compartilhada entre Jogadores e NPCs).
 */
export function mountInventoryAndBody({
  container,
  pin,
  sceneId,
  board,
  showDocs = false,
  docThumbs = new Map(),
  getRollMode = () => 'normal',
  getSecret = () => false,
  onPersist,
  onAfterChange
}) {
  ensurePlayerData(pin);

    const coinsHtml = [
    ['cp', 'PC', 'Peças de Cobre'],
    ['sp', 'PP', 'Peças de Prata'],
    ['ep', 'PE', 'Peças de Electro'],
    ['gp', 'PO', 'Peças de Ouro'],
    ['pp', 'PL', 'Peças de Platina']
  ]
    .map(
      ([k, lbl, title]) =>
        '<label class="bag-coin-chip" title="' + title + '">' +
          '<span>' + lbl + '</span>' +
          '<input class="modal-input bag-coin-input" data-coin="' + k + '" type="number" min="0" />' +
        '</label>'
    )
    .join('');

    const docsCount = Array.isArray(state.inventory) ? state.inventory.length : 0;

  container.innerHTML =
    '<div class="dnd-card body-equip-card body-equip-compact">' +
      '<div class="dnd-card-title dnd-title-spread">' +
        '<span>' + getUiIcon('user', 13) + ' Corpo Humano</span>' +
        '<button type="button" class="btn btn-primary btn-sm" id="btn-open-catalog">' + getUiIcon('swords', 12) + '<span>Catálogo 5e</span></button>' +
      '</div>' +
      '<div class="body-doll-stage" id="body-doll-stage">' +
        '<svg class="body-silhouette-svg" viewBox="0 0 180 260" aria-hidden="true">' +
          '<circle cx="90" cy="34" r="21" />' +
          '<path d="M56 64 C56 56 124 56 124 64 L144 128 C146 135 136 139 132 132 L118 88 L114 148 L124 236 C125 245 112 247 110 238 L94 166 L86 166 L70 238 C68 247 55 245 56 236 L66 148 L62 88 L48 132 C44 139 34 135 36 128 Z" />' +
        '</svg>' +
        '<div id="body-main-slots" class="body-main-slots"></div>' +
      '</div>' +
      '<div class="body-acc-section">' +
        '<span class="body-acc-title">Acessórios</span>' +
        '<div id="body-acc-slots" class="body-acc-slots"></div>' +
      '</div>' +
      '<div id="body-slot-picker" class="body-slot-picker hidden"></div>' +
      '<div id="body-ac-bar" class="body-ac-bar"></div>' +
    '</div>' +

    '<div class="dnd-card bag-main-card">' +
      '<div class="dnd-card-title dnd-title-spread">' +
        '<span>Mochila</span>' +
        '<div class="bag-head-right">' +
          '<span class="mini-badge" id="bag-total-weight">0 kg</span>' +
          '<button type="button" class="mini-btn" id="bag-add-toggle" title="Adicionar item rápido manualmente">+ Item</button>' +
        '</div>' +
      '</div>' +
      '<div class="bag-coins-inline">' +
        '<span class="bag-coins-ico" title="Moedas">' + getUiIcon('coins', 12) + '</span>' +
        '<div class="bag-coins-grid">' + coinsHtml + '</div>' +
      '</div>' +
      '<div class="bag-add-row hidden" id="bag-add-box">' +
        '<input class="modal-input" id="bag-item-name" type="text" placeholder="Nome do item rápido" />' +
        '<input class="modal-input" id="bag-item-qty" type="number" min="1" value="1" placeholder="Qtd" />' +
        '<input class="modal-input" id="bag-item-weight" type="number" min="0" step="0.1" placeholder="kg" />' +
        '<button type="button" class="btn btn-primary btn-sm" id="bag-item-add">' + getUiIcon('plus', 12) + '<span>Salvar</span></button>' +
      '</div>' +
      '<div id="bag-items-list" class="bag-items-list"></div>' +
    '</div>' +

    (showDocs
      ? '<details class="dnd-extra-details" id="bag-docs-details"' + (docsCount > 0 ? ' open' : '') + '>' +
          '<summary>Documentos Guardados (' + docsCount + ')</summary>' +
          '<div id="bag-docs-grid" class="inventory-grid" style="margin-top:6px;"></div>' +
        '</details>'
      : '');

  const q = (sel) => container.querySelector(sel);

  container.querySelectorAll('.bag-coin-input').forEach((inp) => {
    const k = inp.dataset.coin;
    inp.value = pin.bag.coins[k] ?? 0;
    inp.oninput = () => {
      pin.bag.coins[k] = Math.max(0, Number(inp.value) || 0);
      onPersist();
    };
  });

  const bodyMainEl = q('#body-main-slots');
  const bodyAccEl = q('#body-acc-slots');
  const slotPickerEl = q('#body-slot-picker');
  const bodyAcBarEl = q('#body-ac-bar');
  const bagListEl = q('#bag-items-list');
  const bagWeightEl = q('#bag-total-weight');
    let activeSlotPickKey = null;
  let activeBagEquipItemId = null;

    const isItemInHand = (item) => {
    const eq = pin?.equipment;
    return Boolean(eq && item?.id && (eq.rightHand === item.id || eq.leftHand === item.id));
  };

  const toggleBagItemLight = (item) => {
    const cfg = getItemLightConfig(item);
    if (!cfg) return;

    if (item.lit) {
      item.lit = false;
      renderInventoryAndBody();
      onPersist();
      showToast('"' + item.name + '" apagada.');
      return;
    }

    if (!isItemInHand(item)) {
      showToast('Para acender, equipe "' + item.name + '" em uma das mãos no Corpo Humano.', 'error');
      return;
    }

    item.lit = true;
    renderInventoryAndBody();
    onPersist();
    showToast('"' + item.name + '" acesa (' + formatLightLabel(cfg) + ')!');
  };

  const openSlotPicker = (slotDef) => {
    if (activeSlotPickKey === slotDef.key) {
      activeSlotPickKey = null;
      slotPickerEl.classList.add('hidden');
      slotPickerEl.innerHTML = '';
      return;
    }
    activeSlotPickKey = slotDef.key;
    slotPickerEl.classList.remove('hidden');

    const candidates = pin.bag.items.filter((it) => {
      if (!canEquipItemInSlot(it, slotDef.key)) return false;
      const currentSlot = getItemBodySlot(pin, it.id);
      if (currentSlot === slotDef.key) return false;
      return true;
    });

    slotPickerEl.innerHTML =
      '<div class="slot-picker-head">' +
        '<strong>Equipar em: ' + slotDef.label + '</strong>' +
        '<button type="button" class="mini-btn" id="slot-picker-close">' + getUiIcon('close', 12) + '</button>' +
      '</div>' +
      '<div class="slot-picker-list" id="slot-picker-list"></div>';

    slotPickerEl.querySelector('#slot-picker-close').onclick = () => {
      activeSlotPickKey = null;
      slotPickerEl.classList.add('hidden');
      slotPickerEl.innerHTML = '';
    };

    const listBox = slotPickerEl.querySelector('#slot-picker-list');
    if (!candidates.length) {
      listBox.innerHTML =
        '<span class="hint-text">Nenhum item compatível com <strong>' +
        slotDef.label +
        '</strong> na mochila. Abra o Catálogo D&D 5e para adicionar.</span>';
    } else {
      candidates.forEach((it) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'slot-picker-item';
        const handTag = it.slotType === 'hand' ? (getItemHands(it) === 2 ? '2 Mãos' : '1 Mão') : '';
        const meta = [
          handTag,
          it.damage ? it.damage + (it.damageType ? ' ' + it.damageType : '') : '',
          it.acBase ? 'CA ' + it.acBase : '',
          it.acBonus ? '+' + it.acBonus + ' CA' : ''
        ]
          .filter(Boolean)
          .join(' • ');
        btn.innerHTML = '<strong></strong><span></span>';
        btn.querySelector('strong').textContent = it.name;
        btn.querySelector('span').textContent = meta || it.subcat || 'Equipar';
        btn.onclick = () => {
          const res = equipItemToBodySlot(pin, it.id, slotDef.key);
          if (!res.ok) {
            showToast(res.reason || 'Não é possível equipar aqui.', 'error');
            return;
          }
          activeSlotPickKey = null;
          slotPickerEl.classList.add('hidden');
          slotPickerEl.innerHTML = '';
          renderInventoryAndBody();
          onPersist();
        };
        listBox.appendChild(btn);
      });
    }
  };

  const renderBodyDoll = () => {
    const eq = ensureEquipmentMap(pin);
    // Garante que nenhum item fora das mãos fique marcado como aceso
    (pin.bag?.items || []).forEach((it) => {
      if (it.lit && !isItemInHand(it)) it.lit = false;
    });
    bodyMainEl.innerHTML = '';
    bodyAccEl.innerHTML = '';

    const twoHandId = eq.rightHand && eq.rightHand === eq.leftHand ? eq.rightHand : null;

    BODY_SLOTS.forEach((slotDef) => {
      const itemId = eq[slotDef.key];
      const item = itemId ? pin.bag.items.find((it) => it.id === itemId) : null;
      if (itemId && !item) {
        unequipItemFromBody(pin, itemId);
      }

      const isLockedSecondHand = slotDef.key === 'leftHand' && twoHandId && item && item.id === twoHandId;
      const isPrimaryTwoHand = slotDef.key === 'rightHand' && twoHandId && item && item.id === twoHandId;

      const card = document.createElement('div');
      card.className =
        'body-slot-card ' +
        (slotDef.compact ? 'body-slot-acc ' : 'body-slot-main ') +
        'area-' +
        slotDef.area +
        (isLockedSecondHand ? ' locked-2h' : item ? ' filled' : ' empty');

      if (isLockedSecondHand) {
        card.innerHTML =
          '<div class="bs-top-row">' +
            '<span class="bs-label">' + slotDef.label + '</span>' +
            '<span class="bs-2h-lock-pill">2 Mãos</span>' +
          '</div>' +
          '<strong class="bs-item-name" title=""></strong>' +
          '<span class="bs-item-meta">Bloqueada pela arma de 2 mãos</span>' +
          '<div class="bs-btn-row">' +
            '<button type="button" class="bs-swap-btn" title="Trocar por item de 1 mão ou escudo">Trocar</button>' +
            '<button type="button" class="bs-swap-btn bs-free-2h" title="Desequipar arma de 2 mãos">Liberar</button>' +
          '</div>';
        const nameEl = card.querySelector('.bs-item-name');
        nameEl.textContent = item.name;
        nameEl.title = item.name;
        card.querySelector('.bs-swap-btn:not(.bs-free-2h)').onclick = (e) => {
          e.stopPropagation();
          openSlotPicker(slotDef);
        };
        card.querySelector('.bs-free-2h').onclick = (e) => {
          e.stopPropagation();
          unequipBodySlot(pin, slotDef.key);
          renderInventoryAndBody();
          onPersist();
        };
      } else if (!item) {
        card.innerHTML =
          '<span class="bs-label">' + slotDef.label + '</span>' +
          '<button type="button" class="bs-empty-pick" title="Escolher item compatível para ' + slotDef.label + '">' +
            getUiIcon('plus', 11) + '<span>Vazio</span>' +
          '</button>';
        card.querySelector('.bs-empty-pick').onclick = () => openSlotPicker(slotDef);
      } else {
                const attackable = canItemAttack(item);
        const atkStats = attackable ? computeItemAttackStats(item, pin) : null;
                const lightCfg = getItemLightConfig(item);
        const isHandSlot = slotDef.key === 'rightHand' || slotDef.key === 'leftHand';
        const canUseLightHere = Boolean(lightCfg && isHandSlot);
        const badgeTxt = canUseLightHere
          ? (item.lit
              ? (item.hooded && lightCfg.hoodedDim ? 'Capuz ↓ (1,5m)' : 'Acesa • ' + formatLightLabel(lightCfg))
              : formatLightLabel(lightCfg))
          : atkStats
          ? atkStats.summary
          : item.acBase
          ? 'CA ' + item.acBase
          : item.acBonus
          ? '+' + item.acBonus + ' CA'
          : 'Equipado';

        card.innerHTML =
          '<div class="bs-top-row">' +
            '<span class="bs-label">' + slotDef.label + (isPrimaryTwoHand ? ' (2M)' : '') + '</span>' +
            '<button type="button" class="bs-unequip-btn" title="Desequipar (volta para a mochila)">' + getUiIcon('close', 10) + '</button>' +
          '</div>' +
          '<strong class="bs-item-name" title=""></strong>' +
          '<span class="bs-item-meta"></span>' +
          '<div class="bs-btn-row">' +
            (canUseLightHere
              ? '<button type="button" class="bs-light-btn' + (item.lit ? ' is-lit' : '') + '" title="' + (item.lit ? 'Apagar luz' : 'Acender luz') + '">' +
                  FLAME_ICON_SVG + '<span>' + (item.lit ? 'Acesa' : 'Acender') + '</span></button>' +
                '<button type="button" class="bs-swap-btn bs-drop-btn" title="Soltar este equipamento de luz no chão do mapa">Soltar</button>'
              : '') +
            (canUseLightHere && lightCfg.hoodedDim && item.lit
              ? '<button type="button" class="bs-swap-btn bs-hood-btn" title="Baixar ou levantar o capuz da lanterna">' + (item.hooded ? 'Capuz ↓' : 'Capuz ↑') + '</button>'
              : '') +
            (attackable
              ? '<button type="button" class="bs-atk-btn" title="Atacar no Chat 3D">' + getUiIcon('swords', 11) + '<span>Atacar</span></button>'
              : '') +
            '<button type="button" class="bs-swap-btn bs-change-btn" title="Trocar item deste espaço">Trocar</button>' +
          '</div>';
        const nameEl = card.querySelector('.bs-item-name');
        nameEl.textContent = item.name;
        nameEl.title = item.name;
        card.querySelector('.bs-item-meta').textContent = badgeTxt;

        card.querySelector('.bs-unequip-btn').onclick = (e) => {
          e.stopPropagation();
          if (item.lit) item.lit = false;
          unequipBodySlot(pin, slotDef.key);
          renderInventoryAndBody();
          onPersist();
        };
        const lightBtn = card.querySelector('.bs-light-btn');
        if (lightBtn) {
          lightBtn.onclick = (e) => {
            e.stopPropagation();
            toggleBagItemLight(item);
          };
        }
        const dropBtn = card.querySelector('.bs-drop-btn');
        if (dropBtn) {
          dropBtn.onclick = (e) => {
            e.stopPropagation();
            dropLightItemToScene({ pin, sceneId, item, board });
            renderInventoryAndBody();
          };
        }
        const hoodBtn = card.querySelector('.bs-hood-btn');
        if (hoodBtn) {
          hoodBtn.onclick = (e) => {
            e.stopPropagation();
            item.hooded = !item.hooded;
            renderInventoryAndBody();
            onPersist();
            showToast(item.hooded ? 'Capuz abaixado (1,5m de penumbra).' : 'Capuz levantado (alcance total).');
          };
        }
        card.querySelector('.bs-change-btn').onclick = (e) => {
          e.stopPropagation();
          openSlotPicker(slotDef);
        };
        const atkBtn = card.querySelector('.bs-atk-btn');
        if (atkBtn) {
          atkBtn.onclick = (e) => {
            e.stopPropagation();
            triggerEquippedItemAttack(pin, item, {
              manualMode: getRollMode(),
              secret: getSecret()
            });
          };
        }
      }

      if (slotDef.compact) bodyAccEl.appendChild(card);
      else bodyMainEl.appendChild(card);
    });

    const acInfo = computeEquippedAc(pin);
    const isAutoAc = pin.sheet?.autoAc !== false;
    const warnHtml = acInfo.warnings?.length
      ? '<div class="dnd-ac-alerts">' +
        acInfo.warnings.map((w) => '<div class="dnd-rule-alert is-warn">⚠ ' + w + '</div>').join('') +
        '</div>'
      : '';

        bodyAcBarEl.innerHTML =
      '<div class="body-ac-summary-row" title="Proficiências: ' + acInfo.proficiencies.label + '">' +
        '<span class="hint-text">' +
          getUiIcon('shield', 12) +
          ' <strong>CA ' + acInfo.total + '</strong> (' + acInfo.formulaText + ')' +
        '</span>' +
        (isAutoAc
          ? '<span class="dnd-auto-ac-pill is-auto">Auto</span>'
          : '<button type="button" class="btn btn-secondary btn-sm" id="btn-apply-eq-ac">Aplicar CA ' + acInfo.total + '</button>') +
      '</div>' +
      warnHtml;

    const applyBtn = bodyAcBarEl.querySelector('#btn-apply-eq-ac');
    if (applyBtn) {
      applyBtn.onclick = () => {
        pin.ac = acInfo.total;
        onPersist({ ac: acInfo.total });
        window.dispatchEvent(
          new CustomEvent('vtt:pin-stats-changed', {
            detail: { sceneId, pinId: pin.id, hp: pin.hp, maxHp: pin.maxHp, ac: pin.ac }
          })
        );
        showToast('CA atualizada para ' + acInfo.total + '.');
      };
    }
  };

  const renderBagItems = () => {
    bagListEl.innerHTML = '';
    let totalWeight = 0;
    if (!pin.bag.items.length) {
      bagListEl.innerHTML = '<p class="hint-text">Mochila vazia. Use o botão <strong>Catálogo D&D 5e</strong> acima ou adicione um item rápido.</p>';
    } else {
      pin.bag.items.forEach((it, idx) => {
        const qty = Math.max(1, Number(it.qty) || 1);
        const w = Math.max(0, Number(it.weight) || 0);
        totalWeight += qty * w;

        const bodyLocLabel = getItemEquippedLocationLabel(pin, it.id);
        const equipped = isItemEquipped(pin, it);
        const attackable = canItemAttack(it);
        const atkStats = attackable ? computeItemAttackStats(it, pin) : null;
        const compatSlots = getCompatibleSlotsForItem(it);
        const isTwoHand = it.slotType === 'hand' && getItemHands(it) === 2;
        const handOrSlotBadge = it.slotType && it.slotType !== 'bag' ? getItemSlotLabel(it) : '';

                const lightCfg = getItemLightConfig(it);
        const metaBits = [];
        if (lightCfg) metaBits.push(formatLightLabel(lightCfg));
        if (atkStats && atkStats.summary) metaBits.push(atkStats.summary);
        else if (it.acBase) metaBits.push('CA ' + it.acBase);
        else if (it.acBonus) metaBits.push('+' + it.acBonus + ' CA');
        if (w > 0) metaBits.push((qty * w).toFixed(1).replace('.', ',') + ' kg');
        if (bodyLocLabel) metaBits.push('No corpo: ' + bodyLocLabel);

        const eqTitle = bodyLocLabel
          ? 'Equipado no corpo (clique para desequipar)'
          : equipped
          ? 'Desmarcar como equipado'
          : 'Marcar como equipado na mochila (habilita ataque)';

                const inHand = isItemInHand(it);
        const isLitNow = Boolean(it.lit && inHand);
        const isHealPotion = isHealingConsumableItem(it);
        const smartEqTitle = bodyLocLabel
          ? 'Desequipar de ' + bodyLocLabel
          : compatSlots.length > 0
          ? 'Equipar no Corpo Humano (' + (isTwoHand ? 'Ambas as Mãos' : compatSlots.map((s) => s.label).join(' / ')) + ')'
          : eqTitle;
        const smartEqIcon = compatSlots.length > 0 ? getUiIcon('user', 12) : getUiIcon('shield', 12);

        const row = document.createElement('div');
        row.className = 'scene-item bag-item-row' + (equipped ? ' is-equipped' : '') + (isLitNow ? ' is-lit-row' : '');
        row.innerHTML =
          '<div class="macro-row-info">' +
            '<div class="bag-item-title-line">' +
              '<strong></strong>' +
              (handOrSlotBadge ? '<span class="bag-slot-tag' + (isTwoHand ? ' is-2h' : '') + '">' + handOrSlotBadge + '</span>' : '') +
              (equipped ? '<span class="bag-eq-badge">' + (bodyLocLabel || 'Equipado') + '</span>' : '') +
              (isLitNow ? '<span class="bag-lit-badge">Acesa</span>' : '') +
            '</div>' +
            '<span class="hint-text"></span>' +
          '</div>' +
          '<div class="bag-row-controls">' +
            (lightCfg
              ? '<button type="button" class="mini-btn bag-light-btn' + (isLitNow ? ' is-lit' : '') + (!inHand ? ' is-hand-locked' : '') + '" title="' +
                  (isLitNow ? 'Apagar luz' : inHand ? 'Acender ' + it.name : 'Equipe em uma das mãos para acender') + '">' + FLAME_ICON_SVG + '</button>'
              : '') +
            (isHealPotion
              ? '<button type="button" class="btn btn-primary btn-sm bag-use-potion-btn" title="Beber (ou dar ao aliado mirado) — cura automaticamente e consome 1 unidade">' + getUiIcon('heart', 12) + '<span>Usar</span></button>'
              : equipped && attackable
              ? '<button type="button" class="btn btn-primary btn-sm bag-atk-btn" title="Atacar no Chat 3D">' + getUiIcon('swords', 12) + '<span>Atacar</span></button>'
              : '') +
            (!isHealPotion
              ? '<button type="button" class="mini-btn bag-toggle-eq ' + (equipped ? 'active' : '') + '" title="' + smartEqTitle + '">' + smartEqIcon + '</button>'
              : '') +
            '<button type="button" class="mini-btn bag-dec" title="Diminuir">' + getUiIcon('minus', 11) + '</button>' +
            '<span class="bag-qty-pill">' + qty + '</span>' +
            '<button type="button" class="mini-btn bag-inc" title="Aumentar">' + getUiIcon('plus', 11) + '</button>' +
                        (board && sceneId
              ? '<button type="button" class="mini-btn bag-drop" title="' + (qty > 1 ? 'Soltar 1 unidade no mapa' : 'Soltar item no mapa') + '">↓</button>'
              : '') +
            '<button type="button" class="mini-btn bag-del" title="Remover">' + getUiIcon('trash', 11) + '</button>' +
          '</div>';

        row.querySelector('strong').textContent = it.name;
        row.querySelector('.hint-text').textContent = metaBits.join(' • ') || (it.props || 'Item na mochila');

        const bagLightBtn = row.querySelector('.bag-light-btn');
        if (bagLightBtn) {
          bagLightBtn.onclick = () => toggleBagItemLight(it);
        }

        const usePotionBtn = row.querySelector('.bag-use-potion-btn');
        if (usePotionBtn) {
          usePotionBtn.onclick = () =>
            useHealingConsumableItem(pin, it, {
              sceneId,
              secret: getSecret(),
              onConsumed: () => {
                renderInventoryAndBody();
                onPersist();
              }
            });
        }

        const bagAtkBtn = row.querySelector('.bag-atk-btn');
        if (bagAtkBtn) {
          bagAtkBtn.onclick = () =>
            triggerEquippedItemAttack(pin, it, {
              sceneId,
              manualMode: getRollMode(),
              secret: getSecret()
            });
        }

        const smartEqBtn = row.querySelector('.bag-toggle-eq');
        if (smartEqBtn) {
          smartEqBtn.onclick = () => {
            if (bodyLocLabel) {
              if (it.lit) it.lit = false;
              unequipItemFromBody(pin, it.id);
              activeBagEquipItemId = null;
              renderInventoryAndBody();
              onPersist();
              return;
            }
            if (compatSlots.length > 0) {
              if (isTwoHand || compatSlots.length === 1) {
                const res = equipItemToBodySlot(pin, it.id, compatSlots[0].key);
                if (!res.ok) {
                  showToast(res.reason || 'Não foi possível equipar.', 'error');
                  return;
                }
                activeBagEquipItemId = null;
                showToast('"' + it.name + '" equipado em ' + res.label + '.');
                renderInventoryAndBody();
                onPersist();
                return;
              }
              activeBagEquipItemId = activeBagEquipItemId === it.id ? null : it.id;
              renderBagItems();
              return;
            }
            it.equipped = !it.equipped;
            if (!it.equipped && it.lit) it.lit = false;
            renderInventoryAndBody();
            onPersist();
          };
        }

        row.querySelector('.bag-dec').onclick = () => {
          it.qty = Math.max(1, qty - 1);
          renderInventoryAndBody();
          onPersist();
        };
        row.querySelector('.bag-inc').onclick = () => {
          it.qty = qty + 1;
          renderInventoryAndBody();
          onPersist();
        };
                const bagDropBtn = row.querySelector('.bag-drop');
        if (bagDropBtn) {
          bagDropBtn.onclick = () => {
            dropBagItemToScene({
              pin,
              sceneId,
              item: it,
              board,
              onDropped: () => {
                renderInventoryAndBody();
                onPersist();
              }
            });
          };
        }

        row.querySelector('.bag-del').onclick = () => {
          if (bodyLocLabel) unequipItemFromBody(pin, it.id);
          if (activeBagEquipItemId === it.id) activeBagEquipItemId = null;
          pin.bag.items.splice(idx, 1);
          renderInventoryAndBody();
          onPersist();
        };

        if (activeBagEquipItemId === it.id && compatSlots.length > 1) {
          const chooser = document.createElement('div');
          chooser.className = 'bag-inline-slot-chooser';
          chooser.innerHTML = '<span class="hint-text">Equipar em:</span>';
          compatSlots.forEach((slotDef) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-secondary btn-sm';
            b.textContent = slotDef.label;
            b.onclick = () => {
              const res = equipItemToBodySlot(pin, it.id, slotDef.key);
              if (!res.ok) {
                showToast(res.reason || 'Espaço incompatível.', 'error');
                return;
              }
              activeBagEquipItemId = null;
              showToast('"' + it.name + '" equipado em ' + res.label + '.');
              renderInventoryAndBody();
              onPersist();
            };
            chooser.appendChild(b);
          });
          row.appendChild(chooser);
        }

        bagListEl.appendChild(row);
      });
    }
    bagWeightEl.textContent = totalWeight.toFixed(1).replace('.', ',') + ' kg';
  };

  const renderInventoryAndBody = () => {
    renderBodyDoll();
    renderBagItems();
    onAfterChange?.();
  };
  renderInventoryAndBody();

  q('#btn-open-catalog').onclick = () => {
    openCatalogModal({
      pin,
      board,
      onAddToBag: (bagItem) => {
        pin.bag.items.push(bagItem);
        renderInventoryAndBody();
        onPersist();
      }
    });
  };

    const bagAddToggle = q('#bag-add-toggle');
  const bagAddBox = q('#bag-add-box');
  if (bagAddToggle && bagAddBox) {
    bagAddToggle.onclick = () => {
      const open = !bagAddBox.classList.toggle('hidden');
      bagAddToggle.textContent = open ? 'Fechar' : '+ Item';
      if (open) q('#bag-item-name')?.focus();
    };
  }

  q('#bag-item-add').onclick = () => {
    const name = q('#bag-item-name').value.trim();
    const qty = Math.max(1, Number(q('#bag-item-qty').value) || 1);
    const weight = Math.max(0, Number(q('#bag-item-weight').value) || 0);
    if (!name) {
      showToast('Digite o nome do item.', 'error');
      return;
    }
    pin.bag.items.push({
      id: 'item_' + Date.now(),
      name,
      category: 'gear',
      slotType: 'bag',
      qty,
      weight,
      equipped: false
    });
    q('#bag-item-name').value = '';
    q('#bag-item-qty').value = '1';
    q('#bag-item-weight').value = '';
    if (bagAddBox) bagAddBox.classList.add('hidden');
    if (bagAddToggle) bagAddToggle.textContent = '+ Item';
    renderInventoryAndBody();
    onPersist();
  };

  if (showDocs) {
    const bagDocsGrid = q('#bag-docs-grid');
    const savedDocs = Array.isArray(state.inventory) ? state.inventory : [];
    if (!savedDocs.length) {
      bagDocsGrid.innerHTML = '<p class="hint-text">Nenhum documento guardado no mapa ainda.</p>';
    } else {
      savedDocs.forEach((doc) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'inventory-card';
        const thumb = docThumbs.get(doc.id);
        const docColor = doc.color || '#d4a64f';
        card.innerHTML =
          '<div class="inventory-thumb doc-thumb-checkered" style="border-color:' + docColor + '">' +
            (thumb ? '<img src="' + thumb + '" alt="" />' : '<span class="pin-avatar-svg" style="color:' + docColor + '">' + getIconMarkup(doc.iconId || 'scroll', 26) + '</span>') +
          '</div>' +
          '<div class="inventory-info"><strong></strong><span class="hint-text"></span></div>';
        card.querySelector('strong').textContent = doc.name || 'Documento';
        const snippet = (doc.description || '').trim();
        card.querySelector('.hint-text').textContent = snippet ? snippet.slice(0, 64) + (snippet.length > 64 ? '…' : '') : 'Abrir documento';
        card.onclick = () => openDocumentViewer({ pin: doc, board, fromInventory: true });
        bagDocsGrid.appendChild(card);
      });
    }
  }

  return { renderInventoryAndBody, renderBodyDoll };
}

/**
 * Configura posicionamento, arraste e minimizar do pop-up flutuante.
 */
export function setupPopupWindowBehavior({ root, pin, board, isGM, standalone = false, onExtraCleanup }) {
  const positionPopup = () => {
    const isSmall = window.innerWidth <= 640;
    const popW = root.offsetWidth || Math.min(isSmall ? window.innerWidth - 16 : 540, window.innerWidth - 20);
    const popH = root.offsetHeight || Math.min(660, window.innerHeight - 64);
    let initLeft = standalone
      ? Math.round((window.innerWidth - popW) / 2)
      : window.innerWidth - popW - 12;
    let initTop = standalone ? Math.max(24, Math.round((window.innerHeight - popH) / 2)) : 66;

    if (!standalone && !isSmall && board && typeof board.worldToScreen === 'function') {
      const pinScreen = board.worldToScreen(pin.x, pin.y);
      if (pinScreen.x > window.innerWidth * 0.5) {
        const sidebarEl = document.getElementById('sidebar');
        const sidebarW = isGM && sidebarEl && sidebarEl.offsetWidth > 0 && !sidebarEl.classList.contains('collapsed')
          ? sidebarEl.offsetWidth
          : 0;
        initLeft = sidebarW + 52;
      }
    } else if (isSmall) {
      initLeft = Math.round((window.innerWidth - popW) / 2);
      initTop = standalone ? 16 : 64;
    }

    const minTop = standalone ? 16 : 60;
    const maxLeft = Math.max(8, window.innerWidth - popW - 8);
    const maxTop = Math.max(minTop, window.innerHeight - popH - 12);
    root.style.left = Math.max(8, Math.min(maxLeft, Math.round(initLeft))) + 'px';
    root.style.top = Math.max(minTop, Math.min(maxTop, Math.round(initTop))) + 'px';
  };
  positionPopup();

  const dragHandle = document.getElementById('pl-hub-drag-handle');
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  const onDragStart = (e) => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('label')) return;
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

  const clampOnResize = () => {
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(60, window.innerHeight - 64);
    const curL = parseFloat(root.style.left) || 14;
    const curT = parseFloat(root.style.top) || 68;
    root.style.left = Math.max(8, Math.min(maxL, Math.round(curL))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(curT))) + 'px';
  };

  dragHandle.addEventListener('pointerdown', onDragStart);
  dragHandle.addEventListener('pointermove', onDragMove);
  dragHandle.addEventListener('pointerup', onDragEnd);
  dragHandle.addEventListener('pointercancel', onDragEnd);
  window.addEventListener('resize', clampOnResize);

  const minBtn = document.getElementById('pl-hub-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 14);
    minBtn.title = minimized ? 'Expandir janela' : 'Minimizar janela';
    clampOnResize();
  };

  const close = () => {
    window.removeEventListener('resize', clampOnResize);
    onExtraCleanup?.();
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activePlayerHubCleanup === close) activePlayerHubCleanup = null;
  };
  activePlayerHubCleanup = close;

  const closeBottom = document.getElementById('pl-hub-close');
  if (closeBottom) closeBottom.onclick = close;
  const closeTop = document.getElementById('pl-hub-close-top');
  if (closeTop) closeTop.onclick = close;
  return close;
}

/**
 * Pop-up Flutuante Unificado do Jogador:
 * 1. Ficha 5e | 2. Inventário & Corpo Humano | 3. Diário | 4. Pin & Perfil
 */
export async function openPlayerHub({ pin, sceneId, board, initialTab = 'sheet', standalone = null }) {
  if (activePlayerHubCleanup) activePlayerHubCleanup();
  ensurePlayerData(pin);

  const root = getOrCreatePlayerPopupRoot();
  const isStandalone = Boolean(standalone);
  const isGM = isStandalone ? false : state.role === 'gm';
  root.classList.toggle('is-standalone-sheet', isStandalone);
  const tempUrls = [];

  let dialogueUrl = await getMediaPreviewUrl(pin.dialogueImageId);
  if (dialogueUrl) tempUrls.push(dialogueUrl);

  const spriteUrls = {
    front: await getMediaPreviewUrl(pin.sprites?.front),
    back: await getMediaPreviewUrl(pin.sprites?.back),
    left: await getMediaPreviewUrl(pin.sprites?.left),
    right: await getMediaPreviewUrl(pin.sprites?.right)
  };
  Object.values(spriteUrls).forEach((u) => u && tempUrls.push(u));

  const combatPos = getPinCombatIndex(sceneId, pin.id);
  const sizeOptions = Object.entries(DND_SIZES)
    .map(([key, spec]) => '<option value="' + key + '">' + spec.label + '</option>')
    .join('');

  const docThumbs = new Map();
  for (const doc of state.inventory || []) {
    if (doc.imageId) {
      const u = await getMediaPreviewUrl(doc.imageId);
      if (u) {
        docThumbs.set(doc.id, u);
        tempUrls.push(u);
      }
    }
  }

  const spritesHtml = [
    ['front', 'Frente'],
    ['back', 'Costas'],
    ['left', 'Esquerda'],
    ['right', 'Direita']
  ]
    .map(
      ([dir, label]) =>
        '<div class="sprite-slot" data-dir="' + dir + '">' +
          '<div class="sprite-preview" id="pf-sp-prev-' + dir + '"></div>' +
          '<span class="sprite-label">' + label + '</span>' +
          '<div class="sprite-actions">' +
            '<button type="button" class="btn btn-primary btn-sm pf-sp-up" data-dir="' + dir + '">Subir</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm pf-sp-clr" data-dir="' + dir + '" title="Remover">' + getUiIcon('close', 12) + '</button>' +
          '</div>' +
        '</div>'
    )
    .join('');

  const gmNotesHtml = isGM
    ? '<label class="field">' +
        '<span>Nota Secreta do Mestre (oculta dos jogadores)</span>' +
        '<textarea class="modal-textarea" id="pf-gm-notes" rows="2" placeholder="Ganchos de campanha, segredos..."></textarea>' +
      '</label>'
    : '';

    const pfFooterBtnHtml = isStandalone
    ? ''
    : !isGM
    ? '<button type="button" class="btn btn-secondary btn-sm" id="pf-btn-switch">' + getUiIcon('users', 14) + '<span>Trocar / Criar Outro Personagem</span></button>'
    : '<button type="button" class="btn btn-danger-ghost btn-sm" id="pf-btn-delete">' + getUiIcon('trash', 14) + '<span>Excluir Personagem</span></button>';

  const standaloneBarHtml = isStandalone
    ? '<div class="dash-standalone-footer">' +
        '<div class="dash-standalone-meta">' +
          '<strong id="pl-standalone-camp"></strong>' +
          '<span class="hint-text" id="pl-standalone-status">Salvo automaticamente neste aparelho</span>' +
        '</div>' +
        '<div class="modal-actions-group">' +
          '<button type="button" class="btn btn-primary btn-sm" id="pl-standalone-sync-btn">' +
            getUiIcon('wifi', 13) + '<span>Salvar e Sincronizar</span>' +
          '</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="pl-hub-close">Fechar</button>' +
        '</div>' +
      '</div>'
    : '';

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card player-hub-card">' +
            '<div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">' +
        '<div class="pin-avatar" id="pl-hub-avatar"></div>' +
        '<div class="pin-viewer-title">' +
          '<h3 id="pl-hub-name"></h3>' +
          '<div class="pin-badges">' +
            '<span class="mini-badge" id="pl-hub-class-badge"></span>' +
            (combatPos > 0 ? '<span class="mini-badge badge-lock">Combate #' + combatPos + '</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

            '<div class="modal-tabs modal-tabs-auto" role="tablist">' +
        '<button type="button" class="modal-tab ' + (initialTab === 'sheet' ? 'active' : '') + '" data-tab="sheet">' + getUiIcon('fileText', 14) + '<span>Ficha 5e</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'grimoire' ? 'active' : '') + (isPinSpellcaster(pin) ? '' : ' hidden') + '" data-tab="grimoire" id="pl-tab-grimoire">' + getUiIcon('bookOpen', 14) + '<span>Grimório</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'inventory' ? 'active' : '') + '" data-tab="inventory">' + getUiIcon('backpack', 14) + '<span>Inventário</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'journal' ? 'active' : '') + '" data-tab="journal">' + getUiIcon('bookOpen', 14) + '<span>Diário</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'profile' ? 'active' : '') + '" data-tab="profile">' + getUiIcon('user', 14) + '<span>Pin & Perfil</span></button>' +
      '</div>' +

      '<div class="modal-scroll-body">' +
        '<div class="tab-pane ' + (initialTab === 'sheet' ? 'active' : '') + '" data-pane="sheet" id="pl-sheet-mount"></div>' +
        '<div class="tab-pane ' + (initialTab === 'grimoire' ? 'active' : '') + '" data-pane="grimoire" id="pl-grim-mount"></div>' +
        '<div class="tab-pane ' + (initialTab === 'inventory' ? 'active' : '') + '" data-pane="inventory" id="pl-inv-mount"></div>' +

                '<div class="tab-pane ' + (initialTab === 'journal' ? 'active' : '') + '" data-pane="journal">' +
          '<div class="dnd-card jr-top-card">' +
            '<div class="dnd-card-title dnd-title-spread">' +
              '<span>' + getUiIcon('bookOpen', 13) + ' Anotações da Campanha</span>' +
              '<button type="button" class="btn btn-primary btn-sm" id="jr-form-toggle">' + getUiIcon('plus', 12) + '<span>Nova</span></button>' +
            '</div>' +
            '<div class="macro-add-box jr-add-compact hidden" id="jr-add-box">' +
              '<div class="field-grid-2">' +
                '<label class="field">' +
                  '<span>Título</span>' +
                  '<input class="modal-input" id="jr-title" type="text" placeholder="Ex.: Sessão 01 — Taverna" />' +
                '</label>' +
                '<label class="field">' +
                  '<span>Data / Sessão</span>' +
                  '<input class="modal-input" id="jr-date" type="text" placeholder="Ex.: Dia 4 • Sessão 2" />' +
                '</label>' +
              '</div>' +
              '<label class="field">' +
                '<span>Anotação</span>' +
                '<textarea class="modal-textarea" id="jr-body" rows="2" placeholder="Registre NPCs, pistas, missões e eventos..."></textarea>' +
              '</label>' +
              '<div class="btn-row" style="justify-content:flex-end;">' +
                '<button type="button" class="btn btn-primary btn-sm" id="jr-add-btn">' + getUiIcon('plus', 12) + '<span>Salvar</span></button>' +
              '</div>' +
            '</div>' +
            '<div id="jr-list" class="journal-list"></div>' +
          '</div>' +
        '</div>' +

        '<div class="tab-pane ' + (initialTab === 'profile' ? 'active' : '') + '" data-pane="profile">' +
          '<div class="dnd-card">' +
            '<div class="dnd-card-title">' + getUiIcon('user', 13) + '<span>Identidade &amp; Retrato</span></div>' +
            '<div class="pf-top-split">' +
              '<div class="pf-portrait-col">' +
                '<div class="media-thumb doc-thumb-checkered pf-portrait-box" id="pf-dialogue-prev"></div>' +
                '<div class="pf-portrait-btns">' +
                  '<button type="button" class="btn btn-primary btn-sm" id="pf-btn-upload-dialogue" title="Imagem para conversa / retrato">Retrato</button>' +
                  '<button type="button" class="btn btn-danger-ghost btn-sm" id="pf-btn-clear-dialogue" title="Remover retrato">' + getUiIcon('close', 11) + '</button>' +
                  '<input type="file" id="pf-input-dialogue" accept="image/png,image/webp,image/jpeg,image/*" hidden />' +
                '</div>' +
                '<span class="hidden" id="pf-dialogue-status"></span>' +
              '</div>' +
              '<div class="pf-fields-col">' +
                '<div class="field-grid-2">' +
                  '<label class="field">' +
                    '<span>Nome</span>' +
                    '<input class="modal-input" id="pf-name" type="text" placeholder="Ex.: Lyra / Kaelen" />' +
                  '</label>' +
                  '<label class="field">' +
                    '<span>Tamanho</span>' +
                    '<select id="pf-size" class="modal-select">' + sizeOptions + '</select>' +
                  '</label>' +
                '</div>' +
                '<div class="pf-inline-meta-row">' +
                  '<label class="field field-inline pf-color-field">' +
                    '<span>Cor</span>' +
                    '<input type="color" id="pf-color" />' +
                  '</label>' +
                  '<label class="field" style="flex:1;min-width:0;">' +
                    '<span>Senha (opcional)</span>' +
                    '<input class="modal-input" id="pf-access-pin" type="text" maxlength="16" autocomplete="off" placeholder="Livre se vazio" />' +
                  '</label>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="dnd-card">' +
            '<div class="dnd-card-title">Sprites Direcionais (4 lados)</div>' +
            '<div class="sprite-grid-4 pf-sprites-compact">' + spritesHtml + '</div>' +
            '<input type="file" id="pf-sprite-file" accept="image/*" hidden />' +
          '</div>' +

          '<details class="dnd-extra-details" id="pf-icon-details"' + (Object.values(spriteUrls).some(Boolean) ? '' : ' open') + '>' +
            '<summary>Ícone Exclusivo (usado sem sprites)</summary>' +
            '<div id="pf-icon-picker" style="margin-top:6px;"></div>' +
          '</details>' +

          '<div class="dnd-card">' +
            '<label class="field">' +
              '<span>Descrição / História</span>' +
              '<textarea class="modal-textarea" id="pf-desc" rows="2" placeholder="Aparência, história breve, personalidade..."></textarea>' +
            '</label>' +
            gmNotesHtml +
          '</div>' +

    '<div class="pf-footer-actions">' + pfFooterBtnHtml + '</div>' +
        '</div>' +
      '</div>' +
      standaloneBarHtml +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

    root.querySelectorAll('.modal-tab').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      root.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b === btn));
      root.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
      if (target === 'inventory') invHandle?.renderInventoryAndBody?.();
    };
  });

    let grimHandle = null;

  const syncGrimoireTabVisibility = () => {
    const tabBtn = document.getElementById('pl-tab-grimoire');
    if (!tabBtn) return;
    const show = isPinSpellcaster(pin);
    tabBtn.classList.toggle('hidden', !show);
    if (!show && tabBtn.classList.contains('active')) {
      root.querySelector('[data-tab="sheet"]')?.click();
    }
    if (show) grimHandle?.refresh();
  };

    const persistPlayer = (extra = {}, newMediaIds = []) => {
    if (isStandalone) {
      Object.assign(pin, extra);
      standalone.onSave?.(pin, newMediaIds);
      return;
    }
    updatePin(sceneId, pin.id, {
      sheet: pin.sheet,
      bag: pin.bag,
      equipment: pin.equipment,
      journal: pin.journal,
      macros: pin.macros,
      spells: pin.spells,
      spellbook: pin.spellbook,
      ...extra
    });
    if (newMediaIds.length > 0) {
      window.dispatchEvent(
        new CustomEvent('vtt:player-pin-saved', {
          detail: { sceneId, pin, mediaIds: newMediaIds }
        })
      );
    }
    if (board) board.requestRender();
  };

  const syncHeaderVisuals = () => {
    const color = pin.color || '#2563eb';
    const avatarEl = document.getElementById('pl-hub-avatar');
    const heroImg = dialogueUrl || spriteUrls.front || spriteUrls.right || spriteUrls.left || spriteUrls.back;
    avatarEl.style.borderColor = color;
    avatarEl.style.background = color + '22';
    avatarEl.innerHTML = heroImg
      ? '<img src="' + heroImg + '" alt="" />'
      : '<span class="pin-avatar-svg" style="color:' + color + '">' + getIconMarkup(pin.iconId || getDefaultIconForPin(pin), 28) + '</span>';

    document.getElementById('pl-hub-name').textContent = pin.name || 'Personagem';
    const cls = pin.sheet.className?.trim() || 'Sem classe';
    const sub = pin.sheet.subclassName?.trim();
    document.getElementById('pl-hub-class-badge').textContent =
    cls + (sub ? ' (' + sub + ')' : '') + ' • Nv ' + (pin.sheet.level || 1);
    const sizeBadgeEl = document.getElementById('pl-hub-size-badge');
    if (sizeBadgeEl) sizeBadgeEl.textContent = DND_SIZES[pin.sizeKey]?.label || 'Médio (1,5m)';
    syncGrimoireTabVisibility();
  };
  syncHeaderVisuals();

  // 1. Subaba Ficha 5e
  const sheetHandle = mountDnd5eSheet({
    container: document.getElementById('pl-sheet-mount'),
    pin,
    sceneId,
    isNpc: false,
    onPersist: (extra) => {
      persistPlayer(extra);
      grimHandle?.refresh();
    },
    onHeaderRefresh: syncHeaderVisuals
  });

  // 1.5. Subaba Grimório (Cardápio de Magias)
  grimHandle = mountGrimoireTab({
    container: document.getElementById('pl-grim-mount'),
    pin,
    sceneId,
    board,
    getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
    getSecret: () => false,
    onPersist: (extra) => persistPlayer(extra)
  });
  syncGrimoireTabVisibility();

  // 2. Subaba Inventário & Corpo Humano
  const invHandle = mountInventoryAndBody({
    container: document.getElementById('pl-inv-mount'),
    pin,
    sceneId,
    board,
    showDocs: !isStandalone,
    docThumbs,
    getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
    getSecret: () => false,
    onPersist: (extra) => persistPlayer(extra),
    onAfterChange: () => sheetHandle.refreshEquippedAttacks?.()
  });

  // 3. Subaba Diário
  const jrListEl = document.getElementById('jr-list');
  const renderJournal = () => {
    jrListEl.innerHTML = '';
    if (!pin.journal.length) {
      jrListEl.innerHTML = '<p class="hint-text">Nenhuma anotação no diário ainda.</p>';
      return;
    }
    pin.journal.forEach((entry, idx) => {
      const card = document.createElement('div');
      card.className = 'journal-entry-card';
      card.innerHTML =
        '<div class="journal-entry-head">' +
          '<div><strong></strong><span class="mini-badge"></span></div>' +
          '<button type="button" class="mini-btn jr-del-btn" title="Excluir anotação">' + getUiIcon('trash', 13) + '</button>' +
        '</div>' +
        '<p class="journal-entry-body"></p>';
      card.querySelector('strong').textContent = entry.title || 'Anotação';
      const dateBadge = card.querySelector('.mini-badge');
      if (entry.date?.trim()) dateBadge.textContent = entry.date;
      else dateBadge.style.display = 'none';
      card.querySelector('.journal-entry-body').textContent = entry.body || '';
      card.querySelector('.jr-del-btn').onclick = () => {
        pin.journal.splice(idx, 1);
        renderJournal();
        persistPlayer();
      };
      jrListEl.appendChild(card);
    });
  };
  renderJournal();

    const jrFormToggle = document.getElementById('jr-form-toggle');
  const jrAddBox = document.getElementById('jr-add-box');
  if (jrFormToggle && jrAddBox) {
    jrFormToggle.onclick = () => {
      const open = !jrAddBox.classList.toggle('hidden');
      jrFormToggle.innerHTML = open
        ? '<span>Fechar</span>'
        : getUiIcon('plus', 12) + '<span>Nova</span>';
      if (open) document.getElementById('jr-title')?.focus();
    };
  }

  document.getElementById('jr-add-btn').onclick = () => {
    const title = document.getElementById('jr-title').value.trim();
    const date = document.getElementById('jr-date').value.trim();
    const body = document.getElementById('jr-body').value.trim();
    if (!title && !body) { showToast('Escreva um título ou anotação para salvar no diário.', 'error'); return; }
    pin.journal.unshift({
      id: 'jr_' + Date.now(),
      title: title || 'Anotação de Campanha',
      date: date || new Date().toLocaleDateString('pt-BR'),
      body
    });
    document.getElementById('jr-title').value = '';
    document.getElementById('jr-date').value = '';
    document.getElementById('jr-body').value = '';
    if (jrAddBox) jrAddBox.classList.add('hidden');
    if (jrFormToggle) jrFormToggle.innerHTML = getUiIcon('plus', 12) + '<span>Nova</span>';
    renderJournal();
    persistPlayer();
    showToast('Anotação salva no diário.');
  };

  // 4. Subaba Pin & Perfil ao vivo
  const pfName = document.getElementById('pf-name');
  const pfSize = document.getElementById('pf-size');
  const pfColor = document.getElementById('pf-color');
  const pfDesc = document.getElementById('pf-desc');
  const pfGmNotes = document.getElementById('pf-gm-notes');
  const pfAccessPin = document.getElementById('pf-access-pin');

  pfName.value = pin.name || '';
  pfSize.value = pin.sizeKey || 'medium';
  pfColor.value = pin.color || '#2563eb';
  pfDesc.value = pin.description || '';
  if (pfGmNotes) pfGmNotes.value = pin.gmNotes || '';
  if (pfAccessPin) {
    pfAccessPin.value = pin.accessPin || '';
    pfAccessPin.oninput = () => {
      const nextPass = pfAccessPin.value.trim();
      pin.accessPin = nextPass;
      persistPlayer({ accessPin: nextPass });
    };
  }

  attachColorPicker(pfColor);

  pfName.oninput = () => {
    const nextName = pfName.value.trim() || 'Personagem';
    pin.name = nextName;
    syncHeaderVisuals();
    persistPlayer({ name: nextName });
  };
  pfSize.onchange = () => {
    pin.sizeKey = pfSize.value;
    syncHeaderVisuals();
    persistPlayer({ sizeKey: pin.sizeKey });
  };
  const onColorChange = () => {
    pin.color = pfColor.value;
    syncHeaderVisuals();
    persistPlayer({ color: pin.color });
  };
  pfColor.oninput = onColorChange;
  pfColor.onchange = onColorChange;

  pfDesc.oninput = () => { pin.description = pfDesc.value; persistPlayer({ description: pin.description }); };
  if (pfGmNotes) {
    pfGmNotes.oninput = () => { pin.gmNotes = pfGmNotes.value; persistPlayer({ gmNotes: pin.gmNotes }); };
  }

  renderIconPicker(document.getElementById('pf-icon-picker'), {
    selectedId: pin.iconId || getDefaultIconForPin(pin),
    defaultCategory: 'npc',
    onChange: (id) => { pin.iconId = id; syncHeaderVisuals(); persistPlayer({ iconId: id }); }
  });

  const pfDiagPrev = document.getElementById('pf-dialogue-prev');
  const pfDiagStatus = document.getElementById('pf-dialogue-status');
  const renderPfDialogue = () => {
    pfDiagPrev.innerHTML = dialogueUrl ? '<img src="' + dialogueUrl + '" alt="" />' : '<span class="thumb-empty">RETRATO</span>';
    pfDiagStatus.textContent = dialogueUrl
      ? 'Retrato ativo (transparência .png preservada).'
      : 'Usado nas caixas de conversa e no avatar do personagem.';
  };
  renderPfDialogue();

  const pfDiagInput = document.getElementById('pf-input-dialogue');
  document.getElementById('pf-btn-upload-dialogue').onclick = () => pfDiagInput.click();
  pfDiagInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    pfDiagInput.value = '';
    if (!file) return;
    try {
      const media = await processDialogueImage(file);
      await saveMediaRecord(media);
      pin.dialogueImageId = media.id;
      dialogueUrl = URL.createObjectURL(media.blob);
      tempUrls.push(dialogueUrl);
      renderPfDialogue();
      syncHeaderVisuals();
      persistPlayer({ dialogueImageId: media.id }, [media.id]);
      showToast('Retrato atualizado (' + formatBytes(media.compressedSize) + ').');
    } catch {
      showToast('Erro ao processar imagem para conversa.', 'error');
    }
  };
  document.getElementById('pf-btn-clear-dialogue').onclick = () => {
    pin.dialogueImageId = null;
    dialogueUrl = null;
    renderPfDialogue();
    syncHeaderVisuals();
    persistPlayer({ dialogueImageId: null });
  };

  const renderPfSprites = () => {
    for (const dir of ['front', 'back', 'left', 'right']) {
      const box = document.getElementById('pf-sp-prev-' + dir);
      if (!box) continue;
      box.innerHTML = spriteUrls[dir]
        ? '<img src="' + spriteUrls[dir] + '" alt="" />'
        : '<span class="thumb-empty">' + dir.toUpperCase() + '</span>';
    }
  };
  renderPfSprites();

  const pfSpFile = document.getElementById('pf-sprite-file');
  let pendingDir = 'front';
  root.querySelectorAll('.pf-sp-up').forEach((btn) => {
    btn.onclick = () => { pendingDir = btn.dataset.dir; pfSpFile.click(); };
  });
  root.querySelectorAll('.pf-sp-clr').forEach((btn) => {
    btn.onclick = () => {
      const dir = btn.dataset.dir;
      pin.sprites[dir] = null;
      spriteUrls[dir] = null;
      renderPfSprites();
      syncHeaderVisuals();
      persistPlayer({ sprites: { ...pin.sprites } });
    };
  });

  pfSpFile.onchange = async (e) => {
    const file = e.target.files?.[0];
    pfSpFile.value = '';
    if (!file) return;
    try {
      const media = await compressImage(file, { maxSide: 512, quality: 0.88 });
      await saveMediaRecord(media);
      pin.sprites[pendingDir] = media.id;
      const url = URL.createObjectURL(media.blob);
      spriteUrls[pendingDir] = url;
      tempUrls.push(url);
      renderPfSprites();
      syncHeaderVisuals();
      persistPlayer({ sprites: { ...pin.sprites } }, [media.id]);
      showToast('Sprite (' + pendingDir + ') atualizado (' + formatBytes(media.compressedSize) + ').');
    } catch {
      showToast('Erro ao processar sprite.', 'error');
    }
  };

  const onStatsEvent = () => {
    sheetHandle.syncExternalStats();
    invHandle.renderBodyDoll();
  };
    const onBagUpdated = (ev) => {
    if (ev.detail?.pinId === pin.id) {
      invHandle.renderInventoryAndBody();
      persistPlayer();
    }
  };

  let hubClosed = false;
  const onMediaArrived = async (ev) => {
    const arrivedId = ev.detail?.id;
    if (!arrivedId || hubClosed) return;
    let updated = false;

    if (pin.dialogueImageId === arrivedId) {
      const u = await getMediaPreviewUrl(arrivedId);
      if (u) {
        if (hubClosed) {
          URL.revokeObjectURL(u);
          return;
        }
        dialogueUrl = u;
        tempUrls.push(u);
        renderPfDialogue();
        updated = true;
      }
    }

    for (const dir of ['front', 'back', 'left', 'right']) {
      if (pin.sprites?.[dir] === arrivedId) {
        const u = await getMediaPreviewUrl(arrivedId);
        if (u) {
          if (hubClosed) {
            URL.revokeObjectURL(u);
            return;
          }
          spriteUrls[dir] = u;
          tempUrls.push(u);
          renderPfSprites();
          updated = true;
        }
      }
    }

    if (updated && !hubClosed) {
      syncHeaderVisuals();
    }
  };

    const onSpellsUpdated = (ev) => {
    if (ev.detail?.pinId === pin.id) grimHandle?.refresh();
  };

  window.addEventListener('vtt:remote-sync', onStatsEvent);
  window.addEventListener('vtt:pin-stats-changed', onStatsEvent);
  window.addEventListener('vtt:bag-updated', onBagUpdated);
  window.addEventListener('vtt:spells-updated', onSpellsUpdated);
  window.addEventListener('vtt:media-arrived', onMediaArrived);

    const close = setupPopupWindowBehavior({
    root,
    pin,
    board: isStandalone ? null : board,
    isGM,
    standalone: isStandalone,
    onExtraCleanup: () => {
      hubClosed = true;
      root.classList.remove('is-standalone-sheet');
      window.removeEventListener('vtt:remote-sync', onStatsEvent);
      window.removeEventListener('vtt:pin-stats-changed', onStatsEvent);
      window.removeEventListener('vtt:bag-updated', onBagUpdated);
      window.removeEventListener('vtt:spells-updated', onSpellsUpdated);
      window.removeEventListener('vtt:media-arrived', onMediaArrived);
      tempUrls.forEach((u) => URL.revokeObjectURL(u));
      standalone?.onClose?.();
    }
  });

  if (isStandalone) {
    const campEl = document.getElementById('pl-standalone-camp');
    const stEl = document.getElementById('pl-standalone-status');
    const syncBtn = document.getElementById('pl-standalone-sync-btn');
    if (campEl) {
      campEl.textContent =
        'Campanha: ' +
        (standalone.campaignName || 'Vinculada') +
        (standalone.roomCode ? ' • Sala ' + standalone.roomCode : '');
    }
    if (syncBtn) {
      syncBtn.onclick = async () => {
        standalone.onSave?.(pin, []);
        syncBtn.disabled = true;
        const lbl = syncBtn.querySelector('span');
        if (lbl) lbl.textContent = 'Sincronizando...';
        if (stEl) stEl.textContent = 'Enviando sinal para a sala do Mestre...';
        try {
          const res = await standalone.onSyncNow?.(pin);
          if (res?.ok) {
            if (stEl) stEl.textContent = 'Sincronizado com o Mestre!';
          } else {
            if (stEl) stEl.textContent = 'Salvo — sincroniza automaticamente ao entrar na sala.';
          }
        } finally {
          syncBtn.disabled = false;
          if (lbl) lbl.textContent = 'Salvar e Sincronizar';
        }
      };
    }
  }
  const switchBtn = document.getElementById('pf-btn-switch');
  if (switchBtn) {
    switchBtn.onclick = () => {
      close();
      openPlayerJoinModal({ sceneId, board });
    };
  }

  const delBtn = document.getElementById('pf-btn-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      const ok = await showModalConfirm({
        title: 'Excluir Personagem',
        message: 'Remover "' + pin.name + '" (incluindo ficha, mochila e diário) deste mapa?',
        confirmText: 'Excluir'
      });
      if (ok) {
        close();
        if (state.selectedPinId === pin.id) setSelectedPin(null);
        removePin(sceneId, pin.id);
        board.requestRender();
        showToast('"' + pin.name + '" removido.');
      }
    };
  }
}

/**
 * Pop-up Flutuante para Pins NPC / Inimigo com a MESMA Ficha 5e e Inventário (Corpo Humano) dos Jogadores.
 */
export async function openNpcSheetPopup({ pin, sceneId, board, initialTab = 'sheet' }) {
  if (activePlayerHubCleanup) activePlayerHubCleanup();
  ensurePlayerData(pin);

  const root = getOrCreatePlayerPopupRoot();
  const isGM = state.role === 'gm';
  const tempUrls = [];
  const mainSpriteId = pin.dialogueImageId || pin.sprites?.front || pin.sprites?.right || pin.sprites?.left || pin.sprites?.back;
  const spriteUrl = await getMediaPreviewUrl(mainSpriteId);
  if (spriteUrl) tempUrls.push(spriteUrl);

  const combatPos = getPinCombatIndex(sceneId, pin.id);
  const roleLabel = pin.roleTag === 'enemy' ? 'Inimigo' : pin.roleTag === 'ally' ? 'Aliado' : 'NPC';
  const pinColor = pin.color || '#ef4444';
  let npcSecretRoll = isGM;

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card player-hub-card">' +
            '<div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">' +
        '<div class="pin-avatar" style="border-color:' + pinColor + '; background:' + pinColor + '22;">' +
          (spriteUrl
            ? '<img src="' + spriteUrl + '" alt="" />'
            : '<span class="pin-avatar-svg" style="color:' + pinColor + '">' + getIconMarkup(pin.iconId || getDefaultIconForPin(pin), 22) + '</span>') +
        '</div>' +
        '<div class="pin-viewer-title">' +
          '<h3 id="npc-sh-name"></h3>' +
          '<div class="pin-badges">' +
            '<span class="mini-badge">' + roleLabel + '</span>' +
            '<span class="mini-badge" id="npc-sh-class-badge"></span>' +
            (combatPos > 0 ? '<span class="mini-badge badge-lock">Combate #' + combatPos + '</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="mini-btn" id="npc-sh-open-profile" title="Abrir Perfil / Sprites / Editar">' + getUiIcon('settings', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      (isGM
        ? '<label class="chat-secret-row npc-secret-bar">' +
            '<input type="checkbox" id="npc-sh-secret" checked />' +
            '<span>Rolar dados deste NPC ocultos no chat (só Mestre)</span>' +
          '</label>'
        : '') +

      '<div class="modal-tabs modal-tabs-auto" role="tablist">' +
        '<button type="button" class="modal-tab ' + (initialTab === 'sheet' ? 'active' : '') + '" data-tab="sheet">' + getUiIcon('fileText', 13) + '<span>Ficha 5e</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'grimoire' ? 'active' : '') + (isPinSpellcaster(pin) ? '' : ' hidden') + '" data-tab="grimoire" id="npc-sh-tab-grimoire">' + getUiIcon('bookOpen', 13) + '<span>Grimório</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'inventory' ? 'active' : '') + '" data-tab="inventory">' + getUiIcon('backpack', 13) + '<span>Inventário</span></button>' +
        '<button type="button" class="modal-tab ' + (initialTab === 'affinities' ? 'active' : '') + '" data-tab="affinities">' + getUiIcon('shield', 13) + '<span>Resistências</span></button>' +
      '</div>' +

      '<div class="modal-scroll-body">' +
        '<div class="tab-pane ' + (initialTab === 'sheet' ? 'active' : '') + '" data-pane="sheet" id="npc-sheet-mount"></div>' +
        '<div class="tab-pane ' + (initialTab === 'grimoire' ? 'active' : '') + '" data-pane="grimoire" id="npc-grim-mount"></div>' +
        '<div class="tab-pane ' + (initialTab === 'inventory' ? 'active' : '') + '" data-pane="inventory" id="npc-inv-mount"></div>' +
        '<div class="tab-pane ' + (initialTab === 'affinities' ? 'active' : '') + '" data-pane="affinities" id="npc-aff-mount"></div>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  root.querySelectorAll('.modal-tab').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      root.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b === btn));
      root.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
    };
  });

  document.getElementById('npc-sh-name').textContent = pin.name || 'NPC';
    let npcGrimHandle = null;
  const syncNpcGrimVisibility = () => {
    const tBtn = document.getElementById('npc-sh-tab-grimoire');
    if (!tBtn) return;
    const show = isPinSpellcaster(pin);
    tBtn.classList.toggle('hidden', !show);
    if (!show && tBtn.classList.contains('active')) {
      root.querySelector('[data-tab="sheet"]')?.click();
    }
    if (show) npcGrimHandle?.refresh();
  };

  const syncNpcHeader = () => {
    const cls = pin.sheet.className?.trim() || 'Sem classe';
    const sub = pin.sheet.subclassName?.trim();
    document.getElementById('npc-sh-class-badge').textContent =
      cls + (sub ? ' (' + sub + ')' : '') + ' • Nv ' + (pin.sheet.level || 1);
    syncNpcGrimVisibility();
  };
  syncNpcHeader();

  const secChk = document.getElementById('npc-sh-secret');
  if (secChk) {
    secChk.onchange = () => {
      npcSecretRoll = secChk.checked;
    };
  }

  const persistNpc = (extra = {}) => {
    updatePin(sceneId, pin.id, {
      sheet: pin.sheet,
      bag: pin.bag,
      equipment: pin.equipment,
      macros: pin.macros,
      spells: pin.spells,
      spellbook: pin.spellbook,
      ...extra
    });
    if (board) board.requestRender();
  };

  // 1. Subaba Ficha 5e (idêntica aos jogadores)
  const sheetHandle = mountDnd5eSheet({
    container: document.getElementById('npc-sheet-mount'),
    pin,
    sceneId,
    isNpc: true,
    getSecret: () => npcSecretRoll && state.role === 'gm',
    onPersist: (extra) => {
      persistNpc(extra);
      npcGrimHandle?.refresh();
    },
    onHeaderRefresh: syncNpcHeader
  });

  npcGrimHandle = mountGrimoireTab({
    container: document.getElementById('npc-grim-mount'),
    pin,
    sceneId,
    board,
    getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
    getSecret: () => npcSecretRoll && state.role === 'gm',
    onPersist: (extra) => persistNpc(extra)
  });
  syncNpcGrimVisibility();

  // 2. Subaba Inventário & Corpo Humano (idêntica aos jogadores)
    const invHandle = mountInventoryAndBody({
    container: document.getElementById('npc-inv-mount'),
    pin,
    sceneId,
    board,
    showDocs: false,
    getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
    getSecret: () => npcSecretRoll && state.role === 'gm',
    onPersist: (extra) => persistNpc(extra),
    onAfterChange: () => sheetHandle.refreshEquippedAttacks?.()
  });

  mountDamageAffinitiesPanel({
    container: document.getElementById('npc-aff-mount'),
    pin,
    onPersist: (extra) => persistNpc(extra)
  });

  const onStatsEvent = () => {
    sheetHandle.syncExternalStats();
    invHandle.renderBodyDoll();
  };
    const onBagUpdated = (ev) => {
    if (ev.detail?.pinId === pin.id) {
      invHandle.renderInventoryAndBody();
      persistNpc();
    }
  };
  const onSpellsUpdated = (ev) => {
    if (ev.detail?.pinId === pin.id) npcGrimHandle?.refresh();
  };
  window.addEventListener('vtt:remote-sync', onStatsEvent);
  window.addEventListener('vtt:pin-stats-changed', onStatsEvent);
  window.addEventListener('vtt:bag-updated', onBagUpdated);
  window.addEventListener('vtt:spells-updated', onSpellsUpdated);

  const close = setupPopupWindowBehavior({
    root,
    pin,
    board,
    isGM,
    onExtraCleanup: () => {
      window.removeEventListener('vtt:remote-sync', onStatsEvent);
      window.removeEventListener('vtt:pin-stats-changed', onStatsEvent);
      window.removeEventListener('vtt:bag-updated', onBagUpdated);
      window.removeEventListener('vtt:spells-updated', onSpellsUpdated);
      tempUrls.forEach((u) => URL.revokeObjectURL(u));
    }
  });

  document.getElementById('npc-sh-open-profile').onclick = () => {
    close();
    window.dispatchEvent(new CustomEvent('vtt:open-pin', { detail: { pin, sceneId } }));
  };
}

/**
 * Criação Rápida (1 tela única) ou redirecionamento direto para o Pop-up Unificado se for edição.
 */
export async function openPlayerEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  if (mode === 'edit' && pin) {
    return openPlayerHub({ pin, sceneId, board, initialTab: 'profile' });
  }

  const root = document.getElementById('modal-root');
  const isGM = state.role === 'gm';
  const tempUrls = [];
  let draftDialogueId = null;
  let dialogueUrl = null;
  let draftFrontSpriteId = null;
  let frontSpriteUrl = null;

  const sizeOptions = Object.entries(DND_SIZES)
    .map(([key, spec]) => '<option value="' + key + '">' + spec.label + '</option>')
    .join('');

  root.innerHTML =
    '<div class="modal-card quick-create-card">' +
      '<div class="pin-viewer-header">' +
        '<div class="pin-avatar doc-avatar">' +
          '<span class="pin-avatar-svg" style="color:var(--accent-bright)">' + getUiIcon('user', 24) + '</span>' +
        '</div>' +
        '<div class="pin-viewer-title">' +
          '<h3>Novo Personagem</h3>' +
          '<div class="pin-badges"><span class="mini-badge">Criação Rápida • Ficha 5e pronta</span></div>' +
        '</div>' +
      '</div>' +

      '<div class="modal-scroll-body">' +
        '<div class="field-grid-2">' +
          '<label class="field">' +
            '<span>Nome do Personagem</span>' +
            '<input class="modal-input" id="pl-cr-name" type="text" placeholder="Ex.: Lyra / Kaelen" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Tamanho (D&D 5e)</span>' +
            '<select id="pl-cr-size" class="modal-select">' + sizeOptions + '</select>' +
          '</label>' +
        '</div>' +

          '<label class="field field-inline">' +
          '<span>Cor do Pin</span>' +
          '<input type="color" id="pl-cr-color" />' +
        '</label>' +

        '<label class="field">' +
          '<span>Senha do Personagem (opcional)</span>' +
          '<input class="modal-input" id="pl-cr-pass" type="text" maxlength="16" autocomplete="off" placeholder="Ex.: 1234 — protege ao trocar de aparelho" />' +
        '</label>' +

        '<div class="quick-media-grid">' +
          '<div class="quick-media-slot">' +
            '<div class="sprite-preview doc-thumb-checkered" id="pl-cr-diag-prev"><span class="thumb-empty">RETRATO</span></div>' +
            '<span class="sprite-label">Imagem para Conversa (opcional)</span>' +
            '<div class="sprite-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" id="pl-cr-diag-up">Subir</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-sm" id="pl-cr-diag-clr" title="Remover">' + getUiIcon('close', 12) + '</button>' +
            '</div>' +
            '<input type="file" id="pl-cr-diag-file" accept="image/png,image/webp,image/jpeg,image/*" hidden />' +
          '</div>' +

          '<div class="quick-media-slot">' +
            '<div class="sprite-preview doc-thumb-checkered" id="pl-cr-sp-prev"><span class="thumb-empty">FRENTE</span></div>' +
            '<span class="sprite-label">Sprite do Mapa (opcional)</span>' +
            '<div class="sprite-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" id="pl-cr-sp-up">Subir</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-sm" id="pl-cr-sp-clr" title="Remover">' + getUiIcon('close', 12) + '</button>' +
            '</div>' +
            '<input type="file" id="pl-cr-sp-file" accept="image/*" hidden />' +
          '</div>' +
        '</div>' +

        '<p class="hint-text">Classe, raça, CA automática, atributos, equipamentos, macros e sprites ficam editáveis direto no pop-up assim que o personagem entrar no mapa.</p>' +
      '</div>' +

      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" id="pl-cr-cancel">Cancelar</button>' +
        '<button type="button" class="btn btn-primary" id="pl-cr-save">' + getUiIcon('plus', 14) + '<span>Criar e Abrir Ficha</span></button>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const nameInput = document.getElementById('pl-cr-name');
  const sizeSelect = document.getElementById('pl-cr-size');
  const colorInput = document.getElementById('pl-cr-color');

  nameInput.value = 'Jogador ' + ((getSceneById(sceneId)?.pins?.length || 0) + 1);
  sizeSelect.value = 'medium';
  colorInput.value = '#2563eb';
  attachColorPicker(colorInput);

  const diagPrev = document.getElementById('pl-cr-diag-prev');
  const diagFile = document.getElementById('pl-cr-diag-file');
  document.getElementById('pl-cr-diag-up').onclick = () => diagFile.click();
  document.getElementById('pl-cr-diag-clr').onclick = () => {
    draftDialogueId = null;
    dialogueUrl = null;
    diagPrev.innerHTML = '<span class="thumb-empty">RETRATO</span>';
  };
  diagFile.onchange = async (e) => {
    const file = e.target.files?.[0];
    diagFile.value = '';
    if (!file) return;
    try {
      const media = await processDialogueImage(file);
      await saveMediaRecord(media);
      draftDialogueId = media.id;
      dialogueUrl = URL.createObjectURL(media.blob);
      tempUrls.push(dialogueUrl);
      diagPrev.innerHTML = '<img src="' + dialogueUrl + '" alt="" />';
      showToast('Retrato pronto (' + formatBytes(media.compressedSize) + ').');
    } catch {
      showToast('Erro ao processar retrato.', 'error');
    }
  };

  const spPrev = document.getElementById('pl-cr-sp-prev');
  const spFile = document.getElementById('pl-cr-sp-file');
  document.getElementById('pl-cr-sp-up').onclick = () => spFile.click();
  document.getElementById('pl-cr-sp-clr').onclick = () => {
    draftFrontSpriteId = null;
    frontSpriteUrl = null;
    spPrev.innerHTML = '<span class="thumb-empty">FRENTE</span>';
  };
  spFile.onchange = async (e) => {
    const file = e.target.files?.[0];
    spFile.value = '';
    if (!file) return;
    try {
      const media = await compressImage(file, { maxSide: 512, quality: 0.88 });
      await saveMediaRecord(media);
      draftFrontSpriteId = media.id;
      frontSpriteUrl = URL.createObjectURL(media.blob);
      tempUrls.push(frontSpriteUrl);
      spPrev.innerHTML = '<img src="' + frontSpriteUrl + '" alt="" />';
      showToast('Sprite pronto (' + formatBytes(media.compressedSize) + ').');
    } catch {
      showToast('Erro ao processar sprite.', 'error');
    }
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('pl-cr-cancel').onclick = close;

  const createNow = () => {
    const sc = getSceneById(sceneId);
    const jitterX = (Math.random() - 0.5) * 90;
    const jitterY = (Math.random() - 0.5) * 90;
    const spawnX = position?.x ?? Math.max(40, Math.min((sc?.width || 800) - 40, (sc?.width || 800) / 2 + jitterX));
    const spawnY = position?.y ?? Math.max(40, Math.min((sc?.height || 600) - 40, (sc?.height || 600) / 2 + jitterY));

    const created = addPlayerPin(sceneId, {
      name: nameInput.value.trim() || 'Personagem',
      roleTag: 'player',
      sizeKey: sizeSelect.value,
      color: colorInput.value,
      description: '',
      gmNotes: '',
      iconId: 'star',
      dialogueImageId: draftDialogueId,
      sprites: { front: draftFrontSpriteId, back: null, left: null, right: null },
      x: spawnX,
      y: spawnY,
      hp: 20,
      maxHp: 20,
      ac: 10,
      macros: [],
      sheet: createDefaultDnd5eSheet(),
      accessPin: (document.getElementById('pl-cr-pass')?.value || '').trim(),
      hidden: false
    });

    if (created) {
      if (isGM) setSelectedPin(created.id);
      else setActivePlayerPin(created.id);

      const mediaIds = [draftDialogueId, draftFrontSpriteId].filter(Boolean);
      window.dispatchEvent(new CustomEvent('vtt:player-pin-saved', { detail: { sceneId, pin: created, mediaIds } }));
    }

    close();
    board.requestRender();
    showToast('Personagem "' + (created?.name || 'Jogador') + '" pronto!');

    if (created) {
      openPlayerHub({ pin: created, sceneId, board, initialTab: 'sheet' });
    }
  };

  document.getElementById('pl-cr-save').onclick = createNow;
  nameInput.onkeydown = (e) => { if (e.key === 'Enter') createNow(); };

  nameInput.focus();
  nameInput.select();
}

/**
 * Modal de boas-vindas / escolha do Jogador.
 */
export async function openPlayerJoinModal({ sceneId, board }) {
  const root = document.getElementById('modal-root');
  const scene = getSceneById(sceneId);
  if (!root || !scene) return;

  const existingPlayers = (scene.pins || []).filter(
    (p) => p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')
  );
  const tempUrls = [];
  const thumbs = new Map();

  for (const p of existingPlayers) {
    const imgId = p.dialogueImageId || p.sprites?.front || p.sprites?.right || p.sprites?.left || p.sprites?.back;
    if (imgId) {
      const u = await getMediaPreviewUrl(imgId);
      if (u) {
        thumbs.set(p.id, u);
        tempUrls.push(u);
      }
    }
  }

  root.innerHTML =
    '<div class="modal-card modal-card-wide">' +
      '<div class="pin-viewer-header">' +
        '<div class="pin-avatar doc-avatar">' +
          '<span class="pin-avatar-svg" style="color:var(--accent-bright)">' + getUiIcon('user', 26) + '</span>' +
        '</div>' +
        '<div class="pin-viewer-title">' +
          '<h3>Seu Personagem na Mesa</h3>' +
          '<div class="pin-badges"><span class="mini-badge">Ficha D&D 5e • Inventário • Diário</span></div>' +
        '</div>' +
      '</div>' +

      '<div class="modal-scroll-body">' +
        '<div class="mp-card">' +
          '<div class="dnd-card-title">' + getUiIcon('plus', 14) + '<span>Criar Novo Personagem</span></div>' +
          '<p class="hint-text">Crie seu Pin em poucos segundos com Ficha 5e automática, mochila, diário e edição de sprites direto no pop-up.</p>' +
          '<button type="button" class="btn btn-primary" id="pl-join-create">' + getUiIcon('plus', 14) + '<span>Criar Novo Personagem</span></button>' +
        '</div>' +
        (existingPlayers.length
          ? '<div class="mp-card">' +
              '<div class="dnd-card-title">' + getUiIcon('users', 14) + '<span>Ou assumir um Personagem já no mapa</span></div>' +
              '<div id="pl-join-list" class="bag-items-list"></div>' +
            '</div>'
          : '') +
      '</div>' +

      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" id="pl-join-close">Ver Mapa Primeiro</button>' +
      '</div>' +
    '</div>';

    let joinClosed = false;
  const avatarBoxes = new Map();

  const onJoinMediaArrived = async (ev) => {
    const arrivedId = ev.detail?.id;
    if (!arrivedId || joinClosed) return;
    for (const p of existingPlayers) {
      const imgId = p.dialogueImageId || p.sprites?.front || p.sprites?.right || p.sprites?.left || p.sprites?.back;
      if (imgId === arrivedId) {
        const box = avatarBoxes.get(p.id);
        if (!box) continue;
        const u = await getMediaPreviewUrl(arrivedId);
        if (u) {
          if (joinClosed) {
            URL.revokeObjectURL(u);
            return;
          }
          tempUrls.push(u);
          box.innerHTML = '<img src="' + u + '" alt="" />';
        }
      }
    }
  };
  window.addEventListener('vtt:media-arrived', onJoinMediaArrived);

  const close = () => {
    joinClosed = true;
    window.removeEventListener('vtt:media-arrived', onJoinMediaArrived);
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  const listEl = document.getElementById('pl-join-list');
  if (listEl) {
    existingPlayers.forEach((p) => {
      const expectedPass = String(p.accessPin || '').trim();
      const hasPass = expectedPass.length > 0;

      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.gap = '6px';

      const row = document.createElement('div');
      row.className = 'scene-item';
      const url = thumbs.get(p.id);
      const pColor = p.color || '#2563eb';
      row.innerHTML =
        '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
          '<div class="pin-avatar" style="width:36px;height:36px;border-color:' + pColor + ';">' +
            (url ? '<img src="' + url + '" alt="" />' : '<span class="pin-avatar-svg" style="color:' + pColor + '">' + getIconMarkup(p.iconId || getDefaultIconForPin(p), 18) + '</span>') +
          '</div>' +
          '<div class="macro-row-info"><strong></strong><span class="hint-text"></span></div>' +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-sm pl-claim-btn">' +
          (hasPass ? getUiIcon('lock', 12) + '<span>Assumir</span>' : 'Assumir') +
        '</button>';

      avatarBoxes.set(p.id, row.querySelector('.pin-avatar'));
      row.querySelector('strong').textContent = p.name || 'Personagem';
      const cls = p.sheet?.className?.trim() ? p.sheet.className + ' • Nv ' + (p.sheet.level || 1) : 'Personagem Jogador';
      row.querySelector('.hint-text').textContent = cls + (hasPass ? ' • Protegido por senha' : '');

        const claimNow = () => {
        setActivePlayerPin(p.id);
        window.dispatchEvent(
          new CustomEvent('vtt:player-pin-claimed', { detail: { sceneId: scene.id, pin: p } })
        );
        close();
        showToast('Você assumiu "' + p.name + '".');
        openPlayerHub({ pin: p, sceneId: scene.id, board });
      };

      const passBox = document.createElement('div');
      passBox.className = 'hidden';
      passBox.style.display = 'flex';
      passBox.style.gap = '6px';
      passBox.style.alignItems = 'center';
      passBox.style.padding = '6px 8px';
      passBox.style.borderRadius = '8px';
      passBox.style.background = 'var(--input-bg)';
      passBox.style.border = '1px solid var(--border-subtle)';
      passBox.innerHTML =
        '<input class="modal-input pl-pass-inp" type="password" maxlength="16" autocomplete="off" placeholder="Digite a senha do personagem" style="flex:1;min-width:0;" />' +
        '<button type="button" class="btn btn-primary btn-sm pl-pass-ok">Entrar</button>' +
        '<button type="button" class="btn btn-secondary btn-sm pl-pass-cancel">Cancelar</button>';

      const passInp = passBox.querySelector('.pl-pass-inp');
      const verifyPass = () => {
        if (passInp.value.trim() === expectedPass) {
          claimNow();
        } else {
          showToast('Senha incorreta para "' + (p.name || 'Personagem') + '".', 'error');
          passInp.focus();
          passInp.select();
        }
      };

      passBox.querySelector('.pl-pass-ok').onclick = verifyPass;
      passBox.querySelector('.pl-pass-cancel').onclick = () => {
        passInp.value = '';
        passBox.classList.add('hidden');
      };
      passInp.onkeydown = (e) => {
        if (e.key === 'Enter') verifyPass();
      };

      row.querySelector('.pl-claim-btn').onclick = () => {
        if (!hasPass) {
          claimNow();
          return;
        }
        const willOpen = passBox.classList.contains('hidden');
        listEl.querySelectorAll('.pl-pass-box').forEach((b) => b.classList.add('hidden'));
        if (willOpen) {
          passBox.classList.remove('hidden');
          passInp.value = '';
          passInp.focus();
        }
      };

      passBox.classList.add('pl-pass-box');
      wrap.appendChild(row);
      wrap.appendChild(passBox);
      listEl.appendChild(wrap);
    });
  }

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  document.getElementById('pl-join-close').onclick = close;
  document.getElementById('pl-join-create').onclick = () => {
    close();
    openPlayerEditor({ mode: 'create', sceneId: scene.id, board });
  };
}
// FIM DO PLAYERS.JS
