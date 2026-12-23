import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { validateGitHubUsername } from "../src/validation.js";
import {
  parseIsoToUnixEpoch,
  sortRepositoriesChronologically,
  computeAnnualDensity,
  computeLanguageBreakdown,
  computePortfolioStats,
  groupRepositoriesByYear,
  TimelineCache,
} from "../src/timeline.js";
import {
  parseNextLinkHeader,
  fetchRepositoriesRest,
  fetchRepositoriesGraphQL,
  GitHubApiError,
} from "../src/api.js";

describe("validateGitHubUsername", () => {
  it("accepts valid GitHub usernames", () => {
    assert.deepEqual(validateGitHubUsername("octocat"), {
      valid: true,
      username: "octocat",
      error: null,
    });
    assert.equal(validateGitHubUsername("  aasim-dev-01 ").valid, true);
    assert.equal(validateGitHubUsername("a").valid, true);
  });

  it("rejects empty, overly long, or malformed usernames", () => {
    assert.equal(validateGitHubUsername("").valid, false);
    assert.equal(validateGitHubUsername("-leading").valid, false);
    assert.equal(validateGitHubUsername("trailing-").valid, false);
    assert.equal(validateGitHubUsername("double--hyphen").valid, false);
    assert.equal(validateGitHubUsername("bad_underscore").valid, false);
    assert.equal(validateGitHubUsername("a".repeat(40)).valid, false);
  });
});

describe("Chronological sorting and Annual Density aggregation", () => {
  const sampleRepos = [
    { name: "alpha", createdAt: "2022-03-15T10:00:00Z" },
    { name: "beta", createdAt: "2024-11-01T12:30:00Z" },
    { name: "gamma", createdAt: "2024-01-10T08:15:00Z" },
    { name: "delta", createdAt: "2023-07-20T00:00:00Z" },
  ];

  it("parses ISO 8601 strings to Unix Epoch integers", () => {
    assert.equal(parseIsoToUnixEpoch("2024-01-01T00:00:00Z"), 1704067200);
    assert.equal(parseIsoToUnixEpoch("invalid"), 0);
  });

  it("sorts repositories descending by creation epoch", () => {
    const sorted = sortRepositoriesChronologically(sampleRepos);
    assert.deepEqual(
      sorted.map((r) => r.name),
      ["beta", "gamma", "delta", "alpha"]
    );
  });

  it("computes Annual Density f(Year) -> sum of repositories", () => {
    const sorted = sortRepositoriesChronologically(sampleRepos);
    const density = computeAnnualDensity(sorted);
    assert.deepEqual(density, [
      { year: 2024, count: 2 },
      { year: 2023, count: 1 },
      { year: 2022, count: 1 },
    ]);
  });

  it("groups repositories by year descending", () => {
    const sorted = sortRepositoriesChronologically(sampleRepos);
    const groups = groupRepositoriesByYear(sorted);
    assert.equal(groups.length, 3);
    assert.equal(groups[0].year, 2024);
    assert.equal(groups[0].repositories.length, 2);
  });

  it("caches and clears timeline results", () => {
    const cache = new TimelineCache();
    cache.set("rest", "Octocat", { totalRepos: 5 });
    assert.deepEqual(cache.get("rest", "octocat"), { totalRepos: 5 });
    cache.clear();
    assert.equal(cache.get("rest", "octocat"), null);
  });

  it("computes language breakdown and portfolio KPI stats", () => {
    const repos = sortRepositoriesChronologically([
      {
        name: "a",
        createdAt: "2024-01-01T00:00:00Z",
        isFork: false,
        stargazerCount: 12,
        forkCount: 3,
        primaryLanguage: { name: "TypeScript", color: "#3178c6" },
      },
      {
        name: "b",
        createdAt: "2024-06-01T00:00:00Z",
        isFork: true,
        stargazerCount: 4,
        forkCount: 1,
        primaryLanguage: { name: "TypeScript", color: "#3178c6" },
      },
      {
        name: "c",
        createdAt: "2023-05-01T00:00:00Z",
        isFork: false,
        stargazerCount: 8,
        forkCount: 2,
        primaryLanguage: { name: "Python", color: null },
      },
    ]);

    const breakdown = computeLanguageBreakdown(repos);
    assert.equal(breakdown.length, 2);
    assert.equal(breakdown[0].language, "TypeScript");
    assert.equal(breakdown[0].count, 2);
    assert.equal(breakdown[0].percentage, 66.7);

    const stats = computePortfolioStats(repos);
    assert.deepEqual(stats, {
      totalRepos: 3,
      originalRepos: 2,
      totalStars: 24,
      totalForks: 6,
      activeYears: 2,
    });
  });
});

describe("Dual-Protocol API Integration Layer", () => {
  it("parses Link header for rel=next", () => {
    const header =
      '<https://api.github.com/users/octocat/repos?page=2>; rel="next", <https://api.github.com/users/octocat/repos?page=4>; rel="last"';
    assert.equal(
      parseNextLinkHeader(header),
      "https://api.github.com/users/octocat/repos?page=2"
    );
    assert.equal(parseNextLinkHeader(null), null);
  });

  it("handles REST v3 automated pagination", async () => {
    let callCount = 0;
    const mockFetch = async (url) => {
      callCount += 1;
      if (callCount === 1) {
        return {
          ok: true,
          status: 200,
          headers: new Map([
            ["Link", '<https://api.github.com/users/octocat/repos?page=2>; rel="next"'],
          ]),
          json: async () => [
            {
              name: "repo-1",
              created_at: "2025-02-01T00:00:00Z",
              description: "First",
              language: "JavaScript",
              html_url: "https://github.com/octocat/repo-1",
              stargazers_count: 10,
              forks_count: 2,
              owner: { login: "octocat", avatar_url: "https://example.com/a.png", html_url: "https://github.com/octocat" },
            },
          ],
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        json: async () => [
          {
            name: "repo-2",
            created_at: "2024-02-01T00:00:00Z",
            description: "Second",
            language: "TypeScript",
            html_url: "https://github.com/octocat/repo-2",
            stargazers_count: 3,
            forks_count: 0,
            owner: { login: "octocat", avatar_url: "https://example.com/a.png", html_url: "https://github.com/octocat" },
          },
        ],
      };
    };

    const result = await fetchRepositoriesRest("octocat", { fetchImpl: mockFetch });
    assert.equal(result.pagesFetched, 2);
    assert.equal(result.repositories.length, 2);
    assert.equal(result.repositories[1].primaryLanguage.name, "TypeScript");
  });

  it("throws structured GitHubApiError on 404 and 403", async () => {
    const mock404 = async () => ({ ok: false, status: 404, headers: new Map() });
    await assert.rejects(
      () => fetchRepositoriesRest("missing-user", { fetchImpl: mock404 }),
      (err) => err instanceof GitHubApiError && err.status === 404 && err.code === "NOT_FOUND"
    );

    const mock403 = async () => ({
      ok: false,
      status: 403,
      headers: new Map([["X-RateLimit-Reset", "1766140000"]]),
    });
    await assert.rejects(
      () => fetchRepositoriesRest("octocat", { fetchImpl: mock403 }),
      (err) => err instanceof GitHubApiError && err.status === 403 && err.code === "RATE_LIMITED"
    );
  });

  it("requires a token for GraphQL v4 and parses GraphQL nodes", async () => {
    await assert.rejects(
      () => fetchRepositoriesGraphQL("octocat", ""),
      (err) => err instanceof GitHubApiError && err.code === "TOKEN_REQUIRED"
    );

    const mockGraphQL = async () => ({
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({
        data: {
          user: {
            login: "octocat",
            name: "The Octocat",
            avatarUrl: "https://example.com/octocat.png",
            url: "https://github.com/octocat",
            repositories: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  name: "Hello-World",
                  createdAt: "2011-01-26T19:01:12Z",
                  description: "My first repository on GitHub!",
                  url: "https://github.com/octocat/Hello-World",
                  stargazerCount: 2500,
                  forkCount: 1800,
                  primaryLanguage: { name: "HTML", color: "#e34c26" },
                },
              ],
            },
          },
        },
      }),
    });

    const result = await fetchRepositoriesGraphQL("octocat", "ghp_test_token", {
      fetchImpl: mockGraphQL,
    });
    assert.equal(result.protocol, "graphql");
    assert.equal(result.repositories.length, 1);
    assert.equal(result.repositories[0].name, "Hello-World");
  });
});
