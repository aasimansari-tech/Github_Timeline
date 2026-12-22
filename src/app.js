import { validateGitHubUsername } from "./validation.js";
import { fetchRepositoriesRest, fetchRepositoriesGraphQL } from "./api.js";
import {
  sortRepositoriesChronologically,
  computeAnnualDensity,
  groupRepositoriesByYear,
  TimelineCache,
} from "./timeline.js";
import { renderProfileSummary, renderAnnualDensity, renderTimeline } from "./ui.js";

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
const densityGrid = document.getElementById("density-grid");
const filterInput = document.getElementById("filter-input");
const timelineMeta = document.getElementById("timeline-meta");
const timelineContainer = document.getElementById("timeline-container");

const themeToggleBtn = document.getElementById("theme-toggle");
const dockThemeBtn = document.getElementById("dock-theme-btn");
const themeIcon = document.getElementById("theme-icon");
const printBtn = document.getElementById("print-btn");
const scrollPercentEl = document.getElementById("scroll-percent");
const backToTopBtn = document.getElementById("back-to-top");

const cache = new TimelineCache();
let activeTimelineData = null;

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
  activeTimelineData = null;
  profileSummary.replaceChildren();
  densityGrid.replaceChildren();
  timelineContainer.replaceChildren();
}

function setLoading(isLoading, message = "Fetching repository history…") {
  submitBtn.disabled = isLoading;
  loadingText.textContent = message;
  loadingState.hidden = !isLoading;
}

function applyTimelineFilter() {
  if (!activeTimelineData) return;
  const query = filterInput.value.trim().toLowerCase();

  if (!query) {
    timelineMeta.textContent = `${activeTimelineData.totalRepos} repos · sorted descending`;
    renderTimeline(timelineContainer, activeTimelineData.yearGroups);
    return;
  }

  const filteredRepos = activeTimelineData.sortedRepositories.filter((repo) => {
    const nameMatch = repo.name?.toLowerCase().includes(query);
    const descMatch = repo.description?.toLowerCase().includes(query);
    const langMatch = repo.primaryLanguage?.name?.toLowerCase().includes(query);
    return nameMatch || descMatch || langMatch;
  });

  timelineMeta.textContent = `${filteredRepos.length} of ${activeTimelineData.totalRepos} matching "${query}"`;
  renderTimeline(timelineContainer, groupRepositoriesByYear(filteredRepos));
}

filterInput.addEventListener("input", applyTimelineFilter);

function renderResults(data) {
  activeTimelineData = data;
  filterInput.value = "";

  renderProfileSummary(profileSummary, {
    profile: data.profile,
    totalRepos: data.totalRepos,
    protocol: data.protocol,
    pagesFetched: data.pagesFetched,
    fromCache: data.fromCache,
  });

  renderAnnualDensity(densityGrid, data.annualDensity);
  timelineMeta.textContent = `${data.totalRepos} repos · sorted descending`;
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
    const yearGroups = groupRepositoriesByYear(sortedRepositories);

    const processed = {
      protocol: rawResult.protocol,
      profile: rawResult.profile,
      pagesFetched: rawResult.pagesFetched,
      totalRepos: sortedRepositories.length,
      sortedRepositories,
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
