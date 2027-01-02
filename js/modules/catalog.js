/**
 * Catálogo Oficial Completo D&D 5e (2014) + Itens Criados pelo Mestre + Imagens (.png transparente)
 * + Regras rígidas de Espaços do Corpo Humano, 1 Mão / 2 Mãos, Ataques no Chat 3D
 * + Renderização de Esferas de Armas Equipadas ao redor do Token no tabuleiro.
 */

import {
  state,
  getActiveScene,
  getCombatTarget,
  applyHealToPin,
  updatePin,
  addCustomCatalogItem,
  removeCustomCatalogItem,
  setCatalogItemImage
} from '../core/state.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { formatBytes } from '../core/media.js';
import { getUiIcon } from './icons.js';
import { showToast, showModalConfirm } from './ui.js';
import { rollMacroToChat, rollFormulaToChat } from './chat.js';
import { computeStrictDnd5eAc, getRollRuleModifiers } from './dnd5e.js';

export const BODY_SLOTS = [
  { key: 'head',      label: 'Cabeça',       area: 'head',      accepts: ['head'] },
  { key: 'clothes',   label: 'Roupa',        area: 'clothes',   accepts: ['clothes'] },
  { key: 'leftHand',  label: 'Mão Esquerda', area: 'leftHand',  accepts: ['hand'] },
  { key: 'body',      label: 'Corpo',        area: 'body',      accepts: ['body'] },
  { key: 'rightHand', label: 'Mão Direita',  area: 'rightHand', accepts: ['hand'] },
  { key: 'legs',      label: 'Pernas',       area: 'legs',      accepts: ['legs'] },
  { key: 'acc1',      label: 'Acessório 1',  area: 'acc1',      compact: true, accepts: ['accessory'] },
  { key: 'acc2',      label: 'Acessório 2',  area: 'acc2',      compact: true, accepts: ['accessory'] },
  { key: 'acc3',      label: 'Acessório 3',  area: 'acc3',      compact: true, accepts: ['accessory'] }
];

export const DEFAULT_EQUIPMENT_MAP = {
  head: null,
  clothes: null,
  body: null,
  leftHand: null,
  rightHand: null,
  legs: null,
  acc1: null,
  acc2: null,
  acc3: null
};

const SLOT_LABELS = Object.fromEntries(BODY_SLOTS.map((s) => [s.key, s.label]));

const SLOT_TYPE_LABELS = {
  hand: 'Mãos',
  body: 'Corpo (Armadura)',
  clothes: 'Roupa',
  head: 'Cabeça',
  legs: 'Pernas',
  accessory: 'Acessório',
  bag: 'Mochila'
};

const TOKEN_SIZE_MULT = {
  tiny: 0.5,
  small: 1,
  medium: 1,
  large: 2,
  huge: 3,
  gargantuan: 4
};

export const DND_LIGHT_PRESETS = [
  { id: 'none',     label: 'Não emite luz',                           bright: 0,   dim: 0,   shape: 'circle', angle: 360, color: '#ffa940', flicker: false },
  { id: 'candle',   label: 'Vela (1,5m plena + 1,5m penumbra)',       bright: 1.5, dim: 1.5, shape: 'circle', angle: 360, color: '#ffca7a', flicker: true },
  { id: 'lamp',     label: 'Lâmpada de Óleo (4,5m + 9m)',             bright: 4.5, dim: 9,   shape: 'circle', angle: 360, color: '#ffbd59', flicker: true },
  { id: 'torch',    label: 'Tocha / Magia Luz (6m + 6m)',             bright: 6,   dim: 6,   shape: 'circle', angle: 360, color: '#ffa940', flicker: true },
  { id: 'hooded',   label: 'Lanterna com Capuz (9m + 9m)',            bright: 9,   dim: 9,   shape: 'circle', angle: 360, color: '#ffd166', flicker: false, hoodedDim: 1.5 },
  { id: 'bullseye', label: 'Lanterna Furta-Fogo (Cone 18m + 18m)',    bright: 18,  dim: 18,  shape: 'cone',   angle: 60,  color: '#ffe08a', flicker: false },
  { id: 'daylight', label: 'Magia Luz do Dia (18m + 18m)',            bright: 18,  dim: 18,  shape: 'circle', angle: 360, color: '#fff4c2', flicker: false },
  { id: 'custom',   label: 'Personalizado (manual)',                  bright: 6,   dim: 6,   shape: 'circle', angle: 360, color: '#38bdf8', flicker: false }
];

export function normalizeLightConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const bright = Math.max(0, Number(raw.bright) || 0);
  const dim = Math.max(0, Number(raw.dim) || 0);
  if (bright <= 0 && dim <= 0) return null;
  const shape = raw.shape === 'cone' ? 'cone' : 'circle';
  return {
    bright,
    dim,
    shape,
    angle: shape === 'cone' ? Math.max(15, Math.min(180, Number(raw.angle) || 60)) : 360,
    color: typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : '#ffa940',
    flicker: Boolean(raw.flicker),
    ...(Number(raw.hoodedDim) > 0 ? { hoodedDim: Number(raw.hoodedDim) } : {})
  };
}

export function formatLightLabel(light) {
  const cfg = normalizeLightConfig(light);
  if (!cfg) return '';
  const fmt = (n) => String(n).replace('.', ',');
  const prefix = cfg.shape === 'cone' ? 'Cone' : 'Luz';
  return prefix + ' ' + fmt(cfg.bright) + 'm+' + fmt(cfg.dim) + 'm';
}

/**
 * Catálogo Completo D&D 5e (2014) — Livro do Jogador / SRD.
 */
export const DND_CATALOG_ITEMS = [
  // ARMAS SIMPLES CORPO-A-CORPO (10)
  { id: 'w_adaga', name: 'Adaga', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Perfurante', attackAbility: 'finesse', weight: 0.5, cost: '2 PO', props: 'Acuidade, Leve, Arremesso (6/18m)' },
  { id: 'w_azagaia', name: 'Azagaia', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d6', damageType: 'Perfurante', attackAbility: 'str', weight: 1, cost: '5 PP', props: 'Arremesso (9/36m)' },
  { id: 'w_bordao', name: 'Bordão', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, versatile: '1d8', damage: '1d6', damageType: 'Concussão', attackAbility: 'str', weight: 2, cost: '2 PP', props: 'Versátil (1d8 com 2 mãos)' },
  { id: 'w_clava', name: 'Clava', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '1 PP', props: 'Leve' },
  { id: 'w_clava_grande', name: 'Clava Grande', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '1d8', damageType: 'Concussão', attackAbility: 'str', weight: 5, cost: '2 PP', props: 'Duas Mãos' },
  { id: 'w_foice_curta', name: 'Foice Curta', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Cortante', attackAbility: 'str', weight: 1, cost: '1 PO', props: 'Leve' },
  { id: 'w_lanca', name: 'Lança', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, versatile: '1d8', damage: '1d6', damageType: 'Perfurante', attackAbility: 'str', weight: 1.5, cost: '1 PO', props: 'Arremesso (6/18m), Versátil (1d8)' },
  { id: 'w_maca', name: 'Maça', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d6', damageType: 'Concussão', attackAbility: 'str', weight: 2, cost: '5 PO', props: '—' },
  { id: 'w_machadinha', name: 'Machadinha', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d6', damageType: 'Cortante', attackAbility: 'str', weight: 1, cost: '5 PO', props: 'Leve, Arremesso (6/18m)' },
  { id: 'w_martelo_leve', name: 'Martelo Leve', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '2 PO', props: 'Leve, Arremesso (6/18m)' },

  // ARMAS SIMPLES À DISTÂNCIA (4)
  { id: 'w_arco_curto', name: 'Arco Curto', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', hands: 2, damage: '1d6', damageType: 'Perfurante', attackAbility: 'dex', weight: 1, cost: '25 PO', props: 'Munição (24/96m), Duas Mãos' },
  { id: 'w_besta_leve', name: 'Besta Leve', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', hands: 2, damage: '1d8', damageType: 'Perfurante', attackAbility: 'dex', weight: 2.5, cost: '25 PO', props: 'Munição (24/96m), Recarga, Duas Mãos' },
  { id: 'w_dardo', name: 'Dardo', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Perfurante', attackAbility: 'finesse', weight: 0.1, cost: '5 PC', props: 'Acuidade, Arremesso (6/18m)' },
  { id: 'w_funda', name: 'Funda', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Concussão', attackAbility: 'dex', weight: 0, cost: '1 PP', props: 'Munição (9/36m)' },

  // ARMAS MARCIAIS CORPO-A-CORPO (18)
  { id: 'w_alabarda', name: 'Alabarda', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '1d10', damageType: 'Cortante', attackAbility: 'str', weight: 3, cost: '20 PO', props: 'Pesada, Alcance, Duas Mãos' },
  { id: 'w_chicote', name: 'Chicote', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Cortante', attackAbility: 'finesse', weight: 1.5, cost: '2 PO', props: 'Acuidade, Alcance' },
  { id: 'w_cimitarra', name: 'Cimitarra', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d6', damageType: 'Cortante', attackAbility: 'finesse', weight: 1.5, cost: '25 PO', props: 'Acuidade, Leve' },
  { id: 'w_espada_curta', name: 'Espada Curta', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d6', damageType: 'Perfurante', attackAbility: 'finesse', weight: 1, cost: '10 PO', props: 'Acuidade, Leve' },
  { id: 'w_espada_grande', name: 'Espada Grande (Montante)', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '2d6', damageType: 'Cortante', attackAbility: 'str', weight: 3, cost: '50 PO', props: 'Pesada, Duas Mãos' },
  { id: 'w_espada_longa', name: 'Espada Longa', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, versatile: '1d10', damage: '1d8', damageType: 'Cortante', attackAbility: 'str', weight: 1.5, cost: '15 PO', props: 'Versátil (1d10 com 2 mãos)' },
  { id: 'w_glaive', name: 'Glaive', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '1d10', damageType: 'Cortante', attackAbility: 'str', weight: 3, cost: '20 PO', props: 'Pesada, Alcance, Duas Mãos' },
  { id: 'w_lanca_montaria', name: 'Lança de Montaria', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '1d12', damageType: 'Perfurante', attackAbility: 'str', weight: 3, cost: '10 PO', props: 'Alcance, Especial (2 mãos a pé / 1 mão montado)' },
  { id: 'w_maca_estrela', name: 'Maça Estrela', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d8', damageType: 'Perfurante', attackAbility: 'str', weight: 2, cost: '15 PO', props: '—' },
  { id: 'w_machado_batalha', name: 'Machado de Batalha', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, versatile: '1d10', damage: '1d8', damageType: 'Cortante', attackAbility: 'str', weight: 2, cost: '10 PO', props: 'Versátil (1d10 com 2 mãos)' },
  { id: 'w_machado_grande', name: 'Machado Grande', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '1d12', damageType: 'Cortante', attackAbility: 'str', weight: 3.5, cost: '30 PO', props: 'Pesada, Duas Mãos' },
  { id: 'w_malho', name: 'Malho', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '2d6', damageType: 'Concussão', attackAbility: 'str', weight: 5, cost: '10 PO', props: 'Pesada, Duas Mãos' },
  { id: 'w_mangual', name: 'Mangual', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d8', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '10 PO', props: '—' },
  { id: 'w_martelo_guerra', name: 'Martelo de Guerra', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, versatile: '1d10', damage: '1d8', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '15 PO', props: 'Versátil (1d10 com 2 mãos)' },
  { id: 'w_picareta_guerra', name: 'Picareta de Guerra', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d8', damageType: 'Perfurante', attackAbility: 'str', weight: 1, cost: '5 PO', props: '—' },
  { id: 'w_pique', name: 'Pique (Lança Longa)', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 2, damage: '1d10', damageType: 'Perfurante', attackAbility: 'str', weight: 9, cost: '5 PO', props: 'Pesada, Alcance, Duas Mãos' },
  { id: 'w_rapieira', name: 'Rapieira', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, damage: '1d8', damageType: 'Perfurante', attackAbility: 'finesse', weight: 1, cost: '25 PO', props: 'Acuidade' },
  { id: 'w_tridente', name: 'Tridente', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', hands: 1, versatile: '1d8', damage: '1d6', damageType: 'Perfurante', attackAbility: 'str', weight: 2, cost: '5 PO', props: 'Arremesso (6/18m), Versátil (1d8)' },

  // ARMAS MARCIAIS À DISTÂNCIA (5)
  { id: 'w_arco_longo', name: 'Arco Longo', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', hands: 2, damage: '1d8', damageType: 'Perfurante', attackAbility: 'dex', weight: 1, cost: '50 PO', props: 'Munição (45/180m), Pesada, Duas Mãos' },
  { id: 'w_besta_mao', name: 'Besta de Mão', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', hands: 1, damage: '1d6', damageType: 'Perfurante', attackAbility: 'dex', weight: 1.5, cost: '75 PO', props: 'Munição (9/36m), Leve, Recarga' },
  { id: 'w_besta_pesada', name: 'Besta Pesada', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', hands: 2, damage: '1d10', damageType: 'Perfurante', attackAbility: 'dex', weight: 9, cost: '50 PO', props: 'Munição (30/120m), Pesada, Recarga, Duas Mãos' },
  { id: 'w_rede', name: 'Rede', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', hands: 1, damage: '', damageType: 'Contenção', attackAbility: 'dex', weight: 1.5, cost: '1 PO', props: 'Especial (contém criatura), Arremesso (1,5/4,5m)' },
  { id: 'w_zarabatana', name: 'Zarabatana', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', hands: 1, damage: '1', damageType: 'Perfurante', attackAbility: 'dex', weight: 0.5, cost: '10 PO', props: 'Munição (7,5/30m), Recarga' },

  // ESCUDOS & ARMADURAS (D&D 5e 2014)
  { id: 's_escudo', name: 'Escudo', category: 'armor', subcat: 'Escudo', slotType: 'hand', hands: 1, acBonus: 2, armorType: 'shield', weight: 3, cost: '10 PO', props: '+2 na CA • Ocupa 1 mão (somente 1 escudo ativo)' },
  { id: 's_escudo_madeira', name: 'Escudo de Madeira', category: 'armor', subcat: 'Escudo', slotType: 'hand', hands: 1, acBonus: 2, armorType: 'shield', weight: 3, cost: '10 PO', props: '+2 na CA • Ocupa 1 mão • Ideal para Druidas' },
  { id: 's_escudo_aco', name: 'Escudo de Aço', category: 'armor', subcat: 'Escudo', slotType: 'hand', hands: 1, acBonus: 2, armorType: 'shield', weight: 3, cost: '10 PO', props: '+2 na CA • Ocupa 1 mão • Brasão / Emblema' },

  { id: 'a_acolchoada', name: 'Armadura Acolchoada', category: 'armor', subcat: 'Armadura Leve', slotType: 'body', acBase: 11, armorType: 'light', weight: 4, cost: '5 PO', props: 'CA 11 + DES • Desvantagem em Furtividade' },
  { id: 'a_couro', name: 'Armadura de Couro', category: 'armor', subcat: 'Armadura Leve', slotType: 'body', acBase: 11, armorType: 'light', weight: 5, cost: '10 PO', props: 'CA 11 + DES' },
  { id: 'a_couro_batido', name: 'Armadura de Couro Batido', category: 'armor', subcat: 'Armadura Leve', slotType: 'body', acBase: 12, armorType: 'light', weight: 6.5, cost: '45 PO', props: 'CA 12 + DES' },
  { id: 'a_gibao_peles', name: 'Gibão de Peles', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 12, armorType: 'medium', weight: 6, cost: '10 PO', props: 'CA 12 + DES (máx +2)' },
  { id: 'a_camisao_malha', name: 'Camisão de Malha', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 13, armorType: 'medium', weight: 10, cost: '50 PO', props: 'CA 13 + DES (máx +2)' },
  { id: 'a_brunea', name: 'Brunea', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 14, armorType: 'medium', weight: 22.5, cost: '50 PO', props: 'CA 14 + DES (máx +2) • Desv. Furtividade' },
  { id: 'a_peitoral', name: 'Peitoral', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 14, armorType: 'medium', weight: 10, cost: '400 PO', props: 'CA 14 + DES (máx +2)' },
  { id: 'a_meia_armadura', name: 'Meia-Armadura', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 15, armorType: 'medium', weight: 20, cost: '750 PO', props: 'CA 15 + DES (máx +2) • Desv. Furtividade' },
  { id: 'a_cota_aneis', name: 'Cota de Anéis', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 14, armorType: 'heavy', weight: 20, cost: '30 PO', props: 'CA 14 • Desv. Furtividade' },
  { id: 'a_cota_malha', name: 'Cota de Malha', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 16, armorType: 'heavy', weight: 27.5, cost: '75 PO', props: 'CA 16 • FOR 13 • Desv. Furtividade' },
  { id: 'a_cota_talas', name: 'Cota de Talas', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 17, armorType: 'heavy', weight: 30, cost: '200 PO', props: 'CA 17 • FOR 15 • Desv. Furtividade' },
  { id: 'a_placas', name: 'Armadura de Placas', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 18, armorType: 'heavy', weight: 32.5, cost: '1.500 PO', props: 'CA 18 • FOR 15 • Desv. Furtividade' },

  // VESTUÁRIO, CABEÇA, PERNAS & ACESSÓRIOS
  { id: 'v_roupas_comuns', name: 'Roupas Comuns', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 1.5, cost: '5 PP', props: 'Vestimenta básica do dia a dia' },
  { id: 'v_roupas_viajante', name: 'Roupas de Viajante', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 2, cost: '2 PO', props: 'Resistente para estradas e clima adverso' },
  { id: 'v_roupas_finas', name: 'Roupas Finas', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 3, cost: '15 PO', props: 'Traje nobre para bailes e cortes' },
  { id: 'v_traje_entretenimento', name: 'Traje de Entretenimento', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 2, cost: '5 PO', props: 'Vestes chamativas para apresentações' },
  { id: 'v_vestes_manto', name: 'Vestes / Túnica', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 2, cost: '1 PO', props: 'Túnica de estudioso, clérigo ou conjurador' },
  { id: 'v_roupas_frio', name: 'Roupas de Frio Extremo', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 3.5, cost: '5 PO', props: 'Peles e lã para neve e montanhas' },

  { id: 'v_elmo_ferro', name: 'Elmo de Ferro', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 1.5, cost: '10 PO', props: 'Proteção de cabeça para combate' },
  { id: 'v_capuz_viajante', name: 'Capuz de Viajante', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 0.5, cost: '1 PO', props: 'Protege contra chuva, sol e olhares' },
  { id: 'v_chapeu_arcano', name: 'Chapéu de Conjurador', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 0.3, cost: '5 PO', props: 'Chapéu clássico de mago ou bruxo' },
  { id: 'v_tiara_simples', name: 'Tiara / Diadema', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 0.2, cost: '10 PO', props: 'Ornamento metálico para cabeça' },

  { id: 'v_botas_couro', name: 'Botas de Couro', category: 'wearable', subcat: 'Pernas', slotType: 'legs', weight: 1, cost: '2 PO', props: 'Calçado resistente para longas marchas' },
  { id: 'v_botas_furtivas', name: 'Botas Macias de Viagem', category: 'wearable', subcat: 'Pernas', slotType: 'legs', weight: 0.8, cost: '3 PO', props: 'Solado flexível e silencioso' },
  { id: 'v_grevas_ferro', name: 'Grevas e Perneiras', category: 'wearable', subcat: 'Pernas', slotType: 'legs', weight: 2.5, cost: '15 PO', props: 'Proteção metálica para as pernas' },

  { id: 'v_anel_sinete', name: 'Anel de Sinete', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0, cost: '5 PO', props: 'Selo pessoal de nobreza ou guilda' },
  { id: 'v_capa_viajante', name: 'Capa de Viajante', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 1, cost: '2 PO', props: 'Manto preso nos ombros com broche' },
  { id: 'v_bolsa_componentes', name: 'Bolsa de Componentes', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 1, cost: '25 PO', props: 'Componentes materiais sem custo específico' },
  { id: 'v_foco_arcano_cristal', name: 'Foco Arcano: Cristal', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0.5, cost: '10 PO', props: 'Foco de conjuração arcana' },
  { id: 'v_foco_arcano_orbe', name: 'Foco Arcano: Orbe', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 1.5, cost: '20 PO', props: 'Foco de conjuração arcana' },
  { id: 'v_foco_arcano_bastao', name: 'Foco Arcano: Bastão', category: 'wearable', subcat: 'Acessório', slotType: 'hand', hands: 1, weight: 1, cost: '10 PO', props: 'Foco de conjuração arcana (1 mão)' },
  { id: 'v_foco_arcano_cajado', name: 'Foco Arcano: Cajado', category: 'wearable', subcat: 'Acessório', slotType: 'hand', hands: 1, versatile: '1d8', damage: '1d6', damageType: 'Concussão', attackAbility: 'str', weight: 2, cost: '5 PO', props: 'Foco arcano • Também serve como Bordão (Versátil 1d8)' },
  { id: 'v_foco_arcano_varinha', name: 'Foco Arcano: Varinha', category: 'wearable', subcat: 'Acessório', slotType: 'hand', hands: 1, weight: 0.5, cost: '10 PO', props: 'Foco de conjuração arcana (1 mão)' },
  { id: 'v_foco_druidico_visco', name: 'Foco Druídico: Ramo de Visco', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0, cost: '1 PO', props: 'Foco de conjuração druídica' },
  { id: 'v_foco_druidico_totem', name: 'Foco Druídico: Totem', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0, cost: '1 PO', props: 'Foco de conjuração druídica' },
  { id: 'v_foco_druidico_cajado', name: 'Foco Druídico: Cajado de Madeira', category: 'wearable', subcat: 'Acessório', slotType: 'hand', hands: 1, versatile: '1d8', damage: '1d6', damageType: 'Concussão', attackAbility: 'str', weight: 2, cost: '5 PO', props: 'Foco druídico • Serve como Bordão' },
  { id: 'v_foco_druidico_varinha', name: 'Foco Druídico: Varinha de Teixo', category: 'wearable', subcat: 'Acessório', slotType: 'hand', hands: 1, weight: 0.5, cost: '10 PO', props: 'Foco de conjuração druídica (1 mão)' },
  { id: 'v_simbolo_amuleto', name: 'Símbolo Sagrado: Amuleto', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0.5, cost: '5 PO', props: 'Foco de conjuração divina usado no pescoço' },
  { id: 'v_simbolo_emblema', name: 'Símbolo Sagrado: Emblema', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0, cost: '5 PO', props: 'Foco divino gravado em escudo ou armadura' },
  { id: 'v_simbolo_relicario', name: 'Símbolo Sagrado: Relicário', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 1, cost: '5 PO', props: 'Foco divino contendo relíquia sagrada' },

  // CONSUMÍVEIS & ARREMESSÁVEIS
    { id: 'g_pocao_cura', name: 'Poção de Cura', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '2d4+2', damageType: 'Cura', attackAbility: 'none', weight: 0.25, cost: '50 PO', props: 'Recupera 2d4+2 PV ao beber' },
  { id: 'g_pocao_cura_maior', name: 'Poção de Cura Maior', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '4d4+4', damageType: 'Cura', attackAbility: 'none', weight: 0.25, cost: '150 PO', props: 'Recupera 4d4+4 PV ao beber' },
  { id: 'g_pocao_cura_superior', name: 'Poção de Cura Superior', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '8d4+8', damageType: 'Cura', attackAbility: 'none', weight: 0.25, cost: '500 PO', props: 'Recupera 8d4+8 PV ao beber' },
  { id: 'g_pocao_cura_suprema', name: 'Poção de Cura Suprema', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '10d4+20', damageType: 'Cura', attackAbility: 'none', weight: 0.25, cost: '1.500 PO', props: 'Recupera 10d4+20 PV ao beber' },
  { id: 'g_antidoto', name: 'Antídoto (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'bag', weight: 0.1, cost: '50 PO', props: 'Vantagem em salvaguardas contra veneno por 1h' },
  { id: 'g_veneno_basico', name: 'Veneno Básico (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '1d4', damageType: 'Veneno', attackAbility: 'none', weight: 0, cost: '100 PO', props: 'Aplica em 1 arma ou 3 munições • CD 10 CON ou +1d4 veneno' },
  { id: 'g_agua_benta', name: 'Água Benta (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'hand', hands: 1, damage: '2d6', damageType: 'Radiante', attackAbility: 'dex', weight: 0.5, cost: '25 PO', props: 'Arremesso (6m) contra corruptores e mortos-vivos' },
  { id: 'g_fogo_alquimico', name: 'Fogo Alquímico', category: 'gear', subcat: 'Consumível', slotType: 'hand', hands: 1, damage: '1d4', damageType: 'Fogo', attackAbility: 'dex', weight: 0.5, cost: '50 PO', props: 'Arremesso (6m) • 1d4 fogo por turno até apagar' },
  { id: 'g_acido', name: 'Ácido (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'hand', hands: 1, damage: '2d6', damageType: 'Ácido', attackAbility: 'dex', weight: 0.5, cost: '25 PO', props: 'Arremesso (6m)' },
  { id: 'g_oleo', name: 'Óleo (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'hand', hands: 1, damage: '5', damageType: 'Fogo', attackAbility: 'dex', weight: 0.5, cost: '1 PP', props: 'Arremesso (6m) • +5 de dano de fogo por 2 rodadas' },

  // MUNIÇÕES
  { id: 'g_flechas', name: 'Flechas (20)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Munição para Arcos' },
  { id: 'g_virotes', name: 'Virotes de Besta (20)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.75, cost: '1 PO', props: 'Munição para Bestas' },
  { id: 'g_balas_funda', name: 'Balas de Funda (20)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.75, cost: '4 PC', props: 'Munição para Funda' },
  { id: 'g_agulhas', name: 'Agulhas de Zarabatana (50)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Munição para Zarabatana' },

  // EQUIPAMENTOS DE AVENTURA
  { id: 'g_abaco', name: 'Ábaco', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '2 PO', props: 'Instrumento de cálculo comercial' },
  { id: 'g_algemas', name: 'Algemas', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 3, cost: '2 PO', props: 'CD 20 DES para escapar ou FOR para quebrar' },
  { id: 'g_aljava', name: 'Aljava', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Armazena até 20 flechas' },
  { id: 'g_ampulheta', name: 'Ampulheta', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '25 PO', props: 'Mede 1 hora com precisão' },
  { id: 'g_apito', name: 'Apito de Advertência', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0, cost: '5 PC', props: 'Sinalização sonora à distância' },
  { id: 'g_ariete', name: 'Aríete Portátil', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 2, weight: 17.5, cost: '4 PO', props: '+4 em testes de FOR para arrombar portas (2 mãos)' },
  { id: 'g_armadilha_caca', name: 'Armadilha de Caça', category: 'gear', subcat: 'Aventura', slotType: 'bag', damage: '1d4', damageType: 'Perfurante', attackAbility: 'none', weight: 12.5, cost: '5 PO', props: 'CD 13 DES ou 1d4 perfurante e movimento 0' },
  { id: 'g_arpeu', name: 'Arpéu', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2, cost: '2 PO', props: 'Gancho de ferro para escalada' },
  { id: 'g_balanca', name: 'Balança de Mercador', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1.5, cost: '5 PO', props: 'Pesa moedas, gemas e pó' },
  { id: 'g_balde', name: 'Balde', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '5 PC', props: 'Capacidade de 12 litros' },
  { id: 'g_bau', name: 'Baú', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 12.5, cost: '5 PO', props: 'Armazena até 150 kg de itens' },
  { id: 'g_bolsa', name: 'Algibeira (Bolsa)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '5 PP', props: 'Carrega até 3 kg ou 20 balas de funda' },
  { id: 'g_cadeado', name: 'Cadeado', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '10 PO', props: 'Com chave • CD 15 Ferramentas de Ladrão' },
  { id: 'g_caixa_fogo', name: 'Caixa de Fogo', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '5 PP', props: 'Pederneira e isca para acender fogo' },
  { id: 'g_caneta_tinta', name: 'Caneta Tinteiro e Tinta', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.1, cost: '10 PO', props: 'Escrita de mapas, cartas e pergaminhos' },
  { id: 'g_cantil', name: 'Cantil', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PP', props: 'Armazena 2 litros de líquido' },
  { id: 'g_cobertor', name: 'Cobertor', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1.5, cost: '5 PP', props: 'Proteção contra o frio noturno' },
  { id: 'g_corda_canhamo', name: 'Corda de Cânhamo (15m)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 5, cost: '1 PO', props: '2 PV • CD 17 FOR para arrebentar' },
  { id: 'g_corda_seda', name: 'Corda de Seda (15m)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '10 PO', props: 'Leve e resistente • CD 17 FOR' },
  { id: 'g_corrente', name: 'Corrente (3m)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 5, cost: '5 PO', props: '10 PV • CD 20 FOR para romper' },
  { id: 'g_esferas', name: 'Esferas de Metal (1.000)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '1 PO', props: 'Cobre 3m² • CD 10 DES ou cai prostrado' },
  { id: 'g_espelho_aco', name: 'Espelho de Aço', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.25, cost: '5 PO', props: 'Útil para espiar esquinas e criaturas petrificantes' },
  { id: 'g_estojo_mapas', name: 'Estojo de Mapas ou Pergaminhos', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Protege até 10 folhas enroladas' },
  { id: 'g_estojo_virotes', name: 'Estojo de Virotes', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Armazena até 20 virotes de besta' },
  { id: 'g_estrepes', name: 'Estrepes (Bolsa com 20)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '1 PO', props: 'Cobre 1,5m² • CD 15 DES ou 1 perfurante e para' },
  { id: 'g_frasco_vidro', name: 'Frasco / Garrafa de Vidro', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Recipiente para poções e líquidos' },
  { id: 'g_giz', name: 'Giz (1 pedaço)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0, cost: '1 PC', props: 'Marcar caminhos em masmorras' },
  { id: 'g_grimorio', name: 'Grimório', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1.5, cost: '50 PO', props: '100 páginas em branco para magias de Mago' },
  { id: 'g_kit_refeicao', name: 'Kit de Refeição', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '2 PP', props: 'Caneca, talheres, frigideira e prato' },
    { id: 'g_lampada', name: 'Lâmpada de Óleo', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 1, weight: 0.5, cost: '5 PP', light: { bright: 4.5, dim: 9, shape: 'circle', color: '#ffbd59', flicker: true }, props: 'Luz plena 4,5m + penumbra 9m por 6h (1 mão)' },
  { id: 'g_lanterna_capuz', name: 'Lanterna com Capuz', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 1, weight: 1, cost: '5 PO', light: { bright: 9, dim: 9, shape: 'circle', color: '#ffd166', flicker: false, hoodedDim: 1.5 }, props: 'Luz plena 9m + penumbra 9m por 6h (1 mão)' },
  { id: 'g_lanterna_furta', name: 'Lanterna Furta-Fogo', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 1, weight: 1, cost: '10 PO', light: { bright: 18, dim: 18, shape: 'cone', angle: 60, color: '#ffe08a', flicker: false }, props: 'Cone 60°: 18m luz plena + 18m penumbra por 6h (1 mão)' },
  { id: 'g_lente_aumento', name: 'Lente de Aumento', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0, cost: '100 PO', props: 'Vantagem em Investigação para detalhes minúsculos' },
  { id: 'g_livro', name: 'Livro', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '25 PO', props: 'Tratado, diário ou tomo de conhecimento' },
  { id: 'g_luneta', name: 'Luneta', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1.000 PO', props: 'Amplia objetos distantes em 2x' },
  { id: 'g_marreta', name: 'Marreta', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 2, weight: 5, cost: '2 PO', props: 'Quebrar pedra, madeira e travas (2 mãos)' },
  { id: 'g_martelo_comum', name: 'Martelo e Pítons (10)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '1,5 PO', props: 'Fixação em pedra e travamento de portas' },
  { id: 'g_mochila', name: 'Mochila', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PO', props: 'Carrega até 15 kg de equipamento' },
  { id: 'g_pa', name: 'Pá', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PO', props: 'Escavação de solo e acampamentos' },
  { id: 'g_panela', name: 'Panela de Ferro', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 5, cost: '2 PO', props: 'Preparo de refeições em acampamento' },
  { id: 'g_papel', name: 'Pergaminho / Papel (5 folhas)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0, cost: '5 PP', props: 'Folhas para notas, cartas e mapas' },
  { id: 'g_pe_cabra', name: 'Pé de Cabra', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PO', props: 'Vantagem em testes de FOR com alavanca' },
  { id: 'g_pedra_amolar', name: 'Pedra de Amolar', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1 PC', props: 'Manutenção de lâminas' },
  { id: 'g_picareta_minerador', name: 'Picareta de Minerador', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 5, cost: '2 PO', props: 'Escavação em rocha' },
  { id: 'g_racao', name: 'Ração de Viagem (1 dia)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '5 PP', props: 'Alimento seco para 1 dia' },
  { id: 'g_roldana', name: 'Roldana e Polia', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '1 PO', props: 'Permite erguer até 4x o peso normal' },
  { id: 'g_sabao', name: 'Sabão', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0, cost: '2 PC', props: 'Higiene básica' },
  { id: 'g_saco', name: 'Saco de Estopa', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.25, cost: '1 PC', props: 'Carrega até 15 kg de saque' },
  { id: 'g_saco_dormir', name: 'Saco de Dormir', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 3.5, cost: '1 PO', props: 'Essencial para descanso longo ao ar livre' },
  { id: 'g_sino', name: 'Sino', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0, cost: '1 PO', props: 'Alarme improvisado em acampamento' },
  { id: 'g_tenda', name: 'Tenda (2 pessoas)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 10, cost: '2 PO', props: 'Abrigo portátil de lona' },
    { id: 'g_tocha', name: 'Tocha', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 1, damage: '1', damageType: 'Fogo', attackAbility: 'str', weight: 0.5, cost: '1 PC', light: { bright: 6, dim: 6, shape: 'circle', color: '#ffa940', flicker: true }, props: 'Luz plena 6m + penumbra 6m por 1h (1 mão)' },
  { id: 'g_vara_3m', name: 'Vara de Madeira (3 metros)', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 2, weight: 3.5, cost: '5 PC', props: 'Testar armadilhas e pisos à distância (2 mãos)' },
    { id: 'g_vela', name: 'Velas (5 unidades)', category: 'gear', subcat: 'Aventura', slotType: 'hand', hands: 1, weight: 0, cost: '5 PC', light: { bright: 1.5, dim: 1.5, shape: 'circle', color: '#ffca7a', flicker: true }, props: 'Luz plena 1,5m + penumbra 1,5m por 1h cada (1 mão)' },

  // KITS, FERRAMENTAS & INSTRUMENTOS
  { id: 't_curandeiro', name: 'Kit de Curandeiro', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1.5, cost: '5 PO', props: '10 usos • Estabiliza criatura com 0 PV sem teste' },
  { id: 't_escalada', name: 'Kit de Escalada', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 6, cost: '25 PO', props: 'Pítons, arreio, luvas e botas com travas' },
  { id: 't_ladrao', name: 'Ferramentas de Ladrão', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 0.5, cost: '25 PO', props: 'Gazuas, lima e espelho para fechaduras e armadilhas' },
  { id: 't_herbalismo', name: 'Kit de Herbalismo', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1.5, cost: '5 PO', props: 'Permite preparar antídotos e poções de cura' },
  { id: 't_disfarce', name: 'Kit de Disfarce', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1.5, cost: '25 PO', props: 'Cosméticos, tintura e acessórios para alterar aparência' },
  { id: 't_falsificacao', name: 'Kit de Falsificação', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 2.5, cost: '15 PO', props: 'Tintas, papéis, selos e cera para documentos falsos' },
  { id: 't_venenos', name: 'Kit de Venenos', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1, cost: '50 PO', props: 'Frascos e produtos químicos para manusear venenos' },
  { id: 't_alquimista', name: 'Suprimentos de Alquimista', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 4, cost: '50 PO', props: 'Ferramenta de Artesão • Preparo de substâncias alquímicas' },
  { id: 't_ferreiro', name: 'Ferramentas de Ferreiro', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 4, cost: '20 PO', props: 'Ferramenta de Artesão • Forja e reparo de armas/armaduras' },
  { id: 't_navegador', name: 'Ferramentas de Navegador', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1, cost: '25 PO', props: 'Sextante, bússola e cartas náuticas' },
  { id: 't_cartografo', name: 'Ferramentas de Cartógrafo', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 3, cost: '15 PO', props: 'Criação e leitura precisa de mapas' },
  { id: 't_instrumento_alaude', name: 'Instrumento Musical (Alaúde / Flauta)', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1, cost: '35 PO', props: 'Foco de conjuração de Bardo e apresentações' },
  { id: 't_jogos', name: 'Conjunto de Jogos (Dados / Baralho)', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 0.2, cost: '1 PP', props: 'Jogos de taverna e apostas' },

  // TODOS OS 7 PACOTES DE EQUIPAMENTO
  { id: 'p_artista', name: 'Pacote de Artista', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 19, cost: '40 PO', props: 'Mochila, saco de dormir, 2 fantasias, 5 velas, 5 rações, cantil, kit de disfarce' },
  { id: 'p_assaltante', name: 'Pacote de Assaltante', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 23, cost: '16 PO', props: 'Mochila, 1.000 esferas, 3m barbante, sino, 5 velas, pé de cabra, martelo, 10 pítons, lanterna capuz, 2 óleos, 5 rações, caixa de fogo, cantil, corda 15m' },
  { id: 'p_masmorra', name: 'Pacote de Aventureiro (Masmorra)', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 30, cost: '12 PO', props: 'Mochila, pé de cabra, martelo, 10 pítons, 10 tochas, caixa de fogo, 10 rações, cantil, corda 15m' },
  { id: 'p_diplomata', name: 'Pacote de Diplomata', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 18, cost: '39 PO', props: 'Baú, 2 estojos de mapas, roupas finas, tinta, caneta, lâmpada, 2 óleos, 5 papéis, perfume, lacre, sabão' },
  { id: 'p_erudito', name: 'Pacote de Erudito', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 5, cost: '40 PO', props: 'Mochila, livro de conhecimento, tinta, caneta, 10 pergaminhos, saquinho de areia, pequena faca' },
  { id: 'p_explorador', name: 'Pacote de Explorador', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 29, cost: '10 PO', props: 'Mochila, saco de dormir, kit refeição, caixa de fogo, 10 tochas, 10 rações, cantil, corda 15m' },
  { id: 'p_sacerdote', name: 'Pacote de Sacerdote', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 12, cost: '19 PO', props: 'Mochila, cobertor, 10 velas, caixa de fogo, caixa de esmolas, 2 incensos, turíbulo, vestes, 2 rações, cantil' }
];

/**
 * Processa imagem de item do catálogo preservando 100% da transparência .png e .webp.
 */
async function processCatalogImage(file) {
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  const isWebp = file.type === 'image/webp' || /\.webp$/i.test(file.name || '');
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao ler imagem.'));
      el.src = imgUrl;
    });

    const maxSide = 384;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const id = 'catimg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

    if (isPng && scale === 1 && file.size <= 350 * 1024) {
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
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const targetMime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/webp';
    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), targetMime, isPng ? undefined : 0.9)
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

export function getCustomCatalogItems() {
  if (!Array.isArray(state.customCatalog)) {
    state.customCatalog = [];
  }
  return state.customCatalog;
}

export function getAllCatalogItems() {
  return [...DND_CATALOG_ITEMS, ...getCustomCatalogItems()];
}

/**
 * Resolve o ID da imagem atual de um item (do catálogo padrão, criado ou já na mochila do jogador).
 * Se o Mestre atualizar a imagem no catálogo, o token no mapa recebe a atualização automaticamente.
 */
export function getCatalogItemImageId(item) {
  if (!item) return null;
  const map = state.catalogImages && typeof state.catalogImages === 'object' ? state.catalogImages : {};
  const lookupKey = item.catalogId || item.id;
  if (lookupKey && map[lookupKey]) return map[lookupKey];
  if (item.id && map[item.id]) return map[item.id];
  return item.imageId || null;
}

/**
 * Resolve a configuração de luz de um item (direto no item ou buscando no catálogo oficial/criado).
 * Garante que tochas e lanternas de saves antigos emitam luz automaticamente.
 */
export function getItemLightConfig(item) {
  if (!item) return null;
  const direct = normalizeLightConfig(item.light);
  if (direct) return direct;
  const lookupKey = item.catalogId || item.id;
  if (!lookupKey) return null;
  const base =
    DND_CATALOG_ITEMS.find((it) => it.id === lookupKey) ||
    getCustomCatalogItems().find((it) => it.id === lookupKey);
  return base ? normalizeLightConfig(base.light) : null;
}

export function isLightEmittingItem(item) {
  return Boolean(getItemLightConfig(item));
}

export function ensureEquipmentMap(pin) {
  if (!pin.equipment || typeof pin.equipment !== 'object') {
    pin.equipment = { ...DEFAULT_EQUIPMENT_MAP };
  } else {
    for (const key of Object.keys(DEFAULT_EQUIPMENT_MAP)) {
      if (pin.equipment[key] === undefined) pin.equipment[key] = null;
    }
  }
  return pin.equipment;
}

export function getItemHands(item) {
  if (!item) return 0;
  if (item.slotType !== 'hand') return 0;
  if (item.hands === 2 || item.hands === '2') return 2;
  if (item.hands === 1 || item.hands === '1') return 1;
  const propsStr = String(item.props || '').toLowerCase();
  if (propsStr.includes('duas mãos') && !propsStr.includes('versátil')) return 2;
  return 1;
}

export function getItemSlotLabel(item) {
  if (!item) return 'Mochila';
  const st = item.slotType || 'bag';
  if (st === 'hand') {
    return getItemHands(item) === 2 ? '2 Mãos' : '1 Mão';
  }
  return SLOT_TYPE_LABELS[st] || 'Mochila';
}

export function canEquipItemInSlot(item, slotKey) {
  if (!item || !slotKey) return false;
  const slotDef = BODY_SLOTS.find((s) => s.key === slotKey);
  if (!slotDef) return false;
  const st = item.slotType || 'bag';
  if (st === 'bag') return false;
  return slotDef.accepts.includes(st);
}

export function getCompatibleSlotsForItem(item) {
  if (!item) return [];
  return BODY_SLOTS.filter((s) => canEquipItemInSlot(item, s.key));
}

export function getItemBodySlots(pin, itemId) {
  const eq = ensureEquipmentMap(pin);
  const found = [];
  for (const s of BODY_SLOTS) {
    if (eq[s.key] && eq[s.key] === itemId) found.push(s.key);
  }
  return found;
}

export function getItemBodySlot(pin, itemId) {
  const slots = getItemBodySlots(pin, itemId);
  if (!slots.length) return null;
  if (slots.includes('rightHand') && slots.includes('leftHand')) return 'rightHand';
  return slots[0];
}

export function getItemEquippedLocationLabel(pin, itemId) {
  const slots = getItemBodySlots(pin, itemId);
  if (!slots.length) return null;
  if (slots.includes('rightHand') && slots.includes('leftHand')) return 'Ambas as Mãos (2M)';
  return SLOT_LABELS[slots[0]] || slots[0];
}

export function isItemEquipped(pin, item) {
  if (!item) return false;
  if (getItemBodySlots(pin, item.id).length > 0) return true;
  return Boolean(item.equipped);
}

export function canItemAttack(item) {
  if (!item) return false;
  if (item.category === 'weapon') return true;
  if (item.damage && String(item.damage).trim()) return true;
  if (item.attackFormula && String(item.attackFormula).trim()) return true;
  return false;
}

function isTokenOrbWeapon(item) {
  if (!item) return false;
  if (item.category === 'weapon') return true;
  if (item.slotType === 'hand' && canItemAttack(item) && item.attackAbility !== 'none') return true;
  return false;
}

export function createBagItemFromCatalog(catItem) {
  const slotType = catItem.slotType || 'bag';
  const hands = slotType === 'hand' ? getItemHands(catItem) : 0;
  const lightCfg = getItemLightConfig(catItem);
  return {
    id: 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    catalogId: catItem.id || null,
    imageId: getCatalogItemImageId(catItem),
    name: catItem.name || 'Item',
    category: catItem.category || 'gear',
    subcat: catItem.subcat || '',
    slotType,
    hands,
    versatile: catItem.versatile || '',
    qty: 1,
    weight: Number(catItem.weight) || 0,
    cost: catItem.cost || '',
    damage: catItem.damage || '',
    damageType: catItem.damageType || '',
    attackAbility: catItem.attackAbility || (catItem.category === 'weapon' ? 'str' : 'none'),
    attackBonus: Number(catItem.attackBonus) || 0,
    proficient: catItem.proficient !== false,
    acBase: catItem.acBase ? Number(catItem.acBase) : 0,
    acBonus: catItem.acBonus ? Number(catItem.acBonus) : 0,
    armorType: catItem.armorType || '',
    props: catItem.props || '',
    light: lightCfg,
    lit: false,
    hooded: false,
    equipped: false,
    isCustom: Boolean(catItem.isCustom)
  };
}

export function getPreferredSlotForItem(pin, item) {
  const eq = ensureEquipmentMap(pin);
  const st = item.slotType || 'bag';

  if (st === 'hand') {
    if (getItemHands(item) === 2) return 'rightHand';
    if (item.armorType === 'shield') {
      if (!eq.leftHand) return 'leftHand';
      if (!eq.rightHand) return 'rightHand';
      return 'leftHand';
    }
    if (!eq.rightHand) return 'rightHand';
    if (!eq.leftHand) return 'leftHand';
    return 'rightHand';
  }
  if (st === 'body' || st === 'head' || st === 'legs' || st === 'clothes') {
    return st;
  }
  if (st === 'accessory') {
    if (!eq.acc1) return 'acc1';
    if (!eq.acc2) return 'acc2';
    if (!eq.acc3) return 'acc3';
    return 'acc1';
  }
  return null;
}

export function unequipItemFromBody(pin, itemId) {
  const eq = ensureEquipmentMap(pin);
  let removed = false;
  for (const s of BODY_SLOTS) {
    if (eq[s.key] === itemId) {
      eq[s.key] = null;
      removed = true;
    }
  }
  const item = (pin.bag?.items || []).find((it) => it.id === itemId);
  if (item) item.equipped = false;
  return removed;
}

export function equipItemToBodySlot(pin, itemId, slotKey) {
  const eq = ensureEquipmentMap(pin);
  const items = pin.bag?.items || [];
  const item = items.find((it) => it.id === itemId);
  if (!item) return { ok: false, reason: 'Item não encontrado na mochila.' };

  if (!canEquipItemInSlot(item, slotKey)) {
    const slotLabel = SLOT_LABELS[slotKey] || slotKey;
    return {
      ok: false,
      reason: '"' + item.name + '" não pode ser equipado em ' + slotLabel + '.'
    };
  }

  const isTwoHanded = item.slotType === 'hand' && getItemHands(item) === 2;

  for (const s of BODY_SLOTS) {
    if (eq[s.key] === itemId) eq[s.key] = null;
  }

  if (isTwoHanded) {
    const prevRight = eq.rightHand;
    const prevLeft = eq.leftHand;
    if (prevRight && prevRight !== itemId) unequipItemFromBody(pin, prevRight);
    if (prevLeft && prevLeft !== itemId) unequipItemFromBody(pin, prevLeft);

    eq.rightHand = itemId;
    eq.leftHand = itemId;
    item.equipped = true;
    return { ok: true, twoHanded: true, label: 'Ambas as Mãos (2 Mãos)' };
  }

  if ((slotKey === 'rightHand' || slotKey === 'leftHand') && eq.rightHand && eq.rightHand === eq.leftHand) {
    unequipItemFromBody(pin, eq.rightHand);
  }

  const displacedId = eq[slotKey];
  if (displacedId && displacedId !== itemId) {
    unequipItemFromBody(pin, displacedId);
  }

  eq[slotKey] = itemId;
  item.equipped = true;
  return { ok: true, twoHanded: false, label: SLOT_LABELS[slotKey] || slotKey };
}

export function unequipBodySlot(pin, slotKey) {
  const eq = ensureEquipmentMap(pin);
  const itemId = eq[slotKey];
  if (!itemId) return;
  unequipItemFromBody(pin, itemId);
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

function isWeaponForClassBonuses(item) {
  if (!item) return false;
  if (item.category === 'weapon') return true;
  const text = (String(item.name || '') + ' ' + String(item.props || '')).toLowerCase();
  return Boolean(item.slotType === 'hand' && item.damage && /bord[ãa]o|cajado/.test(text));
}

function isRangedWeaponItem(item) {
  if (!isWeaponForClassBonuses(item)) return false;
  const sub = String(item.subcat || '').toLowerCase();
  if (sub.includes('distância') || sub.includes('distancia')) return true;
  if (sub.includes('corpo-a-corpo') || sub.includes('corpo a corpo')) return false;
  const text = (String(item.name || '') + ' ' + String(item.props || '')).toLowerCase();
  return /\bmuni[çc][ãa]o\b|\barco\b|\bbesta\b|\bfunda\b|\bzarabatana\b|\bdardo\b|dist[âa]ncia/.test(text);
}

function isMeleeWeaponItem(item) {
  if (!isWeaponForClassBonuses(item)) return false;
  return !isRangedWeaponItem(item);
}

export function computeItemAttackStats(item, pin) {
  const sheet = pin.sheet || {};
  const ab = sheet.abilities || {};
  const strMod = calcMod(ab.str ?? 10);
  const dexMod = calcMod(ab.dex ?? 10);
  const lv = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
  const pb = calcProfBonus(lv);
  const magicBonus = Number(item.attackBonus) || 0;
  const abKey = item.attackAbility || (item.category === 'weapon' ? 'str' : 'none');

  if (abKey === 'none') {
    return {
      isPureEffect: true,
      attackFormula: '',
      damageFormula: (item.damage || '').trim(),
      damageLabel: [item.damage, item.damageType].filter(Boolean).join(' '),
      summary: [item.damage, item.damageType].filter(Boolean).join(' '),
      activeBonuses: []
    };
  }

  let usedMod = strMod;
  let usedAbility = 'str';
  let abTag = 'FOR';
  if (abKey === 'dex') {
    usedMod = dexMod;
    usedAbility = 'dex';
    abTag = 'DES';
  } else if (abKey === 'finesse') {
    if (dexMod > strMod) {
      usedMod = dexMod;
      usedAbility = 'dex';
      abTag = 'DES';
    } else {
      usedMod = strMod;
      usedAbility = 'str';
      abTag = 'FOR';
    }
  } else if (abKey === 'int' || abKey === 'wis' || abKey === 'cha' || abKey === 'con') {
    usedMod = calcMod(ab[abKey] ?? 10);
    usedAbility = abKey;
    abTag = abKey.toUpperCase();
  }

  // Bônus automáticos de Classe/Subclasse (D&D 5e 2014)
  const cf = sheet.classFeatures || {};
  const styles = Array.isArray(cf.selections?.fightingStyle) ? cf.selections.fightingStyle : [];
  const isRanged = isRangedWeaponItem(item);
  const isMelee = isMeleeWeaponItem(item);

  let extraHit = 0;
  let extraDmg = 0;
  const activeBonuses = [];

  // 1. Estilo de Luta: Arquearia (+2 ataque com armas à distância)
  if (styles.includes('archery') && isRanged) {
    extraHit += 2;
    activeBonuses.push('Arquearia +2 Atq');
  }

  // 2. Estilo de Luta: Duelismo (+2 dano em arma corpo a corpo de 1 mão, sem outra arma na outra mão)
  if (styles.includes('dueling') && isMelee && getItemHands(item) === 1) {
    const eq = pin.equipment && typeof pin.equipment === 'object' ? pin.equipment : {};
    const bagItems = Array.isArray(pin.bag?.items) ? pin.bag.items : [];
    const inRight = eq.rightHand === item.id;
    const inLeft = eq.leftHand === item.id;
    const inBothHands = inRight && inLeft;
    const otherHandId = inRight ? eq.leftHand : inLeft ? eq.rightHand : null;
    const otherHandItem = otherHandId ? bagItems.find((x) => x.id === otherHandId) : null;
    const otherHandHasWeapon = Boolean(otherHandItem && isWeaponForClassBonuses(otherHandItem));

    if (!inBothHands && !otherHandHasWeapon) {
      extraDmg += 2;
      activeBonuses.push('Duelismo +2');
    }
  }

    // 3. Bárbaro Em Fúria (+2 / +3 / +4 dano em ataques corpo a corpo usando FOR)
  if (sheet.classId === 'barbarian' && Boolean(cf.flags?.raging) && isMelee && usedAbility === 'str') {
    const rageDmg = lv >= 16 ? 4 : lv >= 9 ? 3 : 2;
    extraDmg += rageDmg;
    activeBonuses.push('Fúria +' + rageDmg);
  }

  // 4. Guerreiro Campeão: Crítico Aprimorado (Nv 3: 19–20) e Crítico Superior (Nv 15: 18–20)
  let critMin = 20;
  if (sheet.classId === 'fighter' && sheet.subclassId === 'champion' && isWeaponForClassBonuses(item)) {
    if (lv >= 15) critMin = 18;
    else if (lv >= 3) critMin = 19;
    if (critMin < 20) activeBonuses.push('Crít. ' + critMin + '–20');
  }

  const profAdd = item.proficient !== false ? pb : 0;
  const toHit = usedMod + profAdd + magicBonus + extraHit;
  const attackFormula = '1d20' + (toHit === 0 ? '' : fmtSigned(toHit));

  let damageFormula = '';
  const rawDmg = (item.damage || '').trim();
  if (rawDmg) {
    const dmgMod = usedMod + magicBonus + extraDmg;
    if (/^\d+$/.test(rawDmg)) {
      damageFormula = String(Math.max(1, Number(rawDmg) + dmgMod));
    } else {
      damageFormula = dmgMod === 0 ? rawDmg : rawDmg + fmtSigned(dmgMod);
    }
  }

  const dmgPart = damageFormula
    ? damageFormula + (item.damageType ? ' ' + item.damageType : '')
    : item.damageType || '';

  return {
    isPureEffect: false,
    usedAbility,
    abTag,
    toHit,
    critMin,
    attackFormula,
    damageFormula,
    damageLabel: dmgPart,
    activeBonuses,
    summary: attackFormula + (dmgPart ? ' • ' + dmgPart : '')
  };
}

export function computeEquippedAc(pin) {
  return computeStrictDnd5eAc(pin);
}

export function isHealingConsumableItem(item) {
  if (!item) return false;
  const rawFormula = String(item.damage || '').trim();
  if (!rawFormula) return false;
  const dtype = String(item.damageType || '').toLowerCase();
  const name = String(item.name || '').toLowerCase();
  const catId = String(item.catalogId || item.id || '').toLowerCase();
  if (catId.startsWith('g_pocao_cura')) return true;
  if (/cura|vida|pv\b|hp\b/.test(dtype)) return true;
  if ((item.subcat === 'Consumível' || item.category === 'gear') && /po[çc][ãa]o|elixir/.test(name) && /cura|vida/.test(name)) {
    return true;
  }
  return false;
}

export function useHealingConsumableItem(pin, item, { sceneId = null, secret = false, onConsumed = null } = {}) {
  if (!pin || !item) return false;
  const rawFormula = String(item.damage || '').trim();
  if (!rawFormula) {
    showToast('Este item não possui fórmula de cura.', 'error');
    return false;
  }

  const activeScene = getActiveScene();
  const casterSceneId = sceneId || activeScene?.id || null;
  const targetInfo = getCombatTarget();
  const aimed =
    targetInfo && activeScene && targetInfo.sceneId === activeScene.id && targetInfo.pin
      ? targetInfo.pin
      : null;

  // Se estiver mirando um aliado/outro jogador, cura o alvo; se mirar inimigo ou ninguém, cura a si mesmo
  const canHealAimed =
    aimed &&
    (aimed.type === 'player' ||
      aimed.roleTag === 'player' ||
      aimed.roleTag === 'npc' ||
      aimed.roleTag === 'ally' ||
      Boolean(aimed.recruited));

  const targetPin = canHealAimed ? aimed : pin;
  const targetSceneId = canHealAimed ? targetInfo.sceneId : casterSceneId;
  const isSelf = targetPin.id === pin.id;
  const isTempHp = /temp/i.test(String(item.damageType || '') + ' ' + String(item.props || ''));

  let healAmount = 0;
  const label =
    item.name +
    ' (' +
    (isTempHp ? 'PV Temp.' : 'Cura') +
    (isSelf ? '' : ' → ' + (targetPin.name || 'Aliado')) +
    ')';

  if (/d/i.test(rawFormula)) {
    const rolled = rollFormulaToChat({
      speaker: pin.name || 'Personagem',
      color: pin.color || '#2563eb',
      label,
      formula: rawFormula,
      secret: Boolean(secret)
    });
    if (!rolled) {
      showToast('Fórmula de cura inválida: ' + rawFormula, 'error');
      return false;
    }
    healAmount = Math.max(0, Number(rolled.total) || 0);
  } else {
    const numMatch = rawFormula.match(/\d+/);
    healAmount = numMatch ? Math.max(0, Number(numMatch[0])) : 0;
    window.dispatchEvent(
      new CustomEvent('vtt:legacy-roll', {
        detail: {
          speaker: pin.name || 'Personagem',
          color: pin.color || '#2563eb',
          label,
          detailText: '+' + healAmount + (isTempHp ? ' PV Temporários' : ' PV'),
          secret: Boolean(secret)
        }
      })
    );
  }

  const out = targetSceneId
    ? applyHealToPin(targetSceneId, targetPin.id, healAmount, { isTempHp })
    : null;

  if (out) {
    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: {
          sceneId: targetSceneId,
          pinId: targetPin.id,
          hp: out.newHp,
          maxHp: out.maxHp,
          tempHp: out.tempHp,
          ac: out.ac
        }
      })
    );
  }

  // Consome 1 unidade da mochila
  const items = Array.isArray(pin.bag?.items) ? pin.bag.items : [];
  const idx = items.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    const curQty = Math.max(1, Number(items[idx].qty) || 1);
    if (curQty > 1) {
      items[idx].qty = curQty - 1;
    } else {
      unequipItemFromBody(pin, item.id);
      items.splice(idx, 1);
    }
  }

  if (typeof onConsumed === 'function') {
    onConsumed();
  } else if (casterSceneId) {
    updatePin(casterSceneId, pin.id, { bag: pin.bag, equipment: pin.equipment });
    window.dispatchEvent(
      new CustomEvent('vtt:bag-updated', { detail: { sceneId: casterSceneId, pinId: pin.id } })
    );
  }

  const hpSummary = out
    ? isTempHp
      ? ' (HP Temp.: ' + out.tempHp + ')'
      : ' (' + out.newHp + '/' + out.maxHp + ' PV)'
    : '';
  showToast(
    isSelf
      ? (pin.name || 'Personagem') + ' usou ' + item.name + ': +' + healAmount + ' PV' + hpSummary
      : (pin.name || 'Personagem') + ' usou ' + item.name + ' em ' + (targetPin.name || 'Aliado') + ': +' + healAmount + ' PV' + hpSummary
  );
  return true;
}

export function triggerEquippedItemAttack(pin, item, opts = {}) {
  if (isHealingConsumableItem(item)) {
    useHealingConsumableItem(pin, item, { sceneId: opts.sceneId || null, secret: Boolean(opts.secret) });
    return;
  }
  const stats = computeItemAttackStats(item, pin);
  const loc = getItemEquippedLocationLabel(pin, item.id);
  const slotTag = loc ? ' [' + loc + ']' : ' [Equipado]';
  const bonusTag = stats.activeBonuses?.length ? ' (' + stats.activeBonuses.join(', ') + ')' : '';
  let label = item.name + slotTag + bonusTag;

    const isSecret = Boolean(opts.secret);

  if (stats.isPureEffect && stats.damageFormula) {
    const res = rollFormulaToChat({
      speaker: pin.name || 'Personagem',
      color: pin.color || '#2563eb',
      label: label + (item.damageType ? ' (' + item.damageType + ')' : ''),
      formula: stats.damageFormula,
      secret: isSecret
    });
    if (!res) showToast('Fórmula de dado inválida neste item.', 'error');
    return;
  }

  const mods = getRollRuleModifiers(pin, {
    kind: 'attack',
    ability: stats.usedAbility,
    item,
    manualMode: opts.manualMode || 'normal'
  });

  let finalAttackFormula = stats.attackFormula;
  if (mods.effectiveMode === 'dis') {
    finalAttackFormula = finalAttackFormula.replace(/^1d20/i, '2d20kl1');
    const reasonTxt = mods.disReasons.join(' + ');
    label += ' • Desvantagem (' + reasonTxt + ')';
    if (mods.hasAutoDis) {
      showToast('Ataque rolado com Desvantagem: ' + mods.autoDisReasons.join(' + '));
    }
  } else if (mods.effectiveMode === 'adv') {
    finalAttackFormula = finalAttackFormula.replace(/^1d20/i, '2d20kh1');
    label += ' • Vantagem';
  } else if (mods.cancelled) {
    label += ' • Normal (Vantagem anulou Desvantagem)';
    showToast('Vantagem e Desvantagem se anularam (' + mods.disReasons.join(' + ') + ') → Rolagem Normal.');
  }

  rollMacroToChat(
    pin.name || 'Personagem',
    {
      name: label,
      formula: finalAttackFormula,
      damage: stats.damageFormula || item.damageType || ''
    },
        {
      color: pin.color || '#2563eb',
      secret: isSecret,
      attackerPinId: pin.id,
      damageType: item.damageType || '',
      critMin: stats.critMin || 20
    }
  );
}

// ========================================================
// ESFERAS DE ARMAS EQUIPADAS AO REDOR DO TOKEN NO MAPA
// ========================================================
const orbImageCache = new Map();
window.addEventListener('vtt:media-arrived', (e) => {
if (e.detail?.id) orbImageCache.delete(e.detail.id);
});
let renderedWeaponOrbs = [];
let hoveredOrbKey = null;
let pulsedOrbKey = null;
let pulseResetTimer = null;

function getCachedOrbMedia(mediaId, onLoaded) {
  if (!mediaId) return null;
  const cached = orbImageCache.get(mediaId);
  if (cached) {
    return cached.status === 'ready' ? cached : null;
  }

  const entry = { status: 'loading', img: null, url: null, hasAlpha: true };
  orbImageCache.set(mediaId, entry);

  getMediaRecord(mediaId)
    .then((rec) => {
      if (!rec?.blob) {
        entry.status = 'error';
        return;
      }
      const mime = String(rec.mimeType || rec.blob.type || '').toLowerCase();
      entry.hasAlpha = mime.includes('png') || mime.includes('webp');
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        entry.url = url;
        entry.img = img;
        entry.status = 'ready';
        if (typeof onLoaded === 'function') onLoaded();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        entry.status = 'error';
      };
      img.src = url;
    })
    .catch(() => {
      entry.status = 'error';
    });

  return null;
}

function drawFallbackWeaponGlyph(ctx, x, y, r, accent) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-Math.PI / 4);
  ctx.strokeStyle = accent || '#f8e3a3';
  ctx.fillStyle = accent || '#f8e3a3';
  ctx.lineWidth = Math.max(1.4, r * 0.16);
  ctx.lineCap = 'round';

  // Lâmina
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.56);
  ctx.lineTo(0, r * 0.34);
  ctx.stroke();

  // Guarda
  ctx.beginPath();
  ctx.moveTo(-r * 0.3, r * 0.16);
  ctx.lineTo(r * 0.3, r * 0.16);
  ctx.stroke();

  // Pomo
  ctx.beginPath();
  ctx.arc(0, r * 0.44, Math.max(1.3, r * 0.11), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawOrbHoverTooltip(ctx, orb, safeZoom) {
  const fontSize = Math.max(9, 11.5 / safeZoom);
  const padX = 8 / safeZoom;
  const padY = 4.5 / safeZoom;
  const radius = 6 / safeZoom;

  ctx.save();
  ctx.font = '700 ' + fontSize + 'px system-ui, -apple-system, Segoe UI, sans-serif';
  const textW = ctx.measureText(orb.tooltipText).width;
  const boxW = textW + padX * 2;
  const boxH = fontSize + padY * 2;
  const bx = orb.ox - boxW / 2;
  const by = orb.oy - orb.orbR - boxH - 6 / safeZoom;

  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 8 / safeZoom;
  ctx.fillStyle = 'rgba(13, 17, 25, 0.94)';
  ctx.strokeStyle = orb.hasAutoDis ? 'rgba(239, 68, 68, 0.85)' : 'rgba(212, 166, 79, 0.85)';
  ctx.lineWidth = Math.max(1, 1.25 / safeZoom);

  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(bx, by, boxW, boxH, radius);
  } else {
    ctx.rect(bx, by, boxW, boxH);
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(orb.tooltipText, orb.ox, by + boxH / 2 + 0.5 / safeZoom);
  ctx.restore();
}

/**
 * Desenha pequenas esferas clicáveis ao redor de cada token com armas equipadas.
 * Respeita transparência .png/.webp dentro da esfera e registra a área de clique exata.
 */
export function drawEquippedWeaponOrbs(ctx, scene, zoom, role, onMediaLoaded) {
  renderedWeaponOrbs = [];
  if (!ctx || !scene || !Array.isArray(scene.pins)) return;

  const cellSize = Number(scene.grid?.size || scene.grid?.cellSize || 64);
  const safeZoom = Math.max(0.2, Number(zoom) || 1);
  const m = ctx.getTransform ? ctx.getTransform() : null;
  const canvasEl = ctx.canvas;
  const rect = canvasEl ? canvasEl.getBoundingClientRect() : null;
  const scaleX = rect && canvasEl && canvasEl.width > 0 ? rect.width / canvasEl.width : 1;
  const scaleY = rect && canvasEl && canvasEl.height > 0 ? rect.height / canvasEl.height : 1;

  let hoveredTooltipOrb = null;

  for (const pin of scene.pins) {
    if (!pin) continue;
    if (pin.hidden && role !== 'gm') continue;
    if (!Array.isArray(pin.bag?.items) || pin.bag.items.length === 0) continue;

    const equippedWeapons = pin.bag.items.filter(
      (it) => isItemEquipped(pin, it) && isTokenOrbWeapon(it)
    );
    if (!equippedWeapons.length) continue;

    const mult = TOKEN_SIZE_MULT[pin.sizeKey] || 1;
    const tokenRadius = Math.max(18, cellSize * mult * 0.48);
    const orbR = Math.max(10, Math.min(18, tokenRadius * 0.34));
    const orbitR = tokenRadius + orbR * 0.48;

    const fallbackAngles = [
      -0.32,
      Math.PI + 0.32,
      -0.92,
      Math.PI + 0.92,
      0.34,
      Math.PI - 0.34,
      -Math.PI / 2
    ];

    const usedAngles = [];
    const maxOrbs = Math.min(equippedWeapons.length, 6);
    const eq = ensureEquipmentMap(pin);
    const pinCssX = m ? (m.a * pin.x + m.c * pin.y + m.e) * scaleX : 0;
    const pinCssY = m ? (m.b * pin.x + m.d * pin.y + m.f) * scaleY : 0;

    for (let i = 0; i < maxOrbs; i++) {
      const wep = equippedWeapons[i];
      const isRight = eq.rightHand === wep.id;
      const isLeft = eq.leftHand === wep.id && !isRight;

      let angle = null;
      if (isRight && !usedAngles.includes(-0.32)) {
        angle = -0.32;
      } else if (isLeft && !usedAngles.includes(Math.PI + 0.32)) {
        angle = Math.PI + 0.32;
      } else {
        angle = fallbackAngles.find((a) => !usedAngles.includes(a));
        if (angle === undefined) {
          angle = -Math.PI / 2 + (i * Math.PI * 2) / maxOrbs;
        }
      }
      usedAngles.push(angle);

      const ox = pin.x + Math.cos(angle) * orbitR;
      const oy = pin.y + Math.sin(angle) * orbitR;
      const orbKey = pin.id + ':' + wep.id;
      const isHovered = hoveredOrbKey === orbKey;
      const isPulsed = pulsedOrbKey === orbKey;
      const drawR = isPulsed ? orbR * 1.18 : isHovered ? orbR * 1.1 : orbR;
      const ringColor = isPulsed ? '#fde047' : isHovered ? '#f8e3a3' : pin.color || '#d4a64f';

      // Registra posição exata em pixels CSS para clique/toque preciso em qualquer zoom
      if (m && rect && rect.width > 0) {
        const cssX = (m.a * ox + m.c * oy + m.e) * scaleX;
        const cssY = (m.b * ox + m.d * oy + m.f) * scaleY;
        const cssR = orbR * Math.hypot(m.a, m.b) * scaleX;
        renderedWeaponOrbs.push({
          key: orbKey,
          sceneId: scene.id,
          pinId: pin.id,
          itemId: wep.id,
          cssX,
          cssY,
          cssR,
          pinCssX,
          pinCssY
        });
      }

      if (isHovered) {
        const stats = computeItemAttackStats(wep, pin);
        const mods = stats.isPureEffect
          ? { hasAutoDis: false }
          : getRollRuleModifiers(pin, { kind: 'attack', ability: stats.usedAbility, item: wep });
        hoveredTooltipOrb = {
          ox,
          oy,
          orbR: drawR,
          hasAutoDis: Boolean(mods.hasAutoDis),
          tooltipText:
            wep.name +
            (stats.summary ? ' • ' + stats.summary : '') +
            (stats.activeBonuses?.length ? ' (' + stats.activeBonuses.join(', ') + ')' : '') +
            (mods.hasAutoDis ? ' [DESV]' : '')
        };
      }

      ctx.save();

      // Pulso externo ao disparar ataque pela esfera
      if (isPulsed) {
        ctx.beginPath();
        ctx.arc(ox, oy, drawR + 4 / safeZoom, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
        ctx.lineWidth = Math.max(2, 2.6 / safeZoom);
        ctx.stroke();
      }

      // 1. Sombra suave da esfera sobre o mapa
      ctx.shadowColor = isHovered || isPulsed ? 'rgba(212, 166, 79, 0.72)' : 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = Math.max(4, (isHovered || isPulsed ? 12 : 8) / safeZoom);
      ctx.shadowOffsetY = isHovered || isPulsed ? 0 : Math.max(1.5, 2.5 / safeZoom);

      // 2. Fundo vítreo/translúcido da esfera (realça PNGs transparentes)
      const bgGrad = ctx.createRadialGradient(
        ox - drawR * 0.32,
        oy - drawR * 0.32,
        drawR * 0.1,
        ox,
        oy,
        drawR
      );
      bgGrad.addColorStop(0, 'rgba(42, 48, 62, 0.94)');
      bgGrad.addColorStop(0.75, 'rgba(17, 21, 30, 0.92)');
      bgGrad.addColorStop(1, 'rgba(9, 12, 18, 0.96)');

      ctx.beginPath();
      ctx.arc(ox, oy, drawR, 0, Math.PI * 2);
      ctx.fillStyle = bgGrad;
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // 3. Imagem do item recortada dentro da esfera (.png preserva transparência)
      const mediaId = getCatalogItemImageId(wep);
      const cached = mediaId ? getCachedOrbMedia(mediaId, onMediaLoaded) : null;

      if (cached && cached.img) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(ox, oy, Math.max(2, drawR - 1.5), 0, Math.PI * 2);
        ctx.clip();

        const iw = cached.img.naturalWidth || cached.img.width || 1;
        const ih = cached.img.naturalHeight || cached.img.height || 1;
        const innerDiam = (drawR - 1.5) * 2;

        const scale = cached.hasAlpha
          ? Math.min((innerDiam * 0.88) / iw, (innerDiam * 0.88) / ih)
          : Math.max(innerDiam / iw, innerDiam / ih);

        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(cached.img, ox - dw / 2, oy - dh / 2, dw, dh);
        ctx.restore();
      } else {
        drawFallbackWeaponGlyph(ctx, ox, oy, drawR, '#f8e3a3');
      }

      // 4. Reflexo sutil de esfera de vidro
      const gloss = ctx.createLinearGradient(ox - drawR, oy - drawR, ox, oy);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
      gloss.addColorStop(0.55, 'rgba(255, 255, 255, 0.04)');
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.beginPath();
      ctx.arc(ox, oy, drawR - 1, 0, Math.PI * 2);
      ctx.fillStyle = gloss;
      ctx.fill();

      // 5. Aro metálico da esfera
      ctx.beginPath();
      ctx.arc(ox, oy, drawR, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.5, (isHovered || isPulsed ? 2.6 : 2) / safeZoom);
      ctx.strokeStyle = ringColor;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ox, oy, Math.max(1, drawR - 1.4), 0, Math.PI * 2);
      ctx.lineWidth = Math.max(0.75, 0.9 / safeZoom);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.stroke();

      ctx.restore();
    }
  }

  if (hoveredTooltipOrb) {
    drawOrbHoverTooltip(ctx, hoveredTooltipOrb, safeZoom);
  }
}

function findWeaponOrbAtClientPoint(canvas, clientX, clientY) {
  if (!canvas || !renderedWeaponOrbs.length) return null;
  const rect = canvas.getBoundingClientRect();
  const lx = clientX - rect.left;
  const ly = clientY - rect.top;
  const scene = getActiveScene();
  if (!scene) return null;

  for (let i = renderedWeaponOrbs.length - 1; i >= 0; i--) {
    const orb = renderedWeaponOrbs[i];
    if (orb.sceneId !== scene.id) continue;
    if (orb.cssR < 5) continue;

    const dist = Math.hypot(lx - orb.cssX, ly - orb.cssY);
    const touchPadR = Math.max(orb.cssR + 4, 14);
    if (dist > touchPadR) continue;

    // Se estiver só na margem extra de toque (fora do desenho da esfera), não rouba clique do centro do token
    if (dist > orb.cssR) {
      const distToPin = Math.hypot(lx - orb.pinCssX, ly - orb.pinCssY);
      if (distToPin < dist) continue;
    }

    const pin = (scene.pins || []).find((p) => p.id === orb.pinId);
    if (!pin) continue;
    const item = (pin.bag?.items || []).find((it) => it.id === orb.itemId);
    if (!item) continue;

    return { orb, pin, item };
  }
  return null;
}

/**
 * Conecta clique/toque e hover nas esferas de arma no canvas do tabuleiro.
 * Intercepta antes do arraste do mapa/pin para disparar o ataque direto no Chat 3D.
 */
export function bindWeaponOrbInteractions(canvas, requestRender) {
  if (!canvas || canvas.dataset.weaponOrbBound === '1') return;
  canvas.dataset.weaponOrbBound = '1';

  const host = canvas.parentElement || canvas;
  let suppressUntil = 0;
  let savedCursor = '';
  let cursorApplied = false;

  const canRollForPin = (pin) => {
    if (!pin) return false;
    if (state.role === 'gm') return true;
    return pin.id === state.activePlayerPinId;
  };

  host.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target !== canvas) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const hit = findWeaponOrbAtClientPoint(canvas, e.clientX, e.clientY);
      if (!hit) return;

      const allowed = canRollForPin(hit.pin);
      if (!allowed) {
        if (state.role !== 'gm' && hit.pin.type === 'player' && !state.activePlayerPinId) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          suppressUntil = performance.now() + 420;
          showToast('Assuma este personagem primeiro para atacar pela esfera.');
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      suppressUntil = performance.now() + 420;

      pulsedOrbKey = hit.orb.key;
      clearTimeout(pulseResetTimer);
      pulseResetTimer = setTimeout(() => {
        pulsedOrbKey = null;
        if (typeof requestRender === 'function') requestRender();
      }, 320);

      const manualMode = e.shiftKey ? 'adv' : e.altKey ? 'dis' : 'normal';
      triggerEquippedItemAttack(hit.pin, hit.item, { manualMode });
      if (typeof requestRender === 'function') requestRender();
    },
    { capture: true }
  );

  host.addEventListener(
    'pointerup',
    (e) => {
      if (e.target !== canvas) return;
      if (performance.now() < suppressUntil) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    { capture: true }
  );

  host.addEventListener(
    'click',
    (e) => {
      if (e.target !== canvas) return;
      if (performance.now() < suppressUntil) {
        suppressUntil = 0;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    { capture: true }
  );

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const hit = findWeaponOrbAtClientPoint(canvas, e.clientX, e.clientY);
    const nextKey = hit && canRollForPin(hit.pin) ? hit.orb.key : null;

    if (nextKey !== hoveredOrbKey) {
      hoveredOrbKey = nextKey;
      if (nextKey) {
        if (!cursorApplied) {
          savedCursor = canvas.style.cursor;
          cursorApplied = true;
        }
        canvas.style.cursor = 'pointer';
      } else if (cursorApplied) {
        canvas.style.cursor = savedCursor;
        cursorApplied = false;
      }
      if (typeof requestRender === 'function') requestRender();
    }
  });

  canvas.addEventListener('pointerleave', () => {
    if (hoveredOrbKey !== null || cursorApplied) {
      hoveredOrbKey = null;
      if (cursorApplied) {
        canvas.style.cursor = savedCursor;
        cursorApplied = false;
      }
      if (typeof requestRender === 'function') requestRender();
    }
  });
}

// ========================================================
// POP-UP FLUTUANTE ARRASTÁVEL DO CATÁLOGO DE ARMAS E ITENS
// ========================================================
let activeCatalogCleanup = null;

function getOrCreateCatalogPopupRoot() {
  let el = document.getElementById('catalog-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'catalog-popup';
    el.className = 'catalog-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

const SUBFILTERS_BY_TAB = {
  weapon: [
    ['all', 'Todas as Armas (37)'],
    ['Simples Corpo-a-Corpo', 'Simples Corpo-a-Corpo'],
    ['Simples à Distância', 'Simples à Distância'],
    ['Marcial Corpo-a-Corpo', 'Marciais Corpo-a-Corpo'],
    ['Marcial à Distância', 'Marciais à Distância']
  ],
  armor: [
    ['all', 'Todas Armaduras & Escudos'],
    ['Escudo', 'Escudos (+2 CA • 1 Mão)'],
    ['Armadura Leve', 'Armaduras Leves'],
    ['Armadura Média', 'Armaduras Médias'],
    ['Armadura Pesada', 'Armaduras Pesadas']
  ],
  wearable: [
    ['all', 'Todo Vestuário & Acessórios'],
    ['Roupa', 'Roupas (Vestuário)'],
    ['Cabeça', 'Cabeça'],
    ['Pernas', 'Pernas'],
    ['Acessório', 'Acessórios & Focos']
  ],
  gear: [
    ['all', 'Todos Itens de Aventura'],
    ['Consumível', 'Consumíveis & Poções'],
    ['Munição', 'Munições'],
    ['Aventura', 'Equipamento de Aventura'],
    ['Kit / Ferramenta', 'Kits & Ferramentas'],
    ['Pacote', 'Pacotes Iniciais (7)']
  ]
};

export function openCatalogModal({
  pin = null,
  board = null,
  initialTab = 'weapon',
  onAddToBag = null
} = {}) {
  if (activeCatalogCleanup) activeCatalogCleanup();
  const root = getOrCreateCatalogPopupRoot();

  const isGM = state.role === 'gm';
  let activeTab = initialTab || 'weapon';
  let searchTerm = '';
    let subFilter = 'all';
  let creatorOpen = false;

  const tempUrls = [];
  const modalThumbUrlCache = new Map();
  let pendingImageItemId = null;
  let draftCustomImageId = null;
  let draftCustomImageUrl = null;

  const loadThumbUrl = async (mediaId) => {
    if (!mediaId) return null;
    if (modalThumbUrlCache.has(mediaId)) return modalThumbUrlCache.get(mediaId);
    const rec = await getMediaRecord(mediaId);
    if (!rec?.blob) return null;
    const url = URL.createObjectURL(rec.blob);
    tempUrls.push(url);
    modalThumbUrlCache.set(mediaId, url);
    return url;
  };

  const scene = getActiveScene();
  const scenePlayers = (scene?.pins || []).filter(
    (p) => p.type === 'player' || p.type === 'npc'
  );
  let targetPin = pin || (scenePlayers.length === 1 ? scenePlayers[0] : null);

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card catalog-popup-card cat-compact">' +
      '<div class="pin-viewer-header player-hub-header cat-compact-header" id="cat-drag-handle" title="Arraste para mover o catálogo">' +
        '<div class="cat-head-inline">' +
          '<span class="cat-head-icon">' + getUiIcon('swords', 15) + '</span>' +
          '<h3>Catálogo 5e</h3>' +
          '<span class="mini-badge" id="cat-target-badge"></span>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="mini-btn" id="cat-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="cat-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="catalog-tabs" role="tablist">' +
        '<button type="button" class="modal-tab" data-cat="weapon">Armas</button>' +
        '<button type="button" class="modal-tab" data-cat="armor">Armaduras</button>' +
        '<button type="button" class="modal-tab" data-cat="wearable">Vestuário</button>' +
        '<button type="button" class="modal-tab" data-cat="gear">Aventura</button>' +
        '<button type="button" class="modal-tab" data-cat="custom">' + getUiIcon('plus', 11) + '<span>Criados</span></button>' +
      '</div>' +

      '<div class="catalog-toolbar" id="cat-toolbar">' +
        '<input type="text" id="cat-search-input" class="modal-input" placeholder="Buscar item, dano, 2 mãos..." />' +
        '<select id="cat-sub-filter" class="modal-select"></select>' +
        (!pin && isGM && scenePlayers.length > 0
          ? '<select id="cat-target-select" class="modal-select cat-target-inline" title="Enviar itens para a mochila de...">' +
              scenePlayers
                .map(
                  (p) =>
                    '<option value="' +
                    p.id +
                    '"' +
                    (targetPin && targetPin.id === p.id ? ' selected' : '') +
                    '>→ ' +
                    (p.name || 'Jogador') +
                    '</option>'
                )
                .join('') +
            '</select>'
          : '') +
      '</div>' +

      '<div class="modal-scroll-body catalog-scroll-body">' +
        '<div id="cat-gm-creator" class="cat-gm-creator hidden"></div>' +
        '<div id="cat-items-grid" class="catalog-items-grid"></div>' +
      '</div>' +

      '<input type="file" id="cat-item-img-file" accept="image/png,image/webp,image/jpeg,image/*" hidden />' +

      '<div class="modal-actions modal-actions-spread cat-compact-footer">' +
        '<span class="hint-text" id="cat-count-hint"></span>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="cat-close-btn">Fechar</button>' +
      '</div>' +
    '</div>';
  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const targetBadge = document.getElementById('cat-target-badge');
  const syncTargetBadge = () => {
    targetBadge.textContent = targetPin
      ? 'Mochila: ' + (targetPin.name || 'Jogador')
      : isGM
      ? 'Modo Mestre (imagens e criação)'
      : 'Sem personagem selecionado';
  };
  syncTargetBadge();

  const targetSel = document.getElementById('cat-target-select');
  if (targetSel) {
    targetSel.onchange = () => {
      targetPin = scenePlayers.find((p) => p.id === targetSel.value) || null;
      syncTargetBadge();
    };
  }

  const searchInput = document.getElementById('cat-search-input');
  const subFilterEl = document.getElementById('cat-sub-filter');
  const gridEl = document.getElementById('cat-items-grid');
  const gmCreatorEl = document.getElementById('cat-gm-creator');
  const countHint = document.getElementById('cat-count-hint');
  const itemFileInput = document.getElementById('cat-item-img-file');

  itemFileInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    itemFileInput.value = '';
    if (!file || !pendingImageItemId) return;
    const itemId = pendingImageItemId;
    pendingImageItemId = null;

    try {
      const media = await processCatalogImage(file);
      await saveMediaRecord(media);
      setCatalogItemImage(itemId, media.id);

      const url = URL.createObjectURL(media.blob);
      tempUrls.push(url);
      modalThumbUrlCache.set(media.id, url);

      window.dispatchEvent(
        new CustomEvent('vtt:catalog-image-updated', {
          detail: { itemId, mediaId: media.id }
        })
      );
      if (board) board.requestRender();
      renderCatalogList();
      showToast('Imagem aplicada ao item (' + formatBytes(media.compressedSize) + ').');
    } catch {
      showToast('Erro ao processar imagem do item.', 'error');
    }
  };

  const syncSubFilterOptions = () => {
    const opts = SUBFILTERS_BY_TAB[activeTab];
    subFilter = 'all';
    if (!opts) {
      subFilterEl.style.display = 'none';
      subFilterEl.innerHTML = '';
      return;
    }
    subFilterEl.style.display = '';
    subFilterEl.innerHTML = opts
      .map(([val, lbl]) => '<option value="' + val + '">' + lbl + '</option>')
      .join('');
    subFilterEl.value = 'all';
  };

    const renderGmCreator = () => {
    if (activeTab !== 'custom' || !isGM) {
      gmCreatorEl.classList.add('hidden');
      gmCreatorEl.innerHTML = '';
      return;
    }

    gmCreatorEl.classList.remove('hidden');
    if (!creatorOpen) {
      gmCreatorEl.innerHTML =
        '<div class="cat-creator-collapsed">' +
          '<span class="hint-text">Itens exclusivos desta campanha (salvos no .json)</span>' +
          '<button type="button" class="btn btn-primary btn-sm" id="cc-btn-expand">' +
            getUiIcon('plus', 12) + '<span>Novo Item</span>' +
          '</button>' +
        '</div>';
      gmCreatorEl.querySelector('#cc-btn-expand').onclick = () => {
        creatorOpen = true;
        renderGmCreator();
      };
      return;
    }

    gmCreatorEl.innerHTML =
      '<div class="dnd-card cat-create-card">' +
        '<div class="dnd-card-title dnd-title-spread">' +
          '<span>' + getUiIcon('plus', 13) + ' Novo Item Personalizado</span>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="cc-btn-collapse">Recolher</button>' +
        '</div>' +

        '<div class="cat-create-img-row">' +
          '<div class="cat-item-thumb cat-create-thumb doc-thumb-checkered" id="cc-img-prev">' +
            (draftCustomImageUrl
              ? '<img src="' + draftCustomImageUrl + '" alt="" />'
              : '<span class="thumb-empty">PNG</span>') +
          '</div>' +
          '<div class="cat-create-img-info">' +
            '<span class="hint-text">Imagem do item (.png com fundo transparente aparece nas esferas ao redor do token)</span>' +
            '<div class="btn-row">' +
              '<button type="button" class="btn btn-secondary btn-sm" id="cc-img-up">Escolher Imagem (.png)</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-sm" id="cc-img-clr">Remover</button>' +
              '<input type="file" id="cc-img-file" accept="image/png,image/webp,image/jpeg,image/*" hidden />' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="field-grid-2">' +
          '<label class="field">' +
            '<span>Nome do Item</span>' +
            '<input class="modal-input" id="cc-name" type="text" placeholder="Ex.: Espada Flamejante +1 / Escudo Rúnico" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Tipo / Categoria</span>' +
            '<select class="modal-select" id="cc-category">' +
              '<option value="weapon">Arma</option>' +
              '<option value="shield">Escudo</option>' +
              '<option value="armor">Armadura</option>' +
              '<option value="wearable">Vestuário / Acessório</option>' +
              '<option value="gear">Aventura / Consumível</option>' +
            '</select>' +
          '</label>' +
          '<label class="field">' +
            '<span>Espaço no Corpo</span>' +
            '<select class="modal-select" id="cc-slot">' +
              '<option value="hand">Mãos (Arma / Escudo)</option>' +
              '<option value="body">Corpo (Armadura)</option>' +
              '<option value="clothes">Roupa (Vestuário)</option>' +
              '<option value="head">Cabeça</option>' +
              '<option value="legs">Pernas</option>' +
              '<option value="accessory">Acessório (1, 2 ou 3)</option>' +
              '<option value="bag">Apenas Mochila</option>' +
            '</select>' +
          '</label>' +
          '<label class="field" id="cc-hands-field">' +
            '<span>Empunhadura (Mãos)</span>' +
            '<select class="modal-select" id="cc-hands">' +
              '<option value="1">1 Mão</option>' +
              '<option value="2">2 Mãos (bloqueia ambas)</option>' +
            '</select>' +
          '</label>' +
        '</div>' +

        '<div class="cat-create-grid-4">' +
          '<label class="field">' +
            '<span>Atributo de Ataque</span>' +
            '<select class="modal-select" id="cc-ability">' +
              '<option value="str">Força (FOR)</option>' +
              '<option value="dex">Destreza (DES)</option>' +
              '<option value="finesse">Acuidade (FOR/DES)</option>' +
              '<option value="int">Inteligência (INT)</option>' +
              '<option value="wis">Sabedoria (SAB)</option>' +
              '<option value="cha">Carisma (CAR)</option>' +
              '<option value="none">Sem teste (só efeito)</option>' +
            '</select>' +
          '</label>' +
          '<label class="field">' +
            '<span>Dano / Dado</span>' +
            '<input class="modal-input" id="cc-damage" type="text" placeholder="Ex.: 1d8+1d6" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Tipo de Dano</span>' +
            '<input class="modal-input" id="cc-dmgtype" type="text" placeholder="Ex.: Fogo / Cortante" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Bônus Atq / CA</span>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">' +
              '<input class="modal-input" id="cc-atkbonus" type="number" value="0" min="-5" max="10" title="Bônus de Ataque e Dano" placeholder="Atq" />' +
              '<input class="modal-input" id="cc-acbonus" type="number" value="0" min="0" max="25" title="CA Base (armadura) ou Bônus de CA" placeholder="CA" />' +
            '</div>' +
          '</label>' +
        '</div>' +

        '<div class="cat-create-grid-3">' +
          '<label class="field">' +
            '<span>Peso (kg)</span>' +
            '<input class="modal-input" id="cc-weight" type="number" min="0" step="0.1" value="1" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Preço</span>' +
            '<input class="modal-input" id="cc-cost" type="text" placeholder="Ex.: 250 PO" />' +
          '</label>' +
          '<label class="field">' +
            '<span>Propriedades / Efeito</span>' +
            '<input class="modal-input" id="cc-props" type="text" placeholder="Ex.: Mágico, Brilha no escuro" />' +
          '</label>' +
        '</div>' +

                '<div class="cat-light-box">' +
          '<label class="field">' +
            '<span>Emissão de Luz (opcional — presets oficiais D&amp;D 5e ou manual)</span>' +
            '<select class="modal-select" id="cc-light-preset">' +
              DND_LIGHT_PRESETS.map((p) => '<option value="' + p.id + '">' + p.label + '</option>').join('') +
            '</select>' +
          '</label>' +
          '<div class="cat-light-grid hidden" id="cc-light-custom-row">' +
            '<label class="field">' +
              '<span>Luz Plena (m)</span>' +
              '<input class="modal-input" id="cc-light-bright" type="number" min="0" max="60" step="0.5" value="0" />' +
            '</label>' +
            '<label class="field">' +
              '<span>Penumbra + (m)</span>' +
              '<input class="modal-input" id="cc-light-dim" type="number" min="0" max="60" step="0.5" value="0" />' +
            '</label>' +
            '<label class="field">' +
              '<span>Formato</span>' +
              '<select class="modal-select" id="cc-light-shape">' +
                '<option value="circle">Círculo 360°</option>' +
                '<option value="cone">Cone 60°</option>' +
              '</select>' +
            '</label>' +
            '<label class="field">' +
              '<span>Cor da Luz</span>' +
              '<input type="color" id="cc-light-color" value="#ffa940" style="width:100%;height:28px;border:none;background:transparent;cursor:pointer;" />' +
            '</label>' +
          '</div>' +
        '</div>' +

        '<div class="btn-row" style="justify-content:flex-end;">' +
          '<button type="button" class="btn btn-primary btn-sm" id="cc-btn-save">' + getUiIcon('plus', 13) + '<span>Salvar em Itens Criados</span></button>' +
        '</div>' +
      '</div>';

    const collapseBtn = document.getElementById('cc-btn-collapse');
    if (collapseBtn) {
      collapseBtn.onclick = () => {
        creatorOpen = false;
        renderGmCreator();
      };
    }

    const ccImgFile = document.getElementById('cc-img-file');
    const ccImgPrev = document.getElementById('cc-img-prev');
    document.getElementById('cc-img-up').onclick = () => ccImgFile.click();
    document.getElementById('cc-img-clr').onclick = () => {
      draftCustomImageId = null;
      draftCustomImageUrl = null;
      ccImgPrev.innerHTML = '<span class="thumb-empty">PNG</span>';
    };
    ccImgFile.onchange = async (e) => {
      const file = e.target.files?.[0];
      ccImgFile.value = '';
      if (!file) return;
      try {
        const media = await processCatalogImage(file);
        await saveMediaRecord(media);
        draftCustomImageId = media.id;
        draftCustomImageUrl = URL.createObjectURL(media.blob);
        tempUrls.push(draftCustomImageUrl);
        modalThumbUrlCache.set(media.id, draftCustomImageUrl);
        ccImgPrev.innerHTML = '<img src="' + draftCustomImageUrl + '" alt="" />';
        showToast('Imagem pronta (' + formatBytes(media.compressedSize) + ').');
      } catch {
        showToast('Erro ao processar imagem.', 'error');
      }
    };

    const catSel = document.getElementById('cc-category');
    const slotSel = document.getElementById('cc-slot');
    const handsField = document.getElementById('cc-hands-field');
    const handsSel = document.getElementById('cc-hands');
    const abSel = document.getElementById('cc-ability');
    const acInp = document.getElementById('cc-acbonus');

    const syncHandsVisibility = () => {
      const isHand = slotSel.value === 'hand';
      handsField.style.opacity = isHand ? '1' : '0.45';
      handsSel.disabled = !isHand;
    };

    catSel.onchange = () => {
      if (catSel.value === 'weapon') {
        slotSel.value = 'hand';
        abSel.value = 'str';
        handsSel.value = '1';
      } else if (catSel.value === 'shield') {
        slotSel.value = 'hand';
        abSel.value = 'none';
        handsSel.value = '1';
        if (!Number(acInp.value)) acInp.value = '2';
      } else if (catSel.value === 'armor') {
        slotSel.value = 'body';
        abSel.value = 'none';
      } else if (catSel.value === 'wearable') {
        slotSel.value = 'accessory';
        abSel.value = 'none';
      } else {
        slotSel.value = 'bag';
        abSel.value = 'none';
      }
      syncHandsVisibility();
    };
        slotSel.onchange = syncHandsVisibility;
    syncHandsVisibility();

    const lightPresetSel = document.getElementById('cc-light-preset');
    const lightCustomRow = document.getElementById('cc-light-custom-row');
    const lightBrightInp = document.getElementById('cc-light-bright');
    const lightDimInp = document.getElementById('cc-light-dim');
    const lightShapeSel = document.getElementById('cc-light-shape');
    const lightColorInp = document.getElementById('cc-light-color');

    const applyLightPreset = () => {
      const preset = DND_LIGHT_PRESETS.find((p) => p.id === lightPresetSel.value) || DND_LIGHT_PRESETS[0];
      if (preset.id === 'none') {
        lightCustomRow.classList.add('hidden');
        lightBrightInp.value = '0';
        lightDimInp.value = '0';
        return;
      }
      lightCustomRow.classList.remove('hidden');
      lightBrightInp.value = String(preset.bright);
      lightDimInp.value = String(preset.dim);
      lightShapeSel.value = preset.shape;
      lightColorInp.value = preset.color;
    };
    lightPresetSel.onchange = applyLightPreset;
    [lightBrightInp, lightDimInp, lightShapeSel].forEach((el) => {
      el.oninput = () => {
        if (lightPresetSel.value !== 'none') lightPresetSel.value = 'custom';
      };
    });

    document.getElementById('cc-btn-save').onclick = () => {
      const name = document.getElementById('cc-name').value.trim();
      if (!name) {
        showToast('Digite o nome do item personalizado.', 'error');
        return;
      }
      const rawCat = catSel.value;
      const category = rawCat === 'shield' ? 'armor' : rawCat;
      const slotType = slotSel.value;
      const hands = slotType === 'hand' ? Number(handsSel.value) || 1 : 0;
      const acNum = Math.max(0, Number(acInp.value) || 0);
      const isArmorBase = category === 'armor' && slotType === 'body' && acNum >= 10;

      const selectedPreset = DND_LIGHT_PRESETS.find((p) => p.id === lightPresetSel.value);
      const lightCfg =
        lightPresetSel.value === 'none'
          ? null
          : normalizeLightConfig({
              bright: Number(lightBrightInp.value) || 0,
              dim: Number(lightDimInp.value) || 0,
              shape: lightShapeSel.value,
              angle: lightShapeSel.value === 'cone' ? 60 : 360,
              color: lightColorInp.value || '#ffa940',
              flicker: Boolean(selectedPreset?.flicker),
              hoodedDim: selectedPreset?.hoodedDim || 0
            });

      const created = {
        id: 'custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        imageId: draftCustomImageId || null,
        name,
        category,
        subcat: rawCat === 'shield' ? 'Escudo (Mestre)' : 'Item do Mestre',
        slotType,
        hands,
        damage: document.getElementById('cc-damage').value.trim(),
        damageType: document.getElementById('cc-dmgtype').value.trim(),
        attackAbility: abSel.value,
        attackBonus: Number(document.getElementById('cc-atkbonus').value) || 0,
        acBase: isArmorBase ? acNum : 0,
        acBonus: isArmorBase ? 0 : acNum,
        armorType: rawCat === 'shield' ? 'shield' : isArmorBase ? 'light' : '',
        weight: Math.max(0, Number(document.getElementById('cc-weight').value) || 0),
        cost: document.getElementById('cc-cost').value.trim() || '—',
        props: document.getElementById('cc-props').value.trim(),
        light: lightCfg,
        isCustom: true
      };

      addCustomCatalogItem(created);
      if (draftCustomImageId) {
        setCatalogItemImage(created.id, draftCustomImageId);
      }
      draftCustomImageId = null;
      draftCustomImageUrl = null;
      creatorOpen = false;
      showToast('Item "' + name + '" criado e salvo em Itens Criados!');
      renderGmCreator();
      renderCatalogList();
    };
  };

  const renderCatalogList = () => {
    const sourceList =
      activeTab === 'custom'
        ? getCustomCatalogItems()
        : DND_CATALOG_ITEMS.filter((it) => it.category === activeTab);

    const q = searchTerm.trim().toLowerCase();
    const filtered = sourceList.filter((it) => {
      if (subFilter !== 'all' && it.subcat !== subFilter) return false;
      if (!q) return true;
      const handStr = it.slotType === 'hand' ? (getItemHands(it) === 2 ? '2 mãos duas mãos' : '1 mão uma mão') : '';
      const hay = [it.name, it.subcat, it.damage, it.damageType, it.props, it.cost, getItemSlotLabel(it), handStr]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    countHint.textContent = filtered.length + ' ' + (filtered.length === 1 ? 'item encontrado' : 'itens encontrados');
    gridEl.innerHTML = '';

    if (!filtered.length) {
      gridEl.innerHTML =
        activeTab === 'custom'
          ? '<p class="hint-text">Nenhum item criado pelo Mestre ainda.' +
            (isGM ? ' Use o formulário acima para criar itens exclusivos da campanha.' : '') +
            '</p>'
          : '<p class="hint-text">Nenhum item encontrado para essa busca.</p>';
      return;
    }

    filtered.forEach((it) => {
      const card = document.createElement('div');
      card.className = 'catalog-item-card';

      const statsBadges = [];
      if (it.slotType === 'hand') {
        statsBadges.push({ text: getItemHands(it) === 2 ? '2 Mãos' : '1 Mão', kind: getItemHands(it) === 2 ? 'twohand' : 'hand' });
      } else if (it.slotType && it.slotType !== 'bag') {
        statsBadges.push({ text: getItemSlotLabel(it), kind: 'slot' });
      }
      if (it.damage) {
        const bonusTxt = it.attackBonus ? (it.attackBonus > 0 ? ' (+' + it.attackBonus + ')' : ' (' + it.attackBonus + ')') : '';
        statsBadges.push({ text: it.damage + bonusTxt + (it.damageType ? ' ' + it.damageType : ''), kind: 'stat' });
      }
      if (it.acBase) statsBadges.push({ text: 'CA ' + it.acBase, kind: 'stat' });
      if (it.acBonus) statsBadges.push({ text: '+' + it.acBonus + ' CA', kind: 'stat' });
      const itemLight = getItemLightConfig(it);
      if (itemLight) statsBadges.push({ text: formatLightLabel(itemLight), kind: 'light' });
      if (it.weight > 0) statsBadges.push({ text: String(it.weight).replace('.', ',') + ' kg', kind: 'muted' });
      if (it.cost && it.cost !== '—') statsBadges.push({ text: it.cost, kind: 'muted' });

      const currentImgId = getCatalogItemImageId(it);
      const placeholderIcon = it.category === 'weapon' ? 'swords' : it.category === 'armor' ? 'shield' : 'backpack';

            card.innerHTML =
        '<div class="cat-thumb-col">' +
          '<div class="cat-item-thumb doc-thumb-checkered' + (isGM ? ' is-clickable' : '') + '" title="' + (isGM ? 'Clique para subir imagem (.png)' : '') + '">' +
            '<span class="cat-thumb-ph">' + getUiIcon(placeholderIcon, 16) + '</span>' +
          '</div>' +
          (isGM
            ? '<div class="cat-thumb-gm-btns">' +
                '<button type="button" class="cat-img-mini-btn cat-img-up" title="Subir imagem (.png)">Img</button>' +
                (currentImgId
                  ? '<button type="button" class="cat-img-mini-btn cat-img-clr" title="Remover imagem">' + getUiIcon('close', 9) + '</button>'
                  : '') +
              '</div>'
            : '') +
        '</div>' +
        '<div class="catalog-item-main">' +
          '<div class="catalog-item-head">' +
            '<strong class="catalog-item-name"></strong>' +
          '</div>' +
          '<div class="catalog-item-stats"></div>' +
          '<p class="catalog-item-props"></p>' +
        '</div>' +
        '<div class="catalog-item-actions">' +
          '<button type="button" class="btn btn-primary btn-sm cat-add-btn" title="Adicionar à mochila">' + getUiIcon('plus', 13) + '</button>' +
          (activeTab === 'custom' && isGM
            ? '<button type="button" class="mini-btn cat-del-custom" title="Excluir do catálogo">' + getUiIcon('trash', 11) + '</button>'
            : '') +
        '</div>';

      const thumbEl = card.querySelector('.cat-item-thumb');
      if (currentImgId) {
        loadThumbUrl(currentImgId).then((url) => {
          if (url && thumbEl.isConnected) {
            thumbEl.innerHTML = '<img src="' + url + '" alt="" />';
          }
        });
      }

      if (isGM) {
        const triggerUpload = () => {
          pendingImageItemId = it.id;
          itemFileInput.click();
        };
        thumbEl.onclick = triggerUpload;
        const upBtn = card.querySelector('.cat-img-up');
        if (upBtn) upBtn.onclick = triggerUpload;

        const clrBtn = card.querySelector('.cat-img-clr');
        if (clrBtn) {
          clrBtn.onclick = (ev) => {
            ev.stopPropagation();
            setCatalogItemImage(it.id, null);
            window.dispatchEvent(
              new CustomEvent('vtt:catalog-image-updated', {
                detail: { itemId: it.id, mediaId: null }
              })
            );
            if (board) board.requestRender();
            renderCatalogList();
            showToast('Imagem removida de "' + it.name + '".');
          };
        }
      }

      const nameEl = card.querySelector('.catalog-item-name');
      nameEl.textContent = it.name;
      nameEl.title = it.name + (it.subcat ? ' • ' + it.subcat : '');

      const statsEl = card.querySelector('.catalog-item-stats');
        statsBadges.forEach((b) => {
        const sp = document.createElement('span');
        sp.className =
          'cat-stat-pill' +
          (b.kind === 'twohand'
            ? ' pill-2h'
            : b.kind === 'slot'
            ? ' pill-slot'
            : b.kind === 'light'
            ? ' pill-light'
            : '');
        sp.textContent = b.text;
        statsEl.appendChild(sp);
      });
      const propsEl = card.querySelector('.catalog-item-props');
      if (it.props && it.props !== '—') {
        propsEl.textContent = it.props;
        propsEl.title = it.props;
      } else {
        propsEl.style.display = 'none';
      }

      const addBtn = card.querySelector('.cat-add-btn');
      if (!targetPin && !onAddToBag) {
        addBtn.disabled = true;
        addBtn.title = 'Crie ou selecione um personagem no mapa para enviar à mochila';
      }
      addBtn.onclick = () => {
        const bagItem = createBagItemFromCatalog(it);
        if (onAddToBag) {
          onAddToBag(bagItem);
        } else if (targetPin) {
          if (!targetPin.bag) targetPin.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
          if (!Array.isArray(targetPin.bag.items)) targetPin.bag.items = [];
          targetPin.bag.items.push(bagItem);
          window.dispatchEvent(
            new CustomEvent('vtt:bag-updated', {
              detail: { sceneId: scene?.id, pinId: targetPin.id }
            })
          );
          if (board) board.requestRender();
        }
        showToast('"' + it.name + '" adicionado à mochila!');
      };

      const delBtn = card.querySelector('.cat-del-custom');
      if (delBtn) {
        delBtn.onclick = async () => {
          const ok = await showModalConfirm({
            title: 'Remover Item Criado',
            message: 'Excluir "' + it.name + '" da aba Itens Criados?',
            confirmText: 'Excluir'
          });
          if (ok) {
            setCatalogItemImage(it.id, null);
            removeCustomCatalogItem(it.id);
            renderCatalogList();
          }
        };
      }

      gridEl.appendChild(card);
    });
  };

  root.querySelectorAll('.catalog-tabs .modal-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cat === activeTab);
    btn.onclick = () => {
      activeTab = btn.dataset.cat;
      root.querySelectorAll('.catalog-tabs .modal-tab').forEach((b) => b.classList.toggle('active', b === btn));
      syncSubFilterOptions();
      renderGmCreator();
      renderCatalogList();
    };
  });

  searchInput.oninput = () => {
    searchTerm = searchInput.value;
    renderCatalogList();
  };
  subFilterEl.onchange = () => {
    subFilter = subFilterEl.value;
    renderCatalogList();
  };

  syncSubFilterOptions();
  renderGmCreator();
  renderCatalogList();

  const positionCatalog = () => {
    const isSmall = window.innerWidth <= 640;
    const popW = root.offsetWidth || Math.min(isSmall ? window.innerWidth - 16 : 620, window.innerWidth - 20);
    const popH = root.offsetHeight || Math.min(580, window.innerHeight - 82);

    let initLeft = Math.round((window.innerWidth - popW) / 2);
    const initTop = 68;

    const hubEl = document.getElementById('player-hub-popup');
    if (!isSmall && hubEl && !hubEl.classList.contains('hidden')) {
      const hubRect = hubEl.getBoundingClientRect();
      if (hubRect.left > window.innerWidth * 0.42) {
        initLeft = 16;
      } else {
        initLeft = window.innerWidth - popW - 16;
      }
    }

    const maxL = Math.max(8, window.innerWidth - popW - 8);
    const maxT = Math.max(60, window.innerHeight - popH - 12);
    root.style.left = Math.max(8, Math.min(maxL, Math.round(initLeft))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(initTop))) + 'px';
  };
  positionCatalog();

  const dragHandle = document.getElementById('cat-drag-handle');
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

  const minBtn = document.getElementById('cat-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 14);
    minBtn.title = minimized ? 'Expandir catálogo' : 'Minimizar catálogo';
    clampOnResize();
  };

  const close = () => {
    window.removeEventListener('resize', clampOnResize);
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activeCatalogCleanup === close) activeCatalogCleanup = null;
  };
  activeCatalogCleanup = close;

  document.getElementById('cat-close-btn').onclick = close;
  document.getElementById('cat-close-top').onclick = close;
}
// FIM DO CATALOG.JS
