// Turns the data of /api/state into HTML, one piece per section. No page access here, so the tests can call it.
import { STRINGS } from './strings.mjs';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Text from the studio's files. It may be in the other language, so it finds its own direction. */
const own = (text) => `<bdi>${esc(text)}</bdi>`;
const num = (text) => `<span class="num" dir="ltr">${esc(text)}</span>`;
const pad = (n) => String(n).padStart(2, '0');

export const full = (n) => Math.round(n).toLocaleString('en-US');
export function short(n) {
  if (n < 1000) return String(n);
  const [value, unit] = n < 999_950 ? [n / 1000, 'K'] : [n / 1e6, 'M'];
  return `${value.toFixed(1).replace(/\.0$/, '')}${unit}`;
}
export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return s < 3600 ? `${Math.floor(s / 60)}:${pad(s % 60)}` : `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
function moment(at, now) {
  const date = new Date(at);
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
  return date.toDateString() === new Date(now).toDateString() ? time : `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${time}`;
}

const model = (name) => (name ? name[0].toUpperCase() + name.slice(1) : '—');
const aspect = (name) => name.replace('x', ':');
const bar = (percent, tone, label = '') => `<div class="bar ${tone}"${label && ` role="progressbar" aria-label="${esc(label)}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"`}><div style="width:${percent}%"></div></div>`;

function kpis({ kpis: k, credits: c }, t) {
  const card = (label, value, sub, extra = '') => `<div class="card kpi"><div class="mute">${label}</div><div class="big">${value}</div>${extra}<div class="mute">${sub}</div></div>`;
  const known = c.status === 'ok' && c.remaining !== null;
  const needsKey = ['missing', 'refused'].includes(c.status);
  return [
    card(t.k_active, `<span class="num" dir="ltr">${k.active}${k.open ? `<small> / ${k.open}</small>` : ''}</span>`, k.open ? t.k_active_sub(k.open) : t.k_active_none),
    card(t.k_eta, k.eta_seconds ? num(`~${clock(k.eta_seconds)}`) : '—', k.eta_seconds ? t.k_eta_sub[k.eta_from] : t.k_eta_none),
    card(t.k_tokens, num(short(k.tokens_today)), k.tokens_video === null ? t.k_tokens_none : t.k_tokens_sub(num(short(k.tokens_video)))),
    card(t.k_credits, known ? num(full(c.remaining)) : '—',
      known ? t.k_credits_sub(num(full(c.limit))) : esc(t.credits[c.status] ?? t.credits.unknown) + (needsKey ? ` <button type="button" class="link" data-do="key">${c.status === 'refused' ? t.key_replace : t.key_add}</button>` : ''),
      known && c.limit ? bar(Math.round((c.remaining / c.limit) * 100), 'teal') : ''),
    card(t.k_qa, k.first_pass.percent === null ? '—' : num(`${k.first_pass.percent}%`), k.first_pass.videos ? t.k_qa_sub(k.first_pass.videos) : t.k_qa_none),
  ].join('');
}

function accounts({ claude, credits: c, update }, t) {
  const tone = (status) => (['ready', 'app', 'ok', 'hidden'].includes(status) ? 'good' : status === 'unknown' ? '' : 'bad');
  const row = (name, status, text, button = '') => `<div class="account ${tone(status)}"><i></i><b dir="ltr">${name}</b><span class="mute">${text}</span>${button}</div>`;
  const news = update ? (update.news?.[t.code] ?? []).slice(0, 4) : [];
  return `${update ? `<div class="note blue"><b>${t.update_out(num(update.latest), num(update.current))}</b>${news.length ? `<ul>${news.map((line) => `<li>${own(line)}</li>`).join('')}</ul>` : ''}<p>${t.update_how} <code dir="ltr">/update</code></p></div>` : ''}
<div class="card accounts">${row('Claude', claude, t.claude[claude] ?? t.claude.unknown, claude === 'signed_out' ? `<button type="button" class="link" data-do="claude">${t.claude_sign_in}</button>` : claude === 'missing' ? `<a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">${t.claude_get}</a>` : '')}
${row('ElevenLabs', c.status, t.account_key[c.status] ?? t.credits[c.status] ?? t.credits.unknown, ['missing', 'refused'].includes(c.status) ? `<button type="button" class="link" data-do="key">${c.status === 'refused' ? t.key_replace : t.key_add}</button>` : '')}</div>`;
}

const COMMAND = { waiting_approval: (stage) => `/approve ${stage}`, waiting_hook: () => '/approve hook hook-a' };

function current({ video: v }, t) {
  if (!v) return `<div class="empty"><h2>${t.empty_title}</h2><p>${t.empty_text} <code dir="ltr">/new-video</code></p></div>`;
  const isDone = v.status === 'done';
  const tags = [own(t.preset[v.preset] ?? v.preset), v.languages.map((lang) => t.lang[lang]).join(' + '), `<span dir="ltr">${v.aspects.map(aspect).join(' · ')}</span>`, t.seconds(v.duration_seconds), t.lane[v.lane]];
  const command = COMMAND[v.status]?.(v.stage);
  return `
<div class="row top">
  <div><div class="mute">${isDone ? t.latest : t.now}</div><h2 class="title">${own(v.title)}</h2><div class="tags">${tags.map((tag) => `<span>${tag}</span>`).join('')}</div></div>
  <div class="progress"><div class="row mute"><span>${t.progress}</span><b>${num(`${v.progress}%`)}</b></div>${bar(v.progress, 'blue tall', t.progress)}
  <div class="mute">${isDone ? t.finished : t.stage_of(v.stage_number, v.stage_count)}${v.fix_round && !isDone ? ` · ${t.fix_round(v.fix_round, v.max_fix_rounds)}` : ''}</div></div>
</div>
${t.waits[v.status] ? `<p class="note amber">${t.waits[v.status](t.stage[v.stage])}${command ? ` <code dir="ltr">${command}</code>` : ''}</p>` : ''}
<div><h3>${t.pipeline}</h3><ol class="stages">${v.stages.map((s, i) => `<li class="${s.status}"${s.status !== 'done' && s.status !== 'waiting' ? ' aria-current="step"' : ''}><i></i><div class="mute">${num(pad(i + 1))} ${t.stage_status[s.status]}</div><b>${t.stage[s.id]}</b></li>`).join('')}</ol></div>
<div><h3>${t.outputs}</h3><div class="outputs">${v.outputs.map((o) => {
    const name = `${t.lang[o.lang]} <span dir="ltr">${aspect(o.aspect)}</span>`;
    const inside = `<i class="shape s${o.aspect}"></i><span><b>${name}</b><small>${o.url ? `${t.watch} · ${num(`${(o.bytes / 1e6).toFixed(1)} MB`)}` : t.not_rendered}</small></span>`;
    return o.url ? `<button type="button" class="output ready" data-do="video" data-url="${esc(o.url)}">${inside}</button>` : `<div class="output">${inside}</div>`;
  }).join('')}</div></div>`;
}

function agents({ agents: list }, t) {
  const count = (...statuses) => list.filter((a) => statuses.includes(a.status)).length;
  const task = (a) => (a.task ? own(a.task) : a.type === 'director' ? t.task.director[a.status] : t.task[a.type] ?? '');
  return `<div class="row"><h2>${t.agents}</h2><span class="mute">${t.agents_sub(count('running'), count('done'), count('waiting'))}</span></div>
<div class="agents">${list.map((a) => `<article class="card agent ${a.status}">
<div class="row"><h3>${esc(t.agent[a.type] ?? a.type)}${a.running > 1 ? ` ${num(`×${a.running}`)}` : ''}</h3><span class="chip ${a.model ?? ''}">${model(a.model)}</span></div>
<div class="status"><i></i>${t.agent_status[a.status]}</div>
<p>${task(a)}</p>${a.status === 'running' ? '<div class="busy" aria-hidden="true"><div></div></div>' : ''}
<div class="row foot"><span>${t.time} ${a.since ? `<span class="num" dir="ltr" data-since="${esc(a.since)}"></span>` : num(a.seconds === null ? '—' : clock(a.seconds))}</span><span>${a.status === 'running' && !a.tokens ? t.counted_later : `${num(short(a.tokens))} ${t.tokens}`}</span></div>
</article>`).join('')}</div>`;
}

const sceneName = (id, t) => (/^s\d+$/.test(id ?? '') ? `${t.scene} ${Number(id.slice(1))}` : id ? esc(id) : null);

function frames({ video: v }, t, lang) {
  const r = v?.review;
  const head = (sub) => `<div class="row"><h2>${t.frames}</h2><span class="mute">${sub}</span></div>`;
  const note = r?.verdict && (r.note?.[lang] || r.issues.length)
    ? `<div class="note ${r.verdict === 'fail' ? 'red' : 'green'}">${r.note?.[lang] ? `<p>${own(r.note[lang])}</p>` : `<ul>${r.issues.map((i) => `<li>${sceneName(i.scene, t) ?? ''}: ${own(i.issue)}</li>`).join('')}</ul>`}</div>` : '';
  if (!r?.frames.length) return `${head('')}<p class="mute">${t.frames_none}</p>${note}`;
  const [language, size] = r.variant.split('_');
  return `${head(`${t.agent['qa-reviewer']} · ${t.lang[language] ?? ''} <span dir="ltr">${aspect(size ?? '')}</span> · ${t.frames_sub(r.frames.length)}`)}
<div class="frames f${size}">${r.frames.map((f) => {
    const name = sceneName(f.scene, t) ?? `${t.frame} ${f.number}`;
    const time = `<span class="at num" dir="ltr">${pad(Math.floor(f.time / 60))}:${pad(Math.floor(f.time % 60))}</span>`;
    const picture = f.url ? `<button type="button" class="thumb" data-do="picture" data-url="${esc(f.url)}" aria-label="${name}"><img src="${esc(f.url)}" alt="" loading="lazy">${time}</button>` : `<div class="thumb blank"><i></i><i></i><i></i>${time}</div>`;
    return `<figure class="${f.verdict}">${picture}<figcaption><span>${name}</span><b>${t.verdict[f.verdict]}</b></figcaption></figure>`;
  }).join('')}</div>${note}`;
}

function log({ log: items, now }, t) {
  const line = (e) => {
    const text = t.event[e.code]?.({ agent: esc(t.agent[e.agent] ?? e.agent), stage: t.stage[e.stage], pick: esc(e.pick), credits: num(full(e.credits ?? 0)) }) ?? esc(e.code);
    const detail = e.note ?? e.task;
    return `<li class="${e.kind}"><i></i><div><div>${text}${detail ? ` <span class="mute">${own(detail)}</span>` : ''}</div><div class="mute small">${num(moment(e.at, now))}${e.slug ? ` · ${own(e.slug)}` : ''}</div></div></li>`;
  };
  return `<h2>${t.log}</h2>${items.length ? `<ol class="log">${items.map(line).join('')}</ol>` : `<p class="mute">${t.log_none}</p>`}`;
}

function tokens({ tokens: data }, t) {
  const row = (r) => `<tr><th scope="row">${esc(t.agent[r.type] ?? r.type)}</th><td class="${r.model ?? ''}">${model(r.model)}</td><td class="end">${num(short(r.tokens))}</td><td><div class="share">${bar(r.percent, r.model ?? '')}${num(`${r.percent}%`)}</div></td></tr>`;
  return `<h2>${t.table}</h2><div class="mute">${t.table_sub[data.scope]}</div>
<div class="scroll"><table><thead><tr><th scope="col">${t.c_agent}</th><th scope="col">${t.c_model}</th><th scope="col" class="end">${t.c_tokens}</th><th scope="col">${t.c_share}</th></tr></thead>
<tbody>${data.rows.map(row).join('')}</tbody>
<tfoot><tr><th scope="row">${t.total}</th><td></td><td class="end">${num(short(data.total))}</td><td class="mute">${data.usual_total ? t.usual_total(num(short(data.usual_total))) : ''}</td></tr></tfoot></table></div>`;
}

function queue({ queue: list }, t) {
  const place = (q) => (q.status === 'done' ? own(t.preset[q.preset] ?? q.preset) : q.status === 'waiting' ? t.lane[q.lane] : `${t.stage_of(q.stage_number, 10)} · ${t.stage[q.stage]}`);
  return `<h2>${t.queue}</h2>${list.length ? `<ul class="queue">${list.map((q) => `<li class="${q.status}"><b>${own(q.title)}</b><div class="row"><span class="mute">${place(q)}</span><span class="state">${t.queue_status[q.status]}</span></div></li>`).join('')}</ul>` : `<p class="mute">${t.queue_none}</p>`}
<p class="mute hint">${t.queue_hint}</p>`;
}

/** @returns {Record<string, string>} HTML by the id of the section in index.html */
export function render(state, lang) {
  const t = STRINGS[lang];
  return { accounts: accounts(state, t), kpis: kpis(state, t), current: current(state, t), agents: agents(state, t), frames: frames(state, t, lang), log: log(state, t), tokens: tokens(state, t), queue: queue(state, t) };
}
