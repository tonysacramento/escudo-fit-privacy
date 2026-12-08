import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');
const html=readFileSync('app/index.html','utf8');
const lib=readFileSync('app/web-reminders.js','utf8');
const pause=(ms=30)=>new Promise(r=>setTimeout(r,ms));

test('late-dose alert is shown like the water alert (toast + system notification) once per day',async()=>{
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  try{
    const shown=[],toasts=[];
    window.Notification=function(){};window.Notification.permission='granted';
    Object.defineProperty(window.navigator,'serviceWorker',{value:{getRegistration:async()=>({showNotification:async(title,opts)=>{shown.push({title,body:opts.body,tag:opts.tag})}})}});
    window.eval(lib);
    window.localStorage.setItem('escudofit_web_reminder_prefs_v1_u1',JSON.stringify({
      hydration:{enabled:false,intervalHours:2,start:'07:00',end:'22:00'},
      application:{enabled:true,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'2026-11-30',time:'09:00'},
      sent:{},missedDismissed:{}
    }));
    const ui=window.EscudoFitWebReminders.mount({
      getContext:()=>({authenticated:true,userId:'u1',water:0,waterGoal:0,medication:'MOUNJARO',
        applications:[{id:'a1',scheduledDateIso:'2026-11-30'}]}),
      onToast:text=>toasts.push(text),
    });
    ui.tick(new Date(2026,11,8,8,30));
    await pause();
    assert.equal(shown.length,0,'before the reminder time');
    ui.tick(new Date(2026,11,8,9,5));
    await pause();
    assert.equal(shown.length,1);
    assert.equal(shown[0].title,'Escudo Fit • Aplicação');
    assert.match(shown[0].body,/prevista para 07\/12 ainda não foi registrada/);
    assert.match(toasts.at(-1),/Confirme no Escudo Fit/);
    ui.tick(new Date(2026,11,8,15,0));
    await pause();
    assert.equal(shown.length,1,'not repeated on the same day');
    ui.tick(new Date(2026,11,9,9,5));
    await pause();
    assert.equal(shown.length,2,'next day while still pending');
  }finally{window.close()}
});

test('dose-day reminder fires on the first visible check after the time, once, and not when already registered',async()=>{
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  try{
    const shown=[];
    window.Notification=function(){};window.Notification.permission='granted';
    Object.defineProperty(window.navigator,'serviceWorker',{value:{getRegistration:async()=>({showNotification:async(title,opts)=>{shown.push({title,body:opts.body})}})}});
    window.eval(lib);
    window.localStorage.setItem('escudofit_web_reminder_prefs_v1_u2',JSON.stringify({
      hydration:{enabled:false,intervalHours:2,start:'07:00',end:'22:00'},
      application:{enabled:true,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'2026-11-30',time:'09:00'},
      sent:{},missedDismissed:{}
    }));
    let applications=[{id:'a1',scheduledDateIso:'2026-11-30'}];
    const ui=window.EscudoFitWebReminders.mount({
      getContext:()=>({authenticated:true,userId:'u2',water:0,waterGoal:0,medication:'MOUNJARO',applications}),
      onToast:()=>{},
    });
    ui.tick(new Date(2026,11,7,8,30)); // Monday 07/12, before the time
    await pause();
    assert.equal(shown.length,0);
    ui.tick(new Date(2026,11,7,14,10)); // page opened in the afternoon
    await pause();
    assert.equal(shown.length,1);
    assert.match(shown[0].body,/Hoje é o dia da sua aplicação/);
    ui.tick(new Date(2026,11,7,16,0));
    await pause();
    assert.equal(shown.length,1,'once per day');
    // another day of the cycle where the dose is registered: no reminder
    applications=[{id:'a1',scheduledDateIso:'2026-11-30'},{id:'a2',scheduledDateIso:'2026-12-07'},{id:'a3',scheduledDateIso:'2026-12-14'}];
    ui.tick(new Date(2026,11,14,15,0));
    await pause();
    assert.equal(shown.length,1,'already registered today');
  }finally{window.close()}
});

test('"Não vou registrar" silences the reminders for that date but never raises the shield',async()=>{
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const {window}=dom;
  try{
    const shown=[];
    window.Notification=function(){};window.Notification.permission='granted';
    Object.defineProperty(window.navigator,'serviceWorker',{value:{getRegistration:async()=>({showNotification:async(title,opts)=>{shown.push({title,body:opts.body})}})}});
    window.eval(lib);
    window.localStorage.setItem('escudofit_web_reminder_prefs_v1_u3',JSON.stringify({
      hydration:{enabled:false,intervalHours:2,start:'07:00',end:'22:00'},
      application:{enabled:true,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'2026-11-30',time:'09:00'},
      sent:{},missedDismissed:{}
    }));
    const ui=window.EscudoFitWebReminders.mount({
      getContext:()=>({authenticated:true,userId:'u3',water:0,waterGoal:0,medication:'MOUNJARO',
        applications:[{id:'a1',scheduledDateIso:'2026-11-30'}]}),
      onToast:()=>{},
    });
    const tue=new Date(2026,11,8,10,0); // Monday 07/12 forgotten
    assert.equal(ui.cycleStatus(tue).status,'OVERDUE');
    assert.deepEqual([...ui.doseReminder(tue).pending],['2026-12-07']);
    ui.dismissMissed('2026-12-07');
    assert.equal(ui.cycleStatus(tue).status,'OVERDUE','shield still at 0%');
    assert.deepEqual([...ui.doseReminder(tue).pending],[],'card hidden');
    ui.tick(tue);
    await pause();
    assert.equal(shown.length,0,'no notification for a dismissed date');
    // The dose day itself: dismissing today silences the dose-day notification too.
    const mon=new Date(2026,11,14,12,0);
    ui.dismissMissed('2026-12-14');
    ui.tick(mon);
    await pause();
    assert.equal(shown.length,0);
  }finally{window.close()}
});
