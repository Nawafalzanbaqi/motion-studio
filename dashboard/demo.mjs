// The example studio of the demo mode and the tests: the same story as in design/dashboard.html, written as real studio files.
import fs from 'node:fs';
import path from 'node:path';
import { STAGES } from '../tools/lib/video.mjs';

export const DEMO_NOW = Date.UTC(2026, 11, 22, 9, 46, 57);
export const DEMO_CREDITS = { status: 'ok', plan: 'creator', remaining: 18400, limit: 30000, resets_at: '2027-01-01T00:00:00.000Z', checked_at: '2026-12-22T09:45:00.000Z' };

const clock = (time, day = 22) => `2026-12-${day}T${time}.000Z`;
const finished = (stage, from, to, extra = {}) => ({ stage, started: clock(from), finished: clock(to), ...extra });

const video = (slug, title, preset, extra) => ({
  version: 1, slug, title, preset, lane: preset === 'social' ? 'fast' : 'full', languages: ['ar', 'en'], aspects: ['16x9', '9x16'], duration_seconds: 30,
  hook_test: false, hook: null, stage: 'brief', status: 'running', approvals: {}, rounds: { qa: 0 }, fixes: [], outputs: [], stages: {}, history: [],
  created: clock('08:00:00', 20), updated: clock('08:00:00', 20), ...extra,
});

const SECONDS = { brief: 60, script: 190, storyboard: 125, audio: 75, scenes: 560, check: 45, qa: 160, render: 95, adapt: 190, deliver: 60 };
/** A video of an earlier day, so that averages exist. */
function earlier(slug, day, failed) {
  let at = Date.parse(clock('10:00:00', day));
  const history = STAGES.map((stage) => {
    const started = new Date(at).toISOString();
    at += SECONDS[stage] * 1000;
    return { stage, started, finished: new Date(at).toISOString(), ...(failed && stage === 'qa' && { failed: true }) };
  });
  return video(slug, `إعلان ${day} ديسمبر`, 'ad', { stage: 'deliver', status: 'done', history, created: clock('10:00:00', day), updated: new Date(at).toISOString() });
}

export function writeDemo(root) {
  const write = (name, content, at) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
    if (at) fs.utimesSync(file, new Date(at), new Date(at));
  };
  const jsonl = (items) => items.map((item) => JSON.stringify(item) + '\n').join('');

  const videos = [
    video('qahwati-launch', 'إعلان: إطلاق تطبيق «قهوتي» — 30 ثانية', 'ad', {
      stage: 'qa', rounds: { qa: 1 }, approvals: { script: { at: clock('08:58:13') }, storyboard: { at: clock('09:24:40') } },
      stages: { qa: { started: clock('09:46:20') } }, created: clock('08:50:00'), updated: clock('09:46:20'),
      history: [
        finished('brief', '08:50:00', '08:54:00'), finished('script', '08:54:00', '08:58:13', { ready: clock('08:57:10') }), finished('storyboard', '08:58:13', '09:24:40', { ready: clock('09:00:18') }),
        finished('audio', '09:24:40', '09:31:05'), finished('scenes', '09:31:05', '09:41:12'), finished('check', '09:41:12', '09:43:30'), finished('qa', '09:43:30', '09:44:02', { failed: true }),
        finished('scenes', '09:44:02', '09:45:50'), finished('check', '09:45:50', '09:46:20'),
      ],
    }),
    video('installments', 'شرح: ميزة الدفع بالتقسيط — 90 ثانية', 'explainer', {
      stage: 'script', status: 'waiting_approval', duration_seconds: 90, stages: { script: { started: clock('09:05:00'), ready: clock('09:12:00') } },
      history: [finished('brief', '09:00:00', '09:05:00')], created: clock('09:00:00'), updated: clock('09:12:00'),
    }),
    video('friday-offer', 'سوشيال: عرض الجمعة — 15 ثانية', 'social', { duration_seconds: 15, stages: { brief: { started: clock('08:30:00') } }, created: clock('08:30:00'), updated: clock('08:30:00') }),
    ...[14, 15, 16, 17, 18, 19].map((day) => earlier(`ad-${day}`, day, day === 16)),
  ];
  for (const state of videos) write(`videos/${state.slug}/state.json`, state);

  const starts = [0, 3, 7, 11, 15, 19, 24];
  const scenes = Object.fromEntries(starts.map((start, i) => [`s0${i + 1}`, { start, duration: (starts[i + 1] ?? 30) - start }]));
  write('videos/qahwati-launch/storyboard.json', { slug: 'qahwati-launch', timing: { ar: { total: 30, scenes } } });
  write('videos/qahwati-launch/review/report.json', {
    round: 1, variant: 'ar_16x9', verdict: 'fail',
    issues: [{ scene: 's05', time: 15.3, severity: 'major', issue: 'The headline enters the lower UI zone' }],
    scenes: Object.keys(scenes).map((scene) => ({ scene, verdict: scene === 's05' ? 'fail' : 'pass' })),
    note: {
      ar: 'المشهد 5: سطر العنوان يدخل منطقة واجهة تيك توك السفلية في نسخة 9:16. أُعيد لمنفّذ المشاهد.',
      en: 'Scene 5: the headline enters TikTok’s bottom UI zone in the 9:16 version. Sent back to the scene builder.',
    },
  }, clock('09:44:02'));
  // Empty pictures: the board draws a placeholder. The sixth is newer than the report, so it is still being checked.
  [...starts, 28].forEach((time, i) => write(`videos/qahwati-launch/review/frames/ar_16x9/beat-0${i + 1}-at-${time}s.png`, '', clock(i === 5 ? '09:46:30' : '09:43:40')));

  const agent = (type, model, status, task, from, to, slug = 'qahwati-launch') => ({
    id: `demo-${type}`, type, model: `claude-${model}`, status, task, slug, session: 'demo', started: clock(from), finished: to ? clock(to) : null, tokens: 0, cache_read: 0,
  });
  const agents = [
    agent('director', 'opus-5-6', 'running', null, '09:32:25'),
    agent('scriptwriter', 'opus-5-6', 'done', 'كتب السكربت العربي والإنجليزي', '08:54:00', '08:57:10'),
    agent('storyboarder', 'sonnet-5-6', 'done', '7 مشاهد في storyboard.json', '08:58:13', '09:00:18'),
    agent('scene-builder', 'sonnet-5-6', 'running', 'يصلح المشهد 5: يرفع العنوان فوق منطقة الأمان', '09:45:09'),
    agent('audio', 'haiku-5-5', 'done', 'تعليق عربي وإنجليزي مع التوقيتات · موسيقى · 11 مؤثرًا', '09:30:13', '09:31:05'),
    agent('assets', 'haiku-5-5', 'done', '4 صور منتج · 6 أيقونات', '09:28:00', '09:29:15'),
    agent('qa-reviewer', 'opus-5-6', 'running', 'يفحص الإطارات 5 و6 بعد الإصلاح', '09:46:20'),
  ];
  write('.studio/agents.json', { updated: clock('09:46:20'), agents });
  write('.studio/events.jsonl', jsonl(agents.filter((item) => item.type !== 'director').flatMap(({ id, type, task, slug, started, finished: end }) => [
    { at: started, event: 'agent_start', agent: type, agent_id: id, task, slug },
    ...(end ? [{ at: end, event: 'agent_stop', agent: type, agent_id: id, task, slug, seconds: (Date.parse(end) - Date.parse(started)) / 1000 }] : []),
  ]).concat({ at: clock('09:40:00'), event: 'compact', trigger: 'manual', slug: 'qahwati-launch', stage: 'scenes' }).sort((a, b) => (a.at < b.at ? -1 : 1))));

  const tokens = { director: 48200, scriptwriter: 31500, storyboarder: 22100, 'scene-builder': 96400, audio: 6800, assets: 5200, 'qa-reviewer': 52700, renderer: 2900 };
  write('.studio/cost-log.jsonl', jsonl([
    ...[14, 15, 16, 17, 18, 19].map((day) => ({ at: clock('10:20:00', day), slug: `ad-${day}`, agent: 'scene-builder', tokens: 240000 })),
    ...Object.entries(tokens).map(([name, count]) => ({ at: clock('09:44:00'), slug: 'qahwati-launch', agent: name, tokens: count })),
    { at: clock('09:31:05'), slug: 'qahwati-launch', agent: 'audio', credits: 640 },
    { at: clock('09:12:00'), slug: 'installments', agent: 'scriptwriter', tokens: 146200 },
  ]));
}
