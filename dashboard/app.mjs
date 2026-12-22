// The page: asks the server every second and changes only the sections that are different.
import { STRINGS } from './strings.mjs';
import { clock, render } from './view.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const store = { // some embedded browsers refuse storage
  get: () => { try { return localStorage.getItem('lang'); } catch { return null; } },
  set: (lang) => { try { localStorage.setItem('lang', lang); } catch { /* the choice lasts until the page closes */ } },
};

let lang = [params.get('lang'), store.get()].find((value) => value in STRINGS) ?? 'ar';
let state = null;
let link = 'connecting';
let ahead = 0; // the server's clock minus this one
const shown = {};

function put(id, html) {
  if (shown[id] === html) return;
  shown[id] = html;
  $(id).innerHTML = html;
}

function tick() {
  for (const item of document.querySelectorAll('[data-since]')) item.textContent = clock((Date.now() + ahead - Date.parse(item.dataset.since)) / 1000);
}

function draw() {
  const t = STRINGS[lang];
  Object.assign(document.documentElement, { lang, dir: t.dir });
  for (const item of document.querySelectorAll('[data-t]')) item.textContent = t[item.dataset.t];
  for (const item of document.querySelectorAll('[data-label]')) item.setAttribute('aria-label', t[item.dataset.label]);
  for (const button of document.querySelectorAll('[data-lang]')) button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  $('link').className = `pill ${link}`;
  $('link-text').textContent = t[link];
  $('demo').hidden = !state?.demo;
  if (!state) return;
  for (const [id, html] of Object.entries(render(state, lang))) put(id, html);
  const waits = state.queue.some((item) => item.status === 'approval');
  document.title = `${waits ? `● ${t.queue_status.approval} · ` : ''}Motion Studio`;
  tick();
}

async function poll() {
  try {
    const response = await fetch(`/api/state${params.has('demo') ? '?demo' : ''}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(response.status);
    state = await response.json();
    ahead = Date.parse(state.now) - Date.now();
    link = 'live';
  } catch {
    link = 'lost';
  }
  draw();
  setTimeout(poll, document.hidden ? 5000 : 1000);
}

// ---------- Windows on top ----------

function openViewer(kind, url) {
  const media = document.createElement(kind === 'video' ? 'video' : 'img');
  if (kind === 'video') Object.assign(media, { controls: true, autoplay: true });
  else media.alt = '';
  media.src = url;
  $('viewer-media').replaceChildren(media);
  $('viewer-link').href = url;
  $('viewer').showModal();
}

function openKey() {
  $('key-input').value = '';
  $('key-result').textContent = '';
  $('key-dialog').showModal();
}

async function saveKey() {
  const t = STRINGS[lang];
  const button = $('key-save');
  button.disabled = true;
  $('key-result').textContent = t.key_saving;
  let result = 'failed';
  try {
    const response = await fetch('/api/key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: $('key-input').value }) });
    const answer = await response.json();
    result = response.ok ? answer.status : answer.error;
  } catch { /* the server is gone */ }
  $('key-input').value = '';
  button.disabled = false;
  if (['ok', 'hidden'].includes(result)) $('key-dialog').close();
  else $('key-result').textContent = t.key_result[result] ?? t.key_result.failed;
}

/** Claude's sign-in happens in its own window. The board only opens it, and shows the new status by itself. */
async function signInClaude() {
  const t = STRINGS[lang];
  let opened = false;
  try {
    const response = await fetch('/api/claude', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    opened = response.ok ? (await response.json()).opened : response.status === 409;
  } catch { /* the server is gone */ }
  $('message-text').textContent = opened ? t.claude_opened : t.claude_by_hand;
  $('message-command').textContent = 'npm run connect -- claude';
  $('message-command').parentElement.hidden = opened;
  $('message').showModal();
}

document.addEventListener('click', ({ target }) => {
  const button = target.closest('button');
  if (button?.dataset.lang) {
    lang = button.dataset.lang;
    store.set(lang);
    draw();
  }
  if (button?.dataset.do === 'key') openKey();
  if (button?.dataset.do === 'claude') signInClaude();
  if (['video', 'picture'].includes(button?.dataset.do)) openViewer(button.dataset.do, button.dataset.url);
  if (button?.dataset.do === 'close' || target.matches('dialog')) target.closest('dialog').close();
});
$('viewer').addEventListener('close', () => { if (!$('viewer').open) $('viewer-media').replaceChildren(); }); // stops the sound
$('key-dialog').addEventListener('close', () => { $('key-input').value = ''; });
$('key-form').addEventListener('submit', (event) => {
  event.preventDefault();
  saveKey();
});

draw();
poll();
setInterval(tick, 1000);
