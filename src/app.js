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
const timelineMeta = document.getElementById("timeline-meta");
const timelineContainer = document.getElementById("timeline-container");

const cache = new TimelineCache();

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
  profileSummary.replaceChildren();
  densityGrid.replaceChildren();
  timelineContainer.replaceChildren();
}

function setLoading(isLoading, message = "Fetching repository history…") {
  submitBtn.disabled = isLoading;
  loadingText.textContent = message;
  loadingState.hidden = !isLoading;
}

async function handleTimelineRequest(rawUsername, protocol, token) {
  hideAlert();

  // 1. Pre-flight syntax validation before opening any network socket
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

  // 2. Check cache for resource conservation
  const cached = cache.get(protocol, username);
  if (cached) {
    renderResults({ ...cached, fromCache: true });
    return;
  }

  // 3. Execute Dual-Protocol API fetch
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
      annualDensity,
      yearGroups,
    };

    cache.set(protocol, username, processed);
    renderResults({ ...processed, fromCache: false });
  } catch (error) {
    // Error boundary: clear stale cache & prevent layout breakdown
    cache.clear();
    clearTimelineOutput();
    emptyState.hidden = false;

    const title = error.status ? `Request Failed (${error.status})` : "Request Failed";
    showAlert(title, error.message || "An unexpected error occurred.", error.actionHint || "");
  } finally {
    setLoading(false);
  }
}

function renderResults(data) {
  renderProfileSummary(profileSummary, {
    profile: data.profile,
    totalRepos: data.totalRepos,
    protocol: data.protocol,
    pagesFetched: data.pagesFetched,
    fromCache: data.fromCache,
  });

  renderAnnualDensity(densityGrid, data.annualDensity);
  timelineMeta.textContent = "Sorted descending by creation timestamp";
  renderTimeline(timelineContainer, data.yearGroups);
  resultsSection.hidden = false;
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
