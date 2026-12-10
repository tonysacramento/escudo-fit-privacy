import { test, expect } from '@playwright/test';

/**
 * All Playwright login/history tests are isolated from the live API.
 * The Web loads /history AND /history/backup before rendering its state;
 * leaving the second endpoint unmocked sent test accounts over the network,
 * causing hydration to hang and five unrelated assertions to time out.
 *
 * A scenario that needs a non-empty backup can register a more-specific route
 * after this fixture. Do not use the actual production backend in this suite.
 */
test.beforeEach(async ({ page }) => {
  await page.route('**/api/v38/history/backup', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ revision: 0, entries: [], updatedAt: null }),
    });
  });
});

test('public visitor sees original landing on first paint even if app JavaScript is unavailable', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', route => route.abort());
  await page.route('**/app/app.js*', route => route.abort());
  await page.goto('http://127.0.0.1:4173/app/', { waitUntil: 'load' });
  await expect(page.locator('html')).toHaveAttribute('data-entry', 'guest');
  await expect(page.locator('#marketingExperience')).toBeVisible();
  await expect(page.locator('.landing-hero')).toBeVisible();
  await expect(page.locator('#trialSection')).toBeVisible();
  await expect(page.locator('#sessionLoading')).toBeHidden();
  await expect(page.locator('#appExperience')).toBeHidden();
});

test('installed PWA without signed-in account shows branded login instead of public landing or private dashboard', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  });
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    status: 200, contentType: 'application/javascript',
    body: `window.google = {accounts:{id:{
      initialize(){}, renderButton(el){el.textContent='Continuar com Google';},
      disableAutoSelect(){}
    }}};`,
  }));
  await page.goto('http://127.0.0.1:4173/app/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-entry', 'installed');
  await expect(page.locator('#marketingExperience')).toBeVisible();
  await expect(page.locator('#loginSection')).toBeVisible();
  await expect(page.locator('.landing-hero')).toBeHidden();
  await expect(page.locator('#trialSection')).toBeHidden();
  await expect(page.locator('#sessionLoading')).toBeHidden();
  await expect(page.locator('#appExperience')).toBeHidden();
});

test('landing -> login -> app -> logout -> landing', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.id = 'mock-google-login';
              btn.textContent = 'Continuar com Google';
              btn.onclick = () => window.__googleCallback({ credential: 'mock-google-id-token' });
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        user: {
          id: 'qa-user-elaine',
          email: 'elaineqne@gmail.com',
          name: 'Elaine Queiroz Silva',
          picture: ''
        },
        entitlement: {
          mode: 'VIP_LIFETIME',
          source: 'ADMIN_GRANT',
          isActive: true,
          expiresAt: null,
          revalidateAfter: null
        },
        access_token: 'qa-access-token',
        refresh_token: 'qa-refresh-token'
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/me', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ user: { id:'qa-user-elaine', email:'elaineqne@gmail.com', name:'Elaine Queiroz Silva' } })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/entitlement/me', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ mode:'VIP_LIFETIME', source:'ADMIN_GRANT', isActive:true, expiresAt:null, revalidateAfter:null })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/logout', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ logged_out: true })
    });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil: 'networkidle' });

  await expect(page.locator('#marketingExperience')).toBeVisible();
  await expect(page.locator('#appExperience')).toBeHidden();
  await expect(page.getByText('Os principais benefícios do Escudo Fit')).toBeVisible();

  await page.locator('[data-scroll-login]').first().click();
  await expect(page.locator('#mock-google-login')).toBeVisible();
  await page.locator('#mock-google-login').click();

  await expect(page.locator('#marketingExperience')).toBeHidden();
  await expect(page.locator('#appExperience')).toBeVisible();
  await expect(page.locator('#welcomeName')).toHaveText('Elaine Queiroz Silva');
  await expect(page.locator('#planBadge')).toHaveText('Vitalício');
  await expect(page.locator('#profilePlan')).toHaveText('Vitalício');
  await expect(page.locator('#navMedication')).toBeVisible();
  await page.locator('[data-target="profile"]').click();
  await expect(page.locator('#installButtonFloating')).toHaveText('Instalar Escudo Fit Web');
  await expect(page.locator('#downloadAndroidFull')).toBeVisible();
  await expect(page.locator('#downloadAndroidFull')).toHaveAttribute('href',/v46-full-qa\/escudo-fit-v46-full\.apk$/);
  await page.locator('[data-target="home"]').click();
  await expect(page.locator('.shield-card[data-view-link="activities"]')).toBeVisible();
  await expect(page.locator('.quick-access [data-view-link="applications"]')).toBeVisible();

  await page.locator('.shield-card[data-view-link="activities"]').click();
  await expect(page.locator('.app-view[data-view="activities"]')).toBeVisible();
  await expect(page.locator('#addActivity')).toBeVisible();

  await page.locator('[data-target="home"]').click();
  await page.locator('.quick-access [data-view-link="applications"]').click();
  await expect(page.locator('.app-view[data-view="applications"]')).toBeVisible();
  await expect(page.locator('.application-site-grid [data-application-site="ABDOMEN_LEFT"]')).toBeVisible();

  await page.locator('[data-target="profile"]').click();
  await expect(page.locator('#profileEmail')).toHaveText('elaineqne@gmail.com');

  await page.locator('#logoutButtonBottom').click();

  await expect(page.locator('#marketingExperience')).toBeVisible();
  await expect(page.locator('#appExperience')).toBeHidden();
  await expect(page.getByText('Sua rotina. Sua evolução.')).toBeVisible();
});


test('mobile layout remains usable before and after login', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.id = 'mock-google-login-mobile';
              btn.textContent = 'Continuar com Google';
              btn.onclick = () => window.__googleCallback({ credential: 'mock-google-id-token-mobile' });
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        user: { id:'qa-mobile', email:'qa.mobile@example.com', name:'QA Mobile' },
        entitlement: { mode:'PREMIUM', source:'ADMIN_GRANT', isActive:true, expiresAt:null, revalidateAfter:null },
        access_token:'qa-mobile-access',
        refresh_token:'qa-mobile-refresh'
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/logout', async route => {
    await route.fulfill({ status:200, contentType:'application/json', headers:{'access-control-allow-origin':'*'}, body:'{"logged_out":true}' });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await expect(page.locator('#marketingExperience')).toBeVisible();

  const landingOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(landingOverflow).toBeFalsy();

  await page.locator('[data-scroll-login]').first().click();
  await page.locator('#mock-google-login-mobile').click();

  await expect(page.locator('#appExperience')).toBeVisible();
  await expect(page.locator('#planBadge')).toHaveText('Premium');

  const appOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(appOverflow).toBeFalsy();

  await expect(page.locator('.bottom-nav')).toBeVisible();
  await expect(page.locator('#welcomeName')).toHaveText('QA Mobile');
  await expect(page.locator('.nav-track .nav-item')).toHaveCount(4);
  await expect(page.locator('.shield-list > .shield-card')).toHaveCount(4);
  await expect(page.locator('.shield-card[data-view-link="water"]')).toBeVisible();
  await expect(page.locator('.shield-card[data-view-link="activities"]')).toBeVisible();
  await expect(page.locator('.shield-card[data-view-link="nutrition"]')).toBeVisible();
  await expect(page.locator('.app-view[data-view="home"] [data-water]')).toHaveCount(0);
  await expect(page.locator('#nutritionCount')).toHaveText('0 de 5');
  await page.locator('.shield-card[data-view-link="nutrition"]').click();
  await expect(page.locator('#nutritionMealType')).toBeVisible();
  await expect(page.locator('#nutritionAddMeal')).toBeVisible();
  await page.locator('[data-target="home"]').click();
  await page.locator('.shield-card[data-view-link="water"]').click();
  await expect(page.locator('#waterReset')).toHaveText('- 200 ml');
  await page.locator('[data-target="home"]').click(); // Measure visible Android dashboard, not hidden screen.
  const visual = await page.evaluate(() => {
    const cards=[...document.querySelectorAll('.shield-list>.shield-card')].filter(el=>getComputedStyle(el).display!=='none');
    const bounds=cards.map(el=>el.getBoundingClientRect());
    const badge=document.querySelector('#dailyShieldBadge').getBoundingClientRect();
    const shell=document.querySelector('.app-shell').getBoundingClientRect();
    return {
      bg:getComputedStyle(document.body).backgroundColor,
      cardBg:getComputedStyle(cards[0]).backgroundColor,
      vertical:bounds.every((v,i)=>i===0||v.top>=bounds[i-1].bottom),
      badgeSize:Math.round(badge.width),
      shellWidth:Math.round(shell.width),
    };
  });
  expect(visual.bg).toBe('rgb(6, 28, 32)');
  expect(visual.cardBg).toBe('rgb(12, 48, 53)');
  expect(visual.vertical).toBe(true);
  expect(visual.badgeSize).toBe(112);
  expect(visual.shellWidth).toBeLessThanOrEqual(390);


});


test('revoked cached session requires a new login', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escudofit_web_auth_v1', JSON.stringify({
      user: { id:'stale-user', email:'old-profile@example.com', name:'Perfil Antigo' },
      entitlement: { mode:'VIP_LIFETIME' },
      access_token:'stale-access',
      refresh_token:'stale-refresh'
    }));
  });

  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.id = 'mock-google-login-stale';
              btn.textContent = 'Continuar com Google';
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/me', async route => {
    await route.fulfill({ status: 403, contentType:'application/json', body:'{"code":"SESSION_REVOKED"}' });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });

  await expect(page.locator('#marketingExperience')).toBeVisible();
  await expect(page.locator('#appExperience')).toBeHidden();
  await expect(page.locator('#mock-google-login-stale')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('escudofit_web_auth_v1'))).toBeNull();
});


test('valid 14-day trial opens Web Full and hydrates complete account history', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.id = 'mock-google-login-wellness';
              btn.textContent = 'Continuar com Google';
              btn.onclick = () => window.__googleCallback({ credential: 'mock-free-token' });
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        user: { id:'qa-free', email:'qa.free@example.com', name:'QA Wellness' },
        entitlement: { mode:'TRIAL_14D', source:'WEB_QUICK_TRIAL', isActive:true, expiresAt:new Date(Date.now()+14*86400000).toISOString(), revalidateAfter:null },
        access_token:'qa-free-access',
        refresh_token:'qa-free-refresh'
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        weights: [{ id:'w-1', weightKg:82.4, timestampMs:Date.UTC(2026,9,5,12,0,0), origin:'PROFILE' }],
        measurements: [{ date:'2026-10-05', waist:92.5, abdomen:96.0, hips:101.2 }],
        applications: [{
          id:'a-1',
          applicationSite:'ABDOMEN_LEFT',
          scheduledDateIso:'2026-10-05',
          appliedAtMs:Date.UTC(2026,9,5,18,30,0)
        }],
        movement: [{
          date:'2026-10-05',
          updatedAtMs:Date.UTC(2026,9,5,19,0,0),
          records:[{
            id:'m-1',
            activityType:'WALKING',
            durationMinutes:35,
            timestampMs:Date.UTC(2026,9,5,17,0,0)
          }]
        }],
        nutrition: [{
          date:'2026-10-05',
          updatedAtMs:Date.UTC(2026,9,5,20,0,0),
          meals:[{
            id:'n-1',
            mealType:'LUNCH',
            proteinG:35,
            description:'Frango e salada',
            timestampMs:Date.UTC(2026,9,5,16,0,0)
          }]
        }],
        treatment: {
          medication:'MOUNJARO',
          medicationDoseLabel:'registro atual',
          treatmentStartDateIso:'2026-09-01',
          updatedAtMs:Date.UTC(2026,9,5,21,0,0),
          history:[{
            id:'t-1',
            medication:'OZEMPIC',
            doseLabel:'registro anterior',
            startDateIso:'2026-08-01',
            endDateIso:'2026-08-31',
            changedAtMs:Date.UTC(2026,8,1,12,0,0)
          }]
        },
        water:[]
      })
    });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await page.locator('[data-scroll-login]').first().click();
  await page.locator('#mock-google-login-wellness').click();

  await expect(page.locator('#appExperience')).toBeVisible();
  await expect(page.locator('#experienceLabel')).toHaveText('FULL');
  await expect(page.locator('#planBadge')).toHaveText('Teste grátis');
  await expect(page.locator('#profilePlan')).toHaveText('Teste grátis');
  await expect(page.locator('.app-view[data-view="measurements"]')).not.toHaveClass(/entitlement-hidden/);
  await expect(page.locator('.app-view[data-view="activities"]')).not.toHaveClass(/entitlement-hidden/);
  await expect(page.locator('.app-view[data-view="applications"]')).not.toHaveClass(/entitlement-hidden/);
  await expect(page.locator('#lastWeight')).toHaveText('82,4 kg');

  await page.locator('.quick-access [data-view-link="applications"]').click();
  await expect(page.locator('#applicationHistory')).toContainText('Abdômen esquerdo');

  await page.locator('[data-target="home"]').click();
  await page.locator('.shield-card[data-view-link="activities"]').click();
  await expect(page.locator('#activityHistoryPrevious')).toContainText('Caminhada');
  await expect(page.locator('#activityHistoryPrevious')).toContainText('35 min');

  await page.locator('[data-target="profile"]').click();
  await expect(page.locator('#movementHistoryList')).toContainText('Caminhada');
  await expect(page.locator('#nutritionHistoryList')).toContainText('Almoço');
  await expect(page.locator('#nutritionHistoryList')).toContainText('35 g');
  await expect(page.locator('#nutritionHistoryList')).toContainText('Frango e salada');
  await expect(page.locator('#treatmentHistoryList')).toContainText('Mounjaro');
  await expect(page.locator('#treatmentHistoryList')).toContainText('Ozempic');
});

// Access rules use trusted /entitlement/me responses. No production account data.
for(const scenario of [
  {name:'FREE',mode:'FREE',expiry:null,allowed:false},
  {name:'expired 14-day trial',mode:'TRIAL_14D',expiry:-1,allowed:false},
  {name:'valid 14-day trial',mode:'TRIAL_14D',expiry:14,allowed:true},
  {name:'valid 30-day trial',mode:'TRIAL_30D',expiry:30,allowed:true},
  {name:'approved temporary 30-day grant',mode:'VIP_TEMPORARY',expiry:30,allowed:true},
  {name:'expired temporary 30-day grant',mode:'VIP_TEMPORARY',expiry:-1,allowed:false},
  {name:'Premium',mode:'PREMIUM',expiry:null,allowed:true},
  {name:'VIP Vitalício',mode:'VIP_LIFETIME',expiry:null,allowed:true},
  {name:'inactive Premium',mode:'PREMIUM',expiry:null,allowed:false,inactive:true},
]){
  test('Web account access: '+scenario.name,async({page})=>{
    const expiry=scenario.expiry===null?null:new Date(Date.now()+scenario.expiry*86400000).toISOString();
    const entitlement={
      mode:scenario.mode,source:'QA_SYNTHETIC',isActive:!scenario.inactive,
      expiresAt:expiry,revalidateAfter:expiry,
    };
    await page.addInitScript(() => {
      localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
        user:{id:'qa-web-gate',email:'gate@example.invalid'},
        access_token:'qa-access',refresh_token:'qa-refresh',
        entitlement:{mode:'FREE'},
      }));
    });
    await page.route('**/api/v38/me',route=>route.fulfill({
      status:200,contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({user:{id:'qa-web-gate',email:'gate@example.invalid'}}),
    }));
    await page.route('**/api/v38/entitlement/me',route=>route.fulfill({
      status:200,contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify(entitlement),
    }));
    let historyReads=0;
    await page.route('**/api/v38/history*',route=>{
      historyReads++;
      return route.fulfill({status:200,contentType:'application/json',
        headers:{'access-control-allow-origin':'*'},
        body:JSON.stringify({weights:[],measurements:[],applications:[],movement:[],nutrition:[],water:[]})});
    });
    await page.goto('http://127.0.0.1:4173/app/',{waitUntil:'networkidle'});
    if(scenario.allowed){
      await expect(page.locator('#appExperience')).toBeVisible();
      await expect(page.locator('#webAccessGate')).toBeHidden();
      await expect(page.locator('#experienceLabel')).toHaveText('FULL');
      await expect.poll(()=>historyReads).toBeGreaterThan(0);
    }else{
      await expect(page.locator('#webAccessGate')).toBeVisible();
      await expect(page.locator('#appExperience')).toBeHidden();
      await expect(page.locator('#webPremiumPurchase')).toHaveAttribute('href',/^\.\/comprar\/$/);
      expect(historyReads).toBe(0);
      await expect(page.locator('#webAccessMessage')).toContainText('histórico permanece preservado');
    }
  });
}

test('trial expiring while Web is open locks dashboard without erasing cached records',async({page})=>{
  let expiresAt=new Date(Date.now()+30*86400000).toISOString();
  const account={id:'qa-expire-mid-session',email:'expire@example.invalid'};
  await page.addInitScript(({account})=>{
    localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
      user:account,access_token:'access',refresh_token:'refresh',
      entitlement:{mode:'TRIAL_14D',isActive:true,expiresAt:new Date(Date.now()+86400000).toISOString()},
    }));
    localStorage.setItem('escudofit_web_user_v2_'+account.id,JSON.stringify({
      weights:[{id:'local-safe',value:86.5,at:new Date().toISOString()}]
    }));
  },{account});
  await page.route('**/api/v38/me',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({user:account})}));
  await page.route('**/api/v38/entitlement/me',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({mode:'TRIAL_14D',source:'QA',isActive:true,expiresAt})}));
  await page.route('**/api/v38/history*',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({weights:[],water:[]})}));
  await page.goto('http://127.0.0.1:4173/app/',{waitUntil:'networkidle'});
  await expect(page.locator('#appExperience')).toBeVisible();
  expiresAt=new Date(Date.now()-1000).toISOString();
  await page.evaluate(()=>window.refreshWebEntitlement());
  await expect(page.locator('#appExperience')).toBeHidden();
  await expect(page.locator('#webAccessGate')).toBeVisible();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('escudofit_web_user_v2_qa-expire-mid-session')));
  expect(saved.weights[0].value).toBe(86.5);
  expect(await page.evaluate(()=>window.webAccessAllowed())).toBe(false);
});

test('PWA offline or entitlement server outage does not unlock saved subscription',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
    localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
      user:{id:'qa-verification',email:'verify@example.invalid'},
      access_token:'access',refresh_token:'refresh',
      entitlement:{mode:'VIP_LIFETIME',isActive:true,expiresAt:null},
    }));
  });
  await page.route('**/api/v38/me',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({user:{id:'qa-verification',email:'verify@example.invalid'}})}));
  await page.route('**/api/v38/entitlement/me',route=>route.fulfill({
    status:503,contentType:'application/json',body:'{}'}));
  let historyReads=0;
  await page.route('**/api/v38/history*',route=>{
    historyReads++;
    return route.fulfill({status:200,contentType:'application/json',body:'{}'});
  });
  await page.goto('http://127.0.0.1:4173/app/',{waitUntil:'networkidle'});
  await expect(page.locator('#webAccessGate')).toBeVisible();
  await expect(page.locator('#webAccessTitle')).toContainText('Verificando');
  await expect(page.locator('#appExperience')).toBeHidden();
  expect(historyReads).toBe(0);
  expect(await page.evaluate(()=>localStorage.getItem('escudofit_web_auth_v1'))).toBeTruthy();
});

test('quick trial signup reserves access before Google login', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.id = 'mock-google-login-trial';
              btn.textContent = 'Continuar com Google';
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  let captured = null;
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/trial/register', async route => {
    captured = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ registered:true, next:'GOOGLE_LOGIN' })
    });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await expect(page.getByRole('button', { name:'Começar 7 dias grátis' }).first()).toBeVisible();

  await page.locator('[data-scroll-trial]').first().click();
  await page.locator('#trialName').fill('Maria Silva');
  await page.locator('#trialEmail').fill('maria@gmail.com');
  await page.locator('#trialLgpd').check();
  await page.locator('#trialForm').evaluate(form => form.requestSubmit());

  await expect(page.locator('#trialStatus')).toContainText('Cadastro concluído');
  await expect(page.locator('#trialLoginButton')).toBeVisible();
  await expect(page.locator('#trialAndroidButton')).toBeVisible();
  expect(captured).toEqual({
    name:'Maria Silva',
    email:'maria@gmail.com',
    company:'',
    consentAccepted:true,
    consentVersion:'LGPD-2026-10-07-v1'
  });
});


test('same Google account restores remote history after local data is cleared', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.className = 'mock-google-history-login';
              btn.textContent = 'Continuar com Google';
              btn.onclick = () => window.__googleCallback({ credential: 'mock-history-token' });
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        user: { id:'qa-history-user', email:'history@example.com', name:'QA Histórico' },
        entitlement: { mode:'PREMIUM', source:'ADMIN_GRANT', isActive:true, expiresAt:null, revalidateAfter:null },
        access_token:'qa-history-access',
        refresh_token:'qa-history-refresh'
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        weights: [
          { id:'history-weight-1', weightKg:79.6, timestampMs:Date.UTC(2026,9,6,12,0,0), origin:'PROFILE' }
        ],
        measurements: [
          { date:'2026-10-06', waist:90.2, abdomen:94.1, hips:100.4, arm:34.0 }
        ]
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/logout', async route => {
    await route.fulfill({ status:200, contentType:'application/json', headers:{'access-control-allow-origin':'*'}, body:'{"logged_out":true}' });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await page.locator('[data-scroll-login]').first().click();
  await page.locator('.mock-google-history-login').click();

  await expect(page.locator('#lastWeight')).toHaveText('79,6 kg');
  await page.locator('[data-target="profile"]').click();
  await page.locator('.profile-weight-card [data-view-link="measurements"]').click();
  await expect(page.locator('#measurementHistoryList')).toContainText('90,2 cm');

  await page.locator('[data-target="profile"]').click();
  await page.locator('#logoutButtonBottom').click();
  await expect(page.locator('#marketingExperience')).toBeVisible();

  // Simulate a clean/new device: remove only this account's local app state.
  await page.evaluate(() => localStorage.removeItem('escudofit_web_user_v2_qa-history-user'));

  await page.locator('[data-scroll-login]').first().click();
  await expect(page.locator('.mock-google-history-login')).toBeVisible();
  await page.locator('.mock-google-history-login').click();

  // History must be restored from the account backend, not from localStorage.
  await expect(page.locator('#lastWeight')).toHaveText('79,6 kg');
  await page.locator('[data-target="profile"]').click();
  await page.locator('.profile-weight-card [data-view-link="measurements"]').click();
  await expect(page.locator('#measurementHistoryList')).toContainText('90,2 cm');
});


test('switching Google accounts never leaks the previous account history', async ({ page }) => {
  let loginNumber = 0;

  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.className = 'mock-google-isolation-login';
              btn.textContent = 'Continuar com Google';
              btn.onclick = () => window.__googleCallback({ credential: 'mock-isolation-token' });
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    loginNumber += 1;
    const accountA = loginNumber === 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        user: accountA
          ? { id:'qa-account-a', email:'account-a@example.com', name:'Conta A' }
          : { id:'qa-account-b', email:'account-b@example.com', name:'Conta B' },
        entitlement: { mode:'PREMIUM', source:'ADMIN_GRANT', isActive:true, expiresAt:null, revalidateAfter:null },
        access_token: accountA ? 'access-a' : 'access-b',
        refresh_token: accountA ? 'refresh-a' : 'refresh-b'
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history', async route => {
    const authHeader = route.request().headers()['authorization'] || '';
    const accountA = authHeader.includes('access-a');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        weights: accountA
          ? [{ id:'weight-a', weightKg:81.2, timestampMs:Date.UTC(2026,9,5,12,0,0), origin:'PROFILE' }]
          : [{ id:'weight-b', weightKg:67.3, timestampMs:Date.UTC(2026,9,6,12,0,0), origin:'PROFILE' }],
        measurements: []
      })
    });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/logout', async route => {
    await route.fulfill({ status:200, contentType:'application/json', headers:{'access-control-allow-origin':'*'}, body:'{"logged_out":true}' });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await page.locator('[data-scroll-login]').first().click();
  await page.locator('.mock-google-isolation-login').click();
  await expect(page.locator('#welcomeName')).toHaveText('Conta A');
  await expect(page.locator('#lastWeight')).toHaveText('81,2 kg');

  await page.locator('[data-target="profile"]').click();
  await page.locator('#logoutButtonBottom').click();
  await expect(page.locator('#marketingExperience')).toBeVisible();

  await page.locator('[data-scroll-login]').first().click();
  await expect(page.locator('.mock-google-isolation-login')).toBeVisible();
  await page.locator('.mock-google-isolation-login').click();

  await expect(page.locator('#welcomeName')).toHaveText('Conta B');
  await expect(page.locator('#lastWeight')).toHaveText('67,3 kg');
  await expect(page.locator('#weightHistory')).not.toContainText('81,2 kg');
});


test('pending local history survives login hydration and is not overwritten', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escudofit_web_user_v2_qa-merge-user', JSON.stringify({
      water:0, waterGoal:2000, steps:0, stepsGoal:8000, protein:0, proteinGoal:100,
      weights:[
        { id:'local-pending', value:77.7, at:'2026-10-07T08:00:00.000Z' }
      ],
      measurements:{ waist:89.5, savedAt:'2026-10-07T08:00:00.000Z' },
      measurementHistory:[
        { date:'2026-10-07', waist:89.5, abdomen:null, hip:null, arm:null, thigh:null, chest:null }
      ],
      profile:{name:''}
    }));
  });

  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google = {
        accounts: {
          id: {
            initialize(opts) { window.__googleCallback = opts.callback; },
            renderButton(el) {
              const btn = document.createElement('button');
              btn.id = 'mock-google-merge-login';
              btn.textContent = 'Continuar com Google';
              btn.onclick = () => window.__googleCallback({ credential:'mock-merge-token' });
              el.appendChild(btn);
            },
            disableAutoSelect() {}
          }
        }
      };
    `;
    await route.fulfill({ status:200, contentType:'application/javascript', body:mock });
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    await route.fulfill({
      status:200,
      contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({
        user:{ id:'qa-merge-user', email:'merge@example.com', name:'QA Merge' },
        entitlement:{ mode:'PREMIUM', source:'ADMIN_GRANT', isActive:true, expiresAt:null, revalidateAfter:null },
        access_token:'qa-merge-access',
        refresh_token:'qa-merge-refresh'
      })
    });
  });

  let historyRequests=0;
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history', async route => {
    historyRequests += 1;
    await route.fulfill({
      status:200,
      contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({
        weights:[
          { id:'remote-existing', weightKg:78.8, timestampMs:Date.UTC(2026,9,6,12,0,0), origin:'PROFILE' }
        ],
        measurements:[
          { date:'2026-10-07', waist:91.0 }
        ]
      })
    });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await page.locator('[data-scroll-login]').first().click();
  await page.locator('#mock-google-merge-login').click();

  await expect(page.locator('#weightHistory')).toContainText('77,7 kg');
  await expect(page.locator('#weightHistory')).toContainText('78,8 kg');
  await page.locator('[data-target="profile"]').click();
  await page.locator('.profile-weight-card [data-view-link="measurements"]').click();
  await expect(page.locator('#measurementHistoryList')).toContainText('89,5 cm');

  await expect.poll(() => historyRequests).toBe(1);
});


test('Web hydration writes account history and reloads from remote', async ({ page }) => {
  let remoteWater = { date:'2026-10-07', consumedMl:1000, updatedAtMs:1000 };

  await page.addInitScript(() => {
    const OriginalDate = Date;
    class FixedDate extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : ['2026-10-07T13:00:00.000Z'])); }
      static now() { return OriginalDate.parse('2026-10-07T13:00:00.000Z'); }
    }
    window.Date = FixedDate;
  });

  await page.route('https://accounts.google.com/gsi/client', async route => {
    const mock = `
      window.google={accounts:{id:{
        initialize(opts){window.__googleCallback=opts.callback},
        renderButton(el){const b=document.createElement('button');b.id='mock-water-login';b.onclick=()=>window.__googleCallback({credential:'water-token'});el.appendChild(b)},
        disableAutoSelect(){}
      }}};
    `;
    await route.fulfill({status:200,contentType:'application/javascript',body:mock});
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/auth/google', async route => {
    await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({
      user:{id:'qa-water-user',email:'water@example.com',name:'QA Water'},
      entitlement:{mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null},
      access_token:'water-access',refresh_token:'water-refresh'
    })});
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/me', async route => {
    await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({
      user:{id:'qa-water-user',email:'water@example.com',name:'QA Water'}
    })});
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/entitlement/me', async route => {
    await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({
      mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null
    })});
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history', async route => {
    await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({
      weights:[{id:'water-weight',weightKg:100.7,timestampMs:Date.UTC(2026,9,7,10,0,0),origin:'PROFILE'}],measurements:[],water:[remoteWater]
    })});
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history/sync', async route => {
    const body=route.request().postDataJSON();
    if(Array.isArray(body.water)&&body.water[0]) remoteWater=body.water[0];
    await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({synced:true,water:1})});
  });

  await page.goto('http://127.0.0.1:4173/app/',{waitUntil:'networkidle'});
  await page.locator('[data-scroll-login]').first().click();
  await page.locator('#mock-water-login').click();

  await expect(page.locator('#waterMl')).toHaveText('1000 ml');
  await expect(page.locator('#waterGoalLabel')).toHaveText('3500 ml');
  await page.locator('.shield-card[data-view-link="water"]').click();
  await page.locator('[data-water="200"]').first().click();
  await expect(page.locator('#waterMl')).toHaveText('1200 ml');
  await expect.poll(()=>remoteWater.consumedMl).toBe(1200);

  remoteWater={date:'2026-10-07',consumedMl:1400,updatedAtMs:Date.parse('2026-10-07T13:05:00.000Z')};
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#waterMl')).toHaveText('1400 ml');

  await page.evaluate(()=>localStorage.removeItem('escudofit_web_user_v2_qa-water-user'));
  await page.reload({waitUntil:'networkidle'});
  await expect(page.locator('#waterMl')).toHaveText('1400 ml');
});


test('quick signup requires privacy consent', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await page.locator('[data-scroll-trial]').first().click();
  await page.locator('#trialName').fill('Maria Silva');
  await page.locator('#trialEmail').fill('maria@gmail.com');
  await page.locator('#trialForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#trialStatus')).toContainText('leia e aceite');
});

test('non-Gmail signup is routed to Web-only access', async ({ page }) => {
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/trial/register', async route => {
    const body=route.request().postDataJSON();
    expect(body.email).toBe('maria@outlook.com');
    expect(body.consentAccepted).toBe(true);
    await route.fulfill({
      status:200,
      contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({registered:true,accessChannel:'WEB_ONLY',next:'WEB_EMAIL_ACCESS'})
    });
  });

  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  await page.locator('[data-scroll-trial]').first().click();
  await page.locator('#trialName').fill('Maria Silva');
  await page.locator('#trialEmail').fill('maria@outlook.com');
  await page.locator('#trialLgpd').check();
  await page.locator('#trialForm').evaluate(form => form.requestSubmit());

  await expect(page.locator('#trialStatus')).toContainText('Usar meu endereço de e-mail atual');
  await expect(page.locator('#trialLoginButton')).toBeVisible();
  await expect(page.locator('#trialAndroidButton')).toBeHidden();
});


test('Monise30 campaign link shows 30 days and pending approval confirmation', async ({ page }) => {
  let captured=null;
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/trial/register', async route => {
    captured=route.request().postDataJSON();
    await route.fulfill({
      status:200,
      contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({
        registered:true,
        accessChannel:'WEB_ONLY',
        promoCode:'Monise30',
        trialDays:30,
        pendingApproval:true,
        next:'MANUAL_APPROVAL'
      })
    });
  });

  await page.goto('http://127.0.0.1:4173/app/?promo=Monise30', { waitUntil:'networkidle' });
  await expect(page.locator('#trialTitle')).toHaveText('30 dias grátis de Escudo Fit');
  await expect(page.locator('#trialIntro')).toContainText('liberado em até 24 horas');
  await expect(page.locator('#trialEmail')).toHaveValue('');
  await expect(page.locator('#trialEmail')).not.toHaveAttribute('readonly', '');

  await page.locator('#trialName').fill('Stella Monise');
  await page.locator('#trialEmail').fill('divulgacao@example.com');
  await page.locator('#trialLgpd').check();
  await page.locator('#trialForm').evaluate(form=>form.requestSubmit());

  await expect(page.locator('#trialStatus')).toContainText('30 dias grátis');
  await expect(page.locator('#trialStatus')).toContainText('até 24 horas');
  await expect(page.locator('#trialLoginButton')).toBeHidden();
  expect(captured.promoCode).toBe('Monise30');
  expect(captured.email).toBe('divulgacao@example.com');
});


test('web application registration syncs to account history', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('escudofit_web_auth_v1', JSON.stringify({
      user:{id:'qa-app-sync',email:'qa.app.sync@example.com',name:'QA Aplicação'},
      entitlement:{mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null},
      access_token:'qa-app-access',
      refresh_token:'qa-app-refresh'
    }));
  });

  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/me', async route => {
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({user:{id:'qa-app-sync',email:'qa.app.sync@example.com',name:'QA Aplicação'}})});
  });
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/entitlement/me', async route => {
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null})});
  });
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history', async route => {
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({weights:[{id:'qa-w1',weightKg:70,timestampMs:Date.now()-60000,origin:'PROFILE'}],measurements:[],applications:[],water:[]})});
  });

  let captured=null;
  await page.route('https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38/history/sync', async route => {
    captured=route.request().postDataJSON();
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({synced:true,applications:1})});
  });

  await page.goto('http://127.0.0.1:4173/app/', {waitUntil:'networkidle'});
  await expect(page.locator('#appExperience')).toBeVisible();
  await page.locator('.quick-access [data-view-link="applications"]').click();
  await page.locator('.application-site-grid [data-application-site="ABDOMEN_LEFT"]').click();
  expect(captured).toBe(null, 'Selecting a body zone must not create a medication application');
  await expect(page.locator('#confirmApplication')).toBeEnabled();
  await page.locator('#confirmApplication').click();

  await expect(page.locator('#applicationSaved')).toContainText('na Conta Google');
  expect(Array.isArray(captured?.applications)).toBe(true);
  expect(captured.applications).toHaveLength(1);
  expect(captured.applications[0].applicationSite).toBe('ABDOMEN_LEFT');
   expect(captured.applications[0].scheduledDateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(Number.isFinite(Number(captured.applications[0].appliedAtMs))).toBe(true);
});


test('measurements view renders a single recent history block', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/app/', { waitUntil:'networkidle' });
  const section = page.locator('.app-view[data-view="measurements"]');
  await expect(section.getByText('HISTÓRICO RECENTE')).toHaveCount(1);
  await expect(page.locator('#measurementHistoryList')).toHaveCount(1);
  await expect(page.locator('#measurementHistory')).toHaveCount(0);
});


test('connected Hevy imports automatically on open without pressing the button', async ({ page }) => {
  const API='https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38';
  await page.addInitScript(() => {
    localStorage.setItem('escudofit_web_auth_v1', JSON.stringify({
      user:{id:'qa-hevy-auto',email:'qa.hevy.auto@example.com',name:'QA Hevy'},
      entitlement:{mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null},
      access_token:'qa-hevy-access',
      refresh_token:'qa-hevy-refresh'
    }));
  });
  let syncs=0;
  const json = body => ({status:200,contentType:'application/json',body:JSON.stringify(body)});
  await page.route(API+'/me', r => r.fulfill(json({user:{id:'qa-hevy-auto',email:'qa.hevy.auto@example.com',name:'QA Hevy'}})));
  await page.route(API+'/entitlement/me', r => r.fulfill(json({mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null})));
  await page.route(API+'/history', r => r.fulfill(json({weights:[{id:'qa-w1',weightKg:70,timestampMs:Date.now()-60000,origin:'PROFILE'}],measurements:[],applications:[],water:[],
    movement:syncs?[{date:'2026-12-04',updatedAtMs:Date.now(),records:[{id:'hevy-qa1',activityType:'STRENGTH',durationMinutes:45,timestampMs:new Date(2026,11,4,21,1).getTime()}]}]:[]})));
  await page.route(API+'/history/sync', r => r.fulfill(json({synced:true})));
  let lastSyncMs=Date.now()-3600000; // like the server: remembers the last sync, so a page reload does not repeat it
  await page.route(API+'/hevy', r => r.fulfill(json({connected:true,allowed:true,lastSyncMs})));
  await page.route(API+'/hevy/sync', r => { syncs++; lastSyncMs=Date.now(); return r.fulfill(json({connected:true,allowed:true,imported:1,lastSyncMs})); });

  await page.addInitScript(() => { window.__hevyAutoDelayMs=0; });
  const toasts=[]; // survives a service-worker reload of the page
  await page.exposeFunction('__qaToast', text => { toasts.push(text); });
  await page.addInitScript(() => {
    new MutationObserver(() => { const t=document.getElementById('toast'); if(t&&t.textContent)window.__qaToast(t.textContent); })
      .observe(document,{subtree:true,childList:true,characterData:true});
  });
  await page.goto('http://127.0.0.1:4173/app/', {waitUntil:'networkidle'});
  await expect(page.locator('#appExperience')).toBeVisible();
  await expect.poll(() => syncs).toBe(1);
  await expect.poll(() => toasts).toContain('1 treino importado do Hevy (04/12)');
});

test('system back from an inner screen returns to the home instead of leaving the app', async ({ page }) => {
  const API='https://escudo-fit-api-v38-835029473980.us-central1.run.app/api/v38';
  await page.addInitScript(() => {
    localStorage.setItem('escudofit_web_auth_v1', JSON.stringify({
      user:{id:'qa-back',email:'qa.back@example.com',name:'QA Back'},
      entitlement:{mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null},
      access_token:'qa-back-access',
      refresh_token:'qa-back-refresh'
    }));
  });
  const json = body => ({status:200,contentType:'application/json',body:JSON.stringify(body)});
  await page.route(API+'/me', r => r.fulfill(json({user:{id:'qa-back',email:'qa.back@example.com',name:'QA Back'}})));
  await page.route(API+'/entitlement/me', r => r.fulfill(json({mode:'PREMIUM',source:'ADMIN_GRANT',isActive:true,expiresAt:null,revalidateAfter:null})));
  await page.route(API+'/history', r => r.fulfill(json({weights:[{id:'qa-w1',weightKg:70,timestampMs:Date.now()-60000,origin:'PROFILE'}],measurements:[],applications:[],water:[]})));
  await page.route(API+'/history/sync', r => r.fulfill(json({synced:true})));
  await page.route(API+'/hevy', r => r.fulfill(json({connected:false})));

  await page.goto('http://127.0.0.1:4173/app/', {waitUntil:'networkidle'});
  await expect(page.locator('#appExperience')).toBeVisible();
  await page.evaluate(() => window.activateView('weight'));
  await expect(page.locator('.app-view.active')).toHaveAttribute('data-view','weight');
  await page.goBack();
  await expect(page.locator('.app-view.active')).toHaveAttribute('data-view','home');
  await expect(page).toHaveURL(/\/app\/?$/);
  await expect(page.locator('#appExperience')).toBeVisible();
});

// A Google account the server has never seen (SYSTEM_DEFAULT) gets the signup path, not purchase/re-check.
async function openGateAs(page,{source,promo=''}){
  await page.addInitScript(()=>{
    localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
      user:{id:'qa-unregistered',email:'novo@example.invalid',name:'Maria Teste'},
      access_token:'qa-access',refresh_token:'qa-refresh',entitlement:{mode:'FREE'},
    }));
  });
  await page.route('**/api/v38/me',route=>route.fulfill({status:200,contentType:'application/json',
    headers:{'access-control-allow-origin':'*'},body:JSON.stringify({user:{id:'qa-unregistered',email:'novo@example.invalid',name:'Maria Teste'}})}));
  await page.route('**/api/v38/entitlement/me',route=>route.fulfill({status:200,contentType:'application/json',
    headers:{'access-control-allow-origin':'*'},body:JSON.stringify({mode:'FREE',source,isActive:true,expiresAt:null,revalidateAfter:null})}));
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({status:200,contentType:'application/javascript',
    body:`window.google={accounts:{id:{initialize(){},renderButton(el){el.textContent='Continuar com Google'},disableAutoSelect(){}}}};`}));
  await page.goto('http://127.0.0.1:4173/app/'+promo,{waitUntil:'networkidle'});
}

test('never-registered Google account sees the free-trial signup instead of purchase and re-check',async({page})=>{
  await openGateAs(page,{source:'SYSTEM_DEFAULT'});
  await expect(page.locator('#webAccessGate')).toBeVisible();
  await expect(page.locator('#webAccessTitle')).toHaveText('Você ainda não tem acesso');
  await expect(page.locator('#webAccessMessage')).toContainText('7 dias grátis');
  await expect(page.locator('#webAccessSignup')).toBeVisible();
  await expect(page.locator('#webSignupStart')).toHaveText('Começar 7 dias grátis');
  for(const id of ['#webPremiumPurchase','#webAccessPlans','#webPurchaseHint','#webAccessRetry'])await expect(page.locator(id)).toBeHidden();
  await expect(page.locator('#webAccessLogout')).toBeVisible();
  await expect(page.locator('#webAccessSignup a[href="../beta/"]')).toBeVisible();
  await page.screenshot({path:process.env.QA_SHOT_DIR?process.env.QA_SHOT_DIR+'/gate-signup.png':undefined});
});

test('gate signup needs consent, registers the account e-mail and asks for one more Google sign-in',async({page})=>{
  let body=null;
  await page.route('**/api/v38/trial/register',async route=>{
    body=JSON.parse(route.request().postData()||'{}');
    await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({registered:true,next:'GOOGLE_LOGIN'})});
  });
  await openGateAs(page,{source:'SYSTEM_DEFAULT'});
  await page.click('#webSignupStart');
  await expect(page.locator('#webSignupStatus')).toContainText('aceite a Política');
  expect(body).toBeNull();
  await page.check('#webSignupLgpd');
  await page.click('#webSignupStart');
  await expect(page.locator('#webAccessGate')).toBeHidden();
  await expect(page.locator('#loginSection')).toBeVisible();
  await expect(page.locator('#loginStatus')).toContainText('Entre com a mesma Conta Google');
  await page.waitForTimeout(2500); // the Google button initialisation must not erase the notice
  await expect(page.locator('#loginStatus')).toContainText('ativar seus 7 dias grátis');
  expect(body).toMatchObject({email:'novo@example.invalid',name:'Maria Teste',consentAccepted:true,company:''});
});

test('registered Free account (plan row exists) keeps purchase and re-check, no signup',async({page})=>{
  await openGateAs(page,{source:'LEGACY_ACCESS_CONTROL'});
  await expect(page.locator('#webAccessGate')).toBeVisible();
  await expect(page.locator('#webAccessSignup')).toBeHidden();
  await expect(page.locator('#webPremiumPurchase')).toBeVisible();
  await expect(page.locator('#webAccessRetry')).toBeVisible();
});

// First access: the empty home must not flash before the profile questions while the history is being read.
test('first access holds the loading screen until the history is read, then shows the profile questions',async({page})=>{
  const cors={'access-control-allow-origin':'*'};
  await page.addInitScript(()=>{
    localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
      user:{id:'qa-first-open',email:'primeiro@example.invalid',name:'Maria Teste'},
      access_token:'qa-access',refresh_token:'qa-refresh',
      entitlement:{mode:'TRIAL_14D',isActive:true,expiresAt:new Date(Date.now()+7*86400000).toISOString()},
    }));
  });
  await page.route('**/api/v38/me',route=>route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify({user:{id:'qa-first-open',email:'primeiro@example.invalid',name:'Maria Teste'}})}));
  await page.route('**/api/v38/entitlement/me',route=>route.fulfill({status:200,contentType:'application/json',headers:cors,
    body:JSON.stringify({mode:'TRIAL_14D',source:'QA',isActive:true,expiresAt:new Date(Date.now()+7*86400000).toISOString(),revalidateAfter:null})}));
  let release;const gate=new Promise(r=>{release=r});
  await page.route('**/api/v38/history',async route=>{await gate;await route.fulfill({status:200,contentType:'application/json',headers:cors,
    body:JSON.stringify({weights:[],measurements:[],applications:[],movement:[],nutrition:[],water:[]})})});
  await page.goto('http://127.0.0.1:4173/app/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#sessionLoading')).toBeVisible();
  await page.waitForTimeout(2500);
  // Still reading the history: no empty home, no onboarding yet.
  await expect(page.locator('#appExperience')).toBeHidden();
  await expect(page.locator('#sessionLoading')).toBeVisible();
  release();
  await expect(page.locator('#onboardingGate')).toBeVisible();
  await expect(page.locator('#appExperience')).toBeVisible();
  await expect(page.locator('#sessionLoading')).toBeHidden();
});

test('returning user with data on this device opens straight away, without waiting for the history',async({page})=>{
  const cors={'access-control-allow-origin':'*'};
  await page.addInitScript(()=>{
    localStorage.setItem('escudofit_web_auth_v1',JSON.stringify({
      user:{id:'qa-returning',email:'volta@example.invalid',name:'Ana Teste'},access_token:'a',refresh_token:'r',
      entitlement:{mode:'PREMIUM',isActive:true,expiresAt:null}}));
    localStorage.setItem('escudofit_web_user_v2_qa-returning',JSON.stringify({weights:[{id:'w1',value:80,timestampMs:Date.now()-1000}],profile:{name:'Ana',onboardedAt:'2026-12-01T00:00:00Z'}}));
  });
  await page.route('**/api/v38/me',route=>route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify({user:{id:'qa-returning',email:'volta@example.invalid',name:'Ana Teste'}})}));
  await page.route('**/api/v38/entitlement/me',route=>route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify({mode:'PREMIUM',source:'QA',isActive:true,expiresAt:null,revalidateAfter:null})}));
  await page.route('**/api/v38/history',()=>{/* never answers */});
  await page.goto('http://127.0.0.1:4173/app/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#appExperience')).toBeVisible({timeout:8000});
});
