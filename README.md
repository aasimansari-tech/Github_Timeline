# GitHub Timeline

**Asynchronous Chronological Data Visualization Engine** — a portfolio-generation web application that maps a developer's public GitHub repository history into an interactive, employer-ready chronological ledger.

## Features

- **Dual-Protocol API Integration Layer**:
  - **REST API (v3)**: Fetches public repositories from `https://api.github.com/users/{username}/repos` with automated `Link`-header pagination (works without a token).
  - **GraphQL API (v4)**: Queries `https://api.github.com/graphql` for minimal metadata nodes (`name`, `createdAt`, `description`, `primaryLanguage`, `stargazerCount`, `forkCount`) with cursor pagination.
- **Chronological State Sorting & Aggregation**:
  - Converts ISO 8601 timestamps (`YYYY-MM-DDTHH:MM:SSZ`) into Unix Epoch integers.
  - Sorts repositories in descending chronological order.
  - Computes **Annual Density** (`f(Year) -> ∑ Repositories`) with clickable year buckets that jump directly to each year's timeline divider.
- **Request Lifecycle Validation & Error Boundaries**:
  - Pre-flight GitHub username syntax validation prior to opening network requests.
  - Graceful handling of `404 Not Found` and `403 Forbidden` (rate-limit) responses with stale cache clearing and actionable UI alerts.
- **Resource Conservation & Security**:
  - Single-pass `DocumentFragment` DOM updates and XSS-safe `textContent` rendering.
  - In-memory caching per `(protocol, username)`.

## Running Locally

```bash
# Run unit tests
npm test

# Serve the static web app
npm start
```

Or open `index.html` via any static HTTP server (such as `npx serve .` or VS Code Live Server).
