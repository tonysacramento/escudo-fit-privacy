/* Escudo Fit Web: visible-page reminders only. Not a push subscription or Android scheduler. */
(function(root){
  'use strict';
  const PREFIX='escudofit_web_reminder_prefs_v1_';
  const defaults=()=>({
    hydration:{enabled:false,intervalHours:2,start:'07:00',end:'22:00'},
    application:{enabled:false,frequency:'WEEKLY',weekday:1,intervalDays:7,anchor:'',time:'09:00'},
    sent:{}
  });
  const dayKey=(date)=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  const minutes=(value)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value||''))?Number(value.slice(0,2))*60+Number(value.slice(3,5)):null;
  const dueHydration=(setting,now)=>{
    if(!setting?.enabled)return null;
    const every=Number(setting.intervalHours);
    const start=minutes(setting.start),end=minutes(setting.end);
    if(![1,2,3].includes(every)||start===null||end===null||start>=end)return null;
    const at=now.getHours()*60+now.getMinutes();
    if(at<start||at>end)return null;
    const slots=Math.floor((at-start)/(every*60));
    const next=start+slots*every*60;
    if(at-next<0||at-next>2||next>end)return null;
    return dayKey(now)+':water:'+next;
  };
  const dueApplication=(setting,now)=>{
    if(!setting?.enabled)return null;
    const at=minutes(setting.time);
    if(at===null)return null;
    const nowMinutes=now.getHours()*60+now.getMinutes();
    // From the reminder time to the end of the day: the exact minute rarely finds the page open, so the first
    // visible check after it fires (the id is per day, so it is sent once).
    if(nowMinutes<at)return null;
    const today=dayKey(now);
    const anchor=String(setting.anchor||'');
    const anchorDate=/^\d{4}-\d{2}-\d{2}$/.test(anchor)?new Date(anchor+'T12:00:00'):null;
    if(!anchorDate||Number.isNaN(anchorDate.getTime()))return null;
    const todayNoon=new Date(now.getFullYear(),now.getMonth(),now.getDate(),12);
    const delta=Math.round((todayNoon-anchorDate)/(24*60*60*1000));
    if(delta<0)return null;
    let scheduled=false;
    if(setting.frequency==='DAILY')scheduled=true;
    if(setting.frequency==='WEEKLY')scheduled=now.getDay()===Number(setting.weekday);
    if(setting.frequency==='MONTHLY')scheduled=monthlyOn(todayNoon,anchorDate);
    if(setting.frequency==='OTHER'){
      const every=Number(setting.intervalDays);
      scheduled=Number.isInteger(every)&&every>=2&&every<=30&&delta%every===0;
    }
    return scheduled?today+':application:'+at:null;
  };
  const parseDay=key=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(key||'')))return null;
    const d=new Date(key+'T12:00:00');return Number.isNaN(d.getTime())||dayKey(d)!==key?null:d;
  };
  const addDays=(date,n)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()+n,12);
  // Days within which an application still covers a scheduled date (a weekly dose
  // taken a couple of days late is not "missed").
  const scheduleTolerance=setting=>setting?.frequency==='DAILY'?0:setting?.frequency==='MONTHLY'?7:
    Math.floor(((setting?.frequency==='WEEKLY'?7:Number(setting?.intervalDays))-1)/2);
  // Monthly: same day of month as the reference date (last day for shorter months).
  const monthlyOn=(date,anchor)=>{
    const last=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
    return date.getDate()===Math.min(anchor.getDate(),last);
  };
  const scheduledOn=(setting,date,anchor)=>{
    const delta=Math.round((date-anchor)/86400000);
    if(delta<0)return false;
    if(setting.frequency==='DAILY')return true;
    if(setting.frequency==='WEEKLY')return date.getDay()===Number(setting.weekday);
    if(setting.frequency==='MONTHLY')return monthlyOn(date,anchor);
    const every=Number(setting.intervalDays);
    return setting.frequency==='OTHER'&&Number.isInteger(every)&&every>=2&&every<=30&&delta%every===0;
  };
  /** Past scheduled dates (oldest first) with no application within the tolerance,
   * from the schedule's reference date (first dose), looking back at most lookbackDays.
   * Only uses a schedule the person saved; the date of today is never "missed". */
  const missedApplications=(setting,applications,now,{lookbackDays=366,dismissed={},strict=false}={})=>{
    const anchor=parseDay(setting?.anchor);
    if(!anchor||!['DAILY','WEEKLY','MONTHLY','OTHER'].includes(setting.frequency))return [];
    if(setting.frequency==='OTHER'&&!(Number.isInteger(Number(setting.intervalDays))&&
      Number(setting.intervalDays)>=2&&Number(setting.intervalDays)<=30))return [];
    const tol=scheduleTolerance(setting);
    const applied=new Set((Array.isArray(applications)?applications:[]).map(item=>
      item?.scheduledDateIso||(item?.at?dayKey(new Date(item.at)):'')).filter(Boolean));
    const today=new Date(now.getFullYear(),now.getMonth(),now.getDate(),12);
    let day=addDays(today,-lookbackDays);if(day<anchor)day=anchor;
    const missed=[];
    for(;day<today;day=addDays(day,1)){
      const key=dayKey(day);
      if(!scheduledOn(setting,day,anchor)||dismissed[key])continue;
      let covered=false;
      for(let k=-tol;k<=tol&&!covered;k++)covered=applied.has(dayKey(addDays(day,k)));
      // A late application may still be inside the window that ends after today.
      // strict (shield): no grace window, a past dose without registration counts from the next day on.
      if(!strict&&!covered&&addDays(day,tol)>=today)continue;
      if(!covered)missed.push({date:key,earliest:dayKey(addDays(day,-tol)),
        latest:dayKey(addDays(day,Math.min(tol,Math.round((today-day)/86400000)-1)))});
    }
    return missed;
  };
  // Daily medications (liraglutide and oral semaglutide); everything else in the catalog is weekly.
  const DAILY_MEDICATIONS=new Set(['SAXENDA','VICTOZA','LIPOLESS','OLIRE','LIRUX','RYBELSUS']);
  const dayNumber=key=>{const d=parseDay(key);return d?Math.round(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000):null};
  const addKeyDays=(key,n)=>dayKey(addDays(parseDay(key),n));
  /** Shield state of the application, like the Android app: CONFIRMED_TODAY and ON_TRACK (inside the
   * cycle, nothing pending) are protected; DUE_TODAY / OVERDUE are not; NONE = no application yet.
   * With a saved schedule it follows the schedule (and reuses the missed-dose rules); otherwise it uses
   * the cycle of the medication counted from the last application. */
  const applicationCycle=(setting,medication,applications,now,{dismissed={}}={})=>{
    const today=dayKey(now);
    const days=[...new Set((Array.isArray(applications)?applications:[]).map(item=>
      item?.scheduledDateIso||(item?.at?dayKey(new Date(item.at)):'')).filter(key=>parseDay(key)))].sort();
    if(days.includes(today))return {status:'CONFIRMED_TODAY'};
    if(!days.length)return {status:'NONE'};
    const anchor=parseDay(setting?.anchor);
    const validSchedule=anchor&&['DAILY','WEEKLY','MONTHLY','OTHER'].includes(setting.frequency)&&
      (setting.frequency!=='OTHER'||(Number.isInteger(Number(setting.intervalDays))&&Number(setting.intervalDays)>=2&&Number(setting.intervalDays)<=30));
    if(validSchedule){
      const missed=missedApplications(setting,applications,now,{dismissed,strict:true});
      if(missed.length)return {status:'OVERDUE',date:missed[missed.length-1].date,dates:missed.map(m=>m.date)};
      const todayNoon=parseDay(today),tol=scheduleTolerance(setting);
      let next=null;
      for(let k=0;k<=400&&!next;k++){
        const day=addDays(todayNoon,k);
        if(scheduledOn(setting,day,anchor))next=dayKey(day);
      }
      if(next===today){
        let early=false;
        for(let k=1;k<=tol&&!early;k++)early=days.includes(addKeyDays(today,-k));
        if(!early)return {status:'DUE_TODAY',date:today,dates:[today]};
        for(let k=1;k<=400;k++){const day=addDays(todayNoon,k);if(scheduledOn(setting,day,anchor)){next=dayKey(day);break}}
      }
      return {status:'ON_TRACK',next};
    }
    const cycle=DAILY_MEDICATIONS.has(medication)?1:7;
    const last=days[days.length-1],since=dayNumber(today)-dayNumber(last);
    if(since<cycle)return {status:'ON_TRACK',next:addKeyDays(last,cycle)};
    return {status:since===cycle?'DUE_TODAY':'OVERDUE',date:addKeyDays(last,cycle),dates:[addKeyDays(last,cycle)]};
  };
  /** Late-dose alert, delivered like the water reminder (toast + system notification when allowed): once a day,
   * from the reminder time on, while a scheduled dose has no registration (the shield is already at 0%).
   * Only for people who turned the application reminder on; answering "não" to the missed-dose prompt silences a date. */
  const overdueAlert=(setting,applications,now,{dismissed={}}={})=>{
    if(!setting?.enabled)return null;
    const at=minutes(setting.time);
    if(at===null||now.getHours()*60+now.getMinutes()<at)return null;
    const missed=missedApplications(setting,applications,now,{dismissed,strict:true});
    if(!missed.length)return null;
    const show=key=>key.slice(8,10)+'/'+key.slice(5,7);
    return {
      id:dayKey(now)+':overdue:'+missed[missed.length-1].date,
      title:'Escudo Fit • Aplicação',
      body:missed.length===1
        ?'A aplicação prevista para '+show(missed[0].date)+' ainda não foi registrada. Confirme no Escudo Fit.'
        :missed.length+' aplicações previstas ainda não foram registradas. Confirme no Escudo Fit.'
    };
  };
  /** Trial-ending notice: for people on a trial (or temporary VIP) whose server expiry is within `windowDays`
   * calendar days. Never changes access; it only points to the plans. Paid and lifetime plans get nothing. */
  const TRIAL_MODES=['TRIAL_14D','TRIAL_30D','VIP_TEMPORARY'];
  const trialEnding=(entitlement,now=new Date(),windowDays=3)=>{
    const mode=String(entitlement?.mode||'').toUpperCase();
    if(!TRIAL_MODES.includes(mode)||entitlement?.isActive===false)return null;
    const raw=typeof entitlement?.expiresAt==='string'?entitlement.expiresAt.trim():'';
    const expires=raw?Date.parse(raw):NaN;
    if(!Number.isFinite(expires)||expires<=now.getTime())return null;
    const end=new Date(expires);
    const daysLeft=Math.round((new Date(end.getFullYear(),end.getMonth(),end.getDate())-new Date(now.getFullYear(),now.getMonth(),now.getDate()))/86400000);
    if(daysLeft<0||daysLeft>windowDays)return null;
    const date=String(end.getDate()).padStart(2,'0')+'/'+String(end.getMonth()+1).padStart(2,'0');
    const when=daysLeft===0?'termina hoje':daysLeft===1?'termina amanhã':'termina em '+daysLeft+' dias';
    return {daysLeft,date,text:'Seu teste grátis '+when+' ('+date+'). Quando ele terminar, você poderá assinar o Premium para continuar. Seu histórico fica preservado.',
      id:dayKey(now)+':trial-ending'};
  };
  function mount({getContext,onToast}){
    const get=id=>document.getElementById(id);
    let displayedAccount=null;
    const settingKey=id=>PREFIX+id;
    function load(id){
      try{
        const stored=JSON.parse(root.localStorage.getItem(settingKey(id))||'null');
        const seed=defaults();
        if(!stored||typeof stored!=='object')return seed;
        return {
          hydration:{...seed.hydration,...(stored.hydration||{})},
          application:{...seed.application,...(stored.application||{})},
          sent:stored.sent&&typeof stored.sent==='object'?stored.sent:{},
          missedDismissed:stored.missedDismissed&&typeof stored.missedDismissed==='object'?stored.missedDismissed:{},
          trialNoticeDismissed:typeof stored.trialNoticeDismissed==='string'?stored.trialNoticeDismissed:''
        };
      }catch{return defaults()}
    }
    function save(id,prefs){root.localStorage.setItem(settingKey(id),JSON.stringify(prefs))}
    const setText=(id,value)=>{const el=get(id);if(el)el.textContent=value};
    function showFrequency(){
      if(get('webApplicationWeekly'))get('webApplicationWeekly').hidden=get('webApplicationFrequency')?.value!=='WEEKLY';
      if(get('webApplicationEvery'))get('webApplicationEvery').hidden=get('webApplicationFrequency')?.value!=='OTHER';
    }
    function refresh(){
      const context=getContext();
      if(!context.authenticated||!context.userId){displayedAccount=null;return}
      if(displayedAccount===context.userId)return;
      displayedAccount=context.userId;
      const prefs=load(context.userId);
      if(get('webHydrationEnabled'))get('webHydrationEnabled').checked=Boolean(prefs.hydration.enabled);
      if(get('webHydrationInterval'))get('webHydrationInterval').value=String(prefs.hydration.intervalHours);
      if(get('webHydrationStart'))get('webHydrationStart').value=prefs.hydration.start;
      if(get('webHydrationEnd'))get('webHydrationEnd').value=prefs.hydration.end;
      if(get('webApplicationEnabled'))get('webApplicationEnabled').checked=Boolean(prefs.application.enabled);
      if(get('webApplicationFrequency'))get('webApplicationFrequency').value=prefs.application.frequency;
      if(get('webApplicationWeekday'))get('webApplicationWeekday').value=String(prefs.application.weekday);
      if(get('webApplicationEveryDays'))get('webApplicationEveryDays').value=String(prefs.application.intervalDays);
      if(get('webApplicationAnchor'))get('webApplicationAnchor').value=prefs.application.anchor||dayKey(new Date());
      if(get('webApplicationTime'))get('webApplicationTime').value=prefs.application.time;
      showFrequency();
      setText('webHydrationStatus',prefs.hydration.enabled?'Lembretes Web ativos enquanto a página estiver aberta.':'Lembretes Web desativados.');
      setText('webApplicationStatus',prefs.application.enabled?'Alerta Web de aplicação ativo enquanto a página estiver aberta.':'Alerta Web de aplicação desativado.');
    }
    async function browserPermissionIfNeeded(enabled){
      if(!enabled)return 'disabled';
      if(!('Notification' in root))return 'unsupported';
      if(root.Notification.permission==='granted')return 'granted';
      if(root.Notification.permission==='denied')return 'denied';
      try{return await root.Notification.requestPermission()}catch{return 'denied'}
    }
    function permissionMessage(p){
      return p==='granted'?' Permissão do navegador concedida.':
        p==='disabled'?'': ' Avisos na tela continuam disponíveis; notificações do sistema não foram autorizadas.';
    }
    get('webHydrationSave')?.addEventListener('click',async()=>{
      const context=getContext();if(!context.authenticated||!context.userId)return;
      const start=get('webHydrationStart').value,end=get('webHydrationEnd').value;
      const first=minutes(start),last=minutes(end);
      if(first===null||last===null||first>=last){
        setText('webHydrationStatus','Informe um início anterior ao fim do horário de lembretes.');return;
      }
      const prefs=load(context.userId);
      prefs.hydration={enabled:get('webHydrationEnabled').checked,intervalHours:Number(get('webHydrationInterval').value),start,end};
      save(context.userId,prefs);
      const permission=await browserPermissionIfNeeded(prefs.hydration.enabled);
      setText('webHydrationStatus',(prefs.hydration.enabled?'Lembretes de água ativados neste navegador.':'Lembretes de água desativados.')+permissionMessage(permission));
    });
    get('webApplicationFrequency')?.addEventListener('change',showFrequency);
    get('webApplicationSave')?.addEventListener('click',async()=>{
      const context=getContext();if(!context.authenticated||!context.userId)return;
      const frequency=get('webApplicationFrequency').value;
      const anchor=get('webApplicationAnchor').value;
      const time=get('webApplicationTime').value;
      const intervalDays=Number(get('webApplicationEveryDays').value);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor)||minutes(time)===null||
        (frequency==='OTHER'&&(!Number.isInteger(intervalDays)||intervalDays<2||intervalDays>30))){
        setText('webApplicationStatus','Revise a data, o horário e o intervalo (2 a 30 dias).');return;
      }
      const prefs=load(context.userId);
      prefs.application={
        enabled:get('webApplicationEnabled').checked,
        frequency,weekday:Number(get('webApplicationWeekday').value),
        intervalDays,anchor,time,
      };
      save(context.userId,prefs);
      const permission=await browserPermissionIfNeeded(prefs.application.enabled);
      setText('webApplicationStatus',(prefs.application.enabled?'Lembrete de aplicação ativado somente neste navegador.':'Lembrete de aplicação desativado.')+permissionMessage(permission));
    });
    async function showAlert(title,message,tag){
      onToast(message);
      if(!('Notification' in root)||root.Notification.permission!=='granted')return;
      try{
        const registration=await root.navigator.serviceWorker?.getRegistration?.();
        if(registration?.showNotification){
          await registration.showNotification(title,{body:message,tag,icon:'./icon-approved-v43.png'});
        }else{
          new root.Notification(title,{body:message,tag,icon:'./icon-approved-v43.png'});
        }
      }catch{ /* No false claim of background push support. */ }
    }
    function tick(now=new Date()){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId||root.document.visibilityState==='hidden')return;
      const prefs=load(ctx.userId);
      const waterDue=dueHydration(prefs.hydration,now);
      const achieved=Number(ctx.waterGoal)>0&&Number(ctx.water)>=Number(ctx.waterGoal);
      const hasAppliedToday=(Array.isArray(ctx.applications)?ctx.applications:[]).some(item=>
        (item.scheduledDateIso||dayKey(new Date(item.at)))===dayKey(now));
      const applicationDue=dueApplication(prefs.application,now);
      const expired=Object.keys(prefs.sent).filter(key=>key.slice(0,10)<dayKey(new Date(now.getTime()-8*86400000)));
      for(const old of expired)delete prefs.sent[old];
      const possible=[
        !achieved&&waterDue?{id:waterDue,title:'Escudo Fit • Água',body:'Hora de conferir sua hidratação de hoje.'}:null,
        !hasAppliedToday&&applicationDue&&!(prefs.missedDismissed||{})[dayKey(now)]?{id:applicationDue,title:'Escudo Fit • Aplicação',body:'Hoje é o dia da sua aplicação. Registre no Escudo Fit quando aplicar.'}:null,
        overdueAlert(prefs.application,ctx.applications,now,{dismissed:prefs.missedDismissed||{}}),
        (()=>{const t=trialEnding(ctx.entitlement,now);return t?{id:t.id,title:'Escudo Fit • Teste grátis',body:t.text}:null})(),
      ].filter(Boolean);
      for(const message of possible){
        if(prefs.sent[message.id])continue;
        prefs.sent[message.id]=Date.now();save(ctx.userId,prefs);
        void showAlert(message.title,message.body,message.id);
      }
    }
    // The schedule saved in this browser drives the missed-application prompt;
    // dismissals are per account and per scheduled date.
    function missed(now=new Date()){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId)return [];
      const prefs=load(ctx.userId);
      if(!prefs.application.anchor)return [];
      return missedApplications(prefs.application,ctx.applications,now,{dismissed:prefs.missedDismissed||{},strict:true});
    }
    function dismissMissed(date){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId||!parseDay(date))return;
      const prefs=load(ctx.userId);
      prefs.missedDismissed={...(prefs.missedDismissed||{}),[date]:Date.now()};save(ctx.userId,prefs);
    }
    function cycleStatus(now=new Date()){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId)return {status:'NONE'};
      const prefs=load(ctx.userId);
      // "Não vou registrar" silences the reminders but never raises the shield: the dose is still unregistered.
      return applicationCycle(prefs.application,ctx.medication,ctx.applications,now);
    }
    /** What the in-app reminder card shows: the unregistered dates the person has not dismissed yet. */
    function doseReminder(now=new Date()){
      const cycle=cycleStatus(now);
      if(cycle.status!=='DUE_TODAY'&&cycle.status!=='OVERDUE')return {status:cycle.status,pending:[]};
      const ctx=getContext();const dismissed=load(ctx.userId).missedDismissed||{};
      return {status:cycle.status,pending:(cycle.dates||[]).filter(date=>!dismissed[date])};
    }
    /** Which reminders the person turned on in this browser (for the first-steps guide). */
    function remindersEnabled(){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId)return {hydration:false,application:false};
      const prefs=load(ctx.userId);
      return {hydration:!!prefs.hydration?.enabled,application:!!prefs.application?.enabled};
    }
    /** Banner state for the home screen; `dismissTrialNotice` hides it for today (never on the last day). */
    function trialNotice(now=new Date()){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId)return null;
      const t=trialEnding(ctx.entitlement,now);if(!t)return null;
      const dismissedDay=load(ctx.userId).trialNoticeDismissed;
      if(t.daysLeft>0&&dismissedDay===dayKey(now))return null;
      return t;
    }
    function dismissTrialNotice(now=new Date()){
      const ctx=getContext();if(!ctx.authenticated||!ctx.userId)return;
      const prefs=load(ctx.userId);prefs.trialNoticeDismissed=dayKey(now);save(ctx.userId,prefs);
    }
    return {refresh,tick,trialNotice,dismissTrialNotice,missed,dismissMissed,cycleStatus,doseReminder,remindersEnabled};
  }
  root.EscudoFitWebReminders={mount,trialEnding,dueHydration,dueApplication,missedApplications,applicationCycle,overdueAlert};
  if(typeof module!=='undefined'&&module.exports)module.exports={trialEnding,dueHydration,dueApplication,missedApplications,applicationCycle,overdueAlert};
})(typeof window!=='undefined'?window:globalThis);
