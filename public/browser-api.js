import { addMemory, addReminder, deliverDue, handleCommand, initialState, message, required } from './state.js';
import { createResearch, searchQuery, webReply } from './research.js';

export function browserAPI(storage = localStorage) {
  const key = 'dots-browser-workspace-v1';
  const search = createResearch({ browser: true });
  const read = () => {
    const state = JSON.parse(storage.getItem(key) ?? 'null') ?? initialState();
    if (state.version !== 1) throw new Error('This saved workspace uses an unsupported version.');
    return state;
  };
  const store = {
    read,
    update(fn) {
      const next = read();
      fn(next);
      next.messages = next.messages.slice(-600);
      storage.setItem(key, JSON.stringify(next));
    }
  };
  const view = () => ({ ...read(), mode: 'web', browserOnly: true, webSearch: true });
  return async (path, data, method) => {
    const stamp = Date.now();
    if (path === 'state') deliverDue(store, stamp);
    else if (path === 'chat') {
      const text = required(data.text, 'Message', 4000);
      const explicit = searchQuery(text, { explicit: data.web === true });
      let answer;
      store.update(state => {
        answer = explicit === null ? handleCommand(state, text, stamp) : null;
        state.messages.push(message('user', text, stamp));
        if (answer) state.messages.push(message('assistant', answer, stamp));
      });
      if (!answer) {
        const query = explicit ?? searchQuery(text, { automatic: true });
        let sources = [];
        if (query === null) answer = 'I can look up public facts here without a key. For drafting and general AI chat, run DOTS on your own computer with a local model.';
        else if (!query) answer = 'Add a topic after /search, or type a question in Search mode.';
        else {
          const result = await search(query);
          sources = result.sources;
          answer = webReply(result, query);
        }
        store.update(state => {
          const item = message('assistant', answer, Date.now(), sources.length ? 'research' : 'chat');
          if (sources.length) item.sources = sources;
          state.messages.push(item);
        });
      }
    } else if (method === 'DELETE') {
      const [list, id] = path.split('/');
      if (!['memories', 'reminders'].includes(list)) throw new Error('Not found.');
      store.update(state => { state[list] = state[list].filter(item => item.id !== id); });
    } else {
      store.update(state => {
        if (path === 'memories') addMemory(state, data.text, stamp);
        else if (path === 'reminders') addReminder(state, data.text, data.due, stamp);
        else if (path === 'profile') state.profile.name = required(data.name, 'Name', 32);
        else throw new Error('Not found.');
      });
    }
    return view();
  };
}
