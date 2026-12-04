import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html=readFileSync('app/index.html','utf8');
const water=(()=>{const a=html.indexOf('<section class="app-view" data-view="water">');return html.slice(a,html.indexOf('</section>',a))})();

test('na tela de água o registro vem logo abaixo do escudo, antes do resumo mensal, da temperatura e do histórico',()=>{
  const pos=text=>{const i=water.indexOf(text);assert.ok(i>=0,text+' presente');return i};
  const hero=pos('id="waterDetailBadge"');
  const register=pos('data-water="200"');
  const monthly=pos('id="waterMonthlyCard"');
  const history=pos('id="waterHistoryList"');
  assert.ok(hero<register,'registro depois do escudo');
  assert.ok(register<monthly,'registro antes do resumo mensal');
  assert.ok(monthly<history);
  for(const ml of ['200','350','500'])assert.ok(water.includes(`data-water="${ml}"`));
  assert.ok(water.includes('id="waterReset"'));
});
