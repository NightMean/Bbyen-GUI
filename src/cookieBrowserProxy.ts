import http, { IncomingMessage, Server, ServerResponse } from 'http'
import net from 'net'
import { CookieBrowser } from './cookieBrowser'

export const browserToken = (request: IncomingMessage): string | undefined => {
	const cookie = request.headers.cookie ?? ''
	return /(?:^|;\s*)bbyen_browser=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1]
}

export const proxyCookieBrowser = (request: IncomingMessage,
	response: ServerResponse, browser: CookieBrowser, url: URL): boolean => {
	if (!url.pathname.startsWith('/cookie-browser/')) return false
	const port = browser.proxyPort(browserToken(request))
	if (request.method !== 'GET' || port === undefined) {
		response.writeHead(403).end(); return true
	}
	const relative = url.pathname.slice('/cookie-browser'.length)
	if (!/^\/[a-zA-Z0-9/_.-]+$/.test(relative) || relative.includes('..')) {
		response.writeHead(404).end(); return true
	}
	const upstream = http.get({ host: 'localhost', port,
		path: relative + url.search, timeout: 5000 }, result => {
		response.writeHead(result.statusCode ?? 502, {
			'content-type': result.headers['content-type'] ??
				'application/octet-stream',
			'cache-control': 'no-store',
		})
		result.pipe(response)
	})
	upstream.on('error', () => {
		if (!response.headersSent) response.writeHead(502)
		response.end()
	})
	upstream.on('timeout', () => upstream.destroy())
	return true
}

export const attachCookieBrowserProxy = (
	server: Server, browser: CookieBrowser,
) => {
	server.on('upgrade', (request, socket, head) => {
		let url: URL
		try { url = new URL(request.url ?? '/', 'http://localhost') } catch {
			socket.destroy(); return
		}
		const origin = request.headers.origin
		const port = browser.proxyPort(browserToken(request))
		if (url.pathname !== '/cookie-browser/websockify' || url.search ||
				port === undefined || !origin ||
				(origin !== `http://${request.headers.host}` &&
				origin !== `https://${request.headers.host}`)) {
			socket.destroy(); return
		}
		const upstream = net.connect(port, 'localhost', () => {
			const headers: string[] = []
			for (let i = 0; i < request.rawHeaders.length; i += 2) {
				const key = request.rawHeaders[i]
				if (key.toLowerCase() !== 'cookie') {
					headers.push(`${key}: ${request.rawHeaders[i + 1]}`)
				}
			}
			upstream.write('GET /websockify HTTP/1.1\r\n' +
				`${headers.join('\r\n')}\r\n\r\n`)
			if (head.length) upstream.write(head)
			upstream.pipe(socket); socket.pipe(upstream)
		})
		upstream.on('error', () => socket.destroy())
		socket.on('error', () => upstream.destroy())
		socket.on('close', () => upstream.destroy())
	})
}
