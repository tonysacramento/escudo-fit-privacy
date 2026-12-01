/* Escudo Fit Web: monthly Movement summary (owner request, 01/12).
 * Built only from data already on the device: activities (manual + imported from Health Connect,
 * e.g. Hevy, ids "hc-…") and steps typed on the Web. Health Connect brings type, date and duration,
 * not sets, loads or personal records, so the summary does not invent those. Nothing is sent anywhere. */
(function(root){
  'use strict';
  const GOAL_MIN=30;
  const MONTHS=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const pad=n=>String(n).padStart(2,'0');
  const dayKey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const monthKeyOf=d=>d.getFullYear()+'-'+pad(d.getMonth()+1);
  const shiftMonth=(key,delta)=>{const [y,m]=key.split('-').map(Number);return monthKeyOf(new Date(y,m-1+delta,1))};
  const daysInMonth=key=>{const [y,m]=key.split('-').map(Number);return new Date(y,m,0).getDate()};
  const monthName=key=>MONTHS[Number(key.slice(5,7))-1]||key;
  const activityDay=item=>{
    if(/^\d{4}-\d{2}-\d{2}$/.test(String(item?.date||'')))return item.date;
    const at=new Date(item?.at);return Number.isFinite(at.getTime())?dayKey(at):'';
  };
  const minutesOf=item=>{const n=Number(item?.duration);return Number.isFinite(n)&&n>0?n:0};
  const formatDuration=min=>{
    const total=Math.round(min);if(total<60)return total+' min';
    return Math.floor(total/60)+'h'+pad(total%60);
  };

  function summarize(activities,monthKey,stepsHistory){
    const list=(Array.isArray(activities)?activities:[]).filter(item=>activityDay(item).startsWith(monthKey+'-'));
    const perDay={};const types={};
    let minutes=0,imported=0;
    for(const item of list){
      const day=activityDay(item),min=minutesOf(item);
      perDay[day]=(perDay[day]||0)+min;minutes+=min;
      if(item?.type)types[item.type]=(types[item.type]||0)+1;
      if(String(item?.id||'').startsWith('hc-'))imported++;
    }
    const total=daysInMonth(monthKey);
    let streak=0,best=0,protectedDays=0;
    for(let d=1;d<=total;d++){
      const k=monthKey+'-'+pad(d);
      if(k in perDay){streak++;best=Math.max(best,streak)}else streak=0;
      if((perDay[k]||0)>=GOAL_MIN)protectedDays++;
    }
    const topType=Object.entries(types).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]?.[0]||null;
    const steps=(Array.isArray(stepsHistory)?stepsHistory:[])
      .filter(e=>String(e?.date||'').startsWith(monthKey+'-')&&Number(e?.steps)>0);
    const stepsTotal=steps.reduce((s,e)=>s+Number(e.steps),0);
    return {
      monthKey,monthName:monthName(monthKey),daysInMonth:total,
      workouts:list.length,minutes,activeDays:Object.keys(perDay).length,protectedDays,
      longestStreak:best,topType,importedCount:imported,perDay,
      stepsTotal,stepsDays:steps.length,
    };
  }

  // The home card shows last month's summary during the first 7 days of the month.
  function teaserMonth(now=new Date()){return now.getDate()<=7?shiftMonth(monthKeyOf(now),-1):null}

  // Months with activity, newest first (at most `limit`), excluding the current month.
  function availableMonths(activities,now=new Date(),limit=6){
    const current=monthKeyOf(now);
    const keys=new Set((Array.isArray(activities)?activities:[]).map(activityDay).filter(Boolean).map(d=>d.slice(0,7)).filter(k=>k<current));
    return [...keys].sort().reverse().slice(0,limit);
  }

  root.EscudoMonthlySummary=Object.freeze({summarize,teaserMonth,availableMonths,shiftMonth,monthKeyOf,monthName,formatDuration,GOAL_MIN});
})(typeof window!=='undefined'?window:globalThis);
