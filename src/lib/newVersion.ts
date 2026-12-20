/**
 * After a deploy, a tab that was already open still runs the old build, and
 * the old build's lazy files (the map code, some pages) no longer exist on the
 * server. Loading one fails with "Failed to fetch dynamically imported module".
 * The fix is to load the new build: reload the page, at most once a minute so
 * a real network problem cannot cause a reload loop.
 */
const KEY = 'cp_reloaded_for_new_version_at'

export function isStaleBuildError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '')
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(message)
}

/** Reloads into the new build. Returns false when it already tried a moment ago. */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Storage blocked: still reload once; the page load resets this module.
  }
  window.location.reload()
  return true
}

/** Vite reports a failed lazy load here before the import itself rejects. */
export function reloadOnStaleBuild(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewVersion()) event.preventDefault()
  })
}
