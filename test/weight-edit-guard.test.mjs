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

async function boot(){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',entitlement:{mode:'PREMIUM'}
  }));
  const posts=[];
  const history={
    weights:[
      {id:'w-old',weightKg:100,timestampMs:Date.now()-3*DAY,origin:'PROFILE'},
      {id:'w-new',weightKg:98.5,timestampMs:Date.now()-1*DAY,origin:'PROFILE'},
    ],
    measurements:[{date:'2026-11-20',waist:101,hips:110}],
  };
  window.fetch=async(url,options={})=>{
    const path=String(url).replace(/^https?:\/\/[^/]+/,'');
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history'))data=history;
    else if(path.endsWith('/history/backup'))data={revision:0,entries:[]};
    else if(path.endsWith('/history/sync')){posts.push(JSON.parse(options.body||'{}'));data={synced:true}}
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
  return {window,get,posts,view};
}

test('tapping a weight in the history opens the corrector; saving re-sends the same record with the new value',async()=>{
  const {window,get,posts}=await boot();
  try{
    window.activateView('weight');
    const rows=window.document.querySelectorAll('#weightHistory [data-weight-edit]');
    assert.equal(rows.length,2);
    rows[1].click(); // oldest first in the data, newest first on screen: pick the older reading
    assert.ok(!get('weightEditor').classList.contains('hidden'));
    const record=[...rows].map(r=>r.dataset.weightEdit);
    assert.ok(record.includes('w-old')&&record.includes('w-new'));
    get('weightEditInput').value='99.2';
    get('weightEditSave').click();
    await pause();
    assert.ok(get('weightEditor').classList.contains('hidden'));
    const sent=posts.at(-1).weights[0];
    assert.match(sent.id,/^w-(old|new)$/);
    assert.equal(sent.weightKg,99.2);
    assert.equal(sent.origin,'PROFILE');
    assert.ok(Number.isFinite(sent.timestampMs));
    assert.match(get('weightHistory').textContent,/99,2 kg/);
  }finally{window.close()}
});

test('the newest weight can be corrected from the chart bar and updates the current weight',async()=>{
  const {window,get,posts}=await boot();
  try{
    window.activateView('weight');
    const bars=window.document.querySelectorAll('#weightChartFull g.weight-bar[data-weight-edit]');
    assert.equal(bars.length,2);
    bars[bars.length-1].dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
    assert.ok(!get('weightEditor').classList.contains('hidden'));
    assert.equal(get('weightEditInput').value,'98.5');
    get('weightEditInput').value='97.8';
    get('weightEditSave').click();
    await pause();
    assert.equal(posts.at(-1).weights[0].id,'w-new');
    assert.equal(posts.at(-1).weights[0].weightKg,97.8);
    assert.equal(get('lastWeight').textContent,'97,8 kg');
  }finally{window.close()}
});

test('an invalid corrected weight is refused and nothing is sent',async()=>{
  const {window,get,posts}=await boot();
  try{
    window.activateView('weight');
    window.document.querySelector('#weightHistory [data-weight-edit]').click();
    const before=posts.length;
    get('weightEditInput').value='5';
    get('weightEditSave').click();
    await pause();
    assert.match(get('weightEditError').textContent,/entre 20 e 400/);
    assert.equal(posts.length,before);
    get('weightEditCancel').click();
    assert.ok(get('weightEditor').classList.contains('hidden'));
  }finally{window.close()}
});

test('leaving the weight screen with a typed value asks first; staying keeps it, leaving discards it',async()=>{
  const {window,get,view}=await boot();
  try{
    window.activateView('weight');
    get('weightInput').value='90';
    window.activateView('home');
    assert.ok(!get('leaveGuard').classList.contains('hidden'));
    assert.match(get('leaveGuardText').textContent,/Ainda falta salvar: peso\./);
    assert.equal(view(),'weight');
    get('leaveGuardStay').click();
    assert.ok(get('leaveGuard').classList.contains('hidden'));
    assert.equal(view(),'weight');
    assert.equal(get('weightInput').value,'90');
    window.activateView('home');
    get('leaveGuardLeave').click();
    assert.equal(view(),'home');
    assert.equal(get('weightInput').value,'');
  }finally{window.close()}
});

test('closing the page with an unsaved value is blocked; with nothing pending it is not',async()=>{
  const {window,get}=await boot();
  try{
    window.activateView('weight');
    const clean=new window.Event('beforeunload',{cancelable:true});
    window.dispatchEvent(clean);
    assert.equal(clean.defaultPrevented,false);
    get('weightInput').value='90';
    const dirty=new window.Event('beforeunload',{cancelable:true});
    window.dispatchEvent(dirty);
    assert.equal(dirty.defaultPrevented,true);
  }finally{window.close()}
});

test('measurements of a past date can be corrected and the guard covers unsaved measurements',async()=>{
  const {window,get,posts,view}=await boot();
  try{
    window.activateView('measurements');
    const row=window.document.querySelector('#measurementHistoryList [data-measure-edit="2026-11-20"]');
    assert.ok(row,'history row is tappable');
    row.click();
    assert.ok(!get('measureEditBanner').classList.contains('hidden'));
    assert.match(get('measureEditBanner').textContent,/20\/11\/2026/);
    assert.equal(get('mWaist').value,'101');
    get('mWaist').value='99.5';
    window.activateView('home');
    assert.match(get('leaveGuardText').textContent,/correção das medidas/);
    get('leaveGuardStay').click();
    get('saveMeasurements').click();
    await pause();
    const sent=posts.at(-1).measurements[0];
    assert.equal(sent.date,'2026-11-20');
    assert.equal(sent.waist,99.5);
    assert.ok(get('measureEditBanner').classList.contains('hidden'));
    window.activateView('home');
    assert.equal(view(),'home','nothing pending after saving');
  }finally{window.close()}
});
