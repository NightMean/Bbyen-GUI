import {
	normalizeCookieHeader, extractSapisidFromCookie,
} from './lib/innertubeChannels'

/**
 * Only cookies sent to YouTube's API are retained; the browser can also hold
 * unrelated Google cookies which must never be imported into BBYEN.
 */
export const captureYouTubeCookies = (cookies: unknown): string => {
	if (!Array.isArray(cookies)) {
		throw new Error('Browser cookie data is invalid.')
	}
	const scoped = cookies.filter(cookie => cookie &&
		typeof cookie === 'object' && typeof cookie.domain === 'string' &&
		typeof cookie.path === 'string')
	const header = normalizeCookieHeader(JSON.stringify(scoped))
	if (!extractSapisidFromCookie(header) ||
			!/(?:^|;\s*)LOGIN_INFO=/.test(header)) {
		throw new Error('Sign in to YouTube before continuing.')
	}
	return header
}
