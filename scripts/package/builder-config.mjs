/**
 * Builds the whole electron-builder configuration from the product constants (D20).
 * No literal product name lives here: every name, id and env var comes from `app`, which is
 * the namespace of packages/shared/src/app.ts ({ APP_NAME, APP_ID, envVar }).
 *
 * Secrets and real identities come ONLY from the environment (never committed):
 *   macOS signing      CSC_LINK / CSC_KEY_PASSWORD (or CSC_NAME, or `<PREFIX>_MAC_SIGN=1` for a keychain identity)
 *   macOS notarization APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID, or APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER
 *                      (skipped when absent or `<PREFIX>_SKIP_NOTARIZE=1`)
 *   Windows Store      <PREFIX>_WIN_STORE_IDENTITY_NAME / _PUBLISHER / _PUBLISHER_DISPLAY_NAME
 *   Auto-update feed   <PREFIX>_UPDATE_URL (generic provider; unset = the build has no update feed)
 */

/** @typedef {{ APP_NAME: string, APP_ID: string, envVar: (name: string) => string }} AppConstants */

/** Lower-case, npm-safe name derived from the product name. */
export const slugOf = (/** @type {string} */ appName) =>
  appName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Appx `applicationId`: alphanumeric fields, must start with a letter. */
export const appxApplicationId = (/** @type {string} */ appName) => {
  const id = appName.replace(/[^A-Za-z0-9]/g, '');
  return /^[A-Za-z]/.test(id) ? id : `App${id}`;
};

const present = (/** @type {string | undefined} */ v) => typeof v === 'string' && v.trim() !== '';

/** Env var names (suffixes, without the app prefix) that the Windows Store build needs. */
export const STORE_ENV = [
  'WIN_STORE_IDENTITY_NAME',
  'WIN_STORE_PUBLISHER',
  'WIN_STORE_PUBLISHER_DISPLAY_NAME',
];

/**
 * Full env var names still unset for a real Microsoft Store build.
 * @param {AppConstants} app
 * @param {NodeJS.ProcessEnv} env
 */
export function missingStoreEnv(app, env = process.env) {
  return STORE_ENV.map((n) => app.envVar(n)).filter((n) => !present(env[n]));
}

/**
 * @param {AppConstants} app
 * @param {{ env?: NodeJS.ProcessEnv, version?: string, electronVersion?: string }} [opts]
 */
export function buildConfig(app, { env = process.env, version, electronVersion } = {}) {
  const { APP_NAME: appName, APP_ID: appId, envVar } = app;
  const slug = slugOf(appName);

  // --- macOS signing / notarization -------------------------------------------------------
  const signing = present(env.CSC_LINK) || present(env.CSC_NAME) || env[envVar('MAC_SIGN')] === '1';
  const appleCreds =
    (present(env.APPLE_ID) && present(env.APPLE_APP_SPECIFIC_PASSWORD) && present(env.APPLE_TEAM_ID)) ||
    (present(env.APPLE_API_KEY) && present(env.APPLE_API_KEY_ID) && present(env.APPLE_API_ISSUER));
  const notarize = signing && appleCreds && env[envVar('SKIP_NOTARIZE')] !== '1';

  // --- Windows Store identity (placeholders are refused by `package.mjs --store-release`) ----
  const appxId = appxApplicationId(appName);
  const store = (/** @type {string} */ n, /** @type {string} */ placeholder) => {
    const v = env[envVar(n)];
    return present(v) ? /** @type {string} */ (v).trim() : placeholder;
  };

  // --- auto-update feed (generic provider; none when the env var is unset: no phoning home) --
  const updateUrl = env[envVar('UPDATE_URL')];

  return {
    appId,
    productName: appName,
    ...(electronVersion ? { electronVersion } : {}),
    // Module resolution is bundled (scripts/package/bundle-*.mjs), so the app needs no workspaces at runtime.
    extraMetadata: {
      name: slug,
      productName: appName,
      description: appName,
      main: 'build/app/main.mjs',
      ...(version ? { version } : {}),
    },
    directories: { output: 'release', buildResources: 'resources' },
    files: ['build/app/**', 'package.json'],
    extraResources: [
      { from: '../../packages/ui/dist', to: 'ui', filter: ['**/*', '!**/*.map'] },
      // The bundled daemon (utilityProcess entry). Mock agents are deliberately NOT shipped.
      { from: 'build/daemon', to: 'daemon' },
    ],
    asar: true,
    asarUnpack: ['**/*.node'], // node-pty (W3 adds it)
    // The owner's rule: no native rebuilds as a side effect of packaging. W3 handles node-pty's ABI once.
    npmRebuild: false,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder macro
    artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
    ...(present(updateUrl) ? { publish: [{ provider: 'generic', url: updateUrl }] } : { publish: null }),
    mac: {
      target: [{ target: 'dmg' }, { target: 'zip' }], // zip is what auto-update downloads
      category: 'public.app-category.developer-tools',
      // null = unsigned local build; undefined = electron-builder picks the signing identity.
      ...(signing ? {} : { identity: null }),
      hardenedRuntime: signing,
      gatekeeperAssess: false,
      notarize,
    },
    // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder macro
    dmg: { title: '${productName} ${version}', sign: false },
    win: { target: [{ target: 'appx', arch: ['x64'] }] }, // Microsoft Store (D19): the Store signs and updates it
    appx: {
      applicationId: appxId,
      displayName: appName,
      identityName: store('WIN_STORE_IDENTITY_NAME', `${appxId}.UNSET-PLACEHOLDER`),
      publisher: store('WIN_STORE_PUBLISHER', 'CN=UNSET-PLACEHOLDER'),
      publisherDisplayName: store('WIN_STORE_PUBLISHER_DISPLAY_NAME', `${appName} (UNSET PLACEHOLDER)`),
      languages: ['en-US'],
    },
    linux: {
      target: [{ target: 'AppImage' }], // Flathub later
      category: 'Development',
      executableName: slug,
      synopsis: appName,
      desktop: { entry: { Name: appName, StartupWMClass: appName, Categories: 'Development;' } },
    },
    // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder macro
    appImage: { artifactName: '${productName}-${version}-${arch}.${ext}' },
  };
}
