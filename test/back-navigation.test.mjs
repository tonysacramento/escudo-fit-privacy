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

async function boot(){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'QA'},
    access_token:'test-access',refresh_token:'test-refresh',entitlement:{mode:'PREMIUM'}
  }));
  window.fetch=async(url)=>{
    const path=String(url).replace(/^https?:\/\/[^/]+/,'');
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'QA'}};
    else if(path.endsWith('/history'))data={weights:[{id:'w1',weightKg:90,timestampMs:Date.now()-86400000,origin:'PROFILE'}]};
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

test('system back from an inner screen returns to the home, like the Android app',async()=>{
  const {window,view}=await boot();
  try{
    assert.equal(view(),'home');
    window.activateView('weight');
    assert.equal(window.history.state.view,'weight');
    window.history.back();
    await pause();
    assert.equal(view(),'home');
    assert.equal(window.history.state.view,'home');
  }finally{window.close()}
});

test('moving between inner screens keeps a single back step to the home',async()=>{
  const {window,view}=await boot();
  try{
    window.activateView('weight');
    window.activateView('measurements');
    window.activateView('profile');
    assert.equal(window.history.state.view,'profile');
    window.history.back();
    await pause();
    assert.equal(view(),'home','one back from any inner screen reaches the home');
  }finally{window.close()}
});

test('going home with the app buttons does not leave extra history entries',async()=>{
  const {window,view}=await boot();
  try{
    window.activateView('weight');
    window.activateView('home');
    await pause();
    assert.equal(view(),'home');
    assert.equal(window.history.state.view,'home');
    window.activateView('water');
    window.history.back();
    await pause();
    assert.equal(view(),'home');
  }finally{window.close()}
});

test('system back with an unsaved value asks first and keeps the screen; leaving goes home',async()=>{
  const {window,get,view}=await boot();
  try{
    window.activateView('weight');
    get('weightInput').value='90';
    window.history.back();
    await pause();
    assert.ok(!get('leaveGuard').classList.contains('hidden'));
    assert.equal(view(),'weight');
    assert.equal(window.history.state.view,'weight','the entry was restored');
    get('leaveGuardStay').click();
    assert.equal(view(),'weight');
    window.history.back();
    await pause();
    get('leaveGuardLeave').click();
    await pause();
    assert.equal(view(),'home');
    assert.equal(get('weightInput').value,'');
    assert.equal(window.history.state.view,'home');
  }finally{window.close()}
});
