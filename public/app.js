const $ = id => document.getElementById(id);
let state;
let sending = false;
let mutating = 0;
let lastMessages = '';
let noticeTimer;
let requestEpoch = 0;
const dateLabel = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

async function api(path, payload, method = 'POST') {
  const result = await fetch('/api/' + path, payload === undefined ? {} : {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
  });
  const data = await result.json();
  if (!result.ok) throw new Error(data.error ?? 'DOTS could not complete the request.');
  return data;
}
function feedback(text, error = false) {
  const el = $('feedback');
  clearTimeout(noticeTimer);
  el.textContent = text;
  el.classList.toggle('error', error);
  el.hidden = false;
  noticeTimer = setTimeout(() => { el.hidden = true; }, error ? 6500 : 3600);
}
function go(name) {
  const section = $(name);
  $('view-label').textContent = name[0].toUpperCase() + name.slice(1);
  document.querySelectorAll('main > .view').forEach(el => { el.hidden = el !== section; });
  document.querySelectorAll('nav [data-go]').forEach(el => {
    if (el.dataset.go === name) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  if (name === 'chat') $('chat-scroll').scrollTop = $('chat-scroll').scrollHeight;
}
function renderRecords(id, items, empty, key) {
  const container = $(id);
  const signature = JSON.stringify(items);
  if (container.dataset.signature === signature) return;
  container.dataset.signature = signature;
  container.replaceChildren();
  if (!items.length) {
    const p = document.createElement('p'); p.className = 'empty'; p.textContent = empty; container.append(p);
    return;
  }
  for (const item of items) {
    const row = document.createElement('div'); row.className = 'record';
    const copy = document.createElement('div');
    const p = document.createElement('p'); p.textContent = item.text; copy.append(p);
    const small = document.createElement('small');
    small.textContent = item.due ? dateLabel(item.due) + ' · ' + (item.status === 'pending' ? 'Scheduled' : 'Delivered') : 'Saved ' + dateLabel(item.time);
    copy.append(small);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet';
    button.textContent = item.status === 'pending' ? 'Cancel' : 'Remove';
    button.setAttribute('aria-label', button.textContent + ': ' + item.text);
    button.addEventListener('click', async () => {
      button.disabled = true;
      if (await change(key + '/' + item.id, {}, 'DELETE')) feedback(item.status === 'pending' ? 'Reminder canceled.' : 'Removed.');
      button.disabled = false;
    });
    row.append(copy, button); container.append(row);
  }
}
function render(next) {
  state = next;
  $('mode').textContent = state.mode === 'model' ? 'Model enabled' : 'Local mode';
  $('model-detail').textContent = state.mode === 'model' ? 'An OpenAI model is configured.' : 'No model is connected. Chat commands and reminders still work.';
  if (document.activeElement !== $('profile-name')) $('profile-name').value = state.profile.name;
  $('prompt').placeholder = 'Message ' + state.profile.name + '…';
  $('welcome').hidden = state.messages.length > 0 || sending;
  const signature = state.messages.map(m => m.id).join(',') + '|' + state.profile.name;
  if (signature !== lastMessages) {
    const log = $('messages');
    const scroll = $('chat-scroll');
    const follows = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 110;
    const existing = Array.from(log.children);
    const rest = existing.length && existing.every((el, i) => el.dataset.id === state.messages[i]?.id) && log.dataset.name === state.profile.name ? existing.length : 0;
    if (!rest) log.replaceChildren();
    log.dataset.name = state.profile.name;
    for (const m of state.messages.slice(rest)) {
      const el = document.createElement('div'); el.className = 'message ' + m.role + (m.kind === 'reminder' ? ' reminder' : '');
      el.dataset.id = m.id;
      const label = document.createElement('span'); label.className = 'message-label';
      label.textContent = m.kind === 'reminder' ? 'Reminder · ' + dateLabel(m.time) : m.role === 'user' ? 'You' : state.profile.name;
      el.append(label, document.createTextNode(m.text)); log.append(el);
    }
    if (follows || sending) scroll.scrollTop = scroll.scrollHeight;
    lastMessages = signature;
  }
  const reminders = [...state.reminders].sort((a, b) => Number(a.status !== 'pending') - Number(b.status !== 'pending') || a.due.localeCompare(b.due));
  const pending = reminders.find(x => x.status === 'pending');
  $('next-reminder').textContent = pending ? pending.text + ' · ' + dateLabel(pending.due) : 'No reminders scheduled.';
  $('memory-summary').textContent = state.memories.length ? state.memories.length + (state.memories.length === 1 ? ' saved memory.' : ' saved memories.') : 'Nothing saved yet.';
  renderRecords('memory-list', state.memories, 'Nothing saved yet.', 'memories');
  renderRecords('reminder-list', reminders, 'No reminders yet.', 'reminders');
}
async function refresh() {
  if (mutating || sending) return;
  const epoch = requestEpoch;
  try {
    const next = await api('state');
    if (epoch === requestEpoch && !mutating && !sending) render(next);
  } catch (error) { if (!state) feedback('Could not connect to DOTS. Reload when the server is running.', true); }
}
async function change(path, payload, method) {
  const epoch = ++requestEpoch;
  mutating++;
  try {
    const next = await api(path, payload, method);
    if (epoch === requestEpoch) render(next);
    return true;
  } catch (error) { feedback(error.message, true); return false; }
  finally { if (--mutating === 0) void refresh(); }
}
document.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => go(el.dataset.go)));
document.querySelectorAll('[data-prompt]').forEach(el => el.addEventListener('click', () => {
  $('prompt').value = el.dataset.prompt;
  $('prompt').focus();
}));
$('prompt').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('chat-form').requestSubmit();
  }
});
$('chat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('prompt');
  const text = input.value.trim();
  if (sending || !text) return;
  const epoch = ++requestEpoch;
  sending = true;
  $('chat-form').querySelector('button').disabled = true;
  $('thinking').hidden = false;
  $('welcome').hidden = true;
  $('chat-scroll').scrollTop = $('chat-scroll').scrollHeight;
  input.value = '';
  try {
    const next = await api('chat', { text });
    if (epoch === requestEpoch) render(next);
  } catch (error) {
    if (!input.value) input.value = text;
    feedback(error.message, true);
  } finally {
    sending = false;
    $('chat-form').querySelector('button').disabled = false;
    $('thinking').hidden = true;
    if (!state?.messages.length) $('welcome').hidden = false;
    void refresh();
  }
});
for (const [id, path, success] of [['memory-form', 'memories', 'Memory saved.'], ['reminder-form', 'reminders', 'Reminder scheduled.'], ['profile-form', 'profile', 'Name saved.']]) {
  $(id).addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (data.due) data.due = new Date(data.due).toISOString();
    const button = form.querySelector('button');
    button.disabled = true;
    if (await change(path, data)) {
      if (path !== 'profile') form.reset();
      feedback(success);
    }
    button.disabled = false;
  });
}
void refresh();
setInterval(refresh, 2500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
