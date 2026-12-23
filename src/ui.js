import { formatEpochDate } from "./timeline.js";

/**
 * Helper to create a DOM element with optional className and textContent.
 * Uses textContent to prevent XSS from repository descriptions or names.
 *
 * @param {string} tag
 * @param {{ className?: string, text?: string }} [opts]
 * @returns {HTMLElement}
 */
function createEl(tag, { className = "", text = "" } = {}) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/**
 * Renders the developer profile summary header with KPI stats and a share button.
 *
 * @param {HTMLElement} container
 * @param {{
 *   profile: object,
 *   stats: { totalRepos: number, originalRepos: number, totalStars: number, totalForks: number, activeYears: number },
 *   protocol: string,
 *   pagesFetched: number,
 *   fromCache: boolean
 * }} data
 */
export function renderProfileSummary(container, { profile, stats, protocol, pagesFetched, fromCache }) {
  const fragment = document.createDocumentFragment();

  const identity = createEl("div", { className: "profile-identity" });
  if (profile.avatarUrl) {
    const img = document.createElement("img");
    img.className = "profile-avatar";
    img.src = profile.avatarUrl;
    img.alt = `${profile.login} avatar`;
    img.loading = "lazy";
    identity.appendChild(img);
  }

  const info = createEl("div");
  const title = createEl("h2", {
    className: "profile-name",
    text: profile.name ? `${profile.name} (@${profile.login})` : `@${profile.login}`,
  });
  const link = createEl("a", {
    className: "profile-link",
    text: profile.url,
  });
  link.href = profile.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";

  info.append(title, link);
  identity.appendChild(info);

  const statsRow = createEl("div", { className: "profile-stats" });
  statsRow.append(
    createEl("span", { className: "stat-pill", text: `${stats.totalRepos} repos (${stats.originalRepos} original)` }),
    createEl("span", { className: "stat-pill", text: `${stats.totalStars} stars` }),
    createEl("span", { className: "stat-pill", text: `${stats.activeYears} active yrs` }),
    createEl("span", {
      className: "stat-pill",
      text: `${protocol.toUpperCase()} · ${fromCache ? "Cached" : `${pagesFetched}p`}`,
    })
  );

  const shareBtn = createEl("button", { className: "share-btn", text: "Copy Share Link" });
  shareBtn.type = "button";
  shareBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      shareBtn.textContent = "Copied!";
      setTimeout(() => {
        shareBtn.textContent = "Copy Share Link";
      }, 1800);
    } catch {
      shareBtn.textContent = "Copy from URL bar";
    }
  });
  statsRow.appendChild(shareBtn);

  fragment.append(identity, statsRow);
  container.replaceChildren(fragment);
}

/**
 * Renders the stacked primary language bar and clickable filter pills.
 *
 * @param {HTMLElement} barContainer
 * @param {HTMLElement} pillsContainer
 * @param {Array<{ language: string, count: number, percentage: number, color: string }>} breakdown
 * @param {string | null} activeLanguage
 * @param {(language: string) => void} onSelectLanguage
 */
export function renderLanguageBreakdown(
  barContainer,
  pillsContainer,
  breakdown,
  activeLanguage,
  onSelectLanguage
) {
  const barFrag = document.createDocumentFragment();
  const pillsFrag = document.createDocumentFragment();

  for (const item of breakdown) {
    const seg = createEl("div", { className: "language-segment" });
    seg.style.width = `${item.percentage}%`;
    seg.style.backgroundColor = item.color;
    seg.title = `${item.language}: ${item.percentage}% (${item.count})`;
    if (activeLanguage && activeLanguage !== item.language) {
      seg.style.opacity = "0.28";
    }
    barFrag.appendChild(seg);

    const pill = createEl("button", {
      className: activeLanguage === item.language ? "lang-filter-pill is-active" : "lang-filter-pill",
    });
    pill.type = "button";
    pill.addEventListener("click", () => onSelectLanguage(item.language));

    const dot = createEl("span", { className: "lang-dot" });
    dot.style.backgroundColor = item.color;
    pill.append(dot, document.createTextNode(`${item.language} ${item.percentage}%`));
    pillsFrag.appendChild(pill);
  }

  barContainer.replaceChildren(barFrag);
  pillsContainer.replaceChildren(pillsFrag);
}

/**
 * Renders the Annual Density overview grid (f(Year) -> ∑ Repositories).
 * Clicking any year bucket smoothly scrolls to that year's timeline divider.
 *
 * @param {HTMLElement} container
 * @param {Array<{ year: number, count: number }>} densityList
 */
export function renderAnnualDensity(container, densityList) {
  const fragment = document.createDocumentFragment();
  const maxCount = densityList.reduce((max, item) => Math.max(max, item.count), 1);

  for (const { year, count } of densityList) {
    const bucket = createEl("button", { className: "density-bucket" });
    bucket.type = "button";
    bucket.setAttribute("aria-label", `Jump to year ${year}, ${count} repositories`);
    bucket.addEventListener("click", () => {
      const target = document.getElementById(`year-section-${year}`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    const yearEl = createEl("span", { className: "density-year", text: String(year) });
    const countEl = createEl("span", {
      className: "density-count",
      text: `${count} ${count === 1 ? "repo" : "repos"}`,
    });

    const track = createEl("div", { className: "density-bar-track" });
    const fill = createEl("div", { className: "density-bar-fill" });
    fill.style.width = `${Math.max(8, Math.round((count / maxCount) * 100))}%`;
    track.appendChild(fill);

    bucket.append(yearEl, countEl, track);
    fragment.appendChild(bucket);
  }

  container.replaceChildren(fragment);
}

/**
 * Renders the chronological timeline grouped by year dividers.
 *
 * @param {HTMLElement} container
 * @param {Array<{ year: number, repositories: Array<object> }>} yearGroups
 */
export function renderTimeline(container, yearGroups) {
  if (yearGroups.length === 0) {
    const empty = createEl("p", {
      className: "repo-description is-empty",
      text: "No repositories match the current filter.",
    });
    container.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const group of yearGroups) {
    const section = createEl("section", { className: "year-section" });
    section.id = `year-section-${group.year}`;

    const divider = createEl("div", { className: "year-divider" });
    divider.append(
      createEl("span", { className: "year-badge", text: String(group.year) }),
      createEl("div", { className: "year-line" }),
      createEl("span", {
        className: "year-tally",
        text: `${group.repositories.length} ${group.repositories.length === 1 ? "repository" : "repositories"}`,
      })
    );

    const list = createEl("div", { className: "repo-list" });

    for (const repo of group.repositories) {
      const card = createEl("article", { className: "repo-card" });

      const header = createEl("div", { className: "repo-card-header" });
      const titleWrap = createEl("div", { className: "repo-title-wrap" });
      const titleLink = createEl("a", { className: "repo-title", text: repo.name });
      titleLink.href = repo.url;
      titleLink.target = "_blank";
      titleLink.rel = "noopener noreferrer";
      titleWrap.appendChild(titleLink);

      if (repo.isFork) {
        titleWrap.appendChild(document.createTextNode(" "));
        titleWrap.appendChild(createEl("span", { className: "fork-badge", text: "Fork" }));
      }

      const dateEl = createEl("time", {
        className: "repo-date",
        text: formatEpochDate(repo.createdAtEpoch),
      });
      if (repo.createdAt) {
        dateEl.dateTime = repo.createdAt;
        dateEl.title = `ISO: ${repo.createdAt} | Epoch: ${repo.createdAtEpoch}`;
      }

      header.append(titleWrap, dateEl);

      const desc = createEl("p", {
        className: repo.description ? "repo-description" : "repo-description is-empty",
        text: repo.description || "No description provided.",
      });

      const footer = createEl("div", { className: "repo-footer" });
      if (repo.primaryLanguage?.name) {
        const langBadge = createEl("span", { className: "lang-badge" });
        const dot = createEl("span", { className: "lang-dot" });
        if (repo.primaryLanguage.color) {
          dot.style.backgroundColor = repo.primaryLanguage.color;
        }
        langBadge.append(dot, document.createTextNode(repo.primaryLanguage.name));
        footer.appendChild(langBadge);
      }

      footer.append(
        createEl("span", { text: `Stars: ${repo.stargazerCount ?? 0}` }),
        createEl("span", { text: `Forks: ${repo.forkCount ?? 0}` })
      );

      card.append(header, desc, footer);
      list.appendChild(card);
    }

    section.append(divider, list);
    fragment.appendChild(section);
  }

  container.replaceChildren(fragment);
}
