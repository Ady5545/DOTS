export const message = (role, text, time, kind = 'chat') => ({
  id: crypto.randomUUID(), role, text, time: new Date(time).toISOString(), kind
});

export const initialState = () => ({ version: 1, profile: { name: 'dot' }, messages: [], memories: [], reminders: [] });

export class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function required(value, field, limit) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit)
    throw new RequestError(400, field + ' must be 1 to ' + limit + ' characters.');
  return value.trim();
}

export function addMemory(state, text, stamp) {
  const clean = required(text, 'Memory', 400);
  if (state.memories.some(entry => entry.text.toLowerCase() === clean.toLowerCase())) return false;
  if (state.memories.length >= 100) throw new RequestError(409, 'Remove a memory before saving another.');
  state.memories.unshift({ id: crypto.randomUUID(), text: clean, time: new Date(stamp).toISOString() });
  return true;
}

export function addReminder(state, text, due, stamp) {
  const clean = required(text, 'Reminder', 240);
  if (typeof due !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(due) ||
      !Number.isFinite(Date.parse(due)) || Date.parse(due) <= stamp ||
      Date.parse(due) - stamp > 2 * 366 * 86400000)
    throw new RequestError(400, 'Choose a reminder time in the next two years.');
  if (state.reminders.length >= 100) throw new RequestError(409, 'Remove a reminder before adding another.');
  state.reminders.push({ id: crypto.randomUUID(), text: clean, due: new Date(due).toISOString(), status: 'pending' });
}

export function deliverDue(store, stamp) {
  if (!store.read().reminders.some(item => item.status === 'pending' && Date.parse(item.due) <= stamp)) return;
  store.update(state => {
    for (const item of state.reminders.filter(item => item.status === 'pending' && Date.parse(item.due) <= stamp)
      .sort((a, b) => a.due.localeCompare(b.due))) {
      item.status = 'delivered';
      state.messages.push(message('assistant', item.text, stamp, 'reminder'));
    }
  });
}

export function handleCommand(state, text, stamp) {
  const remember = text.match(/^(?:\/remember\s+|remember\s+that\s+)([\s\S]+)$/i);
  if (remember) {
    const saved = addMemory(state, remember[1], stamp);
    return saved ? 'I saved that to your memory. You can view or remove it in Memory.' : 'That is already in your memory.';
  }
  if (/^\/memory$|^what do you remember\??$/i.test(text)) {
    return state.memories.length ? 'Here’s what you’ve saved:\n\n' + state.memories.map(item => '• ' + item.text).join('\n')
      : 'You haven’t saved a memory yet. Say “Remember that I prefer concise replies” to try it.';
  }
  const reminder = text.match(/^(?:\/remind\s+|remind me\s+)(?:in\s+)(\d{1,4})\s+(minute|hour|day)s?\s+(?:to\s+)?([\s\S]+)$/i);
  if (reminder) {
    const units = { minute: 60000, hour: 3600000, day: 86400000 };
    const quantity = Number(reminder[1]);
    const unit = reminder[2].toLowerCase();
    addReminder(state, reminder[3], new Date(stamp + quantity * units[unit]).toISOString(), stamp);
    return 'I’ll remind you here in ' + quantity + ' ' + unit + (quantity === 1 ? '.' : 's.');
  }
  if (/^(?:\/remind(?:\s|$)|remind me\b)/i.test(text))
    return 'Try “Remind me in 10 minutes to check the build,” or choose an exact date and time in Reminders.';
  if (/^(?:\/help|help|what can you do\??)$/i.test(text))
    return 'I can keep a conversation, save things you explicitly ask me to remember, and deliver reminders here. Use Memory and Reminders to see what’s saved. Use /search followed by a topic to look it up online, or set up a local model for drafting.';
  if (text.startsWith('/')) return 'Available commands: /remember followed by a note, /memory, /remind in 10 minutes to check the build, /search followed by a topic, and /help.';
  return null;
}

