export class GitHubApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code: string, actionHint?: string }} details
   */
  constructor(message, { status = 0, code, actionHint = "" }) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
    this.actionHint = actionHint;
  }
}

const REST_BASE_URL = "https://api.github.com";
const GRAPHQL_ENDPOINT = "https://api.github.com/graphql";

const GRAPHQL_REPOS_QUERY = `
  query UserTimelineRepos($login: String!, $cursor: String) {
    user(login: $login) {
      login
      name
      avatarUrl
      url
      repositories(
        first: 100
        after: $cursor
        privacy: PUBLIC
        orderBy: { field: CREATED_AT, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          createdAt
          description
          url
          isFork
          stargazerCount
          forkCount
          primaryLanguage {
            name
            color
          }
        }
      }
    }
  }
`;

/**
 * Parses GitHub's Link response header to find the `rel="next"` URL.
 *
 * @param {string | null} linkHeader
 * @returns {string | null}
 */
export function parseNextLinkHeader(linkHeader) {
  if (!linkHeader) return null;
  const parts = linkHeader.split(",");
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) {
      return match[1];
    }
  }
  return null;
}

/**
 * Translates HTTP error responses (404, 403 rate-limits, 401, etc.)
 * into structured GitHubApiError instances.
 *
 * @param {Response} response
 * @param {string} username
 */
function buildHttpError(response, username) {
  if (response.status === 404) {
    return new GitHubApiError(
      `GitHub user "${username}" was not found (404 Not Found).`,
      {
        status: 404,
        code: "NOT_FOUND",
        actionHint: "Check the spelling of the username and try again.",
      }
    );
  }

  if (response.status === 403 || response.status === 429) {
    const resetHeader = response.headers?.get?.("X-RateLimit-Reset");
    let resetHint = "Wait a few minutes or switch to GraphQL with a personal access token.";
    if (resetHeader) {
      const resetDate = new Date(Number(resetHeader) * 1000);
      if (!Number.isNaN(resetDate.getTime())) {
        resetHint = `Rate limit resets at ${resetDate.toLocaleTimeString()}. You can also provide a GitHub token to increase your limit.`;
      }
    }

    return new GitHubApiError(
      `GitHub API rate limit exceeded (${response.status} Forbidden).`,
      {
        status: response.status,
        code: "RATE_LIMITED",
        actionHint: resetHint,
      }
    );
  }

  if (response.status === 401) {
    return new GitHubApiError(
      "Authentication failed (401 Unauthorized).",
      {
        status: 401,
        code: "UNAUTHORIZED",
        actionHint: "Verify your GitHub Personal Access Token or clear it to use unauthenticated REST v3.",
      }
    );
  }

  return new GitHubApiError(
    `GitHub API returned an unexpected status (${response.status}).`,
    {
      status: response.status,
      code: "HTTP_ERROR",
      actionHint: "Please try again in a moment.",
    }
  );
}

/**
 * Fetches public repositories using GitHub REST API v3 with automated pagination.
 *
 * @param {string} username
 * @param {{ fetchImpl?: typeof fetch, token?: string, maxPages?: number }} [options]
 * @returns {Promise<{ protocol: string, profile: object, repositories: Array<object>, pagesFetched: number }>}
 */
export async function fetchRepositoriesRest(username, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const token = options.token?.trim() || "";
  const maxPages = options.maxPages ?? 10;

  const headers = {
    Accept: "application/vnd.github+json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let nextUrl = `${REST_BASE_URL}/users/${encodeURIComponent(username)}/repos?sort=created&direction=desc&per_page=100&type=owner`;
  const repositories = [];
  let pagesFetched = 0;
  let profile = {
    login: username,
    avatarUrl: "",
    url: `https://github.com/${encodeURIComponent(username)}`,
  };

  while (nextUrl && pagesFetched < maxPages) {
    let response;
    try {
      response = await fetchImpl(nextUrl, { headers });
    } catch {
      throw new GitHubApiError(
        "Unable to reach GitHub API. Check your network connection.",
        {
          code: "NETWORK_ERROR",
          actionHint: "Verify internet connectivity and try again.",
        }
      );
    }

    if (!response.ok) {
      throw buildHttpError(response, username);
    }

    const pageData = await response.json();
    pagesFetched += 1;

    if (Array.isArray(pageData)) {
      for (const repo of pageData) {
        if (repo.owner && !profile.avatarUrl) {
          profile = {
            login: repo.owner.login ?? username,
            avatarUrl: repo.owner.avatar_url ?? "",
            url: repo.owner.html_url ?? profile.url,
          };
        }

        repositories.push({
          name: repo.name,
          createdAt: repo.created_at,
          description: repo.description ?? "",
          primaryLanguage: repo.language ? { name: repo.language, color: null } : null,
          url: repo.html_url,
          isFork: Boolean(repo.fork),
          stargazerCount: repo.stargazers_count ?? 0,
          forkCount: repo.forks_count ?? 0,
        });
      }
    }

    const linkHeader = response.headers?.get?.("Link") ?? null;
    nextUrl = parseNextLinkHeader(linkHeader);
  }

  return {
    protocol: "rest",
    profile,
    repositories,
    pagesFetched,
  };
}

/**
 * Fetches public repositories using GitHub GraphQL API v4,
 * querying only required metadata nodes (name, createdAt, description, primaryLanguage).
 *
 * @param {string} username
 * @param {string} token
 * @param {{ fetchImpl?: typeof fetch, maxPages?: number }} [options]
 * @returns {Promise<{ protocol: string, profile: object, repositories: Array<object>, pagesFetched: number }>}
 */
export async function fetchRepositoriesGraphQL(username, token, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const cleanToken = token?.trim() || "";
  const maxPages = options.maxPages ?? 10;

  if (!cleanToken) {
    throw new GitHubApiError(
      "GitHub GraphQL API (v4) requires a Personal Access Token.",
      {
        status: 401,
        code: "TOKEN_REQUIRED",
        actionHint: "Paste a read-only GitHub PAT in the token field, or switch to REST API (v3).",
      }
    );
  }

  let cursor = null;
  let hasNextPage = true;
  let pagesFetched = 0;
  const repositories = [];
  let profile = null;

  while (hasNextPage && pagesFetched < maxPages) {
    let response;
    try {
      response = await fetchImpl(GRAPHQL_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${cleanToken}`,
        },
        body: JSON.stringify({
          query: GRAPHQL_REPOS_QUERY,
          variables: { login: username, cursor },
        }),
      });
    } catch {
      throw new GitHubApiError(
        "Unable to reach GitHub GraphQL API. Check your network connection.",
        {
          code: "NETWORK_ERROR",
          actionHint: "Verify internet connectivity and try again.",
        }
      );
    }

    if (!response.ok) {
      throw buildHttpError(response, username);
    }

    const payload = await response.json();
    pagesFetched += 1;

    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      const notFound = payload.errors.some((err) => err.type === "NOT_FOUND");
      if (notFound) {
        throw new GitHubApiError(
          `GitHub user "${username}" was not found (404 Not Found).`,
          {
            status: 404,
            code: "NOT_FOUND",
            actionHint: "Check the spelling of the username and try again.",
          }
        );
      }

      throw new GitHubApiError(payload.errors[0].message || "GraphQL query error.", {
        code: "GRAPHQL_ERROR",
        actionHint: "Check your token permissions or switch to REST API (v3).",
      });
    }

    const user = payload?.data?.user;
    if (!user) {
      throw new GitHubApiError(
        `GitHub user "${username}" was not found (404 Not Found).`,
        {
          status: 404,
          code: "NOT_FOUND",
          actionHint: "Check the spelling of the username and try again.",
        }
      );
    }

    if (!profile) {
      profile = {
        login: user.login,
        name: user.name ?? "",
        avatarUrl: user.avatarUrl ?? "",
        url: user.url ?? `https://github.com/${encodeURIComponent(user.login)}`,
      };
    }

    const nodes = user.repositories?.nodes ?? [];
    for (const node of nodes) {
      repositories.push({
        name: node.name,
        createdAt: node.createdAt,
        description: node.description ?? "",
        primaryLanguage: node.primaryLanguage ?? null,
        url: node.url,
        isFork: Boolean(node.isFork),
        stargazerCount: node.stargazerCount ?? 0,
        forkCount: node.forkCount ?? 0,
      });
    }

    hasNextPage = Boolean(user.repositories?.pageInfo?.hasNextPage);
    cursor = user.repositories?.pageInfo?.endCursor ?? null;
  }

  return {
    protocol: "graphql",
    profile,
    repositories,
    pagesFetched,
  };
}
