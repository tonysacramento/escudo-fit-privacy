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
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('abertura pede identidade e plano ao mesmo tempo, e histórico e backup ao mesmo tempo',async()=>{
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  try{
    window.scrollTo=()=>{};
    window.HTMLElement.prototype.scrollIntoView=()=>{};
    window.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
      user:{id:'qa-user',email:'qa@example.invalid',name:'Maria'},access_token:'t',refresh_token:'r',entitlement:{mode:'PREMIUM'},
    }));
    const started=[];const finished=[];
    const DELAY=120;
    window.fetch=async(url)=>{
      const path=String(url).replace(/^.*\/api\/v38/,'');
      started.push([path,Date.now()]);
      await sleep(DELAY);
      finished.push([path,Date.now()]);
      let data={};
      if(path==='/entitlement/me')data={mode:'PREMIUM'};
      else if(path==='/me')data={user:{id:'qa-user',email:'qa@example.invalid',name:'Maria'}};
      else if(path==='/history/backup')data={revision:0,entries:[]};
      return {ok:true,status:200,json:async()=>data};
    };
    window.document.getElementById('brandIntro')?.remove();
    window.eval(contract);window.eval(bridge);window.eval(reminders);window.eval(js);
    await sleep(DELAY*5);
    const at=name=>started.find(([p])=>p===name)?.[1];
    const doneAt=name=>finished.find(([p])=>p===name)?.[1];
    assert.ok(at('/me')&&at('/entitlement/me'),'ambas chamadas feitas');
    assert.ok(at('/entitlement/me')<doneAt('/me'),'o plano é pedido antes de a identidade responder');
    assert.ok(at('/history')&&at('/history/backup'));
    assert.ok(at('/history/backup')<doneAt('/history'),'o backup é pedido antes de o histórico responder');
  }finally{window.close();}
});
