import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { JSDOM }=require('jsdom');

require('../app/monthly-summary.js');
const M=globalThis.EscudoMonthlySummary;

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
    day(10,[{id:'m-c',activityType:'WALKING',durationMinutes:20,timestampMs:at(10,7)}]),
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
    assert.equal(get('monthlyWorkouts').textContent,'3');
    assert.equal(get('monthlyMinutes').textContent,'1h50');
    assert.equal(get('monthlyProtected').textContent,'2');
    assert.equal(get('monthlyStreak').textContent,'2');
    assert.match(get('monthlyTopType').textContent,/Musculação • 3 dias ativos/);
    assert.equal(get('monthlyCalendar').querySelectorAll('span.done').length,2);
    assert.equal(get('monthlyCalendar').querySelectorAll('span.partial').length,1);
    assert.ok(!get('monthlyHevyLink').classList.contains('hidden'),'Hevy link when the month has imported workouts');
    assert.equal(get('monthlySummaryMonth').value,key);
    const teaser=get('movementMonthTeaser');
    if(now.getDate()<=7){
      assert.ok(!teaser.classList.contains('hidden'));
      assert.match(teaser.textContent,/3 treinos • 1h50 • 2 dias protegidos/);
    }else assert.ok(teaser.classList.contains('hidden'));
  }finally{w.close()}
});
