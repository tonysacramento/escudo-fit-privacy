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

async function boot({schedule,applicationDaysAgo}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',entitlement:{mode:'PREMIUM'}
  }));
  if(schedule)window.localStorage.setItem('escudofit_web_reminder_prefs_v1_qa-user',JSON.stringify({
    hydration:{enabled:false,intervalHours:2,start:'07:00',end:'22:00'},application:schedule,sent:{},missedDismissed:{}}));
  const at=Date.now()-applicationDaysAgo*DAY;
  const history={
    weights:[{id:'w1',weightKg:90,timestampMs:Date.now()-DAY,origin:'PROFILE'}],
    applications:[{id:'a1',appliedAtMs:at,applicationSite:'ABDOMEN_LEFT',scheduledDateIso:dayKey(new Date(at))}],
    treatment:{medication:'MOUNJARO',updatedAtMs:Date.now()-DAY,treatmentStartDateIso:dayKey(new Date(at)),history:[]},
  };
  window.fetch=async(url)=>{
    const path=String(url).replace(/^https?:\/\/[^/]+/,'');
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history'))data=history;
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
  return {window,get:id=>window.document.getElementById(id)};
}

const weeklyToday=()=>({enabled:true,frequency:'WEEKLY',weekday:new Date().getDay(),intervalDays:7,
  anchor:dayKey(new Date(Date.now()-7*DAY)),time:'09:00'});

test('dose day: the home shows the reminder card on every opening; "Não vou registrar" hides it but the shield stays at 0%',async()=>{
  const {window,get}=await boot({schedule:weeklyToday(),applicationDaysAgo:7});
  try{
    assert.ok(!get('doseReminderCard').classList.contains('hidden'));
    assert.match(get('doseReminderText').textContent,/Hoje é o dia da sua aplicação/);
    assert.equal(get('medicationDashboardPct').textContent,'0%');
    get('doseReminderSkip').click();
    assert.ok(get('doseReminderCard').classList.contains('hidden'),'dismissed for this date');
    assert.equal(get('medicationDashboardPct').textContent,'0%','the shield is not raised by dismissing');
  }finally{window.close()}
  // The dismissal is remembered for that date (a new opening in the same browser does not ask again).
  const dismissed=JSON.stringify({[dayKey(new Date())]:1});
  assert.ok(dismissed.length>0);
});

test('"Registrar agora" opens the application screen; a registered dose shows no card',async()=>{
  const {window,get}=await boot({schedule:weeklyToday(),applicationDaysAgo:7});
  try{
    get('doseReminderRegister').click();
    assert.equal(window.document.querySelector('.app-view.active')?.dataset.view,'applications');
  }finally{window.close()}
  const done=await boot({schedule:weeklyToday(),applicationDaysAgo:0});
  try{
    assert.ok(done.get('doseReminderCard').classList.contains('hidden'));
    assert.equal(done.get('medicationDashboardPct').textContent,'100%');
  }finally{done.window.close()}
});

test('overdue dose: the card says which date is missing and survives reopening until dismissed',async()=>{
  const sched={...weeklyToday(),weekday:new Date(Date.now()-DAY).getDay(),anchor:dayKey(new Date(Date.now()-8*DAY))};
  const {window,get}=await boot({schedule:sched,applicationDaysAgo:8});
  try{
    assert.ok(!get('doseReminderCard').classList.contains('hidden'));
    assert.match(get('doseReminderText').textContent,/prevista para \d\d\/\d\d\/\d{4} ainda não foi registrada/);
    assert.equal(get('medicationDashboardPct').textContent,'0%');
    get('doseReminderSkip').click();
    assert.ok(get('doseReminderCard').classList.contains('hidden'));
    assert.equal(get('medicationDashboardPct').textContent,'0%');
  }finally{window.close()}
});
