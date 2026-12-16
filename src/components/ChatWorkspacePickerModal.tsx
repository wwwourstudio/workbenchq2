import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  FileCode2,
  FolderGit2,
  GitBranch,
  Github,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ACCEPTED_UPLOAD_EXTENSIONS,
  ChatRunnableFileAttachment,
  MAX_ATTACHED_FILES,
  detectFileLanguage,
  detectRunnableFileKind,
  formatFileSize,
  parseGitHubRepoInput,
  readLocalFilesForChat,
} from '../types/chatAttachments';

interface GitHubUser {
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

interface GitHubRepoSummary {
  fullName: string;
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  description: string;
  language: string | null;
  updatedAt: string;
}

interface GitHubTreeFile {
  path: string;
  size: number;
  ext: string;
}

interface ActiveRepoTree {
  owner: string;
  repo: string;
  fullName: string;
  ref: string;
  description: string;
  files: GitHubTreeFile[];
}

export interface ChatWorkspacePickerModalProps {
  open: boolean;
  initialTab: 'upload' | 'github';
  attachedFiles: ChatRunnableFileAttachment[];
  onClose: () => void;
  onAddFiles: (files: ChatRunnableFileAttachment[]) => void;
  onRemoveFile: (id: string) => void;
  onRunFilesNow?: (files: ChatRunnableFileAttachment[]) => void;
}

function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export const ChatWorkspacePickerModal: React.FC<ChatWorkspacePickerModalProps> = ({
  open,
  initialTab,
  attachedFiles,
  onClose,
  onAddFiles,
  onRemoveFile,
  onRunFilesNow,
}) => {
  const [activeTab, setActiveTab] = useState<'upload' | 'github'>(initialTab);
  const [dragActive, setDragActive] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);

  // GitHub OAuth & Repo Browser state
  const [ghLoadingStatus, setGhLoadingStatus] = useState(false);
  const [ghConfigured, setGhConfigured] = useState(true);
  const [ghConnected, setGhConnected] = useState(false);
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [ghConnecting, setGhConnecting] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);

  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [publicRepoInput, setPublicRepoInput] = useState('');

  const [activeTree, setActiveTree] = useState<ActiveRepoTree | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setUploadErrors([]);
      setGhError(null);
    }
  }, [open, initialTab]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadRepos = useCallback(async () => {
    setReposLoading(true);
    setGhError(null);
    try {
      const resp = await fetch('/api/github/repos', { credentials: 'include' });
      const data = (await resp.json().catch(() => ({}))) as {
        repos?: GitHubRepoSummary[];
        error?: string;
      };
      if (!resp.ok) {
        if (resp.status === 401) {
          setGhConnected(false);
          setGhUser(null);
          setRepos([]);
        }
        setGhError(data.error || 'Could not load repositories.');
        return;
      }
      setRepos(Array.isArray(data.repos) ? data.repos : []);
    } catch {
      setGhError('Network error while loading GitHub repositories.');
    } finally {
      setReposLoading(false);
    }
  }, []);

  const refreshGitHubStatus = useCallback(async () => {
    setGhLoadingStatus(true);
    try {
      const resp = await fetch('/api/github/status', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        configured?: boolean;
        connected?: boolean;
        user?: GitHubUser | null;
      };
      setGhConfigured(data.configured !== false);
      const isConn = Boolean(data.connected);
      setGhConnected(isConn);
      setGhUser(data.user ?? null);
      if (isConn) {
        void loadRepos();
      }
    } catch {
      // Non-fatal; user can retry or use public repo input
    } finally {
      setGhLoadingStatus(false);
    }
  }, [loadRepos]);

  useEffect(() => {
    if (!open) return;
    void refreshGitHubStatus();
  }, [open, refreshGitHubStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setGhConnecting(false);
        setGhError(null);
        void refreshGitHubStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setGhConnecting(false);
        setGhError(
          typeof event.data?.error === 'string'
            ? event.data.error
            : 'GitHub authentication failed.',
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [refreshGitHubStatus, stopPolling]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleConnectGitHub = async () => {
    setGhError(null);
    setGhConnecting(true);
    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
        configured?: boolean;
      };
      if (!resp.ok || !data.url) {
        if (data.configured === false) setGhConfigured(false);
        setGhConnecting(false);
        setGhError(data.error || 'Unable to start GitHub connection.');
        return;
      }

      const popup = window.open(data.url, 'workbenchq_github_oauth', 'width=600,height=720');
      if (!popup) {
        setGhConnecting(false);
        setGhError('Popup blocked. Allow popups for this tab to connect GitHub.');
        return;
      }
      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setGhConnecting(false);
        await refreshGitHubStatus();
      }, 500);
    } catch {
      setGhConnecting(false);
      setGhError('Failed to start GitHub OAuth flow.');
    }
  };

  const handleDisconnectGitHub = async () => {
    setGhError(null);
    try {
      await fetch('/api/github/disconnect', {
        method: 'POST',
        credentials: 'include',
      });
      setGhConnected(false);
      setGhUser(null);
      setRepos([]);
      setActiveTree(null);
    } catch {
      setGhError('Could not disconnect GitHub right now.');
    }
  };

  const openRepoTree = async (owner: string, repo: string, ref?: string) => {
    setTreeLoading(true);
    setGhError(null);
    setFileSearch('');
    try {
      const params = new URLSearchParams({ owner, repo });
      if (ref) params.set('ref', ref);
      const resp = await fetch(`/api/github/tree?${params.toString()}`, {
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as ActiveRepoTree & { error?: string };
      if (!resp.ok) {
        setGhError(data.error || `Unable to open ${owner}/${repo}.`);
        return;
      }
      setActiveTree(data);
    } catch {
      setGhError(`Network error while reading ${owner}/${repo}.`);
    } finally {
      setTreeLoading(false);
    }
  };

  const handleOpenPublicRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseGitHubRepoInput(publicRepoInput);
    if (!parsed) {
      setGhError('Enter a valid GitHub repo like owner/repo or https://github.com/owner/repo.');
      return;
    }
    void openRepoTree(parsed.owner, parsed.repo);
  };

  const handleAttachGitHubFile = async (file: GitHubTreeFile, runImmediately = false) => {
    if (!activeTree) return;
    if (attachedFiles.length >= MAX_ATTACHED_FILES) {
      setGhError(`Maximum ${MAX_ATTACHED_FILES} files attached. Remove one first.`);
      return;
    }
    const existing = attachedFiles.find(
      (a) => a.source === 'github' && a.repoFullName === activeTree.fullName && a.path === file.path,
    );
    if (existing) {
      if (runImmediately && onRunFilesNow) {
        onRunFilesNow([existing]);
        onClose();
      }
      return;
    }

    setLoadingFilePath(file.path);
    setGhError(null);
    try {
      const params = new URLSearchParams({
        owner: activeTree.owner,
        repo: activeTree.repo,
        path: file.path,
        ref: activeTree.ref,
      });
      const resp = await fetch(`/api/github/file?${params.toString()}`, {
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as {
        name?: string;
        path?: string;
        repoFullName?: string;
        sizeBytes?: number;
        lineCount?: number;
        content?: string;
        error?: string;
      };
      if (!resp.ok || typeof data.content !== 'string') {
        setGhError(data.error || `Unable to load ${file.path}.`);
        return;
      }

      const fileName = data.name || file.path.split('/').pop() || file.path;
      const attachment: ChatRunnableFileAttachment = {
        id: `gh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        source: 'github',
        repoFullName: data.repoFullName || activeTree.fullName,
        path: data.path || file.path,
        language: detectFileLanguage(fileName),
        kind: detectRunnableFileKind(fileName, data.content),
        sizeBytes: data.sizeBytes ?? data.content.length,
        lineCount: data.lineCount ?? data.content.split(/\r?\n/).length,
        content: data.content,
      };

      onAddFiles([attachment]);
      if (runImmediately && onRunFilesNow) {
        onRunFilesNow([attachment]);
        onClose();
      }
    } catch {
      setGhError(`Failed to fetch ${file.path} from GitHub.`);
    } finally {
      setLoadingFilePath(null);
    }
  };

  const handleLocalFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setUploadErrors([]);
    const { accepted, errors } = await readLocalFilesForChat(files, attachedFiles.length);
    if (errors.length > 0) setUploadErrors(errors);
    if (accepted.length > 0) onAddFiles(accepted);
  };

  const filteredRepos = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.language && r.language.toLowerCase().includes(q)),
    );
  }, [repos, repoSearch]);

  const filteredFiles = useMemo(() => {
    if (!activeTree) return [];
    const q = fileSearch.trim().toLowerCase();
    if (!q) return activeTree.files;
    return activeTree.files.filter((f) => f.path.toLowerCase().includes(q));
  }, [activeTree, fileSearch]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Connect GitHub or upload runnable files"
    >
      <div className="wb-lightbox-backdrop fixed inset-0" onClick={onClose} />

      <div className="wb-lightbox-surface relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border text-[#F4F5F7] shadow-2xl sm:max-h-[82dvh] sm:max-w-xl sm:rounded-2xl">
        <div aria-hidden="true" className="wb-modal-blur-a" />
        <div aria-hidden="true" className="wb-modal-blur-b" />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0D1018]/45 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0E1016] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === 'upload'
                  ? 'bg-[#232734] text-white'
                  : 'text-[#8E93A2] hover:text-white'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Files</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('github')}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === 'github'
                  ? 'bg-[#232734] text-white'
                  : 'text-[#8E93A2] hover:text-white'
              }`}
            >
              <Github className="h-3.5 w-3.5" />
              <span>GitHub</span>
              {ghConnected && <Check className="h-3 w-3 text-emerald-400" />}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8E93A2] transition-colors hover:bg-white/[0.06] hover:text-white"
            aria-label="Close file and GitHub picker"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {activeTab === 'upload' ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  void handleLocalFiles(e.dataTransfer.files);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${
                  dragActive
                    ? 'border-line-strong bg-tint'
                    : 'border-white/[0.16] bg-[#0F1118] hover:border-white/[0.28]'
                }`}
              >
                <Upload className="h-6 w-6 text-emphasis" />
                <p className="mt-2.5 text-sm font-medium text-white">
                  Drop files here to run in chat
                </p>
                <p className="mt-1 max-w-sm text-xs text-[#8E93A2]">
                  OpenQASM (`.qasm`), Lean 4 (`.lean`), Python, TypeScript, WGSL, JSON, CSV, or Markdown. Up to {MAX_ATTACHED_FILES} files, 250 KB each.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_UPLOAD_EXTENSIONS}
                  className="hidden"
                  onChange={(e) => {
                    void handleLocalFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-control px-4 text-xs font-semibold text-white transition-colors hover:bg-accent"
                >
                  <FileCode2 className="h-4 w-4" />
                  <span>Choose Files</span>
                </button>
              </div>

              {uploadErrors.length > 0 && (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {uploadErrors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}

              {attachedFiles.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs text-[#8E93A2]">
                    <span>
                      Attached ({attachedFiles.length}/{MAX_ATTACHED_FILES})
                    </span>
                    {onRunFilesNow && (
                      <button
                        type="button"
                        onClick={() => {
                          onRunFilesNow(attachedFiles);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 font-medium text-emphasis hover:text-white"
                      >
                        <Play className="h-3 w-3" />
                        <span>Run all in Chat</span>
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {attachedFiles.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0F1118] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                            <Code2 className="h-3.5 w-3.5 shrink-0 text-emphasis" />
                            <span className="truncate">{file.name}</span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#8E93A2]">
                            {file.source === 'github' && file.repoFullName
                              ? `${file.repoFullName} · `
                              : ''}
                            {file.language} · {file.lineCount} lines · {formatFileSize(file.sizeBytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveFile(file.id)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#8E93A2] hover:bg-white/[0.06] hover:text-rose-400"
                          aria-label={`Remove ${file.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Connection Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.09] bg-[#0F1118] p-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {ghUser?.avatarUrl ? (
                    <img
                      src={ghUser.avatarUrl}
                      alt={ghUser.login}
                      className="h-8 w-8 rounded-full border border-white/15 object-cover"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-white">
                      <Github className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">
                      {ghConnected
                        ? ghUser
                          ? `Connected as @${ghUser.login}`
                          : 'GitHub connected'
                        : 'Connect GitHub account'}
                    </div>
                    <div className="truncate text-[11px] text-[#8E93A2]">
                      {ghConnected
                        ? 'Browse public & private repositories to run files in chat'
                        : ghConfigured
                        ? 'OAuth popup for private repos, or paste any public repo below'
                        : 'Paste any public repo below, or configure GitHub OAuth secrets'}
                    </div>
                  </div>
                </div>

                {ghConnected ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadRepos()}
                      disabled={reposLoading}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.1] bg-[#161922] text-[#C6CBD8] hover:text-white disabled:opacity-50"
                      title="Refresh repositories"
                      aria-label="Refresh repositories"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${reposLoading ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectGitHub()}
                      className="min-h-[36px] rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#C6CBD8] hover:border-rose-400/40 hover:text-rose-300"
                    >
                      Disconnect
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleConnectGitHub()}
                    disabled={ghConnecting || ghLoadingStatus}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-control px-3.5 text-xs font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60"
                  >
                    {ghConnecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Github className="h-3.5 w-3.5" />
                    )}
                    <span>{ghConnecting ? 'Connecting…' : 'Connect GitHub'}</span>
                  </button>
                )}
              </div>

              {/* Public Repo Quick Loader */}
              <form onSubmit={handleOpenPublicRepo} className="flex gap-2">
                <div className="relative flex-1">
                  <FolderGit2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767B8A]" />
                  <input
                    type="text"
                    value={publicRepoInput}
                    onChange={(e) => setPublicRepoInput(e.target.value)}
                    placeholder="Load any repo: owner/repo or GitHub URL"
                    className="min-h-[42px] w-full rounded-lg border border-white/[0.1] bg-[#0E1016] pl-9 pr-3 text-xs text-white placeholder-[#767B8A] focus:border-accent/65 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={treeLoading || !publicRepoInput.trim()}
                  className="min-h-[42px] shrink-0 rounded-lg border border-white/[0.12] bg-[#1C202B] px-3.5 text-xs font-medium text-white transition-colors hover:border-accent/60 disabled:opacity-50"
                >
                  {treeLoading ? 'Loading…' : 'Open'}
                </button>
              </form>

              {ghError && (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {ghError}
                </div>
              )}

              {/* Active Repository File Tree */}
              {activeTree ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTree(null)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[#B8BECD] hover:bg-white/[0.06] hover:text-white"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-white">
                      <span className="truncate font-semibold">{activeTree.fullName}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#8E93A2]">
                        <GitBranch className="h-3 w-3" />
                        {activeTree.ref}
                      </span>
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767B8A]" />
                    <input
                      type="text"
                      value={fileSearch}
                      onChange={(e) => setFileSearch(e.target.value)}
                      placeholder={`Filter ${activeTree.files.length} runnable files (.qasm, .lean, .py, .ts)…`}
                      className="min-h-[38px] w-full rounded-lg border border-white/[0.09] bg-[#0E1016] pl-8 pr-3 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
                    />
                  </div>

                  <div className="max-h-[260px] space-y-1 overflow-y-auto pr-0.5">
                    {filteredFiles.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#8E93A2]">
                        No matching text, QASM, Lean, or code files found in this repo.
                      </p>
                    ) : (
                      filteredFiles.map((file) => {
                        const alreadyAttached = attachedFiles.some(
                          (a) =>
                            a.source === 'github' &&
                            a.repoFullName === activeTree.fullName &&
                            a.path === file.path,
                        );
                        const isBusy = loadingFilePath === file.path;
                        return (
                          <div
                            key={file.path}
                            className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0F1118] px-3 py-2 hover:border-white/[0.14]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-mono text-xs text-[#E8EAF0]">
                                {file.path}
                              </div>
                              <div className="mt-0.5 font-mono text-[10px] text-[#7D8291]">
                                {formatFileSize(file.size)}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy || alreadyAttached}
                                onClick={() => void handleAttachGitHubFile(file, false)}
                                className={`min-h-[34px] rounded-md border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                                  alreadyAttached
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                    : 'border-white/[0.1] bg-[#171A24] text-[#D8DCE6] hover:border-white/25 hover:text-white'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : alreadyAttached ? (
                                  'Attached'
                                ) : (
                                  'Attach'
                                )}
                              </button>
                              {onRunFilesNow && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleAttachGitHubFile(file, true)}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-control px-2.5 text-[11px] font-semibold text-white whitespace-nowrap hover:bg-accent disabled:opacity-50"
                                >
                                  <Play className="h-3 w-3" />
                                  <span>Run</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : ghConnected ? (
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767B8A]" />
                    <input
                      type="text"
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder="Filter your GitHub repositories…"
                      className="min-h-[38px] w-full rounded-lg border border-white/[0.09] bg-[#0E1016] pl-8 pr-3 text-xs text-white placeholder-[#767B8A] focus:border-accent/60 focus:outline-none"
                    />
                  </div>
                  <div className="max-h-[250px] space-y-1.5 overflow-y-auto pr-0.5">
                    {reposLoading ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#8E93A2]">
                        <Loader2 className="h-4 w-4 animate-spin text-emphasis" />
                        <span>Loading repositories…</span>
                      </div>
                    ) : filteredRepos.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#8E93A2]">
                        No repositories match your filter.
                      </p>
                    ) : (
                      filteredRepos.map((repo) => (
                        <button
                          key={repo.fullName}
                          type="button"
                          onClick={() => void openRepoTree(repo.owner, repo.name, repo.defaultBranch)}
                          className="flex w-full items-start justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#0F1118] px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-[#161923]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                              {repo.private && (
                                <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                              )}
                              <span className="truncate">{repo.fullName}</span>
                            </div>
                            {repo.description && (
                              <p className="mt-0.5 truncate text-[11px] text-[#8E93A2]">
                                {repo.description}
                              </p>
                            )}
                          </div>
                          {repo.language && (
                            <span className="shrink-0 font-mono text-[10.5px] text-[#989EAE]">
                              {repo.language}
                            </span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.07] bg-[#0F1118]/70 px-4 py-5 text-center text-xs text-[#8E93A2]">
                  Connect GitHub above to browse private repos, or enter any public repository (for example, <span className="font-mono text-[#D8DCE6]">Qiskit/qiskit</span>) to pull and run files directly.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#11131B] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <span className="font-mono text-[11px] text-[#8E93A2]">
            {attachedFiles.length} file{attachedFiles.length === 1 ? '' : 's'} attached
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-lg bg-white/[0.09] px-4 text-xs font-medium text-white transition-colors hover:bg-white/[0.15]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
