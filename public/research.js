// Shared by the Node app and the optional browser-only workspace.
const agents = { 'User-Agent': 'DOTS/0.2 (https://github.com/Ady5545/DOTS)' };
const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function clean(value) {
  return String(value ?? '').replace(/<[^>]+>/g, ' ').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (_, entity) => {
    const lower = entity.toLowerCase();
    if (!lower.startsWith('#')) return named[lower] ?? ' ';
    const n = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : Number(lower.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
  }).replace(/\s+/g, ' ').trim();
}

export function safeSourceURL(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export function searchQuery(text, { explicit = false, automatic = false } = {}) {
  const command = text.match(/^(?:\/search(?:\s+|$)|(?:search(?: the)? web|look up|search online(?: for)?)\s+)([\s\S]*)/i);
  if (!command && !explicit && !(automatic && /^(?:what|who|where|when|why|how|which|is|are|does|did)\b/i.test(text) &&
      !/\b(?:i|my|me|our|you|your)\b/i.test(text))) return null;
  return (command ? command[1] : text).trim().replace(/\s+/g, ' ').slice(0, 250);
}

export function parseDiscussion(data) {
  return (data.hits ?? []).flatMap(hit => {
    if (!/^\d+$/.test(hit.objectID ?? '')) return [];
    const title = clean(hit.title).slice(0, 140);
    if (!title) return [];
    return [{
      title, url: 'https://news.ycombinator.com/item?id=' + hit.objectID,
      snippet: 'A community discussion titled “' + title + '”.', provider: 'Hacker News'
    }];
  }).slice(0, 3);
}

function excerpt(value) {
  const text = clean(value).slice(0, 420);
  if (text.length < 415 || /[.?!…]$/.test(text)) return text;
  const stops = Array.from(text.matchAll(/[.?!](?=\s|$)/g));
  const end = stops.at(-1)?.index;
  return end >= 80 ? text.slice(0, end + 1) : text + '…';
}

export function parseWikipedia(data) {
  return Object.values(data.query?.pages ?? {}).filter(p => p.ns === 0 && typeof p.extract === 'string' && !p.title?.toLowerCase().endsWith('(disambiguation)'))
    .sort((a, b) => a.index - b.index).slice(0, 4).map(page => ({
      title: clean(page.title).slice(0, 140),
      url: 'https://en.wikipedia.org/?curid=' + Number(page.pageid),
      snippet: excerpt(page.extract),
      provider: 'Wikipedia'
    })).filter(page => page.title && page.snippet && !page.url.endsWith('NaN'));
}

async function get(url, fetcher, browser) {
  const result = await fetcher(url, {
    signal: AbortSignal.timeout(7500),
    redirect: 'error',
    ...(browser ? {} : { headers: agents })
  });
  if (!result.ok) throw new Error('Search source unavailable');
  // Abort before retaining a large upstream response in memory.
  const reader = result.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > 400_000) { await reader.cancel(); throw new Error('Search response too large'); }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

function encyclopediaTerms(query) {
  return query.replace(/^(?:what|who|where|when|why|how|which)\s+(?:(?:is|are|was|were|does|do|did|can|should)\s+)?/i, '')
    .replace(/\b(?:work|happen)\?$/i, '').replace(/[?!]+$/, '').trim() || query;
}

export function createResearch({ fetcher = fetch, browser = false } = {}) {
  return async query => {
    const wiki = new URL('https://en.wikipedia.org/w/api.php');
    wiki.search = new URLSearchParams({
      action: 'query', generator: 'search', gsrsearch: encyclopediaTerms(query), gsrnamespace: '0',
      gsrlimit: '4', prop: 'extracts', exintro: '1', explaintext: '1', exchars: '420', format: 'json', origin: '*'
    });
    const providers = [get(wiki, fetcher, browser).then(value => parseWikipedia(JSON.parse(value)))];
    // The second source covers technology discussions, not verified news.
    if (!browser && /\b(?:software|javascript|python|node|linux|browser|code|developer|programming|github|openai|ollama|tech|ai)\b/i.test(query)) {
      const hn = new URL('https://hn.algolia.com/api/v1/search');
      hn.search = new URLSearchParams({ query: encyclopediaTerms(query), tags: 'story', hitsPerPage: '3' });
      providers.push(get(hn, fetcher, false).then(value => parseDiscussion(JSON.parse(value))));
    }
    const checks = await Promise.allSettled(providers);
    const wikiHits = checks[0].value ?? [];
    const discussions = checks[1]?.value ?? [];
    const ordered = [...wikiHits.slice(0, 2), ...discussions, ...wikiHits.slice(2)];
    const seen = new Set();
    return {
      available: checks.some(check => check.status === 'fulfilled'),
      sources: ordered.filter(hit => !seen.has(hit.url) && seen.add(hit.url)).slice(0, 5)
    };
  };
}

export function webReply(result, query) {
  if (!result.sources.length) {
    return result.available
      ? 'I didn’t find usable sources for “' + query + '”. Try a more specific search.'
      : 'I couldn’t reach the search sources. Check your internet connection or try again.';
  }
  const best = result.sources[0];
  const timely = /\b(?:latest|today|right now|current|live|price|this week)\b/i.test(query);
  const caveat = timely ? 'These sources don’t verify a live update.\n\n' : '';
  return caveat + 'From ' + best.title + ' [1]:\n\n' + best.snippet +
    (result.sources.length > 1 ? '\n\nMore sources are linked below. Search excerpts may be incomplete or out of date.' : '');
}
