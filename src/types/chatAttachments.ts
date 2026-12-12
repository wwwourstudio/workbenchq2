export type RunnableFileKind = 'qasm' | 'lean' | 'code' | 'data';

export interface ChatRunnableFileAttachment {
  id: string;
  name: string;
  source: 'upload' | 'github';
  repoFullName?: string;
  path?: string;
  language: string;
  kind: RunnableFileKind;
  sizeBytes: number;
  lineCount: number;
  content: string;
}

export const ACCEPTED_UPLOAD_EXTENSIONS =
  '.qasm,.qasm3,.lean,.py,.ts,.tsx,.js,.jsx,.mjs,.wgsl,.json,.csv,.md,.txt,.yml,.yaml,.toml,.rs,.c,.cpp,.h,.sh';

export const MAX_ATTACHED_FILES = 6;
export const MAX_UPLOAD_BYTES = 250_000;

export function detectFileLanguage(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.qasm') || lower.endsWith('.qasm3')) return 'qasm';
  if (lower.endsWith('.lean')) return 'lean4';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.wgsl')) return 'wgsl';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
  if (lower.endsWith('.toml')) return 'toml';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.c') || lower.endsWith('.cpp') || lower.endsWith('.h') || lower.endsWith('.hpp')) {
    return 'cpp';
  }
  if (lower.endsWith('.sh')) return 'shell';
  return 'text';
}

export function detectRunnableFileKind(fileName: string, content: string): RunnableFileKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.qasm') || lower.endsWith('.qasm3') || /OPENQASM\s+[23]/i.test(content)) {
    return 'qasm';
  }
  if (lower.endsWith('.lean') || /\btheorem\s+[A-Za-z0-9_]+/.test(content)) {
    return 'lean';
  }
  if (lower.endsWith('.json') || lower.endsWith('.csv') || lower.endsWith('.md') || lower.endsWith('.txt')) {
    return 'data';
  }
  return 'code';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function readLocalFilesForChat(
  files: FileList | File[],
  existingCount: number,
): Promise<{ accepted: ChatRunnableFileAttachment[]; errors: string[] }> {
  const list = Array.from(files);
  const accepted: ChatRunnableFileAttachment[] = [];
  const errors: string[] = [];
  const remainingSlots = Math.max(0, MAX_ATTACHED_FILES - existingCount);

  if (remainingSlots === 0) {
    errors.push(`Maximum ${MAX_ATTACHED_FILES} files attached. Remove one to add more.`);
    return { accepted, errors };
  }

  for (const file of list.slice(0, remainingSlots)) {
    if (file.size > MAX_UPLOAD_BYTES) {
      errors.push(`${file.name} exceeds the 250 KB limit.`);
      continue;
    }
    try {
      const text = await file.text();
      if (text.includes('\u0000')) {
        errors.push(`${file.name} appears to be a binary file and cannot be executed in chat.`);
        continue;
      }
      const trimmed = text.slice(0, MAX_UPLOAD_BYTES);
      const lineCount = trimmed ? trimmed.split(/\r?\n/).length : 0;
      accepted.push({
        id: `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        source: 'upload',
        language: detectFileLanguage(file.name),
        kind: detectRunnableFileKind(file.name, trimmed),
        sizeBytes: file.size,
        lineCount,
        content: trimmed,
      });
    } catch {
      errors.push(`Could not read ${file.name}.`);
    }
  }

  if (list.length > remainingSlots) {
    errors.push(`Only ${remainingSlots} additional file${remainingSlots === 1 ? '' : 's'} could be added (max ${MAX_ATTACHED_FILES}).`);
  }

  return { accepted, errors };
}

export function parseGitHubRepoInput(raw: string): { owner: string; repo: string } | null {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) return null;
  const urlMatch = cleaned.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100})(?:\.git)?(?:\/.*)?$/i,
  );
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2].replace(/\.git$/i, '') };
  }
  const shortMatch = cleaned.match(
    /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100})$/,
  );
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2].replace(/\.git$/i, '') };
  }
  return null;
}
