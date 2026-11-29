import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {JSDOM}=require('jsdom');
const html=readFileSync('beta/index.html','utf8');

test('/beta link-in-bio page points to the Beta form, the web app and the Play testing links', () => {
  const d=new JSDOM(html,{url:'https://escudofit.com.br/beta/'}).window.document;
  const href=id=>d.getElementById(id).href;
  assert.equal(href('beta-form'),'https://docs.google.com/forms/d/1Ry4EqOJ65FLNY5YWgC7W8oaAX1XMKCwdK8miYRhOzyc/viewform');
  assert.equal(href('beta-web'),'https://escudofit.com.br/app/');
  assert.equal(href('beta-group'),'https://groups.google.com/g/escudo-fit-testadores');
  assert.equal(href('beta-optin'),'https://play.google.com/apps/testing/com.escudofit.app');
  assert.match(d.body.textContent,/14 dias/);
});

test('/beta has no scripts, no forms and a strict CSP', () => {
  assert.doesNotMatch(html,/<script|<form|<iframe/i);
  assert.match(html,/default-src 'none'/);
  for (const m of html.matchAll(/(?:src|href)="\.\.\/([^"#?]+)"/g)) {
    const p=m[1].endsWith('/')?m[1]+'index.html':m[1];
    assert.ok(existsSync(p),`missing local file ${p}`);
  }
});
