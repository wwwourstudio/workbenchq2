import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArxivAtom, parseWikipediaSearch, searchOpenSources } from './webSources.ts';

const WIKI = JSON.stringify({
  query: {
    search: [
      { title: 'Surface code', snippet: 'The <span class="searchmatch">surface</span> code is a &quot;topological&quot; code' },
      { title: 'Quantum error correction', snippet: 'Protects &amp; corrects' },
    ],
  },
});

const ATOM = `<?xml version="1.0"?><feed>
<entry><id>http://arxiv.org/abs/1208.0928v2</id><published>2012-08-04T00:00:00Z</published>
<title>Surface codes: Towards practical
 large-scale quantum computation</title><summary>  This article provides an introduction to surface code quantum computing. </summary></entry>
<entry><id>not-a-url</id><title>junk</title></entry>
</feed>`;

test('parses Wikipedia search results and strips markup', () => {
  const hits = parseWikipediaSearch(WIKI, 3);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].url, 'https://en.wikipedia.org/wiki/Surface_code');
  assert.equal(hits[0].excerpt, 'The surface code is a "topological" code');
  assert.equal(hits[1].excerpt, 'Protects & corrects');
});

test('parses arXiv Atom entries and drops malformed ones', () => {
  const hits = parseArxivAtom(ATOM, 3);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].url, 'https://arxiv.org/abs/1208.0928v2');
  assert.equal(hits[0].title, 'Surface codes: Towards practical large-scale quantum computation');
  assert.equal(hits[0].published, '2012-08-04');
});

test('one failing source does not break the other', async () => {
  const hits = await searchOpenSources('surface code threshold', {
    fetcher: async (url) => {
      if (url.includes('wikipedia')) return { ok: true, status: 200, text: async () => WIKI };
      throw new Error('arxiv down');
    },
  });
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.source === 'wikipedia'));
});

test('a slow source is cut off by the timeout', async () => {
  const hits = await searchOpenSources('surface code', {
    timeoutMs: 50,
    fetcher: (url, init) =>
      url.includes('arxiv')
        ? Promise.resolve({ ok: true, status: 200, text: async () => ATOM })
        : new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))),
  });
  assert.deepEqual(hits.map((h) => h.source), ['arxiv']);
});
