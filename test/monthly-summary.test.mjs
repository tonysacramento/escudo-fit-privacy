import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

require('../app/monthly-summary.js');
const M=globalThis.EscudoMonthlySummary;

const pick=(w,sel,val)=>{sel.value=val;sel.dispatchEvent(new w.Event('change',{bubbles:true}))};
const monthKeyOfDate=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');

test('summary counts workouts, minutes, protected days, streak and Hevy imports for one month',()=>{
  const acts=[
    {id:'hc-1',type:'STRENGTH',duration:45,date:'2026-11-03'},
    {id:'m-1',type:'WALKING',duration:20,date:'2026-11-04'},
    {id:'hc-2',type:'STRENGTH',duration:20,date:'2026-11-05'},
    {id:'m-2',type:'WALKING',duration:15,date:'2026-11-05'},
    {id:'hc-3',type:'STRENGTH',duration:60,date:'2026-11-20'},
    {id:'m-3',type:'RUNNING',duration:30,date:'2026-10-31'},
  ];
  const s=M.summarize(acts,'2026-11',[{date:'2026-11-03',steps:8000},{date:'2026-11-04',steps:4000},{date:'2026-10-02',steps:9000}]);
  assert.equal(s.workouts,5);
  assert.equal(s.minutes,160);
  assert.equal(s.activeDays,4);
  assert.equal(s.protectedDays,3,'03 (45), 05 (20+15) and 20 (60); 04 has only 20 min');
  assert.equal(s.longestStreak,3);
  assert.equal(s.topType,'STRENGTH');
  assert.equal(s.importedCount,3);
  assert.equal(s.stepsTotal,12000);
  assert.equal(s.stepsDays,2);
  assert.equal(s.monthName,'novembro');
  assert.equal(M.formatDuration(244),'4h04');
  assert.equal(M.formatDuration(45),'45 min');
});

test('home teaser only in the first 7 days, about the previous month; months list excludes the current one',()=>{
  assert.equal(M.teaserMonth(new Date(2026,11,1)),'2026-11');
  assert.equal(M.teaserMonth(new Date(2026,11,7)),'2026-11');
  assert.equal(M.teaserMonth(new Date(2026,11,8)),null);
  assert.equal(M.teaserMonth(new Date(2027,0,3)),'2026-12');
  const acts=[{date:'2026-12-01'},{date:'2026-11-10'},{date:'2026-09-02'}];
  assert.deepEqual(M.availableMonths(acts,new Date(2026,11,1)),['2026-11','2026-09']);
});

test('Movement screen shows the summary from synced history and the home card teases it',async()=>{
  const html=readFileSync('app/index.html','utf8');
  const files=['app/history-sync-contract.js','app/history-backup-bridge.js','app/web-reminders.js','app/monthly-summary.js','app/app.js'].map(f=>readFileSync(f,'utf8'));
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window; w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({user:{id:'qa',email:'qa@example.invalid',name:'QA'},access_token:'t',refresh_token:'r',entitlement:{mode:'VIP_LIFETIME'}}));
  const now=new Date();
  const prev=new Date(now.getFullYear(),now.getMonth()-1,1);
  const key=prev.getFullYear()+'-'+String(prev.getMonth()+1).padStart(2,'0');
  const at=(d,h)=>new Date(prev.getFullYear(),prev.getMonth(),d,h).getTime();
  const day=(d,records)=>({date:key+'-'+String(d).padStart(2,'0'),updatedAtMs:Date.now(),records});
  const movement=[
    day(3,[{id:'hc-a',activityType:'STRENGTH',durationMinutes:50,timestampMs:at(3,18)}]),
    day(4,[{id:'hc-b',activityType:'STRENGTH',durationMinutes:40,timestampMs:at(4,18)}]),
    day(10,[{id:'m-c',activityType:'WALKING',durationMinutes:20,timestampMs:at(10,7)},{id:'m-d',activityType:'WALKING',durationMinutes:5,timestampMs:at(10,19)}]),
  ];
  w.fetch=async(url)=>{
    const u=String(url);let d={};
    if(u.endsWith('/entitlement/me'))d={mode:'VIP_LIFETIME'};
    else if(u.endsWith('/me'))d={user:{id:'qa',email:'qa@example.invalid',name:'QA'}};
    else if(u.endsWith('/history'))d={movement};
    else if(u.endsWith('/history/backup'))d={revision:0,entries:[]};
    return {ok:true,status:200,json:async()=>d};
  };
  for(const c of files)w.eval(c);
  await new Promise(r=>setTimeout(r,150));
  const get=id=>w.document.getElementById(id);
  try{
    assert.ok(!get('monthlySummaryCard').classList.contains('hidden'));
    assert.equal(get('monthlySummaryMonth').value,now.getDate()>=2?monthKeyOfDate(now):key,'abre no mês atual a partir do dia 2');
    if(now.getDate()>=2)assert.equal(get('monthlyWorkoutsDelta').textContent,'mês em andamento','mês atual não compara com o mês cheio anterior');
    pick(w,get('monthlySummaryMonth'),key);
    assert.equal(get('monthlyWorkouts').textContent,'4');
    assert.doesNotMatch(get('monthlyWorkoutsDelta').textContent,/em andamento/,'mês completo não mostra o aviso');
    assert.equal(get('monthlyMinutes').textContent,'1h55');
    assert.equal(get('monthlyProtected').textContent,'2');
    assert.equal(get('monthlyStreak').textContent,'2');
    const opts=[...get('monthlySummaryMonth').options];
    assert.equal(opts.length,2,'mês atual + mês com dados');
    assert.match(opts[0].textContent,/ • atual$/);
    assert.ok(opts[0].textContent.length<=26,"rótulo curto cabe em uma linha");
    assert.equal(get('monthlySummaryMonth').value,key,'abre no último mês completo com dados');
    assert.match(get('monthlyTopType').textContent,/^4 treinos em 3 dias • mais frequente: Musculação$/);
    assert.equal(get('monthlyCalendar').querySelectorAll('span.done').length,2);
    assert.equal(get('monthlyCalendar').querySelectorAll('span.partial').length,1);
    assert.ok(!get('monthlyHevyLink').classList.contains('hidden'),'Hevy link when the month has imported workouts');
    assert.equal(get('monthlySummaryMonth').value,key);
    const teaser=get('movementMonthTeaser');
    if(now.getDate()<=7){
      assert.ok(!teaser.classList.contains('hidden'));
      assert.match(teaser.textContent,/4 treinos • 1h55 • 2 dias protegidos/);
    }else assert.ok(teaser.classList.contains('hidden'));
  }finally{w.close()}
});

test('water, nutrition and applications month summaries follow each shield rule',()=>{
  const w=M.summarizeWater([{date:'2026-11-01',consumedMl:2500},{date:'2026-11-02',consumedMl:2450},{date:'2026-11-05',consumedMl:1200},{date:'2026-10-31',consumedMl:3000}],'2026-11',()=>2450);
  assert.equal(w.sum,6150);assert.equal(w.activeDays,3);assert.equal(w.protectedDays,2);assert.equal(w.longestStreak,2);
  assert.equal(M.summarizeWater([{date:'2026-11-01',consumedMl:2500}],'2026-11',()=>0).protectedDays,0,'no weight, no goal, no protected day');
  const meal=p=>({proteinG:p});
  const n=M.summarizeNutrition([{date:'2026-11-03',meals:[1,2,3,4,5].map(()=>meal(20))},{date:'2026-11-04',meals:[meal(30),meal(10)]},{date:'2026-11-06',meals:[]}],'2026-11');
  assert.equal(n.meals,7);assert.equal(n.protein,140);assert.equal(n.activeDays,2);assert.equal(n.protectedDays,1);assert.equal(n.proteinAverage,70);
  const a=M.summarizeApplications([{scheduledDateIso:'2026-11-07',site:'Abdômen esquerdo'},{scheduledDateIso:'2026-11-14',site:'Abdômen esquerdo'},{at:'2026-11-21T12:00:00',site:'Coxa direita'},{scheduledDateIso:'2026-10-31'}],'2026-11');
  assert.equal(a.count,3);assert.equal(a.protectedDays,3);assert.equal(a.topSite,'Abdômen esquerdo');
});

test('Hydration, Nutrition and Applications screens show their own month summary',async()=>{
  const html=readFileSync('app/index.html','utf8');
  const files=['app/history-sync-contract.js','app/history-backup-bridge.js','app/web-reminders.js','app/monthly-summary.js','app/app.js'].map(f=>readFileSync(f,'utf8'));
  const dom=new JSDOM(html,{url:'https://escudofit.example/app/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window; w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({user:{id:'qa',email:'qa@example.invalid',name:'QA'},access_token:'t',refresh_token:'r',entitlement:{mode:'VIP_LIFETIME'}}));
  const now=new Date(),prev=new Date(now.getFullYear(),now.getMonth()-1,1);
  const key=prev.getFullYear()+'-'+String(prev.getMonth()+1).padStart(2,'0');
  const date=d=>key+'-'+String(d).padStart(2,'0');
  const ms=d=>new Date(prev.getFullYear(),prev.getMonth(),d,12).getTime();
  const history={
    weights:[{id:'w1',weightKg:70,timestampMs:ms(1)-86400000}], // goal 2450 ml
    water:[{date:date(2),consumedMl:2500,updatedAtMs:ms(2)},{date:date(3),consumedMl:1000,updatedAtMs:ms(3)}],
    nutrition:[{date:date(4),updatedAtMs:ms(4),meals:[1,2,3,4,5].map(i=>({id:'n'+i,mealType:'LUNCH',proteinG:20,timestampMs:ms(4)+i}))}],
    applications:[{id:'a1',applicationSite:'ABDOMEN_LEFT',appliedAtMs:ms(7),scheduledDateIso:date(7)}],
  };
  w.fetch=async(url)=>{
    const u=String(url);let d={};
    if(u.endsWith('/entitlement/me'))d={mode:'VIP_LIFETIME'};
    else if(u.endsWith('/me'))d={user:{id:'qa',email:'qa@example.invalid',name:'QA'}};
    else if(u.endsWith('/history'))d=history;
    else if(u.endsWith('/history/backup'))d={revision:0,entries:[]};
    return {ok:true,status:200,json:async()=>d};
  };
  for(const c of files)w.eval(c);
  await new Promise(r=>setTimeout(r,150));
  const get=id=>w.document.getElementById(id);
  try{
    for(const id of ['waterMonthlyCard','nutritionMonthlyCard','applicationMonthlyCard']){
      const sel=get(id).querySelector('select');
      assert.equal(sel.value,now.getDate()>=2?monthKeyOfDate(now):key,id+' abre no mês atual a partir do dia 2');
      assert.match(sel.options[0].textContent,/ • atual$/);
      pick(w,sel,key);
    }
    const water=get('waterMonthlyCard');
    assert.ok(!water.classList.contains('hidden'));
    assert.match(water.textContent,/3,5 Lde água no mês/);
    assert.equal(water.querySelectorAll('.monthly-calendar span.done').length,1);
    assert.equal(water.querySelectorAll('.monthly-calendar span.partial').length,1);
    const nut=get('nutritionMonthlyCard');
    assert.match(nut.textContent,/5refeições registradas/);
    assert.match(nut.textContent,/20 g de proteína|100 g de proteína no mês/);
    assert.equal(nut.querySelectorAll('.monthly-calendar span.done').length,1);
    const app=get('applicationMonthlyCard');
    assert.match(app.textContent,/1aplicação confirmada/);
    assert.ok(!/semaglut|tirzepat|ozempic|mounjaro/i.test(app.textContent),'no medication names');
    const teaser=get('waterMonthTeaser');
    if(now.getDate()<=7)assert.match(teaser.textContent,/3,5 L • 1 dia com meta/);
    else assert.ok(teaser.classList.contains('hidden'));
  }finally{w.close()}
});

test('selectableMonths: mês atual sempre primeiro (em andamento) quando há qualquer registro; padrão é o mês atual a partir do dia 2',()=>{
  const now=new Date(2026,11,3);
  const acts=[{date:'2026-11-10'},{date:'2026-09-02'}];
  assert.deepEqual(M.selectableMonths(acts,now),['2026-12','2026-11','2026-09']);
  assert.equal(M.defaultMonth(acts,now),'2026-12','dia 3: abre no mês atual');
  assert.equal(M.defaultMonth(acts,new Date(2026,11,2)),'2026-12','dia 2: já abre no mês atual');
  assert.equal(M.defaultMonth(acts,new Date(2026,11,1)),'2026-11','dia 1: ainda abre no último mês completo');
  assert.equal(M.defaultMonth([{date:'2026-12-02'}],new Date(2026,11,1)),'2026-12','dia 1 sem mês completo: abre no atual');
  // com registro no mês atual
  assert.deepEqual(M.selectableMonths([{date:'2026-12-02'},{date:'2026-11-10'}],now),['2026-12','2026-11']);
  // só o mês atual: abre nele
  assert.deepEqual(M.selectableMonths([{date:'2026-12-02'}],now),['2026-12']);
  assert.equal(M.defaultMonth([{date:'2026-12-02'}],now),'2026-12');
  // sem nenhum registro: nada a resumir
  assert.deepEqual(M.selectableMonths([],now),[]);
  assert.deepEqual(M.selectableMonths(null,now),[]);
  // limite de meses passados continua valendo; o atual não conta nele
  const many=['2026-11','2026-10','2026-09','2026-08','2026-07','2026-06','2026-05'].map(m=>({date:m+'-05'}));
  assert.equal(M.selectableMonths(many,now).length,7);
  // availableMonths segue sem o mês atual (usado pelo teaser e pelos outros escudos)
  assert.deepEqual(M.availableMonths([{date:'2026-12-01'},{date:'2026-11-10'}],now),['2026-11']);
});

test('o resumo do mês atual conta só o que já foi gravado',()=>{
  const acts=[{date:'2026-12-02',type:'STRENGTH',duration:50,at:Date.UTC(2026,11,2,20)},{date:'2026-12-03',type:'WALKING',duration:35,at:Date.UTC(2026,11,3,10)}];
  const s=M.summarize(acts,'2026-12',[]);
  assert.equal(s.monthName,'dezembro');
  assert.equal(s.workouts,2);
  assert.equal(s.protectedDays,2);
});

test('escudos por lista de datas (água, nutrição, aplicação): mês atual na lista e abertura a partir do dia 2',()=>{
  const dates=['2026-11-10','2026-09-02'];
  assert.deepEqual(M.selectableFromDates(dates,new Date(2026,11,3)),['2026-12','2026-11','2026-09']);
  assert.deepEqual(M.selectableFromDates(['2026-12-01'],new Date(2026,11,3)),['2026-12']);
  assert.deepEqual(M.selectableFromDates([],new Date(2026,11,3)),[]);
  assert.deepEqual(M.selectableFromDates(null,new Date(2026,11,3)),[]);
  assert.equal(M.defaultFromDates(dates,new Date(2026,11,3)),'2026-12');
  assert.equal(M.defaultFromDates(dates,new Date(2026,11,2)),'2026-12');
  assert.equal(M.defaultFromDates(dates,new Date(2026,11,1)),'2026-11');
  assert.equal(M.defaultFromDates(['2026-12-01'],new Date(2026,11,1)),'2026-12');
  // monthsFromDates segue sem o mês atual (usado pelo teaser)
  assert.deepEqual(M.monthsFromDates(['2026-12-01','2026-11-10'],new Date(2026,11,3)),['2026-11']);
});
