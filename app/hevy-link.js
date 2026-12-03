/* Escudo Fit Web: cartão "Conectar Hevy" (plano docs/plans/INTEGRACAO_HEVY.md no repositório do app).
 * Funções puras: formato da chave, mensagens de erro e texto de estado. A chave só vai ao servidor do Escudo Fit
 * (HTTPS), que a guarda criptografada; ela nunca é salva no navegador. */
(function(root){
  'use strict';
  const KEY_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ERRORS={
    HEVY_KEY_INVALID:'Essa chave não parece ser do Hevy. Ela tem o formato xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.',
    HEVY_KEY_REJECTED:'O Hevy não aceitou essa chave. Gere outra em developers.hevy.com e tente de novo.',
    HEVY_PLAN_REQUIRED:'A integração com o Hevy é para quem tem plano pago, vitalício ou teste grátis ativo.',
    HEVY_PRO_REQUIRED:'A integração exige o plano Hevy Pro.',
    HEVY_RATE_LIMITED:'O Hevy pediu para esperar um pouco. Tente de novo em alguns minutos.',
    HEVY_UNREACHABLE:'Não consegui falar com o Hevy agora. Tente de novo em alguns minutos.',
    HEVY_UNAVAILABLE:'O Hevy está indisponível agora. Tente de novo em alguns minutos.',
    HEVY_NOT_CONNECTED:'O Hevy não está conectado.',
    HEVY_VAULT_FAILED:'Não foi possível ler a chave guardada. Desconecte e conecte de novo.',
  };
  const isKey=v=>KEY_RE.test(String(v||'').trim());
  const errorText=code=>ERRORS[code]||'Não foi possível concluir agora. Tente de novo em alguns minutos.';
  function whenText(ms,now=Date.now()){
    if(!ms)return 'ainda não sincronizou';
    const min=Math.max(0,Math.round((now-ms)/60000));
    if(min<1)return 'agora há pouco';
    if(min<60)return 'há '+min+' min';
    const h=Math.round(min/60);
    return h<24?'há '+h+' h':'há '+Math.round(h/24)+' d';
  }
  function statusText(status,now=Date.now()){
    if(status&&status.allowed===false)return 'Disponível para quem tem plano pago, vitalício ou teste grátis ativo.';
    if(!status||!status.connected)return 'Hevy não conectado.';
    const base='Hevy conectado • última sincronização '+whenText(status.lastSyncMs,now)+'.';
    if(status.lastStatus==='KEY_REJECTED')return base+' O Hevy recusou a chave: conecte de novo com uma chave nova.';
    if(status.lastStatus==='RATE_LIMITED')return base+' O Hevy pediu para esperar; tentamos de novo depois.';
    if(status.lastStatus==='ERROR')return base+' Houve um erro na última tentativa.';
    return base;
  }
  // Imported workouts: "hc-…" (Health Connect) and "hevy-…" (Hevy account link).
  const importedSource=id=>{const s=String(id||'');return s.startsWith('hevy-')?'Hevy':s.startsWith('hc-')?'Health Connect':''};
  // Tipo de aparelho, só para escolher o texto de ajuda. Nada é enviado ao servidor.
  function deviceKind(nav){
    const ua=String((nav&&nav.userAgent)||'');
    if(/iPhone|iPad|iPod/i.test(ua))return 'ios';
    if(nav&&nav.platform==='MacIntel'&&Number(nav.maxTouchPoints)>1)return 'ios'; // iPad que se apresenta como Mac
    if(/Android/i.test(ua))return 'android';
    return 'other';
  }
  const HINTS={
    ios:'Conecte o Hevy em Perfil → Hevy para trazer seus treinos.',
    android:'Seus treinos do Hevy entram pelo Health Connect. Se preferir, conecte em Perfil → Hevy.',
  };
  const hintText=kind=>HINTS[kind]||'';
  function applyHint(doc,nav){
    const el=doc&&doc.getElementById&&doc.getElementById('monthlyHevyHint');
    const text=hintText(deviceKind(nav));
    if(el&&text)el.textContent=text; // outros aparelhos mantêm o texto geral do HTML
  }
  if(typeof document!=='undefined'&&typeof navigator!=='undefined'){try{applyHint(document,navigator)}catch{}}
  root.EscudoHevyLink={isKey,errorText,statusText,whenText,importedSource,deviceKind,hintText,applyHint};
})(typeof window!=='undefined'?window:globalThis);
