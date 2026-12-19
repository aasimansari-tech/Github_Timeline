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
