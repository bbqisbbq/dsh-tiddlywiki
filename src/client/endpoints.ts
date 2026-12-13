/**
 * Same-origin DSH endpoints the client calls. The authoritative route table
 * lives in src/host/routes.ts + src/host/admin.ts (see AGENTS.md §1「DSH 路由」)
 * — this module is the single client-side mirror, so each path literal exists
 * exactly once instead of being re-typed per widget (v0.20.0: the previous
 * three-endpoint version had already drifted, with TAGS/RECENT/SYNC/RESTART/GET
 * re-declared in eight other modules).
 *
 * @module dsh-tiddlywiki/client/endpoints
 */

/** Host route prefix (mirrors PATH_PREFIX in src/host/wiki.ts). */
import { t } from './i18n.ts'
export const ROUTE_PREFIX = '/dsh-tiddlywiki'

/** Same-origin TW proxy base (mirrors TW_PROXY_PATH in src/host/wiki.ts). */
export const TW_PROXY_BASE = `${ROUTE_PREFIX}/tw/`

export const STATUS_ENDPOINT = `${ROUTE_PREFIX}/status`
export const GET_ENDPOINT = `${ROUTE_PREFIX}/get`
/**
 * Render endpoint (v0.19.1): the HOST route, **not** TW's `/tw/render`.
 * The host proxies to TW and sanitizes the fragment; the reply-stream tool card
 * and the session summary tab inject it with `dangerouslySetInnerHTML` inside
 * the DSH page, so raw TW output must never reach the browser.
 */
export const RENDER_ENDPOINT = `${ROUTE_PREFIX}/render`
export const NOTE_ENDPOINT = `${ROUTE_PREFIX}/note`
export const EDIT_ENDPOINT = `${ROUTE_PREFIX}/edit`
export const TAGS_ENDPOINT = `${ROUTE_PREFIX}/tags`
export const RECENT_ENDPOINT = `${ROUTE_PREFIX}/recent`
export const SEARCH_ENDPOINT = `${ROUTE_PREFIX}/search`
export const UPLOAD_ENDPOINT = `${ROUTE_PREFIX}/upload`
export const SYNC_ENDPOINT = `${ROUTE_PREFIX}/sync`
export const RESTART_ENDPOINT = `${ROUTE_PREFIX}/restart`
export const SESSION_SUMMARY_ENDPOINT = `${ROUTE_PREFIX}/session/summary`

export const ADMIN_STATE_ENDPOINT = `${ROUTE_PREFIX}/admin/state`
/** Built system-prompt text preview (v0.21.0). */
export const ADMIN_PROMPT_ENDPOINT = `${ROUTE_PREFIX}/admin/prompt`
export const ADMIN_INFO_ENDPOINT = `${ROUTE_PREFIX}/admin/info`
export const ADMIN_CONFIG_ENDPOINT = `${ROUTE_PREFIX}/admin/config`
export const ADMIN_RESTART_ENDPOINT = `${ROUTE_PREFIX}/admin/restart`
export const ADMIN_SEEDS_ENDPOINT = `${ROUTE_PREFIX}/admin/seeds`
export const ADMIN_SEEDS_RUN_ENDPOINT = `${ROUTE_PREFIX}/admin/seeds/run`
export const ADMIN_SEEDS_REMOVE_ENDPOINT = `${ROUTE_PREFIX}/admin/seeds/remove`
/** Runtime wiki location (v0.22.0): read current folder / switch / reset. */
export const ADMIN_WIKI_LOCATION_ENDPOINT = `${ROUTE_PREFIX}/admin/wiki/location`
export const ADMIN_WIKI_SWITCH_ENDPOINT = `${ROUTE_PREFIX}/admin/wiki/switch`
export const ADMIN_WIKI_RESET_ENDPOINT = `${ROUTE_PREFIX}/admin/wiki/reset`
/**
 * The knowledge-base LIST (v0.28.0): GET reads the control file (mode + list +
 * default), POST applies ONE action (add / update / remove / set-default /
 * set-mode, plus the runtime-only start / stop).
 */
export const ADMIN_WIKIS_ENDPOINT = `${ROUTE_PREFIX}/admin/wikis`
/** Per-session knowledge-base scope (v0.28.0). */
export const SESSION_WIKI_ENDPOINT = `${ROUTE_PREFIX}/session/wiki`

/**
 * Resolve the TW editor URL for THIS document (v0.36.8).
 *
 * `http(s)` pages keep the **relative** proxy path (`/dsh-tiddlywiki/tw/<id>/`):
 * same origin, authenticated, behind whatever host/domain/HTTPS the user
 * reached DSH on.
 *
 * The DSH **desktop** app serves its renderer from the custom `dsh-app:` scheme,
 * where TWO host rules bite at once, and neither is negotiable from a plugin:
 *
 *   1. `dsh-client-connection`'s request-trust fence rejects any request whose
 *      `Sec-Fetch-Site` is `cross-site` — even for routes declared
 *      `auth: 'anonymous'` — so an iframe to the Host's own HTTP origin answers
 *      `403 forbidden`;
 *   2. TiddlyWiki's TiddlyWeb sync adaptor only loads on a document whose
 *      protocol starts with `http` (`tiddlywebadaptor.js`), so framing the page
 *      from `dsh-app:` leaves the wiki read-only (the v0.26.6 bug).
 *
 * `direct` — the knowledge base's OWN loopback origin (`status.url` /
 * `wikis[].url`, i.e. the TW child process, not the DSH Host) — satisfies both:
 * another server (no fence) and an `http` document (sync adaptor loads, and TW's
 * REST calls are same-origin with it). The Host never forwards it, so no origin
 * decision is made at all.
 */
export function resolveTwUrl(relative: string, direct?: string): string {
  const protocol = typeof location === 'undefined' ? '' : location.protocol
  const notHttp = protocol !== 'http:' && protocol !== 'https:'
  if (notHttp && typeof direct === 'string' && direct.length > 0) return direct
  return new URL(relative, typeof location === 'undefined' ? undefined : location.origin).href
}

/** The direct TW origin a status-like payload reports for `wikiId` (v0.36.8). */
export function directTwUrlFor(
  payload: { url?: string; wikis?: Array<{ id: string; url?: string }> },
  wikiId?: string,
): string | undefined {
  if (typeof wikiId === 'string' && wikiId.length > 0) {
    return payload.wikis?.find((entry) => entry.id === wikiId)?.url
  }
  return payload.url
}

/**
 * Point BOTH proxy bases at one knowledge base (v0.28.0).
 *
 * In multi mode the panel must load `/tw/<id>/…`: a wiki's TW frontend builds
 * every API URL from the base it was served under, and the bare path means "the
 * default wiki" — so a non-default wiki embedded under it would show one wiki's
 * UI while reading and writing another's data. Single mode (or no roster) keeps
 * the bare path, so an existing install is untouched.
 *
 * The ABSOLUTE base carries the same suffix: it exists for the desktop app's
 * `dsh-app:` renderer (see resolveTwUrl), and a per-wiki path is just as
 * necessary there.
 */
export function twProxyFor(
  mode: string | undefined,
  wikiId: string | undefined,
  relative: string,
): { relative: string } {
  if (mode !== 'multi' || typeof wikiId !== 'string' || wikiId.length === 0) {
    return { relative }
  }
  return { relative: `${relative}${encodeURIComponent(wikiId)}/` }
}

/**
 * Append the target knowledge base to a per-wiki CLIENT url (v0.28.0).
 *
 * The host resolves `?wiki=<id>` for every non-proxy route (the same
 * `targetRuntimeFor` the proxy uses), so this is how a surface — the quick-note
 * card, the editor popup — says WHICH wiki it is talking about.
 *
 * `undefined`/empty leaves the url untouched: that means "the default wiki",
 * which is exactly what every call did before this existed.
 */
export function withWikiQuery(url: string, wikiId: string | undefined): string {
  if (typeof wikiId !== 'string' || wikiId.length === 0) return url
  return `${url}${url.includes('?') ? '&' : '?'}wiki=${encodeURIComponent(wikiId)}`
}

/** The subset of the `/sync` JSON body both client callers report on. */
export interface SyncResultPayload {
  ok?: boolean
  message?: string
  error?: string
  push?: string
  changed?: boolean
  restarted?: boolean
  restartError?: string
}

/**
 * Turn one `/sync` response into the `{ ok, message }` pair a toast shows.
 *
 * One implementation (v0.22.8): the FAB's sync controller and the settings
 * page's 同步 button each built this string by hand, including the identical
 * 「t('frame.syncRestarted') / t('frame.syncNotRestarted')（err）」 construction — and they had already
 * drifted (only the FAB one reported the `push` detail).
 */
export function describeSyncResult(
  payload: SyncResultPayload | null,
  httpStatus: number,
): { ok: true; message: string } | { ok: false; message: string } {
  if (payload === null || payload.ok !== true) {
    return { ok: false, message: payload?.error ?? payload?.message ?? `HTTP ${httpStatus}` }
  }
  let detail = ''
  if (typeof payload.push === 'string' && payload.push.length > 0 && payload.push !== 'nothing to commit') {
    detail = `（${payload.push}）`
  }
  if (payload.changed === true) {
    detail += payload.restarted === true ? t('frame.syncRestarted') : t('frame.syncNotRestarted')
    if (typeof payload.restartError === 'string' && payload.restartError.length > 0) detail += `（${payload.restartError}）`
  }
  return { ok: true, message: `${payload.message ?? 'OK'}${detail}` }
}
