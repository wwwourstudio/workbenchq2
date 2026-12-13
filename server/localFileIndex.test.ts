import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkText, rankChunksBm25 } from '../src/services/localFileIndex.ts';

test('chunks long text on paragraph breaks within the size cap', () => {
  const text = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} ${'word '.repeat(20)}`).join('\n\n');
  const chunks = chunkText(text, 400);
  assert.ok(chunks.length > 5);
  assert.ok(chunks.every((c) => c.length <= 400));
  assert.equal(chunks.join(' ').includes('Paragraph 29'), true);
});

test('ranks the chunk that mentions the query terms first', () => {
  const hits = rankChunksBm25(
    [
      { fileName: 'notes.md', ordinal: 0, text: 'Shopping list: eggs, milk, bread.' },
      { fileName: 'qec.md', ordinal: 3, text: 'The surface code threshold is about one percent under depolarizing noise.' },
      { fileName: 'misc.md', ordinal: 1, text: 'A code review checklist.' },
    ],
    'surface code threshold',
  );
  assert.equal(hits[0].fileName, 'qec.md');
  assert.equal(hits[0].ordinal, 3);
  assert.ok(!hits.some((h) => h.fileName === 'notes.md'));
});

test('report gains a "From your files" section from files added on this device', async () => {
  const { addLocalFiles, appendLocalFileFindings, listLocalFiles } = await import('../src/services/localFileIndex.ts');
  const r = await addLocalFiles([
    new File(['Our lab note: the surface code threshold we measured was 0.94 percent with MWPM.\n\nBuy coffee.'], 'lab-notes.md'),
    new File([new Uint8Array([1, 2, 3])], 'photo.png'),
  ]);
  assert.deepEqual(r.added, ['lab-notes.md']);
  assert.equal(r.skipped[0].reason, 'not a text file');
  assert.equal((await listLocalFiles()).length, 1);
  const md = await appendLocalFileFindings('# Report', 'surface code threshold');
  assert.match(md, /## From your files \(searched on this device\)/);
  assert.match(md, /lab-notes\.md/);
  assert.match(md, /0\.94 percent/);
  assert.equal(await appendLocalFileFindings('# Report', 'zzzz qqqq'), '# Report');
});
