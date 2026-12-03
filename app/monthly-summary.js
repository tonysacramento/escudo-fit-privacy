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
      if(/^(hc|hevy)-/.test(String(item?.id||'')))imported++;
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


  // Movement selector (owner request, 03/12): the current month is always listed first, in progress,
  // as long as there is any recorded activity at all. Past months follow, newest first.
  function selectableMonths(activities,now=new Date(),limit=6){
    const past=availableMonths(activities,now,limit);
    const current=monthKeyOf(now);
    const hasCurrent=(Array.isArray(activities)?activities:[]).some(a=>activityDay(a).startsWith(current+'-'));
    return past.length||hasCurrent?[current,...past]:[];
  }
    // From day 2 of the month on, the selector opens on the current month (owner request, 03/12);
  // on day 1 nothing is recorded yet, so it still opens on the last completed month.
  const defaultFromPast=(past,now)=>now.getDate()>=2?monthKeyOf(now):(past[0]||monthKeyOf(now));
  function defaultMonth(activities,now=new Date()){return defaultFromPast(availableMonths(activities,now),now)}

  // Generic day-based summary for the other shields (owner request, 01/12): one value per day and
  // whether that day protected the shield. `days` is {'YYYY-MM-DD': {value, protected}}.
  function summarizeDays(days,monthKey){
    const total=daysInMonth(monthKey);
    let streak=0,best=0,protectedDays=0,activeDays=0,sum=0;
    for(let d=1;d<=total;d++){
      const k=monthKey+'-'+pad(d),e=days[k];
      if(e){activeDays++;sum+=Number(e.value)||0}
      if(e&&e.protected){protectedDays++;streak++;best=Math.max(best,streak)}else streak=0;
    }
    return {monthKey,monthName:monthName(monthKey),daysInMonth:total,activeDays,protectedDays,longestStreak:best,sum,
      average:activeDays?sum/activeDays:0,days};
  }
  const inMonth=(date,monthKey)=>String(date||'').startsWith(monthKey+'-');

  // Water: a day protects the shield when consumed >= goal for that day (goal from the weight known then).
  function summarizeWater(waterHistory,monthKey,goalForDay){
    const days={};
    for(const e of Array.isArray(waterHistory)?waterHistory:[]){
      const ml=Number(e?.consumedMl);if(!inMonth(e?.date,monthKey)||!(ml>0))continue;
      const goal=Number(goalForDay?.(e.date))||0;
      days[e.date]={value:ml,protected:goal>0&&ml>=goal,goal};
    }
    return {...summarizeDays(days,monthKey),kind:'water'};
  }

  // Nutrition: a day protects the shield with 5 meals (same rule as the app). Value = meals; protein summed.
  function summarizeNutrition(nutritionHistory,monthKey){
    const days={};let meals=0,protein=0;
    for(const day of Array.isArray(nutritionHistory)?nutritionHistory:[]){
      const list=Array.isArray(day?.meals)?day.meals:[];
      if(!inMonth(day?.date,monthKey)||!list.length)continue;
      const p=list.reduce((t,m)=>t+(Number(m?.proteinG)||0),0);
      meals+=list.length;protein+=p;
      days[day.date]={value:list.length,protected:list.length>=5,protein:p};
    }
    const s=summarizeDays(days,monthKey);
    return {...s,kind:'nutrition',meals,protein,proteinAverage:s.activeDays?protein/s.activeDays:0};
  }

  // Applications: each confirmed application day protects the shield. Only dates and sites; no medication names.
  function summarizeApplications(applications,monthKey){
    const days={};const sites={};let count=0;
    for(const a of Array.isArray(applications)?applications:[]){
      const date=/^\d{4}-\d{2}-\d{2}$/.test(String(a?.scheduledDateIso||''))?a.scheduledDateIso:(a?.at?dayKey(new Date(a.at)):'');
      if(!inMonth(date,monthKey))continue;
      count++;days[date]={value:(days[date]?.value||0)+1,protected:true};
      if(a?.site)sites[a.site]=(sites[a.site]||0)+1;
    }
    const topSite=Object.entries(sites).sort((x,y)=>y[1]-x[1]||x[0].localeCompare(y[0]))[0]?.[0]||null;
    return {...summarizeDays(days,monthKey),kind:'applications',count,topSite};
  }

  // Months (newest first, excluding the current one) that have any of the given dates.
  function monthsFromDates(dates,now=new Date(),limit=6){
    const current=monthKeyOf(now);
    const keys=new Set((dates||[]).map(d=>String(d||'').slice(0,7)).filter(k=>/^\d{4}-\d{2}$/.test(k)&&k<current));
    return [...keys].sort().reverse().slice(0,limit);
  }

  // Same rules for the shields summarized from a list of dates (Hydration, Nutrition, Applications).
  function selectableFromDates(dates,now=new Date(),limit=6){
    const past=monthsFromDates(dates,now,limit),current=monthKeyOf(now);
    const hasCurrent=(Array.isArray(dates)?dates:[]).some(d=>String(d||'').startsWith(current+'-'));
    return past.length||hasCurrent?[current,...past]:[];
  }
  function defaultFromDates(dates,now=new Date()){return defaultFromPast(monthsFromDates(dates,now),now)}

  root.EscudoMonthlySummary=Object.freeze({summarize,summarizeDays,summarizeWater,summarizeNutrition,summarizeApplications,monthsFromDates,teaserMonth,availableMonths,selectableMonths,defaultMonth,selectableFromDates,defaultFromDates,shiftMonth,monthKeyOf,monthName,formatDuration,GOAL_MIN});
})(typeof window!=='undefined'?window:globalThis);
