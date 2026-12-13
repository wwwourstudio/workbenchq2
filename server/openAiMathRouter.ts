/**
 * Read-only bridge to the public github.com/openai/math Lean library, for the Neural Engine's
 * "Lean math proofs" domain.
 *
 * GET /api/openai-math/catalog  formalized main results (lean/formalization.yaml), comparator
 *                               challenges, OAI modules and, when the GitHub tree API answers,
 *                               every .lean file. Cached for six hours.
 * GET /api/openai-math/file     one Lean file, with its imports, declarations, sorry count and a
 *                               deterministic Q15 trajectory matrix the JEPA trainer can ingest.
 *
 * Only public repository files are fetched. Nothing about the user is sent anywhere.
 */
import crypto from 'crypto';
import express from 'express';

const REPO = 'openai/math';
const BRANCH = 'main';
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}`;
const TREE_API = `https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`;
const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_FILE_BYTES = 400_000;

export type OpenAiMathKind = 'formalized' | 'comparator' | 'oai_module' | 'lean_file';

export interface OpenAiMathRow {
  path: string;
  area: string;
  kind: OpenAiMathKind;
  title: string;
  declaration?: string;
  paperUrl?: string;
  comparatorConfig?: string;
}

export interface OpenAiMathCatalog {
  rows: OpenAiMathRow[];
  totalLeanFiles: number;
  comparatorChallengeCount: number;
  oaiTopModulesCount: number;
  formalizedPapersCount: number;
  formalizedDeclarationsCount: number;
  fetchedAtMs: number;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** Area = the first folder under OAI/ (e.g. NumberTheory), or the top folder for other files. */
export function areaOf(path: string): string {
  const parts = path.split('/');
  if (parts[0] === 'OAI' && parts.length > 2) return parts[1];
  return parts.length > 1 ? parts[0] : 'Root';
}

const titleOf = (path: string) =>
  path
    .replace(/\.lean$/, '')
    .split('/')
    .slice(-2)
    .join(' · ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');

/** Parses `status.main_results` out of lean/formalization.yaml without a YAML dependency. */
export function parseFormalizationYaml(text: string): Array<{ file: string; declaration: string; comparatorConfig?: string }> {
  const out: Array<{ file: string; declaration: string; comparatorConfig?: string }> = [];
  const start = text.indexOf('main_results:');
  if (start < 0) return out;
  const body = text.slice(start);
  const entries = body.split(/\n\s*-\s+(?=[a-z_]+:)/).slice(1);
  for (const e of entries) {
    const get = (k: string) => e.match(new RegExp(`(?:^|\\n)\\s*${k}:\\s*"?([^"\\n]+)"?`))?.[1]?.trim();
    const file = get('file');
    const declaration = get('declaration');
    if (!file || !declaration || !file.endsWith('.lean')) continue;
    out.push({ file, declaration, comparatorConfig: get('comparator_config') });
  }
  return out;
}

export function buildCatalog(
  formalized: Array<{ file: string; declaration: string; comparatorConfig?: string }>,
  treeLeanFiles: string[] | null,
  now: number,
): OpenAiMathCatalog {
  const rows: OpenAiMathRow[] = [];
  const seen = new Set<string>();
  for (const f of formalized) {
    rows.push({
      path: f.file,
      area: areaOf(f.file),
      kind: 'formalized',
      title: titleOf(f.file),
      declaration: f.declaration,
      comparatorConfig: f.comparatorConfig,
    });
    seen.add(f.file);
  }
  const comparators = new Map<string, string>();
  for (const f of formalized) if (f.comparatorConfig && !comparators.has(f.comparatorConfig)) comparators.set(f.comparatorConfig, f.file);
  for (const [cfg, file] of comparators) {
    rows.push({ path: file, area: 'ComparatorChallenges', kind: 'comparator', title: cfg.replace(/^ComparatorChallenges\//, '').replace(/\.json$/, ''), comparatorConfig: cfg });
  }
  const files = treeLeanFiles ?? [...seen];
  const modules = new Set<string>();
  for (const p of files) {
    const parts = p.split('/');
    if (parts[0] === 'OAI' && parts.length >= 3) {
      const mod = parts.slice(0, 3).join('/');
      if (!modules.has(mod)) {
        modules.add(mod);
        rows.push({ path: p, area: areaOf(p), kind: 'oai_module', title: parts.slice(1, 3).join(' · ').replace(/\.lean$/, '') });
      }
    }
    if (!seen.has(p)) rows.push({ path: p, area: areaOf(p), kind: 'lean_file', title: titleOf(p) });
  }
  return {
    rows,
    totalLeanFiles: new Set([...files, ...seen]).size,
    comparatorChallengeCount: comparators.size,
    oaiTopModulesCount: modules.size,
    formalizedPapersCount: new Set(formalized.map((f) => f.file)).size,
    formalizedDeclarationsCount: formalized.length,
    fetchedAtMs: now,
  };
}

const LEAN_DECL = /^\s*(?:@\[[^\]]*\]\s*)?(?:private\s+|protected\s+|noncomputable\s+)*(theorem|lemma|def|abbrev|structure|inductive|class|instance|axiom)\s+([^\s:({[]+)/;

/**
 * Deterministic Q15 trajectory of a Lean file: one frame per 8-line block with 16 features
 * (indentation, length, tactic and keyword density, sorry/axiom marks), scaled to [-32768, 32767].
 * Frame t is the state and frame t+1 the target, so the JEPA learns how a proof unfolds.
 */
export function leanTrajectoryQ15(source: string, maxFrames = 32): number[][] {
  const lines = source.split('\n');
  const frames: number[][] = [];
  const kw = [/\bby\b/, /\bsimp\b/, /\bexact\b/, /\bapply\b/, /\brw\b/, /\bintro\b/, /\bhave\b/, /\bcalc\b/, /\blinarith|nlinarith|omega|norm_num\b/, /\binduction|cases|rcases|obtain\b/, /\btheorem|lemma\b/, /\bdef\b/];
  for (let start = 0; start < lines.length && frames.length < maxFrames; start += 8) {
    const block = lines.slice(start, start + 8);
    const text = block.join('\n');
    const indent = block.reduce((s, l) => s + (l.length - l.trimStart().length), 0) / Math.max(1, block.length);
    const len = block.reduce((s, l) => s + l.length, 0) / Math.max(1, block.length);
    const feats = [
      indent / 16,
      len / 100,
      ...kw.map((re) => (text.match(new RegExp(re, 'g'))?.length ?? 0) / 4),
      /\bsorry\b/.test(text) ? 1 : 0,
      /\baxiom\b/.test(text) ? 1 : 0,
    ];
    frames.push(feats.map((f) => Math.max(-32768, Math.min(32767, Math.round((Math.min(1, f) * 2 - 1) * 32767)))));
  }
  return frames;
}

export function analyzeLeanFile(path: string, source: string) {
  const imports = [...source.matchAll(/^import\s+(\S+)/gm)].map((m) => m[1]).slice(0, 200);
  const declarations: Array<{ kind: string; name: string }> = [];
  for (const line of source.split('\n')) {
    const m = line.match(LEAN_DECL);
    if (m) declarations.push({ kind: m[1], name: m[2] });
    if (declarations.length >= 500) break;
  }
  const sorryCount = (source.match(/\bsorry\b/g) ?? []).length;
  const axiomMentions = [...new Set([...source.matchAll(/\baxiom\s+(\S+)/g)].map((m) => m[1]))].slice(0, 50);
  const sha256 = crypto.createHash('sha256').update(source).digest('hex');
  const q15TrajectoryMatrix = leanTrajectoryQ15(source);
  return {
    path,
    area: areaOf(path),
    moduleName: path.replace(/\.lean$/, '').replace(/\//g, '.'),
    rawSource: source,
    lineCount: source.split('\n').length,
    byteCount: Buffer.byteLength(source),
    imports,
    declarations,
    sorryCount,
    axiomMentions,
    hasComparatorHeader: /Comparator/i.test(source.slice(0, 4000)),
    q15TrajectoryMatrix,
    q15SignatureHex: sha256.slice(0, 16),
    sha256,
    githubUrl: `https://github.com/${REPO}/blob/${BRANCH}/lean/${path}`,
  };
}

export const isSafeLeanPath = (p: unknown): p is string =>
  typeof p === 'string' && p.length <= 300 && /^[A-Za-z0-9_][A-Za-z0-9_./-]*\.lean$/.test(p) && !p.includes('..');

export function createOpenAiMathRouter(limiter: express.RequestHandler, fetcher: Fetcher = fetch): express.Router {
  const router = express.Router();
  let cache: OpenAiMathCatalog | null = null;
  let inflight: Promise<OpenAiMathCatalog> | null = null;

  const load = async (): Promise<OpenAiMathCatalog> => {
    if (cache && Date.now() - cache.fetchedAtMs < CACHE_MS) return cache;
    if (inflight) return inflight;
    inflight = (async () => {
      const yamlRes = await fetcher(`${RAW}/lean/formalization.yaml`, { signal: AbortSignal.timeout(10_000) });
      if (!yamlRes.ok) throw new Error(`openai/math catalog unavailable (${yamlRes.status})`);
      const formalized = parseFormalizationYaml(await yamlRes.text());
      let tree: string[] | null = null;
      try {
        const t = await fetcher(TREE_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
        if (t.ok) {
          const data = (await t.json()) as { tree?: Array<{ path: string; type: string }> };
          tree = (data.tree ?? [])
            .filter((e) => e.type === 'blob' && e.path.startsWith('lean/') && e.path.endsWith('.lean'))
            .map((e) => e.path.slice('lean/'.length));
        }
      } catch {
        /* rate-limited or offline: the formalized catalog alone still works */
      }
      cache = buildCatalog(formalized, tree, Date.now());
      return cache;
    })().finally(() => {
      inflight = null;
    });
    return inflight;
  };

  router.get('/catalog', limiter, async (req, res) => {
    try {
      const cat = await load();
      const kind = String(req.query.kind ?? 'formalized');
      const area = String(req.query.area ?? 'all');
      const q = String(req.query.q ?? '').trim().toLowerCase().slice(0, 120);
      const offset = Math.max(0, Math.min(1_000_000, Number(req.query.offset) || 0));
      const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 20));
      const wanted: OpenAiMathKind[] | null =
        kind === 'formalized' ? ['formalized'] : kind === 'comparator' ? ['comparator'] : kind === 'oai_modules' ? ['oai_module'] : null;
      const pool = cat.rows.filter((r) => (wanted ? wanted.includes(r.kind) : r.kind === 'formalized' || r.kind === 'lean_file'));
      const matched = pool.filter(
        (r) => (area === 'all' || r.area === area) && (!q || `${r.path} ${r.title} ${r.declaration ?? ''}`.toLowerCase().includes(q)),
      );
      const areaCounts = new Map<string, number>();
      for (const r of pool) areaCounts.set(r.area, (areaCounts.get(r.area) ?? 0) + 1);
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({
        repo: REPO,
        branch: BRANCH,
        summary: {
          totalLeanFiles: cat.totalLeanFiles,
          areaCount: areaCounts.size,
          comparatorChallengeCount: cat.comparatorChallengeCount,
          oaiTopModulesCount: cat.oaiTopModulesCount,
          formalizedPapersCount: cat.formalizedPapersCount,
          formalizedDeclarationsCount: cat.formalizedDeclarationsCount,
        },
        areaStats: [...areaCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 40)
          .map(([a, n]) => ({ area: a, fileCount: n, sha: crypto.createHash('sha256').update(a).digest('hex').slice(0, 8) })),
        totalMatched: matched.length,
        offset,
        limit,
        items: matched.slice(offset, offset + limit),
      });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'openai/math catalog unavailable' });
    }
  });

  router.get('/file', limiter, async (req, res) => {
    const p = req.query.path;
    if (!isSafeLeanPath(p)) {
      res.status(400).json({ error: 'Send a .lean path inside the lean/ library.' });
      return;
    }
    try {
      const r = await fetcher(`${RAW}/lean/${p}`, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) {
        res.status(r.status === 404 ? 404 : 502).json({ error: `Lean file not available (${r.status}).` });
        return;
      }
      const text = await r.text();
      if (text.length > MAX_FILE_BYTES) {
        res.status(413).json({ error: 'That Lean file is too large to analyze here.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json(analyzeLeanFile(p, text));
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Lean file unavailable' });
    }
  });

  return router;
}
