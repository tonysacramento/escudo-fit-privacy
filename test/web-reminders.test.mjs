import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { dueHydration, dueApplication, applicationCycle, overdueAlert }=require('../app/web-reminders.js');

test('hydration is disabled unless explicitly enabled, respects user hours and cadence',()=>{
  const s={enabled:true,intervalHours:2,start:'07:00',end:'22:00'};
  assert.match(dueHydration(s,new Date(2026,9,13,9,0)),/2026-10-13:water:540$/);
  assert.equal(dueHydration(s,new Date(2026,9,13,9,4)),null);
  assert.equal(dueHydration(s,new Date(2026,9,13,6,59)),null);
  assert.equal(dueHydration(s,new Date(2026,9,13,23,0)),null);
  assert.equal(dueHydration({...s,enabled:false},new Date(2026,9,13,9,0)),null);
  assert.equal(dueHydration({...s,start:'22:00',end:'07:00'},new Date(2026,9,13,23,0)),null);
  assert.equal(dueHydration({...s,intervalHours:0},new Date(2026,9,13,9,0)),null);
});

test('application reminder supports daily, weekly and configurable multi-day cycle',()=>{
  const now=new Date(2026,9,13,9,0);
  const s={enabled:true,frequency:'DAILY',weekday:1,intervalDays:3,anchor:'2026-10-10',time:'09:00'};
  assert.match(dueApplication(s,now),/2026-10-13:application:540$/);
  assert.equal(dueApplication(s,new Date(2026,9,13,8,59)),null,'before the reminder time');
  assert.match(dueApplication(s,new Date(2026,9,13,9,4)),/2026-10-13:application:540$/,'first check after the minute still fires');
  assert.match(dueApplication(s,new Date(2026,9,13,18,30)),/2026-10-13:application:540$/,'and any time later that day');
  assert.equal(dueApplication(s,new Date(2026,9,13,18,30)),dueApplication(s,now),'same id all day, so it is sent once');
  assert.equal(dueApplication({...s,enabled:false},now),null);
  assert.equal(dueApplication({...s,anchor:'2026-10-14'},now),null);
  assert.equal(dueApplication({...s,frequency:'OTHER'},now),'2026-10-13:application:540');
  assert.equal(dueApplication({...s,frequency:'OTHER',intervalDays:4},now),null);
  assert.equal(dueApplication({...s,frequency:'WEEKLY',weekday:now.getDay()},now),'2026-10-13:application:540');
  assert.equal(dueApplication({...s,frequency:'WEEKLY',weekday:(now.getDay()+1)%7},now),null);
  assert.equal(dueApplication({...s,time:'99:99'},now),null);
});

test('Web page contains explicit measurement routes, reminders and no false background push claim',()=>{
  const fs=require('node:fs');
  const html=fs.readFileSync('app/index.html','utf8');
  const appJs=fs.readFileSync('app/app.js','utf8');
  const sw=fs.readFileSync('app/sw.js','utf8');
  for(const id of ['profileMeasurementSummary','measurementHistoryList','webHydrationEnabled','webHydrationSave','webApplicationEnabled','webApplicationSave'])
    assert.match(html,new RegExp('id="'+id+'"'));
  assert.match(html,/MEDIDAS CORPORAIS/);
  assert.match(html,/não alteram o calendário nem as notificações do Android/);
  assert.match(html,/navegador fechado/);
  assert.match(appJs,/EscudoFitWebReminders/);
  assert.match(sw,/web-reminders\.js/);
  assert.match(html,/web-v43-sync-recovery-20/);
});

test('missed applications respect cycle, tolerance, reference date, today and dismissals',()=>{
  const {missedApplications:m}=require('../app/web-reminders.js');
  const weekly={frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'2026-10-05'};
  const now=new Date(2026,10,9,10); // Monday 09/11: today is never "missed"
  const at=dates=>dates.map(d=>({scheduledDateIso:d}));
  assert.deepEqual(m(weekly,at(['2026-10-05','2026-10-12','2026-10-21','2026-11-02']),now),
    [{date:'2026-10-26',earliest:'2026-10-23',latest:'2026-10-29'}],'21/10 covers 19/10 (3-day tolerance)');
  assert.deepEqual(m(weekly,at(['2026-10-05','2026-10-12','2026-10-21','2026-11-02']),now,{dismissed:{'2026-10-26':1}}),[]);
  assert.deepEqual(m({...weekly,anchor:'2026-11-03'},[],now),[],'nothing before the reference date');
  assert.deepEqual(m(weekly,at(['2026-10-05','2026-10-12','2026-10-19','2026-10-26']),new Date(2026,10,4,10)),[],
    'the 02/11 dose may still be taken until 05/11');
  assert.deepEqual(m({frequency:'DAILY',anchor:'2026-11-06'},at(['2026-11-06','2026-11-08']),now).map(x=>x.date),['2026-11-07']);
  assert.deepEqual(m({frequency:'OTHER',intervalDays:3,anchor:'2026-11-01'},at(['2026-11-01','2026-11-04']),now).map(x=>x.date),['2026-11-07']);
  assert.equal(m(weekly,[],now).length,5,'every week since the reference date (first dose)');
  assert.equal(m({...weekly,anchor:'2025-01-06'},[],now).length,52,'at most one year back');
  const monthly={frequency:'MONTHLY',anchor:'2026-07-31'};
  assert.deepEqual(m(monthly,at(['2026-07-31','2026-09-02']),now).map(x=>x.date),['2026-09-30','2026-10-31'],
    'same day each month (last day when shorter); 02/09 covers 31/08 within 7 days');
  assert.equal(dueApplication({...monthly,enabled:true,time:'09:00'},new Date(2026,8,30,9,0)),'2026-09-30:application:540');
  assert.deepEqual(m({...weekly,anchor:''},[],now),[]);
  assert.deepEqual(m({...weekly,frequency:'OTHER',intervalDays:1},[],now),[]);
  assert.equal(m(weekly,[{at:'2026-10-26T15:00:00'}],now).some(x=>x.date==='2026-10-26'),false,'legacy entries without scheduledDateIso count by day');
});

test('application shield stays protected inside the cycle and drops only when a dose is due or missed',()=>{
  const day=(d)=>new Date(2026,11,d,10,0);
  const apps=(...dates)=>dates.map(d=>({id:'a'+d,scheduledDateIso:d}));
  // No schedule saved: weekly medication, counted from the last application.
  const none={enabled:false,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:''};
  assert.equal(applicationCycle(none,'MOUNJARO',[],day(7)).status,'NONE');
  assert.equal(applicationCycle(none,'MOUNJARO',apps('2026-12-07'),day(7)).status,'CONFIRMED_TODAY');
  for(const d of [8,9,10,11,12,13])assert.equal(applicationCycle(none,'MOUNJARO',apps('2026-12-07'),day(d)).status,'ON_TRACK','day '+d);
  assert.equal(applicationCycle(none,'MOUNJARO',apps('2026-12-07'),day(8)).next,'2026-12-14');
  assert.equal(applicationCycle(none,'MOUNJARO',apps('2026-12-07'),day(14)).status,'DUE_TODAY');
  assert.equal(applicationCycle(none,'MOUNJARO',apps('2026-12-07'),day(16)).status,'OVERDUE');
  // Daily medication: protected only on the day of the application.
  assert.equal(applicationCycle(none,'SAXENDA',apps('2026-12-07'),day(8)).status,'DUE_TODAY');
  // Saved weekly schedule (Mondays): follows the schedule and the missed-dose rules.
  const weekly={enabled:true,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'2026-11-30',time:'09:00'};
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30','2026-12-07'),day(9)).status,'ON_TRACK');
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30','2026-12-07'),day(9)).next,'2026-12-14');
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30','2026-12-07'),day(14)).status,'DUE_TODAY');
  // Like the Android app: a forgotten dose zeroes the shield from the next day on.
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30'),day(8)).status,'OVERDUE','Monday 07/12 not registered: Tuesday already zero');
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30'),day(11)).status,'OVERDUE');
  // A dose taken a day late still covers the scheduled date, so the shield recovers.
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30','2026-12-08'),day(8)).status,'CONFIRMED_TODAY');
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30','2026-12-08'),day(9)).status,'ON_TRACK');
  // Declining the missed-dose prompt stops the shield from staying down for that date.
  assert.equal(applicationCycle(weekly,'MOUNJARO',apps('2026-11-30'),day(8),{dismissed:{'2026-12-07':1}}).status,'ON_TRACK');
});

test('late-dose alert: once per day from the reminder time, only with the reminder on, silenced by "não" and by a late registration',()=>{
  const at=(d,h,m=0)=>new Date(2026,11,d,h,m);
  const apps=(...dates)=>dates.map(d=>({id:'a'+d,scheduledDateIso:d}));
  const weekly={enabled:true,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'2026-11-30',time:'09:00'};
  // Monday 07/12 was forgotten; Tuesday 08/12 is the first day after.
  assert.equal(overdueAlert(weekly,apps('2026-11-30'),at(8,8,59)),null,'before the reminder time');
  const alert=overdueAlert(weekly,apps('2026-11-30'),at(8,9,0));
  assert.equal(alert.title,'Escudo Fit • Aplicação');
  assert.match(alert.body,/prevista para 07\/12 ainda não foi registrada/);
  assert.equal(alert.id,'2026-12-08:overdue:2026-12-07');
  assert.equal(overdueAlert(weekly,apps('2026-11-30'),at(8,18,30)).id,alert.id,'same id all day, so it is sent once');
  assert.equal(overdueAlert(weekly,apps('2026-11-30'),at(9,10)).id,'2026-12-09:overdue:2026-12-07','new day, new alert while still pending');
  assert.equal(overdueAlert({...weekly,enabled:false},apps('2026-11-30'),at(8,10)),null,'reminder off');
  assert.equal(overdueAlert(weekly,apps('2026-11-30'),at(8,10),{dismissed:{'2026-12-07':1}}),null,'answered "não"');
  assert.equal(overdueAlert(weekly,apps('2026-11-30','2026-12-08'),at(8,10)),null,'late dose registered today covers it');
  assert.equal(overdueAlert(weekly,apps('2026-11-30','2026-12-07'),at(8,10)),null,'nothing pending');
  const two=overdueAlert({...weekly,frequency:'DAILY'},apps('2026-12-05'),at(8,10));
  assert.match(two.body,/aplicações previstas ainda não foram registradas/);
});
