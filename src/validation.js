/**
 * Official GitHub username syntax rules:
 * - 1 to 39 characters
 * - Alphanumeric characters or single hyphens only
 * - Cannot begin or end with a hyphen
 * - No consecutive hyphens
 */
const GITHUB_USERNAME_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

/**
 * Validates a raw username input against GitHub's official syntax rules
 * prior to opening any network connection.
 *
 * @param {string} rawInput
 * @returns {{ valid: boolean, username: string, error: string | null }}
 */
export function validateGitHubUsername(rawInput) {
  const username = typeof rawInput === "string" ? rawInput.trim() : "";

  if (!username) {
    return {
      valid: false,
      username: "",
      error: "Please enter a GitHub username.",
    };
  }

  if (username.length > 39) {
    return {
      valid: false,
      username,
      error: "GitHub usernames cannot exceed 39 characters.",
    };
  }

  if (username.startsWith("-") || username.endsWith("-")) {
    return {
      valid: false,
      username,
      error: "GitHub usernames cannot begin or end with a hyphen.",
    };
  }

  if (username.includes("--")) {
    return {
      valid: false,
      username,
      error: "GitHub usernames cannot contain consecutive hyphens.",
    };
  }

  if (!GITHUB_USERNAME_REGEX.test(username)) {
    return {
      valid: false,
      username,
      error: "Use only alphanumeric characters (a-z, 0-9) and single hyphens.",
    };
  }

  return {
    valid: true,
    username,
    error: null,
  };
}
