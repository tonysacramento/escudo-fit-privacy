import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
require('../app/hevy-link.js');
const H=globalThis.EscudoHevyLink;
const html=readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../app/app.js',import.meta.url),'utf8');
const sw=readFileSync(new URL('../app/sw.js',import.meta.url),'utf8');

test('key format and error messages in Portuguese',()=>{
  assert.equal(H.isKey('3f2a9c1e-5b7d-4e8a-9c10-2d4e6f8a0b1c'),true);
  assert.equal(H.isKey(' 3F2A9C1E-5B7D-4E8A-9C10-2D4E6F8A0B1C '),true);
  assert.equal(H.isKey('abc'),false);
  assert.equal(H.isKey(''),false);
  assert.match(H.errorText('HEVY_PRO_REQUIRED'),/Hevy Pro/);
  assert.match(H.errorText('HEVY_KEY_REJECTED'),/não aceitou/);
  assert.match(H.errorText('QUALQUER'),/Tente de novo/);
});

test('status text names last sync and problems',()=>{
  const now=Date.parse('2026-12-02T20:00:00Z');
  assert.equal(H.statusText(null,now),'Hevy não conectado.');
  assert.match(H.statusText({connected:true,lastSyncMs:now-5*60000,lastStatus:'OK'},now),/há 5 min/);
  assert.match(H.statusText({connected:true,lastSyncMs:0,lastStatus:'CONNECTED'},now),/ainda não sincronizou/);
  assert.match(H.statusText({connected:true,lastSyncMs:now-3*3600000,lastStatus:'KEY_REJECTED'},now),/há 3 h.*recusou a chave/);
  assert.equal(H.whenText(now-2*86400000,now),'há 2 d');
});

test('free plan sees a locked card message',()=>{
  assert.match(H.statusText({connected:false,allowed:false}),/plano pago, vitalício ou teste grátis/);
  assert.match(H.errorText('HEVY_PLAN_REQUIRED'),/plano pago/);
  assert.equal(H.statusText({connected:false,allowed:true}),'Hevy não conectado.');
});

test('free plan does not see the card at all',()=>{
  assert.match(app,/card\.classList\.toggle\('hidden',!st\|\|locked\)/);
});

test('imported workouts are labelled by their channel',()=>{
  assert.equal(H.importedSource('hevy-abc'),'Hevy');
  assert.equal(H.importedSource('hc-123'),'Health Connect');
  assert.equal(H.importedSource('manual-1'),'');
});

test('card is hidden by default, never persists the key and is cached by the service worker',()=>{
  assert.match(html,/<article class="screen-card hidden" id="hevyCard">/);
  assert.match(html,/id="hevyKeyInput" type="password" autocomplete="off"/);
  assert.match(html,/id="hevyConsent" type="checkbox"/);
  assert.ok(!/localStorage\.setItem\([^)]*[Hh]evy[^)]*[Kk]ey/.test(app),'chave nunca vai ao localStorage');
  assert.ok(!/(local|session)Storage[^;\n]*hevyKeyInput/.test(app));
  assert.match(sw,/hevy-link\.js\?v=web-hevy-4/);
  assert.match(html,/hevy-link\.js\?v=web-hevy-4/);
  const ver=html.match(/app\.js\?v=([\w-]+)/)[1];
  assert.ok(sw.includes('app.js?v='+ver),'sw e index apontam para a mesma revisão do app.js');
});

test('privacy policy describes the optional Hevy connection and its deletion',()=>{
  const policy=readFileSync(new URL('../privacy.html',import.meta.url),'utf8');
  assert.match(policy,/id="hevy"/);
  assert.match(policy,/chave de API do Hevy/);
  assert.match(policy,/somente para leitura/);
  assert.match(policy,/criptografada/);
  assert.match(policy,/Desconectar e apagar a chave/);
  assert.match(policy,/Cargas, séries, exercícios, notas e fotos <strong>não<\/strong>/);
  assert.match(policy,/a chave do Hevy guardada \(se você a conectou\)/);
  assert.match(policy,/Atualizada em 2 de dezembro de 2026/);
});

test('texto de ajuda por tipo de aparelho',()=>{
  const iphone={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',platform:'iPhone',maxTouchPoints:5};
  const ipadAsMac={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',platform:'MacIntel',maxTouchPoints:5};
  const android={userAgent:'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36',platform:'Linux armv8l',maxTouchPoints:5};
  const desktop={userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',platform:'Win32',maxTouchPoints:0};
  const mac={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',platform:'MacIntel',maxTouchPoints:0};
  assert.equal(H.deviceKind(iphone),'ios');
  assert.equal(H.deviceKind(ipadAsMac),'ios');
  assert.equal(H.deviceKind(android),'android');
  assert.equal(H.deviceKind(desktop),'other');
  assert.equal(H.deviceKind(mac),'other');
  assert.equal(H.deviceKind(null),'other');
  assert.match(H.hintText('ios'),/Perfil → Hevy/);
  assert.doesNotMatch(H.hintText('ios'),/Health Connect/);
  assert.match(H.hintText('android'),/Perfil → Hevy/);
  assert.doesNotMatch(H.hintText('android'),/Health Connect/);
  assert.equal(H.hintText('other'),'');
});

test('aplica o texto só quando o aparelho é conhecido e mantém o geral nos outros',()=>{
  const general='texto geral';
  const make=()=>{const el={textContent:general};return {el,doc:{getElementById:id=>id==='monthlyHevyHint'?el:null}}};
  let t=make();H.applyHint(t.doc,{userAgent:'iPhone',platform:'iPhone',maxTouchPoints:5});
  assert.match(t.el.textContent,/Perfil → Hevy/);
  t=make();H.applyHint(t.doc,{userAgent:'Android',platform:'Linux',maxTouchPoints:5});
  assert.match(t.el.textContent,/Perfil → Hevy/);
  assert.doesNotMatch(t.el.textContent,/Health Connect/);
  t=make();H.applyHint(t.doc,{userAgent:'Windows',platform:'Win32',maxTouchPoints:0});
  assert.equal(t.el.textContent,general);
  assert.doesNotThrow(()=>H.applyHint({getElementById:()=>null},{userAgent:'iPhone'}));
  assert.match(html,/id="monthlyHevyHint"/);
  assert.doesNotMatch(html,/id="monthlyHevyHint">[^<]*Health Connect/);
});

test('plano vitalício não mostra cancelamento e reembolso; os demais mostram',()=>{
  assert.match(app,/function planShowsCancellation\(mode\)\{return String\(mode\|\|''\)\.toUpperCase\(\)!=='VIP_LIFETIME'\}/);
  assert.match(app,/\$\('cancellationRequestLink'\)\?\.classList\.toggle\('hidden',!planShowsCancellation\(mode\)\)/);
  assert.match(html,/id="cancellationRequestLink"[^>]*href="\.\/cancelar\/"/);
  const fn=new Function(app.match(/function planShowsCancellation[^\n]*/)[0]+';return planShowsCancellation;')();
  assert.equal(fn('VIP_LIFETIME'),false);
  assert.equal(fn('vip_lifetime'),false);
  for(const m of ['PREMIUM','TRIAL_14D','TRIAL_60D','VIP_TEMPORARY','FREE',undefined,''])assert.equal(fn(m),true);
});
