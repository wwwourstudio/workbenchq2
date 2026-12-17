/**
 * Open sources for Deep Research: Wikipedia and arXiv.
 *
 * Read-only public APIs, no keys, no AI. Each source has its own short
 * timeout; a slow or failing source is skipped, never fatal.
 */

export interface OpenSourceHit {
  source: 'wikipedia' | 'arxiv';
  title: string;
  url: string;
  excerpt: string;
  published?: string;
}

type Fetcher = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

const UA = 'WorkBenchQ-DeepResearch/1.0 (open-source research client)';

const decodeEntities = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const stripTags = (s: string): string => decodeEntities(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export function parseWikipediaSearch(json: string, limit: number): OpenSourceHit[] {
  const data = JSON.parse(json) as { query?: { search?: { title?: string; snippet?: string }[] } };
  return (data.query?.search ?? [])
    .filter((r) => typeof r.title === 'string' && r.title)
    .slice(0, limit)
    .map((r) => ({
      source: 'wikipedia' as const,
      title: r.title as string,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent((r.title as string).replace(/ /g, '_'))}`,
      excerpt: stripTags(r.snippet ?? '').slice(0, 320),
    }));
}

export function parseArxivAtom(xml: string, limit: number): OpenSourceHit[] {
  const entries = xml.split(/<entry>/).slice(1);
  const pick = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
    return m ? stripTags(m[1]) : '';
  };
  const out: OpenSourceHit[] = [];
  for (const block of entries) {
    const title = pick(block, 'title');
    const id = pick(block, 'id');
    if (!title || !/^https?:\/\/arxiv\.org\//.test(id)) continue;
    out.push({
      source: 'arxiv',
      title,
      url: id.replace(/^http:/, 'https:'),
      excerpt: pick(block, 'summary').slice(0, 360),
      published: pick(block, 'published').slice(0, 10) || undefined,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function searchOpenSources(
  query: string,
  opts: { fetcher?: Fetcher; timeoutMs?: number; perSource?: number } = {},
): Promise<OpenSourceHit[]> {
  const fetcher: Fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
  const timeoutMs = opts.timeoutMs ?? 4000;
  const perSource = opts.perSource ?? 3;
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!q) return [];
  const cacheKey = `${perSource}|${q.toLowerCase()}`;
  if (!opts.fetcher) {
    const cached = openSourceCache.get(cacheKey);
    if (cached && Date.now() - cached.atMs < OPEN_SOURCE_CACHE_TTL_MS) return cached.hits;
  }

  const wiki = withTimeout(timeoutMs, async (signal) => {
    const url =
      'https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1' +
      `&srlimit=${perSource}&srsearch=${encodeURIComponent(q)}`;
    const res = await fetcher(url, { signal, headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`wikipedia ${res.status}`);
    return parseWikipediaSearch(await res.text(), perSource);
  });

  const arxiv = withTimeout(timeoutMs, async (signal) => {
    const terms = q
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2)
      .slice(0, 8);
    if (terms.length === 0) return [];
    const url =
      'https://export.arxiv.org/api/query?sortBy=relevance' +
      `&max_results=${perSource}&search_query=${encodeURIComponent(terms.map((t) => `all:${t}`).join(' OR '))}`;
    const res = await fetcher(url, { signal, headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`arxiv ${res.status}`);
    return parseArxivAtom(await res.text(), perSource);
  });

  const settled = await Promise.allSettled([wiki, arxiv]);
  const hits = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  // Remember complete answers (both sources answered) for the default fetcher, so asking the
  // same question again doesn't wait on Wikipedia and arXiv a second time.
  if (!opts.fetcher && settled.every((r) => r.status === 'fulfilled')) {
    openSourceCache.set(cacheKey, { atMs: Date.now(), hits });
    while (openSourceCache.size > OPEN_SOURCE_CACHE_MAX) {
      openSourceCache.delete(openSourceCache.keys().next().value!);
    }
  }
  return hits;
}

const OPEN_SOURCE_CACHE_TTL_MS = 10 * 60 * 1000;
const OPEN_SOURCE_CACHE_MAX = 200;
const openSourceCache = new Map<string, { atMs: number; hits: OpenSourceHit[] }>();
