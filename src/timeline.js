/**
 * Converts an ISO 8601 timestamp string (YYYY-MM-DDTHH:MM:SSZ)
 * into a Unix Epoch integer (seconds).
 *
 * @param {string} isoTimestamp
 * @returns {number}
 */
export function parseIsoToUnixEpoch(isoTimestamp) {
  if (typeof isoTimestamp !== "string" || !isoTimestamp.trim()) {
    return 0;
  }
  const ms = Date.parse(isoTimestamp);
  if (Number.isNaN(ms)) {
    return 0;
  }
  return Math.floor(ms / 1000);
}

/**
 * Formats a Unix Epoch integer into a readable date string (e.g., "Dec 19, 2026").
 *
 * @param {number} epochSeconds
 * @returns {string}
 */
export function formatEpochDate(epochSeconds) {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) {
    return "Unknown date";
  }
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(epochSeconds * 1000));
}

/**
 * Normalizes and sorts repository records in descending chronological order
 * by their Unix Epoch creation timestamp.
 *
 * @param {Array<object>} repositories
 * @returns {Array<object>}
 */
export function sortRepositoriesChronologically(repositories) {
  if (!Array.isArray(repositories)) {
    return [];
  }

  return repositories
    .map((repo) => {
      const createdAtEpoch = parseIsoToUnixEpoch(repo.createdAt);
      const year = createdAtEpoch > 0
        ? new Date(createdAtEpoch * 1000).getFullYear()
        : 0;

      return {
        ...repo,
        createdAtEpoch,
        year,
      };
    })
    .sort((a, b) => b.createdAtEpoch - a.createdAtEpoch);
}

/**
 * Reduces repository records into annualized buckets using a hash-map:
 * Annual Density = f(Year) -> ∑ Repositories
 *
 * Returns an array of { year, count } sorted by year descending.
 *
 * @param {Array<object>} sortedRepositories
 * @returns {Array<{ year: number, count: number }>}
 */
export function computeAnnualDensity(sortedRepositories) {
  const densityMap = new Map();

  for (const repo of sortedRepositories) {
    if (!repo.year) continue;
    densityMap.set(repo.year, (densityMap.get(repo.year) ?? 0) + 1);
  }

  return Array.from(densityMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, count]) => ({ year, count }));
}

/**
 * Groups sorted repositories by year for rendering structured year dividers.
 *
 * @param {Array<object>} sortedRepositories
 * @returns {Array<{ year: number, repositories: Array<object> }>}
 */
export function groupRepositoriesByYear(sortedRepositories) {
  const groups = new Map();

  for (const repo of sortedRepositories) {
    const year = repo.year || 0;
    if (!groups.has(year)) {
      groups.set(year, []);
    }
    groups.get(year).push(repo);
  }

  return Array.from(groups.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, repositories]) => ({ year, repositories }));
}

/**
 * Fallback language colors when REST v3 omits hex colors.
 */
const LANGUAGE_COLOR_MAP = {
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  Python: "#3572A5",
  Java: "#b07219",
  Go: "#00ADD8",
  Rust: "#dea584",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Ruby: "#701516",
  PHP: "#4F5D95",
  Swift: "#F05138",
  Kotlin: "#A97BFF",
  Dart: "#00B4AB",
  Shell: "#89e051",
};

const FALLBACK_COLORS = ["#4d7dff", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4"];

/**
 * Computes primary language distribution across repositories.
 *
 * @param {Array<object>} repositories
 * @returns {Array<{ language: string, count: number, percentage: number, color: string }>}
 */
export function computeLanguageBreakdown(repositories) {
  if (!Array.isArray(repositories) || repositories.length === 0) {
    return [];
  }

  const counts = new Map();
  const colors = new Map();
  let totalWithLanguage = 0;

  for (const repo of repositories) {
    const lang = repo.primaryLanguage?.name;
    if (!lang) continue;
    totalWithLanguage += 1;
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
    if (repo.primaryLanguage?.color && !colors.has(lang)) {
      colors.set(lang, repo.primaryLanguage.color);
    }
  }

  if (totalWithLanguage === 0) {
    return [];
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([language, count], index) => ({
      language,
      count,
      percentage: Math.round((count / totalWithLanguage) * 1000) / 10,
      color:
        colors.get(language) ||
        LANGUAGE_COLOR_MAP[language] ||
        FALLBACK_COLORS[index % FALLBACK_COLORS.length],
    }));
}

/**
 * Aggregates portfolio-level KPI metrics from repository records.
 *
 * @param {Array<object>} repositories
 * @returns {{ totalRepos: number, originalRepos: number, totalStars: number, totalForks: number, activeYears: number }}
 */
export function computePortfolioStats(repositories) {
  if (!Array.isArray(repositories) || repositories.length === 0) {
    return {
      totalRepos: 0,
      originalRepos: 0,
      totalStars: 0,
      totalForks: 0,
      activeYears: 0,
    };
  }

  let originalRepos = 0;
  let totalStars = 0;
  let totalForks = 0;
  const years = new Set();

  for (const repo of repositories) {
    if (!repo.isFork) originalRepos += 1;
    totalStars += repo.stargazerCount ?? 0;
    totalForks += repo.forkCount ?? 0;
    if (repo.year) years.add(repo.year);
  }

  return {
    totalRepos: repositories.length,
    originalRepos,
    totalStars,
    totalForks,
    activeYears: years.size,
  };
}

/**
 * In-memory timeline cache to avoid redundant network fetches,
 * with explicit clearing on error boundaries.
 */
export class TimelineCache {
  constructor() {
    this.store = new Map();
  }

  static makeKey(protocol, username) {
    return `${protocol}:${username.toLowerCase()}`;
  }

  get(protocol, username) {
    return this.store.get(TimelineCache.makeKey(protocol, username)) ?? null;
  }

  set(protocol, username, payload) {
    this.store.set(TimelineCache.makeKey(protocol, username), payload);
  }

  clear() {
    this.store.clear();
  }
}
