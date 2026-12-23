import { validateGitHubUsername } from "./validation.js";
import { fetchRepositoriesRest, fetchRepositoriesGraphQL } from "./api.js";
import {
  sortRepositoriesChronologically,
  computeAnnualDensity,
  computeLanguageBreakdown,
  computePortfolioStats,
  groupRepositoriesByYear,
  TimelineCache,
} from "./timeline.js";
import {
  renderProfileSummary,
  renderLanguageBreakdown,
  renderAnnualDensity,
  renderTimeline,
} from "./ui.js";

const form = document.getElementById("timeline-form");
const usernameInput = document.getElementById("username-input");
const protocolSelect = document.getElementById("protocol-select");
const tokenInput = document.getElementById("token-input");
const tokenRow = document.getElementById("token-row");
const tokenDrawerToggle = document.getElementById("token-drawer-toggle");
const submitBtn = document.getElementById("submit-btn");

const alertBanner = document.getElementById("alert-banner");
const alertTitle = document.getElementById("alert-title");
const alertMessage = document.getElementById("alert-message");
const alertHint = document.getElementById("alert-hint");

const loadingState = document.getElementById("loading-state");
const loadingText = document.getElementById("loading-text");
const resultsSection = document.getElementById("results-section");
const emptyState = document.getElementById("empty-state");

const profileSummary = document.getElementById("profile-summary");
const languagePanel = document.getElementById("language-panel");
const languageBar = document.getElementById("language-bar");
const languagePills = document.getElementById("language-pills");
const densityGrid = document.getElementById("density-grid");
const excludeForksToggle = document.getElementById("exclude-forks-toggle");
const filterInput = document.getElementById("filter-input");
const timelineMeta = document.getElementById("timeline-meta");
const timelineContainer = document.getElementById("timeline-container");

const themeToggleBtn = document.getElementById("theme-toggle");
const dockThemeBtn = document.getElementById("dock-theme-btn");
const themeIcon = document.getElementById("theme-icon");
const navSearchBtn = document.getElementById("nav-search-btn");
const printBtn = document.getElementById("print-btn");
const scrollPercentEl = document.getElementById("scroll-percent");
const backToTopBtn = document.getElementById("back-to-top");

const cache = new TimelineCache();
let activeTimelineData = null;
let selectedLanguage = null;

// --- Theme Management (Light / Dark + Alt+N) ---
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const symbol = theme === "dark" ? "\u2600" : "\u263E";
  themeIcon.textContent = symbol;
  dockThemeBtn.textContent = symbol;
  try {
    localStorage.setItem("github-timeline-theme", theme);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  applyTheme(current === "dark" ? "light" : "dark");
}

(function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem("github-timeline-theme");
  } catch {
    saved = null;
  }
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (prefersDark ? "dark" : "light"));
})();

themeToggleBtn.addEventListener("click", toggleTheme);
dockThemeBtn.addEventListener("click", toggleTheme);
printBtn.addEventListener("click", () => window.print());
navSearchBtn?.addEventListener("click", () => {
  usernameInput.scrollIntoView({ behavior: "smooth", block: "center" });
  usernameInput.focus();
  usernameInput.select();
});

// --- Token Drawer Toggle ---
function setTokenDrawerOpen(isOpen) {
  tokenRow.hidden = !isOpen;
  tokenDrawerToggle.setAttribute("aria-expanded", String(isOpen));
}

tokenDrawerToggle.addEventListener("click", () => {
  setTokenDrawerOpen(tokenRow.hidden);
});

protocolSelect.addEventListener("change", () => {
  if (protocolSelect.value === "graphql") {
    setTokenDrawerOpen(true);
  }
});

// --- Keyboard Shortcuts (/ for search, Alt+N for theme) ---
document.addEventListener("keydown", (event) => {
  if (event.altKey && event.key.toLowerCase() === "n") {
    event.preventDefault();
    toggleTheme();
    return;
  }

  const tag = document.activeElement?.tagName;
  const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

  if (event.key === "/" && !isTyping) {
    event.preventDefault();
    usernameInput.focus();
    usernameInput.select();
  } else if (event.key === "Escape" && isTyping) {
    document.activeElement.blur();
  }
});

// --- Floating Utility Dock Scroll Progress ---
function updateScrollProgress() {
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const pct = docHeight > 0 ? Math.min(100, Math.round((scrollTop / docHeight) * 100)) : 0;
  scrollPercentEl.textContent = `${pct}%`;
}

window.addEventListener("scroll", updateScrollProgress, { passive: true });
backToTopBtn.addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
});

// --- URL State Synchronization ---
function syncUrlParams(username, protocol) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("user", username);
    url.searchParams.set("protocol", protocol);
    window.history.replaceState(null, "", url.toString());
  } catch {
    // Ignore history API errors on restricted origins
  }
}

// --- Alerts & Rendering ---
function showAlert(title, message, hint = "") {
  alertTitle.textContent = title;
  alertMessage.textContent = message;
  alertHint.textContent = hint;
  alertHint.hidden = !hint;
  alertBanner.hidden = false;
}

function hideAlert() {
  alertBanner.hidden = true;
}

function clearTimelineOutput() {
  resultsSection.hidden = true;
  languagePanel.hidden = true;
  activeTimelineData = null;
  selectedLanguage = null;
  profileSummary.replaceChildren();
  languageBar.replaceChildren();
  languagePills.replaceChildren();
  densityGrid.replaceChildren();
  timelineContainer.replaceChildren();
}

function setLoading(isLoading, message = "Fetching repository history…") {
  submitBtn.disabled = isLoading;
  loadingText.textContent = message;
  loadingState.hidden = !isLoading;
}

function handleLanguageSelect(language) {
  selectedLanguage = selectedLanguage === language ? null : language;
  applyTimelineFilters();
}

function applyTimelineFilters() {
  if (!activeTimelineData) return;

  const query = filterInput.value.trim().toLowerCase();
  const excludeForks = excludeForksToggle.checked;

  const filteredRepos = activeTimelineData.sortedRepositories.filter((repo) => {
    if (excludeForks && repo.isFork) return false;
    if (selectedLanguage && repo.primaryLanguage?.name !== selectedLanguage) return false;
    if (!query) return true;

    const nameMatch = repo.name?.toLowerCase().includes(query);
    const descMatch = repo.description?.toLowerCase().includes(query);
    const langMatch = repo.primaryLanguage?.name?.toLowerCase().includes(query);
    return nameMatch || descMatch || langMatch;
  });

  if (activeTimelineData.languageBreakdown.length > 0) {
    renderLanguageBreakdown(
      languageBar,
      languagePills,
      activeTimelineData.languageBreakdown,
      selectedLanguage,
      handleLanguageSelect
    );
  }

  const isFiltered = Boolean(query || excludeForks || selectedLanguage);
  timelineMeta.textContent = isFiltered
    ? `${filteredRepos.length} of ${activeTimelineData.stats.totalRepos} shown`
    : `${activeTimelineData.stats.totalRepos} repos · sorted descending`;

  renderAnnualDensity(densityGrid, computeAnnualDensity(filteredRepos));
  renderTimeline(timelineContainer, groupRepositoriesByYear(filteredRepos));
}

filterInput.addEventListener("input", applyTimelineFilters);
excludeForksToggle.addEventListener("change", applyTimelineFilters);

function renderResults(data) {
  activeTimelineData = data;
  selectedLanguage = null;
  filterInput.value = "";
  excludeForksToggle.checked = false;

  renderProfileSummary(profileSummary, {
    profile: data.profile,
    stats: data.stats,
    protocol: data.protocol,
    pagesFetched: data.pagesFetched,
    fromCache: data.fromCache,
  });

  if (data.languageBreakdown.length > 0) {
    languagePanel.hidden = false;
    renderLanguageBreakdown(
      languageBar,
      languagePills,
      data.languageBreakdown,
      selectedLanguage,
      handleLanguageSelect
    );
  } else {
    languagePanel.hidden = true;
  }

  renderAnnualDensity(densityGrid, data.annualDensity);
  timelineMeta.textContent = `${data.stats.totalRepos} repos · sorted descending`;
  renderTimeline(timelineContainer, data.yearGroups);
  resultsSection.hidden = false;
  updateScrollProgress();
}

async function handleTimelineRequest(rawUsername, protocol, token) {
  hideAlert();

  const validation = validateGitHubUsername(rawUsername);
  if (!validation.valid) {
    cache.clear();
    clearTimelineOutput();
    emptyState.hidden = false;
    showAlert("Invalid GitHub Username", validation.error);
    return;
  }

  const { username } = validation;
  emptyState.hidden = true;
  syncUrlParams(username, protocol);

  const cached = cache.get(protocol, username);
  if (cached) {
    renderResults({ ...cached, fromCache: true });
    return;
  }

  setLoading(true, `Querying GitHub ${protocol.toUpperCase()} API for @${username}…`);
  clearTimelineOutput();

  try {
    const rawResult = protocol === "graphql"
      ? await fetchRepositoriesGraphQL(username, token)
      : await fetchRepositoriesRest(username, { token });

    const sortedRepositories = sortRepositoriesChronologically(rawResult.repositories);
    const annualDensity = computeAnnualDensity(sortedRepositories);
    const languageBreakdown = computeLanguageBreakdown(sortedRepositories);
    const stats = computePortfolioStats(sortedRepositories);
    const yearGroups = groupRepositoriesByYear(sortedRepositories);

    const processed = {
      protocol: rawResult.protocol,
      profile: rawResult.profile,
      pagesFetched: rawResult.pagesFetched,
      stats,
      sortedRepositories,
      languageBreakdown,
      annualDensity,
      yearGroups,
    };

    cache.set(protocol, username, processed);
    renderResults({ ...processed, fromCache: false });
  } catch (error) {
    cache.clear();
    clearTimelineOutput();
    emptyState.hidden = false;

    const title = error.status ? `Request Failed (${error.status})` : "Request Failed";
    showAlert(title, error.message || "An unexpected error occurred.", error.actionHint || "");
  } finally {
    setLoading(false);
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  handleTimelineRequest(usernameInput.value, protocolSelect.value, tokenInput.value);
});

document.querySelectorAll(".chip-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const exampleUser = btn.getAttribute("data-username") || "";
    usernameInput.value = exampleUser;
    handleTimelineRequest(exampleUser, protocolSelect.value, tokenInput.value);
  });
});

// Auto-load from ?user= query parameter on initial visit
(function initFromQueryParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const userParam = params.get("user");
    const protocolParam = params.get("protocol");
    if (protocolParam === "rest" || protocolParam === "graphql") {
      protocolSelect.value = protocolParam;
      if (protocolParam === "graphql") {
        setTokenDrawerOpen(true);
      }
    }
    if (userParam && protocolSelect.value === "rest") {
      usernameInput.value = userParam;
      handleTimelineRequest(userParam, "rest", "");
    } else if (userParam) {
      usernameInput.value = userParam;
    }
  } catch {
    // Ignore URL parsing errors
  }
})();
