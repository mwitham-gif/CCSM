// Safety checks for the Santa Monica Resource Guide.
//
// Runs on every push and pull request (.github/workflows/checks.yml), and
// locally with:  npm install --no-save playwright@1.56.1 && node tests/check.cjs
//
// Part 1 reads the files and fails if a change weakens the browser security
// rules (Content Security Policy) or adds code patterns those rules forbid.
// Part 2 opens the site in a real browser, feeds it a deliberately hostile
// sheet (tests/fixtures/hostile.csv) and the real listings, and fails if any
// sheet text can run code, any link uses an unsafe kind of address, or the
// privacy rules stop holding.

const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const failures = [];
let passes = 0;

function check(label, ok, detail = '') {
  if (ok) {
    passes += 1;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ''}`);
  }
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

// ── Part 1: static checks ──────────────────────────────────────────────────
function staticChecks() {
  console.log('Static checks');
  const html = read('index.html');
  const newsletterHtml = read('newsletter/index.html');
  const generatorHtml = read('newsletter/generator.html');
  const commonJs = read('newsletter/common.js');
  const newsletterJs = read('newsletter/newsletter.js');
  const scripts = ['app.js', 'analytics.js', 'sw.js', 'newsletter/analytics.js', 'newsletter/common.js', 'newsletter/newsletter.js', 'newsletter/generator.js'].map(file => [file, read(file)]);

  const cspMatch = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  check('index.html has a Content Security Policy', Boolean(cspMatch));
  const csp = cspMatch ? cspMatch[1] : '';
  const directives = Object.fromEntries(csp.split(';').map(part => part.trim().split(/\s+/)).filter(p => p[0]).map(([name, ...values]) => [name, values]));

  // The newsletter pages must carry exactly the same policy as the guide:
  // same script and style sources, same connect hosts, no inline anything.
  const cspOf = source => {
    const match = source.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
    return match ? match[1] : '';
  };
  check('the redirect page uses the same Content Security Policy as the guide', cspOf(newsletterHtml) === csp && csp !== '', cspOf(newsletterHtml));
  check('the generator page uses the same Content Security Policy as the guide', cspOf(generatorHtml) === csp && csp !== '', cspOf(generatorHtml));

  // The same no-inline-rules that index.html follows, applied to both
  // newsletter pages (they are new files, so the rules have to be stated
  // for them too, not just inherited).
  [['newsletter/index.html', newsletterHtml], ['newsletter/generator.html', generatorHtml]].forEach(([file, source]) => {
    const inlineScripts = [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, attrs, body]) => !/\bsrc=/.test(attrs) || body.trim());
    check(`${file} has no inline scripts`, inlineScripts.length === 0);
    check(`${file} has no inline event handlers (onclick= and similar)`, !/\son[a-z]+\s*=/i.test(source.replace(/<!--[\s\S]*?-->/g, '')));
    check(`${file} has no inline style attributes`, !/\sstyle\s*=/i.test(source));
    check(`${file} has no javascript: links`, !/javascript:/i.test(source));
  });

  const externalScriptsOf = source => [...source.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map(m => m[1]).filter(src => /^https?:/i.test(src));
  check('the redirect page loads the analytics loader and nothing else from another site',
    externalScriptsOf(newsletterHtml).every(src => src.startsWith('https://www.googletagmanager.com/gtag/js')), externalScriptsOf(newsletterHtml).join(', '));
  const newsletterAnalytics = read('newsletter/analytics.js');
  check('the redirect page reports to the newsletter property only',
    newsletterHtml.includes('src="analytics.js') && newsletterHtml.includes('gtag/js?id=G-DM0YGN2N7Q') &&
    /gtag\('config', 'G-DM0YGN2N7Q'/.test(newsletterAnalytics) &&
    !newsletterHtml.includes('../analytics.js') && !/G-FT2K5G6SYR'|id=G-FT2K5G6SYR/.test(newsletterHtml + newsletterAnalytics));
  check('the generator loads no scripts from another site', externalScriptsOf(generatorHtml).length === 0, externalScriptsOf(generatorHtml).join(', '));
  check('the generator loads no analytics, so staff use never reaches the resident reports',
    !/gtag|analytics\.js/.test(generatorHtml));

  // Every file a newsletter page refers to must exist, resolved from the
  // newsletter/ directory (so ../styles.css means the site's styles.css).
  [['newsletter/index.html', newsletterHtml], ['newsletter/generator.html', generatorHtml]].forEach(([file, source]) => {
    const refs = [...source.matchAll(/(?:src|href)="([^"#:]+?)(?:\?v=\d+)?"/g)].map(m => m[1]).filter(ref => !ref.startsWith('/') && ref.includes('.'));
    const missing = refs.filter(ref => !fs.existsSync(path.join(ROOT, 'newsletter', ref)));
    check(`every file ${file} refers to exists`, missing.length === 0, missing.join(', '));
  });

  check("CSP default-src is 'none'", String(directives['default-src']) === "'none'", `default-src: ${directives['default-src']}`);
  check("CSP object-src is 'none'", String(directives['object-src']) === "'none'");
  check("CSP base-uri is 'none'", String(directives['base-uri']) === "'none'");
  check("CSP form-action is 'none'", String(directives['form-action']) === "'none'");
  check('CSP never allows unsafe-inline or unsafe-eval', !/unsafe-inline|unsafe-eval|unsafe-hashes|\*\s*;|'strict-dynamic'/.test(csp), csp);

  const allowedScriptSources = ["'self'", 'https://www.googletagmanager.com'];
  const scriptSources = directives['script-src'] || [];
  check('CSP script-src lists only this site and the analytics loader',
    scriptSources.length > 0 && scriptSources.every(source => allowedScriptSources.includes(source)),
    `script-src: ${scriptSources.join(' ')}`);
  check("CSP style-src is only 'self'", String(directives['style-src']) === "'self'");

  const allowedConnect = ["'self'", 'https://docs.google.com', 'https://*.googleusercontent.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com'];
  const connect = directives['connect-src'] || [];
  check('CSP connect-src reaches only the sheet and analytics', connect.every(source => allowedConnect.includes(source)), `connect-src: ${connect.join(' ')}`);

  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, attrs, body]) => !/\bsrc=/.test(attrs) || body.trim());
  check('index.html has no inline scripts', inlineScripts.length === 0);
  check('index.html has no inline event handlers (onclick= and similar)', !/\son[a-z]+\s*=/i.test(html.replace(/<!--[\s\S]*?-->/g, '')));
  check('index.html has no inline style attributes', !/\sstyle\s*=/i.test(html));
  check('index.html has no javascript: links', !/javascript:/i.test(html));

  const externalScripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map(m => m[1]).filter(src => /^https?:/i.test(src));
  check('only the analytics loader is loaded from another site',
    externalScripts.every(src => src.startsWith('https://www.googletagmanager.com/gtag/js')), externalScripts.join(', '));

  const localRefs = [...html.matchAll(/(?:src|href)="([^"#:]+?)(?:\?v=\d+)?"/g)].map(m => m[1]).filter(ref => !ref.startsWith('/') && ref.includes('.'));
  const missing = localRefs.filter(ref => !fs.existsSync(path.join(ROOT, ref)));
  check('every file index.html refers to exists', missing.length === 0, missing.join(', '));

  scripts.forEach(([file, source]) => {
    check(`${file} has no eval, new Function, or document.write`, !/\beval\s*\(|new\s+Function\s*\(|document\.write\s*\(/.test(source));
    check(`${file} sets no timers from strings`, !/set(?:Timeout|Interval)\s*\(\s*['"`]/.test(source));
  });

  const app = read('app.js');
  check('website links are limited to http and https', /function normalizeWebsiteUrl[\s\S]*?\^https\?:\\\/\\\//.test(app));
  check('analytics reports to the Santa Monica property only',
    html.includes('gtag/js?id=G-FT2K5G6SYR') && /gtag\('config', 'G-FT2K5G6SYR'/.test(read('analytics.js')) && !/G-S3BPY8ZED8/.test(html + read('analytics.js')));
  // A filter tap must record the English label: the first span of a tile
  // is the icon (an inline SVG with no text), so reading it sent an empty
  // filter_name that landed in GA4 as (not set).
  check('filter tiles stamp the English label for analytics',
    app.includes('data-filter-label="${escapeAttr(CAT_LABELS.en[cat] || cat)}"'));
  // app.js reports the tap after rendering, since only it knows the result
  // count; the English label comes from CAT_LABELS, never from tile text.
  check('filter_select sends the English label and result count from app.js',
    app.includes('filter_name: CAT_LABELS.en[tapped] || tapped') && app.includes('result_count: filtered_cache.length')
    && !read('analytics.js').includes("querySelector('span:first-child')"));
  check('report emails go to help@communitycorp.org', /const REPORT_EMAIL = 'help@communitycorp\.org';/.test(app));

  // ── Newsletter click tracking ─────────────────────────────────────────
  // The category list lives in exactly one place (newsletter/common.js).
  const categoriesMatch = commonJs.match(/NEWSLETTER_CATEGORIES = \[([\s\S]*?)\];/);
  const categories = categoriesMatch ? [...categoriesMatch[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]) : [];
  check('the newsletter category list is the seven agreed categories',
    JSON.stringify(categories) === JSON.stringify(['food', 'music_culture', 'kids_family', 'health_wellness', 'adults_meetups', 'art', 'resident_resources']), categories.join(', '));
  // The category was discontinued. A farmers market event can still be
  // listed, filed under one of the seven categories, so only the category of
  // each links.json entry is checked here, not every word in the file.
  const filedCategories = [];
  Object.values(JSON.parse(read('newsletter/links.json'))).forEach(items => {
    Object.values(items || {}).forEach(entry => filedCategories.push(entry && entry.category));
  });
  check('Farmers Markets is not a newsletter category',
    categories.indexOf('farmers_markets') === -1 && !filedCategories.some(category => /farmers/i.test(String(category))),
    filedCategories.filter(category => /farmers/i.test(String(category))).join(', '));

  // links.json is the only source of destinations, so it is validated as
  // data: every campaign and item is a slug, every category is on the list,
  // every destination is a plain https address.
  const links = JSON.parse(read('newsletter/links.json'));
  const slug = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const linksProblems = [];
  Object.entries(links).forEach(([campaign, items]) => {
    if (!slug.test(campaign)) linksProblems.push(`campaign ${campaign}`);
    if (!items || typeof items !== 'object') { linksProblems.push(`${campaign} has no items`); return; }
    Object.entries(items).forEach(([item, entry]) => {
      if (!slug.test(item)) linksProblems.push(`item ${item}`);
      if (!entry || typeof entry !== 'object' || categories.indexOf(entry.category) === -1) linksProblems.push(`${campaign}/${item} category`);
      if (!entry || typeof entry.url !== 'string' || !/^https:\/\//.test(entry.url) || /javascript:|data:/i.test(entry.url)) linksProblems.push(`${campaign}/${item} url`);
    });
  });
  check('links.json has only valid campaigns, items, categories and https destinations', linksProblems.length === 0, linksProblems.join(', '));

  // The service worker must leave newsletter/ alone, or one click would
  // save the redirect page as the homepage's offline copy.
  check('the service worker leaves newsletter links alone', /startsWith\('newsletter\/'\)/.test(read('sw.js')));
  // Newsletter clicks are a separate event, so they never mix with
  // website clicks in a report.
  check('newsletter_click is sent by the redirect page, not by the site analytics',
    /newsletter_click/.test(newsletterJs) && !/newsletter_click/.test(read('analytics.js')));
}

// The one tab and GA4 page title, whatever the view.
const SITE_TITLE = 'Santa Monica Resource Guide · Community Corp Santa Monica';

// ── Part 2: browser checks ────────────────────────────────────────────────
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json', csv: 'text/csv' };

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file = decodeURIComponent(url.pathname.replace(/^\/CCSM\/?/, ''));
    if (!file) file = 'index.html';
    let full = path.join(ROOT, file);
    // A directory serves its index.html, the way GitHub Pages does.
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) full = path.join(full, 'index.html');
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).slice(1)] || 'application/octet-stream' });
    res.end(fs.readFileSync(full));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function browserChecks() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (error) {
    check('Playwright is installed (npm install --no-save playwright@1.56.1)', false);
    return;
  }

  const server = await startServer();
  const base = `http://localhost:${server.address().port}/CCSM/`;
  const launchOptions = {};
  if (process.env.CHROMIUM_PATH) launchOptions.executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(launchOptions);

  async function openWith(csvFile, query = '') {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const csv = fs.readFileSync(path.join(ROOT, csvFile), 'utf8');
    await context.route(/docs\.google\.com/, route => route.fulfill({ body: csv, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } }));
    await context.route(/googletagmanager\.com|google-analytics\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await context.route(/weather\.com/, route => route.fulfill({ body: '<title>weather</title>', contentType: 'text/html' }));
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', error => problems.push(`page error: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error' || /Content Security Policy/i.test(message.text())) problems.push(message.text());
    });
    page.on('dialog', dialog => { problems.push(`dialog opened: ${dialog.message()}`); dialog.dismiss(); });
    await page.goto(base + query);
    await page.waitForSelector('.card, .empty', { timeout: 15000 });
    return { context, page, problems };
  }

  // The same page, fed CSV text a test builds itself (more listings than a
  // fixture wants to carry, or a sheet that fails with a given status).
  async function openWithCsv(csv, query = '', sheetStatus = 200) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route(/docs\.google\.com/, route => route.fulfill({ status: sheetStatus, body: csv, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } }));
    await context.route(/googletagmanager\.com|google-analytics\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await context.route(/weather\.com/, route => route.fulfill({ body: '<title>weather</title>', contentType: 'text/html' }));
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', error => problems.push(`page error: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error' || /Content Security Policy/i.test(message.text())) problems.push(message.text());
    });
    page.on('dialog', dialog => { problems.push(`dialog opened: ${dialog.message()}`); dialog.dismiss(); });
    await page.goto(base + query);
    await page.waitForSelector('.card, .empty', { timeout: 15000 });
    return { context, page, problems };
  }

  // A stand-in for gtag.js: drains whatever analytics.js queued and
  // records every event. The redirect page now leaves immediately after a
  // click (it flushes gtag with a synthetic pagehide and does not wait for
  // event_callback), so events are also reported to the test runner through
  // window.__nlSink (see newNewsletterPage), which survives the navigation.
  // The pagehide that the page dispatches is reported as '__pagehide', so a
  // test can check it comes after both events and before the redirect.
  const GTAG_STUB = `(function () {
    var queue = window.dataLayer || [];
    window.__nlEvents = [];
    function sink(name, params) {
      var plain = {};
      Object.keys(params || {}).forEach(function (key) {
        if (typeof params[key] !== 'function') plain[key] = params[key];
        else plain[key] = '[function]';
      });
      if (typeof window.__nlSink === 'function') window.__nlSink(name, plain);
    }
    function handle(entry) {
      var args = Array.prototype.slice.call(entry);
      if (args[0] === 'event') {
        window.__nlEvents.push({ name: args[1], params: args[2] || {} });
        sink(args[1], args[2]);
      }
    }
    window.addEventListener('pagehide', function () { sink('__pagehide', {}); });
    for (var i = 0; i < queue.length; i++) handle(queue[i]);
    window.dataLayer = {
      push: function (entry) { handle(entry); return 1; }
    };
  })();`;

  // For the 'empty' mode, where the analytics loader never answers: only
  // what analytics.js queues on dataLayer can be seen, so hook that.
  const QUEUE_HOOK = `(function () {
    window.dataLayer = [];
    var push = window.dataLayer.push.bind(window.dataLayer);
    window.dataLayer.push = function (entry) {
      var args = Array.prototype.slice.call(entry);
      if (args[0] === 'event' && typeof window.__nlSink === 'function') {
        var plain = {};
        Object.keys(args[2] || {}).forEach(function (key) {
          plain[key] = typeof args[2][key] === 'function' ? '[function]' : args[2][key];
        });
        window.__nlSink(args[1], plain);
      }
      return push(entry);
    };
  })();`;

  // Creates the page and routes, but does not navigate: callers start any
  // observation (waitForFunction) before goto, because the redirect can
  // happen fast enough that a wait started after goto would poll the
  // destination page instead of the redirect page.
  async function newNewsletterPage(gtagMode = 'callback') {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const events = [];
    await context.exposeFunction('__nlSink', (name, params) => { events.push({ name, params }); });
    if (gtagMode !== 'callback') await context.addInitScript(QUEUE_HOOK);
    await context.route(/googletagmanager\.com/, route => route.fulfill({
      body: gtagMode === 'callback' ? GTAG_STUB : '',
      contentType: 'text/javascript'
    }));
    await context.route(/google-analytics\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await context.route(/wsfb\.org/, route => route.fulfill({ body: '<title>Westside Food Bank</title>', contentType: 'text/html' }));
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', error => problems.push(`page error: ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error' || /Content Security Policy/i.test(message.text())) problems.push(message.text());
    });
    page.on('dialog', dialog => { problems.push(`dialog opened: ${dialog.message()}`); dialog.dismiss(); });
    return { context, page, problems, events };
  }

  // Polls the events the runner received (see newNewsletterPage) until the
  // check returns something. They live in the test runner, not on the page,
  // because the redirect page leaves right after the click.
  async function waitForEvents(events, read, timeout = 10000) {
    const deadline = Date.now() + timeout;
    for (;;) {
      const value = read(events);
      if (value) return value;
      if (Date.now() > deadline) throw new Error('timed out waiting for newsletter events: ' + JSON.stringify(events));
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  // The recorded newsletter_click parameters, the item event's parameters,
  // and where the pagehide flush fell in the order of events.
  const nlClickParams = ({ events }) => waitForEvents(events, list => {
    const found = list.filter(entry => entry.name === 'newsletter_click').pop();
    if (!found) return false;
    const named = list.filter(entry => entry.name === found.params.item).pop();
    if (!named) return false;
    const names = list.map(entry => entry.name);
    // The pagehide report can reach the runner a moment after the events.
    if (names.indexOf('__pagehide') === -1) return false;
    return {
      params: found.params,
      itemEvent: named.params,
      resourceClicks: list.filter(entry => entry.name === 'resource_click').length,
      order: names
    };
  });
  const nlClickQueued = ({ events }) => waitForEvents(events, list => {
    const found = list.filter(entry => entry.name === 'newsletter_click').pop();
    return found ? found.params : false;
  });

  // Hostile sheet: every field tries to run code or smuggle in a bad link.
  console.log('Browser checks: hostile sheet');
  {
    const { context, page, problems } = await openWith('tests/fixtures/hostile.csv');
    const cards = await page.locator('.card').count();
    check('hostile rows still show as plain listings (repeated header row skipped)', cards === 6, `cards: ${cards}`);

    // Hover and click over every card to trigger any handler that slipped in.
    for (const card of await page.locator('.card').all()) {
      await card.hover().catch(() => {});
    }
    await page.fill('#search', '<script>window.__pwned="search"</script>');
    await page.waitForTimeout(200);
    await page.fill('#search', 'amp');
    await page.waitForTimeout(200);
    await page.fill('#search', '');
    await page.waitForTimeout(200);

    check('no sheet text ran as code', await page.evaluate(() => window.__pwned === undefined), String(await page.evaluate(() => window.__pwned)));
    const injected = await page.evaluate(() => Array.from(document.querySelectorAll('#grid *'))
      .filter(el => Array.from(el.attributes).some(attr => /^on/i.test(attr.name)) || ['SCRIPT', 'IMG', 'IFRAME', 'OBJECT', 'EMBED'].includes(el.tagName))
      .map(el => el.outerHTML.slice(0, 80)));
    check('no injected elements or event handlers in the listings', injected.length === 0, injected.join(' | '));

    const hrefs = await page.evaluate(() => Array.from(document.querySelectorAll('#grid a[href]')).map(a => a.getAttribute('href')));
    const unsafe = hrefs.filter(href => !/^(https:\/\/|tel:\+?\d+$|mailto:)/i.test(href));
    check('every link is https, tel or mailto', unsafe.length === 0, unsafe.join(' | '));
    check('javascript:, data: and vbscript: websites are dropped', !hrefs.some(href => /javascript:|data:|vbscript:/i.test(href)));
    check('phone links contain only digits', hrefs.filter(href => href.startsWith('tel:')).every(href => /^tel:\+?\d+$/.test(href)));
    const openers = await page.evaluate(() => Array.from(document.querySelectorAll('a[target="_blank"]')).filter(a => !/noopener/.test(a.rel)).length);
    check('links that open a new tab use rel=noopener', openers === 0);

    // Quick exit and the safety note on the domestic violence view.
    await page.click('[data-category="Domestic Violence"]');
    await page.waitForTimeout(200);
    check('Quick exit shows on the domestic violence view', await page.locator('#quick-exit').isVisible());
    check('Browsing safely note shows on the domestic violence view', await page.locator('#safety-tip').isVisible());
    await page.click('[data-category="Food"]');
    await page.waitForTimeout(200);
    check('Quick exit and the note hide elsewhere',
      !(await page.locator('#quick-exit').isVisible()) && !(await page.locator('#safety-tip').isVisible()));
    await page.click('[data-category="Domestic Violence"]');
    await page.waitForTimeout(200);
    await Promise.all([page.waitForURL(/weather\.com/, { timeout: 5000 }).catch(() => {}), page.click('#quick-exit')]);
    check('Quick exit leaves for a neutral site', /weather\.com/.test(page.url()), page.url());

    check('no errors or security-policy violations (hostile sheet)', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  // Short share links: a readable key opens the resource, old full-name
  // links still work, and the copied link is the short form.
  console.log('Browser checks: short share links');
  {
    const short = await openWith('tests/fixtures/hostile.csv', '?share=safe-house');
    check('a short ?share= key opens the shared resource', (await short.page.locator('.share-hero').count()) === 1 && /Confidential shelter/.test(await short.page.locator('.card').first().innerText()));
    check('short share link raises no errors', short.problems.length === 0, short.problems.join(' | '));
    await short.context.close();

    const upper = await openWith('tests/fixtures/hostile.csv', '?share=Safe-House');
    check('a short key is not case sensitive', (await upper.page.locator('.share-hero').count()) === 1);
    await upper.context.close();

    const legacy = await openWith('tests/fixtures/hostile.csv', '?share=Safe%20House');
    check('an old full-name ?share= link still opens the resource', (await legacy.page.locator('.share-hero').count()) === 1 && /Confidential shelter/.test(await legacy.page.locator('.card').first().innerText()));
    await legacy.context.close();

    const missing = await openWith('tests/fixtures/hostile.csv', '?share=missing-resource');
    check('an unknown short key shows the helpful fallback', (await missing.page.locator('.share-hero').count()) === 0 && (await missing.page.locator('.empty').count()) === 1);
    await missing.context.close();

    const keys = await (async () => {
      const { context, page } = await openWith('tests/fixtures/sample.csv');
      const found = await page.evaluate(() => resources.map(resource => getShareKey(resource)));
      await context.close();
      return found;
    })();
    check('every share key is short, lowercase and URL safe', keys.length > 0 && keys.every(key => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(key) && key.length <= 40), keys.join(', '));
    check('share keys are unique', new Set(keys).size === keys.length, keys.join(', '));
  }

  // A "slug" column in the sheet picks the share key, unsafe or duplicate
  // keys fall back to the automatic one, and old keys keep working.
  console.log('Browser checks: sheet slug column');
  {
    const { context, page, problems } = await openWith('tests/fixtures/slugs.csv');
    const keys = await page.evaluate(() => resources.map(resource => getShareKey(resource)));
    check('a sheet slug becomes the share key', keys[0] === 'mode', keys.join(', '));
    check('the first listing to claim a sheet slug keeps it', keys[1] === 'pantry', keys.join(', '));
    check('a duplicate sheet slug falls back to the automatic key', keys[2] === 'example-pantry-two', keys.join(', '));
    check('an unsafe sheet slug falls back to the automatic key', keys[3] === 'example-clinic', keys.join(', '));
    check('a blank sheet slug uses the automatic key', keys[4] === 'example-library', keys.join(', '));
    check('no errors (sheet slug column)', problems.length === 0, problems.join(' | '));
    await context.close();

    const viaSlug = await openWith('tests/fixtures/slugs.csv', '?share=mode');
    check('a sheet slug link opens the resource', (await viaSlug.page.locator('.share-hero').count()) === 1 && /Rides for seniors/.test(await viaSlug.page.locator('.card').first().innerText()));
    await viaSlug.context.close();

    const viaAuto = await openWith('tests/fixtures/slugs.csv', '?share=mode-senior-disability');
    check('the automatic key from before still opens a listing that now has a sheet slug', (await viaAuto.page.locator('.share-hero').count()) === 1);
    await viaAuto.context.close();
    const slugClick = await openWith('tests/fixtures/slugs.csv');
    await slugClick.page.evaluate(() => document.querySelectorAll('.card a').forEach(link => link.addEventListener('click', event => event.preventDefault())));
    await slugClick.page.locator('.card', { hasText: 'Senior & Disability' }).locator('.btn-web').click();
    const slugEvents = await slugClick.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry)).filter(entry => entry[0] === 'event' && entry[1] === 'resource_click').map(entry => entry[2]));
    check('a sheet slug is sent as resource_key, not the automatic key', slugEvents.length === 1 && slugEvents[0].resource_key === 'mode', JSON.stringify(slugEvents));
    await slugClick.context.close();

  }

  // Resource tracking: every click and share carries the resource key, but
  // domestic violence listings (by category or by DV in the name) are
  // counted with the name, key and link withheld.
  console.log('Browser checks: resource tracking');
  {
    const { context, page, problems } = await openWith('tests/fixtures/tracking.csv');
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
    const events = name => page.evaluate(wanted => (window.dataLayer || []).map(entry => Array.from(entry)).filter(entry => entry[0] === 'event' && entry[1] === wanted).map(entry => entry[2]), name);
    await page.evaluate(() => document.querySelectorAll('.card a').forEach(link => link.addEventListener('click', event => event.preventDefault())));

    await page.locator('.card', { hasText: 'Example Food Pantry' }).locator('.btn-web').click();
    await page.locator('.card', { hasText: 'Example Shelter' }).locator('.btn-web').click();
    await page.locator('.card', { hasText: 'Walk-In Clinic' }).locator('.btn-web').click();
    const clicks = await events('resource_click');
    check('a normal listing click sends its name, key and link', clicks[0] && clicks[0].resource_name === 'Example Food Pantry' && clicks[0].resource_key === 'example-food-pantry' && clicks[0].link_url === 'https://example.org/pantry', JSON.stringify(clicks[0]));
    check('a domestic violence category click withholds name, key and link', clicks[1] && clicks[1].resource_name === '(withheld)' && clicks[1].resource_key === '(withheld)' && clicks[1].link_url === '(withheld)' && clicks[1].resource_category === 'Domestic Violence', JSON.stringify(clicks[1]));
    check('a listing with DV in its name is withheld even under another category', clicks[2] && clicks[2].resource_name === '(withheld)' && clicks[2].resource_key === '(withheld)' && clicks[2].link_url === '(withheld)' && clicks[2].resource_category === 'Legal', JSON.stringify(clicks[2]));

    for (const [label, text] of [['a normal listing', 'Example Food Pantry'], ['a domestic violence listing', 'Example Shelter']]) {
      const card = page.locator('.card', { hasText: text });
      await card.locator('.btn-share').click();
      await card.locator('button[data-copy-index]').click();
      await page.waitForTimeout(150);
    }
    const shares = await events('resource_share');
    check('copying a link is counted with the resource key', shares[0] && shares[0].resource_key === 'example-food-pantry' && shares[0].share_method === 'copy_link', JSON.stringify(shares[0]));
    check('copying a domestic violence link is counted with name and key withheld', shares[1] && shares[1].resource_name === '(withheld)' && shares[1].resource_key === '(withheld)', JSON.stringify(shares[1]));
    check('no errors (resource tracking)', problems.length === 0, problems.join(' | '));
    await context.close();

    const opened = await openWith('tests/fixtures/tracking.csv', '?share=example-food-pantry');
    const openEvents = await opened.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry)).filter(entry => entry[0] === 'event' && entry[1] === 'shared_link_open').map(entry => entry[2]));
    check('opening a shared link is counted once with its key', openEvents.length === 1 && openEvents[0].resource_key === 'example-food-pantry', JSON.stringify(openEvents));
    await opened.context.close();

    const openedPrivate = await openWith('tests/fixtures/tracking.csv', '?share=example-shelter');
    const privateEvents = await openedPrivate.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry)).filter(entry => entry[0] === 'event' && entry[1] === 'shared_link_open').map(entry => entry[2]));
    check('opening a shared domestic violence link withholds the name and key', privateEvents.length === 1 && privateEvents[0].resource_name === '(withheld)' && privateEvents[0].resource_key === '(withheld)', JSON.stringify(privateEvents));
    await openedPrivate.context.close();
  }

  // Privacy: what reaches Google Analytics.
  console.log('Browser checks: privacy');
  {
    const { context, page, problems } = await openWith('tests/fixtures/hostile.csv', '?share=Safe%20House&q=secret');
    const config = await page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry)).find(entry => entry[0] === 'config'));
    const settings = (config && config[2]) || {};
    check('a shared link never sends the resource name', !/share=/.test(settings.page_location || '') && !/Safe/.test(JSON.stringify(settings)), JSON.stringify(settings));
    check('an old ?q= link never sends the search', !/secret/.test(JSON.stringify(settings)));
    check('Google signals and ad personalization stay off', settings.allow_google_signals === false && settings.allow_ad_personalization_signals === false);
    check('a shared link keeps the fixed page title', settings.page_title === SITE_TITLE && (await page.title()) === SITE_TITLE, `${settings.page_title} / ${await page.title()}`);
    await context.close();

    const second = await openWith('tests/fixtures/hostile.csv');
    const searches = async term => {
      await second.page.fill('#search', term);
      await second.page.waitForTimeout(1700);
      return second.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry))
        .filter(entry => entry[0] === 'event' && entry[1] === 'resource_search').map(entry => entry[2].search_term));
    };
    for (const term of ['domestic violence', 'deportation', 'my number is 310 555 1212', 'me@example.com']) {
      const sent = await searches(term);
      check(`sensitive search is withheld: "${term}"`, sent[sent.length - 1] === '(withheld)', `sent: ${sent[sent.length - 1]}`);
    }
    const sent = await searches('groceries');
    check('an ordinary search is still counted', sent[sent.length - 1] === 'groceries');
    await searches('zzqxv nothing');
    const empty = await second.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === 'resource_search').map(entry => entry[2]).pop());
    check('a search that finds nothing is reported as such, on the search event itself',
      empty.search_term === 'zzqxv nothing' && empty.search_outcome === 'no_results' && empty.result_count === 0, JSON.stringify(empty));
    await searches('asylum zzqxv');
    const emptySensitive = await second.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === 'resource_search').map(entry => entry[2]).pop());
    check('a sensitive search that finds nothing is still withheld',
      emptySensitive.search_term === '(withheld)' && emptySensitive.search_outcome === 'withheld_no_results', JSON.stringify(emptySensitive));
    check('the retired search_no_results event never fires', await second.page.evaluate(() => (window.dataLayer || [])
      .map(entry => Array.from(entry)).filter(entry => entry[1] === 'search_no_results').length) === 0);

    await second.page.fill('#search', '');
    await second.page.click('[data-category="Domestic Violence"]');
    await second.page.waitForTimeout(200);
    await second.page.evaluate(() => document.querySelector('.card .btn-web')?.addEventListener('click', event => event.preventDefault()));
    await second.page.click('.card .btn-web');
    const click = await second.page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry)).filter(entry => entry[1] === 'resource_click').pop());
    check('a click on a domestic violence listing is counted by category only, with no name, key or link',
      Boolean(click) && click[2].resource_name === '(withheld)' && click[2].resource_key === '(withheld)' && click[2].link_url === '(withheld)' && click[2].resource_category === 'Domestic Violence', JSON.stringify(click && click[2]));
    check('no errors (privacy checks)', problems.length === 0 && second.problems.length === 0, [...problems, ...second.problems].join(' | '));
    await second.context.close();
  }

  // Real listings: the everyday features still work.
  console.log('Browser checks: real listings');
  {
    const { context, page, problems } = await openWith('tests/fixtures/sample.csv');
    check('the directory loads', (await page.locator('.card').count()) > 0);
    const mapLinks = await page.evaluate(() => Array.from(document.querySelectorAll('.card-map-link')).map(el => el.getAttribute('href')));
    check('street addresses link to Google Maps', mapLinks.length > 0 && mapLinks.every(href => href.startsWith('https://www.google.com/maps/search/?api=1&query=')), mapLinks.join(' | '));
    const mapText = await page.evaluate(() => Array.from(document.querySelectorAll('.card-map-link')).map(el => el.textContent));
    check('"Online" and county-wide notes do not get a map link', !mapText.some(text => /^Online$|phone only/.test(text)), mapText.join(' | '));
    await page.fill('#search', 'groceries');
    await page.waitForTimeout(200);
    check('food searches start with the Pantry Locator', /Pantry Locator/.test(await page.locator('.card-name').first().innerText()));
    await page.fill('#search', '');
    await page.click('#btn-es');
    await page.waitForTimeout(200);
    check('Spanish view shows Spanish hours', /lun–vie/.test(await page.locator('#grid').innerText()));
    await page.click('#btn-text-size');
    check('A+ makes the text larger', await page.evaluate(() => document.documentElement.classList.contains('text-large')));
    check('A+ never makes the page scroll sideways', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await page.click('#btn-text-size');
    // A Share menu near the top of the screen must open downward, fully visible.
    await page.click('[data-category="Food"]');
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const button = document.querySelector('[data-share-menu="category"]');
      const header = document.querySelector('header');
      window.scrollBy(0, button.getBoundingClientRect().top - Math.max(0, header.getBoundingClientRect().bottom) - 10);
    });
    await page.click('[data-share-menu="category"]');
    const menuBox = await page.evaluate(() => {
      const box = document.querySelector('.share-menu.show').getBoundingClientRect();
      const header = document.querySelector('header').getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, right: box.right, limit: Math.max(0, header.bottom), width: document.documentElement.clientWidth, height: innerHeight };
    });
    check('a Share menu near the top of the screen stays fully visible',
      menuBox.top >= menuBox.limit && menuBox.bottom <= menuBox.height && menuBox.right <= menuBox.width, JSON.stringify(menuBox));
    await page.keyboard.press('Escape');
    await page.click('[data-category="Food"]'); // tapping the selected tile clears the filter
    await page.waitForTimeout(200);
    await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
    await page.click('[data-category="Food"]');
    await page.click('[data-share-menu="category"]');
    await page.click('[data-action="print-category"]');
    await page.waitForFunction(() => window.__printed, null, { timeout: 5000 }).catch(() => {});
    check('Print or save as PDF builds the printout', (await page.locator('#print-sheet .ps-item').count()) > 0);

    // Every resource link sends a name, category, click type and link, in
    // either language, and the page title never changes.
    await page.evaluate(() => {
      for (const type of ['click', 'auxclick']) {
        document.addEventListener(type, event => { if (event.target.closest('a[href]')) event.preventDefault(); });
      }
      window.print = () => {};
    });
    const lastClick = () => page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === 'resource_click').map(entry => entry[2]).pop());
    const complete = params => Boolean(params) && ['resource_name', 'resource_category', 'click_type', 'link_url']
      .every(key => typeof params[key] === 'string' && params[key] && params[key] !== 'unknown');
    const expectedNames = {};
    for (const l of ['en', 'es']) {
      await page.click(`#btn-${l}`);
      await page.fill('#search', 'groceries');
      await page.waitForTimeout(200);
      const card = page.locator('.card').first();
      const expected = await card.getAttribute('data-track-name');
      expectedNames[l] = expected;
      for (const [selector, type] of [['.btn-call', 'call'], ['.btn-web', 'website'], ['.btn-report', 'report_error']]) {
        await card.locator(selector).click();
        const params = await lastClick();
        check(`a ${type} click sends every parameter (${l})`, complete(params) && params.click_type === type && params.resource_name === expected, JSON.stringify(params));
      }
      await card.locator('.btn-share').click();
      await card.locator('a.share-option').click();
      const shared = await lastClick();
      check(`a share-by-email click is told apart from contacting the listing (${l})`, complete(shared) && shared.click_type === 'share_email', JSON.stringify(shared));
      await page.locator('#footer-contact a').click();
      const footer = await lastClick();
      check(`the Resident Services email is counted (${l})`, complete(footer) && footer.resource_name === 'CCSM Resident Services' && footer.click_type === 'email_provider', JSON.stringify(footer));
      await page.locator('.card .btn-web').first().click({ button: 'middle' });
      const middle = await lastClick();
      check(`a middle-click (new tab) is counted (${l})`, complete(middle) && middle.click_type === 'website', JSON.stringify(middle));
      await page.click('[data-category="Food"]');
      await page.fill('#search', '');
      await page.waitForTimeout(200);
      check(`the page title stays fixed after filter, search and language changes (${l})`, (await page.title()) === SITE_TITLE, await page.title());
    }
    check('English and Spanish clicks on a listing report the same name',
      Boolean(expectedNames.en) && expectedNames.es === expectedNames.en, JSON.stringify(expectedNames));
    // A link added later with no name is not a named resource and should not
    // create a resource_click event.
    await page.evaluate(() => {
      const card = document.querySelector('.card');
      card.removeAttribute('data-track-name');
      card.querySelector('.card-name').textContent = '';
      const link = document.createElement('a');
      link.href = 'https://example.org/added-later';
      link.className = 'added-later';
      link.textContent = 'Added later';
      card.querySelector('.card-actions').appendChild(link);
    });
    const unnamedClicksBefore = await page.evaluate(() => (window.dataLayer || [])
      .map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === 'resource_click').length);
    await page.click('.added-later');
    const unnamedClicksAfter = await page.evaluate(() => (window.dataLayer || [])
      .map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === 'resource_click').length);
    check('a link with no name is not reported', unnamedClicksAfter === unnamedClicksBefore,
      JSON.stringify({ before: unnamedClicksBefore, after: unnamedClicksAfter }));
    check('no errors (real listings)', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  // Filter taps: the name is recorded in English in both languages, and
  // never empty — a blank filter_name lands in GA4 as (not set).
  console.log('Browser checks: filter taps');
  {
    const { context, page, problems } = await openWith('tests/fixtures/sample.csv');
    await page.click('#filters [data-category="Food"]');
    await page.click('#btn-es');
    await page.click('#filters [data-category="Medical"]');
    const filters = await page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === 'filter_select').map(entry => entry[2]));
    check('a category tap sends filter_name in English in both languages',
      filters.length === 2 && filters[0].filter_name === 'Food support' && filters[1].filter_name === 'Medical care', JSON.stringify(filters));
    check('a category tap never sends an empty filter_name',
      filters.length === 2 && filters.every(f => typeof f.filter_name === 'string' && f.filter_name !== ''), JSON.stringify(filters));
    check('a category tap keeps the category filter group',
      filters.length === 2 && filters.every(f => f.filter_group === 'category'), JSON.stringify(filters));
    check('no errors (filter taps)', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  // Newsletter click tracking: the redirect, the error cases, the
  // generator, and proof that a click cannot hijack the offline homepage.
  console.log('Browser checks: newsletter click tracking');
  {
    const goodQuery = '?c=2026-12-14&cat=food&item=westside_food_bank';
    const expectedUrl = 'https://mwitham-gif.github.io/CCSM/newsletter/' + goodQuery;

    // Happy path: the event fires with campaign, category, item and link,
    // and the visitor lands on the mapped destination.
    const happy = await newNewsletterPage('callback');
    const happyClick = nlClickParams(happy);
    await happy.page.goto(base + 'newsletter/' + goodQuery);
    const click = await happyClick;
    check('a newsletter click sends campaign, category, item and link_url',
      click && click.params.campaign === '2026-12-14' && click.params.category === 'food' &&
      click.params.item === 'westside_food_bank' && click.params.link_url === 'https://www.wsfb.org',
      JSON.stringify(click && click.params));
    check('a newsletter click also sends an event named after the item, with the same parameters',
      click && click.itemEvent && click.itemEvent.campaign === '2026-12-14' && click.itemEvent.category === 'food' &&
      click.itemEvent.item === 'westside_food_bank' && click.itemEvent.link_url === 'https://www.wsfb.org' &&
      click.itemEvent.transport_type === 'beacon' && typeof click.itemEvent.event_callback === 'undefined',
      JSON.stringify(click && click.itemEvent));
    check('a click flushes held analytics events with a pagehide after both events, before the redirect',
      click && click.order.join(',') === 'newsletter_click,westside_food_bank,__pagehide', click ? click.order.join(',') : 'no event');
    check('a newsletter click does not wait for event_callback',
      click && click.params.event_callback === undefined && click.itemEvent.event_callback === undefined, JSON.stringify(click && click.params));
    check('a newsletter click is not also counted as a resource_click',
      click && click.resourceClicks === 0, click ? String(click.resourceClicks) : 'no event');
    await happy.page.waitForURL(/wsfb\.org/, { timeout: 5000 });
    check('a newsletter click redirects to the mapped destination', /wsfb\.org/.test(happy.page.url()), happy.page.url());
    check('no errors (newsletter happy path)', happy.problems.length === 0, happy.problems.join(' | '));
    await happy.context.close();

    // Analytics blocked or slow: the event is still queued and the visitor
    // is still sent on straight away (nothing waits for analytics).
    // A staff test link (&test=1) redirects without recording anything.
    const staff = await newNewsletterPage('callback');
    // Answering 204 keeps the browser on the redirect page, so what it
    // recorded can still be read.
    let destinations = 0;
    await staff.context.route(/wsfb\.org/, route => { destinations += 1; return route.fulfill({ status: 204 }); });
    // The redirect can start before the page has loaded, and a 204 answer can
    // then leave the load event unfired, so wait only for the response.
    await staff.page.goto(base + 'newsletter/' + goodQuery + '&test=1', { waitUntil: 'commit' });
    await staff.page.waitForTimeout(1500);
    const recorded = await staff.page.evaluate(() => ({
      disabled: window['ga-disable-G-DM0YGN2N7Q'] === true,
      clicks: (window.__nlEvents || []).filter(entry => entry.name === 'newsletter_click').length
    }));
    check('a test link still redirects', destinations === 1, `requests: ${destinations}`);
    check('a test link records nothing', recorded.disabled && recorded.clicks === 0, JSON.stringify(recorded));
    await staff.context.close();

    const blocked = await newNewsletterPage('empty');
    const blockedClick = nlClickQueued(blocked);
    await blocked.page.goto(base + 'newsletter/' + goodQuery);
    const queued = await blockedClick;
    check('a click is queued even when the analytics loader never answers',
      queued && queued.campaign === '2026-12-14' && queued.item === 'westside_food_bank',
      JSON.stringify(queued));
    await blocked.page.waitForURL(/wsfb\.org/, { timeout: 5000 });
    check('the redirect still happens when analytics never answers', /wsfb\.org/.test(blocked.page.url()), blocked.page.url());
    check('no errors (analytics never answers)', blocked.problems.length === 0, blocked.problems.join(' | '));
    await blocked.context.close();

    // Unknown item, and a category that does not match the filed entry:
    // an error, no event, no redirect.
    for (const [label, query] of [
      ['unknown item', '?c=2026-12-14&cat=food&item=nope'],
      ['tampered category', '?c=2026-12-14&cat=music_culture&item=westside_food_bank'],
      ['unknown campaign', '?c=2026-12-21&cat=food&item=westside_food_bank']
    ]) {
      const bad = await newNewsletterPage('callback');
      await bad.page.goto(base + 'newsletter/' + query);
      await bad.page.waitForFunction(() => !document.getElementById('nl-error').hidden, null, { timeout: 5000 });
      const badClicks = await bad.page.evaluate(() => (window.__nlEvents || [])
        .filter(entry => entry.name === 'newsletter_click').length);
      check(`${label} shows an error and sends no event`, badClicks === 0, String(badClicks));
      check(`${label} does not redirect`, /newsletter\//.test(bad.page.url()), bad.page.url());
      check(`no errors (${label})`, bad.problems.length === 0, bad.problems.join(' | '));
      await bad.context.close();
    }

    // A destination smuggled into the address is ignored: the page only
    // ever redirects to the address in links.json.
    const injected = await newNewsletterPage('callback');
    const injectedClick = nlClickParams(injected);
    await injected.page.goto(base + 'newsletter/' + goodQuery + '&url=https://evil.example/');
    const injectedParams = await injectedClick;
    check('a destination in the address is ignored', injectedParams && injectedParams.params.link_url === 'https://www.wsfb.org',
      JSON.stringify(injectedParams && injectedParams.params));
    await injected.page.waitForURL(/wsfb\.org/, { timeout: 5000 });
    check('an injected destination never becomes the redirect target', /wsfb\.org/.test(injected.page.url()), injected.page.url());
    check('no errors (injected destination)', injected.problems.length === 0, injected.problems.join(' | '));
    await injected.context.close();

    // The link generator builds the right URL and links.json entries, and
    // refuses a javascript: destination.
    const gen = await newNewsletterPage('callback');
    await gen.page.goto(base + 'newsletter/generator.html');
    await gen.page.waitForFunction(() => document.querySelectorAll('#gen-category option').length === 7, null, { timeout: 5000 });
    check('the generator offers the seven categories', true);
    await gen.page.fill('#gen-campaign', '2026-12-14');
    await gen.page.selectOption('#gen-category', 'food');
    await gen.page.fill('#gen-item', 'westside_food_bank');
    await gen.page.fill('#gen-url', 'https://www.wsfb.org');
    await gen.page.click('#gen-generate');
    const trackingUrl = await gen.page.inputValue('#gen-tracking-url');
    check('the generator builds the right tracking URL', trackingUrl === expectedUrl, trackingUrl);
    const entryJson = JSON.parse(await gen.page.inputValue('#gen-json'));
    check('the generator builds the links.json entry',
      entryJson.westside_food_bank && entryJson.westside_food_bank.category === 'food' &&
      entryJson.westside_food_bank.url === 'https://www.wsfb.org', JSON.stringify(entryJson));
    await gen.page.click('#gen-add');
    const blockJson = JSON.parse(await gen.page.inputValue('#gen-block'));
    check('the weekly list builds the links.json block',
      blockJson['2026-12-14'] && blockJson['2026-12-14'].westside_food_bank &&
      blockJson['2026-12-14'].westside_food_bank.url === 'https://www.wsfb.org', JSON.stringify(blockJson));
    await gen.page.fill('#gen-url', 'javascript:alert(1)');
    await gen.page.click('#gen-generate');
    check('a javascript: destination is refused',
      await gen.page.locator('#gen-errors').isVisible() && await gen.page.locator('#gen-output').isHidden());
    check('no errors (generator)', gen.problems.length === 0, gen.problems.join(' | '));
    await gen.context.close();
  }

  // The service worker must not save the redirect page as the homepage's
  // offline copy: after a newsletter click, the guide still opens offline.
  console.log('Browser checks: service worker and newsletter pages');
  {
    const context = await browser.newContext();
    const csv = fs.readFileSync(path.join(ROOT, 'tests/fixtures/sample.csv'), 'utf8');
    await context.route(/docs\.google\.com/, route => route.fulfill({ body: csv, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } }));
    await context.route(/googletagmanager\.com/, route => route.fulfill({ body: GTAG_STUB, contentType: 'text/javascript' }));
    await context.route(/google-analytics\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await context.route(/wsfb\.org/, route => route.fulfill({ body: '<title>Westside Food Bank</title>', contentType: 'text/html' }));
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', error => problems.push(`page error: ${error.message}`));
    page.on('console', message => {
      // Offline, scripts from other sites (the analytics loader) cannot
      // load at all, so failed-resource noise is expected here; anything
      // else — a page error or a security-policy violation — is real.
      if (/Content Security Policy/i.test(message.text())) problems.push(message.text());
      else if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) problems.push(message.text());
    });
    await page.goto(base);
    await page.waitForSelector('.card, .empty', { timeout: 15000 });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForSelector('.card, .empty', { timeout: 15000 });
    check('the service worker controls the page', await page.evaluate(() => Boolean(navigator.serviceWorker.controller)));
    await page.goto(base + 'newsletter/?c=2026-12-14&cat=food&item=westside_food_bank');
    await page.waitForURL(/wsfb\.org/, { timeout: 5000 });
    await context.setOffline(true);
    await page.goto(base);
    await page.waitForSelector('#search, #nl-status', { timeout: 15000 });
    // The offline copy must be the guide (it has the search box), not the
    // redirect page (it has the redirect status). Cards are not asserted
    // here: they need the sheet, and the sheet cannot be cached where the
    // test browser has no network of its own.
    check('a newsletter click does not replace the saved homepage',
      await page.evaluate(() => Boolean(document.getElementById('search')) && !document.getElementById('nl-status')),
      await page.title());
    await context.setOffline(false);
    check('no errors (service worker check)', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  // Domestic violence privacy: a sheet typo, a DV abbreviation, a Spanish
  // name, and a DV clinic filed under Legal all stay private. The category
  // total is the point, though, so clicks still count with their category
  // and click type while the name and link stay withheld. Searching a
  // private listing by name is withheld too, and Quick exit follows the
  // same rule as analytics.
  console.log('Browser checks: domestic violence privacy');
  {
    const { context, page, problems } = await openWith('tests/fixtures/dv-privacy.csv');
    await page.evaluate(() => document.querySelectorAll('.card a').forEach(link => link.addEventListener('click', event => event.preventDefault())));
    await page.locator('.card', { hasText: 'Harbor Light House' }).locator('.btn-web').click();
    await page.locator('.card', { hasText: 'Cedar Point' }).locator('.btn-call').click();
    await page.locator('.card', { hasText: 'Willow Legal Clinic' }).locator('.btn-web').click();
    await page.locator('.card', { hasText: 'Amanecer Legal Clinic' }).locator('.btn-web').click();
    await page.locator('.card', { hasText: 'Domestic Cleaning Cooperative' }).locator('.btn-web').click();
    const clicks = await page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry)).filter(entry => entry[0] === 'event' && entry[1] === 'resource_click').map(entry => entry[2]));
    const withheld = click => Boolean(click) && click.resource_name === '(withheld)' && click.link_url === '(withheld)' && click.resource_key === '(withheld)';
    check('a category typo still counts by category only, with name and link withheld',
      withheld(clicks[0]) && clicks[0].resource_category === 'Domestic Violence' && clicks[0].click_type === 'website', JSON.stringify(clicks[0]));
    check('a DV abbreviation still counts as a domestic violence call',
      withheld(clicks[1]) && clicks[1].resource_category === 'Domestic Violence' && clicks[1].click_type === 'call', JSON.stringify(clicks[1]));
    check('a DV clinic under Legal is counted without its name or link',
      withheld(clicks[2]) && clicks[2].resource_category === 'Legal', JSON.stringify(clicks[2]));
    check('a Spanish domestic violence name keeps a listing private',
      withheld(clicks[3]) && clicks[3].resource_category === 'Legal', JSON.stringify(clicks[3]));
    check('an unrelated listing with "domestic" in its name keeps its name',
      Boolean(clicks[4]) && clicks[4].resource_name === 'Domestic Cleaning Cooperative', JSON.stringify(clicks[4]));
    check('aggregate domestic violence clicks still count',
      clicks.filter(click => click.resource_category === 'Domestic Violence').length === 2, JSON.stringify(clicks));

    const searches = async term => {
      await page.fill('#search', term);
      await page.waitForTimeout(1700);
      return page.evaluate(() => (window.dataLayer || []).map(entry => Array.from(entry))
        .filter(entry => entry[0] === 'event' && entry[1] === 'resource_search').map(entry => entry[2].search_term));
    };
    for (const term of ['Harbor Light', 'harb', 'Luz del Puerto', 'Amanecer']) {
      const sent = await searches(term);
      check(`a private listing name search is withheld: "${term}"`, sent[sent.length - 1] === '(withheld)', `sent: ${sent[sent.length - 1]}`);
    }
    const ordinary = await searches('clinic');
    check('a shared word like "clinic" still reaches reports', ordinary[ordinary.length - 1] === 'clinic', `sent: ${ordinary[ordinary.length - 1]}`);

    await page.fill('#search', '');
    await page.click('[data-category="Legal"]');
    await page.waitForTimeout(200);
    check('Quick exit shows in a category that contains a private listing', await page.locator('#quick-exit').isVisible());
    await page.click('[data-category="Food"]');
    await page.waitForTimeout(200);
    check('Quick exit still hides where no private listing is in view', !(await page.locator('#quick-exit').isVisible()));
    check('no errors (domestic violence privacy)', problems.length === 0, problems.join(' | '));
    await context.close();

    const shared = await openWith('tests/fixtures/dv-privacy.csv', '?share=willow-legal-clinic');
    check('Quick exit shows on a shared DV clinic filed under Legal',
      (await shared.page.locator('.card').count()) === 1 && await shared.page.locator('#quick-exit').isVisible());
    check('no errors (shared private listing)', shared.problems.length === 0, shared.problems.join(' | '));
    await shared.context.close();
  }

  // Policy analytics (December 18 plan): search quality and flushing, the
  // allowlisted track() helper, guide_load, click classification, shares,
  // prints, expands, impressions, staff mode, shared-link outcomes and
  // outgoing UTM tags. Private listings stay category-only in every event.
  console.log('Browser checks: policy analytics');
  {
    const eventsOn = (page, name) => page.evaluate(wanted => (window.dataLayer || []).map(entry => Array.from(entry))
      .filter(entry => entry[0] === 'event' && entry[1] === wanted).map(entry => entry[2]), name);
    const longDesc = 'Free groceries every week for neighbors who need them. '.repeat(5).trim();
    const longNotes = 'Bring a bag and a photo ID if you have one. '.repeat(4).trim();
    const analyticsCsv = [
      'name,name_es,category,description,description_es,address,phone,website,hours,notes,notes_es',
      `Example Food Pantry,,Food,${longDesc},,1 Example St Santa Monica CA 90401,(310) 555-0211,https://example.org/pantry?ref=sheet#hours,Sunday 9am-12pm,${longNotes},`,
      `Example Shelter,,Domestic Violence,${'Confidential shelter and support line. '.repeat(6).trim()},,Confidential,(800) 555-0151,https://example.org/shelter,24/7,,`,
      'Example Tagged Clinic,,Medical,Clinic that arrived with its own tags.,,2 Example St Santa Monica CA 90401,(310) 555-0152,https://example.org/clinic?utm_source=partner&utm_medium=print,Mon 9am-5pm,,',
      'County Helpline,,Benefits,Call for local help and referrals.,,Online,211,https://example.org/helpline,24/7,,',
      'Example Legal Aid,,Legal,Legal help for tenants.,,3 Example St Santa Monica CA 90401,(310) 555-0153,https://example.org/legal,Tue 9am-12pm,,',
    ].join('\n');

    const { context, page, problems } = await openWithCsv(analyticsCsv);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
    await page.evaluate(() => {
      document.addEventListener('click', event => { if (event.target.closest('a[href]')) event.preventDefault(); });
      window.print = () => {};
    });
    const loads = await eventsOn(page, 'guide_load');
    check('guide_load fires once with status, count, timing, connection and entry',
      loads.length === 1 && loads[0].load_status === 'success' && loads[0].error_type === 'none'
      && loads[0].listing_count === 5 && typeof loads[0].load_ms === 'number'
      && ['slow', 'medium', 'fast', 'unknown'].includes(loads[0].connection_bucket)
      && loads[0].entry_type === 'directory' && loads[0].guide_language === 'en'
      && loads[0].view_type === 'directory' && loads[0].traffic_type === 'public', JSON.stringify(loads));

    // Outgoing UTM tags: cards only, never private listings, never over a
    // listing's own tags, and the sheet's query and fragment ride along.
    const pantry = page.locator('.card', { hasText: 'Example Food Pantry' });
    const shelter = page.locator('.card', { hasText: 'Example Shelter' });
    const pantryHref = await pantry.locator('.btn-web').getAttribute('href');
    check('a card website link is tagged for the provider, keeping its query and fragment',
      pantryHref.includes('ref=sheet') && pantryHref.includes('utm_source=ccsm-resource-guide')
      && pantryHref.includes('utm_medium=referral') && pantryHref.includes('utm_campaign=always-on')
      && pantryHref.endsWith('#hours'), pantryHref);
    check('a private listing is never UTM tagged',
      (await shelter.locator('.btn-web').getAttribute('href')) === 'https://example.org/shelter');
    check('a listing with its own UTM tags keeps them exactly',
      (await page.locator('.card', { hasText: 'Example Tagged Clinic' }).locator('.btn-web').getAttribute('href'))
        === 'https://example.org/clinic?utm_source=partner&utm_medium=print');
    check('call and maps links are not UTM tagged',
      !/utm_/.test(await pantry.locator('.btn-call').getAttribute('href'))
      && !/utm_/.test(await pantry.locator('.card-map-link').getAttribute('href')));

    // Impressions: half visible for a second, once per listing per view.
    await pantry.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => (window.dataLayer || []).map(e => Array.from(e))
      .some(e => e[1] === 'resource_impression' && e[2].resource_key === 'example-food-pantry'), null, { timeout: 6000 });
    await shelter.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => (window.dataLayer || []).map(e => Array.from(e))
      .some(e => e[1] === 'resource_impression' && e[2].resource_category === 'Domestic Violence'), null, { timeout: 6000 });
    const impressions = await eventsOn(page, 'resource_impression');
    const pantryImpression = impressions.find(e => e.resource_key === 'example-food-pantry');
    check('an impression carries discovery method and position bucket',
      pantryImpression && pantryImpression.discovery_method === 'all_listings' && pantryImpression.result_position_bucket === '1_3',
      JSON.stringify(impressions));
    check('a private impression withholds name and key, keeping category and bucket',
      impressions.filter(e => e.resource_category === 'Domestic Violence')
        .every(e => e.resource_name === '(withheld)' && e.resource_key === '(withheld)' && e.result_position_bucket)
      && !JSON.stringify(impressions).includes('Example Shelter'), JSON.stringify(impressions));

    // Expands: opening counts, closing doesn't, private stays withheld.
    await pantry.locator('button[data-toggle-section="desc"]').click();
    await page.locator('.card', { hasText: 'Example Food Pantry' }).locator('button[data-toggle-section="notes"]').click();
    await page.locator('.card', { hasText: 'Example Shelter' }).locator('button[data-toggle-section="desc"]').click();
    await page.locator('.card', { hasText: 'Example Food Pantry' }).locator('button[data-toggle-section="desc"]').click();
    const expands = await eventsOn(page, 'resource_expand');
    check('Read more opens count by section, and closing sends nothing',
      expands.length === 3 && expands[0].detail_section === 'description' && expands[1].detail_section === 'notes'
      && expands[0].resource_key === 'example-food-pantry', JSON.stringify(expands));
    check('a private expand withholds name and key',
      expands[2] && expands[2].resource_name === '(withheld)' && expands[2].resource_key === '(withheld)'
      && expands[2].resource_category === 'Domestic Violence', JSON.stringify(expands[2]));

    // Click classification and cleaned links.
    const card = page.locator('.card', { hasText: 'Example Food Pantry' });
    await card.locator('.card-map-link').click();
    await card.locator('.btn-web').click();
    await card.locator('.btn-call').click();
    await card.locator('.btn-report').click();
    await card.locator('.btn-share').click();
    await card.locator('a.share-option').click();
    await page.locator('#footer-contact a').click();
    const clicks = await eventsOn(page, 'resource_click');
    check('an address tap is directions, not website, and the address stays out',
      clicks[0].click_type === 'directions' && clicks[0].click_intent === 'contact'
      && clicks[0].link_url === 'https://www.google.com/maps/search/'
      && clicks[0].discovery_method === 'all_listings' && clicks[0].result_position_bucket === '1_3', JSON.stringify(clicks[0]));
    check('a website click sends a cleaned link with beacon transport',
      clicks[1].link_url === 'https://example.org/pantry' && clicks[1].transport_type === 'beacon'
      && clicks[1].click_intent === 'contact', JSON.stringify(clicks[1]));
    check('a call sends the destination type, not the number',
      clicks[2].click_type === 'call' && clicks[2].link_url === 'phone', JSON.stringify(clicks[2]));
    check('reporting an error is its own type and intent, with no composed email',
      clicks[3].click_type === 'report_error' && clicks[3].click_intent === 'report' && clicks[3].link_url === 'email',
      JSON.stringify(clicks[3]));
    check('share-by-email is a share intent, never a contact',
      clicks[4].click_type === 'share_email' && clicks[4].click_intent === 'share' && clicks[4].link_url === 'email',
      JSON.stringify(clicks[4]));
    check('Resident Services has a real key and counts as contact',
      clicks[5].resource_key === 'ccsm-resident-services' && clicks[5].click_type === 'email_provider'
      && clicks[5].click_intent === 'contact' && clicks[5].resource_category === 'Resident Services', JSON.stringify(clicks[5]));

    // Shares: email and print join copy, private listings withheld.
    const shelterCard = page.locator('.card', { hasText: 'Example Shelter' });
    await shelterCard.locator('.btn-share').click();
    await shelterCard.locator('a.share-option').click();
    await page.locator('.card', { hasText: 'Example Shelter' }).locator('.btn-share').click();
    await page.locator('.card', { hasText: 'Example Shelter' }).locator('button[data-print-index]').click();
    await page.waitForTimeout(200);
    const shares = await eventsOn(page, 'resource_share');
    check('emailing a listing counts as a share as well as a click',
      shares[0] && shares[0].share_method === 'email' && shares[0].resource_key === 'example-food-pantry', JSON.stringify(shares));
    check('emailing and printing a private listing withhold name and key',
      shares.slice(1).length === 2 && shares.slice(1).every(e => e.resource_name === '(withheld)' && e.resource_key === '(withheld)')
      && shares[2].share_method === 'print_pdf', JSON.stringify(shares));

    // Search quality first, then collection: every flush route, with topic,
    // outcome, count and category on the one resource_search event.
    await page.fill('#search', 'I need help');
    check('"I need help" shows the full list instead of no resources', (await page.locator('.card').count()) === 5);
    await page.keyboard.press('Enter');
    let searches = await eventsOn(page, 'resource_search');
    check('Enter flushes the search, lowercased, with outcome and count',
      searches.length === 1 && searches[0].search_term === 'i need help' && searches[0].search_outcome === 'results'
      && searches[0].result_count === 5 && searches[0].search_topic === 'unmatched' && searches[0].active_category === 'All',
      JSON.stringify(searches));
    await page.fill('#search', '211');
    check('211 finds the listing whose phone is 211, first',
      /County Helpline/.test(await page.locator('.card-name').first().innerText()));
    await page.click('#clear-search');
    searches = await eventsOn(page, 'resource_search');
    check('clearing flushes the search instead of cancelling it',
      searches.length === 2 && searches[1].search_term === '211' && searches[1].search_outcome === 'results', JSON.stringify(searches));
    await page.fill('#search', 'Sunday');
    check('hours are searchable', /Example Food Pantry/.test(await page.locator('#grid').innerText()));
    await page.evaluate(() => document.getElementById('search').blur());
    searches = await eventsOn(page, 'resource_search');
    check('blur flushes the search', searches.length === 3 && searches[2].search_term === 'sunday', JSON.stringify(searches));
    await page.fill('#search', 'zzqxv nothing');
    await page.click('#clear-search');
    searches = await eventsOn(page, 'resource_search');
    check('a failed search cleared at once still counts as no_results',
      searches.length === 4 && searches[3].search_outcome === 'no_results' && searches[3].result_count === 0
      && searches[3].search_topic === 'unmatched', JSON.stringify(searches));
    check('search_no_results is retired', (await eventsOn(page, 'search_no_results')).length === 0);
    await page.fill('#search', 'domestic violence');
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    searches = await eventsOn(page, 'resource_search');
    check('page hide flushes, and a sensitive search keeps its topic without its words',
      searches.length === 5 && searches[4].search_term === '(withheld)'
      && searches[4].search_topic === 'Domestic Violence' && searches[4].search_outcome === 'withheld_results',
      JSON.stringify(searches));
    await page.fill('#search', 'groceries');
    await page.locator('.card', { hasText: 'Example Food Pantry' }).locator('.btn-web').click();
    const order = await page.evaluate(() => (window.dataLayer || []).map(e => Array.from(e))
      .filter(e => e[0] === 'event').map(e => e[1] === 'resource_search' ? `search:${e[2].search_term}:${e[2].search_topic}` : e[1]));
    check('a result click flushes its search first, with the Food topic',
      order.lastIndexOf('search:groceries:Food') !== -1
      && order.lastIndexOf('search:groceries:Food') < order.lastIndexOf('resource_click'), order.join(', '));
    const searchClick = (await eventsOn(page, 'resource_click')).pop();
    check('a click found by searching says so', searchClick.discovery_method === 'search', JSON.stringify(searchClick));

    // Spanish stamping, filter counts, and category sharing.
    await page.fill('#search', '');
    await page.click('#btn-es');
    const languages = await eventsOn(page, 'language_select');
    check('switching to Spanish counts, carrying the new language',
      languages.length === 1 && languages[0].guide_language === 'es', JSON.stringify(languages));
    await page.click('[data-category="Food"]');
    const filters = await eventsOn(page, 'filter_select');
    check('a Spanish filter tap keeps the English name and gains the result count',
      filters.length === 1 && filters[0].filter_name === 'Food support' && filters[0].result_count === 1
      && filters[0].guide_language === 'es', JSON.stringify(filters));
    await page.click('[data-share-menu="category"]');
    await page.click('[data-action="copy-category"]');
    await page.waitForTimeout(150);
    await page.click('[data-share-menu="category"]');
    await page.click('[data-guide-share-email]');
    await page.click('[data-share-menu="category"]');
    await page.click('[data-action="print-category"]');
    await page.waitForTimeout(200);
    const guideShares = await eventsOn(page, 'guide_share');
    check('copying, emailing and printing a category all count',
      guideShares.map(e => e.share_method).join(',') === 'copy_link,email,print_pdf'
      && guideShares.every(e => e.share_scope === 'category' && e.resource_category === 'Food' && e.listing_count === 1 && e.guide_language === 'es'),
      JSON.stringify(guideShares));

    // The allowlist refuses new events and drops unnamed parameters.
    const allowlist = await page.evaluate(() => {
      const refused = window.guideTrack('made_up_event', { search_term: 'secret words' });
      window.guideTrack('language_select', { typed_text: 'secret words', search_term: 'secret' });
      const events = (window.dataLayer || []).map(e => Array.from(e)).filter(e => e[0] === 'event');
      return {
        refused,
        madeUp: events.filter(e => e[1] === 'made_up_event').length,
        last: events.filter(e => e[1] === 'language_select').pop()[2],
      };
    });
    check('the track helper refuses events and parameters outside the schema',
      allowlist.refused === false && allowlist.madeUp === 0
      && !('typed_text' in allowlist.last) && !('search_term' in allowlist.last), JSON.stringify(allowlist));
    check('no errors (policy analytics)', problems.length === 0, problems.join(' | '));
    await context.close();

    // More than one page of listings: Show more finally renders in a test.
    const manyCsv = ['name,category,description,address,phone,website,hours',
      ...Array.from({ length: 30 }, (_, i) => `Example Resource ${String(i + 1).padStart(2, '0')},Food,Free groceries.,1 Example St Santa Monica CA 90401,(310) 555-01${String(i).padStart(2, '0')},https://example.org/r${i + 1},Mon 9am-12pm`),
    ].join('\n');
    const many = await openWithCsv(manyCsv);
    check('24 listings render before Show more', (await many.page.locator('.card').count()) === 24);
    await many.page.locator('.card').first().scrollIntoViewIfNeeded();
    await many.page.waitForFunction(() => (window.dataLayer || []).map(e => Array.from(e))
      .some(e => e[1] === 'resource_impression'), null, { timeout: 6000 });
    await many.page.click('[data-action="show-more"]');
    check('Show more reveals the rest', (await many.page.locator('.card').count()) === 30);
    const expanded = await eventsOn(many.page, 'results_expand');
    check('results_expand carries the category and full total',
      expanded.length === 1 && expanded[0].active_category === 'All' && expanded[0].result_count === 30, JSON.stringify(expanded));
    check('listings past the first page sit in the 25_plus bucket',
      (await many.page.locator('.card').last().getAttribute('data-track-position')) === '25_plus');
    const firstKey = await many.page.locator('.card').first().getAttribute('data-track-key');
    await many.page.locator('.card').first().scrollIntoViewIfNeeded();
    await many.page.waitForTimeout(1400);
    const manyImpressions = await eventsOn(many.page, 'resource_impression');
    check('Show more keeps the view, so a seen card is not counted again',
      manyImpressions.filter(e => e.resource_key === firstKey).length === 1, JSON.stringify(manyImpressions));
    await many.context.close();

    // An outage is an event, and it survives typing.
    const outage = await openWithCsv('', '', 500);
    const failedLoads = await eventsOn(outage.page, 'guide_load');
    check('a failed sheet load names its failure mode',
      failedLoads.length === 1 && failedLoads[0].load_status === 'failure' && failedLoads[0].error_type === 'http'
      && failedLoads[0].listing_count === 0 && failedLoads[0].view_type === 'load_error', JSON.stringify(failedLoads));
    await outage.page.fill('#search', 'food');
    await outage.page.waitForTimeout(200);
    check('the outage panel and Try again survive a keystroke',
      (await outage.page.locator('.empty.outage').count()) === 1
      && (await outage.page.locator('[data-action="retry-load"]').count()) === 1);
    check('typing during an outage invents no search', (await eventsOn(outage.page, 'resource_search')).length === 0);
    await outage.context.close();

    // Staff mode and page-location hygiene, UTMs kept.
    const staff = await openWithCsv(analyticsCsv, '?staff=1&utm_source=linkedin&utm_medium=social&utm_campaign=guide-launch');
    const staffConfig = await staff.page.evaluate(() => (window.dataLayer || []).map(e => Array.from(e)).find(e => e[0] === 'config')[2]);
    check('UTMs reach GA4 while the staff switch does not',
      /utm_source=linkedin/.test(staffConfig.page_location) && !/staff=/.test(staffConfig.page_location), staffConfig.page_location);
    check('?staff=1 marks every event internal', (await eventsOn(staff.page, 'guide_load'))[0].traffic_type === 'internal');
    await staff.page.goto(base);
    await staff.page.waitForSelector('.card, .empty');
    check('the staff flag sticks in this browser', (await eventsOn(staff.page, 'guide_load'))[0].traffic_type === 'internal');
    await staff.page.goto(base + '?staff=0');
    await staff.page.waitForSelector('.card, .empty');
    check('?staff=0 clears it', (await eventsOn(staff.page, 'guide_load'))[0].traffic_type === 'public');
    await staff.context.close();

    // Shared links: found, missing and unknown, by scope.
    const catLink = await openWithCsv(analyticsCsv, '?category=Food&utm_source=newsletter');
    const catOpen = await eventsOn(catLink.page, 'shared_link_open');
    const catLoad = await eventsOn(catLink.page, 'guide_load');
    const catConfig = await catLink.page.evaluate(() => (window.dataLayer || []).map(e => Array.from(e)).find(e => e[0] === 'config')[2]);
    check('a category link counts as found, in the shared_category view',
      catOpen.length === 1 && catOpen[0].link_scope === 'category' && catOpen[0].link_outcome === 'found'
      && catOpen[0].resource_category === 'Food' && catLoad[0].entry_type === 'shared_category'
      && catLoad[0].view_type === 'shared_category' && (await catLink.page.locator('.card').count()) === 1,
      JSON.stringify({ catOpen, catLoad }));
    check('the category stays out of the page location, the UTM stays in',
      !/category=/.test(catConfig.page_location) && /utm_source=newsletter/.test(catConfig.page_location), catConfig.page_location);
    await catLink.context.close();

    const bogus = await openWithCsv(analyticsCsv, '?category=NoSuchThing');
    const bogusOpen = await eventsOn(bogus.page, 'shared_link_open');
    check('an unknown category lands on the directory, not a phantom category',
      bogusOpen.length === 1 && bogusOpen[0].link_outcome === 'unknown_category'
      && !('resource_category' in bogusOpen[0]) && (await bogus.page.locator('.card').count()) === 5
      && (await bogus.page.locator('[data-share-menu="category"]').count()) === 0, JSON.stringify(bogusOpen));
    await bogus.context.close();

    const missing = await openWithCsv(analyticsCsv, '?share=moved-away-listing');
    const missingOpen = await eventsOn(missing.page, 'shared_link_open');
    check('a missing shared listing counts without sending its key',
      missingOpen.length === 1 && missingOpen[0].link_scope === 'resource' && missingOpen[0].link_outcome === 'missing'
      && !JSON.stringify(missingOpen).includes('moved-away'), JSON.stringify(missingOpen));
    await missing.context.close();

    const searchLink = await openWithCsv(analyticsCsv, '?q=groceries');
    check('a search link is its own entry type, with the words kept out of the location',
      (await eventsOn(searchLink.page, 'guide_load'))[0].entry_type === 'search_link'
      && !/q=|groceries/.test((await searchLink.page.evaluate(() => (window.dataLayer || []).map(e => Array.from(e)).find(e => e[0] === 'config')[2])).page_location));
    await searchLink.context.close();
  }

  await browser.close();
  server.close();
}

(async () => {
  staticChecks();
  await browserChecks();
  console.log(`\n${passes} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log(failures.map(label => `  - ${label}`).join('\n'));
    process.exit(1);
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
