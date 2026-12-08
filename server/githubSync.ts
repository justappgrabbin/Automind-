import { readGasRegistry, readGasStateSpace, readSelfUiConfig, saveSelfUiConfig } from './vmEngine.ts';

const REPO_PATTERN = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const BRANCH_PATTERN = /^[a-zA-Z0-9._/-]{1,80}$/;
const FILE_PATH_PATTERN = /^[a-zA-Z0-9._/-]{1,160}$/;

function validateGitHubParams(repo: string, branch: string, filePath: string): {
  owner: string;
  repoName: string;
  branch: string;
  filePath: string;
} {
  const cleanRepo = (repo || '').trim();
  if (!REPO_PATTERN.test(cleanRepo)) {
    throw new Error('Repository must be in "owner/repo" format.');
  }
  const cleanBranch = (branch || 'main').trim();
  if (!BRANCH_PATTERN.test(cleanBranch) || cleanBranch.includes('..')) {
    throw new Error('Invalid branch name.');
  }
  const cleanPath = (filePath || 'self_ui.json').trim().replace(/^\/+/, '');
  if (!FILE_PATH_PATTERN.test(cleanPath) || cleanPath.includes('..')) {
    throw new Error('Invalid file path inside repository.');
  }
  const [owner, repoName] = cleanRepo.split('/');
  return { owner, repoName, branch: cleanBranch, filePath: cleanPath };
}

function githubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LinuxVM-SelfEdit-Loop',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function checkGitHubUpdates(params: {
  repo: string;
  branch: string;
  filePath: string;
  token?: string;
  lastSyncedSha?: string | null;
}): Promise<{
  latestRemoteSha: string;
  latestCommitMessage: string;
  latestCommitDate: string;
  latestReleaseTag: string | null;
  hasUpdate: boolean;
}> {
  const { owner, repoName, branch } = validateGitHubParams(params.repo, params.branch, params.filePath);
  const headers = githubHeaders(params.token);

  const commitUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/commits/${encodeURIComponent(branch)}`;
  const commitRes = await fetch(commitUrl, { headers });
  if (!commitRes.ok) {
    const body = await commitRes.text().catch(() => '');
    throw new Error(`GitHub commit check failed (${commitRes.status}): ${body.slice(0, 200)}`);
  }
  const commitData = (await commitRes.json()) as {
    sha?: string;
    commit?: { message?: string; committer?: { date?: string } };
  };

  let latestReleaseTag: string | null = null;
  try {
    const relUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/releases/latest`;
    const relRes = await fetch(relUrl, { headers });
    if (relRes.ok) {
      const relData = (await relRes.json()) as { tag_name?: string };
      latestReleaseTag = relData.tag_name || null;
    }
  } catch {
    // Releases are optional
  }

  const latestRemoteSha = commitData.sha || '';
  const hasUpdate = Boolean(latestRemoteSha && params.lastSyncedSha && latestRemoteSha !== params.lastSyncedSha);

  return {
    latestRemoteSha,
    latestCommitMessage: commitData.commit?.message?.split('\n')[0] || 'Latest commit',
    latestCommitDate: commitData.commit?.committer?.date || new Date().toISOString(),
    latestReleaseTag,
    hasUpdate,
  };
}

export async function pushSelfUiToGitHub(params: {
  repo: string;
  branch: string;
  filePath: string;
  token: string;
  commitMessage?: string;
  includeGasConfig?: boolean;
}): Promise<{
  commitSha: string;
  htmlUrl: string;
  pushedFiles: string[];
}> {
  if (!params.token || !params.token.trim()) {
    throw new Error('A GitHub Personal Access Token (contents:write) is required to push live edits.');
  }
  const { owner, repoName, branch, filePath } = validateGitHubParams(params.repo, params.branch, params.filePath);
  const headers = {
    ...githubHeaders(params.token),
    'Content-Type': 'application/json',
  };

  const selfUi = readSelfUiConfig();
  const filesToPush: Array<{ path: string; content: string }> = [
    { path: filePath, content: JSON.stringify(selfUi, null, 2) },
  ];

  if (params.includeGasConfig) {
    const baseDir = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '';
    const prefix = baseDir ? `${baseDir}/` : '';
    filesToPush.push({
      path: `${prefix}gas_registry.json`,
      content: JSON.stringify({ apps: readGasRegistry() }, null, 2),
    });
    filesToPush.push({
      path: `${prefix}gas_state_space.json`,
      content: JSON.stringify(readGasStateSpace(), null, 2),
    });
  }

  let latestCommitSha = '';
  let latestHtmlUrl = `https://github.com/${owner}/${repoName}`;
  const pushedFiles: string[] = [];

  for (const file of filesToPush) {
    const encodedPath = file.path
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/contents/${encodedPath}`;

    let existingSha: string | undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const existingData = (await getRes.json()) as { sha?: string };
      existingSha = existingData.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: params.commitMessage?.trim() || `LinuxVM live self-edit: update ${file.path}`,
        content: Buffer.from(file.content, 'utf8').toString('base64'),
        branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errBody = await putRes.text().catch(() => '');
      throw new Error(`GitHub push failed for ${file.path} (${putRes.status}): ${errBody.slice(0, 220)}`);
    }

    const putData = (await putRes.json()) as {
      commit?: { sha?: string; html_url?: string };
    };
    latestCommitSha = putData.commit?.sha || latestCommitSha;
    latestHtmlUrl = putData.commit?.html_url || latestHtmlUrl;
    pushedFiles.push(file.path);
  }

  return {
    commitSha: latestCommitSha,
    htmlUrl: latestHtmlUrl,
    pushedFiles,
  };
}

export async function pullSelfUiFromGitHub(params: {
  repo: string;
  branch: string;
  filePath: string;
  token?: string;
}): Promise<{
  config: ReturnType<typeof saveSelfUiConfig>;
  commitSha: string;
  commitMessage: string;
}> {
  const { owner, repoName, branch, filePath } = validateGitHubParams(params.repo, params.branch, params.filePath);
  const headers = githubHeaders(params.token);

  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const contentUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

  const res = await fetch(contentUrl, { headers });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`GitHub pull failed (${res.status}): ${errBody.slice(0, 220)}`);
  }

  const data = (await res.json()) as { content?: string; encoding?: string };
  if (!data.content) {
    throw new Error(`File '${filePath}' did not return decodable content.`);
  }
  const decoded = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
  const parsed = JSON.parse(decoded);
  const saved = saveSelfUiConfig(parsed, 'github');

  const check = await checkGitHubUpdates({
    repo: params.repo,
    branch: params.branch,
    filePath: params.filePath,
    token: params.token,
    lastSyncedSha: null,
  });

  return {
    config: saved,
    commitSha: check.latestRemoteSha,
    commitMessage: check.latestCommitMessage,
  };
}
