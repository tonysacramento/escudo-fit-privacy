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

test('os três botões de adicionar ficam lado a lado e o desfazer ocupa a linha de baixo',()=>{
  const css=readFileSync('app/styles.css','utf8');
  assert.match(css,/\.water-actions\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/\.water-actions #waterReset\{grid-column:1\/-1/);
});

test('o botão de desfazer da água usa cinza discreto, sem competir com os de adicionar',()=>{
  const css=readFileSync('app/styles.css','utf8');
  assert.match(css,/\.water-actions #waterReset\{[^}]*color:var\(--app-muted\)/);
  assert.match(css,/\.water-actions #waterReset\{[^}]*border-color:var\(--app-border\)/);
});

test('na tela de nutrição o registro de refeição vem logo abaixo do escudo, antes do resumo mensal e da referência de proteína',()=>{
  const a=html.indexOf('<section class="app-view" data-view="nutrition"');
  const nutrition=html.slice(a,html.indexOf('</section>',a));
  const pos=text=>{const i=nutrition.indexOf(text);assert.ok(i>=0,text+' presente');return i};
  const hero=pos('id="nutritionDetailBadge"');
  const register=pos('id="nutritionAddMeal"');
  const monthly=pos('id="nutritionMonthlyCard"');
  const reference=pos('id="proteinGoalInput"');
  const today=pos('id="nutritionTodayList"');
  assert.ok(hero<register,'registro depois do escudo');
  assert.ok(register<monthly,'registro antes do resumo mensal');
  assert.ok(monthly<reference&&reference<today);
});
