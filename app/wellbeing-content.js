/* Escudo Fit Web: texts of the wellbeing (symptom) screen. General, educational information only.
 * The tips are ON (owner decision, 08/12) and always carry their attribution: the general sources below, or, when a
 * partner nutritionist reviews them, her signature in `reviewer` (name, CRN, review date). Without a signature or
 * sources the screen shows no tip at all. To switch the tips off set tipsEnabled to false. */
(function(root){
  'use strict';
  const content={
    tipsEnabled:true,
    reviewer:{name:'',crn:'',reviewedAt:''},
    sources:[
      {name:'Cleveland Clinic',url:'https://health.clevelandclinic.org/how-to-manage-glp-1-side-effects'},
      {name:'Mayo Clinic Diet',url:'https://diet.mayoclinic.org/us/blog/managing-common-side-effects-from-weight-loss-drugs/'},
    ],
    disclaimer:'Informações gerais. Não substituem a orientação do seu médico ou nutricionista.',
    alert:'Procure atendimento imediato se houver dor forte e que não passa na parte de cima da barriga (que pode ir para as costas), vômitos intensos, febre, fezes claras, prisão de ventre grave com barriga inchada e dor, dificuldade para beber ou comer, inchaço de rosto, lábios, língua ou garganta, falta de ar, ou piora repentina da visão.',
    alertSource:{text:'Sinais de alerta conforme as bulas do Saxenda, Ozempic, Wegovy e Mounjaro (Bulário Eletrônico da Anvisa).',url:'https://consultas.anvisa.gov.br/#/bulario/'},
    symptoms:[
      {id:'well',emoji:'🙂',label:'Estou bem',tip:'Ótimo! Continue registrando para acompanhar como você se sente ao longo do tempo.',warning:''},
      {id:'heartburn',emoji:'🔥',label:'Azia',tip:'Refeições menores, comer devagar e não deitar logo depois de comer costumam ajudar. Comidas muito gordurosas, ácidas ou picantes podem piorar em algumas pessoas.',warning:'Se a azia for frequente ou intensa, converse com seu médico.'},
      {id:'nausea',emoji:'🤢',label:'Enjoo',tip:'Refeições menores e mais frequentes, sem pular refeições, e comer devagar costumam ajudar. Evite comidas muito gordurosas ou de cheiro forte. Beba água ou chá de gengibre sem açúcar aos poucos, entre as refeições, e fique sentado ou em pé por cerca de 30 minutos depois de comer.',warning:'Se o enjoo for forte, vier com vômitos ou durar vários dias, procure seu médico.'},
      {id:'bloating',emoji:'🎈',label:'Estufamento',tip:'Comer devagar e em porções menores pode ajudar. Se você aumentou a fibra há pouco tempo, faça isso aos poucos.',warning:'Se houver dor forte, converse com seu médico.'},
      {id:'constipation',emoji:'🌿',label:'Constipação',tip:'Beber água ao longo do dia, aumentar a fibra aos poucos e se movimentar, mesmo com uma caminhada curta, costuma ajudar.',warning:'Se durar alguns dias ou houver dor, procure seu médico. Prisão de ventre grave com barriga inchada, dor e vômito pede atendimento imediato.'},
      {id:'fatigue',emoji:'😴',label:'Cansaço',tip:'Pode estar ligado à hidratação ou a comer pouco. Observe a água, as refeições e o sono do dia.',warning:'Se persistir, converse com seu médico ou nutricionista.'},
      {id:'headache',emoji:'🤕',label:'Dor de cabeça',tip:'Pode estar ligada à hidratação ou a mudanças na alimentação. Beba água aos poucos, faça refeições regulares e durma bem.',warning:'Se for forte, frequente ou diferente do habitual, procure atendimento.'},
      {id:'other',emoji:'📝',label:'Outro',tip:'Anote o que você sentiu para conversar com seu médico ou nutricionista na próxima consulta.',warning:''},
    ],
  };
  root.EscudoWellbeingContent=content;
  if(typeof module!=='undefined'&&module.exports)module.exports=content;
})(typeof window!=='undefined'?window:globalThis);
