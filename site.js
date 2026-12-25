// Keep the GitHub test copy out of Google
if (location.hostname.endsWith('.github.io')) document.head.append(Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' }));

const menu = document.querySelector('.menu');
menu.addEventListener('click', () => menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true'));

// Close the phone menu after choosing a section, and mark the section on screen
const links = [...document.querySelectorAll('#nav a[href^="#"]')];
links.forEach(a => a.addEventListener('click', () => menu.setAttribute('aria-expanded', 'false')));
if (links.length) {
  const mark = () => {
    const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const now = end ? links.at(-1) : links.findLast(a => document.querySelector(a.hash).getBoundingClientRect().top <= innerHeight * .35);
    links.forEach(a => a === now ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  };
  addEventListener('scroll', mark, { passive: true });
  mark();
}

const list = document.getElementById('list');
if (list) {
  const q = document.getElementById('q'), none = document.getElementById('none');
  const buttons = [...document.querySelectorAll('[data-f]')], cards = [...list.children];
  let cat = '';
  const show = () => {
    const words = q.value.trim().toLowerCase().split(/\s+/);
    let n = 0;
    for (const c of cards) {
      const ok = (!cat || c.dataset.cat === cat) && words.every(w => c.dataset.text.includes(w));
      c.hidden = !ok; n += ok;
    }
    none.hidden = n > 0;
    buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.f === cat));
  };
  const fromHash = () => { const h = location.hash.slice(1); cat = buttons.some(b => b.dataset.f === h) ? h : ''; show(); };
  buttons.forEach(b => b.addEventListener('click', () => { cat = b.dataset.f; history.replaceState(null, '', cat ? '#' + cat : location.pathname + location.search); show(); }));
  q.addEventListener('input', show);
  addEventListener('hashchange', fromHash);
  fromHash();
}

// Play YouTube videos on the page. YouTube loads only after a click.
// Opened as a local file, or without JavaScript, the link goes to YouTube instead.
if (location.protocol !== 'file:') document.querySelectorAll('[data-yt]').forEach(a => a.addEventListener('click', e => {
  e.preventDefault();
  const f = document.createElement('iframe');
  f.src = `https://www.youtube-nocookie.com/embed/${a.dataset.yt}?autoplay=1&rel=0&playsinline=1`;
  f.title = a.getAttribute('aria-label').replace('Play v', 'V');
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.allowFullscreen = true;
  a.replaceWith(f); f.focus();
}));

// Home page slides: move on every 6 seconds, and swipe on phones
const show = document.querySelector('.show');
if (show) {
  const slides = [...show.querySelectorAll('.slide')], dots = [...show.querySelectorAll('.dot')];
  const time = 6000, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let now = 0, timer, paused = still, startX = null;
  show.style.setProperty('--time', time + 'ms');
  const wait = () => { clearTimeout(timer); if (!paused && !document.hidden) timer = setTimeout(() => go(now + 1), time); };
  const go = n => {
    now = (n + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('on', i === now));
    dots.forEach((d, i) => { d.classList.toggle('on', i === now); d.toggleAttribute('aria-current', i === now); });
    show.style.setProperty('--bg', slides[now].dataset.color);
    wait();
  };
  dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
  // Hold the slide while someone is using the keyboard inside it
  const hold = v => { paused = v || still; show.classList.toggle('paused', v); if (v) clearTimeout(timer); else wait(); };
  show.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) hold(true); });
  show.addEventListener('focusout', e => { if (paused && !still && !show.contains(e.relatedTarget)) hold(false); });
  show.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
  show.addEventListener('touchend', e => { const d = e.changedTouches[0].clientX - startX; if (Math.abs(d) > 45) go(now + (d < 0 ? 1 : -1)); }, { passive: true });
  document.addEventListener('visibilitychange', () => document.hidden ? clearTimeout(timer) : go(now));
  go(0);
}

// Show the "New" label for a set number of days after the product was added
document.querySelectorAll('[data-added]').forEach(e => {
  const days = (Date.now() - new Date(e.dataset.added + 'T00:00:00')) / 864e5;
  e.hidden = !(days >= 0 && days < +e.dataset.days);
});
