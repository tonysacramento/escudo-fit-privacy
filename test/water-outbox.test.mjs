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
const pause=(ms=120)=>new Promise(resolve=>setTimeout(resolve,ms));

async function bootWithOutbox(outbox){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  window.scrollTo=()=>{};
  window.HTMLElement.prototype.scrollIntoView=()=>{};
  window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
    user:{id:'qa-user',email:'qa@example.invalid',name:'Maria'},access_token:'t',refresh_token:'r',entitlement:{mode:'PREMIUM'},
  }));
  window.localStorage.setItem('escudofit_history_outbox_v1_qa-user',JSON.stringify(outbox));
  const posts=[];
  window.fetch=async(url,options={})=>{
    const path=String(url).replace(/^.*\/api\/v38/,'');
    let data={};
    if(path==='/entitlement/me')data={mode:'PREMIUM'};
    else if(path==='/me')data={user:{id:'qa-user',email:'qa@example.invalid',name:'Maria'}};
    else if(path==='/history')data={weights:[{id:'w1',weightKg:70,timestampMs:Date.now()-1000,origin:'PROFILE'}]};
    else if(path==='/history/backup')data={revision:0,entries:[]};
    else if(path==='/history/sync'){posts.push(JSON.parse(options.body||'{}'));data={synced:true};}
    return {ok:true,status:200,json:async()=>data};
  };
  window.document.getElementById('brandIntro')?.remove();
  window.eval(contract);window.eval(bridge);window.eval(reminders);window.eval(js);
  await pause(400);
  return {window,posts};
}

test('registros de água pendentes seguem em um só envio, com o valor mais novo de cada dia',async()=>{
  const day=n=>`2026-12-0${n}`;
  const w=(id,date,ml,at)=>({id,payload:{water:[{date,consumedMl:ml,updatedAtMs:at}]},createdAtMs:at});
  const outbox=[
    w('a',day(4),200,1000),
    {id:'m',payload:{measurements:[{date:day(4),waist:90}]},createdAtMs:1100},
    w('b',day(4),550,2000),
    w('c',day(3),300,2500),
    w('d',day(4),1050,3000),
    w('e',day(4),900,2900), // chegou fora de ordem: o valor mais novo (1050) deve vencer
  ];
  const {window,posts}=await bootWithOutbox(outbox);
  try{
    const waterPosts=posts.filter(p=>Array.isArray(p.water));
    assert.equal(waterPosts.length,1,'um único envio de água');
    const byDate=Object.fromEntries(waterPosts[0].water.map(r=>[r.date,r.consumedMl]));
    assert.deepEqual(byDate,{[day(4)]:1050,[day(3)]:300});
    assert.equal(posts.filter(p=>Array.isArray(p.measurements)).length,1,'outros tipos continuam intactos');
    assert.equal(JSON.parse(window.localStorage.getItem('escudofit_history_outbox_v1_qa-user')||'[]').length,0,'fila esvaziada');
  }finally{window.close();}
});

test('uma entrada de água sozinha não é alterada',async()=>{
  const entry={id:'x',payload:{water:[{date:'2026-12-04',consumedMl:700,updatedAtMs:1}]},createdAtMs:1};
  const {window,posts}=await bootWithOutbox([entry]);
  try{
    const waterPosts=posts.filter(p=>Array.isArray(p.water));
    assert.equal(waterPosts.length,1);
    assert.deepEqual(waterPosts[0].water,entry.payload.water);
  }finally{window.close();}
});
