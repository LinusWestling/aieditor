/**
 * D20: the product name lives here and only here. Window titles, bundle ids,
 * data-dir names, env-var prefixes and UI copy all derive from APP_NAME.
 * Rename the product by changing these two lines.
 */
export const APP_NAME = 'aieditor';
/** Reverse-DNS prefix for bundle / app-user-model ids. Neutral, no personal values (D13). */
export const APP_ID_PREFIX = 'app.aieditor';

export const APP_ID = `${APP_ID_PREFIX}.desktop`;
/** Prefix for environment variables the desktop shell passes to the daemon. */
export const APP_ENV_PREFIX = APP_NAME.toUpperCase().replace(/[^A-Z0-9]/g, '_');
/** Per-repo config folder, e.g. `.aieditor/run.json` for dev-server run configs (D16). */
export const REPO_CONFIG_DIR = `.${APP_NAME}`;
/** Name the hub MCP server is registered under. Unique so a user's own server can't shadow it (codex-acp #817). */
export const HUB_MCP_NAME = `${APP_NAME}-hub`;

export const envVar = (name: string): string => `${APP_ENV_PREFIX}_${name}`;
