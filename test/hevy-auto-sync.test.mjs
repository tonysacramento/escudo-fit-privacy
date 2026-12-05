import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

const html=readFileSync('app/index.html','utf8');
const js=readFileSync('app/app.js','utf8');
const libs=['history-sync-contract.js','history-backup-bridge.js','web-reminders.js','hevy-link.js'].map(f=>readFileSync('app/'+f,'utf8'));
const pause=(ms=80)=>new Promise(resolve=>setTimeout(resolve,ms));

async function boot({hevy,visible=true,already=false,delay=0,wait=250}){
  let synced=already;
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  if(!visible)Object.defineProperty(window.document,'visibilityState',{configurable:true,get:()=>'hidden'});
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',entitlement:{mode:'PREMIUM'}
  }));
  const calls=[];
  window.fetch=async(url,options={})=>{
    const path=String(url).replace(/^https?:\/\/[^/]+/,'');
    calls.push((options.method||'GET')+' '+path.replace(/^.*\/api\/v38/,''));
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history'))data={weights:[{id:'w1',weightKg:80,timestampMs:Date.now()-1000,origin:'PROFILE'}],
      movement:synced?[{date:'2026-12-04',updatedAtMs:Date.now(),records:[{id:'hevy-abc',activityType:'STRENGTH',durationMinutes:45,timestampMs:new Date(2026,11,4,21,1).getTime()}]}]:[]};
    else if(path.endsWith('/history/backup'))data={revision:0,entries:[]};
    else if(path.endsWith('/history/sync'))data={synced:true};
    else if(path.endsWith('/hevy/sync')){synced=true;data={connected:true,allowed:true,imported:hevy.imported,lastSyncMs:Date.now()};}
    else if(path.endsWith('/hevy'))data=hevy.status;
    else throw new Error('Unexpected API path '+path);
    return {ok:true,status:200,json:async()=>data};
  };
  for(const lib of libs)window.eval(lib);
  window.__hevyAutoDelayMs=delay;
  window.eval(js);
  await pause(wait);
  return {window,calls,syncs:()=>calls.filter(c=>c==='POST /hevy/sync').length};
}

test('connected Hevy imports automatically once on open, tells it discreetly, and respects the 15 min gap',async()=>{
  const {window,calls,syncs}=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:Date.now()-3600_000},imported:1}});
  try{
    assert.equal(syncs(),1,calls.join(' | '));
    assert.equal(window.document.getElementById('toast').textContent,'1 treino importado do Hevy (04/12)');
    window.dispatchEvent(new window.Event('focus'));
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    await pause();
    assert.equal(syncs(),1,'a second trigger inside 15 min must not call the server again');
  }finally{window.close()}
});

test('no notice when the server re-reads a workout this device already has',async()=>{
  const {window,calls,syncs}=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:Date.now()-3600_000},imported:1},already:true});
  try{
    assert.equal(syncs(),1,calls.join(' | '));
    assert.doesNotMatch(window.document.getElementById('toast').textContent,/importado/);
  }finally{window.close()}
});

test('recent server sync is not repeated and an unconnected account never calls /hevy/sync',async()=>{
  const recent=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:Date.now()-60_000},imported:0}});
  try{assert.equal(recent.syncs(),0)}finally{recent.window.close()}
  const none=await boot({hevy:{status:{connected:false,allowed:true},imported:0}});
  try{assert.equal(none.syncs(),0)}finally{none.window.close()}
});

test('nothing Hevy-related is requested while the page is hidden',async()=>{
  const hidden=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:0},imported:1},visible:false});
  try{assert.ok(!hidden.calls.some(c=>/\/hevy/.test(c)),hidden.calls.join(' | '))}finally{hidden.window.close()}
});

test('manual sync button stays available',()=>{
  assert.match(html,/id="hevySyncButton"[^>]*>SINCRONIZAR AGORA/);
});

test('manual button says "Nenhum treino novo" when the server only re-read a known workout, and names new ones with their date',async()=>{
  const known=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:Date.now()-60_000},imported:1},already:true});
  try{
    known.window.document.getElementById('hevySyncButton').click();
    await pause(200);
    assert.equal(known.syncs(),1);
    assert.match(known.window.document.getElementById('hevyStatus').textContent,/^Nenhum treino novo\./);
  }finally{known.window.close()}
  const fresh=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:Date.now()-60_000},imported:1}});
  try{
    fresh.window.document.getElementById('hevySyncButton').click();
    await pause(200);
    assert.match(fresh.window.document.getElementById('hevyStatus').textContent,/^1 treino importado do Hevy \(04\/12\)\./);
  }finally{fresh.window.close()}
});

test('the automatic sync waits a few seconds after opening, so it stays out of the opening requests',async()=>{
  const early=await boot({hevy:{status:{connected:true,allowed:true,lastSyncMs:0},imported:1},delay:700,wait:300});
  try{
    assert.ok(!early.calls.some(c=>/\/hevy/.test(c)),'no Hevy request before the delay: '+early.calls.join(' | '));
    assert.ok(early.calls.some(c=>/\/history$/.test(c)),'the opening requests ran first');
    await pause(900);
    assert.equal(early.syncs(),1,'sync runs after the delay: '+early.calls.join(' | '));
    const order=early.calls.map(c=>/\/hevy\/sync/.test(c)?'S':/\/history$/.test(c)?'H':'').join('');
    assert.ok(order.indexOf('H')<order.indexOf('S'),'history is requested before the sync');
  }finally{early.window.close()}
});
