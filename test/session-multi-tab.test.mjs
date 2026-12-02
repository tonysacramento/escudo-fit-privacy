import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

// Owner report (01/12): "a sessão fica encerrando". Server logs showed a successful token renewal
// followed seconds later by a renewal with the old refresh token (401) and a new Google login.
// The server rotates refresh tokens, so a second tab must use the newest stored token.
const html=readFileSync('app/index.html','utf8');
const files=['app/history-sync-contract.js','app/history-backup-bridge.js','app/web-reminders.js','app/monthly-summary.js','app/app.js'].map(f=>readFileSync(f,'utf8'));
const KEY='escudofit_web_auth_v1';
const pause=(ms=120)=>new Promise(r=>setTimeout(r,ms));
const user={id:'u1',email:'u1@example.invalid',name:'U1'};

async function tab({stored,onRefresh,validAccess}){
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window; w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.localStorage.setItem(KEY,JSON.stringify(stored));
  const calls=[];
  const res=(status,data={})=>({ok:status>=200&&status<300,status,json:async()=>data});
  w.fetch=async(url,opts={})=>{
    const u=String(url),bearer=(opts.headers||{}).Authorization||'';
    calls.push([u.replace(/^.*\/api\/v38/,''),bearer,opts.body||'']);
    if(u.endsWith('/auth/refresh'))return onRefresh(w,JSON.parse(opts.body).refresh_token,res);
    if(u.endsWith('/me')||u.endsWith('/entitlement/me')){
      if(![].concat(validAccess).some(a=>bearer==='Bearer '+a))return res(401);
      return u.endsWith('/entitlement/me')?res(200,{mode:'VIP_LIFETIME'}):res(200,{user});
    }
    if(u.endsWith('/history'))return res(200,{});
    if(u.endsWith('/history/backup'))return res(200,{revision:0,entries:[]});
    return res(200);
  };
  for(const c of files)w.eval(c);
  await pause();
  return {w,calls,stored:()=>JSON.parse(w.localStorage.getItem(KEY)||'null')};
}

test('a renewal already done by another tab is reused instead of sending the old token',async()=>{
  // This tab still holds r1/a1 in storage at boot, but another tab renews to r2/a2 while we wait.
  const {w,calls,stored}=await tab({
    stored:{user,access_token:'a1',refresh_token:'r1',entitlement:{mode:'VIP_LIFETIME'}},
    validAccess:'a2',
    onRefresh:(w,token,res)=>{
      // Simulate the other tab winning the race: it saved r2/a2, so r1 is now rejected.
      w.localStorage.setItem(KEY,JSON.stringify({user,access_token:'a2',refresh_token:'r2',entitlement:{mode:'VIP_LIFETIME'}}));
      return token==='r2'?res(200,{access_token:'a3',refresh_token:'r3'}):res(401);
    },
  });
  try{
    assert.notEqual(stored(),null,'session kept');
    assert.equal(stored().refresh_token,'r2');
    assert.equal(w.document.documentElement.dataset.entry,'app','user stays in the app, not sent to login');
    assert.ok(calls.some(([p,b])=>p==='/me'&&b==='Bearer a2'),'retried with the token renewed by the other tab');
  }finally{w.close()}
});

test('a token renewed by another tab before ours starts is adopted without calling the server',async()=>{
  let refreshCalls=0;
  const {w,calls,stored}=await tab({
    stored:{user,access_token:'a1',refresh_token:'r1',entitlement:{mode:'VIP_LIFETIME'}},
    validAccess:['a1','a9'],
    onRefresh:(w,token,res)=>{refreshCalls++;return res(200,{access_token:'x',refresh_token:'y'})},
  });
  try{
    assert.equal(w.document.documentElement.dataset.entry,'app');
    // Another tab renews and saves; this tab must follow it and not overwrite it later.
    w.localStorage.setItem(KEY,JSON.stringify({user,access_token:'a9',refresh_token:'r9',entitlement:{mode:'VIP_LIFETIME'}}));
    w.dispatchEvent(new w.StorageEvent('storage',{key:KEY}));
    w.document.dispatchEvent(new w.Event('visibilitychange'));
    await pause();
    assert.equal(stored().refresh_token,'r9','newer token from the other tab is kept');
    assert.equal(refreshCalls,0);
    assert.ok(calls.some(([p,b])=>p==='/entitlement/me'&&b==='Bearer a9'),'uses the other tab token');
  }finally{w.close()}
});

test('a token really revoked by the server still ends the session',async()=>{
  const {w,stored}=await tab({
    stored:{user,access_token:'a1',refresh_token:'r1',entitlement:{mode:'VIP_LIFETIME'}},
    validAccess:'never',
    onRefresh:(w,token,res)=>res(401),
  });
  try{
    assert.equal(stored(),null);
    assert.notEqual(w.document.documentElement.dataset.entry,'app');
  }finally{w.close()}
});
