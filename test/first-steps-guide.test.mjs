import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

const html=readFileSync('app/index.html','utf8');
const js=readFileSync('app/app.js','utf8');
const libs=['history-sync-contract.js','history-backup-bridge.js','web-reminders.js','hevy-link.js'].map(f=>readFileSync('app/'+f,'utf8'));
const pause=(ms=120)=>new Promise(resolve=>setTimeout(resolve,ms));
const DAY=86400000;
const dayKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');

async function boot({history={},hidden=false,reminders=false,seen=false,gate=null,profileSaved=false}={}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',entitlement:{mode:'PREMIUM'}
  }));
  if(hidden)window.localStorage.setItem('escudofit_guide_v1_qa-user',JSON.stringify({hidden:true}));
  if(profileSaved)window.localStorage.setItem('escudofit_web_user_v2_qa-user',JSON.stringify({profile:{name:'Maria',onboardedAt:new Date().toISOString()}}));
  if(seen)window.localStorage.setItem('escudofit_guide_v1_qa-user',JSON.stringify({seen:true}));
  if(reminders)window.localStorage.setItem('escudofit_web_reminder_prefs_v1_qa-user',JSON.stringify({hydration:{enabled:true,intervalHours:2,start:'07:00',end:'22:00'},application:{enabled:false,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'',time:'09:00'},sent:{},missedDismissed:{}}));
  window.fetch=async(url)=>{
    const path=String(url).replace(/^https?:\/\/[^/]+/,'');
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history')){if(gate)await gate;data=history}
    else if(path.endsWith('/history/backup'))data={revision:0,entries:[]};
    else if(path.endsWith('/history/sync'))data={synced:true};
    else if(/\/hevy/.test(path))data={connected:false};
    else throw new Error('Unexpected API path '+path);
    return {ok:true,status:200,json:async()=>data};
  };
  for(const lib of libs)window.eval(lib);
  window.__hevyAutoDelayMs=60000;
  window.eval(js);
  await pause(300);
  const get=id=>window.document.getElementById(id);
  const view=()=>window.document.querySelector('.app-view.active')?.dataset.view;
  return {window,get,view};
}

test('new account: the guide lists the 6 steps in order and each step opens its screen with an instruction',async()=>{
  const {window,get,view}=await boot();
  try{
    assert.ok(!get('guideCard').classList.contains('hidden'));
    assert.match(get('guideProgress').textContent,/0 de 6 passos concluídos/);
    const steps=[...window.document.querySelectorAll('#guideSteps .guide-step')];
    assert.deepEqual(steps.map(b=>b.dataset.guideGo),['profile','applications','weight','nutrition','water','profile']);
    assert.deepEqual(steps.map(b=>b.dataset.guideStep),['profile','applications','weight','nutrition','water','reminders']);
    steps[2].click(); // Peso
    assert.equal(view(),'weight');
    const banner=window.document.querySelector('.guide-banner[data-guide-for="weight"]');
    assert.ok(!banner.classList.contains('hidden'));
    assert.match(banner.textContent,/Passo 3 de 6 • Peso:.*SALVAR NOVO PESO/);
    // other screens do not show this banner
    assert.ok(window.document.querySelector('.guide-banner[data-guide-for="water"]').classList.contains('hidden'));
    banner.querySelector('[data-guide-home]').click();
    assert.equal(view(),'home');
  }finally{await pause(150);window.close()}
});

test('each guided screen has its own instruction text',async()=>{
  const {window,get}=await boot();
  try{
    const expected={profile:/Passo 1 de 6 • Cadastro:.*SALVAR PERFIL/,applications:/Passo 2 de 6 • Aplicação:.*mapa/,
      weight:/Passo 3 de 6 • Peso:/,nutrition:/Passo 4 de 6 • Nutrição:.*REGISTRAR REFEIÇÃO/,water:/Passo 5 de 6 • Água:.*meta de água/,reminders:/Passo 6 de 6 • Lembretes:.*notificações.*tela inicial/};
    for(const [name,pattern] of Object.entries(expected)){
      window.activateView(name==='reminders'?'profile':name);
      const banner=window.document.querySelector('.guide-banner[data-guide-for="'+name+'"]');
      assert.ok(!banner.classList.contains('hidden'),name);
      assert.match(banner.textContent,pattern,name);
      window.activateView('home');
    }
  }finally{await pause(150);window.close()}
});

test('steps check themselves when the person does the action',async()=>{
  const {window,get}=await boot();
  try{
    assert.match(get('guideProgress').textContent,/0 de 6/);
    window.activateView('weight');
    get('weightInput').value='88.4';
    get('addWeight').click();
    await pause();
    window.activateView('home');
    assert.match(get('guideProgress').textContent,/1 de 6/);
    assert.ok(window.document.querySelector('#guideSteps [data-guide-go="weight"]').classList.contains('done'));
    assert.equal(get('guideBarFill').style.width,'17%');
  }finally{await pause(150);window.close()}
});

test('an account that already did everything sees "Tudo pronto" once and can close it',async()=>{
  const day=dayKey(new Date());
  const history={
    weights:[{id:'w1',weightKg:90,timestampMs:Date.now()-DAY,origin:'PROFILE'}],
    applications:[{id:'a1',appliedAtMs:Date.now()-2*DAY,applicationSite:'ABDOMEN_LEFT',scheduledDateIso:dayKey(new Date(Date.now()-2*DAY))}],
    water:[{date:day,consumedMl:500,updatedAtMs:Date.now()}],
    nutrition:[{date:day,updatedAtMs:Date.now(),meals:[{id:'m1',mealType:'LUNCH',proteinG:20,timestampMs:Date.now()}]}],
  };
  const {window,get}=await boot({history,reminders:true,seen:true});
  try{
    // the profile step is done once a name is saved (or after the first-run onboarding)
    assert.match(get('guideProgress').textContent,/5 de 6/);
    window.activateView('profile');
    get('profileName').value='Maria';
    get('saveProfile').click();
    await pause();
    window.activateView('home');
    assert.equal(get('guideTitle').textContent,'TUDO PRONTO!');
    assert.equal(get('guideTitle').textContent,'TUDO PRONTO!');
    assert.equal(get('guideHide').textContent,'FECHAR');
    get('guideHide').click();
    assert.ok(get('guideCard').classList.contains('hidden'));
  }finally{await pause(150);window.close()}
});

test('hiding is remembered per account and the profile button reopens the guide',async()=>{
  const {window,get,view}=await boot({hidden:true});
  try{
    assert.ok(get('guideCard').classList.contains('hidden'),'stays hidden when the person hid it');
    window.activateView('weight');
    assert.ok(window.document.querySelector('.guide-banner[data-guide-for="weight"]').classList.contains('hidden'),'no banners while hidden');
    window.activateView('profile');
    get('guideReopen').click();
    assert.equal(view(),'home');
    assert.ok(!get('guideCard').classList.contains('hidden'));
    get('guideHide').click();
    assert.ok(get('guideCard').classList.contains('hidden'));
    assert.equal(JSON.parse(window.localStorage.getItem('escudofit_guide_v1_qa-user')).hidden,true);
  }finally{await pause(150);window.close()}
});

test('everyone sees the guide; dismissing it ends it for good, and the profile button brings it back',async()=>{
  // A first access (nothing done) and an account that already uses the app both see it.
  const fresh=await boot();
  try{
    assert.ok(!fresh.get('guideCard').classList.contains('hidden'));
    assert.match(fresh.get('guideProgress').textContent,/0 de 6/);
    fresh.window.activateView('weight');
    fresh.get('weightInput').value='88';
    fresh.get('addWeight').click();
    await pause();
    fresh.window.activateView('home');
    assert.match(fresh.get('guideProgress').textContent,/1 de 6/);
    assert.ok(!fresh.get('guideCard').classList.contains('hidden'),'keeps guiding after the first step');
  }finally{await pause(150);fresh.window.close()}
  const used=await boot({history:{weights:[{id:'w1',weightKg:90,timestampMs:Date.now()-DAY,origin:'PROFILE'}]}});
  try{
    assert.ok(!used.get('guideCard').classList.contains('hidden'),'accounts already using the app see it too');
    assert.match(used.get('guideProgress').textContent,/1 de 6/);
    // Dismissed on the first opening: it never comes back by itself.
    used.get('guideHide').click();
    assert.ok(used.get('guideCard').classList.contains('hidden'));
    assert.equal(JSON.parse(used.window.localStorage.getItem('escudofit_guide_v1_qa-user')).hidden,true);
  }finally{await pause(150);used.window.close()}
  const again=await boot({hidden:true});
  try{
    assert.ok(again.get('guideCard').classList.contains('hidden'),'a later opening does not show it again');
  }finally{await pause(150);again.window.close()}
});

test('reminders step checks itself when a reminder is turned on and saved in the profile',async()=>{
  const {window,get}=await boot();
  try{
    assert.ok(!window.document.querySelector('#guideSteps [data-guide-go="profile"].done'));
    window.activateView('profile');
    const banner=window.document.querySelector('.guide-banner[data-guide-for="reminders"]');
    assert.ok(!banner.classList.contains('hidden'));
    get('webHydrationEnabled').checked=true;
    get('webHydrationSave').click();
    await pause(700);
    assert.ok(banner.classList.contains('done'),'banner turns into "Passo concluído"');
    window.activateView('home');
    const steps=[...window.document.querySelectorAll('#guideSteps .guide-step')];
    assert.ok(steps[5].classList.contains('done'));
    assert.match(get('guideProgress').textContent,/1 de 6/);
  }finally{await pause(150);window.close()}
});

test('an account that arrives with every step done never gets the guide; it is hidden for good without noise',async()=>{
  const day=dayKey(new Date());
  const history={
    weights:[{id:'w1',weightKg:90,timestampMs:Date.now()-DAY,origin:'PROFILE'}],
    applications:[{id:'a1',appliedAtMs:Date.now()-2*DAY,applicationSite:'ABDOMEN_LEFT',scheduledDateIso:dayKey(new Date(Date.now()-2*DAY))}],
    water:[{date:day,consumedMl:500,updatedAtMs:Date.now()}],
    nutrition:[{date:day,updatedAtMs:Date.now(),meals:[{id:'m1',mealType:'LUNCH',proteinG:20,timestampMs:Date.now()}]}],
  };
  const pending=await boot({history,reminders:true});
  try{
    // name is the only thing missing: the guide is shown, and it was "seen"
    assert.ok(!pending.get('guideCard').classList.contains('hidden'));
    assert.equal(JSON.parse(pending.window.localStorage.getItem('escudofit_guide_v1_qa-user')).seen,true);
  }finally{await pause(150);pending.window.close()}
  // The same account with the profile already saved arrives with everything done: no guide, hidden for good.
  const complete=await boot({history,reminders:true,profileSaved:true});
  try{
    assert.ok(complete.get('guideCard').classList.contains('hidden'));
    assert.equal(JSON.parse(complete.window.localStorage.getItem('escudofit_guide_v1_qa-user')).hidden,true);
  }finally{await pause(150);complete.window.close()}
});

test('the card is drawn from local data before the history loads, so the screen does not jump',async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve});
  const {window,get}=await boot({gate});
  try{
    // history still pending: the card is already there, drawn from this device's data
    assert.ok(!get('guideCard').classList.contains('hidden'),'visible before the history arrives');
    assert.match(get('guideProgress').textContent,/0 de 6/);
    assert.equal(window.localStorage.getItem('escudofit_guide_v1_qa-user'),null,'nothing stored before the data is ready');
    release();
    await pause(300);
    assert.ok(!get('guideCard').classList.contains('hidden'));
    assert.equal(JSON.parse(window.localStorage.getItem('escudofit_guide_v1_qa-user')).seen,true);
  }finally{await pause(150);window.close()}
});
