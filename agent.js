// Core logic. No VS Code imports, so it can be tested on its own.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const BLOCKED = /(^|\/)(\.git|\.github|\.vscode|node_modules)(\/|$)|(^|\/)\.env|\.(pem|key|p12)$|(^|\/)id_(rsa|ed25519)/i;

function git(root, ...args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: root, timeout: 120000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, out, errOut) => err ? reject(new Error(`git ${args[0]}: ${errOut || err.message}`)) : resolve(out));
  });
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Stopped'));
    const stop = () => { clearTimeout(t); reject(new Error('Stopped')); };
    const t = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

// How to talk to each kind of API.
function request({ provider, model, apiKey, baseUrl }, prompt) {
  if (provider === 'gemini') return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: { 'x-goog-api-key': apiKey },
    body: { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } },
    read: d => ({ stop: d.candidates?.[0]?.finishReason,
      text: (d.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('') })
  };
  if (provider === 'claude') return {
    url: 'https://api.anthropic.com/v1/messages',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: { model, max_tokens: 16000, messages: [{ role: 'user', content: prompt }] },
    read: d => ({ stop: d.stop_reason,
      text: (d.content || []).filter(p => p.type === 'text').map(p => p.text).join('') })
  };
  // Everything else speaks the OpenAI chat format.
  const base = { openai: 'https://api.openai.com/v1', nemotron: 'https://integrate.api.nvidia.com/v1', custom: baseUrl }[provider];
  if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(base || '')) {
    throw new Error('Set "autodev.customBaseUrl" to an https:// address (or http://localhost).');
  }
  return {
    url: `${base.replace(/\/+$/, '')}/chat/completions`,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: { model, messages: [{ role: 'user', content: prompt }], ...(provider === 'nemotron' ? { max_tokens: 16384 } : {}) },
    read: d => ({ stop: d.choices?.[0]?.finish_reason, text: d.choices?.[0]?.message?.content })
  };
}

async function callModel(opts, prompt, signal) {
  const { url, headers, body, read } = request(opts, prompt);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { method: 'POST', redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(600000)]) });
    if (res.ok) {
      const { stop, text } = read(await res.json());
      if (/length|max_tokens/i.test(stop || '')) throw new Error('The reply was cut off. Make the task smaller.');
      if (!text) throw new Error('The model returned an empty reply.');
      return text;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 5) { await sleep(attempt * 20000, signal); continue; }
    throw new Error(`API error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

function parseJson(text) {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const a = clean.indexOf('{'), b = clean.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('The model did not return JSON.');
  return JSON.parse(clean.slice(a, b + 1));
}

// Returns a safe absolute path inside the project, or throws.
function safePath(root, rel) {
  const norm = path.posix.normalize(String(rel).replace(/\\/g, '/'));
  if (path.posix.isAbsolute(norm) || /^[a-z]:/i.test(norm) || norm === '.' || norm === '..' ||
      norm.startsWith('../') || BLOCKED.test(norm)) {
    throw new Error(`Refused to write: ${rel}`);
  }
  let current = root;
  for (const part of norm.split('/')) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); } catch { continue; }
    if (stat.isSymbolicLink()) throw new Error(`Refused to write through a link: ${rel}`);
  }
  return { abs: current, rel: norm };
}

// Only files already in git are sent to the model.
async function projectContext(root) {
  const files = (await git(root, 'ls-files', '-z')).split('\0').filter(f => f && !BLOCKED.test(f));
  let used = 0, out = `Files:\n${files.join('\n')}\n`;
  for (const f of files) {
    let text;
    try {
      const abs = path.join(root, f);
      const s = fs.lstatSync(abs);
      if (!s.isFile() || s.size > 40000 || used + s.size > 200000) continue;
      text = fs.readFileSync(abs, 'utf8');
    } catch { continue; }
    if (text.includes('\0')) continue;
    used += text.length;
    out += `\n--- ${f} ---\n${text}\n`;
  }
  return out;
}

async function saveAndPush(root, paths, message, opts, log) {
  await git(root, 'add', '--', ...paths);
  const staged = await git(root, 'diff', '--cached', '--name-only');
  if (!staged.trim()) return log('Nothing changed.');
  await git(root, 'commit', '-m', message);
  log(`Committed: ${message}`);
  if (opts.autoPush) {
    await git(root, 'push', '-u', 'origin', opts.branch);
    log(`Pushed to origin/${opts.branch}`);
  }
}

async function prepare(root, opts) {
  try { await git(root, 'rev-parse', '--verify', 'HEAD'); }
  catch { throw new Error('Open a git repository that has at least one commit.'); }
  if ((await git(root, 'status', '--porcelain')).trim()) {
    throw new Error('You have uncommitted changes. Commit or stash them first.');
  }
  if (opts.autoPush) await git(root, 'remote', 'get-url', 'origin');
  try { await git(root, 'switch', opts.branch); }
  catch { await git(root, 'switch', '-c', opts.branch); }
}

async function run(root, goal, opts, log, signal) {
  await prepare(root, opts);
  const ask = async prompt => parseJson(await callModel(opts, prompt, signal));

  log('Planning...');
  const plan = await ask(`You are planning a software project.
Goal: ${goal}
${await projectContext(root)}
Break the goal into small steps, each changing only a few files.
Reply with JSON only: {"tasks": ["step 1", "step 2"]}`);
  if (!Array.isArray(plan.tasks) || !plan.tasks.length) throw new Error('The model returned no plan.');
  const tasks = plan.tasks.slice(0, opts.maxSteps).map(t => String(t).replace(/\s+/g, ' '));
  const done = tasks.map(() => false);
  const taskFile = safePath(root, 'TASK.md');
  const writeTasks = () => fs.writeFileSync(taskFile.abs,
    `# Goal\n${goal}\n\n# Tasks\n${tasks.map((t, i) => `- [${done[i] ? 'x' : ' '}] ${t}`).join('\n')}\n`);
  writeTasks();
  await saveAndPush(root, ['TASK.md'], 'Add task plan', opts, log);

  for (let i = 0; i < tasks.length; i++) {
    if (i) await sleep(opts.minutesBetweenSteps * 60000, signal);
    log(`Step ${i + 1}/${tasks.length}: ${tasks[i]}`);
    const reply = await ask(`You are a careful software developer.
Goal: ${goal}
Do only this step: ${tasks[i]}
${await projectContext(root)}
Reply with JSON only: {"files": [{"path": "relative/path", "content": "FULL new file content"}]}
Never include secrets or API keys. Do not edit TASK.md.`);
    if (signal.aborted) throw new Error('Stopped');
    if (!Array.isArray(reply.files) || !reply.files.length) throw new Error('No files returned for this step.');

    // Check every file before writing any of them.
    const files = reply.files.map(f => {
      if (typeof f.content !== 'string') throw new Error(`No content for ${f.path}`);
      if ((opts.apiKey.length > 8 && f.content.includes(opts.apiKey)) || /(nvapi-[\w-]{20,}|sk-[\w-]{30,}|AIza[\w-]{30,}|gh[pousr]_\w{30,})/.test(f.content)) {
        throw new Error(`Possible secret in ${f.path}; nothing was written.`);
      }
      return { ...safePath(root, f.path), content: f.content };
    }).filter(f => f.rel !== 'TASK.md');
    for (const f of files) {
      let ignored = true;
      try { await git(root, 'check-ignore', '-q', '--', f.rel); } catch { ignored = false; }
      if (ignored) throw new Error(`${f.rel} is in .gitignore; not overwriting it.`);
    }
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.abs), { recursive: true });
      fs.writeFileSync(f.abs, f.content);
      log(`  wrote ${f.rel}`);
    }
    done[i] = true;
    writeTasks();
    await saveAndPush(root, [...files.map(f => f.rel), 'TASK.md'], tasks[i].slice(0, 70), opts, log);
  }
  log('All planned steps are done.');
}

module.exports = { run, safePath, parseJson };
