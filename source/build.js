// Writes the finished pages into the main folder. Needs Node 18+, no packages to install.
// Run from the main folder:  node source/build.js
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawnSync } = require('child_process'), { pathToFileURL } = require('url');
const R = (...p) => path.join(__dirname, ...p);        // source/
const OUT = (...p) => path.join(__dirname, '..', ...p);  // the published site
const site = JSON.parse(fs.readFileSync(R('content/site.json'), 'utf8'));
const cats = Object.fromEntries(site.categories.map(c => [c.id, c]));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// ---------- 1. Read and check the products ----------
const errors = [], warnings = [];
const claimWords = /\b(cures?|curative|(?<!-)treats?|treatment of|prevents?|heals?|cancer|diabetes|depression|menstrual|menopaus\w*|arthritis|alzheimer\w*|100% safe|no side effects?)\b/i;
const products = fs.readdirSync(R('content/products'))
  .filter(f => f.endsWith('.json') && !f.startsWith('_'))
  .map(f => {
    let p;
    try { p = JSON.parse(fs.readFileSync(R('content/products', f), 'utf8')); }
    catch (e) { errors.push(`${f}: not valid JSON (${e.message})`); return null; }
    p.slug = f.slice(0, -5);
    if (!/^[a-z0-9-]+$/.test(p.slug)) errors.push(`${f}: use only small letters, numbers and dashes in the file name`);
    for (const k of ['name', 'category', 'summary']) if (!p[k]) errors.push(`${f}: "${k}" is missing`);
    if (p.category && !cats[p.category]) errors.push(`${f}: category "${p.category}" is not one of ${Object.keys(cats).join(', ')}`);
    if (p.image && !fs.existsSync(OUT('images', p.image))) errors.push(`${f}: photo images/${p.image} does not exist`);
    if (p.added && (!/^\d{4}-\d\d-\d\d$/.test(p.added) || isNaN(Date.parse(p.added)))) errors.push(`${f}: "added" must be a date like 2027-01-15`);
    p.description = [].concat(p.description || []); p.howToUse = p.howToUse || []; p.specs = p.specs || {};
    p.gallery = p.gallery || [];
    p.sections = p.sections || [];
    if (p.brochure && !p.brochure.image) p.brochure = null;
    if (p.brochure && !fs.existsSync(OUT('images', p.brochure.image))) errors.push(`${f}: pamphlet images/${p.brochure.image} does not exist`);
    for (const g of p.gallery) if (!fs.existsSync(OUT('images', g.image || '?'))) errors.push(`${f}: gallery photo images/${g.image} does not exist`);
    if (p.slide && !p.slide.image) p.slide = null;
    if (p.slide && !fs.existsSync(OUT('images', p.slide.image))) errors.push(`${f}: slide picture images/${p.slide.image} does not exist`);
    p.videoIds = (p.videos || []).map(v => {
      const m = String(v).match(/(?:shorts\/|watch\?v=|youtu\.be\/|embed\/)([\w-]{11})/);
      if (!m) errors.push(`${f}: "${v}" is not a YouTube video link`);
      return m && m[1];
    });
    const hit = [p.slide?.headline, p.slide?.text, p.summary, ...p.description, ...Object.values(p.specs), ...p.gallery.map(g => g.caption), ...p.sections.flatMap(x => [x.title, ...x.items])].join(' ').match(claimWords);
    if (hit) warnings.push(`${f}: contains "${hit[0]}". Check this health claim before publishing.`);
    return p;
  }).filter(Boolean);
warnings.forEach(w => console.warn('Warning  ' + w));
if (errors.length) { errors.forEach(e => console.error('Error    ' + e)); console.error('Nothing was built.'); process.exit(1); }
const catIndex = id => site.categories.findIndex(c => c.id === id);
products.sort((a, b) => catIndex(a.category) - catIndex(b.category) || (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));

// Cloudflare Pages serves about.html at /about, so public addresses drop the .html
const clean = f => f === 'index.html' ? '' : f.replace(/\.html$/, '');

// ---------- 2. Page pieces ----------
const picture = (p, up, eager) => p.image
  ? `<img src="${up}images/${encodeURIComponent(p.image)}" alt="${esc(p.name)}"${eager ? '' : ' loading="lazy"'}>`
  : `<span class="noimg">${esc(p.name)}</span>`;
// Hidden until site.js checks the date, so the label goes away by itself
const fresh = p => p.added ? `<span class="new" data-added="${p.added}" data-days="${site.newForDays || 60}" hidden>New</span>` : '';
const card = (p, up) => `<li class="card" data-cat="${p.category}" data-text="${esc([p.name, p.hindi, p.botanical, p.summary].join(' ').toLowerCase())}" style="--c:${cats[p.category].color}">
  <a href="${up}products/${p.slug}.html"><span class="pic">${picture(p, up)}${fresh(p)}</span>
  <span class="label"><strong>${esc(p.name)}</strong>${p.hindi ? `<span lang="hi">${esc(p.hindi)}</span>` : ''}${p.botanical ? `<i>${esc(p.botanical)}</i>` : ''}<span class="sum">${esc(p.summary)}</span></span></a></li>`;
const enquire = (about) => {
  const s = about ? `Enquiry: ${about}` : 'Enquiry', b = about ? `Hello, I would like to know more about ${about}.\n\nQuantity needed:\nCity:\n` : '';
  return `<p class="actions">${site.whatsapp ? `<a class="btn" href="https://wa.me/${site.whatsapp}?text=${encodeURIComponent(b || 'Hello')}">Ask on WhatsApp</a>` : ''}<a class="btn" href="mailto:${site.email}?subject=${encodeURIComponent(s)}&amp;body=${encodeURIComponent(b)}">Email an enquiry</a><a class="btn line" href="tel:${site.phoneLink}">Call ${esc(site.phone)}</a></p>`;
};
const page = ({ file, title, desc, body, active, image, data }) => {
  const up = '../'.repeat(file.split('/').length - 1);
  const home = file === 'index.html' ? '' : up + 'index.html';
  const nav = [['products', 'Products'], ['services', 'Services'], ['about', 'About'], ['contact', 'Contact']];
  const url = `${site.url}/${clean(file)}`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">${file === '404.html' ? `\n<script>document.write('<base href="' + (location.hostname.endsWith('.github.io') ? '/' + location.pathname.split('/')[1] + '/' : '/') + '">')</script>` : ''}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${url}"><meta property="og:image" content="${site.url}/images/${encodeURIComponent(image || 'emblem.png')}">
<link rel="icon" href="${up}images/emblem.png">
<link rel="stylesheet" href="${up}style.css">${data ? `\n<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
  <a class="logo" href="${up}index.html"><img src="${up}images/logo.png" alt="VASP Healthcare, home" width="112"></a>
  <button class="menu" aria-expanded="false" aria-controls="nav">Menu</button>
  <nav id="nav">${nav.map(([id, t]) => `<a href="${home}#${id}"${id === active ? ' aria-current="true"' : ''}>${t}</a>`).join('')}<a class="tel" href="tel:${site.phoneLink}">${esc(site.phone)}</a></nav>
</div></header>
<main id="main">
${body(up)}
</main>
<footer><div class="wrap foot">
  <div><strong>${esc(site.company)}</strong><p>${esc(site.address)}</p><p><a href="tel:${site.phoneLink}">${esc(site.phone)}</a><br><a href="mailto:${site.email}">${esc(site.email)}</a></p></div>
  <div><strong>Products</strong><ul>${site.categories.map(c => `<li><a href="${up}products.html#${c.id}">${esc(c.name)}</a></li>`).join('')}${pdfSize ? `<li>${catalogue(up, '')}</li>` : ''}${(site.questions || []).length ? `<li><a href="${home}#questions">Common questions</a></li>` : ''}</ul></div>
  <div><strong>Also from VASP</strong><ul>${site.otherServices.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>
  <p class="small">© ${new Date().getFullYear()} ${esc(site.company)}</p>
</div></footer>
<script src="${up}site.js"></script>
</body>
</html>
`;
  fs.mkdirSync(path.dirname(OUT(file)), { recursive: true });
  fs.writeFileSync(OUT(file), html);
};

// ---------- 3. PDF catalogue ----------
// Uses the Chrome or Edge already on this computer. Made again only when a product or photo changes.
const PDF = 'vasp-catalogue.pdf';
const makeCatalogue = () => {
  const img = f => pathToFileURL(OUT('images', f)).href;
  const item = p => `<article style="--c:${cats[p.category].color}"><div class="ph">${p.image ? `<img src="${img(p.image)}">` : `<b>${esc(p.name)}</b>`}</div><div><h3>${esc(p.name)}</h3>${p.hindi || p.botanical ? `<p class="n">${esc(p.hindi)} <i>${esc(p.botanical)}</i></p>` : ''}<p>${esc(p.summary)}</p>${Object.keys(p.specs).length ? `<table>${Object.entries(p.specs).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}${p.caution ? `<p class="ca">${esc(p.caution)}</p>` : ''}</div></article>`;
  const html = `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>${esc(site.company)} product catalogue</title><style>
@font-face{font-family:Anek;src:url(${pathToFileURL(OUT('fonts/anek-latin.woff2')).href});font-weight:100 800;font-stretch:75% 125%}
@font-face{font-family:AnekDeva;src:url(${pathToFileURL(OUT('fonts/anek-devanagari.woff2')).href});unicode-range:U+0900-097F,U+200C-200D,U+25CC}
@page{size:A4;margin:14mm 15mm}@page full{margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font:400 11pt/1.42 Anek,AnekDeva,sans-serif;color:#14261D}h1,h2,h3,p{margin:0}
.cover,.back{page:full;height:297mm;position:relative;overflow:hidden}
.cover{background:#A9D7D6 url(${img(w.image)}) 0 100%/auto 175mm no-repeat;break-after:page}.cover:before{content:"";position:absolute;inset:0;background:linear-gradient(#a9d7d6 44%,#a9d7d600 66%)}
.cover div{position:relative;padding:22mm 20mm}.cover img{width:46mm;margin-bottom:9mm;display:block}.cover h1{font-size:42pt;line-height:1;font-weight:700;font-stretch:88%}.cover p{font-size:16pt;margin-top:4mm}
h2{background:var(--c);color:#fff;font-size:18pt;line-height:1.2;font-weight:620;font-stretch:88%;padding:2.5mm 5mm;break-after:avoid;margin:0 0 5mm}section{margin-bottom:6mm}
article{display:grid;grid-template-columns:56mm 1fr;gap:7mm;break-inside:avoid;padding-bottom:3.8mm;margin-bottom:3.8mm;border-bottom:.3mm solid #C9DACF}
.ph{height:41mm;border:.3mm solid #C9DACF;background:#fff}.ph img{width:100%;height:100%;object-fit:contain;display:block}.ph b{display:flex;align-items:end;height:100%;background:var(--c);color:#fff;font-size:16pt;line-height:1.05;padding:4mm}
h3{font-size:16pt;line-height:1.15;font-weight:650;font-stretch:88%}.n{color:var(--c);font-size:12pt}.n i{color:#4A5C52;margin-left:1.5mm}
table{border-collapse:collapse;width:100%;margin-top:2mm;font-size:10.5pt}th,td{text-align:left;vertical-align:top;border-top:.2mm solid #C9DACF;padding:1mm 3mm 1mm 0}th{font-weight:400;color:#4A5C52;width:36%}td{font-weight:600}
.ca{background:#EAF4ED;padding:2mm 3mm;margin-top:2.5mm;font-size:10pt}
.back{background:#0B5D3B;color:#fff;break-before:page;padding:30mm 20mm}.back h1{font-size:34pt;font-weight:680;font-stretch:88%;line-height:1.05;margin-bottom:12mm}.back p{font-size:15pt;margin-bottom:6mm}.back .s{position:absolute;bottom:20mm;left:20mm;right:20mm;font-size:10.5pt;margin:0}
</style><div class="cover"><div><img src="${img('emblem.png')}"><h1>Product catalogue</h1><p><b>${esc(site.company)}</b><br>${esc(w.tagline)}</p></div></div>
${site.categories.filter(c => products.some(p => p.category === c.id)).map(c => { const l = products.filter(p => p.category === c.id); return `<section style="--c:${c.color}"><div style="break-inside:avoid"><h2>${esc(c.name)}</h2>${item(l[0])}</div>${l.slice(1).map(item).join('')}</section>`; }).join('')}
<div class="back"><h1>To order, tell us the product, the quantity and your city</h1><p><b>Phone</b><br>${esc(site.phone)}</p>${site.whatsapp ? `<p><b>WhatsApp</b><br>+${esc(site.whatsapp)}</p>` : ''}<p><b>Email</b><br>${esc(site.email)}</p><p><b>Address</b><br>${esc(site.address)}</p><p><b>Website</b><br>${esc(site.url.replace(/^https?:\/\//, ''))}</p><p class="s">Details can change, so please confirm before you order. This catalogue does not replace medical advice.</p></div></html>`;

  const used = ['emblem.png', w.image, ...products.map(p => p.image)].filter(Boolean);
  const hash = crypto.createHash('sha1').update(html.replaceAll(pathToFileURL(OUT()).href, ''));
  used.forEach(f => hash.update(fs.readFileSync(OUT('images', f))));
  const now = hash.digest('hex'), note = R('catalogue-version.txt');
  if (fs.existsSync(OUT(PDF)) && fs.existsSync(note) && fs.readFileSync(note, 'utf8').trim() === now) return;

  const env = process.env, browser = [env.CHROME_PATH,
    ...[env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap(d => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'].find(f => f && fs.existsSync(f));
  const old = fs.existsSync(OUT(PDF)) ? 'The old catalogue was kept.' : 'The site has no catalogue link until it is made.';
  if (!browser) return console.warn(`Warning  the PDF catalogue was not updated: Chrome or Edge was not found. ${old}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vasp-')), src = path.join(tmp, 'catalogue.html'), out = path.join(tmp, PDF);
  fs.writeFileSync(src, html);
  spawnSync(browser, ['--headless', '--disable-gpu', '--no-first-run', '--no-pdf-header-footer', `--user-data-dir=${path.join(tmp, 'profile')}`, '--virtual-time-budget=5000', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--print-to-pdf=${out}`, pathToFileURL(src).href], { timeout: 60000, stdio: 'ignore' });
  if (fs.existsSync(out) && fs.statSync(out).size > 10000) {
    try { fs.copyFileSync(out, OUT(PDF)); fs.writeFileSync(note, now + '\n'); console.log('Updated the PDF catalogue'); }
    catch { console.warn(`Warning  the PDF catalogue could not be saved. Close ${PDF} if it is open, then build again.`); }
  } else console.warn(`Warning  the PDF catalogue could not be made. ${old}`);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
};
const w = site.welcome;
makeCatalogue();
const pdfSize = fs.existsSync(OUT(PDF)) ? fs.statSync(OUT(PDF)).size : 0;
const catalogue = (up, cls = 'btn line') => pdfSize ? `<a class="${cls}" href="${up}${PDF}" download>Download catalogue (PDF, ${pdfSize < 1e6 ? Math.round(pdfSize / 1e3) + ' KB' : (pdfSize / 1e6).toFixed(1) + ' MB'})</a>` : '';

// ---------- 4. Write the site ----------
// Clear old product pages, so a removed product disappears
fs.mkdirSync(OUT('products'), { recursive: true });
for (const f of fs.readdirSync(OUT('products'))) if (f.endsWith('.html')) fs.unlinkSync(OUT('products', f));

const licences = `<dl class="lic">${site.licences.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
const slides = products.filter(p => p.slide).sort((a, b) => (a.slide.order ?? 99) - (b.slide.order ?? 99));
const show = `<section class="show" aria-label="Featured products" style="--bg:#A9D7D6">
<div class="slide welcome on" data-color="#A9D7D6" style="background-image:url(images/${w.image})"><div class="say"><img src="images/emblem.png" alt="" width="230"><h1>${esc(w.headline)}</h1><p class="tag">${esc(w.tagline)}</p><p>${esc(w.text)}</p><p class="actions"><a class="btn" href="products.html">See all products</a><a class="btn line" href="#contact">Contact us</a></p></div></div>
${slides.map(p => `<div class="slide" data-color="${esc(p.slide.color || '#F5B81F')}"><div class="say"><h2>${p.hindi ? `<span lang="hi">${esc(p.hindi)}</span>` : ''}${esc(p.slide.headline || p.name).replace(/\S+-\S+/g, '<b>$&</b>')}</h2><p>${esc(p.slide.text || p.summary)}</p><p class="actions"><a class="btn" href="products/${p.slug}.html">See ${esc(p.name)}</a></p></div><a class="art" href="products/${p.slug}.html" tabindex="-1" aria-hidden="true"><img src="images/${encodeURIComponent(p.slide.image)}" alt=""></a></div>`).join('\n')}
<div class="ctrl">${[w.headline, ...slides.map(p => p.name)].map((n, i) => `<button class="dot${i ? '' : ' on'}" aria-label="Show ${esc(n)}"><i></i></button>`).join('')}</div>
</section>`;
const herbs = products.filter(p => p.category === 'raw-herbs' && p.hindi);
const run = hide => herbs.map(p => `<a href="products/${p.slug}.html" lang="hi"${hide ? ' tabindex="-1" aria-hidden="true"' : ''}>${esc(p.hindi)}</a>`).join('');
const ticker = herbs.length ? `<div class="ticker"><div>${run(false)}${run(true).repeat(7)}</div></div>` : '';

page({ file: 'index.html', active: '', title: 'VASP Healthcare, Neemuch: herbs, Ayurvedic medicines and dressings', desc: 'VASP Healthcare Limited makes Ayurvedic formulations and sterile dressings and supplies raw herbs, powders and extracts from Neemuch, Madhya Pradesh.',
  data: { '@context': 'https://schema.org', '@type': 'Organization', name: site.company, url: site.url, telephone: site.phoneLink, email: site.email, logo: site.url + '/images/logo.png', address: site.address },
  body: up => `${show}
${ticker}
<section class="wrap sec" id="products"><div class="head"><h2>Products</h2><a href="products.html">See all products</a></div>
<ul class="grid">${products.filter(p => p.featured).slice(0, 6).map(p => card(p, up)).join('')}</ul><p class="actions more">${catalogue(up)}</p></section>
<section class="tint" id="services"><div class="wrap sec"><h2>What we do for other businesses</h2>
<ul class="serv">${site.services.map(([t, d]) => `<li><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`).join('')}</ul></div></section>
<section class="wrap sec" id="about"><div class="two"><div><h2>About VASP</h2><p class="lead">We are a group of doctors, engineers and chemists in Neemuch, with 25 years of experience.</p><p>We supply raw herbs, make Ayurvedic medicines and dressings, and test materials in our own quality control laboratory.</p></div>
<div><h3>Directors</h3><ul class="people">${site.directors.map(([n, r]) => `<li><strong>${esc(n)}</strong><br>${esc(r)}</li>`).join('')}</ul></div></div>
<h3 class="gap">Licences and registrations</h3>${licences}</section>
${(site.questions || []).length ? `<section class="tint" id="questions"><div class="wrap sec two"><div><h2>Common questions</h2><p>If yours is not here, <a href="#contact">contact us</a>.</p></div><div class="faq">${site.questions.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></div></section>` : ''}
<section id="contact"><div class="wrap sec two"><div><h2>Contact us</h2><p class="lead">Tell us the product, the quantity and your city, and we can answer faster.</p>${enquire('')}</div>
<dl class="lic one"><div><dt>Address</dt><dd>${esc(site.address)}<br><a href="${esc(site.map)}">Open in Google Maps</a></dd></div><div><dt>Phone</dt><dd><a href="tel:${site.phoneLink}">${esc(site.phone)}</a></dd></div><div><dt>Email</dt><dd><a href="mailto:${site.email}">${esc(site.email)}</a></dd></div></dl></div></section>` });

page({ file: 'products.html', active: 'products', title: 'Products | VASP Healthcare', desc: `Ayurvedic formulations, raw herbs, powders, extracts and surgical dressings from VASP Healthcare, Neemuch.`,
  body: up => `<section class="wrap sec"><div class="head"><h1>Products</h1>${catalogue(up)}</div>
<div class="tools"><label>Search<input type="search" id="q" placeholder="Name in English or Hindi" autocomplete="off"></label>
<div class="filters" role="group" aria-label="Show category"><button data-f="" aria-pressed="true">All</button>${site.categories.map(c => `<button data-f="${c.id}" aria-pressed="false">${esc(c.name)}</button>`).join('')}</div></div>
<p id="none" role="status" hidden>No product matches that. Try a shorter word, or <a href="index.html#contact">ask us</a> if you need something not listed.</p>
<ul class="grid" id="list">${products.map(p => card(p, up)).join('')}</ul></section>` });

for (const p of products) {
  const more = products.filter(x => x !== p && x.category === p.category).slice(0, 3);
  page({ file: `products/${p.slug}.html`, active: 'products', title: `${p.name} | VASP Healthcare`, desc: p.summary, image: p.image,
    data: { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Products', 'products'], [p.name, `products/${p.slug}`]].map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${site.url}/${u}` })) },
    body: up => `<article class="wrap sec" style="--c:${cats[p.category].color}">
<p class="back"><a href="${up}products.html">All products</a> / <a href="${up}products.html#${p.category}">${esc(cats[p.category].name)}</a></p>
<div class="prod"><div class="pic">${picture(p, up, true)}${fresh(p)}</div>
<div><h1>${esc(p.name)}</h1>${p.hindi ? `<p class="hi" lang="hi">${esc(p.hindi)}</p>` : ''}${p.botanical ? `<p><i>${esc(p.botanical)}</i></p>` : ''}
${p.description.map(d => `<p>${esc(d)}</p>`).join('')}
${Object.keys(p.specs).length ? `<table>${Object.entries(p.specs).map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}
${p.howToUse.length ? `<h2>How to use</h2><ol>${p.howToUse.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
${p.caution ? `<p class="caution">${esc(p.caution)}</p>` : ''}
${enquire(p.name)}</div></div>
${p.sections.length ? `<div class="details">${p.sections.map(x => `<section><h2>${esc(x.title)}</h2><ul>${x.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>`).join('')}</div>` : ''}
${p.brochure ? `<h2 class="gap">Pamphlet</h2><a class="brochure" href="${up}images/${encodeURIComponent(p.brochure.image)}" target="_blank" rel="noopener"><img src="${up}images/${encodeURIComponent(p.brochure.image)}" alt="${esc(p.brochure.caption || p.name + ' pamphlet')}" loading="lazy"><span>Open full size</span></a>` : ''}
${p.videoIds.length ? `<h2 class="gap">Videos</h2><ul class="videos">${p.videoIds.map((id, i) => `<li><a href="https://www.youtube.com/shorts/${id}" data-yt="${id}" aria-label="Play video ${i + 1} about ${esc(p.name)}" style="background-image:url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)${p.image ? `,url(${up}images/${encodeURIComponent(p.image)})` : ''}"><span>Play video</span></a></li>`).join('')}</ul>` : ''}
${p.gallery.length ? `<h2 class="gap">Photos</h2><ul class="gallery">${p.gallery.map(g => `<li><figure><img src="${up}images/${encodeURIComponent(g.image)}" alt="${esc(g.caption)}" loading="lazy"><figcaption>${esc(g.caption)}</figcaption></figure></li>`).join('')}</ul>` : ''}
</article>
${more.length ? `<section class="tint"><div class="wrap sec"><h2>More ${esc(cats[p.category].name.toLowerCase().replace('ayurvedic', 'Ayurvedic'))}</h2><ul class="grid">${more.map(x => card(x, up)).join('')}</ul></div></section>` : ''}` });
}

page({ file: '404.html', active: '', title: 'Page not found | VASP Healthcare', desc: 'This page does not exist.',
  body: up => `<section class="wrap sec"><h1>This page does not exist</h1><p class="lead">The product may have been renamed or removed.</p><p class="actions"><a class="btn" href="${up}products.html">See all products</a></p></section>` });

const files = ['index.html', 'products.html', ...products.map(p => `products/${p.slug}.html`)];
fs.writeFileSync(OUT('sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${files.map(f => `<url><loc>${site.url}/${clean(f)}</loc></url>`).join('')}</urlset>\n`);
fs.writeFileSync(OUT('robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`);
// Cloudflare: send links to the old pages to the new ones, and set basic security headers
fs.writeFileSync(OUT('_redirects'), products.filter(p => p.oldUrl).flatMap(p => [p.oldUrl, clean(p.oldUrl)].map(o => `/${o} /products/${p.slug} 301\n`)).join('')
  + ['about', 'contact'].map(x => `/${x}.html /#${x} 301\n/${x} /#${x} 301\n`).join(''));
fs.writeFileSync(OUT('_headers'), '/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: strict-origin-when-cross-origin\n');
console.log(`Built ${products.length} products`);
