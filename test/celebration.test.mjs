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
const pause=(ms=90)=>new Promise(resolve=>setTimeout(resolve,ms));

async function boot({history}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'Maria'},access_token:'t',refresh_token:'r',entitlement:{mode:'PREMIUM'},
  }));
  window.fetch=async(url,options={})=>{
    const path=String(url);
    let data={};
    if(path.endsWith('/entitlement/me'))data={mode:'PREMIUM'};
    else if(path.endsWith('/me'))data={user:{id:'qa-user',email:'qa@example.invalid',name:'Maria'}};
    else if(path.endsWith('/history'))data=history;
    else if(path.endsWith('/history/backup'))data={revision:0,entries:[]};
    else if(path.endsWith('/history/sync'))data={synced:true};
    return {ok:true,status:200,json:async()=>data};
  };
  window.document.getElementById('brandIntro')?.remove();
  window.eval(contract);window.eval(bridge);window.eval(reminders);window.eval(js);
  await pause();
  return {window,get:id=>window.document.getElementById(id)};
}
const weight70={weights:[{id:'w1',weightKg:70,timestampMs:Date.now()-1000,origin:'PROFILE'}]};
const clickWater=(window,ml)=>window.document.querySelector(`[data-water="${ml}"]`).click();

test('bater a meta de água com uma ação do usuário mostra o mascote uma única vez no dia',async()=>{
  const {window}=await boot({history:weight70}); // meta de 70 kg = 2450 ml
  try{
    for(let i=0;i<6;i++){clickWater(window,350);await pause(20);} // 2100 ml
    assert.equal(window.document.getElementById('celebration'),null,'abaixo da meta não celebra');
    clickWater(window,500);await pause(40); // 2600 ml
    const box=window.document.getElementById('celebration');
    assert.ok(box,'ao cruzar a meta deve celebrar');
    assert.match(box.textContent,/Meta de água batida/);
    assert.equal(box.getAttribute('role'),'status');
    box.click();await pause(300);
    assert.equal(window.document.getElementById('celebration'),null,'toque fecha');
    window.document.getElementById('waterReset').click();await pause(20); // 2400 ml, abaixo da meta
    clickWater(window,500);await pause(40); // cruza de novo no mesmo dia
    assert.equal(window.document.getElementById('celebration'),null,'não repete no mesmo dia');
  }finally{window.close();}
});

test('histórico que já traz a meta batida não celebra ao carregar',async()=>{
  const today=new Date().toLocaleDateString('en-CA');
  const {window}=await boot({history:{...weight70,water:[{date:today,consumedMl:3000,updatedAtMs:Date.now()-5000}]}});
  try{
    await pause(150);
    assert.equal(window.document.getElementById('celebration'),null);
  }finally{window.close();}
});

test('30 minutos de movimento registrados celebram o escudo de movimento',async()=>{
  const {window,get}=await boot({history:weight70});
  try{
    get('activityDuration').value='20';get('addActivity').click();await pause(60);
    assert.equal(window.document.getElementById('celebration'),null,'20 min ainda não completam o escudo');
    get('activityDuration').value='15';get('addActivity').click();await pause(60);
    assert.match(window.document.getElementById('celebration')?.textContent||'',/Movimento do dia completo/);
  }finally{window.close();}
});
