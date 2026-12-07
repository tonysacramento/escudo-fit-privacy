import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

const html=readFileSync('app/index.html','utf8');
const js=readFileSync('app/app.js','utf8');
const contract=readFileSync('app/history-sync-contract.js','utf8');
const bridge=readFileSync('app/history-backup-bridge.js','utf8');
const reminders=readFileSync('app/web-reminders.js','utf8');
const pause=()=>new Promise(resolve=>setTimeout(resolve,55));

test('synthetic authenticated Web session renders all categories and posts two-way compatible records',async()=>{
  const dom=new JSDOM(html,{
    url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true,
  });
  const {window}=dom;
  try {
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',
    entitlement:{mode:'PREMIUM'}
  }));
  const now=Date.now()-10000;
  const date=new Date().toLocaleDateString('en-CA'); // current local synthetic day in CI
  const apiDate=/^\d{4}-\d{2}-\d{2}$/.test(date)?date:new Date().toISOString().slice(0,10);
  const payload={
    weights:[{id:'w1',weightKg:87.2,timestampMs:now,origin:'PROFILE'}],
    measurements:[{date:apiDate,waist:90,hips:95}],
    applications:[{id:'a1',appliedAtMs:now,applicationSite:'ABDOMEN_LEFT',scheduledDateIso:apiDate}],
    movement:[{date:apiDate,updatedAtMs:now,records:[{id:'mv1',activityType:'WALKING',durationMinutes:30,timestampMs:now}]}],
    nutrition:[{date:apiDate,updatedAtMs:now,meals:[{id:'ml1',mealType:'LUNCH',proteinG:22,timestampMs:now}]}],
    treatment:{medication:'MOUNJARO',updatedAtMs:now,treatmentStartDateIso:apiDate,history:[]},
    water:[{date:apiDate,consumedMl:500,updatedAtMs:now}],
  };
  const calls=[];
  let offline=false;
  let structuredHistory=payload;
  let backupSnapshot={revision:0,entries:[]};
  window.fetch=async(url,options={})=>{
    const path=String(url);
    calls.push({path,options});
    if(offline&&path.endsWith('/history/sync'))throw new Error('SIMULATED_NETWORK_OFFLINE');
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history'))data=structuredHistory;
    else if(path.endsWith('/history/backup'))data=backupSnapshot;
    else if(path.endsWith('/history/sync')){
      const patch=JSON.parse(options.body||'{}');
      if(Array.isArray(patch.nutrition)){
        const map=new Map((Array.isArray(structuredHistory.nutrition)?structuredHistory.nutrition:[]).map(day=>[day.date,day]));
        for(const day of patch.nutrition)map.set(day.date,day);
        structuredHistory={...structuredHistory,nutrition:[...map.values()]};
      }
      data={synced:true};
    }
    else throw new Error('Unexpected API path '+path);
    return {ok:true,status:200,json:async()=>data};
  };
  window.eval(contract);
  window.eval(bridge);
  window.eval(reminders);
  window.eval(js);
  await pause();
  const get=id=>window.document.getElementById(id);
  assert.ok(get('appExperience')&&!get('appExperience').classList.contains('hidden'),JSON.stringify({
    calls:calls.map(call=>call.path),
    auth:window.localStorage.getItem('escudofit_web_auth_v1'),
    marketing:get('marketingExperience')?.className,
    app:get('appExperience')?.className,
    login:get('loginStatus')?.textContent,
  }));
  assert.match(get('historySyncStatus').textContent,/1 pesos|1 peso/);
  assert.match(get('historySyncStatus').textContent,/1 aplicações/);
  assert.match(get('historySyncStatus').textContent,/1 refeições/);
  assert.match(get('historySyncStatus').textContent,/Nutrição recebida: API 1, backup 0/);
  assert.match(get('historySyncStatus').textContent,/1 tratamento/);
  assert.match(get('measurementHistoryList').textContent,/95/);
  assert.match(get('profileMeasurementSummary').textContent,/Cintura: 90 cm/);
  assert.match(get('profileMeasurementSummary').textContent,/Quadril: 95 cm/);
  assert.ok(window.document.querySelector('.quick-access [data-view-link="measurements"]'));
  assert.ok(window.document.querySelector('.profile-weight-card [data-view-link="measurements"]'));
  window.document.querySelector('.quick-access [data-view-link="measurements"]').click();
  assert.ok(window.document.querySelector('.app-view[data-view="measurements"].active'),
    'a página de Medidas deve estar acessível pelos atalhos');
  get('webHydrationEnabled').checked=true;
  get('webHydrationInterval').value='2';
  get('webHydrationStart').value='07:00';
  get('webHydrationEnd').value='22:00';
  get('webHydrationSave').click();
  await pause();
  assert.equal(JSON.parse(window.localStorage.getItem('escudofit_web_reminder_prefs_v1_qa-user')).hydration.enabled,true);
  get('webApplicationEnabled').checked=true;
  get('webApplicationFrequency').value='WEEKLY';
  get('webApplicationWeekday').value='2';
  get('webApplicationAnchor').value='2026-10-13';
  get('webApplicationTime').value='09:00';
  get('webApplicationSave').click();
  await pause();
  assert.equal(JSON.parse(window.localStorage.getItem('escudofit_web_reminder_prefs_v1_qa-user')).application.weekday,2);
  assert.match(get('movementHistoryList').textContent,/Caminhada/);
  assert.match(get('nutritionHistoryList').textContent,/22/);
  assert.match(get('treatmentHistoryList').textContent,/Mounjaro/);
  // The authenticated Web must use Android's DAILY shield semantics.
  assert.equal(get('movementCount').textContent,'1');
  assert.equal(get('stepsPct').textContent,'100%', 'manual steps are not the movement shield');
  assert.equal(get('nutritionCount').textContent,'1 de 5');
  assert.equal(get('proteinPct').textContent,'20%', 'the meal goal, not grams, controls this shield');
  assert.equal(window.document.querySelectorAll('.nav-track .nav-item').length,4);
  assert.equal(window.document.querySelectorAll('.shield-list > .shield-card').length,4);
  assert.equal(window.document.querySelectorAll('.app-view[data-view="nutrition"]').length,1);
  assert.equal(window.document.querySelectorAll('.app-view[data-view="weight"]').length,1);


  // Real regression: a single Web meal is already displayed, then Android
  // uploads its two older meals on that same calendar day.
  structuredHistory={
    ...payload,
    nutrition:[{
      date:apiDate,updatedAtMs:now,
      meals:[
        {id:'ml1',mealType:'LUNCH',proteinG:22,timestampMs:now},
        {id:'android-a',mealType:'BREAKFAST',proteinG:16,timestampMs:now-1000},
        {id:'android-b',mealType:'DINNER',proteinG:28,timestampMs:now-500},
      ],
    }],
  };
  get('refreshHistoryButton').click();
  await pause();
  assert.match(get('historySyncStatus').textContent,/3 refeições/);
  assert.match(get('nutritionHistoryList').textContent,/16/);
  assert.match(get('nutritionHistoryList').textContent,/28/);
  assert.match(get('nutritionHistoryList').textContent,/22/);

  structuredHistory={...structuredHistory,nutrition:[{
    ...structuredHistory.nutrition[0],updatedAtMs:now+500,
    meals:[...structuredHistory.nutrition[0].meals,
      {id:'android-late',mealType:'SNACK',proteinG:11,timestampMs:now-250}],
  }]};
  get('nutritionMealType').value='DINNER';
  get('nutritionMealProtein').value='25';
  get('nutritionMealDescription').value='Jantar QA';
  get('nutritionAddMeal').click();
  await pause();
  const meals=calls.filter(c=>c.path.endsWith('/history/sync'))
    .map(c=>JSON.parse(c.options.body||'{}')).filter(x=>x.nutrition);
  assert.ok(meals.length>=1,'Web should POST nutrition');
  assert.equal(meals.at(-1).nutrition[0].meals.at(-1).proteinG,25);
  assert.ok(meals.at(-1).nutrition[0].meals.some(meal=>meal.id==='android-late'));
  assert.equal(meals.at(-1).nutrition[0].meals.length,5);

  get('treatmentMedication').value='WEGOVY';
  get('treatmentDose').value='registro do usuário';
  get('treatmentStart').value=apiDate;
  get('saveTreatment').click();
  await pause();
  const treatments=calls.filter(c=>c.path.endsWith('/history/sync'))
    .map(c=>JSON.parse(c.options.body||'{}')).filter(x=>x.treatment);
  assert.ok(treatments.length>=1,'Web should POST treatment');
  assert.equal(treatments.at(-1).treatment.medication,'WEGOVY');
  assert.equal(window.localStorage.getItem('escudofit_history_outbox_v1_qa-user'),'[]');

  // Old Android versions may have uploaded a backup but no structured history.
  structuredHistory={};
  const backupDate=new Date(Date.parse(apiDate+'T12:00:00.000Z')-86400000).toISOString().slice(0,10);
  backupSnapshot={
    revision:4,
    entries:[
      {key:'weight_history',value:JSON.stringify([{id:'only-in-backup',weightKg:72.3,timestampMs:now,origin:'PROFILE'}])},
      {key:'body_measurements_v1',value:JSON.stringify([{date:backupDate,waist:78,hips:97}])},
      {key:'dose_records_history',value:JSON.stringify([{id:'only-backup-dose',appliedAtMs:now,applicationSite:'ARM_RIGHT'}])},
      {key:'movement:'+backupDate,value:JSON.stringify({updatedAtMs:now,records:[{id:'bk-move',activityType:'WALKING',timestampMs:now}]})},
      {key:'nutrition:'+backupDate,value:JSON.stringify({updatedAtMs:now,meals:[{id:'bk-meal-1',mealType:'LUNCH',proteinG:33,timestampMs:now},{id:'bk-meal-2',mealType:'DINNER',proteinG:19,timestampMs:now}]})},
      {key:'water:'+backupDate,value:JSON.stringify({updatedAtMs:now,consumedMl:910})},
    ]
  };
  get('refreshHistoryButton').click();
  await pause();
  assert.ok(get('historySyncStatus').textContent.includes('Backup 200 (revisão 4, 6 conjuntos armazenados; 6 de histórico interpretados pela Web'));
  assert.match(get('weightHistory').textContent,/72,3/);
  assert.match(get('waterHistoryList').textContent,/910/);
  assert.match(get('applicationHistory').textContent,/Braço direito/);
  assert.match(get('nutritionHistoryList').textContent,/33/);
  assert.match(get('nutritionHistoryList').textContent,/19/);
  assert.match(get('historySyncStatus').textContent,/Nutrição recebida: API 0, backup 2/);

  backupSnapshot={revision:0,entries:[]};
  get('refreshHistoryButton').click();
  await pause();
  assert.match(get('historySyncStatus').textContent,/Nutrição recebida: API 0, backup 0|Nutrição ausente na conta: API 0, backup 0/);
  // Local browser data remains preserved; zero remote sources cannot erase it.
  assert.match(get('nutritionHistoryList').textContent,/33/);

  offline=true;
  get('waterReset').click();
  await pause();
  assert.equal(JSON.parse(window.localStorage.getItem('escudofit_history_outbox_v1_qa-user')||'[]').length,1,
    'offline update is queued per account');
  offline=false;
  get('refreshHistoryButton').click();
  await pause();
  assert.equal(window.localStorage.getItem('escudofit_history_outbox_v1_qa-user'),'[]',
    'pending Web write is retried before reading account history');
  } finally {
    dom.window.close();
  }
});


async function liveSession({mode='PREMIUM',failure='',savedStorage,validationGate,onBoot}={}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
  const session={user:{id:'live-user',email:'live@example.invalid'},access_token:'access',refresh_token:'refresh',entitlement:{mode,isActive:true,expiresAt:mode==='TRIAL_14D'?new Date(Date.now()+14*86400000).toISOString():null}};
  w.localStorage.setItem('escudofit_web_auth_v1',savedStorage||JSON.stringify(session));
  const timers=new Map();let next=0;
  w.setInterval=(fn,ms)=>{const id=++next;timers.set(id,{fn,ms});return id};
  w.clearInterval=id=>timers.delete(id);
  let remote={};let reads=0;let refreshed=0;let block=null;
  const response=(status,data={})=>({status,ok:status>=200&&status<300,json:async()=>data});
  w.fetch=async(url)=>{
    const path=String(url);
    if(failure==='offline')throw Error('offline');
    if(path.endsWith('/auth/refresh')){refreshed++;return failure==='revoked'?response(401):response(200,{access_token:'new-access',refresh_token:'new-refresh'})}
    if(path.endsWith('/entitlement/me'))return response(200,session.entitlement);
    if(path.endsWith('/me')){
      if(validationGate)await validationGate;
      if(failure==='outage')return response(503);
      if((failure==='expired'&&!refreshed)||failure==='revoked')return response(401);
      return response(200,{user:session.user});
    }
    if(path.endsWith('/history')){reads++;if(block)await block;return response(200,remote)}
    if(path.endsWith('/history/backup'))return response(200,{revision:0,entries:[]});
    return response(200);
  };
  w.eval(contract);w.eval(bridge);w.eval(reminders);w.eval(js);onBoot?.(w);await pause();
  return {dom,w,timers,session,reads:()=>reads,refreshed:()=>refreshed,setRemote:value=>remote=value,block:value=>block=value,
    tick:async()=>{for(const t of timers.values())if(t.ms===30000)t.fn();await pause()}};
}

test('Web shows the Android Health Connect step total for today only, read-only',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const now=Date.now(),date=w.eval('localDayKey()');
    const card=()=>w.document.getElementById('movementDeviceSteps');
    assert.equal(card().classList.contains('hidden'),true,'no device steps yet');
    h.setRemote({steps:[{date:'2000-01-01',steps:9999,updatedAtMs:now-86400000},{date,steps:1450,updatedAtMs:now}]});
    for(const t of h.timers.values())t.fn();w.dispatchEvent(new w.Event('focus'));await pause();await pause();
    assert.equal(card().classList.contains('hidden'),false);
    assert.match(card().textContent,/1\.450 passos no celular/);
    assert.match(w.document.getElementById('activityDeviceSteps').textContent,/1\.450 passos no celular/);
    assert.doesNotMatch(card().textContent,/9\.999/);
    // An older reading never replaces a newer one; manual Web steps stay separate.
    h.setRemote({steps:[{date,steps:300,updatedAtMs:now-60000}]});
    for(const t of h.timers.values())t.fn();w.dispatchEvent(new w.Event('focus'));await pause();
    assert.match(card().textContent,/1\.450 passos/);
    assert.equal(w.document.getElementById('activityStepsInput'),null);
    // APK 1.0.46 also sends the distance and calories it shows: the Web repeats them.
    h.setRemote({steps:[{date,steps:1334,updatedAtMs:now+60000,distanceKm:0.9,activityKcal:49}]});
    for(const t of h.timers.values())t.fn();w.dispatchEvent(new w.Event('focus'));await pause();
    assert.match(card().textContent,/1\.334 passos no celular • ≈ 49 kcal/);
    assert.doesNotMatch(card().textContent,/km/);
  }finally{h.w.close()}
});

test('visible Web imports delayed Android movement, nutrition and water without navigation; preserves drafts and avoids overlap',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const now=Date.now(),date=w.eval('localDayKey()');
    h.setRemote({movement:[{date,updatedAtMs:now,records:[{id:'delayed-move',activityType:'FUNCTIONAL',durationMinutes:7,timestampMs:now}]}],nutrition:[{date,updatedAtMs:now,meals:[{id:'delayed-meal',mealType:'BREAKFAST',proteinG:21,timestampMs:now}]}],water:[{date,consumedMl:700,updatedAtMs:now}]});
    w.document.getElementById('profileName').value='Texto ainda não salvo';
    w.document.getElementById('profileName').dispatchEvent(new w.Event('input',{bubbles:true}));
    let release;h.block(new Promise(resolve=>release=resolve));const before=h.reads();
    for(const t of h.timers.values())t.fn();w.dispatchEvent(new w.Event('focus'));w.dispatchEvent(new w.Event('online'));
    await pause();assert.equal(h.reads(),before+1);release();h.block(null);await pause();
    assert.match(w.document.getElementById('movementHistoryList').textContent,/Funcional/);
    assert.match(w.document.getElementById('nutritionHistoryList').textContent,/21/);
    assert.equal(w.document.getElementById('waterMl').textContent,'700 ml');
    assert.equal(w.document.getElementById('profileName').value,'Texto ainda não salvo');
    const count=h.reads();Object.defineProperty(w.document,'visibilityState',{configurable:true,value:'hidden'});await h.tick();assert.equal(h.reads(),count);
    Object.defineProperty(w.document,'visibilityState',{configurable:true,value:'visible'});
    Object.defineProperty(w.navigator,'onLine',{configurable:true,value:false});await h.tick();assert.equal(h.reads(),count);
    for(let i=0;i<3;i++){w.dispatchEvent(new w.Event('pagehide'));assert.equal(h.timers.size,0);w.dispatchEvent(new w.Event('pageshow'));assert.equal(h.timers.size,2)}
    await pause(); // Let last simulated PWA resume finish its entitlement/history requests before JSDOM closes.
  }finally{h.dom.window.close()}
});

test('weight evolution reads eight synced daily weights in Profile and Weight without losing history',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const days=[
      ['2026-08-26',106.7],['2026-09-04',104.5],['2026-09-17',101.6],
      ['2026-09-25',101.6],['2026-10-01',100.7],['2026-10-04',100.7],
      ['2026-10-07',100.7],['2026-10-08',100.7]
    ];
    const weight=(day,kg,hour=12)=>({
      id:'weight-'+day+'-'+hour,
      weightKg:kg,
      timestampMs:Date.parse(day+'T'+String(hour).padStart(2,'0')+':00:00Z'),
      origin:'PROFILE'
    });
    h.setRemote({weights:[
      ...days.map(([day,kg])=>weight(day,kg)),
      weight('2026-10-08',150,8), // Earlier same-day reading must not distort chart.
      {...weight('2026-09-04',499),id:'invalid-weight'} // Out-of-range reading must not enter chart.
    ]});
    w.document.getElementById('refreshHistoryButton').click();
    await pause();
    for(const id of ['weightChartFull','weightChartProfile']){
      const root=w.document.getElementById(id);
      assert.equal(root.querySelectorAll('circle.weight-chart-point').length,8,id+' one latest reading per day');
      assert.match(root.textContent,/100,7 kg/);
      assert.match(root.textContent,/-6,0 kg/);
      assert.match(root.textContent,/Desde o último peso/);
      assert.match(root.querySelector('.weight-chart-summary').className,/with-compare/);
      assert.match(root.textContent,/0,0 kg[\s\S]*vs\. 07\/10/,id+' no change since the previous reading');
      assert.match(root.querySelector('svg').getAttribute('aria-label'),/Evolução do peso de 106,7 kg/);
    }
    assert.match(w.document.getElementById('weightHistory').textContent,/106,7/,'all daily history visible');
    assert.equal(w.document.getElementById('lastWeight').textContent,'100,7 kg');
    w.document.getElementById('weightInput').value='99.3';
    w.document.getElementById('addWeight').click();
    await pause();
    assert.match(w.document.getElementById('weightChartProfile').textContent,/99,3 kg/,'new weight refreshes chart');
    assert.match(w.document.getElementById('weightChartProfile').textContent,/-1,4 kg[\s\S]*vs\. 08\/10/,'difference to the previous reading');
    assert.ok(w.document.getElementById('weightChartProfile').querySelector('.weight-chart-delta.down'));
  } finally {h.dom.window.close()}
});

test('weight chart shows an empty state and single-point state without inventing data',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const root=w.document.getElementById('weightChartFull');
    assert.match(root.textContent,/Ainda não há registros/);
    assert.equal(root.querySelectorAll('circle').length,0);
    w.localStorage.setItem('escudofit_web_user_v2_live-user',JSON.stringify({
      weights:[{id:'single',value:82.6,at:'2026-10-08T12:00:00Z'}]
    }));
    w.eval('showApp()');
    await pause(); // Wait for the second account-history hydration before tearing down JSDOM.
    assert.equal(root.querySelectorAll('circle.weight-chart-point').length,1);
    assert.match(root.textContent,/82,6 kg/);
    assert.match(root.textContent,/Registre outro dia/);
    assert.doesNotMatch(root.textContent,/Desde o último peso/,'one reading has nothing to compare');
    assert.doesNotMatch(root.innerHTML,/NaN|Infinity/);
  } finally {h.dom.window.close()}
});

test('weight chart includes earliest lifetime reading even when more than twelve dates exist',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const weights=Array.from({length:18},(_,i)=>{
      const date='2026-09-'+String(i+1).padStart(2,'0');
      return {id:'journey-'+i,weightKg:110-i*0.5,
        timestampMs:Date.parse(date+'T12:00:00Z'),origin:'PROFILE'};
    });
    h.setRemote({weights});
    w.document.getElementById('refreshHistoryButton').click();
    await pause();
    for(const id of ['weightChartFull','weightChartProfile']){
      const root=w.document.getElementById(id);
      // Bars show the 8 most recent days; summary and variation keep the lifetime baseline.
      assert.equal(root.querySelectorAll('circle.weight-chart-point').length,8);
      assert.equal(root.querySelectorAll('g.weight-bar rect').length,8);
      assert.equal(root.querySelectorAll('g.weight-bar.latest').length,1);
      assert.equal(root.querySelector('polyline.weight-chart-line').getAttribute('points').split(' ').length,8);
      assert.match(root.textContent,/registros mais recentes/);
      assert.match(root.textContent,/Início da jornada/);
      assert.match(root.textContent,/110,0 kg/);
      assert.match(root.textContent,/101,5 kg/);
      assert.match(root.textContent,/-8,5 kg/);
      assert.match(root.textContent,/-0,5 kg[\s\S]*vs\. 17\/09/);
      assert.match(root.textContent,/Histórico completo/);
      const svg=root.querySelector('svg');
      assert.match(svg.getAttribute('aria-label'),/Evolução do peso de 110,0 kg em 01\/09/);
      assert.match(svg.querySelector('circle.weight-chart-point.first title').textContent,/11\/09: 105,0 kg/);
      assert.match(svg.querySelector('circle.weight-chart-point.latest title').textContent,/18\/09: 101,5 kg/);
    }
    // The detailed list may stay concise, but it must not redefine the
    // initial lifetime baseline used for the chart and total variation.
    assert.equal(w.document.querySelectorAll('#weightHistory .history-row').length,12);
  }finally{h.dom.window.close()}
});

for(const mode of ['VIP_LIFETIME','PREMIUM','TRIAL_14D','FREE'])test('installation follows '+mode+' account and requires signed-in session',async()=>{
  const h=await liveSession({mode});const {w}=h;
  try{
    if(mode==='FREE'){
      assert.equal(w.document.getElementById('webAccessGate').classList.contains('hidden'),false);
      assert.equal(w.document.getElementById('appExperience').classList.contains('hidden'),true);
      assert.equal(w.eval('canInstallFullPwa()'),false);
      w.document.getElementById('webAccessLogout').click();await pause();
      assert.equal(w.localStorage.getItem('escudofit_web_auth_v1'),null);
      return;
    }
    let prompted=0;const event=new w.Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{prompted++};event.userChoice=Promise.resolve({outcome:'accepted'});w.dispatchEvent(event);
    const button=w.document.getElementById('installButtonFloating');assert.equal(button.classList.contains('hidden'),false);assert.equal(event.defaultPrevented,true);
    assert.match(button.textContent,/^Instalar Escudo Fit Web$/);button.click();await pause();assert.equal(prompted,1);
    assert.equal(w.document.getElementById('profilePlan').textContent,mode==='PREMIUM'?'Premium':mode==='VIP_LIFETIME'?'Vitalício':'Teste grátis');
    if(mode==='TRIAL_14D')assert.equal(w.document.getElementById('downloadAndroidFull').classList.contains('hidden'),true);
    w.document.getElementById('logoutButton').click();await pause();assert.equal(w.localStorage.getItem('escudofit_web_auth_v1'),null);assert.equal(button.classList.contains('hidden'),true);
  }finally{w.close()}
});

for(const failure of ['offline','outage','expired','revoked'])test('PWA reopen session: '+failure,async()=>{
  const h=await liveSession({failure});
  try{
    const retained=failure!=='revoked';
    assert.equal(!!h.w.localStorage.getItem('escudofit_web_auth_v1'),retained);
    assert.equal(h.w.document.getElementById('appExperience').classList.contains('hidden'),failure==='offline'||failure==='outage'||failure==='revoked');
    if(failure==='offline'||failure==='outage')assert.equal(h.w.document.getElementById('webAccessGate').classList.contains('hidden'),false);
    if(failure==='expired'){assert.equal(h.refreshed(),1);assert.equal(JSON.parse(h.w.localStorage.getItem('escudofit_web_auth_v1')).access_token,'new-access')}
  }finally{h.w.close()}
});


test('opening a saved session never flashes marketing while validation is pending',async()=>{
  let release;const validationGate=new Promise(resolve=>release=resolve);
  const h=await liveSession({validationGate,onBoot:w=>{
    assert.equal(w.document.getElementById('marketingExperience').classList.contains('hidden'),true);
    assert.equal(w.document.getElementById('sessionLoading').classList.contains('hidden'),false);
    release();
  }});
  try{
    assert.equal(h.w.document.getElementById('sessionLoading').classList.contains('hidden'),true);
    assert.equal(h.w.document.getElementById('appExperience').classList.contains('hidden'),false);
    const intro=h.w.document.getElementById('brandIntro');
    assert(!intro||intro.dataset.leaving==='1','brand opening is dismissed as soon as the app is ready');
  }finally{h.w.close()}
});

test('installation guidance persists and installed PWA explains its state',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const button=w.document.getElementById('installButtonFloating');
    button.click();await h.tick();
    assert.match(w.document.getElementById('installDescription').textContent,/Instalar e criar atalho/);
    w.matchMedia=()=>({matches:true});w.eval('renderInstallAction()');
    assert.equal(button.classList.contains('hidden'),true);
    assert.equal(w.document.getElementById('installDescription').classList.contains('hidden'),false);
    assert.match(w.document.getElementById('installDescription').textContent,/já está instalado/);
  }finally{w.close()}
});

for(const mode of ['VIP_LIFETIME','PREMIUM','FREE'])test('plan '+mode+' selects Application navigation and Android distribution without treatment',async()=>{
  const h=await liveSession({mode});const {w}=h;
  try{
    if(mode==='FREE'){
      assert.equal(w.document.getElementById('webAccessGate').classList.contains('hidden'),false);
      assert.equal(w.document.getElementById('appExperience').classList.contains('hidden'),true);
      assert.equal(w.document.getElementById('downloadAndroidFull').classList.contains('hidden'),true);
      w.document.getElementById('webAccessLogout').click();await pause();
      assert.equal(w.localStorage.getItem('escudofit_web_auth_v1'),null);
      return;
    }
    const full=true;
    assert.equal(w.document.getElementById('navMedication').classList.contains('hidden'),false);
    assert.equal(w.document.getElementById('medicationDashboardCard').classList.contains('hidden'),!full);
    assert.equal(w.document.getElementById('downloadAndroidFull').classList.contains('hidden'),!full);
    if(full){
      w.document.getElementById('navMedication').click();
      assert.equal(w.document.querySelector('[data-view="applications"]').classList.contains('active'),true);
      assert.equal(w.document.getElementById('downloadAndroidFull').href,'https://github.com/tonysacramento/escudo-fit-privacy/releases/download/v46-full-qa/escudo-fit-v46-full.apk');
      w.matchMedia=()=>({matches:true});w.eval('renderInstallAction()');
      assert.equal(w.document.getElementById('installButtonFloating').classList.contains('hidden'),true);
      assert.equal(w.document.getElementById('downloadAndroidFull').classList.contains('hidden'),false,'native download remains available inside installed PWA');
    }
    w.document.getElementById('logoutButton').click();await pause();
    assert.equal(w.document.getElementById('downloadAndroidFull').classList.contains('hidden'),true);
  }finally{w.close()}
});

test('PWA name and startup use approved unmodified V43 artwork',()=>{
  const manifest=JSON.parse(readFileSync('app/manifest.webmanifest','utf8'));
  assert.equal(manifest.name,'Escudo Fit Web');assert.equal(manifest.short_name,'Escudo Fit Web');
  assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./');
  // Chrome splash: transparent shield (purpose any) on #0F2B33, like the APK native splash.
  assert.equal(manifest.background_color,'#0F2B33');
  assert.deepEqual(manifest.icons.map(i=>[i.src,i.purpose]),[['./brand-mark-approved-v44.png','any'],['./icon-maskable-v45.png','maskable']]);
  assert.ok(existsSync('app/brand-splash-v45.png'));assert.ok(existsSync('app/icon-maskable-v45.png'));
  // Opening matches the Android APK: shield only (no wordmark), then "Preparando seu escudo...".
  assert.match(html,/id="brandIntro"[^>]*aria-hidden="true">\s*<img src="\.\/brand-splash-v45\.png"/);
  assert.match(html,/Preparando seu escudo\.\.\./);
  assert.match(html,/theme-color" content="#0F2B33"/);
  assert.match(html,/Instalar Escudo Fit Web/);
});

test('outbox persists immediately, serializes poll/save and retries pending meals',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const now=Date.now(),date=w.eval('localDayKey()');
    let remote={nutrition:[]},release,calls=0,offline=true;
    const original=w.fetch;
    w.fetch=async(url,options={})=>{
      if(String(url).endsWith('/history'))return {ok:true,status:200,json:async()=>remote};
      if(String(url).endsWith('/history/sync')){
        calls++;
        if(offline)throw Error('offline');
        await new Promise(resolve=>release=resolve);
        remote=JSON.parse(options.body);
        return {ok:true,status:200,json:async()=>({synced:true})};
      }
      return original(url,options);
    };
    w.patch={nutrition:[{date,updatedAtMs:now,meals:[{id:'pending-25',mealType:'LUNCH',proteinG:25,timestampMs:now}]}]};
    const saved=w.eval('syncHistoryPatch(window.patch)');
    assert.equal(w.eval('loadHistoryOutbox().length'),1);
    assert.equal(await saved,false);
    offline=false;calls=0;
    const first=w.eval('flushPendingHistory()'),second=w.eval('flushPendingHistory()');
    assert.equal(first,second);
    await pause();assert.equal(calls,1);release();assert.equal(await first,true);
    assert.equal(w.eval('loadHistoryOutbox().length'),0);
    assert.match(w.document.getElementById('nutritionSaved').textContent,/sincronizada/);
    assert.equal(remote.nutrition[0].meals[0].id,'pending-25');
  }finally{w.close()}
});

test('account switch during POST never clears another accounts pending entries',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    let release;const original=w.fetch;
    w.fetch=async(url,options)=>{
      if(String(url).endsWith('/history/sync')){
        await new Promise(resolve=>release=resolve);
        return {ok:true,status:200,json:async()=>({synced:true})};
      }
      return original(url,options);
    };
    const attempt=w.eval('syncHistoryPatch({water:[{date:localDayKey(),consumedMl:200,updatedAtMs:Date.now()}]})');
    await pause();
    w.eval("saveAuth({user:{id:'other'},access_token:'other-token',entitlement:{mode:'PREMIUM'}});storeHistoryOutbox([{id:'keep',payload:{}}])");
    release();assert.equal(await attempt,false);
    assert.equal(w.eval('loadHistoryOutbox()[0].id'),'keep');
    assert.equal(JSON.parse(w.localStorage.getItem('escudofit_history_outbox_v1_live-user')).length,1);
  }finally{w.close()}
});

test('stalled response body is aborted so history polling can recover',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const timers=[];const originalSet=w.setTimeout;
    w.setTimeout=(fn,ms)=>{if(ms===30000){timers.push(fn);return 999}return originalSet(fn,ms)};
    w.fetch=async(url,{signal})=>({ok:true,status:200,json:()=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))))});
    const task=w.eval("apiFetch('/history')"),rejected=assert.rejects(task,/aborted/);
    await pause();timers[0]();await rejected;
  }finally{w.close()}
});

test('pending water entries go together; a rejected water post does not block meals and is kept for retry',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const now=Date.now(),date=w.eval('localDayKey()');
    let remote={nutrition:[]},waterPosts=0;
    const original=w.fetch;
    w.fetch=async(url,options={})=>{
      if(String(url).endsWith('/history'))return {ok:true,status:200,json:async()=>remote};
      if(String(url).endsWith('/history/sync')){
        const body=JSON.parse(options.body);
        if(body.water){waterPosts++;return {ok:false,status:400,json:async()=>({code:'HISTORY_WATER_INVALID'})}}
        remote=body;return {ok:true,status:200,json:async()=>({synced:true})};
      }
      return original(url,options);
    };
    w.entries=[{id:'water-bad',payload:{water:[{date,consumedMl:-1,updatedAtMs:now}]}},
      {id:'water-later',payload:{water:[{date,consumedMl:200,updatedAtMs:now+1}]}},
      {id:'meal-good',payload:{nutrition:[{date,updatedAtMs:now,meals:[{id:'lunch-25',mealType:'LUNCH',proteinG:25,timestampMs:now}]}]}}];
    w.eval('storeHistoryOutbox(window.entries)');
    assert.equal(await w.eval('flushPendingHistory()'),false);
    assert.equal(waterPosts,1);
    assert.equal(remote.nutrition[0].meals[0].id,'lunch-25');
    // The newer value for the same day supersedes the invalid one: a single water entry stays queued for retry.
    const kept=JSON.parse(w.eval('JSON.stringify(loadHistoryOutbox())'));
    assert.deepEqual(kept.map(x=>x.id),['water-later']);
    assert.equal(kept[0].payload.water.length,1);
    assert.equal(kept[0].payload.water[0].consumedMl,200);
  }finally{w.close()}
});

async function missedSession(){
  const h=await liveSession();const {w}=h;
  const day=n=>w.eval('localDayKey(new Date(Date.now()+('+n+')*86400000))');
  const anchor=day(-35),weekday=new Date(anchor+'T12:00:00').getDay();
  w.localStorage.setItem('escudofit_web_reminder_prefs_v1_live-user',JSON.stringify({
    application:{enabled:false,frequency:'WEEKLY',weekday,intervalDays:7,anchor,time:'09:00'}}));
  // First dose registered on the reference date, then only the most recent week.
  const apps=[anchor,day(-7)].map((d,i)=>({id:'a'+i,appliedAtMs:Date.parse(d+'T12:00:00'),applicationSite:'ABDOMEN_LEFT',scheduledDateIso:d}));
  h.setRemote({applications:apps});
  const posted=[];const base=w.fetch;
  w.fetch=async(url,options={})=>{if(options.body&&String(options.body).includes('applications'))posted.push(JSON.parse(options.body));return base(url,options);};
  w.document.getElementById('refreshHistoryButton').click();await pause();
  return {h,w,missed:[day(-28),day(-21),day(-14)],posted};
}
const stored=w=>JSON.parse(w.localStorage.getItem('escudofit_web_user_v2_live-user')).applications;
const br=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);

test('applications skipped since the first dose are listed and inserted together with their own dates',async()=>{
  const {h,w,missed,posted}=await missedSession();
  try{
    const card=w.document.getElementById('missedApplicationCard');
    assert.equal(card.hidden,false);
    const text=w.document.getElementById('missedApplicationText').textContent;
    assert.match(text,/^3 aplicações previstas entre/);assert(text.includes(br(missed[0]))&&text.includes(br(missed[2])));
    w.document.getElementById('missedApplicationYes').click();
    assert.equal(w.document.getElementById('missedApplicationForm').hidden,false);
    assert.equal(w.document.getElementById('missedApplicationAsk').hidden,true);
    const rows=[...w.document.querySelectorAll('.missed-application-row')];
    assert.deepEqual(rows.map(r=>r.dataset.missedDate),missed);
    const dateOf=r=>r.querySelector('[data-missed-day]');
    assert(dateOf(rows[0]).min<missed[0]&&dateOf(rows[0]).max>missed[0],'a few days of tolerance');
    rows[1].querySelector('[data-missed-include]').checked=false;
    rows[1].querySelector('[data-missed-include]').dispatchEvent(new w.Event('change',{bubbles:true}));
    assert.match(w.document.getElementById('missedApplicationConfirm').textContent,/REGISTRAR 2 APLICAÇÕES/);
    rows[0].querySelector('[data-missed-site]').value='THIGH_RIGHT';
    w.document.getElementById('missedApplicationConfirm').click();await pause();await pause();
    for(const d of [missed[0],missed[2]]){
      const saved=stored(w).find(a=>a.scheduledDateIso===d);
      assert(saved,'retroactive entry for '+d);assert.equal(new Date(saved.at).getTime(),Date.parse(d+'T12:00:00'));
    }
    assert.equal(stored(w).find(a=>a.scheduledDateIso===missed[0]).siteCode,'THIGH_RIGHT');
    assert.equal(stored(w).find(a=>a.scheduledDateIso===missed[2]).siteCode,'UNSPECIFIED');
    assert(!stored(w).some(a=>a.scheduledDateIso===missed[1]),'unchecked date is not invented');
    const body=JSON.stringify(posted);
    assert(body.includes('"scheduledDateIso":"'+missed[0]+'"')&&body.includes('"scheduledDateIso":"'+missed[2]+'"'),'synced to the account');
    assert.equal(card.hidden,true,'unchecked date is not asked again');
    assert.match(w.document.getElementById('applicationSaved').textContent,/2 aplicações retroativas/);
  }finally{h.dom.window.close()}
});

test('declining stops asking for those dates; out-of-cycle and duplicated days are refused',async()=>{
  const {h,w,missed}=await missedSession();
  try{
    w.document.getElementById('missedApplicationYes').click();
    const rows=[...w.document.querySelectorAll('.missed-application-row')];
    rows[0].querySelector('[data-missed-day]').value=w.eval('localDayKey()');
    w.document.getElementById('missedApplicationConfirm').click();await pause();
    assert.match(w.document.getElementById('missedApplicationStatus').textContent,/deve ficar entre/);
    rows[0].querySelector('[data-missed-day]').value=missed[0];
    rows[1].querySelector('[data-missed-day]').value=missed[0];
    rows[1].querySelector('[data-missed-day]').min=missed[0];
    w.document.getElementById('missedApplicationConfirm').click();await pause();
    assert.match(w.document.getElementById('missedApplicationStatus').textContent,/Já existe uma aplicação em/);
    assert(!stored(w).some(a=>missed.includes(a.scheduledDateIso)),'nothing saved on refusal');
    w.document.getElementById('missedApplicationCancel').click();
    w.document.getElementById('missedApplicationNo').click();
    assert.equal(w.document.getElementById('missedApplicationCard').hidden,true);
    const prefs=JSON.parse(w.localStorage.getItem('escudofit_web_reminder_prefs_v1_live-user'));
    assert(missed.every(d=>prefs.missedDismissed[d]));
  }finally{h.dom.window.close()}
});

test('weights keep two decimals in chart, summary and history list',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    h.setRemote({weights:[{id:'w1',weightKg:101.55,timestampMs:Date.parse('2026-09-17T12:00:00Z'),origin:'PROFILE'},
      {id:'w2',weightKg:98.65,timestampMs:Date.parse('2026-11-08T12:00:00Z'),origin:'PROFILE'}]});
    w.document.getElementById('refreshHistoryButton').click();await pause();
    const chart=w.document.getElementById('weightChartProfile').textContent;
    assert.match(chart,/98,65 kg/);assert.match(chart,/101,55/);assert.match(chart,/-2,9 kg/);
    assert.match(w.document.getElementById('weightHistory').textContent,/98,65 kg/);
    assert.equal(w.document.getElementById('weightInput').getAttribute('step'),'0.01');
  }finally{h.dom.window.close()}
});

test('home shows the welcome greeting with the first name and photo, never the e-mail',async()=>{
  const {JSDOM}=require('jsdom');
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({user:{id:'u1',email:'camila.souza@example.invalid',name:'Camila Souza',picture:'https://lh3.example/photo.jpg'},access_token:'a',refresh_token:'r',entitlement:{mode:'PREMIUM'}}));
  w.fetch=async url=>({ok:true,status:200,json:async()=>(/entitlement/.test(String(url))?{mode:'PREMIUM',isActive:true,expiresAt:null}:/\/me$/.test(String(url))?{user:{id:'u1',email:'camila.souza@example.invalid',name:'Camila Souza',picture:'https://lh3.example/photo.jpg'}}:/\/history\/backup/.test(String(url))?{revision:0,entries:[]}:{})});
  try{
    w.eval(contract);w.eval(bridge);w.eval(reminders);w.eval(js);for(let i=0;i<40&&w.document.getElementById("welcomeTitle").textContent==="Olá!";i++)await new Promise(r=>setTimeout(r,50));
    assert.equal(w.document.getElementById('welcomeTitle').textContent,'Olá, Camila!');
    assert.match(w.document.querySelector('.welcome-row p').textContent,/Vamos continuar com a sua rotina hoje\?/);
    assert.equal(w.document.getElementById('welcomeAvatar').getAttribute('src'),'https://lh3.example/photo.jpg');
    assert.doesNotMatch(w.document.querySelector('.welcome-row').textContent,/@/);
  }finally{w.close();}
});

test('medication picker offers the full catalog (Lipoless, Victoza, Olire, Lirux, Trulicity, Rybelsus) and the sync contract accepts it',()=>{
  const ids=[...html.matchAll(/<option value="([A-Z_]+)"/g)].map(m=>m[1]);
  for(const id of ['LIPOLESS','VICTOZA','OLIRE','LIRUX','TRULICITY','RYBELSUS','MOUNJARO','OZEMPIC','SAXENDA'])assert.ok(ids.includes(id),id);
  assert.match(html,/<optgroup label="Tirzepatida">[\s\S]*?<option value="LIPOLESS">Lipoless<\/option>[\s\S]*?<\/optgroup>/);
  for(const id of ids.filter(id=>/^[A-Z_]+$/.test(id)&&!['BREAKFAST','LUNCH','DINNER','SNACK'].includes(id))){
    if(!/medication/i.test(html.slice(html.lastIndexOf('<select',html.indexOf('value="'+id+'"')),html.indexOf('value="'+id+'"'))))continue;
    assert.match(contract,new RegExp("'"+id+"'"),'sync contract knows '+id);
    assert.match(bridge,new RegExp("'"+id+"'"),'backup bridge knows '+id);
  }
});

test('Web repeats the phone calorie estimate next to its steps without a new APK (weight synced, phone height from backup)',async()=>{
  const h=await liveSession();const {w}=h;
  try{
    const now=Date.now(),date=w.eval('localDayKey()');
    const card=()=>w.document.getElementById('movementDeviceSteps');
    h.setRemote({weights:[{id:'w1',weightKg:99,timestampMs:now-3600000,origin:'PROFILE'}],steps:[{date,steps:1334,updatedAtMs:now}]});
    for(const t of h.timers.values())t.fn();w.dispatchEvent(new w.Event('focus'));await pause();await pause();
    // Same as the Android dashboard: 1.334 passos • ≈ 49 kcal (fallback stride 0,70 m without height).
    assert.match(card().textContent,/^👟 1\.334 passos no celular • ≈ 49 kcal • atualizado às \d{2}:\d{2}$/);
    // The phone height comes from the Android backup profile (ignored if implausible).
    const read=v=>w.EscudoBackupBridge.unpackBackup({revision:1,entries:[{key:'profile',value:JSON.stringify({heightCm:v})}]}).data.profileHeightCm;
    assert.equal(read(170),170);assert.equal(read(900),undefined);
  }finally{h.w.close()}
});
