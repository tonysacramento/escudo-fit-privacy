import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

const html=readFileSync('app/index.html','utf8');
const js=readFileSync('app/app.js','utf8');
const contract=readFileSync('app/history-sync-contract.js','utf8');
const bridge=readFileSync('app/history-backup-bridge.js','utf8');
const reminders=readFileSync('app/web-reminders.js','utf8');
const pause=()=>new Promise(resolve=>setTimeout(resolve,80));

async function boot({history}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'Maria Silva'},
    access_token:'t',refresh_token:'r',entitlement:{mode:'PREMIUM'},
  }));
  const posts=[];
  window.fetch=async(url,options={})=>{
    const path=String(url);
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'Maria Silva'}};
    else if(path.endsWith('/history'))data=history;
    else if(path.endsWith('/history/backup'))data={revision:0,entries:[]};
    else if(path.endsWith('/history/sync')){posts.push(JSON.parse(options.body||'{}'));data={synced:true};}
    return {ok:true,status:200,json:async()=>data};
  };
  window.document.getElementById('brandIntro')?.remove();
  window.eval(contract);window.eval(bridge);window.eval(reminders);window.eval(js);
  await pause();
  return {window,posts,get:id=>window.document.getElementById(id)};
}

test('conta sem peso vê a tela de perfil, valida os campos e grava peso na conta',async()=>{
  const {window,posts,get}=await boot({history:{}});
  try{
    assert.ok(!get('onboardingGate').classList.contains('hidden'),'deve pedir o perfil: '+get('historySyncStatus').textContent+' app='+get('appExperience').className);
    assert.equal(get('onboardingName').value,'Maria');
    get('onboardingName').value='Mari';
    get('onboardingHeight').value='30';
    get('onboardingWeight').value='70.5';
    get('onboardingForm').dispatchEvent(new window.Event('submit',{cancelable:true}));
    assert.match(get('onboardingError').textContent,/altura/i);
    assert.ok(!get('onboardingGate').classList.contains('hidden'));
    get('onboardingHeight').value='165';
    get('onboardingForm').dispatchEvent(new window.Event('submit',{cancelable:true}));
    await pause();
    assert.ok(get('onboardingGate').classList.contains('hidden'));
    const weightPost=posts.find(p=>Array.isArray(p.weights)&&p.weights.length);
    assert.equal(weightPost.weights[0].weightKg,70.5);
    assert.match(get('appGreeting').textContent,/Mari/);
    assert.match(get('waterGoalLabel').textContent,/2\d{3} ml/);
    const saved=JSON.parse([...Array(window.localStorage.length).keys()].map(i=>window.localStorage.key(i)).filter(k=>k.includes('qa-user')&&!k.includes('auth')).map(k=>window.localStorage.getItem(k))[0]);
    assert.equal(saved.profileHeightCm,165);
    assert.ok(saved.profile.onboardedAt);
  }finally{window.close();}
});

test('conta que já tem peso na nuvem não é interrompida',async()=>{
  const {window,get}=await boot({history:{weights:[{id:'w1',weightKg:80,timestampMs:Date.now()-1000,origin:'PROFILE'}]}});
  try{
    assert.ok(get('onboardingGate').classList.contains('hidden'),get('historySyncStatus').textContent);
  }finally{window.close();}
});
