/**
 * Recursos de Classe & Subclasse D&D 5e (2014 — Livro do Jogador).
 * Catálogos interativos (Manobras, Metamagia, Invocações Místicas, Disciplinas Elementais,
 * Estilos de Luta, Totens, Caçador, Ancestralidade Dracônica, Terrenos, Inimigos Favoritos),
 * contadores de Descanso Curto/Longo, Dados de Presságio, Égide Arcana, Cura pelas Mãos,
 * Ataque Furtivo e Destruição Divina integrados ao Chat 3D.
 */

import { rollFormulaToChat, rollD20ToChat } from './chat.js';
import { showToast } from './ui.js';
import { getUiIcon } from './icons.js';
import { getClassById, getSubclassById } from './dnd5e.js';

// ========================================================
// CATÁLOGOS OFICIAIS D&D 5e (2014)
// ========================================================
export const FIGHTING_STYLES = [
  { id: 'archery',      name: 'Arquearia',                 classes: ['fighter', 'ranger'],            summary: '+2 nas jogadas de ataque com armas à distância.' },
  { id: 'defense',      name: 'Defesa',                    classes: ['fighter', 'paladin', 'ranger'], summary: '+1 na CA enquanto estiver vestindo armadura (aplicado na CA Auto).' },
  { id: 'dueling',      name: 'Duelismo',                  classes: ['fighter', 'paladin', 'ranger'], summary: '+2 nas jogadas de dano com arma corpo a corpo empunhada em 1 mão (sem outra arma).' },
  { id: 'great_weapon', name: 'Combate com Armas Grandes', classes: ['fighter', 'paladin'],           summary: 'Pode rerrolar resultados 1 ou 2 nos dados de dano com armas de 2 mãos ou versáteis.' },
  { id: 'protection',   name: 'Proteção',                  classes: ['fighter', 'paladin'],           summary: 'Reação com escudo: impõe desvantagem em um ataque contra aliado a até 1,5m.' },
  { id: 'two_weapon',   name: 'Combate com Duas Armas',    classes: ['fighter', 'ranger'],            summary: 'Adiciona o modificador de atributo ao dano do segundo ataque com arma leve.' }
];

export const BATTLE_MASTER_MANEUVERS = [
  { id: 'aparar',           name: 'Aparar',                summary: 'Reação ao sofrer dano corpo a corpo: reduz o dano em Dado de Sup. + mod. DES.' },
  { id: 'ataque-ameacador', name: 'Ataque Ameaçador',      summary: 'Soma Dado de Sup. ao dano; alvo faz teste de SAB (CD Manobra) ou fica Amedrontado até o fim do seu próximo turno.' },
  { id: 'ataque-arrojado',  name: 'Ataque Arrojado',       summary: 'Soma Dado de Sup. ao dano; criatura Grande ou menor faz teste de FOR (CD Manobra) ou é empurrada 4,5m.' },
  { id: 'ataque-comandante',name: 'Ataque de Comandante',  summary: 'Abdica de 1 ataque + ação bônus: 1 aliado usa reação para atacar e soma o Dado de Sup. ao dano.' },
  { id: 'ataque-derrubador',name: 'Ataque Derrubador',     summary: 'Soma Dado de Sup. ao dano; alvo Grande ou menor faz teste de FOR (CD Manobra) ou cai no chão (Caído).' },
  { id: 'ataque-desarme',   name: 'Ataque de Desarme',     summary: 'Soma Dado de Sup. ao dano; alvo faz teste de FOR (CD Manobra) ou larga 1 item que esteja segurando.' },
  { id: 'ataque-distracao', name: 'Ataque de Distração',   summary: 'Soma Dado de Sup. ao dano; o próximo ataque de um aliado contra o alvo tem Vantagem.' },
  { id: 'ataque-finta',     name: 'Ataque de Finta',       summary: 'Ação bônus em criatura a 1,5m: Vantagem no próximo ataque neste turno + soma Dado de Sup. ao dano.' },
  { id: 'ataque-incitante', name: 'Ataque Incitante',      summary: 'Soma Dado de Sup. ao dano; alvo faz teste de SAB (CD Manobra) ou tem desvantagem ao atacar outros que não você.' },
  { id: 'ataque-investida', name: 'Ataque de Investida',   summary: 'Aumenta o alcance do ataque corpo a corpo em +1,5m e soma o Dado de Sup. ao dano.' },
  { id: 'ataque-manobra',   name: 'Ataque de Manobra',     summary: 'Soma Dado de Sup. ao dano; 1 aliado usa reação para mover metade do deslocamento sem provocar AO do alvo.' },
  { id: 'ataque-precisao',  name: 'Ataque de Precisão',    summary: 'Soma o Dado de Sup. diretamente à jogada de ataque (antes ou depois de rolar o d20).' },
  { id: 'ataque-varredor',  name: 'Ataque Varredor',       summary: 'Ao acertar corpo a corpo, escolhe 2ª criatura a 1,5m: se o ataque original acertaria a CA dela, causa o Dado de Sup.' },
  { id: 'contra-ataque',    name: 'Contra-Ataque',         summary: 'Reação quando criatura erra ataque corpo a corpo em você: faz 1 ataque corpo a corpo somando o Dado de Sup. ao dano.' },
  { id: 'evasao-passos',    name: 'Evasão de Passos',      summary: 'Ao se mover, soma o resultado do Dado de Sup. à sua CA até parar de se mover.' },
  { id: 'incentivo',        name: 'Incentivo',             summary: 'Ação bônus: 1 aliado que possa ver/ouvir você ganha PV Temporários iguais a Dado de Sup. + mod. CAR.' }
];

export const SORCERER_METAMAGIC = [
  { id: 'acelerada',      name: 'Magia Acelerada',      cost: 2, costTxt: '2 pts', summary: 'Muda tempo de conjuração de 1 ação para 1 ação bônus.' },
  { id: 'cuidadosa',      name: 'Magia Cuidadosa',      cost: 1, costTxt: '1 pt',  summary: 'Até mod. CAR criaturas (mín. 1) passam automaticamente no teste de resistência da magia.' },
  { id: 'distante',       name: 'Magia Distante',       cost: 1, costTxt: '1 pt',  summary: 'Dobra o alcance da magia (ou muda alcance Toque para 9m).' },
  { id: 'duplicada',      name: 'Magia Duplicada',      cost: 1, costTxt: 'Círculo (mín. 1)', summary: 'Magia de alvo único afeta uma 2ª criatura ao alcance (custa pts = círculo; truque = 1 pt).' },
  { id: 'estendida',      name: 'Magia Estendida',      cost: 1, costTxt: '1 pt',  summary: 'Dobra a duração de magias de 1 minuto ou mais (máximo 24 horas).' },
  { id: 'intensificada',  name: 'Magia Intensificada',  cost: 3, costTxt: '3 pts', summary: 'Impõe Desvantagem a 1 alvo no primeiro teste de resistência contra a magia.' },
  { id: 'potencializada', name: 'Magia Potencializada', cost: 1, costTxt: '1 pt',  summary: 'Rerrola até mod. CAR dados de dano (mín. 1); pode combinar com outra Metamagia.' },
  { id: 'sutil',          name: 'Magia Sutil',          cost: 1, costTxt: '1 pt',  summary: 'Conjura a magia sem componentes Verbais (V) ou Somáticos (S).' }
];

export const DRACONIC_ANCESTRIES = [
  { id: 'azul',     name: 'Dragão Azul (Elétrico)',     dmg: 'Elétrico' },
  { id: 'branco',   name: 'Dragão Branco (Frio)',       dmg: 'Frio' },
  { id: 'bronze',   name: 'Dragão de Bronze (Elétrico)',dmg: 'Elétrico' },
  { id: 'cobre',    name: 'Dragão de Cobre (Ácido)',    dmg: 'Ácido' },
  { id: 'latao',    name: 'Dragão de Latão (Fogo)',     dmg: 'Fogo' },
  { id: 'negro',    name: 'Dragão Negro (Ácido)',       dmg: 'Ácido' },
  { id: 'ouro',     name: 'Dragão de Ouro (Fogo)',      dmg: 'Fogo' },
  { id: 'prata',    name: 'Dragão de Prata (Frio)',     dmg: 'Frio' },
  { id: 'verde',    name: 'Dragão Verde (Veneno)',      dmg: 'Veneno' },
  { id: 'vermelho', name: 'Dragão Vermelho (Fogo)',     dmg: 'Fogo' }
];

export const WARLOCK_PACT_BOONS = [
  { id: 'chain', name: 'Pacto da Corrente', summary: 'Aprende Convocar Familiar (diabrete, pseudodragão, quasit ou sprite) que pode atacar com sua reação.' },
  { id: 'blade', name: 'Pacto da Lâmina',   summary: 'Cria arma corpo a corpo mágica na mão (ação) com proficiência automática ou vincula 1 arma mágica.' },
  { id: 'tome',  name: 'Pacto do Tomo',     summary: 'Recebe o Livro das Sombras com 3 truques extras de qualquer lista de classe.' }
];

export const WARLOCK_INVOCATIONS = [
  { id: 'armadura-sombras',      name: 'Armadura das Sombras',        minLv: 2,  summary: 'Conjura Armadura Arcana em si mesmo à vontade, sem gastar espaço.' },
  { id: 'explosao-agonizante',   name: 'Explosão Agonizante',         minLv: 2,  summary: 'Soma seu modificador de Carisma ao dano de cada feixe de Rajada Mística.' },
  { id: 'explosao-repulsiva',    name: 'Explosão Repulsiva',          minLv: 2,  summary: 'Ao acertar com Rajada Mística, empurra a criatura até 3m em linha reta.' },
  { id: 'fala-bestial',          name: 'Fala Bestial',                minLv: 2,  summary: 'Conjura Falar com Animais à vontade, sem gastar espaço.' },
  { id: 'influencia-sedutora',   name: 'Influência Sedutora',         minLv: 2,  summary: 'Ganha proficiência em Enganação e Persuasão.' },
  { id: 'ladrao-cinco-destinos', name: 'Ladrão dos Cinco Destinos',   minLv: 2,  summary: 'Pode conjurar Perdição 1×/Descanso Longo gastando um espaço de Bruxo.' },
  { id: 'lanca-mistica',         name: 'Lança Mística',               minLv: 2,  summary: 'Alcance de Rajada Mística aumenta para 90m.' },
  { id: 'mascara-muitas-faces',  name: 'Máscara das Muitas Faces',    minLv: 2,  summary: 'Conjura Disfarçar-se à vontade, sem gastar espaço.' },
  { id: 'olhos-guardiao-runas',  name: 'Olhos do Guardião das Runas', minLv: 2,  summary: 'Pode ler qualquer idioma escrito.' },
  { id: 'vigor-demoniaco',       name: 'Vigor Demoníaco',             minLv: 2,  summary: 'Conjura Vitalidade Falsa (1º círculo) em si mesmo à vontade.' },
  { id: 'visao-diabolica',       name: 'Visão Diabólica',             minLv: 2,  summary: 'Enxerga normalmente na escuridão normal e mágica até 36m.' },
  { id: 'visao-mistica',         name: 'Visão Mística',               minLv: 2,  summary: 'Conjura Detectar Magia à vontade, sem gastar espaço.' },
  { id: 'visoes-nebulosas',      name: 'Visões Nebulosas',            minLv: 2,  summary: 'Conjura Imagem Silenciosa à vontade, sem gastar espaço.' },
  { id: 'livro-segredos',        name: 'Livro de Segredos Antigos',   minLv: 3,  pact: 'tome',  summary: 'Pacto do Tomo: inscreve 2 rituais de 1º círculo e copia novos rituais de qualquer classe.' },
  { id: 'voz-mestre-correntes',  name: 'Voz do Mestre das Correntes', minLv: 3,  pact: 'chain', summary: 'Pacto da Corrente: percebe pelos sentidos do familiar e fala através dele em qualquer distância no plano.' },
  { id: 'dadiva-profundezas',    name: 'Dádiva das Profundezas',      minLv: 5,  summary: 'Respira debaixo d’água, desloc. de natação igual ao seu e pode conjurar Respirar na Água 1×/Longo.' },
  { id: 'lamina-sedenta',        name: 'Lâmina Sedenta',              minLv: 5,  pact: 'blade', summary: 'Pacto da Lâmina: ataca 2 vezes com sua arma de pacto ao usar a ação Atacar.' },
  { id: 'lamacal-mente',         name: 'Lamaçal da Mente',            minLv: 5,  summary: 'Pode conjurar Lentidão 1×/Descanso Longo usando espaço de Bruxo.' },
  { id: 'sinais-mau-agouro',     name: 'Sinais de Mau Agouro',        minLv: 5,  summary: 'Pode conjurar Rogar Maldição 1×/Descanso Longo usando espaço de Bruxo.' },
  { id: 'um-com-sombras',        name: 'Um com as Sombras',           minLv: 5,  summary: 'Em penumbra ou escuridão, usa ação para ficar Invisível até se mover ou agir.' },
  { id: 'escultor-carne',        name: 'Escultor de Carne',           minLv: 7,  summary: 'Pode conjurar Polimorfia 1×/Descanso Longo usando espaço de Bruxo.' },
  { id: 'palavra-terrivel',      name: 'Palavra Terrível',            minLv: 7,  summary: 'Pode conjurar Confusão 1×/Descanso Longo usando espaço de Bruxo.' },
  { id: 'sussurros-fascinantes', name: 'Sussurros Fascinantes',       minLv: 7,  summary: 'Pode conjurar Compulsão 1×/Descanso Longo usando espaço de Bruxo.' },
  { id: 'visao-fantasmagorica',  name: 'Visão Fantasmagórica',        minLv: 7,  summary: 'Ação (1×/Curto): enxerga através de objetos sólidos até 9m por 1 minuto.' },
  { id: 'lacaios-caos',          name: 'Lacaios do Caos',             minLv: 9,  summary: 'Pode conjurar Conjurar Elemental 1×/Descanso Longo usando espaço de Bruxo.' },
  { id: 'passo-transcendental',  name: 'Passo Transcendental',        minLv: 9,  summary: 'Conjura Levitação em si mesmo à vontade, sem gastar espaço.' },
  { id: 'salto-transcendental',  name: 'Salto Transcendental',        minLv: 9,  summary: 'Conjura Salto em si mesmo à vontade, sem gastar espaço.' },
  { id: 'sussurros-tumba',       name: 'Sussurros da Tumba',          minLv: 9,  summary: 'Conjura Falar com os Mortos à vontade, sem gastar espaço.' },
  { id: 'sorvedor-vida',         name: 'Sorvedor de Vida',            minLv: 12, pact: 'blade', summary: 'Pacto da Lâmina: acertos com a arma de pacto causam +mod. CAR de dano necrótico extra.' },
  { id: 'correntes-carceri',     name: 'Correntes de Carceri',        minLv: 15, pact: 'chain', summary: 'Pacto da Corrente: conjura Imobilizar Monstro (celestiais/corruptores/elementais) à vontade.' },
  { id: 'mestre-inumeras-formas',name: 'Mestre das Inúmeras Formas',  minLv: 15, summary: 'Conjura Alterar-se à vontade, sem gastar espaço.' },
  { id: 'visao-bruxa',           name: 'Visão da Bruxa',              minLv: 15, summary: 'Vê a forma verdadeira de metamorfos e criaturas sob ilusão/transmutação a até 9m.' },
  { id: 'visoes-reinos-dist',    name: 'Visões de Reinos Distantes',  minLv: 15, summary: 'Conjura Olho Arcano à vontade, sem gastar espaço.' }
];

export const MONK_ELEMENTAL_DISCIPLINES = [
  { id: 'chicote-agua',          name: 'Chicote d’Água',               minLv: 3,  ki: 2, formula: '3d10', summary: '2 Ki (ação, 9m): 3d10 contundente (DES metade) e derruba ou puxa 7,5m (+1d10 por Ki extra).' },
  { id: 'golpe-brasa',           name: 'Golpe da Brasa (Mãos Flamej.)',minLv: 3,  ki: 2, formula: '3d6',  summary: '2 Ki: conjura Mãos Flamejantes (cone 4,5m, 3d6 fogo, DES metade).' },
  { id: 'moldar-rio',            name: 'Moldar o Rio Fluente',         minLv: 3,  ki: 1, formula: '',     summary: '1 Ki (ação, 36m): congela ou molda bloco de 9m de água/gelo.' },
  { id: 'postura-nevoa',         name: 'Postura da Névoa',             minLv: 3,  ki: 2, formula: '',     summary: '2 Ki: conjura Forma Gasosa em si mesmo.' },
  { id: 'presas-serpente-fogo',  name: 'Presas da Serpente de Fogo',   minLv: 3,  ki: 1, formula: '1d10', summary: '1 Ki: alcance desarmado +3m e dano de fogo neste turno (+1 Ki no acerto para +1d10 fogo).' },
  { id: 'punho-ar-intacto',      name: 'Punho do Ar Intacto',          minLv: 3,  ki: 2, formula: '3d10', summary: '2 Ki (ação, 9m): 3d10 contundente (FOR metade), empurra 6m e derruba (+1d10 por Ki extra).' },
  { id: 'rajada-montanha',       name: 'Rajada de Vento da Montanha',  minLv: 3,  ki: 2, formula: '',     summary: '2 Ki: conjura Lufada de Vento.' },
  { id: 'onda-trovejante-ki',    name: 'Onda do Trovão',               minLv: 3,  ki: 2, formula: '2d8',  summary: '2 Ki: conjura Onda Trovejante (cubo 4,5m, 2d8 trovejante, CON metade).' },
  { id: 'agarrar-vento-norte',   name: 'Agarrão do Vento do Norte',    minLv: 6,  ki: 3, formula: '',     summary: '3 Ki: conjura Imobilizar Pessoa.' },
  { id: 'golpe-gongo-quebrado',  name: 'Golpe do Gongo Quebrado',      minLv: 6,  ki: 3, formula: '3d8',  summary: '3 Ki: conjura Despedaçar (esfera 3m, 3d8 trovejante, CON metade).' },
  { id: 'cavalgar-vento',        name: 'Cavalgar o Vento',             minLv: 11, ki: 4, formula: '',     summary: '4 Ki: conjura Voo em si mesmo.' },
  { id: 'chamas-fenix',          name: 'Chamas da Fênix',              minLv: 11, ki: 4, formula: '8d6',  summary: '4 Ki: conjura Bola de Fogo (esfera 6m, 8d6 fogo, DES metade).' },
  { id: 'nevoa-vento-sul',       name: 'Névoa do Vento do Sul',        minLv: 11, ki: 4, formula: '',     summary: '4 Ki: conjura Forma Gasosa / Névoa em alcance ampliado.' },
  { id: 'defesa-montanha',       name: 'Defesa da Montanha Eterna',    minLv: 17, ki: 5, formula: '',     summary: '5 Ki: conjura Pele de Pedra em si mesmo.' },
  { id: 'onda-terra-rolante',    name: 'Onda da Terra Rolante',        minLv: 17, ki: 6, formula: '',     summary: '6 Ki: conjura Muralha de Pedra.' },
  { id: 'rio-chama-faminta',     name: 'Rio da Chama Faminta',         minLv: 17, ki: 5, formula: '5d8',  summary: '5 Ki: conjura Muralha de Fogo.' },
  { id: 'sopro-inverno',         name: 'Sopro do Inverno',             minLv: 17, ki: 6, formula: '8d8',  summary: '6 Ki: conjura Cone de Frio (cone 18m, 8d8 frio, CON metade).' }
];

export const TOTEM_ANIMALS = {
  3: [
    { id: 'urso_3',  name: 'Urso (Nv 3)',  summary: 'Em Fúria, tem resistência a todos os tipos de dano, exceto Psíquico.' },
    { id: 'aguia_3', name: 'Águia (Nv 3)', summary: 'Em Fúria (sem armadura pesada), ataques de oportunidade contra você têm desvantagem e Disparada é ação bônus.' },
    { id: 'lobo_3',  name: 'Lobo (Nv 3)',  summary: 'Em Fúria, aliados têm Vantagem em ataques corpo a corpo contra inimigos a até 1,5m de você.' }
  ],
  6: [
    { id: 'urso_6',  name: 'Urso (Nv 6)',  summary: 'Capacidade de carga dobrada e Vantagem em testes de FOR para empurrar, puxar, erguer ou quebrar.' },
    { id: 'aguia_6', name: 'Águia (Nv 6)', summary: 'Enxerga até 1,5 km sem dificuldade; penumbra não impõe desvantagem em Percepção.' },
    { id: 'lobo_6',  name: 'Lobo (Nv 6)',  summary: 'Rastreia em passo rápido e move-se furtivamente em passo normal.' }
  ],
  14: [
    { id: 'urso_14',  name: 'Urso (Nv 14)',  summary: 'Em Fúria, inimigos a 1,5m têm desvantagem ao atacar outros alvos além de você.' },
    { id: 'aguia_14', name: 'Águia (Nv 14)', summary: 'Em Fúria, ganha deslocamento de voo igual ao seu deslocamento terrestre.' },
    { id: 'lobo_14',  name: 'Lobo (Nv 14)',  summary: 'Em Fúria, pode usar ação bônus ao acertar criatura Grande ou menor para derrubá-la (Caído).' }
  ]
};

export const DRUID_LAND_TERRAINS = [
  { id: 'artico',      name: 'Ártico',      spells: { 3: 'Imobilizar Pessoa, Crescer Espinhos', 5: 'Nevasca, Lentidão', 7: 'Movimentação Livre, Tempestade de Gelo', 9: 'Comunhão com a Natureza, Cone de Frio' } },
  { id: 'costa',       name: 'Costa',       spells: { 3: 'Reflexos, Passo Nebuloso', 5: 'Respirar na Água, Andar na Água', 7: 'Controlar a Água, Movimentação Livre', 9: 'Conjurar Elemental, Vidência' } },
  { id: 'deserto',     name: 'Deserto',     spells: { 3: 'Nublar, Silêncio', 5: 'Criar Alimentos, Proteção contra Energia', 7: 'Malogro, Terreno Alucinógeno', 9: 'Enxame de Insetos, Muralha de Pedra' } },
  { id: 'floresta',    name: 'Floresta',    spells: { 3: 'Pele de Árvore, Patas de Aranha', 5: 'Convocar Relâmpagos, Ampliar Plantas', 7: 'Adivinhação, Movimentação Livre', 9: 'Comunhão com a Natureza, Caminho das Árvores' } },
  { id: 'montanha',    name: 'Montanha',    spells: { 3: 'Patas de Aranha, Crescer Espinhos', 5: 'Relâmpago, Mesclar-se às Rochas', 7: 'Moldar Rochas, Pele de Pedra', 9: 'Criar Passagem, Muralha de Pedra' } },
  { id: 'pantano',     name: 'Pântano',     spells: { 3: 'Escuridão, Flecha Ácida de Melf', 5: 'Andar na Água, Névoa Fétida', 7: 'Movimentação Livre, Localizar Criatura', 9: 'Enxame de Insetos, Vidência' } },
  { id: 'planicie',    name: 'Planície',    spells: { 3: 'Invisibilidade, Passos sem Pegadas', 5: 'Luz do Dia, Velocidade', 7: 'Adivinhação, Movimentação Livre', 9: 'Sonho, Enxame de Insetos' } },
  { id: 'subterraneo', name: 'Subterrâneo', spells: { 3: 'Patas de Aranha, Teia', 5: 'Forma Gasosa, Névoa Fétida', 7: 'Invisibilidade Maior, Moldar Rochas', 9: 'Névoa Mortal, Enxame de Insetos' } }
];

export const RANGER_FAVORED_ENEMIES = [
  'Aberrações', 'Bestas', 'Celestiais', 'Constructos', 'Dragões', 'Elementais',
  'Fadas', 'Corruptores', 'Gigantes', 'Humanoides', 'Monstruosidades', 'Limos',
  'Plantas', 'Mortos-Vivos'
];

export const RANGER_FAVORED_TERRAINS = [
  'Ártico', 'Costa', 'Deserto', 'Floresta', 'Montanha', 'Pântano', 'Planície', 'Subterrâneo'
];

export const HUNTER_CHOICES = {
  3: [
    { id: 'colossus_slayer', name: 'Matador de Colossos',  formula: '1d8', summary: '1× por turno, +1d8 de dano extra em alvo já ferido abaixo dos PV máximos.' },
    { id: 'giant_killer',    name: 'Assassino de Gigantes',formula: '',    summary: 'Reação quando criatura Grande+ a 1,5m ataca você: faz 1 ataque contra ela.' },
    { id: 'horde_breaker',   name: 'Quebrador de Hordas',  formula: '',    summary: '1× por turno, faz 1 ataque extra em outra criatura a até 1,5m do alvo original.' }
  ],
  7: [
    { id: 'escape_horde',    name: 'Escapar da Horda',               summary: 'Ataques de oportunidade contra você têm Desvantagem.' },
    { id: 'multiattack_def', name: 'Defesa Contra Ataques Múltiplos',summary: 'Quando uma criatura te acerta, ganha +4 CA contra ataques subsequentes dela neste turno.' },
    { id: 'steel_will',      name: 'Vontade de Aço',                 summary: 'Vantagem em testes de resistência contra ficar Amedrontado.' }
  ],
  11: [
    { id: 'volley',    name: 'Saraivada',       summary: 'Ação: ataque à distância contra qualquer número de criaturas em esfera de 3m de raio.' },
    { id: 'whirlwind', name: 'Ataque Giratório',summary: 'Ação: ataque corpo a corpo contra qualquer número de criaturas a até 1,5m de você.' }
  ],
  15: [
    { id: 'evasion',       name: 'Evasão',              summary: 'Saves de DES de metade: 0 dano se passar, metade se falhar.' },
    { id: 'stand_tide',    name: 'Contra a Maré',       summary: 'Reação quando inimigo erra ataque corpo a corpo: obriga-o a repetir o ataque em outro alvo.' },
    { id: 'uncanny_dodge', name: 'Esquiva Sobrenatural',summary: 'Reação ao ser atingido por atacante visível: reduz o dano pela metade.' }
  ]
};

export const TRANSMUTER_STONE_EFFECTS = [
  { id: 'darkvision', name: 'Visão no Escuro 18m' },
  { id: 'speed',      name: '+3m de Deslocamento' },
  { id: 'con_save',   name: 'Proficiência em Resistência de CON' },
  { id: 'resist',     name: 'Resistência Elemental (Ácido/Frio/Fogo/Elét./Trov.)' }
];

export const DND_FEATS = [
  { id: 'actor',                 name: 'Ator',                             summary: '+1 CAR • Vantagem em Enganação/Atuação ao se passar por outra pessoa; imita vozes e sons.' },
  { id: 'alert',                 name: 'Alerta',                           summary: '+5 na Iniciativa (automático) • Não pode ser surpreendido consciente • Inimigos ocultos não têm vantagem contra você.' },
  { id: 'athlete',               name: 'Atleta',                           summary: '+1 FOR ou DES • Levantar custa só 1,5m • Escalar não custa mov. extra • Salto com impulso de 1,5m.' },
  { id: 'charger',               name: 'Investida Poderosa',               summary: 'Após Disparada, usa ação bônus para 1 ataque corpo a corpo (+5 dano) ou empurrar 3m.' },
  { id: 'crossbow_expert',       name: 'Especialista em Besta',            summary: 'Ignora Recarga em bestas • Sem desvantagem à distância a 1,5m • Ação bônus para disparar besta de mão.' },
  { id: 'defensive_duelist',     name: 'Duelista Defensivo',               req: 'DES 13+', summary: 'Reação com arma de Acuidade: soma bônus de proficiência à CA contra 1 ataque corpo a corpo.' },
  { id: 'dual_wielder',          name: 'Combate com Duas Armas',           summary: '+1 CA empunhando 2 armas • Usa armas de 1 mão não-leves • Saca/guarda 2 armas de uma vez.' },
  { id: 'dungeon_delver',        name: 'Explorador de Masmorras',          summary: 'Vantagem em Percepção/Investigação p/ portas secretas e saves contra armadilhas • Resistência a dano de armadilhas.' },
  { id: 'durable',               name: 'Resistente (Durável)',             summary: '+1 CON • Ao rolar Dado de Vida, recupera no mínimo 2× mod. CON (mín. 2 PV).' },
  { id: 'elemental_adept',       name: 'Adepto Elemental',                 req: 'Conjuração', summary: 'Escolha 1 elemento: suas magias ignoram resistência e resultados 1 nos dados de dano contam como 2.' },
  { id: 'grappler',              name: 'Agarrador',                        req: 'FOR 13+', summary: 'Vantagem em ataques contra criatura agarrada por você • Pode usar ação para imobilizar ambos.' },
  { id: 'great_weapon_master',   name: 'Mestre de Armas Grandes',          summary: 'Crítico ou matar libera 1 ataque bônus • Pode escolher −5 no ataque para +10 no dano com arma Pesada.' },
  { id: 'healer',                name: 'Curandeiro',                       summary: 'Kit de Curandeiro restaura 1 PV ao estabilizar ou cura 1d6+4+DV do alvo (1×/descanso por criatura).' },
  { id: 'heavily_armored',       name: 'Armadura Pesada',                  req: 'Arm. Média', summary: '+1 FOR • Ganha proficiência em Armaduras Pesadas.' },
  { id: 'heavy_armor_master',    name: 'Mestre de Armadura Pesada',        req: 'Arm. Pesada', summary: '+1 FOR • Vestindo armadura pesada, reduz dano contundente, perfurante e cortante não mágico em 3.' },
  { id: 'inspiring_leader',      name: 'Líder Inspirador',                 req: 'CAR 13+', summary: '10 min de discurso: até 6 aliados ganham PV Temporários = Nível + mod. CAR (1×/descanso).' },
  { id: 'keen_mind',             name: 'Mente Aguçada',                    summary: '+1 INT • Sempre sabe o norte, horas até o nascer/pôr do sol e lembra tudo visto/ouvido no último mês.' },
  { id: 'lightly_armored',       name: 'Armadura Leve',                    summary: '+1 FOR ou DES • Ganha proficiência em Armaduras Leves.' },
  { id: 'linguist',              name: 'Linguista',                        summary: '+1 INT • Aprende 3 idiomas • Cria cifras escritas (CD INT + prof. para decifrar).' },
  { id: 'lucky',                 name: 'Sortudo',                          summary: '3 Pontos de Sorte/Descanso Longo (automático): role 1d20 extra em ataque, teste, save ou ataque inimigo.' },
  { id: 'mage_slayer',           name: 'Matador de Magos',                 summary: 'Reação p/ atacar conjurador a 1,5m • Alvos têm desv. em Concentração • Vantagem em saves contra magias a 1,5m.' },
  { id: 'magic_initiate',        name: 'Iniciado em Magia',                summary: 'Aprende 2 truques e 1 magia de 1º círculo (1×/Descanso Longo) de Bardo, Bruxo, Clérigo, Druida, Feiticeiro ou Mago.' },
  { id: 'martial_adept',         name: 'Adepto Marcial',                   summary: 'Aprende 2 Manobras de Mestre de Batalha e ganha 1 Dado de Superioridade (d6, recupera em Descanso Curto).' },
  { id: 'medium_armor_master',   name: 'Mestre de Armadura Média',         req: 'Arm. Média', summary: 'Armadura Média não impõe desvantagem em Furtividade e soma até +3 de DES na CA.' },
  { id: 'mobile',                name: 'Móvel',                            summary: '+3m de deslocamento • Disparada ignora terreno difícil • Atacar corpo a corpo evita AO daquele alvo.' },
  { id: 'moderately_armored',    name: 'Armadura Média',                   req: 'Arm. Leve', summary: '+1 FOR ou DES • Ganha proficiência em Armaduras Médias e Escudos.' },
  { id: 'mounted_combatant',     name: 'Combatente Montado',               summary: 'Vantagem contra alvos a pé menores que a montaria • Redireciona ataques da montaria p/ você • Evasão p/ montaria.' },
  { id: 'observant',             name: 'Observador',                       summary: '+1 INT ou SAB • +5 em Percepção Passiva (automático) e Investigação Passiva • Lê lábios.' },
  { id: 'polearm_master',        name: 'Mestre de Armas de Haste',         summary: 'Ação bônus com ponta oposta (1d4 contundente) • Provoca AO quando inimigo entra no seu alcance.' },
  { id: 'resilient',             name: 'Resiliente',                       summary: '+1 em 1 atributo à escolha e ganha proficiência nos Testes de Resistência daquele atributo.' },
  { id: 'ritual_caster',         name: 'Conjurador Ritual',                req: 'INT ou SAB 13+', summary: 'Livro de rituais com 2 magias de 1º círculo com marcação Ritual; pode copiar novos rituais.' },
  { id: 'savage_attacker',       name: 'Atacante Selvagem',                summary: '1× por turno, rerrola os dados de dano de um ataque corpo a corpo e usa o maior resultado.' },
  { id: 'sentinel',              name: 'Sentinela',                        summary: 'AO zera deslocamento do alvo • Ignora Desengajar • Reação p/ atacar inimigo a 1,5m que atacar um aliado.' },
  { id: 'sharpshooter',          name: 'Atirador Aguçado',                 summary: 'Sem desvantagem em alcance longo • Ignora meia cobertura e 3/4 • Pode escolher −5 no ataque para +10 no dano.' },
  { id: 'shield_master',         name: 'Mestre de Escudos',                summary: 'Ação bônus p/ empurrar com escudo • Soma bônus do escudo em saves de DES • Reação p/ 0 dano ao passar em DES.' },
  { id: 'skilled',               name: 'Perito',                           summary: 'Ganha proficiência em qualquer combinação de 3 perícias ou ferramentas.' },
  { id: 'skulker',               name: 'Sorrateiro',                       req: 'DES 13+', summary: 'Pode se esconder em penumbra • Errar ataque à distância oculto não revela posição • Sem desv. em Percepção na penumbra.' },
  { id: 'spell_sniper',          name: 'Atirador de Magias',               req: 'Conjuração', summary: 'Dobra alcance de magias com ataque • Ignora meia e 3/4 de cobertura • Aprende 1 truque de ataque.' },
  { id: 'tavern_brawler',        name: 'Brigão de Taverna',                summary: '+1 FOR ou CON • Proficiência em armas improvisadas • Desarmado 1d4 • Ação bônus p/ Agarrar após acertar.' },
  { id: 'tough',                 name: 'Durão',                            summary: 'PV Máximo aumenta em +2 por nível (+2×Nv) e +2 adicionais sempre que subir de nível.' },
  { id: 'war_caster',            name: 'Conjurador de Guerra',             req: 'Conjuração', summary: 'Vantagem em CON p/ Concentração • Faz componentes somáticos com armas/escudo • Usa magia como AO.' },
  { id: 'weapon_master',         name: 'Mestre de Armas',                  summary: '+1 FOR ou DES • Ganha proficiência em 4 armas simples ou marciais à escolha.' }
];

const ASI_LEVELS_BY_CLASS = {
  fighter: [4, 6, 8, 12, 14, 16, 19],
  rogue:   [4, 8, 10, 12, 16, 19],
  default: [4, 8, 12, 16, 19]
};

export function getPinFeatIds(pin) {
  const arr = pin?.sheet?.classFeatures?.selections?.feats;
  return Array.isArray(arr) ? arr : [];
}

export function getFeatSlotCount(pin) {
  const sheet = pin?.sheet || {};
  const lv = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
  const asiLevels = ASI_LEVELS_BY_CLASS[sheet.classId] || ASI_LEVELS_BY_CLASS.default;
  const asiCount = asiLevels.filter((reqLv) => lv >= reqLv).length;
  const variantBonus = sheet.raceId === 'human_variant' ? 1 : 0;
  const extraBonus = Math.max(0, Math.floor(Number(sheet.classFeatures?.numbers?.extraFeatSlots) || 0));
  return {
    total: asiCount + variantBonus + extraBonus,
    asiCount,
    variantBonus,
    extraBonus
  };
}

// ========================================================
// UTILITÁRIOS DE CÁLCULO E ESTADO
// ========================================================
function calcMod(score) {
  const n = Number(score);
  return Math.floor(((Number.isFinite(n) ? n : 10) - 10) / 2);
}

function calcProf(level) {
  const lv = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  return Math.ceil(lv / 4) + 1;
}

function fmtSigned(n) {
  return n >= 0 ? '+' + n : String(n);
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function ensureClassFeaturesState(pin) {
  if (!pin.sheet) pin.sheet = {};
  const raw = pin.sheet.classFeatures;
  if (!raw || typeof raw !== 'object') {
    pin.sheet.classFeatures = {
      used: {},
      selections: {},
      flags: {},
      numbers: {},
      portentDice: [],
      notes: {}
    };
    return pin.sheet.classFeatures;
  }
  if (!raw.used || typeof raw.used !== 'object') raw.used = {};
  if (!raw.selections || typeof raw.selections !== 'object') raw.selections = {};
  if (!raw.flags || typeof raw.flags !== 'object') raw.flags = {};
  if (!raw.numbers || typeof raw.numbers !== 'object') raw.numbers = {};
  if (!Array.isArray(raw.portentDice)) raw.portentDice = [];
  if (!raw.notes || typeof raw.notes !== 'object') raw.notes = {};
  return raw;
}

function postFeatureToChat(pin, label, text, secret = false) {
  window.dispatchEvent(
    new CustomEvent('vtt:legacy-roll', {
      detail: {
        speaker: pin?.name || 'Personagem',
        color: pin?.color || '#2563eb',
        label,
        detailText: text,
        text: (pin?.name || 'Personagem') + ' — ' + label + ': ' + text,
        secret: Boolean(secret)
      }
    })
  );
}

/**
 * Calcula todos os recursos ativos de Classe e Subclasse para o nível/atributos atuais.
 */
export function getClassResourcesForPin(pin) {
  const sheet = pin?.sheet || {};
  const clsId = sheet.classId || '';
  const cls = getClassById(clsId);
  const featIds = getPinFeatIds(pin);
  const list = [];

  if (featIds.includes('lucky')) {
    list.push({ id: 'feat_lucky', name: 'Pontos de Sorte (Sortudo)', max: 3, rest: 'long' });
  }

  if (!cls || cls.isCustom) return list;

  const lv = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
  const subId = sheet.subclassId || '';
  const subUnlocked = Boolean(subId && lv >= (cls.subclassLevel || 1));
  const ab = sheet.abilities || {};
  const chaMod = calcMod(ab.cha ?? 10);
  const wisMod = calcMod(ab.wis ?? 10);
  const intMod = calcMod(ab.int ?? 10);
  const prof = calcProf(lv);

  if (clsId === 'barbarian') {
    const rageMax = lv >= 20 ? 99 : lv >= 17 ? 6 : lv >= 12 ? 5 : lv >= 6 ? 4 : lv >= 3 ? 3 : 2;
    const rageDmg = lv >= 16 ? 4 : lv >= 9 ? 3 : 2;
    list.push({
      id: 'rage',
      name: 'Fúria (+' + rageDmg + ' dano)',
      max: rageMax,
      infinite: lv >= 20,
      rest: 'long'
    });
  }

  if (clsId === 'bard') {
    const die = lv >= 15 ? '1d12' : lv >= 10 ? '1d10' : lv >= 5 ? '1d8' : '1d6';
    list.push({
      id: 'bardic_inspiration',
      name: 'Inspiração de Bardo (' + die + ')',
      max: Math.max(1, chaMod),
      rest: lv >= 5 ? 'short' : 'long',
      rollFormula: die,
      rollLabel: 'Inspiração de Bardo (' + die + ')'
    });
  }

  if (clsId === 'cleric') {
    if (lv >= 2) {
      const cdMax = lv >= 18 ? 3 : lv >= 6 ? 2 : 1;
      list.push({ id: 'channel_divinity', name: 'Canalizar Divindade', max: cdMax, rest: 'short' });
    }
    if (lv >= 10) {
      list.push({
        id: 'divine_intervention',
        name: 'Intervenção Divina (≤' + lv + ')',
        max: 1,
        rest: 'long',
        rollFormula: '1d100',
        rollLabel: 'Intervenção Divina (sucesso em ' + lv + ' ou menos)'
      });
    }
    if (subUnlocked && subId === 'light') {
      list.push({ id: 'warding_flare', name: 'Escudo da Luz (Reação)', max: Math.max(1, wisMod), rest: 'long' });
    }
    if (subUnlocked && subId === 'war') {
      list.push({ id: 'war_priest', name: 'Sacerdote da Guerra (Ataque Bônus)', max: Math.max(1, wisMod), rest: 'long' });
    }
    if (subUnlocked && subId === 'tempest') {
      list.push({
        id: 'wrath_storm',
        name: 'Ira da Tempestade (2d8)',
        max: Math.max(1, wisMod),
        rest: 'long',
        rollFormula: '2d8',
        rollLabel: 'Ira da Tempestade (Elétrico/Trovejante • CD ' + (8 + prof + wisMod) + ' DES)'
      });
    }
  }

  if (clsId === 'druid') {
    if (lv >= 2) {
      const isMoon = subUnlocked && subId === 'moon';
      const maxCr = isMoon
        ? (lv >= 6 ? 'ND ' + Math.floor(lv / 3) : 'ND 1')
        : (lv >= 8 ? 'ND 1' : lv >= 4 ? 'ND 1/2' : 'ND 1/4');
      list.push({
        id: 'wild_shape',
        name: 'Forma Selvagem (máx. ' + maxCr + ')',
        max: lv >= 20 ? 99 : 2,
        infinite: lv >= 20,
        rest: 'short'
      });
    }
    if (subUnlocked && subId === 'land') {
      list.push({
        id: 'natural_recovery',
        name: 'Recuperação Natural (' + Math.ceil(lv / 2) + ' círc.)',
        max: 1,
        rest: 'long'
      });
    }
  }

  if (clsId === 'fighter') {
    list.push({
      id: 'second_wind',
      name: 'Retomar Fôlego (1d10+' + lv + ')',
      max: 1,
      rest: 'short',
      rollFormula: '1d10+' + lv,
      rollLabel: 'Retomar Fôlego (Cura)'
    });
    if (lv >= 2) {
      list.push({ id: 'action_surge', name: 'Surto de Ação', max: lv >= 17 ? 2 : 1, rest: 'short' });
    }
    if (lv >= 9) {
      list.push({ id: 'indomitable', name: 'Indomável', max: lv >= 17 ? 3 : lv >= 13 ? 2 : 1, rest: 'long' });
    }
    if (subUnlocked && subId === 'battle_master') {
      const supMax = lv >= 15 ? 6 : lv >= 7 ? 5 : 4;
      const supDie = lv >= 18 ? '1d12' : lv >= 10 ? '1d10' : '1d8';
      list.push({
        id: 'superiority_dice',
        name: 'Dados de Superioridade (' + supDie + ')',
        max: supMax,
        rest: 'short',
        rollFormula: supDie,
        rollLabel: 'Dado de Superioridade (' + supDie + ')'
      });
    }
  }

  if (clsId === 'monk') {
    if (lv >= 2) {
      list.push({ id: 'ki', name: 'Pontos de Ki', max: lv, rest: 'short', compactCounter: true });
    }
    if (subUnlocked && subId === 'open_hand' && lv >= 6) {
      list.push({ id: 'wholeness_body', name: 'Integridade Corporal (+' + (lv * 3) + ' PV)', max: 1, rest: 'long' });
    }
  }

  if (clsId === 'paladin') {
    list.push({ id: 'divine_sense', name: 'Sentido Divino', max: 1 + Math.max(0, chaMod), rest: 'long' });
    if (lv >= 3) {
      list.push({ id: 'channel_divinity', name: 'Canalizar Divindade', max: 1, rest: 'short' });
    }
  }

  if (clsId === 'rogue') {
    if (lv >= 20) {
      list.push({ id: 'stroke_luck', name: 'Golpe de Sorte', max: 1, rest: 'short' });
    }
    if (subUnlocked && subId === 'arcane_trickster' && lv >= 17) {
      list.push({ id: 'spell_thief', name: 'Ladrão de Magias', max: 1, rest: 'long' });
    }
  }

  if (clsId === 'sorcerer') {
    if (lv >= 2) {
      list.push({ id: 'sorcery_points', name: 'Pontos de Feitiçaria', max: lv, rest: 'long', compactCounter: true });
    }
    if (subUnlocked && subId === 'wild_magic') {
      list.push({ id: 'tides_chaos', name: 'Marés do Caos (Vantagem)', max: 1, rest: 'long' });
    }
  }

  if (clsId === 'warlock') {
    if (subUnlocked && subId === 'archfey') {
      list.push({ id: 'fey_presence', name: 'Presença Feérica (CD ' + (8 + prof + chaMod) + ' SAB)', max: 1, rest: 'short' });
      if (lv >= 6) list.push({ id: 'misty_escape', name: 'Fuga Nebulosa (Reação)', max: 1, rest: 'short' });
      if (lv >= 14) list.push({ id: 'dark_delirium', name: 'Delírio Sombrio', max: 1, rest: 'short' });
    }
    if (subUnlocked && subId === 'fiend') {
      if (lv >= 6) {
        list.push({
          id: 'dark_ones_luck',
          name: 'Sorte do Obscuro (+1d10)',
          max: 1,
          rest: 'short',
          rollFormula: '1d10',
          rollLabel: 'Sorte do Obscuro (Bônus em Teste/Save)'
        });
      }
      if (lv >= 14) {
        list.push({
          id: 'hurl_hell',
          name: 'Arremessar no Inferno (10d10)',
          max: 1,
          rest: 'long',
          rollFormula: '10d10',
          rollLabel: 'Arremessar no Inferno (Psíquico)'
        });
      }
    }
    if (subUnlocked && subId === 'great_old_one' && lv >= 6) {
      list.push({ id: 'entropic_ward', name: 'Proteção Entrópica (Reação)', max: 1, rest: 'short' });
    }
  }

  if (clsId === 'wizard') {
    list.push({
      id: 'arcane_recovery',
      name: 'Recuperação Arcana (' + Math.ceil(lv / 2) + ' círc.)',
      max: 1,
      rest: 'long'
    });
    if (subUnlocked && subId === 'conjuration' && lv >= 6) {
      list.push({ id: 'benign_transposition', name: 'Transposição Benigna', max: 1, rest: 'long' });
    }
    if (subUnlocked && subId === 'illusion' && lv >= 10) {
      list.push({ id: 'illusory_self', name: 'Eu Ilusório (Reação)', max: 1, rest: 'short' });
    }
    if (subUnlocked && subId === 'evocation' && lv >= 14) {
      list.push({ id: 'overchannel', name: 'Sobrecarga (Dano Máx.)', max: 1, rest: 'long' });
    }
    if (subUnlocked && subId === 'transmutation' && lv >= 10) {
      list.push({ id: 'shapechanger_wiz', name: 'Metamorfo (Polimorfia)', max: 1, rest: 'short' });
    }
  }

  return list;
}

/**
 * Restaura recursos de classe/subclasse no Descanso Curto ou Descanso Longo.
 */
export function resetClassFeaturesOnRest(pin, restType = 'long') {
  const cf = ensureClassFeaturesState(pin);
  const resources = getClassResourcesForPin(pin);
  const restored = [];

  for (const res of resources) {
    if (restType === 'long' || res.rest === 'short') {
      if ((Number(cf.used[res.id]) || 0) > 0) {
        cf.used[res.id] = 0;
        restored.push(res.name.split(' (')[0]);
      }
    }
  }

  if (restType === 'long') {
    if (cf.flags.raging) cf.flags.raging = false;
    if ((Number(cf.numbers.layOnHandsUsed) || 0) > 0) {
      cf.numbers.layOnHandsUsed = 0;
      restored.push('Cura pelas Mãos');
    }
    if (pin?.sheet?.classId === 'wizard' && pin?.sheet?.subclassId === 'divination') {
      cf.portentDice = [];
      restored.push('Presságio (pronto p/ rolar)');
    }
    if ((Number(cf.numbers.exhaustion) || 0) > 0) {
      cf.numbers.exhaustion = Math.max(0, Number(cf.numbers.exhaustion) - 1);
    }
  }

  return restored;
}

function ensureClassFeaturesCss() {
  if (document.getElementById('vtt-class-features-css')) return;
  const st = document.createElement('style');
  st.id = 'vtt-class-features-css';
  st.textContent = `
    .cf-card { display: flex; flex-direction: column; gap: 8px; }
    .cf-res-list { display: flex; flex-direction: column; gap: 5px; }
    .cf-res-row {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 5px 7px; border-radius: 8px;
      background: var(--rect-item-bg, rgba(15, 23, 42, 0.25));
      border: 1px solid var(--border-subtle);
      flex-wrap: wrap;
    }
    .cf-res-name { font-size: 11.5px; font-weight: 600; color: var(--text-strong); display: flex; align-items: center; gap: 5px; }
    .cf-rest-tag {
      font-size: 9px; font-weight: 700; padding: 1px 5px; border-radius: 999px;
      background: var(--badge-bg); color: var(--text-muted); border: 1px solid var(--border-subtle);
    }
    .cf-res-right { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .cf-orbs { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .cf-orb {
      width: 14px; height: 14px; border-radius: 50%; padding: 0; cursor: pointer;
      border: 1.5px solid var(--accent-bright); background: var(--accent-bright);
      transition: transform 0.12s ease, opacity 0.12s ease;
    }
    .cf-orb.is-spent { background: transparent; opacity: 0.45; }
    .cf-orb:hover { transform: scale(1.12); }
    .cf-count-pill { font-size: 11px; font-weight: 700; color: var(--text-strong); min-width: 34px; text-align: center; }
    .cf-slot-section {
      display: flex; flex-direction: column; gap: 5px;
      padding-top: 6px; border-top: 1px solid var(--border-subtle);
    }
    .cf-slot-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; font-weight: 700; color: var(--accent-bright); }
    .cf-chosen-list { display: flex; flex-direction: column; gap: 4px; }
    .cf-chosen-item {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      padding: 5px 7px; border-radius: 8px;
      background: var(--rect-item-bg, rgba(15, 23, 42, 0.25));
      border: 1px solid var(--border-subtle);
    }
    .cf-chosen-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
    .cf-chosen-main strong { font-size: 11.5px; color: var(--text-strong); }
    .cf-chosen-main span { font-size: 10.5px; color: var(--text-muted); line-height: 1.3; }
    .cf-picker-box {
      display: flex; flex-direction: column; gap: 4px; max-height: 210px; overflow-y: auto;
      padding: 6px; border-radius: 8px; background: var(--input-bg); border: 1px solid var(--border-strong);
    }
    .cf-pick-opt {
      display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%;
      text-align: left; padding: 6px 8px; border-radius: 7px; cursor: pointer;
      border: 1px solid var(--border-subtle); background: var(--rect-item-bg); color: var(--text-strong);
    }
    .cf-pick-opt:hover { border-color: var(--accent-bright); }
    .cf-pick-opt strong { font-size: 11.5px; }
    .cf-pick-opt span { font-size: 10px; color: var(--text-muted); line-height: 1.3; }
    .cf-inline-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cf-portent-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cf-portent-die {
      display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 8px;
      border: 1px solid var(--accent-bright); background: var(--accent-soft); font-size: 12px; font-weight: 800; color: var(--text-strong);
    }
    .cf-portent-die.is-used { opacity: 0.45; text-decoration: line-through; border-color: var(--border-subtle); }
  `;
  document.head.appendChild(st);
}

/**
 * Monta o painel dinâmico de Recursos & Espaços de Classe/Subclasse na Ficha 5e.
 */
export function mountClassFeaturesPanel({ container, pin, getSecret = () => false, onPersist }) {
  if (!container || !pin) return { refresh() {} };
  ensureClassFeaturesCss();

  let openPickerKey = null;

  const render = () => {
    const cf = ensureClassFeaturesState(pin);
    const sheet = pin.sheet || {};
    const clsId = sheet.classId || '';
    const cls = getClassById(clsId);

    const featSlotInfo = getFeatSlotCount(pin);
    const chosenFeatIds = getPinFeatIds(pin);
    if ((!cls || cls.isCustom) && featSlotInfo.total <= 0 && !chosenFeatIds.length) {
      container.innerHTML = '';
      return;
    }

    const lv = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
    const subId = sheet.subclassId || '';
    const sub = getSubclassById(clsId, subId);
    const subUnlocked = Boolean(sub && lv >= (cls.subclassLevel || 1));
    const ab = sheet.abilities || {};
    const strMod = calcMod(ab.str ?? 10);
    const dexMod = calcMod(ab.dex ?? 10);
    const intMod = calcMod(ab.int ?? 10);
    const wisMod = calcMod(ab.wis ?? 10);
    const chaMod = calcMod(ab.cha ?? 10);
    const prof = calcProf(lv);

    const resources = getClassResourcesForPin(pin);

    // Helper para gastar 1 recurso programaticamente
    const spendResource = (resId, amount = 1) => {
      const def = resources.find((r) => r.id === resId);
      if (!def) return true;
      if (def.infinite) return true;
      const used = Math.max(0, Number(cf.used[resId]) || 0);
      if (used + amount > def.max) {
        showToast('Sem usos suficientes de ' + def.name + '!', 'error');
        return false;
      }
      cf.used[resId] = used + amount;
      onPersist?.();
      render();
      return true;
    };

    const card = document.createElement('div');
    card.className = 'dnd-card cf-card';

    // Cabeçalho do bloco
    const titleBar = document.createElement('div');
    titleBar.className = 'dnd-card-title dnd-title-spread';
    titleBar.innerHTML =
      '<span>' + escHtml(cls && !cls.isCustom ? cls.name : 'Talentos & Recursos') + (subUnlocked ? ' • ' + escHtml(sub.name) : '') + '</span>' +
      '<span class="hint-text" style="font-size:10px;font-weight:600;">Nv ' + lv + '</span>';
    card.appendChild(titleBar);

    // 1. LISTA DE RECURSOS & CONTADORES
    if (resources.length) {
      const resList = document.createElement('div');
      resList.className = 'cf-res-list';

      resources.forEach((res) => {
        const used = res.infinite ? 0 : Math.min(res.max, Math.max(0, Number(cf.used[res.id]) || 0));
        const rem = res.infinite ? Infinity : Math.max(0, res.max - used);

        const row = document.createElement('div');
        row.className = 'cf-res-row';
        row.innerHTML =
          '<div class="cf-res-name">' +
            '<span>' + escHtml(res.name) + '</span>' +
            '<span class="cf-rest-tag">' + (res.rest === 'short' ? 'Curto' : 'Longo') + '</span>' +
          '</div>' +
          '<div class="cf-res-right"></div>';

        const right = row.querySelector('.cf-res-right');

        if (res.infinite) {
          const inf = document.createElement('span');
          inf.className = 'mini-badge';
          inf.textContent = '∞ Ilimitado';
          right.appendChild(inf);
        } else if (res.compactCounter || res.max > 6) {
          const decBtn = document.createElement('button');
          decBtn.type = 'button';
          decBtn.className = 'mini-btn';
          decBtn.title = 'Gastar 1';
          decBtn.innerHTML = getUiIcon('minus', 10);
          decBtn.onclick = () => {
            cf.used[res.id] = Math.min(res.max, used + 1);
            onPersist?.();
            render();
          };
          const pill = document.createElement('span');
          pill.className = 'cf-count-pill';
          pill.textContent = rem + '/' + res.max;
          const incBtn = document.createElement('button');
          incBtn.type = 'button';
          incBtn.className = 'mini-btn';
          incBtn.title = 'Recuperar 1';
          incBtn.innerHTML = getUiIcon('plus', 10);
          incBtn.onclick = () => {
            cf.used[res.id] = Math.max(0, used - 1);
            onPersist?.();
            render();
          };
          right.append(decBtn, pill, incBtn);
        } else {
          const orbs = document.createElement('div');
          orbs.className = 'cf-orbs';
          for (let i = 0; i < res.max; i++) {
            const avail = i < rem;
            const orb = document.createElement('button');
            orb.type = 'button';
            orb.className = 'cf-orb' + (avail ? '' : ' is-spent');
            orb.title = avail ? 'Disponível (clique para gastar)' : 'Gasto (clique para recuperar)';
            orb.onclick = () => {
              const nextRem = i < rem ? i : i + 1;
              cf.used[res.id] = Math.max(0, res.max - nextRem);
              onPersist?.();
              render();
            };
            orbs.appendChild(orb);
          }
          right.appendChild(orbs);
        }

        if (res.rollFormula) {
          const rollBtn = document.createElement('button');
          rollBtn.type = 'button';
          rollBtn.className = 'btn btn-primary btn-sm';
          rollBtn.innerHTML = getUiIcon('d20', 11) + '<span>Usar</span>';
          rollBtn.disabled = !res.infinite && rem <= 0;
          rollBtn.onclick = () => {
            if (!spendResource(res.id, 1)) return;
            rollFormulaToChat({
              speaker: pin.name || 'Personagem',
              color: pin.color || '#2563eb',
              label: res.rollLabel || res.name,
              formula: res.rollFormula,
              secret: getSecret()
            });
          };
          right.appendChild(rollBtn);
        }

        resList.appendChild(row);
      });

      card.appendChild(resList);
    }

    // Helper genérico para seções de slots escolhidos de um catálogo (Manobras, Metamagia, Invocações, Disciplinas, Estilos, etc.)
    const appendSlotCatalog = ({
      key,
      title,
      maxSlots,
      catalog,
      actionLabel = null,
      onUseItem = null,
      subHeader = ''
    }) => {
      if (!Array.isArray(cf.selections[key])) cf.selections[key] = [];
      const chosenIds = cf.selections[key].filter((id) => catalog.some((c) => c.id === id));
      cf.selections[key] = chosenIds;

      const sec = document.createElement('div');
      sec.className = 'cf-slot-section';

      const head = document.createElement('div');
      head.className = 'cf-slot-head';
      head.innerHTML =
        '<span>' + escHtml(title) + ' (' + chosenIds.length + '/' + maxSlots + ')' + (subHeader ? ' • ' + escHtml(subHeader) : '') + '</span>';

      if (chosenIds.length < maxSlots) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'mini-btn';
        addBtn.title = 'Adicionar opção';
        addBtn.innerHTML = getUiIcon(openPickerKey === key ? 'close' : 'plus', 11);
        addBtn.onclick = () => {
          openPickerKey = openPickerKey === key ? null : key;
          render();
        };
        head.appendChild(addBtn);
      }
      sec.appendChild(head);

      // Seletor aberto
      if (openPickerKey === key && chosenIds.length < maxSlots) {
        const picker = document.createElement('div');
        picker.className = 'cf-picker-box';
        const available = catalog.filter((c) => !chosenIds.includes(c.id));
        if (!available.length) {
          picker.innerHTML = '<span class="hint-text">Todas as opções já foram adicionadas.</span>';
        } else {
          available.forEach((opt) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cf-pick-opt';
            const reqTxt = opt.minLv && opt.minLv > lv ? ' [Requer Nv ' + opt.minLv + ']' : '';
            const costTxt = opt.costTxt ? ' (' + opt.costTxt + ')' : opt.ki ? ' (' + opt.ki + ' Ki)' : '';
            b.innerHTML = '<strong>' + escHtml(opt.name + costTxt + reqTxt) + '</strong><span>' + escHtml(opt.summary || '') + '</span>';
            b.onclick = () => {
              cf.selections[key].push(opt.id);
              if (cf.selections[key].length >= maxSlots) openPickerKey = null;
              onPersist?.();
              render();
            };
            picker.appendChild(b);
          });
        }
        sec.appendChild(picker);
      }

      // Lista de escolhidos
      const list = document.createElement('div');
      list.className = 'cf-chosen-list';
      if (!chosenIds.length) {
        list.innerHTML = '<span class="hint-text">Clique em <strong>+</strong> acima para preencher os ' + maxSlots + ' espaço(s).</span>';
      } else {
        chosenIds.forEach((id) => {
          const item = catalog.find((c) => c.id === id);
          if (!item) return;
          const row = document.createElement('div');
          row.className = 'cf-chosen-item';
          row.innerHTML =
            '<div class="cf-chosen-main">' +
              '<strong>' + escHtml(item.name) + (item.costTxt ? ' (' + escHtml(item.costTxt) + ')' : item.ki ? ' (' + item.ki + ' Ki)' : '') + '</strong>' +
              '<span>' + escHtml(item.summary || '') + '</span>' +
            '</div>' +
            '<div class="cf-res-right"></div>';
          const acts = row.querySelector('.cf-res-right');
          if (actionLabel && typeof onUseItem === 'function') {
            const useBtn = document.createElement('button');
            useBtn.type = 'button';
            useBtn.className = 'btn btn-primary btn-sm';
            useBtn.textContent = actionLabel;
            useBtn.onclick = () => onUseItem(item);
            acts.appendChild(useBtn);
          }
          const remBtn = document.createElement('button');
          remBtn.type = 'button';
          remBtn.className = 'mini-btn';
          remBtn.title = 'Remover';
          remBtn.innerHTML = getUiIcon('close', 10);
          remBtn.onclick = () => {
            cf.selections[key] = cf.selections[key].filter((x) => x !== id);
            onPersist?.();
            render();
          };
          acts.appendChild(remBtn);
          list.appendChild(row);
        });
      }
      sec.appendChild(list);
      card.appendChild(sec);
    };

    // Helper para seletor único (dropdown simples com descrição)
    const appendSingleChoice = ({ key, title, options, onRoll = null }) => {
      const cur = cf.selections[key]?.[0] || '';
      const sec = document.createElement('div');
      sec.className = 'cf-slot-section';
      sec.innerHTML =
        '<div class="cf-slot-head"><span>' + escHtml(title) + '</span></div>' +
        '<div class="cf-inline-bar">' +
          '<select class="modal-select" style="flex:1;min-width:140px;">' +
            '<option value="">— Escolher —</option>' +
            options.map((o) => '<option value="' + escHtml(o.id) + '"' + (o.id === cur ? ' selected' : '') + '>' + escHtml(o.name) + '</option>').join('') +
          '</select>' +
        '</div>';

      const sel = sec.querySelector('select');
      const curObj = options.find((o) => o.id === cur);
      sel.onchange = () => {
        cf.selections[key] = sel.value ? [sel.value] : [];
        onPersist?.();
        render();
      };

      if (curObj && onRoll && curObj.formula) {
        const rb = document.createElement('button');
        rb.type = 'button';
        rb.className = 'btn btn-primary btn-sm';
        rb.innerHTML = getUiIcon('d20', 11) + '<span>' + escHtml(curObj.formula) + '</span>';
        rb.onclick = () => onRoll(curObj);
        sec.querySelector('.cf-inline-bar').appendChild(rb);
      }
      if (curObj?.summary) {
        const p = document.createElement('span');
        p.className = 'hint-text';
        p.textContent = curObj.summary;
        sec.appendChild(p);
      }
      card.appendChild(sec);
    };

    // ========================================================
    // MÓDULOS ESPECÍFICOS DE CADA CLASSE E SUBCLASSE
    // ========================================================

    // --- GUERREIRO ---
    if (clsId === 'fighter') {
      const styleSlots = subUnlocked && subId === 'champion' && lv >= 10 ? 2 : 1;
      appendSlotCatalog({
        key: 'fightingStyle',
        title: 'Estilo de Luta',
        maxSlots: styleSlots,
        catalog: FIGHTING_STYLES.filter((s) => s.classes.includes('fighter'))
      });

      if (subUnlocked && subId === 'battle_master') {
        const maneuverSlots = lv >= 15 ? 9 : lv >= 10 ? 7 : lv >= 7 ? 5 : 3;
        const supDie = lv >= 18 ? '1d12' : lv >= 10 ? '1d10' : '1d8';
        const maneuverDc = 8 + prof + Math.max(strMod, dexMod);
        appendSlotCatalog({
          key: 'maneuvers',
          title: 'Manobras (Mestre de Batalha)',
          subHeader: 'CD ' + maneuverDc + ' • ' + supDie,
          maxSlots: maneuverSlots,
          catalog: BATTLE_MASTER_MANEUVERS,
          actionLabel: 'Rolar ' + supDie,
          onUseItem: (man) => {
            if (!spendResource('superiority_dice', 1)) return;
            rollFormulaToChat({
              speaker: pin.name || 'Guerreiro',
              color: pin.color || '#2563eb',
              label: 'Manobra: ' + man.name + ' (CD ' + maneuverDc + ')',
              formula: supDie,
              secret: getSecret()
            });
            showToast(man.name + ': ' + man.summary);
          }
        });
      }

      if (subUnlocked && subId === 'champion') {
        const critRange = lv >= 15 ? '18–20' : '19–20';
        const info = document.createElement('div');
        info.className = 'cf-slot-section';
        info.innerHTML =
          '<span class="hint-text"><strong>Campeão:</strong> Acerto Crítico em <strong>' + critRange + '</strong>' +
          (lv >= 7 ? ' • Atleta Extraordinário (+' + Math.ceil(prof / 2) + ' em testes físicos sem prof.)' : '') +
          (lv >= 18 ? ' • Sobrevivente (+' + (5 + calcMod(ab.con ?? 10)) + ' PV/turno com ≤50% PV)' : '') +
          '</span>';
        card.appendChild(info);
      }

      if (subUnlocked && subId === 'eldritch_knight') {
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-slot-head"><span>Armas Vinculadas (Cavaleiro Arcano • 2 espaços)</span></div>' +
          '<div class="field-grid-2">' +
            '<input class="modal-input" id="cf-ek-w1" type="text" placeholder="Arma vinculada 1" />' +
            '<input class="modal-input" id="cf-ek-w2" type="text" placeholder="Arma vinculada 2" />' +
          '</div>';
        const w1 = sec.querySelector('#cf-ek-w1');
        const w2 = sec.querySelector('#cf-ek-w2');
        w1.value = cf.notes.bondedWeapon1 || '';
        w2.value = cf.notes.bondedWeapon2 || '';
        w1.oninput = () => { cf.notes.bondedWeapon1 = w1.value; onPersist?.(); };
        w2.oninput = () => { cf.notes.bondedWeapon2 = w2.value; onPersist?.(); };
        card.appendChild(sec);
      }
    }

    // --- BÁRBARO ---
    if (clsId === 'barbarian') {
      const rageDmg = lv >= 16 ? 4 : lv >= 9 ? 3 : 2;
      const bar = document.createElement('div');
      bar.className = 'cf-slot-section';
      bar.innerHTML =
        '<div class="cf-inline-bar">' +
          '<label class="checkbox-row" style="margin:0;"><input type="checkbox" id="cf-raging-chk" /><strong>Em Fúria (+' + rageDmg + ' dano FOR, resist. físico)</strong></label>' +
        '</div>';
      const chk = bar.querySelector('#cf-raging-chk');
      chk.checked = Boolean(cf.flags.raging);
      chk.onchange = () => {
        cf.flags.raging = chk.checked;
        onPersist?.();
        if (chk.checked) {
          postFeatureToChat(pin, 'Entrou em Fúria!', 'Bônus de +' + rageDmg + ' no dano corpo a corpo (FOR), vantagem em testes/saves de FOR e resistência a dano físico.', getSecret());
        }
      };
      card.appendChild(bar);

      if (subUnlocked && subId === 'berserker') {
        const exh = Math.max(0, Math.min(6, Number(cf.numbers.exhaustion) || 0));
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-res-row">' +
            '<span class="cf-res-name">Exaustão (Frenesi)</span>' +
            '<div class="cf-res-right">' +
              '<button type="button" class="mini-btn" id="cf-exh-dec">' + getUiIcon('minus', 10) + '</button>' +
              '<span class="cf-count-pill">' + exh + '/6</span>' +
              '<button type="button" class="mini-btn" id="cf-exh-inc">' + getUiIcon('plus', 10) + '</button>' +
            '</div>' +
          '</div>';
        sec.querySelector('#cf-exh-dec').onclick = () => { cf.numbers.exhaustion = Math.max(0, exh - 1); onPersist?.(); render(); };
        sec.querySelector('#cf-exh-inc').onclick = () => { cf.numbers.exhaustion = Math.min(6, exh + 1); onPersist?.(); render(); };
        card.appendChild(sec);
      }

      if (subUnlocked && subId === 'totem_warrior') {
        appendSingleChoice({ key: 'totem3', title: 'Espírito Totêmico (Nv 3)', options: TOTEM_ANIMALS[3] });
        if (lv >= 6) appendSingleChoice({ key: 'totem6', title: 'Aspecto da Besta (Nv 6)', options: TOTEM_ANIMALS[6] });
        if (lv >= 14) appendSingleChoice({ key: 'totem14', title: 'Sintonia Totêmica (Nv 14)', options: TOTEM_ANIMALS[14] });
      }
    }

    // --- BRUXO ---
    if (clsId === 'warlock') {
      if (lv >= 3) {
        appendSingleChoice({ key: 'pactBoon', title: 'Dádiva do Pacto (Nv 3)', options: WARLOCK_PACT_BOONS });
      }
      if (lv >= 2) {
        const invSlots = lv >= 18 ? 8 : lv >= 15 ? 7 : lv >= 12 ? 6 : lv >= 9 ? 5 : lv >= 7 ? 4 : lv >= 5 ? 3 : 2;
        const chosenPact = cf.selections.pactBoon?.[0] || '';
        const allowedInvs = WARLOCK_INVOCATIONS.filter((inv) => !inv.pact || !chosenPact || inv.pact === chosenPact);
        appendSlotCatalog({
          key: 'invocations',
          title: 'Invocações Místicas',
          maxSlots: invSlots,
          catalog: allowedInvs
        });
      }
    }

    // --- FEITICEIRO ---
    if (clsId === 'sorcerer') {
      if (subUnlocked && subId === 'draconic') {
        appendSingleChoice({
          key: 'draconicAncestry',
          title: 'Ancestralidade Dracônica (+1 PV/nv • CA 13+DES)',
          options: DRACONIC_ANCESTRIES.map((d) => ({ id: d.id, name: d.name, summary: 'Elemento de afinidade: ' + d.dmg + (lv >= 6 ? ' (+' + Math.max(0, chaMod) + ' no dano de ' + d.dmg + ').' : '.') }))
        });
      }
      if (lv >= 3) {
        const metaSlots = lv >= 17 ? 4 : lv >= 10 ? 3 : 2;
        appendSlotCatalog({
          key: 'metamagic',
          title: 'Metamagia',
          maxSlots: metaSlots,
          catalog: SORCERER_METAMAGIC,
          actionLabel: 'Usar',
          onUseItem: (m) => {
            if (!spendResource('sorcery_points', m.cost || 1)) return;
            postFeatureToChat(pin, 'Metamagia: ' + m.name + ' (' + m.costTxt + ')', m.summary, getSecret());
            showToast(m.name + ' aplicada!');
          }
        });
      }
      if (subUnlocked && subId === 'wild_magic') {
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-inline-bar">' +
            '<button type="button" class="btn btn-primary btn-sm" id="cf-wm-surge">' + getUiIcon('d20', 11) + '<span>Surto Selvagem (1d100)</span></button>' +
            (lv >= 6 ? '<button type="button" class="btn btn-secondary btn-sm" id="cf-wm-bend">' + getUiIcon('d20', 11) + '<span>Dobrar a Sorte (2 pts • 1d4)</span></button>' : '') +
          '</div>';
        sec.querySelector('#cf-wm-surge').onclick = () => {
          rollFormulaToChat({ speaker: pin.name || 'Feiticeiro', color: pin.color || '#a855f7', label: 'Tabela de Surto de Magia Selvagem', formula: '1d100', secret: getSecret() });
        };
        sec.querySelector('#cf-wm-bend')?.addEventListener('click', () => {
          if (!spendResource('sorcery_points', 2)) return;
          rollFormulaToChat({ speaker: pin.name || 'Feiticeiro', color: pin.color || '#a855f7', label: 'Dobrar a Sorte (±1d4)', formula: '1d4', secret: getSecret() });
        });
        card.appendChild(sec);
      }
    }

    // --- MONGE ---
    if (clsId === 'monk') {
      const maDie = lv >= 17 ? '1d10' : lv >= 11 ? '1d8' : lv >= 5 ? '1d6' : '1d4';
      const kiDc = 8 + prof + wisMod;
      const sec = document.createElement('div');
      sec.className = 'cf-slot-section';
      sec.innerHTML =
        '<div class="cf-slot-head"><span>Artes Marciais (' + maDie + ') • CD Ki ' + kiDc + '</span></div>' +
        '<div class="cf-inline-bar">' +
          '<button type="button" class="btn btn-secondary btn-sm" id="cf-ma-roll">' + getUiIcon('d20', 11) + '<span>Dano ' + maDie + '</span></button>' +
          (lv >= 2 ? '<button type="button" class="btn btn-secondary btn-sm" data-ki-act="Rajada de Golpes (2 ataques desarmados com ação bônus)">Rajada (1 Ki)</button>' : '') +
          (lv >= 2 ? '<button type="button" class="btn btn-secondary btn-sm" data-ki-act="Defesa Paciente (Esquivar como ação bônus)">Defesa (1 Ki)</button>' : '') +
          (lv >= 2 ? '<button type="button" class="btn btn-secondary btn-sm" data-ki-act="Passo do Vento (Desengajar/Disparada bônus + salto 2×)">Passo (1 Ki)</button>' : '') +
          (lv >= 5 ? '<button type="button" class="btn btn-primary btn-sm" data-ki-act="Golpe Atordoante (alvo testa CON CD ' + kiDc + ' ou fica Atordoado)">Atordoar (1 Ki)</button>' : '') +
        '</div>';
      sec.querySelector('#cf-ma-roll').onclick = () => {
        const bonus = Math.max(strMod, dexMod);
        rollFormulaToChat({ speaker: pin.name || 'Monge', color: pin.color || '#2563eb', label: 'Artes Marciais', formula: maDie + (bonus ? fmtSigned(bonus) : ''), secret: getSecret() });
      };
      sec.querySelectorAll('[data-ki-act]').forEach((b) => {
        b.onclick = () => {
          if (!spendResource('ki', 1)) return;
          postFeatureToChat(pin, 'Técnica de Ki (1 Ki)', b.dataset.kiAct, getSecret());
        };
      });
      card.appendChild(sec);

      if (subUnlocked && subId === 'four_elements') {
        const discSlots = lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 6 ? 2 : 1;
        appendSlotCatalog({
          key: 'elementalDisciplines',
          title: 'Disciplinas Elementais (+Sintonia Elemental grátis)',
          maxSlots: discSlots,
          catalog: MONK_ELEMENTAL_DISCIPLINES,
          actionLabel: 'Usar Ki',
          onUseItem: (d) => {
            if (!spendResource('ki', d.ki || 1)) return;
            if (d.formula) {
              rollFormulaToChat({ speaker: pin.name || 'Monge', color: pin.color || '#38bdf8', label: d.name + ' (' + d.ki + ' Ki • CD ' + kiDc + ')', formula: d.formula, secret: getSecret() });
            } else {
              postFeatureToChat(pin, d.name + ' (' + d.ki + ' Ki)', d.summary, getSecret());
            }
          }
        });
      }
    }

    // --- LADINO ---
    if (clsId === 'rogue') {
      const saDice = Math.ceil(lv / 2) + 'd6';
      const sec = document.createElement('div');
      sec.className = 'cf-slot-section';
      sec.innerHTML =
        '<div class="cf-res-row">' +
          '<span class="cf-res-name">' + getUiIcon('swords', 12) + ' Ataque Furtivo (' + saDice + ')</span>' +
          '<button type="button" class="btn btn-primary btn-sm" id="cf-sneak-roll">' + getUiIcon('d20', 11) + '<span>Rolar ' + saDice + '</span></button>' +
        '</div>';
      sec.querySelector('#cf-sneak-roll').onclick = () => {
        rollFormulaToChat({ speaker: pin.name || 'Ladino', color: pin.color || '#2563eb', label: 'Ataque Furtivo (' + saDice + ')', formula: saDice, secret: getSecret() });
      };
      card.appendChild(sec);
    }

    // --- CLÉRIGO (Canalizar / Golpe Divino) ---
    if (clsId === 'cleric' && subUnlocked) {
      const divineStrikeTypes = { life: 'Radiante', light: null, nature: 'Frio/Fogo/Elétrico', tempest: 'Trovejante', trickery: 'Veneno', war: 'Arma' };
      const strikeType = divineStrikeTypes[subId];
      if ((strikeType && lv >= 8) || (subId === 'light' && lv >= 2) || (subId === 'life' && lv >= 2)) {
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        const row = document.createElement('div');
        row.className = 'cf-inline-bar';

        if (subId === 'light' && lv >= 2) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-primary btn-sm';
          b.innerHTML = getUiIcon('d20', 11) + '<span>Radiância do Amanhecer (2d10+' + lv + ')</span>';
          b.onclick = () => {
            if (!spendResource('channel_divinity', 1)) return;
            rollFormulaToChat({ speaker: pin.name || 'Clérigo', color: pin.color || '#fde047', label: 'Radiância do Amanhecer (9m • CD ' + (8 + prof + wisMod) + ' CON)', formula: '2d10+' + lv, secret: getSecret() });
          };
          row.appendChild(b);
        }
        if (subId === 'life' && lv >= 2) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-primary btn-sm';
          b.textContent = 'Preservar a Vida (' + (lv * 5) + ' PV)';
          b.onclick = () => {
            if (!spendResource('channel_divinity', 1)) return;
            postFeatureToChat(pin, 'Preservar a Vida', 'Distribui até ' + (lv * 5) + ' PV entre criaturas a 9m (até metade dos PV máx. de cada).', getSecret());
          };
          row.appendChild(b);
        }
        if (strikeType && lv >= 8) {
          const die = lv >= 14 ? '2d8' : '1d8';
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-secondary btn-sm';
          b.innerHTML = getUiIcon('d20', 11) + '<span>Golpe Divino (+' + die + ' ' + strikeType + ')</span>';
          b.onclick = () => {
            rollFormulaToChat({ speaker: pin.name || 'Clérigo', color: pin.color || '#d4a64f', label: 'Golpe Divino (' + strikeType + ')', formula: die, secret: getSecret() });
          };
          row.appendChild(b);
        }
        sec.appendChild(row);
        card.appendChild(sec);
      }
    }

    // --- DRUIDA ---
    if (clsId === 'druid' && subUnlocked && subId === 'land') {
      appendSingleChoice({
        key: 'druidTerrain',
        title: 'Terreno do Círculo da Terra (Magias de Círculo)',
        options: DRUID_LAND_TERRAINS.map((t) => {
          const unlockedSpells = [3, 5, 7, 9]
            .filter((req) => lv >= req)
            .map((req) => 'Nv ' + req + ': ' + t.spells[req])
            .join(' • ');
          return { id: t.id, name: t.name, summary: unlockedSpells || 'Libera magias bônus a partir do Nível 3.' };
        })
      });
    }

    // --- MAGO ---
    if (clsId === 'wizard') {
      if (subUnlocked && subId === 'divination') {
        const maxDice = lv >= 14 ? 3 : 2;
        const dice = Array.isArray(cf.portentDice) ? cf.portentDice : [];
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-slot-head"><span>Dados de Presságio (Adivinhação • ' + maxDice + '× d20)</span>' +
            '<button type="button" class="btn btn-primary btn-sm" id="cf-portent-roll">' + getUiIcon('d20', 11) + '<span>Rolar Dia</span></button>' +
          '</div>' +
          '<div class="cf-portent-row" id="cf-portent-list"></div>';

        sec.querySelector('#cf-portent-roll').onclick = () => {
          const rolled = [];
          for (let i = 0; i < maxDice; i++) {
            rolled.push({ value: 1 + Math.floor(Math.random() * 20), used: false });
          }
          cf.portentDice = rolled;
          onPersist?.();
          render();
          postFeatureToChat(pin, 'Presságio do Dia', 'Dados guardados: ' + rolled.map((d) => d.value).join(', '), getSecret());
        };

        const pList = sec.querySelector('#cf-portent-list');
        if (!dice.length) {
          pList.innerHTML = '<span class="hint-text">Clique em <strong>Rolar Dia</strong> após o Descanso Longo para gerar seus ' + maxDice + ' resultados de d20.</span>';
        } else {
          dice.forEach((d, idx) => {
            const chip = document.createElement('span');
            chip.className = 'cf-portent-die' + (d.used ? ' is-used' : '');
            chip.innerHTML = '<span>d20: ' + d.value + '</span>';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'mini-btn';
            btn.textContent = d.used ? '↺' : 'Usar';
            btn.title = d.used ? 'Restaurar dado' : 'Substituir rolagem por ' + d.value;
            btn.onclick = () => {
              d.used = !d.used;
              if (d.used) {
                postFeatureToChat(pin, 'Presságio Usado!', 'Substituiu uma jogada de d20 pelo valor previsto: ' + d.value, getSecret());
              }
              onPersist?.();
              render();
            };
            chip.appendChild(btn);
            pList.appendChild(chip);
          });
        }
        card.appendChild(sec);
      }

      if (subUnlocked && subId === 'abjuration') {
        const wardMax = Math.max(1, lv * 2 + intMod);
        const wardCur = Math.max(0, Math.min(wardMax, Number(cf.numbers.wardHp ?? wardMax)));
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-res-row">' +
            '<span class="cf-res-name">' + getUiIcon('shield', 12) + ' Égide Arcana (PV)</span>' +
            '<div class="cf-res-right">' +
              '<button type="button" class="mini-btn" id="cf-ward-dec">' + getUiIcon('minus', 10) + '</button>' +
              '<span class="cf-count-pill">' + wardCur + '/' + wardMax + '</span>' +
              '<button type="button" class="mini-btn" id="cf-ward-inc">' + getUiIcon('plus', 10) + '</button>' +
              '<button type="button" class="mini-btn" id="cf-ward-full" title="Recarregar ao máximo">Máx</button>' +
            '</div>' +
          '</div>';
        sec.querySelector('#cf-ward-dec').onclick = () => { cf.numbers.wardHp = Math.max(0, wardCur - 1); onPersist?.(); render(); };
        sec.querySelector('#cf-ward-inc').onclick = () => { cf.numbers.wardHp = Math.min(wardMax, wardCur + 1); onPersist?.(); render(); };
        sec.querySelector('#cf-ward-full').onclick = () => { cf.numbers.wardHp = wardMax; onPersist?.(); render(); };
        card.appendChild(sec);
      }

      if (subUnlocked && subId === 'transmutation' && lv >= 6) {
        appendSingleChoice({ key: 'transmuterStone', title: 'Pedra do Transmutador (Nv 6)', options: TRANSMUTER_STONE_EFFECTS });
      }

      if (lv >= 18) {
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-slot-head"><span>Maestria em Magia (Nv 18 • À vontade)</span></div>' +
          '<div class="field-grid-2">' +
            '<input class="modal-input" id="cf-wm-1" type="text" placeholder="Magia 1º círculo" />' +
            '<input class="modal-input" id="cf-wm-2" type="text" placeholder="Magia 2º círculo" />' +
          '</div>';
        const i1 = sec.querySelector('#cf-wm-1');
        const i2 = sec.querySelector('#cf-wm-2');
        i1.value = cf.notes.mastery1 || '';
        i2.value = cf.notes.mastery2 || '';
        i1.oninput = () => { cf.notes.mastery1 = i1.value; onPersist?.(); };
        i2.oninput = () => { cf.notes.mastery2 = i2.value; onPersist?.(); };
        card.appendChild(sec);
      }
    }

    // --- PALADINO ---
    if (clsId === 'paladin') {
      const lohMax = lv * 5;
      const lohUsed = Math.min(lohMax, Math.max(0, Number(cf.numbers.layOnHandsUsed) || 0));
      const lohRem = lohMax - lohUsed;

      const lohSec = document.createElement('div');
      lohSec.className = 'cf-slot-section';
      lohSec.innerHTML =
        '<div class="cf-res-row">' +
          '<span class="cf-res-name">' + getUiIcon('heart', 12) + ' Cura pelas Mãos (' + lohRem + '/' + lohMax + ' PV)</span>' +
          '<div class="cf-res-right">' +
            '<input type="number" class="modal-input" id="cf-loh-amt" min="1" max="' + Math.max(1, lohRem) + '" value="' + Math.min(5, Math.max(1, lohRem)) + '" style="width:54px;height:24px;padding:2px 5px;" />' +
            '<button type="button" class="btn btn-primary btn-sm" id="cf-loh-use"' + (lohRem <= 0 ? ' disabled' : '') + '>Curar</button>' +
          '</div>' +
        '</div>' +
        (lv >= 6 ? '<span class="hint-text"><strong>Aura de Proteção:</strong> você e aliados a ' + (lv >= 18 ? '9m' : '3m') + ' somam <strong>' + fmtSigned(Math.max(1, chaMod)) + '</strong> em todos os testes de resistência.</span>' : '');
      lohSec.querySelector('#cf-loh-use').onclick = () => {
        const amt = Math.max(1, Math.min(lohRem, Math.floor(Number(lohSec.querySelector('#cf-loh-amt').value) || 1)));
        cf.numbers.layOnHandsUsed = lohUsed + amt;
        onPersist?.();
        render();
        postFeatureToChat(pin, 'Cura pelas Mãos', 'Restaurou +' + amt + ' PV (restam ' + (lohRem - amt) + '/' + lohMax + ' PV na reserva).', getSecret());
      };
      card.appendChild(lohSec);

      if (lv >= 2) {
        appendSlotCatalog({
          key: 'fightingStyle',
          title: 'Estilo de Luta',
          maxSlots: 1,
          catalog: FIGHTING_STYLES.filter((s) => s.classes.includes('paladin'))
        });

        const smiteSec = document.createElement('div');
        smiteSec.className = 'cf-slot-section';
        smiteSec.innerHTML =
          '<div class="cf-res-row">' +
            '<span class="cf-res-name">' + getUiIcon('swords', 12) + ' Destruição Divina (Smite)</span>' +
            '<div class="cf-res-right">' +
              '<select id="cf-smite-slot" class="modal-select" style="width:auto;height:24px;padding:0 6px;font-size:11px;">' +
                '<option value="1">1º (2d8)</option><option value="2">2º (3d8)</option><option value="3">3º (4d8)</option><option value="4">4º+ (5d8)</option>' +
              '</select>' +
              '<label class="checkbox-row" style="margin:0;font-size:10.5px;"><input type="checkbox" id="cf-smite-undead" /><span>+1d8 Morto-Vivo</span></label>' +
              '<button type="button" class="btn btn-primary btn-sm" id="cf-smite-roll">' + getUiIcon('d20', 11) + '<span>Rolar</span></button>' +
            '</div>' +
          '</div>';
        smiteSec.querySelector('#cf-smite-roll').onclick = () => {
          const slot = Number(smiteSec.querySelector('#cf-smite-slot').value) || 1;
          const bonusUndead = smiteSec.querySelector('#cf-smite-undead').checked ? 1 : 0;
          const dice = Math.min(5, slot + 1) + bonusUndead;
          rollFormulaToChat({
            speaker: pin.name || 'Paladino',
            color: pin.color || '#fde047',
            label: 'Destruição Divina (' + slot + 'º círc.' + (bonusUndead ? ' vs Morto-Vivo/Corruptor' : '') + ' • Radiante)',
            formula: dice + 'd8',
            secret: getSecret()
          });
        };
        card.appendChild(smiteSec);
      }
    }

    // --- PATRULHEIRO ---
    if (clsId === 'ranger') {
      const feSlots = lv >= 14 ? 3 : lv >= 6 ? 2 : 1;
      appendSlotCatalog({
        key: 'favoredEnemy',
        title: 'Inimigo Favorito',
        maxSlots: feSlots,
        catalog: RANGER_FAVORED_ENEMIES.map((nm) => ({ id: nm, name: nm, summary: 'Vantagem em Sobrevivência para rastrear e em INT para recordar informações.' }))
      });

      const ftSlots = lv >= 10 ? 3 : lv >= 6 ? 2 : 1;
      appendSlotCatalog({
        key: 'favoredTerrain',
        title: 'Terreno Favorito',
        maxSlots: ftSlots,
        catalog: RANGER_FAVORED_TERRAINS.map((nm) => ({ id: nm, name: nm, summary: 'Proficiência dobrada em testes de INT/SAB ligados ao terreno e viagem sem se perder.' }))
      });

      if (lv >= 2) {
        appendSlotCatalog({
          key: 'fightingStyle',
          title: 'Estilo de Luta',
          maxSlots: 1,
          catalog: FIGHTING_STYLES.filter((s) => s.classes.includes('ranger'))
        });
      }

      if (subUnlocked && subId === 'hunter') {
        appendSingleChoice({
          key: 'hunter3',
          title: 'Presa do Caçador (Nv 3)',
          options: HUNTER_CHOICES[3],
          onRoll: (opt) => {
            rollFormulaToChat({ speaker: pin.name || 'Patrulheiro', color: pin.color || '#10b981', label: opt.name, formula: opt.formula, secret: getSecret() });
          }
        });
        if (lv >= 7) appendSingleChoice({ key: 'hunter7', title: 'Táticas Defensivas (Nv 7)', options: HUNTER_CHOICES[7] });
        if (lv >= 11) appendSingleChoice({ key: 'hunter11', title: 'Ataque Múltiplo (Nv 11)', options: HUNTER_CHOICES[11] });
        if (lv >= 15) appendSingleChoice({ key: 'hunter15', title: 'Defesa Superior (Nv 15)', options: HUNTER_CHOICES[15] });
      }

      if (subUnlocked && subId === 'beast_master') {
        const sec = document.createElement('div');
        sec.className = 'cf-slot-section';
        sec.innerHTML =
          '<div class="cf-slot-head"><span>Companheiro Animal (+' + prof + ' em CA, ataques e dano • PV mín. ' + (lv * 4) + ')</span></div>' +
          '<div class="field-grid-2">' +
            '<input class="modal-input" id="cf-bm-name" type="text" placeholder="Nome / Espécie (ex.: Lobo)" />' +
            '<input class="modal-input" id="cf-bm-stats" type="text" placeholder="PV / CA / Ataque" />' +
          '</div>';
        const nInp = sec.querySelector('#cf-bm-name');
        const sInp = sec.querySelector('#cf-bm-stats');
        nInp.value = cf.notes.beastName || '';
        sInp.value = cf.notes.beastStats || '';
        nInp.oninput = () => { cf.notes.beastName = nInp.value; onPersist?.(); };
        sInp.oninput = () => { cf.notes.beastStats = sInp.value; onPersist?.(); };
        card.appendChild(sec);
      }
    }

        // --- TALENTOS (FEATS) INTEGRADOS AOS NÍVEIS DE AUMENTO DE ATRIBUTO ---
    if (featSlotInfo.total > 0 || chosenFeatIds.length > 0) {
      if (!Array.isArray(cf.selections.feats)) cf.selections.feats = [];
      const validFeats = cf.selections.feats.filter((id) => DND_FEATS.some((f) => f.id === id));
      cf.selections.feats = validFeats;
      const maxFeats = Math.max(featSlotInfo.total, validFeats.length);

      const featSec = document.createElement('div');
      featSec.className = 'cf-slot-section';

      const subParts = [];
      if (featSlotInfo.asiCount > 0) subParts.push('ASI: ' + featSlotInfo.asiCount);
      if (featSlotInfo.variantBonus > 0) subParts.push('Hum. Var. +1');
      if (featSlotInfo.extraBonus > 0) subParts.push('Extra +' + featSlotInfo.extraBonus);

      const fHead = document.createElement('div');
      fHead.className = 'cf-slot-head';
      fHead.innerHTML =
        '<span>Talentos (' + validFeats.length + '/' + maxFeats + ')' + (subParts.length ? ' • ' + subParts.join(', ') : '') + '</span>' +
        '<div class="cf-res-right">' +
          '<button type="button" class="mini-btn" id="cf-feat-extra-btn" title="Adicionar +1 espaço de Talento (bônus do Mestre)">+1</button>' +
          (validFeats.length < maxFeats
            ? '<button type="button" class="mini-btn" id="cf-feat-pick-btn" title="Escolher Talento">' + getUiIcon(openPickerKey === 'feats' ? 'close' : 'plus', 11) + '</button>'
            : '') +
        '</div>';

      fHead.querySelector('#cf-feat-extra-btn').onclick = () => {
        cf.numbers.extraFeatSlots = (Number(cf.numbers.extraFeatSlots) || 0) + 1;
        onPersist?.();
        render();
      };
      fHead.querySelector('#cf-feat-pick-btn')?.addEventListener('click', () => {
        openPickerKey = openPickerKey === 'feats' ? null : 'feats';
        render();
      });
      featSec.appendChild(fHead);

      if (openPickerKey === 'feats' && validFeats.length < maxFeats) {
        const pickerWrap = document.createElement('div');
        pickerWrap.className = 'cf-picker-box';
        pickerWrap.innerHTML =
          '<input type="text" class="modal-input" id="cf-feat-search" placeholder="Buscar talento (ex.: Alerta, Sortudo, Sentinela)..." style="margin-bottom:4px;" />' +
          '<div id="cf-feat-opts" style="display:flex;flex-direction:column;gap:4px;"></div>';

        const optsBox = pickerWrap.querySelector('#cf-feat-opts');
        const renderFeatOpts = (qStr = '') => {
          const normQ = qStr.trim().toLowerCase();
          optsBox.innerHTML = '';
          const avail = DND_FEATS.filter((f) => {
            if (validFeats.includes(f.id)) return false;
            if (!normQ) return true;
            return (f.name + ' ' + (f.req || '') + ' ' + f.summary).toLowerCase().includes(normQ);
          });
          if (!avail.length) {
            optsBox.innerHTML = '<span class="hint-text">Nenhum talento encontrado.</span>';
            return;
          }
          avail.forEach((f) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cf-pick-opt';
            b.innerHTML =
              '<strong>' + escHtml(f.name) + (f.req ? ' (' + escHtml(f.req) + ')' : '') + '</strong>' +
              '<span>' + escHtml(f.summary) + '</span>';
            b.onclick = () => {
              cf.selections.feats.push(f.id);
              if (cf.selections.feats.length >= maxFeats) openPickerKey = null;
              onPersist?.();
              render();
            };
            optsBox.appendChild(b);
          });
        };
        renderFeatOpts('');
        const sInp = pickerWrap.querySelector('#cf-feat-search');
        sInp.oninput = () => renderFeatOpts(sInp.value);
        setTimeout(() => sInp.focus(), 10);
        featSec.appendChild(pickerWrap);
      }

      const fList = document.createElement('div');
      fList.className = 'cf-chosen-list';
      if (!validFeats.length) {
        fList.innerHTML = '<span class="hint-text">Você tem <strong>' + maxFeats + '</strong> espaço(s) de Aumento de Atributo/Talento. Clique em <strong>+</strong> para escolher um Talento (ou distribua +2 nos atributos).</span>';
      } else {
        validFeats.forEach((fid) => {
          const fObj = DND_FEATS.find((f) => f.id === fid);
          if (!fObj) return;
          const row = document.createElement('div');
          row.className = 'cf-chosen-item';
          row.innerHTML =
            '<div class="cf-chosen-main">' +
              '<strong>' + escHtml(fObj.name) + (fObj.req ? ' (' + escHtml(fObj.req) + ')' : '') + '</strong>' +
              '<span>' + escHtml(fObj.summary) + '</span>' +
            '</div>' +
            '<button type="button" class="mini-btn" title="Remover talento">' + getUiIcon('close', 10) + '</button>';
          row.querySelector('button').onclick = () => {
            cf.selections.feats = cf.selections.feats.filter((x) => x !== fid);
            onPersist?.();
            render();
          };
          fList.appendChild(row);
        });
      }
      featSec.appendChild(fList);
      card.appendChild(featSec);
    }

    container.innerHTML = '';
    container.appendChild(card);
  };

  render();
  return { refresh: render };
}
// FIM DO CLASSFEATURES.JS
