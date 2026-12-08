import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

const html=readFileSync('app/index.html','utf8');
const js=readFileSync('app/app.js','utf8');
const libs=['history-sync-contract.js','history-backup-bridge.js','web-reminders.js','hevy-link.js','wellbeing-content.js'].map(f=>readFileSync('app/'+f,'utf8'));
const pause=(ms=120)=>new Promise(resolve=>setTimeout(resolve,ms));
const dayKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');

async function boot({history={},tips=false,hidden=true}={}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.confirm=()=>true;
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',entitlement:{mode:'PREMIUM'}
  }));
  if(hidden)window.localStorage.setItem('escudofit_guide_v1_qa-user',JSON.stringify({hidden:true}));
  const posts=[];
  window.fetch=async(url,options={})=>{
    const path=String(url).replace(/^https?:\/\/[^/]+/,'');
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history'))data=history;
    else if(path.endsWith('/history/backup'))data={revision:0,entries:[]};
    else if(path.endsWith('/history/sync')){posts.push(path);data={synced:true}}
    else if(/\/hevy/.test(path))data={connected:false};
    else throw new Error('Unexpected API path '+path);
    return {ok:true,status:200,json:async()=>data};
  };
  for(const lib of libs)window.eval(lib);
  if(tips)window.__wellbeingTipsPreview=true;
  window.__hevyAutoDelayMs=60000;
  window.eval(js);
  await pause(300);
  const get=id=>window.document.getElementById(id);
  const view=()=>window.document.querySelector('.app-view.active')?.dataset.view;
  return {window,get,view,posts};
}
const stored=w=>JSON.parse(w.localStorage.getItem('escudofit_wellbeing_v1_qa-user')||'[]');

test('the home opens the wellbeing screen with the 8 options and the fixed disclaimer',async()=>{
  const {window,get,view}=await boot();
  try{
    window.document.querySelector('[data-view-link="wellbeing"]').click();
    assert.equal(view(),'wellbeing');
    const options=[...window.document.querySelectorAll('#wellbeingGrid [data-wellbeing]')].map(b=>b.dataset.wellbeing);
    assert.deepEqual(options,['well','heartburn','nausea','bloating','constipation','fatigue','headache','other']);
    assert.match(get('wellbeingDisclaimer').textContent,/Não substituem a orientação do seu médico ou nutricionista/);
    assert.match(get('wellbeingHistory').textContent,/Nenhum registro/);
  }finally{await pause(150);window.close()}
});

test('registering saves on this device only, lists it, and never syncs to the account',async()=>{
  const {window,get,posts}=await boot();
  try{
    window.activateView('wellbeing');
    get('wellbeingNote').value='depois do almoço';
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    await pause();
    const list=stored(window);
    assert.equal(list.length,1);
    assert.equal(list[0].symptom,'nausea');
    assert.equal(list[0].note,'depois do almoço');
    assert.match(get('wellbeingHistory').textContent,/Enjoo/);
    assert.match(get('wellbeingHistory').textContent,/depois do almoço/);
    assert.equal(get('wellbeingNote').value,'');
    assert.equal(posts.length,0,'wellbeing is not sent to the server');
    window.document.querySelector('[data-wellbeing-remove]').click();
    assert.equal(stored(window).length,0);
    assert.match(get('wellbeingHistory').textContent,/Nenhum registro/);
  }finally{await pause(150);window.close()}
});

test('meals of the last 6 hours are listed as a fact; older ones and "Estou bem" are not',async()=>{
  const now=Date.now();
  const day=dayKey(new Date(now));
  const history={nutrition:[{date:day,updatedAtMs:now,meals:[
    {id:'m1',mealType:'LUNCH',proteinG:20,timestampMs:now-2*3600_000},
    {id:'m2',mealType:'BREAKFAST',proteinG:10,timestampMs:now-9*3600_000},
  ]}]};
  const {window,get}=await boot({history});
  try{
    window.activateView('wellbeing');
    window.document.querySelector('[data-wellbeing="heartburn"]').click();
    assert.match(get('wellbeingMeals').textContent,/Refeições registradas nas 6 horas antes: Almoço há 2 h\./);
    assert.doesNotMatch(get('wellbeingMeals').textContent,/Café da manhã/);
    assert.doesNotMatch(get('wellbeingMeals').textContent,/causa|culp/i,'states a fact, never a cause');
    window.document.querySelector('[data-wellbeing="well"]').click();
    assert.equal(get('wellbeingMeals').textContent,'');
  }finally{await pause(150);window.close()}
});

test('tips are ON by default with the general sources, and no signature is shown without a reviewer',async()=>{
  const {window,get}=await boot();
  try{
    assert.equal(window.EscudoWellbeingContent.tipsEnabled,true);
    window.activateView('wellbeing');
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    assert.ok(!get('wellbeingTip').classList.contains('hidden'));
    assert.match(get('wellbeingTip').textContent,/Refeições menores e mais frequentes/);
    assert.match(get('wellbeingTip').textContent,/Baseado em orientações gerais de Cleveland Clinic e Mayo Clinic Diet/);
    assert.doesNotMatch(get('wellbeingTip').textContent,/revisado por/i,'no reviewer, no signature');
    assert.match(get('wellbeingTip').textContent,/Não substituem a orientação do seu médico ou nutricionista/);
  }finally{await pause(150);window.close()}
});

test('a tip never appears without its attribution, and tipsEnabled=false hides every tip',async()=>{
  const {window,get}=await boot();
  try{
    window.activateView('wellbeing');
    window.EscudoWellbeingContent.sources=[];
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    assert.ok(get('wellbeingTip').classList.contains('hidden'),'no sources and no signature: no tip');
    window.EscudoWellbeingContent.reviewer={name:'Ana Souza',crn:'CRN-3 12345',reviewedAt:'12/2026'};
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    assert.ok(!get('wellbeingTip').classList.contains('hidden'),'a signed review is enough');
    window.EscudoWellbeingContent.tipsEnabled=false;
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    assert.ok(get('wellbeingTip').classList.contains('hidden'));
  }finally{await pause(150);window.close()}
});

test('tips content: general text, warning, red flags, sources with links and the disclaimer; a signed review replaces the sources',async()=>{
  const {window,get}=await boot({tips:true});
  try{
    window.activateView('wellbeing');
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    const tip=get('wellbeingTip');
    assert.ok(!tip.classList.contains('hidden'));
    assert.match(tip.textContent,/Refeições menores e mais frequentes/);
    assert.match(tip.textContent,/Se o enjoo for forte/);
    assert.match(tip.textContent,/Procure atendimento imediato se houver dor forte e que não passa na parte de cima da barriga/);
    assert.match(tip.textContent,/prisão de ventre grave com barriga inchada e dor/);
    assert.match(tip.textContent,/piora repentina da visão/);
    assert.match(tip.textContent,/Sinais de alerta conforme as bulas do Saxenda, Ozempic, Wegovy e Mounjaro/);
    assert.match(tip.textContent,/Baseado em orientações gerais de Cleveland Clinic e Mayo Clinic Diet/);
    assert.equal(tip.querySelectorAll('a[href^="https://"]').length,3,'2 general sources + the label bulletin');
    assert.ok(tip.querySelector('a[href="https://consultas.anvisa.gov.br/#/bulario/"]'));
    assert.match(tip.textContent,/Não substituem a orientação do seu médico ou nutricionista/);
    assert.doesNotMatch(tip.textContent,/ondansetrona|laxante|dose|medicamento/i,'no drug or dose advice');
    // A partner nutritionist's signature replaces the general sources.
    window.EscudoWellbeingContent.reviewer={name:'Ana Souza',crn:'CRN-3 12345',reviewedAt:'12/2026'};
    window.document.querySelector('[data-wellbeing="nausea"]').click();
    assert.match(get('wellbeingTip').textContent,/Conteúdo revisado por Ana Souza, CRN-3 12345, em 12\/2026\./);
    assert.equal(get('wellbeingTip').querySelectorAll('a').length,1,'only the Anvisa bulletin link remains');
    // "Estou bem" has no warning or red-flag line.
    window.document.querySelector('[data-wellbeing="well"]').click();
    assert.doesNotMatch(get('wellbeingTip').textContent,/Procure atendimento|Anvisa/);
  }finally{await pause(150);window.close()}
});

test('an unsent observation asks before leaving the screen',async()=>{
  const {window,get,view}=await boot();
  try{
    window.activateView('wellbeing');
    get('wellbeingNote').value='anotação';
    window.activateView('home');
    assert.ok(!get('leaveGuard').classList.contains('hidden'));
    assert.match(get('leaveGuardText').textContent,/observação de bem-estar/);
    assert.equal(view(),'wellbeing');
  }finally{await pause(150);window.close()}
});
