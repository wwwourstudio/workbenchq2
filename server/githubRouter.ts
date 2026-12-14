import crypto from 'node:crypto';
import express from 'express';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getRedirectUri,
  getSessionEntry,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
  updateSessionUser,
  type GitHubSessionUser,
} from './oauthHelpers.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_SCOPE = 'read:user repo';

const MAX_FILE_BYTES = 250_000; // 250 KB cap for safe chat/QASM/Lean execution
const MAX_TREE_ITEMS = 400;

const RUNNABLE_EXTENSIONS = new Set([
  '.qasm',
  '.qasm3',
  '.lean',
  '.py',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.wgsl',
  '.json',
  '.csv',
  '.md',
  '.txt',
  '.yml',
  '.yaml',
  '.toml',
  '.rs',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.sh',
]);

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function isValidOwner(value: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(value);
}

function isValidRepo(value: string): boolean {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(value) && value !== '.' && value !== '..';
}

function isValidRef(value: string): boolean {
  return /^[A-Za-z0-9_./-]{1,120}$/.test(value) && !value.includes('..') && !value.startsWith('/');
}

function isValidRepoPath(value: string): boolean {
  if (!value || value.length > 300) return false;
  if (value.startsWith('/') || value.endsWith('/') || value.includes('\\')) return false;
  if (value.includes('..') || /[\u0000-\u001f\u007f]/.test(value)) return false;
  return true;
}

function getFileExtension(filePath: string): string {
  const idx = filePath.lastIndexOf('.');
  if (idx < 0) return '';
  return filePath.slice(idx).toLowerCase();
}

function buildGitHubHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'WorkBenchQ-Studio',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function fetchGitHubUser(token: string): Promise<GitHubSessionUser | null> {
  try {
    const resp = await fetch(`${GITHUB_API_BASE}/user`, {
      headers: buildGitHubHeaders(token),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      login?: string;
      name?: string | null;
      avatar_url?: string | null;
    };
    if (!data.login) return null;
    return {
      login: String(data.login).slice(0, 64),
      name: typeof data.name === 'string' ? data.name.slice(0, 100) : null,
      avatarUrl:
        typeof data.avatar_url === 'string' && data.avatar_url.startsWith('https://')
          ? data.avatar_url
          : null,
    };
  } catch {
    return null;
  }
}

export function createGitHubOAuthRouter(rateLimiter: express.RequestHandler): express.Router {
  const router = express.Router();

  // 1. Return GitHub authorization URL and set browser-bound state nonce cookie
  router.get('/api/auth/url', rateLimiter, (_req, res) => {
    const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
    const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim();
    if (!clientId || !clientSecret) {
      res.status(503).json({
        error: 'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets, or import any public owner/repo directly.',
        configured: false,
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      scope: GITHUB_SCOPE,
      state,
    });

    res.json({ url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
  });

  // 2. OAuth callback handler — register BOTH with and without trailing slash
  router.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
      return;
    }

    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: process.env['GITHUB_CLIENT_ID']?.trim() || '',
          client_secret: process.env['GITHUB_CLIENT_SECRET']?.trim() || '',
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
        signal: AbortSignal.timeout(10_000),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      const user = await fetchGitHubUser(tokenData.access_token);
      const sessionId = crypto.randomBytes(32).toString('hex');
      saveSessionToken(sessionId, tokenData.access_token, user);

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('GitHub OAuth callback error:', err);
      // Avoid 502/503/504 (intercepted by AI Studio Nginx proxy)
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'GitHub token exchange failed'));
    }
  });

  // 3. Connection status
  router.get(['/api/auth/status', '/api/github/status'], rateLimiter, async (req, res) => {
    const configured = Boolean(
      process.env['GITHUB_CLIENT_ID']?.trim() && process.env['GITHUB_CLIENT_SECRET']?.trim(),
    );
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const entry = getSessionEntry(sid);
    if (!entry) {
      res.json({ configured, connected: false, user: null });
      return;
    }
    let user = entry.user ?? null;
    if (!user) {
      user = await fetchGitHubUser(entry.accessToken);
      updateSessionUser(sid, user);
    }
    res.json({ configured, connected: true, user });
  });

  // 4. Logout / disconnect (Origin-validated CSRF defense for SameSite=None cookies)
  router.post(['/api/auth/logout', '/api/github/disconnect'], rateLimiter, (req, res) => {
    const reqHost = req.header('x-forwarded-host') || req.header('host');
    if (!isAllowedRequestOrigin(req.headers.origin, reqHost)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteSessionToken(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  // 5. List authenticated user's repositories
  router.get('/api/github/repos', rateLimiter, async (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const token = getSessionToken(sid);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub account to browse private and personal repositories.' });
      return;
    }

    try {
      const resp = await fetch(
        `${GITHUB_API_BASE}/user/repos?sort=updated&per_page=40&affiliation=owner,collaborator,organization_member`,
        { headers: buildGitHubHeaders(token), signal: AbortSignal.timeout(10_000) },
      );
      if (resp.status === 401) {
        deleteSessionToken(sid);
        res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
        res.status(401).json({ error: 'GitHub session expired. Please reconnect.' });
        return;
      }
      if (!resp.ok) {
        res.status(500).json({ error: `GitHub API returned status ${resp.status}.` });
        return;
      }

      const raw = (await resp.json()) as Array<{
        full_name?: string;
        name?: string;
        owner?: { login?: string };
        private?: boolean;
        default_branch?: string;
        description?: string | null;
        language?: string | null;
        updated_at?: string;
      }>;

      const repos = raw
        .filter((r) => r.full_name && r.owner?.login && r.name)
        .map((r) => ({
          fullName: String(r.full_name),
          owner: String(r.owner?.login),
          name: String(r.name),
          private: Boolean(r.private),
          defaultBranch: String(r.default_branch || 'main'),
          description: typeof r.description === 'string' ? r.description.slice(0, 180) : '',
          language: typeof r.language === 'string' ? r.language : null,
          updatedAt: typeof r.updated_at === 'string' ? r.updated_at : '',
        }));

      res.json({ repos });
    } catch (err) {
      console.error('GitHub repos list error:', err);
      res.status(500).json({ error: 'Unable to load GitHub repositories right now.' });
    }
  });

  // 6. List runnable/readable files in an authenticated or public repository
  router.get('/api/github/tree', rateLimiter, async (req, res) => {
    const owner = typeof req.query['owner'] === 'string' ? req.query['owner'].trim() : '';
    const repo = typeof req.query['repo'] === 'string' ? req.query['repo'].trim() : '';
    const requestedRef = typeof req.query['ref'] === 'string' ? req.query['ref'].trim() : '';

    if (!isValidOwner(owner) || !isValidRepo(repo)) {
      res.status(400).json({ error: 'Invalid GitHub owner or repository name.' });
      return;
    }
    if (requestedRef && !isValidRef(requestedRef)) {
      res.status(400).json({ error: 'Invalid branch or ref name.' });
      return;
    }

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const token = getSessionToken(sid);
    const headers = buildGitHubHeaders(token);

    try {
      let branch = requestedRef;
      let description = '';
      if (!branch) {
        const metaResp = await fetch(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
          { headers, signal: AbortSignal.timeout(10_000) },
        );
        if (metaResp.status === 404) {
          res.status(404).json({
            error: token
              ? `Repository ${owner}/${repo} was not found or is inaccessible.`
              : `Repository ${owner}/${repo} not found. Connect GitHub if this is a private repository.`,
          });
          return;
        }
        if (metaResp.status === 403) {
          res.status(429).json({
            error: 'GitHub API rate limit reached. Connect your GitHub account for higher limits.',
          });
          return;
        }
        if (!metaResp.ok) {
          res.status(500).json({ error: `Failed to inspect ${owner}/${repo} (HTTP ${metaResp.status}).` });
          return;
        }
        const meta = (await metaResp.json()) as {
          default_branch?: string;
          description?: string | null;
        };
        branch = meta.default_branch || 'main';
        description = typeof meta.description === 'string' ? meta.description.slice(0, 180) : '';
      }

      const treeResp = await fetch(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        { headers, signal: AbortSignal.timeout(10_000) },
      );
      if (!treeResp.ok) {
        res.status(treeResp.status === 404 ? 404 : 500).json({
          error: `Unable to read file tree for ${owner}/${repo}@${branch}.`,
        });
        return;
      }

      const treeData = (await treeResp.json()) as {
        truncated?: boolean;
        tree?: Array<{ path?: string; type?: string; size?: number }>;
      };

      const priorityScore = (filePath: string): number => {
        const ext = getFileExtension(filePath);
        if (ext === '.qasm' || ext === '.qasm3') return 0;
        if (ext === '.lean') return 1;
        if (ext === '.py' || ext === '.wgsl') return 2;
        if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.json') return 3;
        return 4;
      };

      const files = (treeData.tree ?? [])
        .filter((item) => {
          if (item.type !== 'blob' || typeof item.path !== 'string') return false;
          if (!isValidRepoPath(item.path)) return false;
          if (typeof item.size === 'number' && item.size > MAX_FILE_BYTES) return false;
          const ext = getFileExtension(item.path);
          return RUNNABLE_EXTENSIONS.has(ext);
        })
        .sort((a, b) => {
          const diff = priorityScore(a.path || '') - priorityScore(b.path || '');
          return diff !== 0 ? diff : (a.path || '').localeCompare(b.path || '');
        })
        .slice(0, MAX_TREE_ITEMS)
        .map((item) => ({
          path: item.path as string,
          size: typeof item.size === 'number' ? item.size : 0,
          ext: getFileExtension(item.path as string),
        }));

      res.json({
        owner,
        repo,
        fullName: `${owner}/${repo}`,
        ref: branch,
        description,
        truncated: Boolean(treeData.truncated),
        files,
      });
    } catch (err) {
      console.error('GitHub tree error:', err);
      res.status(500).json({ error: 'Unable to load repository files right now.' });
    }
  });

  // 7. Fetch a single UTF-8 file from GitHub to attach & run in Chat
  router.get('/api/github/file', rateLimiter, async (req, res) => {
    const owner = typeof req.query['owner'] === 'string' ? req.query['owner'].trim() : '';
    const repo = typeof req.query['repo'] === 'string' ? req.query['repo'].trim() : '';
    const filePath = typeof req.query['path'] === 'string' ? req.query['path'].trim() : '';
    const ref = typeof req.query['ref'] === 'string' ? req.query['ref'].trim() : '';

    if (!isValidOwner(owner) || !isValidRepo(repo) || !isValidRepoPath(filePath)) {
      res.status(400).json({ error: 'Invalid repository file reference.' });
      return;
    }
    if (ref && !isValidRef(ref)) {
      res.status(400).json({ error: 'Invalid branch or ref name.' });
      return;
    }

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const token = getSessionToken(sid);
    const encodedPath = filePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const querySuffix = ref ? `?ref=${encodeURIComponent(ref)}` : '';

    try {
      const resp = await fetch(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}${querySuffix}`,
        { headers: buildGitHubHeaders(token), signal: AbortSignal.timeout(10_000) },
      );

      if (resp.status === 404) {
        res.status(404).json({ error: 'File not found in repository.' });
        return;
      }
      if (!resp.ok) {
        res.status(500).json({ error: `Unable to fetch file from GitHub (HTTP ${resp.status}).` });
        return;
      }

      const data = (await resp.json()) as {
        type?: string;
        name?: string;
        path?: string;
        size?: number;
        encoding?: string;
        content?: string;
      };

      if (data.type !== 'file' || typeof data.content !== 'string') {
        res.status(400).json({ error: 'Selected path is not a readable text file.' });
        return;
      }
      if (typeof data.size === 'number' && data.size > MAX_FILE_BYTES) {
        res.status(413).json({
          error: `File exceeds the ${Math.round(MAX_FILE_BYTES / 1000)} KB limit for interactive execution.`,
        });
        return;
      }

      const decoded =
        data.encoding === 'base64'
          ? Buffer.from(data.content.replace(/\s+/g, ''), 'base64').toString('utf8')
          : data.content;

      if (decoded.includes('\u0000')) {
        res.status(415).json({ error: 'Binary files are not supported. Choose a text, QASM, Lean, or code file.' });
        return;
      }

      const trimmedContent = decoded.slice(0, MAX_FILE_BYTES);
      const lineCount = trimmedContent ? trimmedContent.split(/\r?\n/).length : 0;

      res.json({
        name: data.name || filePath.split('/').pop() || filePath,
        path: data.path || filePath,
        repoFullName: `${owner}/${repo}`,
        ref: ref || 'default',
        sizeBytes: Buffer.byteLength(trimmedContent, 'utf8'),
        lineCount,
        content: trimmedContent,
      });
    } catch (err) {
      console.error('GitHub file fetch error:', err);
      res.status(500).json({ error: 'Unable to fetch file content from GitHub.' });
    }
  });

  return router;
}
