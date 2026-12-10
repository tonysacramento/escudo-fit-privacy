const MEASUREMENT_LABELS=[['waist','Cintura'],['chest','Tórax'],['hips','Quadril'],['arm','Braço'],['thigh','Coxa'],['abdomen','Abdômen']];
const MOVEMENT_GOAL_MIN=30;
const API='https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38';
const historyContract=window.EscudoHistoryContract;
const backupBridge=window.EscudoBackupBridge;
if(!historyContract||!backupBridge)throw new Error('HISTORY_CONTRACT_NOT_LOADED');
const GOOGLE_CLIENT_ID='835029473980-22hokuuman3rpbiefs54gg1ntnqu6lc7.apps.googleusercontent.com';
const AUTH_KEY='escudofit_web_auth_v1';
const DATA_PREFIX='escudofit_web_user_v2_';
const $=id=>document.getElementById(id);
const defaults={water:0,waterUpdatedAtMs:0,waterGoal:2000,steps:0,stepsDateKey:'',stepsHistory:[],stepsGoal:8000,protein:0,proteinGoal:100,nutritionUpdatedAtMs:0,activities:[],applications:[],weights:[],measurements:{},measurementHistory:[],waterHistory:[],nutritionHistory:[],treatment:null,profile:{name:''},updatedAt:null};
let auth=loadAuth();
// Verified only by the server in this page session. Cached entitlement never
// unlocks the Web on a fresh PWA launch or when verification fails.
let entitlementVerified=false;
let entitlementCheckFlight=null;
let accountUiReady=false;
// Correction / leave-guard state (declared early: the first render can run before the forms below are wired).
let weightEditId='',weightEditOriginal=null,measureEditDate='';
const MEASURE_FIELDS=[['mWaist','waist'],['mChest','chest'],['mHip','hips'],['mArm','arm'],['mThigh','thigh']];
let leaveBypass=false,leaveProceed=null,leaveView='';
let guideDataReady=false;

let lastShieldStatus=null,celebrationBaseline=null;
let state={...defaults,activities:[],applications:[],weights:[],measurements:{},measurementHistory:[],nutritionHistory:[],treatment:null,profile:{name:''}};
let installPrompt=null;
let pwaInstalledThisSession=false;
let installHelpRequested=false;
const historyDraftFields=new Set();
document.addEventListener('input',event=>{if(event.target.matches('input,textarea,select'))historyDraftFields.add(event.target)});
document.addEventListener('change',event=>{if(event.target.matches('input,textarea,select'))historyDraftFields.add(event.target)});
let googleReady=false;
const PROMO_CODE=new URLSearchParams(window.location.search).get('promo')||'';
// Campaign links (?promo=CODE). The server records only these codes on the sign-up row.
const PROMO_CAMPAIGNS=Object.freeze({
  MONISE30:{code:'Monise30',trialDays:30,requiresManualApproval:true},
  'CRF-SP':{code:'CRF-SP',trialDays:14,requiresManualApproval:false},
  PATRIOTA22:{code:'Patriota22',trialDays:14,requiresManualApproval:false},
  ENS:{code:'ENS',trialDays:14,requiresManualApproval:false},
  NUTRON:{code:'Nutron',trialDays:14,requiresManualApproval:false},
});
const ACTIVE_PROMO=PROMO_CAMPAIGNS[PROMO_CODE.trim().toUpperCase()]||null;

function loadAuth(){try{return JSON.parse(localStorage.getItem(AUTH_KEY)||'null')}catch{return null}}
function saveAuth(value){auth=value;if(value)localStorage.setItem(AUTH_KEY,JSON.stringify(value));else localStorage.removeItem(AUTH_KEY)}
// Session kept across tabs (owner report, 01/12: "a sessão fica encerrando"). The server rotates the
// refresh token on every renewal, so a second tab (PWA + browser, or the Instagram browser) holding the
// old token got 401 and the app logged out. Tabs now share the newest token through localStorage.
function storedAuthFor(userId){const v=loadAuth();return v?.user?.id&&v.user.id===userId&&v.refresh_token?v:null}
function adoptNewerStoredAuth(session){
  const stored=storedAuthFor(session?.user?.id);
  if(!stored||stored.refresh_token===session.refresh_token)return false;
  auth=stored;return true;
}
window.addEventListener('storage',event=>{
  if(event.key!==AUTH_KEY||!auth?.user)return;
  const next=loadAuth();
  if(next?.user?.id===auth.user.id&&next.refresh_token)auth={...auth,...next};
});
function dataKey(){return DATA_PREFIX+(auth?.user?.id||'guest')}
function loadState(){try{return {...defaults,...JSON.parse(localStorage.getItem(dataKey())||'{}')}}catch{return {...defaults,activities:[],applications:[],weights:[],measurements:{},measurementHistory:[],nutritionHistory:[],treatment:null,profile:{name:''}}}}
function saveState(){state.updatedAt=new Date().toISOString();localStorage.setItem(dataKey(),JSON.stringify(state))}
function clamp(n,min,max){return Math.min(max,Math.max(min,n))}
function pct(v,g){return g>0?clamp(Math.round((v/g)*100),0,100):0}
function num(v){const n=Number(String(v).replace(',','.'));return Number.isFinite(n)?n:0}
function waterGoalFromWeight(weightKg){const n=Number(weightKg);return Number.isFinite(n)&&n>0?Math.round((n*35)/50)*50:2000}
function fmtDate(iso){return new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(iso))}
function localDayKey(value=new Date()){const d=value instanceof Date?value:new Date(value);const y=d.getFullYear();const m=String(d.getMonth()+1).padStart(2,'0');const day=String(d.getDate()).padStart(2,'0');return y+'-'+m+'-'+day}
/** Render today's scalars only; preserve yesterday in dated history.
 * No API call here and no deletion of any saved record.
 */
function reconcileWebLocalDay(){
  const today=localDayKey();
  const waterTime=Number(state.waterUpdatedAtMs||0);
  const waterDay=waterTime>0?localDayKey(waterTime):'';
  let changed=false;
  if(waterDay&&waterDay!==today){
    const old=Array.isArray(state.waterHistory)?state.waterHistory:[];
    const existing=old.find(item=>item.date===waterDay);
    if(!existing||Number(existing.updatedAtMs||0)<waterTime){
      state.waterHistory=[{date:waterDay,consumedMl:state.water,updatedAtMs:waterTime},
        ...old.filter(item=>item.date!==waterDay)];
    }
    const todayWater=state.waterHistory.find(item=>item.date===today);
    state.water=Number(todayWater?.consumedMl||0);
    state.waterUpdatedAtMs=Number(todayWater?.updatedAtMs||0);
    changed=true;
  }
  if(state.stepsDateKey&&state.stepsDateKey!==today){
    if(Number(state.steps||0)>0){
      const old=Array.isArray(state.stepsHistory)?state.stepsHistory:[];
      state.stepsHistory=[{date:state.stepsDateKey,steps:state.steps},
        ...old.filter(item=>item.date!==state.stepsDateKey)].slice(0,365);
    }
    state.steps=0;
    state.stepsDateKey=today;
    changed=true;
  } else if(!state.stepsDateKey&&Number(state.steps||0)>0){
    // Legacy scalar has no dated ownership: do not attribute it to today.
    state.stepsHistory=[{date:'legacy-undated',steps:state.steps},
      ...(Array.isArray(state.stepsHistory)?state.stepsHistory:[])];
    state.steps=0;
    state.stepsDateKey=today;
    changed=true;
  }
  if(changed)saveState();
}

const activityLabels={WALKING:'Caminhada',STRENGTH:'Musculação',RUNNING:'Corrida',FUNCTIONAL:'Funcional',CYCLING:'Bicicleta',OTHER:'Outro'};
const mealLabels={BREAKFAST:'Café da manhã',LUNCH:'Almoço',DINNER:'Jantar',SNACK:'Lanche'};
const medicationLabels={OZEMPIC:'Ozempic',WEGOVY:'Wegovy',OZIVY:'Ozivy',SEMAVY:'Semavy',OWOZY:'Owozy',SEEMASUN:'Seemasun',ZEMPNEO:'Zempneo',ORSEMA:'Orsema',SEMACLIQUE:'Semaclique',RYBELSUS:'Rybelsus (oral)',SEMAGLUTIDE_GENERIC:'Semaglutida (genérico)',MOUNJARO:'Mounjaro',LIPOLESS:'Lipoless',SAXENDA:'Saxenda',VICTOZA:'Victoza',OLIRE:'Olire',LIRUX:'Lirux',TRULICITY:'Trulicity',OTHER:'Outro medicamento',NONE:'Nenhum'};
const applicationSiteLabels={
  ABDOMEN:'Abdômen',ABDOMEN_LEFT:'Abdômen esquerdo',ABDOMEN_RIGHT:'Abdômen direito',
  THIGH_LEFT:'Coxa esquerda',THIGH_RIGHT:'Coxa direita',ARM_LEFT:'Braço esquerdo',
  ARM_RIGHT:'Braço direito',OTHER:'Outro',UNSPECIFIED:'Local não informado'
};
function toast(msg){const t=$('toast');if(!t)return;t.textContent=msg;t.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),2400)}
function escapeText(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}

function planLabel(mode){
  // Plain plan names for people (owner request, 16/11), never the internal codes.
  return ({FREE:'Free',TRIAL_14D:'Teste grátis',TRIAL_60D:'Teste grátis',VIP_TEMPORARY:'VIP',VIP_LIFETIME:'Vitalício',PREMIUM:'Premium'})[mode]||'Free';
}

// Vitalício é concedido pelo titular (não é compra): sem botão de cancelamento/reembolso. Premium comprado mantém o botão.
function planShowsCancellation(mode){return String(mode||'').toUpperCase()!=='VIP_LIFETIME'}

function webAccessDecision(entitlement,nowMs=Date.now()){
  const mode=String(entitlement?.mode||'FREE').toUpperCase();
  if(entitlement?.isActive===false)return {allowed:false,reason:'EXPIRED'};
  const expires=typeof entitlement?.expiresAt==='string'&&entitlement.expiresAt.trim()
    ? Date.parse(entitlement.expiresAt):null;
  const hasInvalidExpiry=expires!==null&&!Number.isFinite(expires);
  if(mode==='PREMIUM'||mode==='VIP_LIFETIME'){
    return expires===null||(!hasInvalidExpiry&&expires>nowMs)
      ? {allowed:true,reason:'PAID'}:{allowed:false,reason:'EXPIRED'};
  }
  // Trial duration comes from the authenticated server expiry, not a browser
  // clock reset or a promo query string. VIP_TEMPORARY covers admin-granted
  // short-term access such as an approved 30-day promotion.
  if(['TRIAL_14D','TRIAL_30D','VIP_TEMPORARY'].includes(mode)){
    return !hasInvalidExpiry&&expires!==null&&expires>nowMs
      ? {allowed:true,reason:'TRIAL',expiresAt:expires}
      : {allowed:false,reason:'EXPIRED'};
  }
  return {allowed:false,reason:mode==='FREE'?'FREE':'EXPIRED'};
}

function webAccessAllowed(){
  return Boolean(auth?.user&&entitlementVerified&&webAccessDecision(auth.entitlement).allowed);
}

// Android parity: the brand opening stays at least 1.75 s from page start and then
// fades out over the ready screen (app/index.tsx). Never blocks the app underneath.
const BRAND_INTRO_MIN_MS=1750;
// Like the APK: the splash ends after its minimum time even while the app still loads;
// "Preparando seu escudo..." (sessionLoading) covers the rest.
if(typeof window!=='undefined')setTimeout(()=>dismissBrandIntro(),0);
function dismissBrandIntro(){
  const el=$('brandIntro');if(!el||el.dataset.leaving)return;el.dataset.leaving='1';
  const elapsed=typeof performance!=='undefined'?performance.now():BRAND_INTRO_MIN_MS;
  setTimeout(()=>{el.classList.add('leaving');setTimeout(()=>el.remove(),340);},Math.max(0,BRAND_INTRO_MIN_MS-elapsed));
}

// Same formula and rounding as the Android app (src/services/movementMetrics.ts).
function phoneStepsKcal(steps){
  const weight=Number(state.weights?.[0]?.value),height=Number(state.profileHeightCm);
  if(!(steps>0)||!(weight>0))return null;
  const stride=height>0?Math.max(0.45,Math.min(1.10,(height/100)*0.415)):0.70;
  return Math.round((steps*stride/1000)*weight*0.53);
}
function deviceStepsText(today,nowMs=Date.now()){
  const entry=state.deviceSteps;
  if(!entry||entry.date!==today||!Number.isInteger(entry.steps))return '';
  const at=Number(entry.updatedAtMs)>0&&Number(entry.updatedAtMs)<=nowMs+60000
    ? ' • atualizado às '+new Date(entry.updatedAtMs).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'';
  // Calories as the phone shows them: the value it sends (if any), else the same estimate the app makes
  // (movementMetrics.ts) from the steps, the synced weight and the height in the phone's backup.
  const value=Number.isInteger(entry.activityKcal)?entry.activityKcal:phoneStepsKcal(entry.steps);
  const kcal=Number.isInteger(value)?' • ≈ '+value.toLocaleString('pt-BR')+' kcal':'';
  return '👟 '+entry.steps.toLocaleString('pt-BR')+' passos no celular'+kcal+at;
}
function renderDeviceSteps(today){
  const text=deviceStepsText(today);
  for(const id of ['movementDeviceSteps','activityDeviceSteps']){
    const el=$(id);if(!el)continue;
    el.textContent=text;el.classList.toggle('hidden',!text);
  }
}

function showWebAccessGate(reason){
  // A Google account the server has never seen in the access list (no registration, no trial request) is not an
  // "expired" user: it gets the signup path, not the purchase path (checkout is off) nor the re-check button.
  const unregistered=reason==='FREE'&&Boolean(auth?.user)&&auth?.entitlement?.source==='SYSTEM_DEFAULT';
  const trialPending=ACTIVE_PROMO?.requiresManualApproval===true;
  const message=unregistered
    ? 'Esta Conta Google ainda não tem cadastro no Escudo Fit. '+(trialPending
        ?'Solicite seus '+TRIAL_DAYS+' dias grátis: o acesso é liberado após a análise, em até 24 horas.'
        :'Cadastre-se agora para ganhar '+TRIAL_DAYS+' dias grátis: é só aceitar os termos e tocar no botão.')
    : reason==='VERIFY'
    ? 'Não foi possível confirmar seu plano agora. Conecte-se à internet e verifique novamente. Seu histórico permanece preservado.'
    : reason==='FREE'
      ? 'O acesso completo ao Escudo Fit Web é exclusivo para o plano Premium ou período de teste válido. Assine o Premium para continuar. Seu histórico permanece preservado.'
      : 'Seu período de teste ou acesso temporário terminou. Para continuar no Escudo Fit Web, assine o Premium. Seu histórico permanece preservado.';
  setText('webAccessTitle',unregistered?'Você ainda não tem acesso':reason==='VERIFY'?'Verificando seu acesso':reason==='FREE'?'Escudo Fit Web Premium':'Seu período de acesso terminou');
  setText('webAccessMessage',message);
  $('webAccessSignup')?.classList.toggle('hidden',!unregistered);
  for(const id of ['webAccessPlans','webPremiumPurchase','webPurchaseHint','webAccessRetry'])$(id)?.classList.toggle('hidden',unregistered);
  if(unregistered){
    setText('webSignupStatus','');
    const button=$('webSignupStart');
    if(button){button.disabled=false;button.textContent=trialPending?'Solicitar '+TRIAL_DAYS+' dias grátis':'Começar '+TRIAL_DAYS+' dias grátis'}
  }
  $('sessionLoading').classList.add('hidden');dismissBrandIntro();
  $('marketingExperience').classList.add('hidden');
  $('appExperience').classList.add('hidden');
  $('webAccessGate').classList.remove('hidden');
  $('onboardingGate')?.classList.add('hidden');
  document.body.classList.remove('is-app','pwa-login-mode');
  document.documentElement.dataset.entry='restricted';
  accountUiReady=false;
}

function ensureWebAccess(){
  if(webAccessAllowed())return true;
  showWebAccessGate(entitlementVerified?webAccessDecision(auth?.entitlement).reason:'VERIFY');
  return false;
}

function experienceForEntitlement(_mode){
  return 'FULL';
}

function applyExperience(){
  const mode=auth?.entitlement?.mode||'FREE';
  const experience=experienceForEntitlement(mode);
  document.body.dataset.experience='full';
  document.querySelectorAll('[data-full-only]').forEach(el=>{
    el.classList.remove('entitlement-hidden');
  });
  setText('experienceLabel','FULL');
  // Keep the real entitlement visible without using it to choose the Web edition.
  setText('planBadge',planLabel(mode));
  setText('profilePlan',planLabel(mode));
  $('cancellationRequestLink')?.classList.toggle('hidden',!planShowsCancellation(mode));
  renderInstallAction();
  return experience;
}

let loginNotice=''; // A notice that must survive the Google button initialisation (which clears the status line).
function setLoginStatus(message,isError=false){
  const el=$('loginStatus');if(!el)return;
  el.textContent=message||'';
  el.classList.toggle('error',isError);
  el.classList.toggle('hidden',!message);
}

function setTrialStatus(message,isError=false){
  const el=$('trialStatus');if(!el)return;
  el.textContent=message||'';
  el.classList.toggle('error',isError);
  el.classList.toggle('hidden',!message);
}

// Standard free period of a quick sign-up (owner decision, 13/11); campaign coupons keep their own.
const TRIAL_DAYS=ACTIVE_PROMO?.trialDays||7;
function applyPromoLanding(){
  document.querySelectorAll('[data-trial-days]').forEach(el=>{el.textContent=String(TRIAL_DAYS);});
  document.querySelectorAll('[data-trial-start]').forEach(el=>{el.textContent='Começar '+TRIAL_DAYS+' dias grátis';});
  if(!ACTIVE_PROMO)return;
  if($('trialPromoCode'))$('trialPromoCode').value=ACTIVE_PROMO.code;
  if(!ACTIVE_PROMO.requiresManualApproval){
    setText('trialEyebrow','CUPOM '+ACTIVE_PROMO.code+' APLICADO');
    setText('trialIntro','Cupom '+ACTIVE_PROMO.code+' aplicado. Faça um cadastro rápido: os '+ACTIVE_PROMO.trialDays+
      ' dias grátis começam quando você entrar pela primeira vez com a mesma Conta Google.');
    return;
  }
  setText('trialEyebrow','BENEFÍCIO EXCLUSIVO');
  setText('trialTitle','30 dias grátis de Escudo Fit');
  setText('trialIntro','Cadastre-se com nome e e-mail. Sua solicitação será analisada e o acesso será liberado em até 24 horas.');
  const button=$('trialSubmit');
  if(button)button.textContent='Solicitar 30 dias grátis';
}
applyPromoLanding();

async function registerQuickTrial(event){
  event?.preventDefault?.();
  const name=$('trialName')?.value.trim()||'';
  const email=$('trialEmail')?.value.trim().toLowerCase()||'';
  const company=$('trialCompany')?.value||'';
  const enteredPromoCode=$('trialPromoCode')?.value.trim()||'';
  const promoCode=enteredPromoCode||ACTIVE_PROMO?.code||'';
  if(promoCode&&!/^[A-Za-z0-9_-]{3,40}$/.test(promoCode)){
    $('trialPromoCode')?.focus();
    return setTrialStatus('Confira o formato do cupom informado.',true);
  }
  const consentAccepted=$('trialLgpd')?.checked===true;
  const consentVersion='LGPD-2026-10-07-v1';
  if(name.length<2){
    $('trialName')?.focus();
    return setTrialStatus('Informe seu nome.',true);
  }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
    $('trialEmail')?.focus();
    return setTrialStatus('Informe um e-mail válido.',true);
  }
  if(!consentAccepted){
    $('trialLgpd')?.focus();
    return setTrialStatus('Para criar seu acesso, leia e aceite a Política de Privacidade e os Termos de Uso.',true);
  }

  const button=$('trialSubmit');
  if(button){button.disabled=true;button.textContent='Reservando seu acesso…'}
  setTrialStatus('');
  try{
    const res=await fetch(API+'/trial/register',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        name,email,company,consentAccepted,consentVersion,
        ...(promoCode?{promoCode}:{})
      })
    });
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.code||('HTTP_'+res.status));
    sessionStorage.setItem('escudofit_trial_email',email);
    const accessChannel=data.accessChannel||(/@(gmail|googlemail)\.com$/i.test(email)?'GOOGLE_PLAY':'WEB_ONLY');
    const promoPending=data.pendingApproval===true||ACTIVE_PROMO?.requiresManualApproval===true;
    if(promoPending){
      setTrialStatus('Solicitação recebida. Seu benefício de 30 dias grátis está em análise e será liberado em até 24 horas. Você receberá a confirmação após a aprovação.');
      $('trialLoginButton')?.classList.add('hidden');
      $('trialAndroidButton')?.classList.add('hidden');
    }else if(accessChannel==='GOOGLE_PLAY'){
      setTrialStatus('Cadastro concluído. Entre com esta mesma Conta Google para ativar seus '+TRIAL_DAYS+' dias grátis e acessar o Android.');
      $('trialLoginButton')?.classList.remove('hidden');
      $('trialAndroidButton')?.classList.remove('hidden');
    }else{
      setTrialStatus('Cadastro concluído. Para entrar, use uma Conta Google criada com este mesmo e-mail: na tela de login do Google, escolha Criar conta e depois Usar meu endereço de e-mail atual. Seus '+TRIAL_DAYS+' dias grátis começam no primeiro login.');
      $('trialLoginButton')?.classList.remove('hidden');
      $('trialAndroidButton')?.classList.add('hidden');
    }
    if(button)button.classList.add('hidden');
  }catch(error){
    const code=String(error?.message||'TRIAL_REGISTER_FAILED');
    setTrialStatus(
      /Failed to fetch|NetworkError|Load failed/i.test(code)
        ? 'Não foi possível concluir o cadastro agora. Tente novamente em instantes.'
        : 'Não foi possível concluir o cadastro. Revise os dados e tente novamente.',
      true
    );
    if(button){button.disabled=false;button.textContent=ACTIVE_PROMO?.requiresManualApproval?'Solicitar 30 dias grátis':'Começar '+TRIAL_DAYS+' dias grátis'}
  }
}


function isStandalonePwa(){
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}

function showMarketing(){
  const installed=isStandalonePwa();
  document.documentElement.dataset.entry=installed?'installed':'guest';
  document.body.classList.toggle('pwa-login-mode',installed);
  $('sessionLoading').classList.add('hidden');dismissBrandIntro();
  accountUiReady=false;
  $('marketingExperience').classList.remove('hidden');
  $('appExperience').classList.add('hidden');
  $('webAccessGate').classList.add('hidden');
  $('onboardingGate')?.classList.add('hidden');
  document.body.classList.remove('is-app');
  delete document.body.dataset.experience;
  renderInstallAction();
  setTimeout(initGoogle,50);
}

function showApp(){
  if(!ensureWebAccess())return;
  $('webAccessGate').classList.add('hidden');
  document.documentElement.dataset.entry='app';
  document.body.classList.remove('pwa-login-mode');
  state=loadState();
  // A first access (nothing saved on this device) must not flash the empty home before the profile questions:
  // keep "Preparando seu escudo..." until the account history is read (or a safety timeout), then show the
  // onboarding or the home. Returning users with local data open the app straight away.
  const holdForHistory=needsOnboarding()&&navigator.onLine!==false;
  const reveal=()=>{
    $('sessionLoading').classList.add('hidden');dismissBrandIntro();
    $('marketingExperience').classList.add('hidden');
    $('appExperience').classList.remove('hidden');
    document.body.classList.add('is-app');
  };
  if(holdForHistory){
    $('marketingExperience').classList.add('hidden');
    $('appExperience').classList.add('hidden');
    $('sessionLoading').classList.remove('hidden');dismissBrandIntro();
    document.body.classList.add('is-app');
  }else reveal();
  const holdTimer=holdForHistory?setTimeout(reveal,25000):null;
  accountUiReady=true;
  reconcileWebLocalDay();
  renderApp();
  webReminderUI?.refresh();
  activateView('home');
  // One authoritative hydration path prevents a slower duplicate request from
  // overwriting local records that have not synchronized yet.
  void hydrateAccountHistory().finally(()=>{
    if(holdTimer!==null){clearTimeout(holdTimer);reveal()}
    hevyAutoSyncSoon();
  });
  window.scrollTo({top:0,behavior:'instant'});
}

function setShieldFill(id,value){
  const el=$(id);if(!el)return;
  el.style.setProperty('--fill',clamp(value,0,100)+'%');
}

function setText(id,value){
  const el=$(id);if(el)el.textContent=value;
}

// System "back" (Android button/gesture) behaves like the Android app: from an inner screen it returns to the
// home (Escudo); from the home it leaves. One history entry above the home is enough: [home] or [home, screen].
let suppressNextPop=false;
function syncNavigationHistory(target,fromPop){
  if(fromPop||typeof window.history?.pushState!=='function')return;
  try{
    const stateView=window.history.state?.view;
    if(target==='home'){
      if(stateView&&stateView!=='home'){suppressNextPop=true;window.history.back()}
    }else if(stateView==='home'||!stateView){
      window.history.pushState({view:target},'');
    }else{
      window.history.replaceState({view:target},'');
    }
  }catch{ /* history is a convenience, never a requirement */ }
}
try{window.history?.replaceState?.({view:'home'},'')}catch{}
window.addEventListener('popstate',event=>{
  if(suppressNextPop){suppressNextPop=false;return}
  if(!document.body.classList.contains('is-app'))return;
  const target=event.state?.view||'home';
  const current=document.querySelector('.app-view.active')?.dataset.view;
  if(target!==current)activateView(target,{fromPop:true});
});
function activateView(target,{fromPop=false}={}){
  if(!ensureWebAccess())return;
  const currentView=document.querySelector('.app-view.active')?.dataset.view;
  if(currentView&&currentView!==target&&!leaveBypass){
    const pending=pendingEdits(currentView);
    if(pending.length){
      // The browser already consumed the history entry: put it back so the person stays on this screen.
      if(fromPop){try{window.history.pushState({view:currentView},'')}catch{}}
      askLeave(pending,currentView,()=>{leaveBypass=true;try{activateView(target)}finally{leaveBypass=false}});
      return;
    }
  }
  const experience=experienceForEntitlement(auth?.entitlement?.mode||'FREE');
  const requested=document.querySelector('.app-view[data-view="'+target+'"]');
  if(experience==='WELLNESS'&&requested?.hasAttribute('data-full-only'))target='home';
  document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.target===target));
  document.querySelectorAll('.app-view').forEach(v=>v.classList.toggle('active',v.dataset.view===target));
  window.scrollTo({top:0,behavior:'smooth'});
  syncNavigationHistory(target,fromPop);
  if(target==='wellbeing'){try{renderWellbeing()}catch(error){if(!(error instanceof ReferenceError))throw error}}
  try{renderGuide()}catch(error){if(!(error instanceof ReferenceError))throw error}
  if(target==='profile'){try{void hevyLoad()}catch{}}
}

// The first real recorded weight is the journey baseline, never merely the
// first point in a recent-only window. No inferred onboarding weights.
function weightChartSeries(records){
  const days=new Map();
  for(const record of Array.isArray(records)?records:[]){
    const kg=Number(record?.value);
    const time=Date.parse(record?.at||'');
    if(!Number.isFinite(kg)||kg<20||kg>400||!Number.isFinite(time))continue;
    const day=localDayKey(new Date(time));
    const current=days.get(day);
    if(!current||time>current.time)days.set(day,{day,time,kg,id:String(record?.id||'')});
  }
  return [...days.values()].sort((a,b)=>a.time-b.time);
}

// Bars for the most recent records (like the Android chart) plus a dashed trend
// line through the top of each bar. Baseline and total change still use the whole history.
const WEIGHT_CHART_BARS=8;
function renderWeightChart(containerId){
  const root=$(containerId);
  if(!root)return;
  const series=weightChartSeries(state.weights);
  if(!series.length){
    root.innerHTML='<p class="weight-chart-empty">Ainda não há registros de peso para criar o gráfico. Registre seu primeiro peso para começar.</p>';
    return;
  }
  const fmt=value=>value.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:2});
  const short=value=>value.toLocaleString('pt-BR',{maximumFractionDigits:2});
  const displayDay=day=>day.slice(8,10)+'/'+day.slice(5,7);
  const earliest=series[0],latest=series[series.length-1];
  const change=latest.kg-earliest.kg;
  const delta=series.length>1?(change>0?'+':'')+fmt(change)+' kg':'—';
  // Difference between the previous record and the current one (the last step, not the whole journey).
  const previous=series.length>1?series[series.length-2]:null;
  const step=previous?Math.round((latest.kg-previous.kg)*100)/100:0;
  const compare=previous?'<div><small>Desde o último peso</small><strong class="weight-chart-delta'+(step<0?' down':step>0?' up':'')+'">'+(step>0?'+':'')+fmt(step)+' kg</strong><small>vs. '+displayDay(previous.day)+'</small></div>':'';
  const shown=series.slice(-WEIGHT_CHART_BARS);
  const chartWidth=360,left=6,right=354,top=34,bottom=150;
  const low=Math.min(...shown.map(p=>p.kg)),high=Math.max(...shown.map(p=>p.kg));
  // Baseline below the lowest bar keeps differences visible without exaggerating them.
  const base=low-Math.max(1,(high-low)*0.6);
  const slot=(right-left)/shown.length,barWidth=Math.min(34,slot*0.62);
  const pos=n=>Number(n.toFixed(2));
  const bars=shown.map((p,i)=>{
    const cx=left+slot*(i+0.5),y=high===base?top:bottom-(p.kg-base)/(high-base)*(bottom-top);
    return {...p,cx,y,last:i===shown.length-1};
  });
  const rects=bars.map(b=>'<g class="weight-bar'+(b.last?' latest':'')+'"'+(b.id?' data-weight-edit="'+escapeText(b.id)+'" role="button" tabindex="0" aria-label="Corrigir peso de '+displayDay(b.day)+': '+fmt(b.kg)+' kg"':'')+'>'+
    '<rect x="'+pos(b.cx-barWidth/2)+'" y="'+pos(b.y)+'" width="'+pos(barWidth)+'" height="'+pos(bottom-b.y)+'" rx="'+pos(Math.min(9,barWidth/3))+'"/>'+
    '<text x="'+pos(b.cx)+'" y="'+pos(b.y-17)+'" text-anchor="middle" class="weight-bar-value">'+short(b.kg)+'</text>'+
    '<text x="'+pos(b.cx)+'" y="172" text-anchor="middle" class="weight-axis-label">'+displayDay(b.day)+'</text></g>').join('');
  const line=bars.length>1?'<polyline class="weight-chart-line" points="'+bars.map(b=>pos(b.cx)+','+pos(b.y)).join(' ')+'"/>':'';
  const dots=bars.map((b,i)=>'<circle class="weight-chart-point'+(i===0?' first':'')+(b.last?' latest':'')+
    '" cx="'+pos(b.cx)+'" cy="'+pos(b.y)+'" r="'+(b.last?4.5:3.5)+'"><title>'+displayDay(b.day)+': '+fmt(b.kg)+' kg</title></circle>').join('');
  const aria='Evolução do peso de '+fmt(earliest.kg)+' kg em '+displayDay(earliest.day)+
    ' para '+fmt(latest.kg)+' kg em '+displayDay(latest.day)+'. '+series.length+' dias com registros; '+
    'gráfico de barras dos '+shown.length+' mais recentes.';
  root.innerHTML='<div class="weight-chart-summary'+(previous?' with-compare':'')+'">'+
    '<div><small>Início da jornada</small><strong>'+fmt(earliest.kg)+' kg</strong><small>'+displayDay(earliest.day)+'</small></div>'+
    '<div><small>Peso atual registrado</small><strong class="weight-chart-current">'+fmt(latest.kg)+' kg</strong><small>'+displayDay(latest.day)+'</small></div>'+
    '<div><small>Variação total</small><strong class="weight-chart-delta'+(change<0?' down':change>0?' up':'')+'">'+delta+'</strong></div>'+compare+'</div>'+
    '<div class="weight-chart-frame"><svg class="weight-chart-svg" viewBox="0 0 '+chartWidth+' 182" role="img" aria-label="'+aria+'">'+
    rects+line+dots+'</svg></div>'+
    '<p class="weight-chart-caption">Histórico completo • '+series.length+
    (series.length===1?' dia com registro':' dias com registros')+
    (series.length===1?' • Registre outro dia para acompanhar a tendência.':
      ' • Exibindo até os '+WEIGHT_CHART_BARS+' registros mais recentes; início e variação consideram todo o histórico.')+'</p>';
}

const CELEBRATIONS={
  water:['Meta de água batida!','Seu escudo de hidratação está protegido.'],
  movement:['Movimento do dia completo!','Escudo de movimento protegido.'],
  nutrition:['Refeições do dia completas!','Escudo de nutrição protegido.'],
  medication:['Aplicação confirmada!','Escudo de cuidado protegido.'],
  all:['Todos os escudos de hoje protegidos!','Você completou tudo o que o app acompanha hoje.'],
};
function armCelebration(){celebrationBaseline=lastShieldStatus?{...lastShieldStatus}:null}
function celebrationStoreKey(){return 'escudofit_celebrated_v1_'+(auth?.user?.id||'guest')}
function celebratedToday(){
  try{const v=JSON.parse(localStorage.getItem(celebrationStoreKey())||'null');return v&&v.day===localDayKey()&&Array.isArray(v.keys)?v.keys:[]}catch{return[]}
}
function markCelebrated(key){
  try{localStorage.setItem(celebrationStoreKey(),JSON.stringify({day:localDayKey(),keys:[...celebratedToday(),key]}))}catch{}
}
function celebrateNewShield(before,now){
  const key=now.all&&!before.all?'all':['water','movement','nutrition','medication'].find(k=>now[k]&&!before[k]);
  if(!key||celebratedToday().includes(key))return;
  markCelebrated(key);
  if(key==='all')markCelebrated('water'),markCelebrated('movement'),markCelebrated('nutrition'),markCelebrated('medication');
  showCelebration(...CELEBRATIONS[key]);
}
let celebrationTimer=null;
function showCelebration(title,text){
  document.getElementById('celebration')?.remove();
  clearTimeout(celebrationTimer);
  const box=document.createElement('div');
  box.id='celebration';box.className='celebration';box.setAttribute('role','status');box.setAttribute('aria-live','polite');
  const img=document.createElement('img');
  img.src='./mascote-escudo-fit.webp';img.alt='';img.width=72;img.height=73;
  const copy=document.createElement('div');
  const strong=document.createElement('strong');strong.textContent=title;
  const small=document.createElement('span');small.textContent=text;
  copy.append(strong,small);box.append(img,copy);
  const close=()=>{box.classList.add('leaving');setTimeout(()=>box.remove(),240)};
  box.addEventListener('click',close);
  document.body.append(box);
  celebrationTimer=setTimeout(close,4200);
}
function renderApp(){
  historyDraftFields.clear();
  if(!webAccessAllowed()){ensureWebAccess();return;}
  reconcileWebLocalDay();
  const experience=applyExperience();
  const today=localDayKey();
  const todayActivities=(Array.isArray(state.activities)?state.activities:[])
    .filter(item=>(item.date||localDayKey(item.at))===today);
  const todayNutrition=(Array.isArray(state.nutritionHistory)?state.nutritionHistory:[])
    .find(day=>day.date===today);
  const todayMeals=Array.isArray(todayNutrition?.meals)?todayNutrition.meals:[];
  const weight=Number(state.weights?.[0]?.value);
  const hasWeight=Number.isFinite(weight)&&weight>0;
  const waterGoal=hasWeight?waterGoalFromWeight(weight):0;
  const wp=waterGoal?pct(state.water,waterGoal):0;
  const sp=pct(state.steps,state.stepsGoal);
  // Owner rule (26/11): the Movement shield completes with 30 minutes of activity today
  // (one 30-min workout or several shorter ones). Imported workouts (Hevy, Strava…) count.
  const todayMinutes=todayActivities.reduce((sum,item)=>sum+(Number(item.duration)>0?Number(item.duration):0),0);
  const movementPctValue=Math.min(100,Math.round(todayMinutes/MOVEMENT_GOAL_MIN*100));
  const activityProtected=todayMinutes>=MOVEMENT_GOAL_MIN;
  const movementHintText=activityProtected?`Escudo concluído: ${todayMinutes} min de movimento hoje.`
    :todayMinutes>0?`${todayMinutes} de ${MOVEMENT_GOAL_MIN} min hoje. Faltam ${MOVEMENT_GOAL_MIN-todayMinutes} min para concluir o escudo.`
    :todayActivities.length?`Informe a duração da atividade: o escudo conclui com ${MOVEMENT_GOAL_MIN} min.`
    :`Registre ${MOVEMENT_GOAL_MIN} min de atividade para proteger o escudo.`;
  const pp=pct(todayMeals.length,5); // Android shield: 5 meals, not 100 g protein
  const mealProtein=todayMeals.reduce((sum,item)=>sum+Number(item.proteinG||0),0);
  const medicationConfigured=!!(state.treatment?.medication&&state.treatment.medication!=='NONE');
  setText('applicationTreatmentLabel',medicationConfigured
    ? (medicationLabels[state.treatment.medication]||state.treatment.medication)
    : 'Não informado');
  const todayApplications=(Array.isArray(state.applications)?state.applications:[])
    .filter(item=>(item.scheduledDateIso||localDayKey(item.at))===today);
  const applicationConfirmed=todayApplications.length>0;
  const shields=[
    ...(hasWeight?[wp>=100]:[]), activityProtected, todayMeals.length>=5,
    ...(medicationConfigured&&applicationConfirmed?[true]:[]),
  ];
  const evaluableCount=shields.length;
  const protectedCount=shields.filter(Boolean).length;
  const score=evaluableCount?Math.round(100*protectedCount/evaluableCount):0;
  const activeCategories=[state.water>0,todayActivities.length>0,todayMeals.length>0,applicationConfirmed].filter(Boolean).length;

  setText('waterPct',wp+'%');
  setText('waterDetailPct',wp+'%');
  setText('waterMl',state.water+' ml');
  setText('waterDetailMl',state.water+' ml');
  setText('waterGoalLabel',waterGoal?waterGoal+' ml':'Meta indisponível');
  setText('waterDetailGoal',waterGoal?waterGoal+' ml':'Meta indisponível');
  if($('waterBar'))$('waterBar').style.width=wp+'%';
  if($('waterDetailBar'))$('waterDetailBar').style.width=wp+'%';
  setShieldFill('waterShieldBadge',wp);
  setShieldFill('waterDetailBadge',wp);

  const waterRemaining=Math.max(0,waterGoal-state.water);
  setText('waterRemaining',!waterGoal?'Registre seu peso para calcular a meta':wp>=100?'Meta de hoje concluída.':waterRemaining+' ml restantes para a meta de hoje.');
  setText('waterDetailRemaining',!waterGoal?'Registre seu peso para calcular a meta':wp>=100?'Meta de hoje concluída.':waterRemaining+' ml restantes para a meta de hoje.');
  setText('waterStatusPill',!waterGoal?'META INDISPONÍVEL':wp>=100?'ESCUDO PROTEGIDO':'PENDENTE');
  setText('waterDetailStatus',wp>=100?'ESCUDO PROTEGIDO':'META SUGERIDA DO DIA');

  setText('stepsPct',movementPctValue+'%');
  if($('stepsBar'))$('stepsBar').style.width=movementPctValue+'%';
  setShieldFill('movementShieldBadge',movementPctValue);
  setText('movementCount',String(todayActivities.length));
  setText('movementCountLabel',todayActivities.length===1?'atividade registrada hoje':'atividades registradas hoje');
  setText('movementStatusPill',activityProtected?'ESCUDO PROTEGIDO':todayMinutes>0?'EM ANDAMENTO':'PENDENTE');
  setText('movementHint',movementHintText);
  if($('stepsInput'))$('stepsInput').value=state.steps||'';
  setText('activityPct',movementPctValue+'%');
  setShieldFill('activityShieldBadge',movementPctValue);
  setText('activityStatus',activityProtected?'ESCUDO PROTEGIDO':'ESCUDO PENDENTE');
  setText('activityCount',String(todayActivities.length));
  setText('activityCountLabel',todayActivities.length===1?' atividade hoje':' atividades hoje');
  setText('activityHint',movementHintText);
  renderHeroContext(todayActivities,todayMinutes);
  renderMovementWorkouts(todayActivities);
  renderMonthlySummary();
  renderShieldMonthlies();
  renderDeviceSteps(today);
  if($('activityHistory'))$('activityHistory').innerHTML=todayActivities
    .sort((a,b)=>new Date(b.at)-new Date(a.at))
    .map(item=>'<div class="history-row"><span>'+escapeText(activityLine(item))+'</span><strong>'+fmtDate(item.at)+'</strong></div>')
    .join('')||'<small class="muted">Nenhuma atividade registrada hoje.</small>';
  if($('activityHistoryPrevious'))$('activityHistoryPrevious').innerHTML=(Array.isArray(state.activities)?state.activities:[])
    .filter(item=>localDayKey(item.at)!==today)
    .slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,20)
    .map(item=>'<div class="history-row"><span>'+escapeText(activityLine(item))+'</span><strong>'+fmtDate(item.at)+'</strong></div>')
    .join('')||'<small class="muted">Nenhuma atividade anterior sincronizada.</small>';

  if($('applicationHistory'))$('applicationHistory').innerHTML=(Array.isArray(state.applications)?state.applications:[])
    .slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,8)
    .map(item=>'<div class="history-row"><span>'+escapeText(item.site)+'</span><strong>'+fmtDate(item.at)+'</strong></div>')
    .join('')||'<small class="muted">Nenhuma aplicação registrada na Web ainda.</small>';

  setText('proteinPct',pp+'%');
  setText('nutritionCount',todayMeals.length+' de 5');
  setText('nutritionSummary','refeições • Proteína '+mealProtein.toLocaleString('pt-BR')+' g'+(hasWeight?' / '+Math.round(weight*1.4)+' g':''));
  if($('proteinBar'))$('proteinBar').style.width=pp+'%';
  if($('proteinInput'))$('proteinInput').value=mealProtein||'';
  if($('proteinGoalInput'))$('proteinGoalInput').value=hasWeight?Math.round(weight*1.4):(state.proteinGoal||100);
  setShieldFill('nutritionShieldBadge',pp);
  setText('nutritionStatusPill',todayMeals.length>=5?'ESCUDO PROTEGIDO':'PENDENTE');
  setText('nutritionHint',todayMeals.length>=5?'Cinco refeições registradas hoje.':'Faltam '+Math.max(0,5-todayMeals.length)+' refeições para proteger o escudo.');
  setText('nutritionDetailPct',pp+'%');
  setText('nutritionDetailCount',todayMeals.length+' de 5');
  setText('nutritionDetailProtein','Proteína: '+mealProtein.toLocaleString('pt-BR')+' g'+(hasWeight?' / '+Math.round(weight*1.4)+' g • meta sugerida':''));
  setText('nutritionDetailStatus',todayMeals.length>=5?'ESCUDO PROTEGIDO':'ESCUDO PENDENTE');
  if($('nutritionDetailBar'))$('nutritionDetailBar').style.width=pp+'%';
  setShieldFill('nutritionDetailBadge',pp);
  if($('nutritionTodayList'))$('nutritionTodayList').innerHTML=todayMeals
    .slice().sort((a,b)=>new Date(b.at)-new Date(a.at))
    .map(meal=>'<div class="history-row"><span>'+escapeText(mealLabels[meal.mealType]||meal.mealType)+' • '+Number(meal.proteinG).toLocaleString('pt-BR')+' g'+(meal.description?' • '+escapeText(meal.description):'')+'</span><strong>'+fmtDate(meal.at)+'</strong></div>')
    .join('')||'<small class="muted">Nenhuma refeição registrada hoje.</small>';
  if($('nutritionHistoryPrevious'))$('nutritionHistoryPrevious').innerHTML=(Array.isArray(state.nutritionHistory)?state.nutritionHistory:[])
    .filter(day=>day.date!==today).slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,30)
    .map(day=>'<div class="history-day"><strong>'+new Date(day.date+'T12:00:00').toLocaleDateString('pt-BR')+'</strong>'+
      (Array.isArray(day.meals)?day.meals:[]).map(meal=>'<div class="history-row"><span>'+escapeText(mealLabels[meal.mealType]||meal.mealType)+' • '+Number(meal.proteinG).toLocaleString('pt-BR')+' g</span></div>').join('')+'</div>').join('')||
    '<small class="muted">Nenhuma refeição de dias anteriores.</small>';

  try{renderGuide()}catch(error){if(!(error instanceof ReferenceError))throw error}
  const medicationVisible=canInstallFullPwa()||medicationConfigured||state.applications?.length>0;
  // Reminder card on every opening while a dose is unregistered, until it is registered or dismissed for that date.
  {
    const card=$('doseReminderCard');
    if(card){
      const info=medicationVisible?(webReminderUI?.doseReminder?.()||{pending:[]}):{pending:[]};
      card.classList.toggle('hidden',!info.pending.length);
      if(info.pending.length){
        setText('doseReminderText',info.status==='DUE_TODAY'
          ?'Hoje é o dia da sua aplicação. Registre quando aplicar.'
          :info.pending.length===1?'A aplicação prevista para '+brDay(info.pending[0])+' ainda não foi registrada.'
          :info.pending.length+' aplicações previstas ainda não foram registradas.');
      }
    }
  }
  // Trial-ending notice (last 3 days): banner on every opening; "Agora não" hides it for today, except on the last day.
  {
    const card=$('trialEndingCard');
    if(card){
      const notice=webReminderUI?.trialNotice?.();
      card.classList.toggle('hidden',!notice);
      if(notice)setText('trialEndingText',notice.text);
    }
  }
  if($('medicationDashboardCard'))$('medicationDashboardCard').classList.toggle('hidden',!medicationVisible);
  if($('navMedication'))$('navMedication').classList.toggle('hidden',!medicationVisible);
  // Like the Android app: after an application the shield stays protected for the whole cycle ("em dia");
  // it drops only when a dose is due or was missed. The missed-dose prompt keeps asking about forgotten days.
  const cycle=applicationConfirmed?{status:'CONFIRMED_TODAY'}:(webReminderUI?.cycleStatus?.()||{status:'NONE'});
  const onTrack=cycle.status==='ON_TRACK';
  const applicationProtected=applicationConfirmed||onTrack;
  const nextDay=cycle.next?brDay(cycle.next)+' ('+weekdayName(cycle.next)+')':'';
  setText('medicationDashboardPct',applicationProtected?'100%':'0%');
  setText('applicationDetailPct',applicationProtected?'100%':'0%');
  setText('medicationStatusPill',applicationProtected?'ESCUDO PROTEGIDO':cycle.status==='DUE_TODAY'||cycle.status==='OVERDUE'?'ATENÇÃO AO CICLO':'CONSULTAR CICLO');
  setText('medicationLabel',applicationConfirmed?'Aplicação confirmada hoje':onTrack?'Ciclo em dia':cycle.status==='DUE_TODAY'?'Dia de aplicação':cycle.status==='OVERDUE'?'Aplicação pendente':'Ciclo de aplicação');
  setText('applicationDetailLabel',applicationConfirmed?'Aplicação confirmada hoje':onTrack?'Ciclo em dia':cycle.status==='DUE_TODAY'?'Dia de aplicação':cycle.status==='OVERDUE'?'Aplicação pendente':'Consulte seu ciclo');
  setText('medicationHint',applicationConfirmed?'Registro de hoje salvo na Conta Google.':onTrack?(nextDay?'Próxima aplicação prevista: '+nextDay+'.':'Sua última aplicação está dentro do ciclo.'):cycle.status==='DUE_TODAY'?'Hoje é o dia previsto. Registre quando aplicar.':cycle.status==='OVERDUE'?'Há aplicação prevista sem registro. Confira o histórico.':'Consulte o cronograma e o histórico de aplicações.');
  setShieldFill('medicationDashboardBadge',applicationProtected?100:0);
  setShieldFill('applicationShieldBadge',applicationProtected?100:0);

  setText('dailyScore',score+'%');
  setShieldFill('dailyShieldBadge',score);
  if($('dailyBar'))$('dailyBar').style.width=score+'%';
  setText('protectedCount',String(protectedCount));
  setText('evaluableCount',String(evaluableCount));
  // Mascot celebration: only when the user's own action completes a shield, never on a history refresh.
  const shieldNow={water:hasWeight&&wp>=100,movement:activityProtected,nutrition:todayMeals.length>=5,
    medication:medicationConfigured&&applicationConfirmed,all:evaluableCount>=2&&protectedCount===evaluableCount};
  const shieldBefore=celebrationBaseline;celebrationBaseline=null;
  lastShieldStatus=shieldNow;
  if(shieldBefore)celebrateNewShield(shieldBefore,shieldNow);
  setText('dailyStatus',
    activeCategories>=2?'Dia de Cuidado Ativo atingido!':
    activeCategories===1?'Continue: falta ativar mais uma categoria.':
    'Comece com uma ação simples de cuidado.'
  );

  // Up to two decimals, as recorded on Android (98,65 kg); never rounds to one.
  const kgText=value=>Number(value).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:2})+' kg';
  setText('lastWeight',state.weights.length?kgText(state.weights[0].value):'—');
  setText('profileCurrentWeight',state.weights.length?kgText(state.weights[0].value):'não registrado');
  if($('weightHistory'))$('weightHistory').innerHTML=weightChartSeries(state.weights).slice(-12).reverse().map(w=>w.id?'<button type="button" class="history-row editable" data-weight-edit="'+escapeText(w.id)+'" aria-label="Corrigir peso de '+fmtDate(w.time)+'"><span>'+fmtDate(w.time)+'</span><strong>'+kgText(w.kg)+'</strong></button>':'<div class="history-row"><span>'+fmtDate(w.time)+'</span><strong>'+kgText(w.kg)+'</strong></div>').join('')||'<small class="muted">Nenhum peso registrado ainda.</small>';
  renderWeightChart('weightChartFull');
  renderWeightChart('weightChartProfile');
  // Bindings below are created after the first render; skip until they exist.
  try{renderMissedApplication();}catch(error){if(!(error instanceof ReferenceError))throw error;}
  const m=state.measurements||{};
  const latestMeasurement=(Array.isArray(state.measurementHistory)?state.measurementHistory:[])[0];
  // Chest replaced abdomen on screen (owner request, 21/11); abdomen stays last so older records still show.
  const measurementSummary=MEASUREMENT_LABELS
    .filter(([key])=>m[key]!=null&&Number.isFinite(Number(m[key]))&&Number(m[key])>0)
    .map(([key,label])=>label+': '+Number(m[key]).toLocaleString('pt-BR')+' cm');
  setText('profileMeasurementSummary',measurementSummary.length
    ? measurementSummary.join(' • ')+(latestMeasurement?.date?' • Último registro: '+new Date(latestMeasurement.date+'T12:00:00').toLocaleDateString('pt-BR'):'')
    : 'Nenhuma medida encontrada nesta conta. Toque abaixo para registrar ou consultar o histórico.');
  const measureBase=measureBaseline();
  [['mWaist','waist'],['mChest','chest'],['mHip','hips'],['mArm','arm'],['mThigh','thigh']].forEach(([id,k])=>{if($(id))$(id).value=measureBase[k]??''});
  if($('measurementHistoryList')){
    const fields=MEASUREMENT_LABELS;
    $('measurementHistoryList').innerHTML=(state.measurementHistory||[]).slice(0,6).map(entry=>{
      const values=fields.filter(([key])=>entry[key]!=null).map(([key,label])=>label+': '+Number(entry[key]).toLocaleString('pt-BR')+' cm').join(' • ');
      const date=new Date(entry.date+'T12:00:00').toLocaleDateString('pt-BR');
      return '<button type="button" class="history-row measurement-history-row editable" data-measure-edit="'+escapeText(entry.date)+'" aria-label="Corrigir medidas de '+date+'"><span>'+date+'</span><strong>'+values+'</strong></button>';
    }).join('')||'<small class="muted">Nenhuma medida sincronizada ainda.</small>';
  }
  if($('waterHistoryList'))$('waterHistoryList').innerHTML=(Array.isArray(state.waterHistory)?state.waterHistory:[])
    .slice(0,30)
    .map(item=>'<div class="history-row"><span>'+
      new Date(item.date+'T12:00:00').toLocaleDateString('pt-BR')+'</span><strong>'+
      Number(item.consumedMl).toLocaleString('pt-BR')+' ml</strong></div>')
    .join('')||'<small class="muted">Nenhum dia de hidratação recebido desta conta.</small>';

  if($('movementHistoryList'))$('movementHistoryList').innerHTML=(Array.isArray(state.activities)?state.activities:[])
    .slice().sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,12)
    .map(item=>'<div class="history-row"><span>'+escapeText(activityLine(item))+'</span><strong>'+fmtDate(item.at)+'</strong></div>')
    .join('')||'<small class="muted">Nenhum movimento sincronizado ainda.</small>';

  if($('nutritionHistoryList')){
    const nutritionRows=(Array.isArray(state.nutritionHistory)?state.nutritionHistory:[])
      .flatMap(day=>(Array.isArray(day.meals)?day.meals:[]).map(meal=>({...meal,date:day.date})))
      .sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,12);
    $('nutritionHistoryList').innerHTML=nutritionRows
      .map(meal=>'<div class="history-row"><span>'+escapeText(mealLabels[meal.mealType]||meal.mealType)+' • '+Number(meal.proteinG).toLocaleString('pt-BR')+' g'+(meal.description?' • '+escapeText(meal.description):'')+'</span><strong>'+fmtDate(meal.at)+'</strong></div>')
      .join('')||'<small class="muted">Nenhuma refeição sincronizada ainda.</small>';
  }

  if($('treatmentHistoryList')){
    const treatment=state.treatment;
    if(!treatment){
      $('treatmentHistoryList').innerHTML='<small class="muted">Nenhum histórico de tratamento sincronizado ainda.</small>';
    }else{
      const rows=[];
      if(treatment.medication&&treatment.medication!=='NONE'){
        const started=treatment.treatmentStartDateIso
          ?new Date(treatment.treatmentStartDateIso+'T12:00:00').toLocaleDateString('pt-BR')
          :'data não informada';
        rows.push('<div class="history-row"><span>Atual: '+escapeText(medicationLabels[treatment.medication]||treatment.medication)+(treatment.medicationDoseLabel?' • '+escapeText(treatment.medicationDoseLabel):'')+'</span><strong>desde '+started+'</strong></div>');
      }
      for(const item of (Array.isArray(treatment.history)?treatment.history:[]).slice().sort((a,b)=>Number(b.changedAtMs||0)-Number(a.changedAtMs||0)).slice(0,12)){
        const start=item.startDateIso?new Date(item.startDateIso+'T12:00:00').toLocaleDateString('pt-BR'):'—';
        const end=item.endDateIso?new Date(item.endDateIso+'T12:00:00').toLocaleDateString('pt-BR'):'—';
        rows.push('<div class="history-row"><span>'+escapeText(medicationLabels[item.medication]||item.medication)+(item.doseLabel?' • '+escapeText(item.doseLabel):'')+'</span><strong>'+start+' → '+end+'</strong></div>');
      }
      $('treatmentHistoryList').innerHTML=rows.join('')||'<small class="muted">Nenhum período anterior sincronizado.</small>';
    }
  }

  if($('profileName'))$('profileName').value=state.profile?.name||'';
  if($('treatmentMedication'))$('treatmentMedication').value=state.treatment?.medication||'NONE';
  if($('treatmentDose'))$('treatmentDose').value=state.treatment?.medicationDoseLabel||'';
  if($('treatmentStart'))$('treatmentStart').value=state.treatment?.treatmentStartDateIso||'';

  const displayName=state.profile?.name||auth.user.name||auth.user.email.split('@')[0];
  setText('welcomeName',displayName);
  setText('appGreeting','Olá, '+displayName.split(' ')[0]);
  // Home welcome (same as the Android app): profile first name, then Google name, never the e-mail.
  const welcomeFirst=[state.profile?.name,auth.user.name].map(v=>String(v||'').trim().split(/\s+/)[0]).find(v=>v&&/\p{L}/u.test(v));
  setText('welcomeTitle',welcomeFirst?'Olá, '+welcomeFirst.slice(0,24)+'!':'Olá!');
  if($('welcomeAvatar')){
    const pic=/^https:\/\//.test(auth.user.picture||'')?auth.user.picture:'./icon-approved-v43.png';
    if($('welcomeAvatar').getAttribute('src')!==pic)$('welcomeAvatar').src=pic;
    $('welcomeAvatar').classList.toggle('brand',!/^https:/.test(pic));
  }
  setText('profileUserName',auth.user.name||displayName);
  setText('profileEmail',auth.user.email);
  if($('profilePicture'))$('profilePicture').src=auth.user.picture||'./icon-approved-v43.png';
  if($('topProfilePicture'))$('topProfilePicture').src='./icon-approved-v43.png';

  const p=planLabel(auth.entitlement?.mode);
  if(experience==='FULL'){
    setText('planBadge',p);
    setText('profilePlan',p);
  }

}

async function fetchJsonWithDeadline(url,options={}){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),30_000);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    const data=await response.json();
    return {ok:response.ok,status:response.status,json:async()=>data};
  }finally{clearTimeout(timer)}
}
async function apiFetch(path,options={}){
  if(path.startsWith('/history')&&!webAccessAllowed())throw new Error('WEB_ACCESS_RESTRICTED');
  const headers={...(options.headers||{})};
  if(auth?.access_token)headers.Authorization='Bearer '+auth.access_token;
  return fetchJsonWithDeadline(API+path,{...options,headers});
}

function localWeightKey(weight){
  return weight.id||[weight.value,weight.at].join('|');
}

function remoteWeightToLocal(weight){
  const timestampMs=Number(weight?.timestampMs);
  const weightKg=Number(weight?.weightKg);
  if(!weight?.id||!Number.isFinite(timestampMs)||!Number.isFinite(weightKg))return null;
  return {id:String(weight.id),value:weightKg,at:new Date(timestampMs).toISOString()};
}

function remoteMeasurementToLocal(item){return historyContract.asMeasurement(item)}

function remoteApplicationToLocal(item){
  const appliedAtMs=Number(item?.appliedAtMs);
  const rawSite=String(item?.applicationSite||item?.site||'UNSPECIFIED').trim()||'UNSPECIFIED';
  if(!item?.id||!Number.isFinite(appliedAtMs))return null;
  return {
    id:String(item.id),
    site:applicationSiteLabels[rawSite]||rawSite,
    siteCode:rawSite,
    at:new Date(appliedAtMs).toISOString(),
    ...(item?.scheduledDateIso?{scheduledDateIso:String(item.scheduledDateIso)}:{})
  };
}

function remoteMovementToLocal(days){
  if(!Array.isArray(days))return[];
  return days.flatMap(day=>{
    const date=String(day?.date||'');
    const records=Array.isArray(day?.records)?day.records:[];
    return records.flatMap(record=>{
      const timestampMs=Number(record?.timestampMs);
      const type=String(record?.activityType||'');
      if(!record?.id||!type||!Number.isFinite(timestampMs))return[];
      return [{
        id:String(record.id),
        type,
        duration:record?.durationMinutes==null?null:Number(record.durationMinutes),
        at:new Date(timestampMs).toISOString(),
        date,
        dayUpdatedAtMs:Number(day?.updatedAtMs||0)
      }];
    });
  });
}

function remoteNutritionToLocal(days){
  if(!Array.isArray(days))return[];
  return days.flatMap(day=>{
    const date=String(day?.date||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return[];
    const meals=Array.isArray(day?.meals)?day.meals:[];
    return [{
      date,
      updatedAtMs:Number(day?.updatedAtMs||0),
      deletedIds:Array.isArray(day?.deletedIds)?day.deletedIds:[],
      meals:meals.flatMap(meal=>{
        const timestampMs=Number(meal?.timestampMs);
        const proteinG=Number(meal?.proteinG);
        if(!meal?.id||!Number.isFinite(timestampMs)||!Number.isFinite(proteinG))return[];
        return [{
          id:String(meal.id),
          mealType:String(meal.mealType||'SNACK'),
          proteinG,
          at:new Date(timestampMs).toISOString(),
          description:typeof meal?.description==='string'?meal.description:''
        }];
      })
    }];
  });
}

function normalizeRemoteTreatment(raw){
  if(!raw||typeof raw!=='object')return null;
  const updatedAtMs=Number(raw.updatedAtMs||0);
  if(!Number.isFinite(updatedAtMs)||updatedAtMs<=0)return null;
  return {
    medication:String(raw.medication||'NONE'),
    medicationDoseLabel:String(raw.medicationDoseLabel||''),
    treatmentStartDateIso:String(raw.treatmentStartDateIso||''),
    updatedAtMs,
    history:Array.isArray(raw.history)?raw.history:[]
  };
}

async function authenticatedFetch(path,options={}){
  const owner=auth?.user?.id;
  let res=await apiFetch(path,options);
  if(auth?.user?.id!==owner)throw new Error('HISTORY_SESSION_CHANGED');
  if(res.status===401&&await refreshSession()){
    if(auth?.user?.id!==owner)throw new Error('HISTORY_SESSION_CHANGED');
    res=await apiFetch(path,options);
  }
  if(auth?.user?.id!==owner)throw new Error('HISTORY_SESSION_CHANGED');
  return res;
}

// Account-scoped outbox: Web edits survive offline periods and are retried
// in their original order before remote hydration. Never flush another user.
const HISTORY_OUTBOX_PREFIX='escudofit_history_outbox_v1_';
let historyPatchChain=Promise.resolve();
function historyOutboxKey(){return HISTORY_OUTBOX_PREFIX+String(auth?.user?.id||'guest')}
function loadHistoryOutbox(){
  try{const result=JSON.parse(localStorage.getItem(historyOutboxKey())||'[]');return Array.isArray(result)?result:[]}
  catch{return[]}
}
function storeHistoryOutbox(entries){localStorage.setItem(historyOutboxKey(),JSON.stringify(entries))}
let historyFlushFlight=null;
function flushPendingHistory(){
  const owner=auth?.user?.id;
  if(historyFlushFlight?.owner===owner)return historyFlushFlight.task;
  const task=flushPendingHistoryOnce();
  historyFlushFlight={owner,task};
  void task.finally(()=>{if(historyFlushFlight?.task===task)historyFlushFlight=null});
  return task;
}
// Water edits only matter by their last value per day, so several pending water-only entries are sent
// as one (the last position, newest value per date). Done synchronously so nothing can interleave.
function coalesceWaterOutbox(){
  const entries=loadHistoryOutbox();
  const isWaterOnly=entry=>{
    const keys=Object.keys(entry?.payload||{});
    return keys.length===1&&keys[0]==='water'&&Array.isArray(entry.payload.water);
  };
  const waterEntries=entries.filter(isWaterOnly);
  if(waterEntries.length<2)return;
  const latest=new Map();
  for(const entry of waterEntries){
    for(const record of entry.payload.water){
      if(!record?.date)continue;
      const current=latest.get(record.date);
      if(!current||Number(record.updatedAtMs||0)>=Number(current.updatedAtMs||0))latest.set(record.date,record);
    }
  }
  const lastId=waterEntries[waterEntries.length-1].id;
  storeHistoryOutbox(entries
    .filter(entry=>!isWaterOnly(entry)||entry.id===lastId)
    .map(entry=>entry.id===lastId?{...entry,payload:{water:[...latest.values()]}}:entry));
}
async function flushPendingHistoryOnce(){
  if(!webAccessAllowed()||!auth?.access_token||!auth?.user)return false;
  const owner=auth.user.id;
  coalesceWaterOutbox();
  const entries=loadHistoryOutbox();
  const blocked=new Set();
  for(const entry of entries){
    const categories=Object.keys(entry.payload||{});
    if(categories.some(category=>blocked.has(category)))continue;
    if(auth?.user?.id!==owner||!webAccessAllowed())return false;
    try{
      let payload=entry.payload;
      let expectedNutritionIds=null;
      const nutritionPatches=Array.isArray(payload?.nutrition)?payload.nutrition:null;
      if(nutritionPatches?.length){
        // A Web tab can remain open while Android logs two more meals.
        // Fetch and merge by meal ID immediately before sending any dated
        // nutrition update; a stale local day must not replace remote meals.
        const latest=await authenticatedFetch('/history');
        if(!latest.ok||auth?.user?.id!==owner)throw new Error('HISTORY_SYNC_PENDING');
        const history=await latest.json();
        if(!Array.isArray(history?.nutrition))throw new Error('HISTORY_SYNC_PENDING');
        const combined=historyContract.mergeNutritionDays(nutritionPatches,history.nutrition);
        const affected=new Set(nutritionPatches.map(day=>day.date));
        const rebased=combined.filter(day=>affected.has(day.date))
          .map(day=>historyContract.nutritionPatch(day));
        expectedNutritionIds=new Set(rebased.flatMap(day=>day.meals.map(meal=>meal.id)));
        payload={...payload,nutrition:rebased};
      }
      if(auth?.user?.id!==owner||!webAccessAllowed())throw new Error('HISTORY_SYNC_PENDING');
      const res=await authenticatedFetch('/history/sync',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      });
      if(!res.ok||auth?.user?.id!==owner)throw new Error('HISTORY_SYNC_PENDING');
      if(expectedNutritionIds){
        // POST 200 alone cannot prove the database retained concurrent edits.
        const verified=await authenticatedFetch('/history');
        if(!verified.ok||auth?.user?.id!==owner)throw new Error('HISTORY_SYNC_PENDING');
        const history=await verified.json();
        const observed=new Set((Array.isArray(history?.nutrition)?history.nutrition:[])
          .flatMap(day=>Array.isArray(day?.meals)?day.meals:[])
          .map(meal=>String(meal.id||'')));
        if([...expectedNutritionIds].some(id=>!observed.has(id)))throw new Error('HISTORY_SYNC_PENDING');
      }
      if(auth?.user?.id!==owner||!webAccessAllowed())throw new Error('HISTORY_SYNC_PENDING');
      const remaining=loadHistoryOutbox().filter(item=>item.id!==entry.id);
      storeHistoryOutbox(remaining);
      if(expectedNutritionIds&&!remaining.some(item=>item.payload?.nutrition?.length)){
        setText('nutritionSaved','Refeição sincronizada com a Conta Google.');
      }
    }catch{
      if(auth?.user?.id!==owner||!webAccessAllowed())return false;
      for(const category of categories)blocked.add(category);
    }
  }
  return loadHistoryOutbox().length===0;
}

async function syncHistoryPatch(payload){
  if(!webAccessAllowed())return false;
  const owner=auth.user.id;
  // Persist before awaiting any network task; closing the page must not lose edits.
  const entries=loadHistoryOutbox();
  if(entries.length>=200){
    setText('historySyncStatus','Fila de histórico cheia. Não apague os dados locais; conecte-se para sincronizar.');
    return false;
  }
  const id=crypto.randomUUID?crypto.randomUUID():'history-'+Date.now()+'-'+entries.length;
  entries.push({id,payload,createdAtMs:Date.now()});
  storeHistoryOutbox(entries);
  const pending=historyPatchChain.then(async()=>{
    if(auth?.user?.id!==owner||!webAccessAllowed())return false;
    await flushPendingHistory();
    return auth?.user?.id===owner&&!loadHistoryOutbox().some(item=>item.id===id);
  }).catch(()=>false);
  historyPatchChain=pending.then(()=>undefined);
  return pending;
}

// One account-history request at a time, including focus, timer and manual refresh.
let accountHistoryFlight=null;
function hydrateAccountHistory(options={}){
  if(accountHistoryFlight?.accountId===auth?.user?.id)return accountHistoryFlight.task;
  const task=hydrateAccountHistoryOnce(options);
  accountHistoryFlight={accountId:auth?.user?.id,task};
  void task.then(loaded=>maybeShowOnboarding(loaded===true),()=>{});
  void task.finally(()=>{if(accountHistoryFlight?.task===task)accountHistoryFlight=null;});
  return task;
}

// Preserve unfinished form edits when remote records refresh the dashboard.
function renderHistoryUpdate(silent){
  const drafts=silent?Array.from(historyDraftFields)
    .map(element=>({element,value:element.value,checked:element.checked})):[];
  renderApp();
  for(const {element,value,checked} of drafts){
    if(!element.isConnected)continue;
    historyDraftFields.add(element);
    element.value=value;
    if(typeof checked==='boolean')element.checked=checked;
  }
}

async function hydrateAccountHistoryOnce({silent=false}={}){
  if(!webAccessAllowed())return false;
  const accountId=auth.user.id;
  if(!silent)setText('historySyncStatus','Consultando histórico da API e backup da sua Conta Google…');
  try{
    await historyPatchChain;
    if(auth?.user?.id!==accountId)return false;
    const flushed=await flushPendingHistory();
    // Legacy Android builds may have uploaded only /history/backup.
    // Do not interpret an empty /history response as proof of empty account history.
    const [structured,backupRes]=await Promise.all([authenticatedFetch('/history'),authenticatedFetch('/history/backup')]);
    const primary=structured.ok?await structured.json():null;
    const backupResponse=backupRes.ok?await backupRes.json():null;
    if(auth?.user?.id!==accountId||!webAccessAllowed())return false;
    const backup=backupBridge.unpackBackup(backupResponse);
    if(Number.isFinite(backup.data?.profileHeightCm))state.profileHeightCm=backup.data.profileHeightCm;
    if(!primary&&!backupResponse){
      setText('historySyncStatus',
        'Falha na consulta do servidor. Histórico HTTP '+structured.status+
        '; backup HTTP '+backupRes.status+'. Seus registros locais foram preservados.');
      return false;
    }
    const data=backupBridge.mergeHistorySources(primary,backup.data);
    const counts=historyContract.countHistory(data);
    const primaryCounts=historyContract.countHistory(primary);
    const backupCounts=historyContract.countHistory(backup.data);
    const nutritionSourceDetails=counts.nutrition===0
      ? ' Nutrição ausente na conta: API '+primaryCounts.nutrition+
        ', backup '+backupCounts.nutrition+
        '. Refeições existentes somente no celular precisam ser enviadas pelo Android.'
      : ' Nutrição recebida: API '+primaryCounts.nutrition+
        ', backup '+backupCounts.nutrition+'.';
    const sources='API '+structured.status+' • Backup '+backupRes.status+
      (backupResponse?' (revisão '+backup.revision+', '+backup.totalEntries+
        ' conjuntos armazenados; '+backup.validEntries+' de histórico interpretados pela Web'+
        (backup.scheduleEntries?', '+backup.scheduleEntries+' configuração de lembretes preservada':'')+')':'');


    const remoteWeights=(Array.isArray(data?.weights)?data.weights:[])
      .map(remoteWeightToLocal).filter(Boolean);
    const mergedWeights=[];
    const seenWeights=new Set();
    for(const weight of [...remoteWeights,...(Array.isArray(state.weights)?state.weights:[])]){
      const key=localWeightKey(weight);
      if(!key||seenWeights.has(key))continue;
      seenWeights.add(key);
      mergedWeights.push(weight);
    }
    mergedWeights.sort((a,b)=>new Date(b.at).getTime()-new Date(a.at).getTime());
    state.weights=mergedWeights.slice(0,200);
    if(state.weights.length)state.waterGoal=waterGoalFromWeight(state.weights[0].value);

    const remoteMeasurements=(Array.isArray(data?.measurements)?data.measurements:[])
      .map(remoteMeasurementToLocal).filter(Boolean);
    const localMeasurements=Array.isArray(state.measurementHistory)?state.measurementHistory:[];
    const mergedMeasurements=[];
    const seenMeasurementDates=new Set();
    // Local wins for the same date so an offline edit is never discarded by
    // login hydration before it has a chance to synchronize.
    for(const entry of [...localMeasurements,...remoteMeasurements]){
      const date=String(entry?.date||'');
      if(!date||seenMeasurementDates.has(date))continue;
      seenMeasurementDates.add(date);
      mergedMeasurements.push(entry);
    }
    mergedMeasurements.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    state.measurementHistory=mergedMeasurements.slice(0,200);
    if(state.measurementHistory.length){
      const latest=state.measurementHistory[0];
      state.measurements={
        waist:latest.waist,abdomen:latest.abdomen,hips:latest.hips,chest:latest.chest,
        arm:latest.arm,thigh:latest.thigh,savedAt:latest.date,
      };
    }

    const remoteApplications=(Array.isArray(data?.applications)?data.applications:[])
      .map(remoteApplicationToLocal).filter(Boolean);
    const mergedApplications=[];
    const seenApplicationIds=new Set();
    // Local first: preserve an offline/local correction for the same record id.
    for(const entry of [...(Array.isArray(state.applications)?state.applications:[]),...remoteApplications]){
      const id=String(entry?.id||'');
      if(!id||seenApplicationIds.has(id))continue;
      seenApplicationIds.add(id);
      mergedApplications.push(entry);
    }
    mergedApplications.sort((a,b)=>new Date(b.at).getTime()-new Date(a.at).getTime());
    state.applications=mergedApplications.slice(0,200);

    const remoteMovementDays=Array.isArray(data?.movement)?data.movement:[];
    const remoteActivities=remoteMovementToLocal(remoteMovementDays);
    const remoteByDay=new Map();
    for(const entry of remoteActivities){
      const day=entry.date||localDayKey(entry.at);
      if(!remoteByDay.has(day))remoteByDay.set(day,[]);
      remoteByDay.get(day).push(entry);
    }
    let mergedActivities=Array.isArray(state.activities)?[...state.activities]:[];
    for(const day of remoteMovementDays){
      const date=String(day?.date||'');
      if(!historyContract.validDate(date))continue;
      const remoteAt=Number(day.updatedAtMs||0);
      const localDay=mergedActivities.filter(entry=>(entry.date||localDayKey(entry.at))===date);
      const localAt=Math.max(0,...localDay.map(entry=>Number(entry.dayUpdatedAtMs||new Date(entry.at).getTime())));
      if(remoteAt>=localAt){
        // A newer day snapshot also carries explicit removals.
        mergedActivities=mergedActivities.filter(entry=>(entry.date||localDayKey(entry.at))!==date)
          .concat(remoteByDay.get(date)||[]);
      }
    }
    // Explicit Android deletions win over a stale local Web cache.
    const deletedMovementIds=new Set(remoteMovementDays.flatMap(day=>
      Array.isArray(day?.deletedIds)?day.deletedIds:[]));
    state.activities=mergedActivities.filter(entry=>!deletedMovementIds.has(entry.id))
      .sort((a,b)=>new Date(b.at)-new Date(a.at)).slice(0,500);

    const remoteNutrition=remoteNutritionToLocal(data?.nutrition);
    state.nutritionHistory=historyContract.mergeNutritionDays(state.nutritionHistory,remoteNutrition);

    const today=localDayKey();
    const todayNutrition=state.nutritionHistory.find(day=>day.date===today);
    const todayNutritionUpdatedAtMs=Number(todayNutrition?.updatedAtMs||0);
    if(todayNutrition&&todayNutritionUpdatedAtMs>=Number(state.nutritionUpdatedAtMs||0)){
      state.protein=(todayNutrition.meals||[]).reduce((sum,meal)=>sum+Number(meal.proteinG||0),0);
      state.nutritionUpdatedAtMs=todayNutritionUpdatedAtMs;
    }

    const remoteTreatment=normalizeRemoteTreatment(data?.treatment);
    if(remoteTreatment&&remoteTreatment.updatedAtMs>=Number(state.treatment?.updatedAtMs||0)){
      state.treatment=remoteTreatment;
    }

    // Day step total sent by the Android app (Health Connect); shown read-only, today only.
    const remoteSteps=(Array.isArray(primary?.steps)?primary.steps:[])
      .find(item=>item?.date===today&&Number.isInteger(item?.steps)&&item.steps>=0&&item.steps<=200000);
    if(remoteSteps&&Number(remoteSteps.updatedAtMs||0)>=Number(state.deviceSteps?.updatedAtMs||0)){
      const km=Number(remoteSteps.distanceKm),kcal=Number(remoteSteps.activityKcal);
      state.deviceSteps={date:today,steps:remoteSteps.steps,updatedAtMs:Number(remoteSteps.updatedAtMs)||0,
        ...(Number.isFinite(km)&&km>=0&&km<=200?{distanceKm:km}:{}),...(Number.isInteger(kcal)&&kcal>=0&&kcal<=20000?{activityKcal:kcal}:{})};
    }

    const waterDays=(Array.isArray(data?.water)?data.water:[])
      .filter(item=>historyContract.validDate(item?.date)&&Number.isFinite(Number(item?.consumedMl)))
      .sort((a,b)=>b.date.localeCompare(a.date));
    const priorDays=Array.isArray(state.waterHistory)?state.waterHistory:[];
    const latestWaterDays=new Map(priorDays.map(item=>[item.date,item]));
    for(const item of waterDays){
      const previous=latestWaterDays.get(item.date);
      if(!previous||Number(item.updatedAtMs||0)>=Number(previous.updatedAtMs||0)){
        latestWaterDays.set(item.date,item);
      }
    }
    state.waterHistory=[...latestWaterDays.values()].sort((a,b)=>b.date.localeCompare(a.date));
    const remoteWater=waterDays.find(entry=>entry?.date===today);
    const localWaterUpdatedAtMs=Number(state.waterUpdatedAtMs||0);
    const remoteWaterUpdatedAtMs=Number(remoteWater?.updatedAtMs||0);
    if(remoteWater&&remoteWaterUpdatedAtMs>=localWaterUpdatedAtMs){
      state.water=clamp(Number(remoteWater.consumedMl)||0,0,10000);
      state.waterUpdatedAtMs=remoteWaterUpdatedAtMs;
    }else if(localWaterUpdatedAtMs>remoteWaterUpdatedAtMs&&localDayKey(localWaterUpdatedAtMs)===today){
      // Never re-send yesterday's water as today's new hydration.
      void syncHistoryPatch({
        water:[{date:today,consumedMl:state.water,updatedAtMs:localWaterUpdatedAtMs}],
      });
    }

    if(!webAccessAllowed()||auth?.user?.id!==accountId)return false;
    saveState();
    renderHistoryUpdate(silent);
    const total=Object.values(counts).reduce((sum,value)=>sum+value,0);
    setText('historySyncStatus',
      (total?'Histórico carregado':'Nenhum histórico remoto encontrado')+
      ': '+counts.weights+' pesos, '+counts.measurements+' medidas, '+
      counts.applications+' aplicações, '+counts.movement+' movimentos, '+
      counts.nutrition+' refeições, '+counts.treatment+' tratamento(s), '+
      counts.water+' dias de água. '+sources+'. Pendências deste navegador: '+
      loadHistoryOutbox().length+'.'+nutritionSourceDetails+(flushed?'':'. Algumas alterações da Web seguem pendentes.')+
      (total?'':'. Se os registros estiverem apenas no celular, será necessário enviá-los a esta mesma conta.'));

    return true;
  }catch{
    setText('historySyncStatus','Não foi possível consultar o histórico agora; os dados locais foram preservados.');
    return false;
  }
}

async function loadAccountHistory(){
  if(!webAccessAllowed()||!auth?.access_token)return false;
  try{
    let res=await apiFetch('/history');
    if(res.status===401&&await refreshSession())res=await apiFetch('/history');
    if(!res.ok)return false;
    const data=await res.json();
    const weights=Array.isArray(data?.weights)?data.weights:[];
    const measurements=Array.isArray(data?.measurements)?data.measurements:[];
    const applications=Array.isArray(data?.applications)?data.applications:[];

    state.weights=weights
      .filter(item=>Number.isFinite(Number(item?.weightKg))&&Number.isFinite(Number(item?.timestampMs)))
      .map(item=>({
        id:String(item.id||''),
        value:Number(item.weightKg),
        at:new Date(Number(item.timestampMs)).toISOString(),
        origin:item.origin||'PROFILE'
      }))
      .sort((a,b)=>new Date(b.at)-new Date(a.at));
    if(state.weights.length)state.waterGoal=waterGoalFromWeight(state.weights[0].value);

    state.measurementHistory=measurements.map(remoteMeasurementToLocal).filter(Boolean)
      .sort((a,b)=>String(b.date).localeCompare(String(a.date)));

    state.applications=applications
      .map(remoteApplicationToLocal)
      .filter(Boolean)
      .sort((a,b)=>new Date(b.at)-new Date(a.at))
      .slice(0,200);

    state.activities=remoteMovementToLocal(data?.movement)
      .sort((a,b)=>new Date(b.at)-new Date(a.at))
      .slice(0,500);

    state.nutritionHistory=remoteNutritionToLocal(data?.nutrition)
      .sort((a,b)=>String(b.date).localeCompare(String(a.date)))
      .slice(0,365);
    const todayNutrition=state.nutritionHistory.find(day=>day.date===localDayKey());
    if(todayNutrition){
      state.protein=(todayNutrition.meals||[]).reduce((sum,meal)=>sum+Number(meal.proteinG||0),0);
      state.nutritionUpdatedAtMs=Number(todayNutrition.updatedAtMs||0);
    }

    state.treatment=normalizeRemoteTreatment(data?.treatment);

    const latest=state.measurementHistory[0];
    if(latest){
      state.measurements={
        waist:latest.waist??null,
        abdomen:latest.abdomen??null,
        hips:latest.hips??null,
        arm:latest.arm??null,
        thigh:latest.thigh??null,
        chest:latest.chest??null,
        savedAt:latest.date+'T12:00:00'
      };
    }
    saveState();
    return true;
  }catch{return false}
}

async function syncAccountHistory(payload){
  if(!webAccessAllowed()||!auth?.access_token)return false;
  try{
    let res=await apiFetch('/history/sync',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    });
    if(res.status===401&&await refreshSession()){
      res=await apiFetch('/history/sync',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      });
    }
    return res.ok;
  }catch{return false}
}

let refreshFlight=null;
let sessionRejected=false;
function refreshSession(){
  const session=auth;
  if(!session?.refresh_token)return Promise.resolve(false);
  if(refreshFlight?.session===session)return refreshFlight.promise;
  const renew=async()=>{
    // Another tab may already have renewed: use its token instead of sending the old one.
    if(adoptNewerStoredAuth(session)){sessionRejected=false;return true}
    try{
      const res=await fetchJsonWithDeadline(API+'/auth/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:session.refresh_token})});
      if(auth!==session)return false;
      if(res.status===401||res.status===403){
        if(adoptNewerStoredAuth(session)){sessionRejected=false;return true}
        sessionRejected=true;return false;
      }
      if(!res.ok)return false;
      const data=await res.json();
      if(auth!==session||!data.access_token)return false;
      saveAuth({...session,access_token:data.access_token,refresh_token:data.refresh_token||session.refresh_token});
      sessionRejected=false;
      return true;
    }catch{return false}
  };
  // One renewal at a time across tabs when the browser supports it.
  const promise=navigator.locks?.request?navigator.locks.request('escudofit-auth-refresh',renew):renew();
  refreshFlight={session,promise};
  void promise.finally(()=>{if(refreshFlight?.promise===promise)refreshFlight=null});
  return promise;
}

async function validateStoredSession(){
  entitlementVerified=false;
  if(!auth?.user||!auth?.refresh_token)return false;
  const accountId=auth.user.id;
  sessionRejected=false;
  try{
    // Identity and plan are independent reads: ask for both at once (no session renewal inside the
    // parallel pair, so two requests never race to renew the same refresh token).
    let [res,entRes]=await Promise.all([apiFetch('/me'),apiFetch('/entitlement/me').catch(()=>null)]); // a failed plan read never hides the /me verdict
    if(res.status===401){
      if(await refreshSession())res=await apiFetch('/me');
      else return !sessionRejected&&auth?.user?.id===accountId;
      entRes=null; // asked with the old token: ask again after the renewal
    }
    if(auth?.user?.id!==accountId)return false;
    if(res.status===401||res.status===403)return false;
    if(!res.ok)return true; // Keep the saved session during a service outage.
    const me=await res.json();
    if(me?.user?.id!==accountId||!me?.user?.email)return false;
    if(auth?.user?.id!==accountId)return false;
    if(!entRes||entRes.status===401)entRes=await authenticatedFetch('/entitlement/me'); // renews the session if needed
    if(auth?.user?.id!==accountId)return false;
    if(sessionRejected)return false;
    if(!entRes.ok)return true;
    const entitlement=await entRes.json();
    if(auth?.user?.id!==accountId)return false;
    if(!entitlement?.mode)return true;
    saveAuth({...auth,...(storedAuthFor(accountId)||{}),user:me.user,entitlement});
    entitlementVerified=true;
    return true;
  }catch{
    return !sessionRejected&&auth?.user?.id===accountId;
  }
}

async function handleGoogleCredential(response){
  const credential=response?.credential;
  if(!credential)return setLoginStatus('Não foi possível obter a credencial Google.',true);
  loginNotice='';
  setLoginStatus('Entrando…');
  try{
    const res=await fetch(API+'/auth/google',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id_token:credential})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.code||('HTTP_'+res.status));
    saveAuth(data);
    entitlementVerified=Boolean(data?.entitlement?.mode);
    state=loadState();
    setLoginStatus('');
    showApp();
    const reservedTrialEmail=sessionStorage.getItem('escudofit_trial_email');
    const trialActivated=data?.entitlement?.mode==='TRIAL_14D' &&
      reservedTrialEmail &&
      reservedTrialEmail===String(data?.user?.email||'').toLowerCase();
    if(trialActivated)sessionStorage.removeItem('escudofit_trial_email');
    toast(trialActivated?'Período grátis ativado':'Bem-vindo ao Escudo Fit');
  }catch(error){
    const code=String(error?.message||'LOGIN_FAILED');
    const cors=/Failed to fetch|NetworkError|Load failed/i.test(code);
    const accessDelay=/ACCESS_BACKEND_TIMEOUT|ACCESS_BACKEND_UNAVAILABLE|ACCESS_BACKEND_HTTP_ERROR/i.test(code);
    setLoginStatus(
      cors||accessDelay
        ? 'Estamos validando seu acesso. Tente novamente em alguns segundos.'
        : 'Não foi possível concluir o login. Tente novamente.',
      true
    );
  }
}

function initGoogle(){
  if(auth||googleReady)return;
  if(!window.google?.accounts?.id){
    setLoginStatus('');
    setTimeout(initGoogle,500);
    return;
  }
  try{
    try{window.google.accounts.id.disableAutoSelect()}catch{}
    window.google.accounts.id.initialize({
      client_id:GOOGLE_CLIENT_ID,
      callback:handleGoogleCredential,
      auto_select:false,
      button_auto_select:false,
      use_fedcm_for_button:true,
      cancel_on_tap_outside:true
    });
    const slot=$('googleLoginSlot');
    slot.innerHTML='';
    window.google.accounts.id.renderButton(slot,{theme:'outline',size:'large',shape:'pill',text:'continue_with',width:320,logo_alignment:'left'});
    googleReady=true;
    setLoginStatus(loginNotice);
    $('retryGoogleButton').classList.add('hidden');
  }catch{
    setLoginStatus('Não foi possível carregar o login Google.',true);
    $('retryGoogleButton').classList.remove('hidden');
  }
}

async function resetGoogleSession(message){
  const logoutRequest=auth?.access_token?apiFetch('/auth/logout',{method:'POST'}).catch(()=>{}):Promise.resolve();
  guideDataReady=false;saveAuth(null);auth=null;entitlementVerified=false;state={...defaults,activities:[],applications:[],weights:[],measurements:{},measurementHistory:[],nutritionHistory:[],treatment:null,profile:{name:''}};
  googleReady=false;
  try{window.google?.accounts?.id?.disableAutoSelect()}catch{}
  showMarketing();
  setLoginStatus(message);
  await logoutRequest;
  setTimeout(()=>document.getElementById('loginSection')?.scrollIntoView({behavior:'smooth'}),100);
}

async function logout(){
  await resetGoogleSession('Sessão encerrada. Use sua Conta Google cadastrada para entrar novamente.');
  toast('Você saiu do Escudo Fit');
}

// Gate signup: registers the signed-in Google account (verified name and e-mail) for the free trial, then asks for
// one more Google sign-in, which is what binds the registration and starts the trial.
async function registerTrialFromGate(){
  const user=auth?.user;
  const status=text=>setText('webSignupStatus',text);
  if(!user?.email)return;
  if($('webSignupLgpd')?.checked!==true){status('Para criar seu acesso, leia e aceite a Política de Privacidade e os Termos de Uso.');$('webSignupLgpd')?.focus();return}
  const email=String(user.email).trim().toLowerCase();
  const name=String(user.name||'').trim().replace(/\s+/g,' ')||email.split('@')[0];
  const promoCode=ACTIVE_PROMO?.code||'';
  const button=$('webSignupStart');
  if(button){button.disabled=true;button.textContent='Reservando seu acesso…'}
  status('');
  try{
    const res=await fetch(API+'/trial/register',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name:name.length>=2?name:email,email,company:'',consentAccepted:true,consentVersion:'LGPD-2026-10-07-v1',...(promoCode?{promoCode}:{})})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.code||('HTTP_'+res.status));
    sessionStorage.setItem('escudofit_trial_email',email);
    if(data.pendingApproval===true||ACTIVE_PROMO?.requiresManualApproval===true){
      status('Solicitação recebida. Seu benefício de '+TRIAL_DAYS+' dias grátis está em análise e será liberado em até 24 horas.');
      if(button)button.classList.add('hidden');
      return;
    }
    const notice='Cadastro concluído. Entre com a mesma Conta Google para ativar seus '+TRIAL_DAYS+' dias grátis.';
    await resetGoogleSession(notice);
    loginNotice=notice;setLoginStatus(notice);
    toast('Cadastro concluído');
  }catch(error){
    const code=String(error?.message||'');
    status(/Failed to fetch|NetworkError|Load failed/i.test(code)
      ?'Não foi possível concluir o cadastro agora. Tente novamente em instantes.'
      :'Não foi possível concluir o cadastro. Tente novamente ou fale com o suporte.');
    if(button){button.disabled=false;button.textContent=ACTIVE_PROMO?.requiresManualApproval?'Solicitar '+TRIAL_DAYS+' dias grátis':'Começar '+TRIAL_DAYS+' dias grátis'}
  }
}

async function switchGoogleAccount(){
  await resetGoogleSession('Escolha a Conta Google que deseja usar no Escudo Fit.');
  toast('Escolha outra Conta Google');
}

document.querySelectorAll('[data-scroll-login]').forEach(el=>el.addEventListener('click',()=>document.getElementById('loginSection').scrollIntoView({behavior:'smooth'})));
document.querySelectorAll('[data-scroll-trial]').forEach(el=>el.addEventListener('click',()=>document.getElementById('trialSection')?.scrollIntoView({behavior:'smooth'})));
$('trialForm')?.addEventListener('submit',registerQuickTrial);
$('retryGoogleButton').addEventListener('click',()=>{googleReady=false;initGoogle()});

async function updateWater(nextWater){
  const updatedAtMs=Date.now();
  state.water=clamp(nextWater,0,10000);
  state.waterUpdatedAtMs=updatedAtMs;
  const today=localDayKey();
  state.waterHistory=[
    {date:today,consumedMl:state.water,updatedAtMs},
    ...(Array.isArray(state.waterHistory)?state.waterHistory:[]).filter(item=>item.date!==today)
  ].sort((a,b)=>b.date.localeCompare(a.date));
  saveState();
  armCelebration();
  renderApp();
  const synced=await syncHistoryPatch({
    water:[{date:localDayKey(),consumedMl:state.water,updatedAtMs}],
  });
  toast(synced?'Hidratação salva na sua conta':'Hidratação salva; sincronização pendente');
}

document.querySelectorAll('[data-water]').forEach(b=>b.addEventListener('click',()=>{void updateWater(state.water+Number(b.dataset.water))}));
$('waterReset')?.addEventListener('click',()=>{void updateWater(Math.max(0,state.water-200))});
$('stepsInput')?.addEventListener('change',e=>{state.steps=clamp(num(e.target.value),0,100000);state.stepsDateKey=localDayKey();saveState();renderApp();toast('Passos atualizados')});
// Protein consumed is a derived total of dated meals, never an unsynchronized counter.
$('proteinGoalInput').addEventListener('change',e=>{state.proteinGoal=clamp(num(e.target.value)||100,1,1000);saveState();renderApp()});

$('nutritionAddMeal')?.addEventListener('click',async()=>{
  const mealType=String($('nutritionMealType')?.value||'LUNCH');
  const grams=Number(String($('nutritionMealProtein')?.value||'').replace(',','.'));
  if(!Number.isFinite(grams)||grams<=0||grams>1000){
    setText('nutritionSaved','Informe uma quantidade válida de proteína.');
    return;
  }
  const now=Date.now();
  const date=localDayKey();
  const current=state.nutritionHistory.find(day=>day.date===date)||{date,updatedAtMs:0,meals:[]};
  const meal={
    id:crypto.randomUUID?crypto.randomUUID():'meal-'+now,
    mealType,proteinG:Math.round(grams*10)/10,
    at:new Date(now).toISOString(),
    description:String($('nutritionMealDescription')?.value||'').trim().slice(0,240)
  };
  const changed={
    date,
    updatedAtMs:Math.max(now,Number(current.updatedAtMs||0)+1),
    meals:[...(Array.isArray(current.meals)?current.meals:[]),meal]
  };
  let patch;
  try{patch=historyContract.nutritionPatch(changed)}
  catch{setText('nutritionSaved','Não foi possível validar a refeição.');return}
  state.nutritionHistory=historyContract.mergeNutritionDays(state.nutritionHistory,[changed]);
  state.protein=changed.meals.reduce((sum,item)=>sum+Number(item.proteinG||0),0);
  state.nutritionUpdatedAtMs=changed.updatedAtMs;
  if($('nutritionMealProtein'))$('nutritionMealProtein').value='';
  if($('nutritionMealDescription'))$('nutritionMealDescription').value='';
  saveState();armCelebration();renderApp();
  const synced=await syncHistoryPatch({nutrition:[patch]});
  setText('nutritionSaved',synced?'Refeição sincronizada com a Conta Google.':'Refeição salva localmente; sincronização pendente.');
  toast(synced?'Refeição sincronizada':'Refeição salva');
});

$('saveTreatment')?.addEventListener('click',async()=>{
  const medication=String($('treatmentMedication')?.value||'NONE');
  const medicationDoseLabel=String($('treatmentDose')?.value||'').trim().slice(0,80);
  const treatmentStartDateIso=String($('treatmentStart')?.value||'');
  if(!historyContract.validDate(treatmentStartDateIso)){
    setText('treatmentSaved','Informe uma data de início válida.');return;
  }
  const previous=state.treatment||null;
  const same=previous?.medication===medication&&
    String(previous?.medicationDoseLabel||'')===medicationDoseLabel&&
    previous?.treatmentStartDateIso===treatmentStartDateIso;
  if(same){setText('treatmentSaved','O tratamento informado já está atualizado.');return}
  const now=Date.now();
  const earlierHistory=Array.isArray(previous?.history)?previous.history:[];
  const archived=(previous&&previous.medication&&previous.medication!=='NONE')
    ? [{
      id:crypto.randomUUID?crypto.randomUUID():'treatment-'+now,
      medication:previous.medication,
      ...(previous.medicationDoseLabel?{doseLabel:previous.medicationDoseLabel}:{}),
      ...(historyContract.validDate(previous.treatmentStartDateIso)?{startDateIso:previous.treatmentStartDateIso}:{}),
      endDateIso:treatmentStartDateIso,
      changedAtMs:now
    }]
    : [];
  const next={
    medication,medicationDoseLabel,treatmentStartDateIso,
    updatedAtMs:Math.max(now,Number(previous?.updatedAtMs||0)+1),
    history:[...earlierHistory,...archived].slice(-200)
  };
  let patch;
  try{patch=historyContract.treatmentPatch(next)}
  catch{setText('treatmentSaved','Não foi possível validar o tratamento.');return}
  state.treatment=next;saveState();renderApp();
  const synced=await syncHistoryPatch({treatment:patch});
  setText('treatmentSaved',synced?'Tratamento sincronizado com a Conta Google.':'Tratamento salvo localmente; sincronização pendente.');
  toast(synced?'Tratamento sincronizado':'Tratamento salvo');
});

$('refreshHistoryButton')?.addEventListener('click',async()=>{
  setText('historySyncStatus','Consultando o histórico da sua conta…');
  const synced=await hydrateAccountHistory();
  toast(synced?'Histórico da conta atualizado':'Histórico local preservado; consulta pendente');
});

// First-steps guide: a checklist on the home plus a short instruction on each screen. A step is done when the
// person has the data it asks for, so it checks itself. Hidden per account; reopened from the profile.
const GUIDE_STEPS=[
  {id:'profile',view:'profile',title:'Cadastro',hint:'Confira seu nome e salve o perfil.',
   tip:'Confira seu nome e toque em SALVAR PERFIL. O peso você registra na tela Peso.',
   done:()=>!!state.profile?.onboardedAt||!!String(state.profile?.name||'').trim()},
  {id:'applications',view:'applications',title:'Aplicação',hint:'Registre a aplicação e ligue o lembrete.',
   tip:'Toque no mapa no local usado e confirme a aplicação. O lembrete da aplicação fica mais abaixo, nesta mesma tela.',
   done:()=>Array.isArray(state.applications)&&state.applications.length>0},
  {id:'weight',view:'weight',title:'Peso',hint:'Registre seu peso e acompanhe a evolução.',
   tip:'Digite seu peso e toque em SALVAR NOVO PESO. Errou um peso? Toque na barra do gráfico ou no registro do histórico para corrigir.',
   done:()=>Array.isArray(state.weights)&&state.weights.length>0},
  {id:'nutrition',view:'nutrition',title:'Nutrição',hint:'Registre sua primeira refeição.',
   tip:'Escolha o tipo da refeição, informe a proteína e toque em REGISTRAR REFEIÇÃO. São 5 refeições por dia para concluir o escudo.',
   done:()=>Array.isArray(state.nutritionHistory)&&state.nutritionHistory.some(day=>Array.isArray(day?.meals)&&day.meals.length>0)},
  {id:'water',view:'water',title:'Água',hint:'Some a água que você bebe ao longo do dia.',
   tip:'Toque nos botões para somar o que você bebeu. A meta de água vem do seu peso e o escudo conclui quando você chega nela.',
   done:()=>Number(state.water)>0||(Array.isArray(state.waterHistory)&&state.waterHistory.some(day=>Number(day?.consumedMl)>0))},
  {id:'reminders',view:'profile',title:'Lembretes',hint:'Ligue os lembretes de água e de aplicação.',
   tip:'Aqui no Perfil, ligue o lembrete de água e toque em SALVAR. O lembrete da aplicação fica na tela Aplicação. Permita as notificações do site quando o aparelho pedir. No iPhone, o site precisa estar instalado na tela inicial.',
   done:()=>{const r=webReminderUI?.remindersEnabled?.();return !!(r&&(r.hydration||r.application))}},
];
const guideKey=()=>'escudofit_guide_v1_'+(auth?.user?.id||'guest');
function guideStored(){try{return JSON.parse(localStorage.getItem(guideKey())||'{}')||{}}catch{return {}}}
function saveGuideStored(patch){try{localStorage.setItem(guideKey(),JSON.stringify({...guideStored(),...patch}))}catch{}}
function renderGuide(){
  const card=$('guideCard');
  const ready=accountUiReady&&webAccessAllowed();
  const total=GUIDE_STEPS.length;
  const done=GUIDE_STEPS.filter(step=>step.done()).length;
  // Before the account history is read the card is drawn from the data already on this device, so the screen
  // does not jump when it loads; nothing is stored yet. After that: an account that arrives with every step done
  // never gets the guide (hidden for good, no "Tudo pronto" noise); everyone else sees it until finishing or hiding.
  let hidden=!ready;
  if(ready){
    const stored=guideStored();
    if(stored.hidden)hidden=true;
    else if(!guideDataReady)hidden=done===total;
    else if(!stored.seen){
      if(done===total){saveGuideStored({hidden:true});hidden=true}
      else saveGuideStored({seen:true});
    }
  }
  const activeView=document.querySelector('.app-view.active')?.dataset.view;
  // Banner of the screen being guided
  document.querySelectorAll('.guide-banner').forEach(banner=>{
    const index=GUIDE_STEPS.findIndex(step=>step.id===banner.dataset.guideFor);
    const step=GUIDE_STEPS[index];
    const show=!hidden&&!!step&&activeView===step.view;
    banner.classList.toggle('hidden',!show);
    if(!show)return;
    const finished=step.done();
    banner.classList.toggle('done',finished);
    banner.querySelector('.guide-banner-text').textContent=(finished?'✓ Passo concluído. ':'')+'Passo '+(index+1)+' de '+total+' • '+step.title+': '+step.tip;
  });
  if(!card)return;
  card.classList.toggle('hidden',hidden);
  if(hidden)return;
  const allDone=done===total;
  setText('guideTitle',allDone?'TUDO PRONTO!':'PRIMEIROS PASSOS');
  setText('guideProgress',allDone?'Você concluiu os '+total+' passos. Seu Escudo Fit está configurado.':done+' de '+total+' passos concluídos. Toque em um passo para ver onde fazer.');
  if($('guideBarFill'))$('guideBarFill').style.width=Math.round(done/total*100)+'%';
  if($('guideSteps'))$('guideSteps').innerHTML=GUIDE_STEPS.map((step,index)=>{
    const finished=step.done();
    return '<button type="button" class="guide-step'+(finished?' done':'')+'" data-guide-go="'+step.view+'" data-guide-step="'+step.id+'" aria-label="'+escapeText(step.title)+(finished?' (concluído)':'')+'">'+
      '<span class="guide-mark" aria-hidden="true">'+(finished?'✓':index+1)+'</span>'+
      '<span><strong>'+escapeText(step.title)+'</strong><small>'+escapeText(step.hint)+'</small></span>'+
      '<span class="guide-go" aria-hidden="true">'+(finished?'':'›')+'</span></button>';
  }).join('');
  $('guideHide').textContent=allDone?'FECHAR':'OCULTAR GUIA';
}
$('guideSteps')?.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-guide-go]');
  if(!button)return;
  activateView(button.dataset.guideGo);
  // The reminders sit lower in the profile: bring their instruction into view.
  if(button.dataset.guideStep==='reminders')setTimeout(()=>document.querySelector('.guide-banner[data-guide-for="reminders"]')?.scrollIntoView?.({behavior:'smooth',block:'start'}),400);
});
$('guideHide')?.addEventListener('click',()=>{saveGuideStored({hidden:true});renderGuide()});
$('guideReopen')?.addEventListener('click',()=>{saveGuideStored({hidden:false});renderGuide();activateView('home');toast('Guia de primeiros passos reaberto')});
document.querySelectorAll('[data-guide-home]').forEach(button=>button.addEventListener('click',()=>activateView('home')));

// Wellbeing (symptom) screen: records how the person feels, saved on this device only (not synced). The tips come from
// wellbeing-content.js and stay off until approved; with them off the screen only records and lists.
const WELLBEING_MEALS_WINDOW_MS=6*3600_000;
const wellbeingKey=()=>'escudofit_wellbeing_v1_'+(auth?.user?.id||'guest');
function wellbeingLoad(){try{const list=JSON.parse(localStorage.getItem(wellbeingKey())||'[]');return Array.isArray(list)?list:[]}catch{return []}}
function wellbeingSave(list){try{localStorage.setItem(wellbeingKey(),JSON.stringify(list.slice(0,200)))}catch{}}
function wellbeingContent(){return window.EscudoWellbeingContent||null}
function wellbeingTipsOn(){const c=wellbeingContent();return !!c&&(c.tipsEnabled===true||window.__wellbeingTipsPreview===true)}
function wellbeingAgo(ms){const min=Math.max(0,Math.round(ms/60000));return min<60?'há '+min+' min':'há '+Math.floor(min/60)+' h'+(min%60?' '+(min%60)+' min':'')}
// Meals registered in the 6 hours before (a fact of the person's own history, never a cause).
function wellbeingRecentMeals(now){
  const out=[];
  for(const day of Array.isArray(state.nutritionHistory)?state.nutritionHistory:[]){
    for(const meal of Array.isArray(day?.meals)?day.meals:[]){
      const at=meal?.at?Date.parse(meal.at):Number(meal?.timestampMs);
      if(!Number.isFinite(at)||at>now||now-at>WELLBEING_MEALS_WINDOW_MS)continue;
      const desc=String(meal.description||'').trim();
      out.push({at,text:(mealLabels[meal.mealType]||'Refeição')+(desc?' ('+desc.slice(0,40)+')':'')+' '+wellbeingAgo(now-at)});
    }
  }
  return out.sort((a,b)=>b.at-a.at).map(m=>m.text);
}
function wellbeingSymptom(id){return (wellbeingContent()?.symptoms||[]).find(s=>s.id===id)}
function wellbeingShowResult(record){
  const card=$('wellbeingResult');if(!card)return;
  const symptom=wellbeingSymptom(record.symptom);
  card.classList.remove('hidden');
  setText('wellbeingResultTitle',(symptom?symptom.emoji+' '+symptom.label:'Registro')+' registrado');
  setText('wellbeingMeals',record.symptom==='well'?'':(record.meals.length?'Refeições registradas nas 6 horas antes: '+record.meals.join(', ')+'.':'Nenhuma refeição registrada nas 6 horas antes.'));
  const tip=$('wellbeingTip');if(!tip)return;
  const c=wellbeingContent();
  if(!wellbeingTipsOn()||!symptom||!c){tip.classList.add('hidden');tip.innerHTML='';return}
  const reviewer=c.reviewer||{};
  const signed=reviewer.name&&reviewer.crn&&reviewer.reviewedAt;
  // Never show a tip without its attribution.
  if(!signed&&!(c.sources||[]).length){tip.classList.add('hidden');tip.innerHTML='';return}
  const attribution=signed
    ?'Conteúdo revisado por '+escapeText(reviewer.name)+', '+escapeText(reviewer.crn)+', em '+escapeText(reviewer.reviewedAt)+'.'
    :'Baseado em orientações gerais de '+(c.sources||[]).map(s=>'<a href="'+escapeText(s.url)+'" target="_blank" rel="noopener noreferrer">'+escapeText(s.name)+'</a>').join(' e ')+', resumidas e traduzidas pelo Escudo Fit.';
  tip.innerHTML='<p>'+escapeText(symptom.tip)+'</p>'+
    (symptom.warning?'<p><b>'+escapeText(symptom.warning)+'</b></p>':'')+
    (symptom.id==='well'?'':'<small>'+escapeText(c.alert)+'</small>'+(c.alertSource?'<small>'+escapeText(c.alertSource.text)+' <a href="'+escapeText(c.alertSource.url)+'" target="_blank" rel="noopener noreferrer">Abrir o Bulário</a></small>':''))+
    '<small>'+attribution+'</small>'+
    '<small>'+escapeText(c.disclaimer)+'</small>';
  tip.classList.remove('hidden');
}
function renderWellbeing(){
  const c=wellbeingContent();
  const grid=$('wellbeingGrid');if(!grid||!c)return;
  if(!grid.children.length){
    grid.innerHTML=c.symptoms.map(s=>'<button type="button" class="wellbeing-option" data-wellbeing="'+s.id+'"><span aria-hidden="true">'+s.emoji+'</span>'+escapeText(s.label)+'</button>').join('');
  }
  setText('wellbeingDisclaimer',c.disclaimer+' Se o sintoma for forte ou durar, procure atendimento.');
  const list=wellbeingLoad();
  const box=$('wellbeingHistory');if(!box)return;
  box.innerHTML=list.length?list.slice(0,30).map(r=>{
    const symptom=wellbeingSymptom(r.symptom);
    const when=new Date(r.at);
    return '<div class="wellbeing-row"><b>'+(symptom?symptom.emoji+' '+escapeText(symptom.label):'Registro')+'</b>'+
      '<small>'+when.toLocaleDateString('pt-BR')+' às '+when.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+'</small>'+
      (r.note?'<small>'+escapeText(r.note)+'</small>':'')+
      (r.symptom!=='well'&&r.meals?.length?'<small>Refeições nas 6 horas antes: '+escapeText(r.meals.join(', '))+'</small>':'')+
      '<button type="button" data-wellbeing-remove="'+escapeText(r.id)+'">Remover</button></div>';
  }).join(''):'<small class="muted">Nenhum registro de bem-estar ainda.</small>';
}
function wellbeingRegister(id){
  if(!wellbeingSymptom(id))return;
  const now=Date.now();
  const record={id:crypto.randomUUID?crypto.randomUUID():'wb-'+now,symptom:id,at:now,
    note:String($('wellbeingNote')?.value||'').trim().slice(0,120),meals:id==='well'?[]:wellbeingRecentMeals(now)};
  wellbeingSave([record,...wellbeingLoad()]);
  if($('wellbeingNote'))$('wellbeingNote').value='';
  renderWellbeing();
  wellbeingShowResult(record);
  $('wellbeingResult')?.scrollIntoView?.({behavior:'smooth',block:'nearest'});
}
$('wellbeingGrid')?.addEventListener('click',event=>{const b=event.target.closest?.('[data-wellbeing]');if(b)wellbeingRegister(b.dataset.wellbeing)});
$('wellbeingHistory')?.addEventListener('click',event=>{
  const b=event.target.closest?.('[data-wellbeing-remove]');if(!b)return;
  if(!confirm('Remover este registro de bem-estar?'))return;
  wellbeingSave(wellbeingLoad().filter(r=>r.id!==b.dataset.wellbeingRemove));
  renderWellbeing();
});

// Correcting saved records (parity with the Android app): any weight, and the measurements of any date, can be fixed.
function measureBaseline(){
  if(measureEditDate)return (Array.isArray(state.measurementHistory)?state.measurementHistory:[]).find(item=>item.date===measureEditDate)||{};
  return state.measurements||{};
}
function showMeasureEditState(){
  const banner=$('measureEditBanner'),cancel=$('measureEditCancel');
  if(banner){banner.classList.toggle('hidden',!measureEditDate);banner.textContent=measureEditDate?'Corrigindo as medidas de '+new Date(measureEditDate+'T12:00:00').toLocaleDateString('pt-BR')+'.':''}
  if(cancel)cancel.classList.toggle('hidden',!measureEditDate);
  const base=measureBaseline();
  MEASURE_FIELDS.forEach(([id,k])=>{if($(id))$(id).value=base[k]??''});
}
function openMeasureEditor(date){
  if(!(Array.isArray(state.measurementHistory)?state.measurementHistory:[]).some(item=>item.date===date))return;
  measureEditDate=date;
  if($('measureSaved'))$('measureSaved').textContent='';
  showMeasureEditState();
  $('mWaist')?.focus();
}
$('measureEditCancel')?.addEventListener('click',()=>{measureEditDate='';showMeasureEditState()});
$('measurementHistoryList')?.addEventListener('click',event=>{
  const row=event.target.closest?.('[data-measure-edit]');if(row)openMeasureEditor(row.dataset.measureEdit);
});
function closeWeightEditor(){
  weightEditId='';weightEditOriginal=null;
  $('weightEditor')?.classList.add('hidden');
  if($('weightEditInput'))$('weightEditInput').value='';
  setText('weightEditError','');
}
function openWeightEditor(id){
  const record=(Array.isArray(state.weights)?state.weights:[]).find(item=>item.id===id);
  if(!record||!$('weightEditor'))return;
  if(document.querySelector('.app-view.active')?.dataset.view!=='weight')activateView('weight');
  weightEditId=id;weightEditOriginal=Number(record.value);
  const when=new Date(record.at);
  setText('weightEditorInfo','Registro de '+when.toLocaleDateString('pt-BR')+' às '+when.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+'. O novo valor substitui o anterior.');
  $('weightEditInput').value=String(record.value);
  setText('weightEditError','');
  $('weightEditor').classList.remove('hidden');
  $('weightEditInput').focus();
  $('weightEditor').scrollIntoView?.({behavior:'smooth',block:'center'});
}
async function saveWeightEdit(){
  const v=num($('weightEditInput').value);
  if(!(v>=20&&v<=400)){setText('weightEditError','Informe um peso válido, entre 20 e 400 kg.');return}
  const record=(Array.isArray(state.weights)?state.weights:[]).find(item=>item.id===weightEditId);
  if(!record){closeWeightEditor();return}
  const timestampMs=Date.parse(record.at);
  const origin=record.origin||'PROFILE';
  const id=record.id;
  state.weights=state.weights.map(item=>item.id===id?{...item,value:v}:item);
  if(state.weights[0]?.id===id)state.waterGoal=waterGoalFromWeight(v);
  saveState();
  closeWeightEditor();
  renderApp();
  const synced=await syncHistoryPatch({weights:[{id,weightKg:v,timestampMs,origin}],measurements:[]});
  toast(synced?'Peso corrigido na sua conta':'Peso corrigido; sincronização pendente');
}
$('weightEditSave')?.addEventListener('click',()=>{void saveWeightEdit()});
$('weightEditCancel')?.addEventListener('click',closeWeightEditor);
for(const containerId of ['weightChartFull','weightChartProfile','weightHistory']){
  const container=$(containerId);if(!container)continue;
  container.addEventListener('click',event=>{const el=event.target.closest?.('[data-weight-edit]');if(el)openWeightEditor(el.dataset.weightEdit)});
  container.addEventListener('keydown',event=>{
    if(event.key!=='Enter'&&event.key!==' ')return;
    const el=event.target.closest?.('[data-weight-edit]');if(!el)return;
    event.preventDefault();openWeightEditor(el.dataset.weightEdit);
  });
}

// Leaving a screen (or closing the page) with something typed and not saved asks first, like the Android app.
function pendingEdits(view){
  const names=[];
  const filled=id=>String($(id)?.value??'').trim()!=='';
  if(view==='weight'){
    if(filled('weightInput'))names.push('peso');
    if(weightEditId&&!$('weightEditor')?.classList.contains('hidden')&&num($('weightEditInput').value)!==weightEditOriginal)names.push('correção do peso');
  }
  if(view==='measurements'){
    const base=measureBaseline();
    const changed=MEASURE_FIELDS.some(([id,k])=>String($(id)?.value??'').trim()!==String(base[k]??'').trim());
    if(changed)names.push(measureEditDate?'correção das medidas':'medidas');
  }
  if(view==='activities'&&filled('activityDuration'))names.push('atividade');
  if(view==='wellbeing'&&filled('wellbeingNote'))names.push('observação de bem-estar');
  if(view==='nutrition'&&(filled('nutritionMealProtein')||filled('nutritionMealDescription')))names.push('refeição');
  return names;
}
function discardEdits(view){
  if(view==='weight'){if($('weightInput'))$('weightInput').value='';closeWeightEditor()}
  if(view==='measurements'){measureEditDate='';showMeasureEditState()}
  if(view==='activities'&&$('activityDuration'))$('activityDuration').value='';
  if(view==='wellbeing'&&$('wellbeingNote'))$('wellbeingNote').value='';
  if(view==='nutrition'){if($('nutritionMealProtein'))$('nutritionMealProtein').value='';if($('nutritionMealDescription'))$('nutritionMealDescription').value=''}
}
function askLeave(names,view,proceed){
  const list=names.length>1?names.slice(0,-1).join(', ')+' e '+names[names.length-1]:names[0];
  setText('leaveGuardText','Ainda falta salvar: '+list+'.');
  leaveProceed=proceed;leaveView=view;
  $('leaveGuard')?.classList.remove('hidden');
  $('leaveGuardStay')?.focus();
}
function closeLeaveGuard(){$('leaveGuard')?.classList.add('hidden');leaveProceed=null}
$('leaveGuardStay')?.addEventListener('click',closeLeaveGuard);
$('leaveGuardLeave')?.addEventListener('click',()=>{
  const proceed=leaveProceed,view=leaveView;
  closeLeaveGuard();
  discardEdits(view);
  proceed?.();
});
window.addEventListener('beforeunload',event=>{
  const view=document.querySelector('.app-view.active')?.dataset.view;
  if(view&&pendingEdits(view).length){event.preventDefault();event.returnValue=''}
});
async function registerWeight(v){
  const timestampMs=Date.now();
  const id=crypto.randomUUID?crypto.randomUUID():'web-'+timestampMs;
  const local={id,value:v,at:new Date(timestampMs).toISOString()};
  state.weights=[local,...state.weights].slice(0,200);
  state.waterGoal=waterGoalFromWeight(v);
  saveState();
  renderApp();
  return syncHistoryPatch({weights:[{id,weightKg:v,timestampMs,origin:'PROFILE'}],measurements:[]});
}
$('addWeight').addEventListener('click',async()=>{
  const v=num($('weightInput').value);
  if(v<20||v>400)return toast('Informe um peso válido');
  $('weightInput').value='';
  const synced=await registerWeight(v);
  toast(synced?'Peso salvo na sua conta':'Peso salvo; sincronização pendente');
});
// First-run profile: asked once, only after the account history was read so a
// user who already has a weight on another device is never asked again.
function needsOnboarding(){return state.weights.length===0&&!state.profile?.onboardedAt}
function maybeShowOnboarding(loaded){
  if(loaded&&!guideDataReady){guideDataReady=true;try{renderGuide()}catch{}}
  const gate=$('onboardingGate');
  if(!gate)return;
  if(!loaded||!accountUiReady||!needsOnboarding()){gate.classList.add('hidden');return}
  if(!gate.classList.contains('hidden'))return;
  // Let the brand intro finish so the mascot entrance is actually seen.
  if($('brandIntro')){setTimeout(()=>maybeShowOnboarding(loaded),150);return}
  $('onboardingName').value=state.profile?.name||String(auth?.user?.name||'').trim().split(/\s+/)[0]||'';
  gate.classList.remove('hidden');
}
$('onboardingForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  const name=$('onboardingName').value.trim();
  const height=num($('onboardingHeight').value);
  const weight=num($('onboardingWeight').value);
  const fail=text=>setText('onboardingError',text);
  if(!name)return fail('Diga como você quer ser chamado(a).');
  if(!(height>=50&&height<=260))return fail('Informe uma altura válida em cm.');
  if(!(weight>=20&&weight<=400))return fail('Informe um peso válido em kg.');
  fail('');
  $('onboardingSave').disabled=true;
  state.profile={...state.profile,name,onboardedAt:new Date().toISOString()};
  state.profileHeightCm=Math.round(height);
  saveState();
  $('onboardingGate').classList.add('hidden');
  const synced=await registerWeight(weight);
  $('onboardingSave').disabled=false;
  toast(synced?'Perfil salvo na sua conta':'Perfil salvo; sincronização do peso pendente');
});
$('saveMeasurements').addEventListener('click',async()=>{
  const date=measureEditDate||localDayKey();
  const correcting=!!measureEditDate;
  const local={
    date,
    waist:num($('mWaist').value)||null,
    hips:num($('mHip').value)||null,
    arm:num($('mArm').value)||null,
    thigh:num($('mThigh').value)||null,
    chest:num($('mChest').value)||null,
  };
  if(!correcting)state.measurements={...local,savedAt:new Date().toISOString()};
  const history=(Array.isArray(state.measurementHistory)?state.measurementHistory:[]).filter(item=>item.date!==date);
  state.measurementHistory=[local,...history].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,200);
  measureEditDate='';
  saveState();
  renderApp();
  const remote={
    date,
    ...(local.waist?{waist:local.waist}:{}),
    ...(local.hips?{hips:local.hips}:{}),
    ...(local.chest?{chest:local.chest}:{}),
    ...(local.arm?{arm:local.arm}:{}),
    ...(local.thigh?{thigh:local.thigh}:{}),
  };
  showMeasureEditState();
  const synced=await syncHistoryPatch({weights:[],measurements:[remote]});
  $('measureSaved').textContent=synced?(correcting?'Medidas corrigidas na sua conta.':'Medidas salvas na sua conta.'):'Medidas salvas; sincronização pendente.';
  toast(synced?'Medidas sincronizadas':'Medidas salvas');
});
$('addActivity')?.addEventListener('click',async()=>{
  const type=$('activityType')?.value||'WALKING';
  const raw=String($('activityDuration')?.value||'').trim();
  const duration=raw===''?null:Number(raw);
  if(duration!==null&&(!Number.isInteger(duration)||duration<=0||duration>1440)){
    if($('activitySaved'))$('activitySaved').textContent='Informe uma duração válida ou deixe em branco.';
    return;
  }
  const now=Date.now();
  const entry={id:(crypto.randomUUID?crypto.randomUUID():'activity-'+now),type,duration,at:new Date(now).toISOString(),dayUpdatedAtMs:now};
  state.activities=[entry,...(Array.isArray(state.activities)?state.activities:[])].slice(0,500);
  if($('activityDuration'))$('activityDuration').value='';
  saveState();armCelebration();renderApp();
  const date=localDayKey(entry.at);
  state.activities=state.activities.map(item=>localDayKey(item.at)===date?{...item,dayUpdatedAtMs:now}:item);
  saveState();
  const records=state.activities
    .filter(item=>localDayKey(item.at)===date)
    .map(item=>({
      id:item.id,
      activityType:item.type,
      timestampMs:new Date(item.at).getTime(),
      ...(item.duration?{durationMinutes:Number(item.duration)}:{})
    }));
  const synced=await syncHistoryPatch({movement:[{date,records,updatedAtMs:now}]});
  if($('activitySaved'))$('activitySaved').textContent=synced?'Atividade salva na sua conta.':'Atividade registrada; sincronização pendente.';
  toast(synced?'Atividade sincronizada':'Atividade registrada');
});

// Selecting a map zone is NOT evidence of an application. Android requires
// an explicit confirmation; apply the same protection in the Web experience.
let selectedApplicationSite=null;
const mapImg=$('approvedBodyMap');
if(mapImg&&window.escudoFitApprovedBodyMapUri)mapImg.src=window.escudoFitApprovedBodyMapUri;
// Missed scheduled applications: from the schedule saved in this browser, since the
// reference date (first dose). "Sim" lists every missing date to insert at once;
// "Não" stops asking for those dates.
let missedFormOpen=false,missedNoticeDay='';
const brDay=key=>key.slice(8,10)+'/'+key.slice(5,7)+'/'+key.slice(0,4);
const weekdayName=key=>new Date(key+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long'});
const missedSiteOptions='<option value="UNSPECIFIED">Local não informado</option>'+
  Object.entries(applicationSiteLabels).filter(([code])=>code!=='UNSPECIFIED')
    .map(([code,label])=>'<option value="'+code+'">'+escapeText(label)+'</option>').join('');
function renderMissedApplication(){
  const card=$('missedApplicationCard');if(!card)return;
  const list=webReminderUI?.missed?.()||[];
  card.hidden=!list.length;
  if(!list.length){missedFormOpen=false;return;}
  setText('missedApplicationText',list.length===1
    ?'A aplicação prevista para '+brDay(list[0].date)+' ('+weekdayName(list[0].date)+') não foi registrada. Deseja inserir esta aplicação?'
    :list.length+' aplicações previstas entre '+brDay(list[0].date)+' e '+brDay(list.at(-1).date)+
      ' não foram registradas. Deseja inserir as aplicações não lançadas?');
  $('missedApplicationAsk').hidden=missedFormOpen;
  $('missedApplicationForm').hidden=!missedFormOpen;
  // Visible-page notice once per day, without repeating on every render.
  const today=localDayKey();
  if(missedNoticeDay!==today){missedNoticeDay=today;
    toast(list.length===1?'1 aplicação do cronograma sem registro':list.length+' aplicações do cronograma sem registro');}
}
function openMissedForm(){
  const list=webReminderUI?.missed?.()||[];if(!list.length)return;
  missedFormOpen=true;
  $('missedApplicationList').innerHTML=list.map((m,i)=>'<div class="missed-application-row" data-missed-date="'+m.date+'">'+
    '<label class="missed-application-check"><input type="checkbox" checked data-missed-include> Prevista para '+brDay(m.date)+'</label>'+
    '<label class="app-field">Data da aplicação<input type="date" data-missed-day value="'+m.date+'" min="'+m.earliest+'" max="'+m.latest+'"></label>'+
    '<label class="app-field">Local<select data-missed-site>'+missedSiteOptions+'</select></label></div>').join('');
  setText('missedApplicationStatus','');setText('missedApplicationConfirm','REGISTRAR '+list.length+(list.length===1?' APLICAÇÃO':' APLICAÇÕES'));
  renderMissedApplication();
}
$('missedApplicationYes')?.addEventListener('click',openMissedForm);
$('trialEndingLater')?.addEventListener('click',()=>{webReminderUI?.dismissTrialNotice?.();renderApp()});
$('doseReminderRegister')?.addEventListener('click',()=>activateView('applications'));
$('doseReminderSkip')?.addEventListener('click',()=>{
  const info=webReminderUI?.doseReminder?.()||{pending:[]};
  for(const date of info.pending)webReminderUI.dismissMissed(date);
  renderApp();
});
$('missedApplicationNo')?.addEventListener('click',()=>{
  const list=webReminderUI?.missed?.()||[];
  for(const m of list)webReminderUI.dismissMissed(m.date);
  missedFormOpen=false;renderMissedApplication();
  toast(list.length===1?'Data ignorada':list.length+' datas ignoradas');
});
$('missedApplicationCancel')?.addEventListener('click',()=>{missedFormOpen=false;renderMissedApplication();});
$('missedApplicationList')?.addEventListener('change',event=>{
  const n=[...document.querySelectorAll('[data-missed-include]')].filter(x=>x.checked).length;
  setText('missedApplicationConfirm','REGISTRAR '+n+(n===1?' APLICAÇÃO':' APLICAÇÕES'));
  $('missedApplicationConfirm').disabled=n===0;
});
$('missedApplicationConfirm')?.addEventListener('click',async()=>{
  const rows=[...document.querySelectorAll('.missed-application-row')].filter(r=>r.querySelector('[data-missed-include]').checked);
  if(!rows.length)return;
  const existing=new Set((Array.isArray(state.applications)?state.applications:[]).map(item=>item.scheduledDateIso||localDayKey(item.at)));
  const chosen=new Set(),entries=[];
  for(const row of rows){
    const input=row.querySelector('[data-missed-day]'),date=String(input.value||'');
    // A retroactive entry is never in the future, stays within its cycle and never duplicates a day.
    if(!historyContract.validDate(date)||date<input.min||date>input.max){
      setText('missedApplicationStatus','A aplicação prevista para '+brDay(row.dataset.missedDate)+' deve ficar entre '+
        brDay(input.min)+' e '+brDay(input.max)+'.');return;}
    if(existing.has(date)||chosen.has(date)){
      setText('missedApplicationStatus','Já existe uma aplicação em '+brDay(date)+'. Escolha outro dia ou desmarque.');return;}
    chosen.add(date);
    const applicationSite=row.querySelector('[data-missed-site]').value||'UNSPECIFIED';
    const appliedAtMs=new Date(date+'T12:00:00').getTime();
    const id=crypto.randomUUID?crypto.randomUUID():'application-'+appliedAtMs+'-'+entries.length;
    entries.push({local:{id,site:applicationSiteLabels[applicationSite]||'Local não informado',siteCode:applicationSite,
      at:new Date(appliedAtMs).toISOString(),scheduledDateIso:date,retroactive:true},
      remote:{id,applicationSite,appliedAtMs,scheduledDateIso:date}});
  }
  const button=$('missedApplicationConfirm');button.disabled=true;
  state.applications=[...entries.map(e=>e.local),...(Array.isArray(state.applications)?state.applications:[])]
    .sort((a,b)=>new Date(b.at).getTime()-new Date(a.at).getTime()).slice(0,200);
  // Unchecked dates were confirmed as not taken: stop asking for them.
  for(const row of document.querySelectorAll('.missed-application-row'))
    if(!row.querySelector('[data-missed-include]').checked)webReminderUI?.dismissMissed(row.dataset.missedDate);
  saveState();missedFormOpen=false;renderApp();
  const synced=await syncHistoryPatch({applications:entries.map(e=>e.remote)});
  button.disabled=false;
  setText('applicationSaved',(entries.length===1?'1 aplicação retroativa registrada':entries.length+' aplicações retroativas registradas')+
    (synced?' na Conta Google.':' neste navegador. O envio à conta será tentado novamente.'));
  toast(synced?'Aplicações sincronizadas':'Aplicações salvas localmente');
});
// A newly saved schedule may reveal or clear missed dates.
$('webApplicationSave')?.addEventListener('click',()=>setTimeout(()=>{missedFormOpen=false;renderMissedApplication();},0));
for(const saveId of ['webHydrationSave','webApplicationSave'])$(saveId)?.addEventListener('click',()=>setTimeout(()=>{try{renderGuide()}catch{}},400));

document.querySelectorAll('[data-application-site]').forEach(btn=>{
  btn.setAttribute('aria-pressed','false');
  btn.addEventListener('click',()=>{
    selectedApplicationSite=String(btn.dataset.applicationSite||'');
    document.querySelectorAll('[data-application-site]').forEach(zone=>{
      zone.setAttribute('aria-pressed',String(zone.dataset.applicationSite||'')===selectedApplicationSite?'true':'false');
    });
    setText('applicationSelection',applicationSiteLabels[selectedApplicationSite]||'Selecione um local.');
    $('confirmApplication').disabled=!selectedApplicationSite;
    setText('applicationSaved','');
  });
});
$('confirmApplication')?.addEventListener('click',async()=>{
  if(!selectedApplicationSite)return;
  const date=localDayKey();
  if((Array.isArray(state.applications)?state.applications:[]).some(item=>
    (item.scheduledDateIso||localDayKey(item.at))===date)){
    setText('applicationSaved','Já existe uma aplicação registrada hoje. Consulte o histórico antes de registrar outra.');
    return;
  }
  const appliedAtMs=Date.now();
  const applicationSite=selectedApplicationSite;
  const id=crypto.randomUUID?crypto.randomUUID():'application-'+appliedAtMs;
  const entry={id,site:applicationSiteLabels[applicationSite]||applicationSite,
    siteCode:applicationSite,at:new Date(appliedAtMs).toISOString(),scheduledDateIso:date};
  const button=$('confirmApplication');
  button.disabled=true;
  state.applications=[entry,...(Array.isArray(state.applications)?state.applications:[])].slice(0,200);
  saveState();armCelebration();renderApp();
  const synced=await syncHistoryPatch({applications:[{
    id,applicationSite,appliedAtMs,scheduledDateIso:date,
  }]});
  setText('applicationSaved',synced
    ?'Aplicação de hoje confirmada na Conta Google.'
    :'Aplicação salva neste navegador. O envio à conta será tentado novamente.');
  selectedApplicationSite=null;
  document.querySelectorAll('[data-application-site]').forEach(zone=>zone.setAttribute('aria-pressed','false'));
  setText('applicationSelection','Nenhum local selecionado.');
  button.disabled=true;
  toast(synced?'Aplicação sincronizada':'Aplicação salva localmente');
});

$('saveProfile').addEventListener('click',()=>{state.profile={...state.profile,name:$('profileName').value.trim()};saveState();renderApp();toast('Nome atualizado')});

document.querySelectorAll('[data-view-link]').forEach(btn=>{
  btn.addEventListener('click',()=>activateView(btn.dataset.viewLink));
  if(btn.getAttribute('role')==='button')btn.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();activateView(btn.dataset.viewLink);}
  });
});

document.querySelectorAll('[data-focus-target]').forEach(btn=>btn.addEventListener('click',()=>{
  activateView(btn.dataset.focusView||'nutrition');
  setTimeout(()=>{
    const target=$(btn.dataset.focusTarget);
    if(target){target.scrollIntoView({behavior:'smooth',block:'center'});target.focus();}
  },120);
}));

document.querySelectorAll('.nav-item').forEach(btn=>btn.addEventListener('click',()=>activateView(btn.dataset.target)));

$('exportData').addEventListener('click',()=>{const safe={...state,exportedAt:new Date().toISOString(),account:auth?.user?.email||null};const blob=new Blob([JSON.stringify(safe,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='escudo-fit-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500);toast('Backup exportado')});
$('clearData').addEventListener('click',()=>{if(!confirm('Apagar todos os registros locais desta versão web?'))return;localStorage.removeItem(dataKey());localStorage.removeItem(historyOutboxKey());state={...defaults,activities:[],applications:[],weights:[],measurements:{},measurementHistory:[],nutritionHistory:[],treatment:null,profile:{name:''}};renderApp();toast('Dados locais apagados')});
$('logoutButton').addEventListener('click',logout);
$('logoutButtonBottom').addEventListener('click',logout);
$('switchAccountButton')?.addEventListener('click',switchGoogleAccount);

// The app is still in closed testing: the public store page does not open for people outside the tester list.
const PLAY_STORE_URL='../beta/';
function canInstallFullPwa(){return webAccessAllowed()}
function canDownloadAndroidFull(){return webAccessAllowed()&&['VIP_LIFETIME','PREMIUM'].includes(auth?.entitlement?.mode)}
// Local weather on the Web (owner request, 26/11). The browser asks for location once;
// coordinates are rounded to ~1 km and only sent to the Escudo Fit weather service
// (Google Weather behind Apps Script, key kept server-side). Nothing is stored on the account.
const WEATHER_URL='https://script.google.com/macros/s/AKfycbydVppcY4thISqs0bBS6auVZQo2W6uGVD8nW4ior51QAyVdYaE7mPS4l0Zu5sAeefDW/exec';
const WEATHER_KEY='escudo_weather_v1', WEATHER_ON_KEY='escudo_weather_enabled', WEATHER_TTL_MS=60*60*1000;
let weatherBusy=false, weatherError='';
const weatherStore={
  get(){try{const v=JSON.parse(localStorage.getItem(WEATHER_KEY)||'null');return v&&Number.isFinite(v.temperatureC)?v:null}catch{return null}},
  set(v){try{localStorage.setItem(WEATHER_KEY,JSON.stringify(v))}catch{}},
  on(){try{return localStorage.getItem(WEATHER_ON_KEY)==='1'}catch{return false}},
  enable(){try{localStorage.setItem(WEATHER_ON_KEY,'1')}catch{}},
};
function weatherHint(t){
  if(t>=30)return 'Dia muito quente: beba água com mais frequência.';
  if(t>=26)return 'Dia quente: reforce a hidratação.';
  if(t<=15)return 'Dia frio: a sede diminui, mas a meta de água continua.';
  return 'Temperatura amena: mantenha a meta de água do dia.';
}
function renderWeather(){
  const w=weatherStore.get(), on=weatherStore.on();
  const text=w?`🌡️ ${Number(w.temperatureC).toLocaleString('pt-BR',{maximumFractionDigits:1})} °C agora • ${weatherHint(w.temperatureC)}`
    :weatherBusy?'🌡️ Consultando o clima local…'
    :weatherError||'🌡️ Clima local desativado.';
  setText('heroWeather',text);
  setText('weatherDetail',w?text+` Atualizado às ${new Date(w.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}.`:text);
  for(const id of ['weatherEnable','heroWeatherEnable']){
    const b=$(id); if(!b)continue;
    b.classList.toggle('hidden',on&&!weatherError);
    b.disabled=weatherBusy;
  }
}
async function loadWeather(force=false){
  const cached=weatherStore.get();
  if(!force&&cached&&Date.now()-cached.at<WEATHER_TTL_MS){renderWeather();return}
  if(!navigator.geolocation){weatherError='🌡️ Este navegador não informa a localização.';renderWeather();return}
  weatherBusy=true;weatherError='';renderWeather();
  try{
    const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:false,maximumAge:30*60*1000,timeout:15000}));
    const lat=pos.coords.latitude.toFixed(2), lng=pos.coords.longitude.toFixed(2);
    const res=await fetch(`${WEATHER_URL}?action=weather&lat=${lat}&lng=${lng}`,{cache:'no-store'});
    const data=await res.json();
    if(!data?.ok||!Number.isFinite(Number(data.temperatureC)))throw new Error(data?.error||'WEATHER_UNAVAILABLE');
    weatherStore.set({temperatureC:Number(data.temperatureC),at:Date.now()});
  }catch(error){
    weatherError=error?.code===1?'🌡️ Localização não permitida. Libere a localização deste site no navegador para ver o clima.'
      :cached?'':'🌡️ Clima indisponível agora. Tente de novo mais tarde.';
  }finally{weatherBusy=false;renderWeather()}
}
function enableWeather(){weatherStore.enable();loadWeather(true)}
for(const id of ['weatherEnable','heroWeatherEnable'])$(id)?.addEventListener('click',enableWeather);
// Movement card (owner request, 26/11): today's workouts brought from the phone. The Android app
// imports them from Health Connect (Hevy, Samsung Health…) with ids "hc-…"; the account keeps type and
// duration only, so the card names the channel, not the source app.
// Activity text for lists: "Caminhada • 11 min"; only workouts that came from the Hevy link name their source
// ("Musculação • 47 min (Hevy)"). The phone's walking minutes (Health Connect, built from the day's steps) read
// "Caminhada • 11 min (passos do dia)". Other Health Connect imports stay unlabeled: most people do not know that name.
function activityLine(item){
  const id=String(item.id||'');
  const source=/^hevy-/.test(id)?' (Hevy)':/^hc-/.test(id)&&item.type==='WALKING'?' (passos do dia)':'';
  return (activityLabels[item.type]||item.type)+(item.duration?' • '+Number(item.duration)+' min':'')+source;
}
function renderMovementWorkouts(todayActivities){
  const box=$('movementWorkouts'); if(!box)return;
  const imported=todayActivities.filter(item=>/^(hc|hevy)-/.test(String(item.id||'')))
    .sort((a,b)=>new Date(b.at)-new Date(a.at));
  box.classList.toggle('hidden',!imported.length);
  box.replaceChildren(...imported.slice(0,3).map(item=>{
    const p=document.createElement('p');
    p.textContent=`🏋️ ${activityLine(item)} • ${new Date(item.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`;
    return p;
  }));
}
// Hevy link (owner request, 02/12): the user pastes their own Hevy API key (Hevy Pro); the server keeps it encrypted and
// imports recent workouts (type, date, duration) as Movement. The card stays hidden until the server answers that the
// integration is enabled. The key is never stored in the browser.
const hevyUi={status:null,busy:false};
function hevySet(text){const e=$('hevyStatus');if(e)e.textContent=text||''}
function hevyRender(){
  const L=window.EscudoHevyLink,card=$('hevyCard');if(!L||!card)return;
  const st=hevyUi.status;
  // Plano gratuito não vê a opção: o cartão só aparece para plano pago, vitalício ou teste ativo.
  const locked=st?.allowed===false;
  card.classList.toggle('hidden',!st||locked);
  $('hevyConnectBox')?.classList.toggle('hidden',!!st?.connected||locked);
  $('hevyConnectedBox')?.classList.toggle('hidden',!st?.connected||locked);
  $('hevyIntro')?.classList.toggle('hidden',!!st?.connected&&!locked);
  if(st)hevySet(L.statusText(st));
}
async function hevyCall(path,options){
  const res=await authenticatedFetch(path,options);
  const data=await res.json().catch(()=>({}));
  if(!res.ok){const e=new Error(data?.code||'HEVY_FAILED');e.code=data?.code;e.status=res.status;throw e}
  return data;
}
async function hevyLoad(){
  if(!auth?.access_token||!window.EscudoHevyLink)return;
  try{hevyUi.status=await hevyCall('/hevy');hevyRender()}
  catch{hevyUi.status=null;hevyRender()} // 503 (disabled) or offline: card stays hidden
}
async function hevyRun(label,job){
  if(hevyUi.busy)return;hevyUi.busy=true;hevySet(label);
  for(const id of ['hevyConnectButton','hevySyncButton','hevyDisconnectButton'])$(id)?.setAttribute('disabled','');
  try{await job()}catch(error){hevySet(window.EscudoHevyLink.errorText(error?.code))}
  finally{hevyUi.busy=false;for(const id of ['hevyConnectButton','hevySyncButton','hevyDisconnectButton'])$(id)?.removeAttribute('disabled')}
}
async function hevyRefreshMovement(){
  try{await hydrateAccountHistory({silent:true})}catch{}
}
// Automatic Hevy import (owner request, 05/12): while the app is open and visible, connected accounts import new
// workouts on their own, at most once per 15 min (same gap the server enforces). Silent unless something was imported.
// Nothing runs while the app is closed or hidden.
// The server's "imported" counts every workout it re-read (it looks back one day), not only new ones, so the notice
// is built from what is really new on this device: workouts with Hevy ids that were not here before the sync.
function hevyNewWorkouts(beforeIds){
  const days=new Set();let count=0;
  for(const a of Array.isArray(state.activities)?state.activities:[]){
    if(!/^hevy-/.test(String(a?.id||''))||beforeIds.has(a.id))continue;
    count++;
    const key=/^\d{4}-\d{2}-\d{2}$/.test(String(a.date||''))?a.date:localDayKey(a.at);
    if(/^\d{4}-\d{2}-\d{2}$/.test(key))days.add(key.slice(8,10)+'/'+key.slice(5,7));
  }
  const sorted=[...days].sort((x,y)=>x.slice(3)===y.slice(3)?x.slice(0,2)-y.slice(0,2):x.slice(3)-y.slice(3));
  return {count,days:sorted};
}
function hevyImportText(count,days){
  const what=count===1?'1 treino importado do Hevy':count+' treinos importados do Hevy';
  if(!days.length||days.length>3)return what;
  return what+' ('+(days.length===1?days[0]:days.slice(0,-1).join(', ')+' e '+days[days.length-1])+')';
}
const HEVY_AUTO_GAP_MS=15*60_000;
// The API serves one request at a time (one instance, concurrency 1), and a Hevy sync takes seconds. Waiting a few
// seconds after opening, and for any history request in flight, keeps the sync out of the opening path.
const HEVY_AUTO_DELAY_MS=Number(window.__hevyAutoDelayMs)>=0?Number(window.__hevyAutoDelayMs):8000;
let hevyAutoTimer=null;
function hevyAutoSyncSoon(){
  if(hevyAutoTimer!==null)return;
  if(hevyUi.userId===auth?.user?.id&&Date.now()-(hevyUi.lastAutoMs||0)<HEVY_AUTO_GAP_MS)return;
  hevyAutoTimer=setTimeout(async()=>{
    hevyAutoTimer=null;
    try{await accountHistoryFlight?.task}catch{}
    void hevyAutoSync();
  },HEVY_AUTO_DELAY_MS);
}
async function hevyAutoSync(){
  if(!window.EscudoHevyLink||!auth?.access_token||!auth?.user?.id||!accountUiReady||!webAccessAllowed())return;
  if(document.visibilityState!=='visible'||navigator.onLine===false||hevyUi.busy||hevyUi.auto)return;
  if(hevyUi.userId!==auth.user.id){hevyUi.userId=auth.user.id;hevyUi.status=null;hevyUi.lastAutoMs=0}
  const now=Date.now();
  if(now-(hevyUi.lastAutoMs||0)<HEVY_AUTO_GAP_MS)return;
  hevyUi.lastAutoMs=now;hevyUi.auto=true;
  try{
    if(!hevyUi.status?.connected){hevyUi.status=await hevyCall('/hevy');hevyRender()}
    const st=hevyUi.status;
    if(!st?.connected||st.allowed===false)return;
    if(st.lastSyncMs&&now-st.lastSyncMs<HEVY_AUTO_GAP_MS)return;
    const before=new Set((Array.isArray(state.activities)?state.activities:[]).map(a=>a.id));
    const r=await hevyCall('/hevy/sync',{method:'POST'});
    hevyUi.status=r;hevyRender();
    if(r.skipped||!r.imported)return;
    await hevyRefreshMovement();
    const fresh=hevyNewWorkouts(before);
    if(fresh.count)toast(hevyImportText(fresh.count,fresh.days));
  }catch{/* silent: the manual button explains errors */}
  finally{hevyUi.auto=false}
}
$('hevyConnectButton')?.addEventListener('click',()=>{
  const L=window.EscudoHevyLink,input=$('hevyKeyInput'),key=String(input?.value||'').trim();
  if(!L.isKey(key)){hevySet(L.errorText('HEVY_KEY_INVALID'));return}
  if(!$('hevyConsent')?.checked){hevySet('Marque a autorização para conectar.');return}
  hevyRun('Conectando ao Hevy…',async()=>{
    hevyUi.status=await hevyCall('/hevy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:key})});
    input.value='';
    hevyRender();
    const r=await hevyCall('/hevy/sync',{method:'POST'});
    hevyUi.status=r;hevyRender();
    await hevyRefreshMovement();
    toast('Hevy conectado');
  });
});
$('hevySyncButton')?.addEventListener('click',()=>hevyRun('Sincronizando…',async()=>{
  const before=new Set((Array.isArray(state.activities)?state.activities:[]).map(a=>a.id));
  const r=await hevyCall('/hevy/sync',{method:'POST'});
  hevyUi.status=r;hevyRender();
  if(r.skipped==='TOO_SOON')hevySet('Já sincronizado há pouco. Tente de novo em alguns minutos.');
  else{
    await hevyRefreshMovement();
    const fresh=hevyNewWorkouts(before); // the server's "imported" also counts workouts this device already has
    hevySet((fresh.count?hevyImportText(fresh.count,fresh.days)+'. ':'Nenhum treino novo. ')+window.EscudoHevyLink.statusText(r));
  }
}));
$('hevyDisconnectButton')?.addEventListener('click',()=>{
  if(!confirm('Desconectar o Hevy e apagar a chave guardada? Os treinos já importados continuam no histórico.'))return;
  hevyRun('Desconectando…',async()=>{await hevyCall('/hevy',{method:'DELETE'});hevyUi.status={connected:false};hevyRender();toast('Hevy desconectado')});
});
// Monthly Movement summary (owner request, 01/12): last month's workouts on the home card during the
// first 7 days of a month, and a full summary (any of the last 6 months) on the Movement screen.
let monthlySelected='';
function renderMonthlySummary(now=new Date()){
  const M=window.EscudoMonthlySummary; if(!M)return;
  const acts=Array.isArray(state.activities)?state.activities:[];
  const teaser=$('movementMonthTeaser');
  const tm=M.teaserMonth(now);
  const ts=tm?M.summarize(acts,tm,state.stepsHistory):null;
  if(teaser){
    const show=!!(ts&&ts.workouts);
    teaser.classList.toggle('hidden',!show);
    teaser.textContent=show?`📊 Seu ${ts.monthName}: ${ts.workouts} ${ts.workouts===1?'treino':'treinos'} • ${M.formatDuration(ts.minutes)} • ${ts.protectedDays} ${ts.protectedDays===1?'dia protegido':'dias protegidos'} — toque para ver o resumo`:'';
  }
  const card=$('monthlySummaryCard'),select=$('monthlySummaryMonth'); if(!card||!select)return;
  const months=M.selectableMonths(acts,now),currentMonth=M.monthKeyOf(now);
  card.classList.toggle('hidden',!months.length);
  if(!months.length)return;
  if(!months.includes(monthlySelected))monthlySelected=M.defaultMonth(acts,now);
  select.replaceChildren(...months.map(key=>{const o=document.createElement('option');o.value=key;o.textContent=M.monthName(key)+' de '+key.slice(0,4)+(key===currentMonth?' • atual':'');return o}));
  select.value=monthlySelected;
  const s=M.summarize(acts,monthlySelected,state.stepsHistory);
  const prev=M.summarize(acts,M.shiftMonth(monthlySelected,-1),state.stepsHistory);
  setText('monthlySummaryTitle','RESUMO DE '+s.monthName.toLocaleUpperCase('pt-BR'));
  setText('monthlyWorkouts',String(s.workouts));
  const delta=s.workouts-prev.workouts;
  setText('monthlyWorkoutsDelta',monthlySelected===currentMonth?'mês em andamento':!prev.workouts?'':delta>0?`↑ ${delta} vs ${prev.monthName}`:delta<0?`↓ ${-delta} vs ${prev.monthName}`:`= ${prev.monthName}`);
  setText('monthlyMinutes',M.formatDuration(s.minutes));
  setText('monthlyProtected',String(s.protectedDays));
  setText('monthlyStreak',String(s.longestStreak));
  // Workouts and days are different counts (two workouts on one day): say both, e.g. "3 treinos em 2 dias".
  setText('monthlyTopType',s.workouts?`${s.workouts} ${s.workouts===1?'treino':'treinos'} em ${s.activeDays} ${s.activeDays===1?'dia':'dias'}`+(s.topType?` • mais frequente: ${activityLabels[s.topType]||s.topType}`:''):'');
  const steps=$('monthlySteps');
  if(steps){steps.classList.toggle('hidden',!s.stepsDays);steps.textContent=s.stepsDays?`👟 ${s.stepsTotal.toLocaleString('pt-BR')} passos informados na Web • média de ${Math.round(s.stepsTotal/s.stepsDays).toLocaleString('pt-BR')} por dia registrado`:''}
  const cal=$('monthlyCalendar');
  if(cal){
    const [y,m]=monthlySelected.split('-').map(Number);
    const lead=new Date(y,m-1,1).getDay();
    const cells=['D','S','T','Q','Q','S','S'].map(l=>{const e=document.createElement('b');e.textContent=l;return e});
    for(let i=0;i<lead;i++)cells.push(document.createElement('span'));
    for(let d=1;d<=s.daysInMonth;d++){
      const k=monthlySelected+'-'+String(d).padStart(2,'0'),min=s.perDay[k];
      const e=document.createElement('span');e.textContent=String(d);
      if(min!==undefined){e.className=min>=M.GOAL_MIN?'done':'partial';e.title=Math.round(min)+' min'}
      cells.push(e);
    }
    cal.replaceChildren(...cells);
  }
  $('monthlyHevyLink')?.classList.toggle('hidden',!s.importedCount);
}
$('monthlySummaryMonth')?.addEventListener('change',event=>{monthlySelected=event.target.value;renderMonthlySummary()});
// Same monthly summary for the other shields (owner request, 01/12): Hydration, Nutrition, Applications.
const shieldMonthSelected={};
function waterGoalForDay(date){
  const end=new Date(date+'T23:59:59').getTime();
  const list=(Array.isArray(state.weights)?state.weights:[]).filter(w=>Number(w?.value)>0)
    .map(w=>({v:Number(w.value),t:new Date(w.at).getTime()})).filter(w=>Number.isFinite(w.t)).sort((x,y)=>y.t-x.t);
  const known=list.find(w=>w.t<=end)||list[list.length-1];
  return known?waterGoalFromWeight(known.v):0;
}
function shieldMonthlyConfigs(){
  const M=window.EscudoMonthlySummary;
  const fmtMl=ml=>ml>=1000?(ml/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' L':Math.round(ml)+' ml';
  const plural=(n,one,many)=>n+' '+(n===1?one:many);
  return [
    {key:'water',card:'waterMonthlyCard',teaser:'waterMonthTeaser',icon:'💧',color:'cyan',
      dates:()=>(state.waterHistory||[]).filter(e=>Number(e?.consumedMl)>0).map(e=>e.date),
      summarize:m=>M.summarizeWater(state.waterHistory,m,waterGoalForDay),
      stats:s=>[[fmtMl(s.sum),'de água no mês'],[fmtMl(s.average),'média por dia registrado'],[String(s.protectedDays),'dias com meta batida'],[String(s.longestStreak),'dias seguidos (maior sequência)']],
      line:s=>`${plural(s.activeDays,'dia','dias')} com água registrada no mês`,
      legend:'🟢 meta do dia batida • 🔵 água registrada abaixo da meta. A meta usa o peso registrado na época.',
      teaserText:s=>`📊 Seu ${s.monthName}: ${fmtMl(s.sum)} • ${plural(s.protectedDays,'dia com meta','dias com meta')} — toque para ver o resumo`,
      compare:(s,p)=>[s.protectedDays-p.protectedDays,'dias com meta']},
    {key:'nutrition',card:'nutritionMonthlyCard',teaser:'nutritionMonthTeaser',icon:'🍽️',color:'gold',
      dates:()=>(state.nutritionHistory||[]).filter(d=>Array.isArray(d?.meals)&&d.meals.length).map(d=>d.date),
      summarize:m=>M.summarizeNutrition(state.nutritionHistory,m),
      stats:s=>[[String(s.meals),'refeições registradas'],[Math.round(s.proteinAverage)+' g','proteína média por dia'],[String(s.protectedDays),'dias com 5 refeições'],[String(s.longestStreak),'dias seguidos (maior sequência)']],
      line:s=>`${plural(s.activeDays,'dia','dias')} com refeições registradas • ${Math.round(s.protein).toLocaleString('pt-BR')} g de proteína no mês`,
      legend:'🟢 5 refeições no dia • 🔵 menos de 5 refeições registradas.',
      teaserText:s=>`📊 Seu ${s.monthName}: ${plural(s.meals,'refeição','refeições')} • ${plural(s.protectedDays,'dia completo','dias completos')} — toque para ver o resumo`,
      compare:(s,p)=>[s.meals-p.meals,'refeições']},
    {key:'applications',card:'applicationMonthlyCard',teaser:'applicationMonthTeaser',icon:'📅',color:'gold',
      dates:()=>(state.applications||[]).map(a=>a?.scheduledDateIso||(a?.at?localDayKey(a.at):'')),
      summarize:m=>M.summarizeApplications(state.applications,m),
      stats:s=>[[String(s.count),s.count===1?'aplicação confirmada':'aplicações confirmadas'],[String(s.activeDays),'dias com aplicação']],
      line:s=>s.topSite?`Local mais usado: ${s.topSite}`:'',
      legend:'🟢 dia com aplicação confirmada.',
      teaserText:s=>`📊 Seu ${s.monthName}: ${plural(s.count,'aplicação confirmada','aplicações confirmadas')} — toque para ver o resumo`,
      compare:(s,p)=>[s.count-p.count,'aplicações']},
  ];
}
function renderShieldMonthlies(now=new Date()){
  const M=window.EscudoMonthlySummary; if(!M)return;
  const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
  for(const cfg of shieldMonthlyConfigs()){
    const tm=M.teaserMonth(now),teaser=$(cfg.teaser);
    if(teaser){
      const ts=tm?cfg.summarize(tm):null,show=!!(ts&&ts.activeDays);
      teaser.classList.toggle('hidden',!show);teaser.textContent=show?cfg.teaserText(ts):'';
    }
    const card=$(cfg.card); if(!card)continue;
    const months=M.selectableFromDates(cfg.dates(),now),currentMonth=M.monthKeyOf(now);
    card.classList.toggle('hidden',!months.length);
    if(!months.length){card.replaceChildren();continue}
    if(!months.includes(shieldMonthSelected[cfg.key]))shieldMonthSelected[cfg.key]=M.defaultFromDates(cfg.dates(),now);
    const month=shieldMonthSelected[cfg.key];
    const s=cfg.summarize(month),p=cfg.summarize(M.shiftMonth(month,-1));
    const title=make('div','section-title '+cfg.color);title.append(make('span','',cfg.icon),make('b','','RESUMO DE '+s.monthName.toLocaleUpperCase('pt-BR')));
    const label=make('label','app-field','Mês');const select=make('select');select.setAttribute('aria-label','Mês do resumo');
    for(const k of months){const o=make('option','',M.monthName(k)+' de '+k.slice(0,4)+(k===currentMonth?' • atual':''));o.value=k;select.append(o)}
    select.value=month;select.addEventListener('change',e=>{shieldMonthSelected[cfg.key]=e.target.value;renderShieldMonthlies()});
    label.append(select);
    const stats=make('div','monthly-stats');
    cfg.stats(s).forEach(([value,text],i)=>{
      const box=make('div');box.append(make('strong','',value),make('span','',text));
      if(i===0&&month===currentMonth)box.append(make('small','','mês em andamento'));else if(i===0&&p.activeDays){const [d,unit]=cfg.compare(s,p);box.append(make('small','',d>0?`↑ ${d} ${unit} vs ${p.monthName}`:d<0?`↓ ${-d} ${unit} vs ${p.monthName}`:`= ${p.monthName}`))}
      stats.append(box);
    });
    const cal=make('div','monthly-calendar');cal.setAttribute('aria-label','Dias com registro no mês');
    for(const l of ['D','S','T','Q','Q','S','S'])cal.append(make('b','',l));
    const [y,m]=month.split('-').map(Number);
    for(let i=0;i<new Date(y,m-1,1).getDay();i++)cal.append(make('span'));
    for(let d=1;d<=s.daysInMonth;d++){const e=s.days[month+'-'+String(d).padStart(2,'0')];cal.append(make('span',e?(e.protected?'done':'partial'):'',String(d)))}
    const line=cfg.line(s);
    card.replaceChildren(title,label,stats,...(line?[make('p','muted',line)]:[]),cal,make('p','muted small',cfg.legend));
  }
}
// Main shield card: today's movement summary next to the weather.
function renderHeroContext(todayActivities,todayMinutes){
  const longest=todayActivities.slice().sort((a,b)=>(Number(b.duration)||0)-(Number(a.duration)||0))[0];
  setText('heroWorkout',!todayActivities.length?`🏃 Nenhuma atividade hoje • meta de ${MOVEMENT_GOAL_MIN} min`
    :`${todayMinutes>=MOVEMENT_GOAL_MIN?'✅':'🏃'} ${activityLabels[longest.type]||longest.type}${longest.duration?' • '+Number(longest.duration)+' min':''}${todayActivities.length>1?` (+${todayActivities.length-1})`:''} • ${todayMinutes>=MOVEMENT_GOAL_MIN?'movimento concluído':todayMinutes+' de '+MOVEMENT_GOAL_MIN+' min hoje'}`);
  renderWeather();
}

// Android update notice (owner request, 21/11). The APK cannot warn people on 1.0.45, so
// the web app does it for Android visitors who can download the full APK.
let androidUpdate=null;
const ANDROID_UPDATE_URL=/^https:\/\/(tonysacramento\.github\.io\/escudo-fit-privacy\/|github\.com\/tonysacramento\/escudo-fit-privacy\/releases\/)/;
async function loadAndroidUpdate(){
  try{
    const response=await fetch('./update.json',{cache:'no-store'});
    if(!response.ok)return;
    const data=await response.json();
    const build=Number(data?.latestBuild);
    if(data?.available!==true||!Number.isInteger(build)||build<=0||!ANDROID_UPDATE_URL.test(String(data.updateUrl||'')))return;
    androidUpdate={
      build,
      version:String(data.latestVersion||'').slice(0,20),
      message:String(data.message||'').slice(0,240),
      changes:(Array.isArray(data.changes)?data.changes:[]).filter(item=>typeof item==='string'&&item.trim()).slice(0,6).map(item=>item.trim().slice(0,120)),
      url:String(data.updateUrl),
    };
    renderAndroidUpdate();
  }catch{/* Offline or no file: no notice. */}
}
function androidUpdateDismissed(build){try{return localStorage.getItem('escudo_android_update_dismissed')===String(build)}catch{return false}}
function renderAndroidUpdate(){
  const box=$('androidUpdateNotice');
  if(!box)return;
  if(androidUpdate)$('downloadAndroidFull').href=androidUpdate.url; // The download button always points to the latest APK.
  const isAndroid=/Android/i.test(navigator.userAgent||'');
  const show=!!androidUpdate&&isAndroid&&canDownloadAndroidFull()&&!androidUpdateDismissed(androidUpdate.build);
  box.classList.toggle('hidden',!show);
  if(!show)return;
  setText('androidUpdateTitle','NOVA VERSÃO DO APP ANDROID'+(androidUpdate.version?' — '+androidUpdate.version:''));
  setText('androidUpdateMessage',androidUpdate.message||'Baixe e instale a nova versão do Escudo Fit no seu Android.');
  const list=$('androidUpdateChanges');
  list.replaceChildren(...androidUpdate.changes.map(change=>{const item=document.createElement('li');item.textContent=change;return item}));
  $('androidUpdateLink').href=androidUpdate.url;
}
$('androidUpdateLater')?.addEventListener('click',()=>{
  if(androidUpdate){try{localStorage.setItem('escudo_android_update_dismissed',String(androidUpdate.build))}catch{}}
  renderAndroidUpdate();
});
function renderInstallAction(){
  const button=$('installButtonFloating');
  const standalone=window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
  const installed=standalone||pwaInstalledThisSession;
  const hidden=!auth?.user||(installed&&canInstallFullPwa());
  button.classList.toggle('hidden',hidden);
  $('installDescription').classList.toggle('hidden',!auth?.user);
  $('downloadAndroidFull').classList.toggle('hidden',!canDownloadAndroidFull());
  $('androidFullDescription').classList.toggle('hidden',!canDownloadAndroidFull());
  renderAndroidUpdate();
  setText('installDescription',canInstallFullPwa()
    ? installed?'Seu Escudo Fit Web já está instalado. Todos os seus escudos estão disponíveis aqui.'
      : installHelpRequested?'No menu ⋮ do Chrome, toque em Instalar e criar atalho. Se aparecer que o app já está instalado, escolha abrir o app. Em outros navegadores, procure Instalar aplicativo ou Adicionar à tela inicial.'
      : 'Tenha todos os seus escudos na tela inicial do celular.'
    : 'Baixe o aplicativo Android pela Google Play.');
  button.textContent=canInstallFullPwa()?'Instalar Escudo Fit Web':'Abrir Google Play';
}
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault();installPrompt=e;renderInstallAction();
});
$('installButtonFloating').addEventListener('click',async()=>{
  if(!auth?.user)return;
  if(!canInstallFullPwa()){window.location.assign(PLAY_STORE_URL);return}
  if(!installPrompt){installHelpRequested=true;renderInstallAction();return}
  const prompt=installPrompt;installPrompt=null;
  await prompt.prompt();await prompt.userChoice;
  renderInstallAction();
});
window.addEventListener('appinstalled',()=>{
  installPrompt=null;pwaInstalledThisSession=true;renderInstallAction();toast('Escudo Fit Web instalado');
});

// Browser reminders share the existing visible-page refresh timer. They have
// their own per-account local preferences and never schedule Android alarms.
const webReminderUI=window.EscudoFitWebReminders?.mount({
  getContext:()=>({
    authenticated:webAccessAllowed(),
    userId:auth?.user?.id||'',
    water:Number(state.water)||0,
    waterGoal:Number(state.waterGoal)||0,
    applications:state.applications,
    medication:state.treatment?.medication||'',
    entitlement:auth?.entitlement||null
  }),
  onToast:toast,
});
// Android can finish uploading after the Web's initial read. Keep a visible
// signed-in page current without requiring navigation or a manual button.
function refreshVisibleAccountHistory(){
  if(!accountUiReady||!webAccessAllowed()||document.visibilityState!=='visible')return;
  reconcileWebLocalDay(); // A new day must not inherit yesterday's completed water goal.
  webReminderUI?.tick();
  if(navigator.onLine===false)return;
  void hydrateAccountHistory({silent:true});
  hevyAutoSyncSoon();
}
window.addEventListener('focus',refreshVisibleAccountHistory);
window.addEventListener('online',refreshVisibleAccountHistory);
document.addEventListener('visibilitychange',refreshVisibleAccountHistory);
let accountHistoryPoll=null;
let entitlementPoll=null;
function startAccountHistoryPoll(){
  if(accountHistoryPoll===null)accountHistoryPoll=setInterval(refreshVisibleAccountHistory,30_000);
}
startAccountHistoryPoll();
window.addEventListener('pagehide',()=>{clearInterval(accountHistoryPoll);accountHistoryPoll=null;clearInterval(entitlementPoll);entitlementPoll=null});
window.addEventListener('pageshow',()=>{startAccountHistoryPoll();startEntitlementPoll();void refreshWebEntitlement();refreshVisibleAccountHistory()});

function refreshWebEntitlement(){
  if(!auth?.user)return Promise.resolve(false);
  if(entitlementCheckFlight)return entitlementCheckFlight;
  const accountId=auth.user.id;
  const task=(async()=>{
    try{
      const res=await authenticatedFetch('/entitlement/me');
      if(auth?.user?.id!==accountId)return false;
      if(!res.ok)throw new Error('ENTITLEMENT_UNAVAILABLE');
      const data=await res.json();
      if(!data?.mode)throw new Error('ENTITLEMENT_INVALID');
      if(auth?.user?.id!==accountId)return false;
      saveAuth({...auth,...(storedAuthFor(accountId)||{}),entitlement:data});
      entitlementVerified=true;
      if(webAccessDecision(data).allowed){
        if(!accountUiReady)showApp();else applyExperience(); // Never overwrite unsaved form drafts on plan revalidation.
        return true;
      }
      showWebAccessGate(webAccessDecision(data).reason);
      return false;
    }catch{
      if(auth?.user?.id!==accountId)return false;
      entitlementVerified=false;
      showWebAccessGate('VERIFY');
      return false;
    }
  })();
  entitlementCheckFlight=task;
  void task.finally(()=>{if(entitlementCheckFlight===task)entitlementCheckFlight=null});
  return task;
}

function startEntitlementPoll(){
  if(entitlementPoll!==null)return;
  entitlementPoll=setInterval(()=>{
    if(!auth?.user)return;
    // A trial must lock immediately when it expires, even with no network.
    if(entitlementVerified&&!webAccessDecision(auth.entitlement).allowed){
      showWebAccessGate('EXPIRED');
    }
    if(document.visibilityState==='visible'&&navigator.onLine!==false){
      void refreshWebEntitlement();
    }
  },60_000);
}
startEntitlementPoll();
window.addEventListener('focus',()=>{if(auth?.user)void refreshWebEntitlement()});
window.addEventListener('online',()=>{if(auth?.user)void refreshWebEntitlement()});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&auth?.user)void refreshWebEntitlement();
});
$('webSignupStart')?.addEventListener('click',()=>{void registerTrialFromGate()});
$('webAccessRetry').addEventListener('click',()=>{void refreshWebEntitlement()});
$('webAccessLogout').addEventListener('click',()=>{void switchGoogleAccount()});

if('serviceWorker'in navigator){
  let reloadingForWorker=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(reloadingForWorker)return;
    reloadingForWorker=true;
    // Let a token renewal finish first, or the renewed token would be lost on reload.
    Promise.resolve(refreshFlight?.promise).catch(()=>{}).finally(()=>location.reload());
  });
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
      .then(registration=>registration.update())
      .catch(()=>{});
  });
}

(async function boot(){
  if(weatherStore.on())void loadWeather();
  void loadAndroidUpdate();
  if(auth&&await validateStoredSession())showApp();
  else{if(auth)saveAuth(null);auth=null;showMarketing()}
})();

