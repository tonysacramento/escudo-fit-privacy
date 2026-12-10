import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { trialEnding }=require('../app/web-reminders.js');
const { JSDOM }=require('jsdom');
const html=readFileSync('app/index.html','utf8');
const lib=readFileSync('app/web-reminders.js','utf8');
const pause=(ms=30)=>new Promise(r=>setTimeout(r,ms));
const trial=(expiresAt,mode='TRIAL_14D')=>({mode,isActive:true,expiresAt});
const at=(d,h=10)=>new Date(2026,11,d,h,0);

test('trialEnding: only inside the last 3 calendar days, with the right wording',()=>{
  const exp=new Date(2026,11,18,11,18).toISOString();
  assert.equal(trialEnding(trial(exp),at(14)),null);
  assert.match(trialEnding(trial(exp),at(15)).text,/termina em 3 dias \(18\/12\)/);
  assert.match(trialEnding(trial(exp),at(17)).text,/termina amanhã/);
  assert.match(trialEnding(trial(exp),at(18,9)).text,/termina hoje/);
  assert.match(trialEnding(trial(exp),at(15)).text,/Quando ele terminar, você poderá assinar o Premium/);
  assert.doesNotMatch(trialEnding(trial(exp),at(15)).text,/escolha um plano/,'purchase is refused during an active trial: never ask to buy now');
  assert.equal(trialEnding(trial(exp),at(18,12)),null,'already expired: the locked screen takes over');
});
test('trialEnding: paid, lifetime, free, invalid or missing expiry get nothing',()=>{
  const exp=new Date(2026,11,18,11,18).toISOString();
  for(const mode of ['PREMIUM','VIP_LIFETIME','FREE'])assert.equal(trialEnding(trial(exp,mode),at(16)),null);
  assert.equal(trialEnding(trial('lixo'),at(16)),null);
  assert.equal(trialEnding({mode:'TRIAL_14D'},at(16)),null);
  assert.equal(trialEnding({mode:'TRIAL_14D',isActive:false,expiresAt:exp},at(16)),null);
  assert.ok(trialEnding(trial(exp,'TRIAL_30D'),at(16)));
  assert.ok(trialEnding(trial(exp,'VIP_TEMPORARY'),at(16)));
});
test('notice: "Agora não" hides it for today, but not on the last day; alert fires once a day',async()=>{
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  try{
    const shown=[],toasts=[];
    window.Notification=function(){};window.Notification.permission='granted';
    Object.defineProperty(window.navigator,'serviceWorker',{value:{getRegistration:async()=>({showNotification:async(t,o)=>{shown.push({t,b:o.body})}})}});
    window.eval(lib);
    const ent=trial(new Date(2026,11,18,11,18).toISOString());
    const ui=window.EscudoFitWebReminders.mount({getContext:()=>({authenticated:true,userId:'u1',water:0,waterGoal:0,medication:'',applications:[],entitlement:ent}),onToast:x=>toasts.push(x)});
    assert.ok(ui.trialNotice(at(16)));
    ui.dismissTrialNotice(at(16));
    assert.equal(ui.trialNotice(at(16,18)),null);
    assert.ok(ui.trialNotice(at(17)),'comes back the next day');
    ui.dismissTrialNotice(at(18,9));
    assert.ok(ui.trialNotice(at(18,9)),'last day ignores the dismissal');
    ui.tick(at(16));ui.tick(at(16,15));await pause();
    assert.equal(shown.filter(x=>x.t==='Escudo Fit • Teste grátis').length,1);
    ui.tick(at(17));await pause();
    assert.equal(shown.filter(x=>x.t==='Escudo Fit • Teste grátis').length,2);
    await pause();
  }finally{window.close()}
});
test('the banner exists in the home screen and points to the purchase page',()=>{
  const doc=new JSDOM(html).window.document;
  assert.equal(doc.getElementById('trialEndingCard').classList.contains('hidden'),true);
  assert.equal(doc.getElementById('trialEndingPlans').getAttribute('href'),'./comprar/');
  assert.ok(doc.getElementById('trialEndingLater'));
});
