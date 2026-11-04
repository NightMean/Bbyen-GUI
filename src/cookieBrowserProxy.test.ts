import { createServer, request, Server } from 'http'
import { AddressInfo } from 'net'
import axios from 'axios'
import { expect, test } from 'vitest'
import { CookieBrowser } from './cookieBrowser'
import {
	attachCookieBrowserProxy, proxyCookieBrowser,
} from './cookieBrowserProxy'

const close = (server: Server) => new Promise<void>((resolve, reject) =>
	server.close(err => err ? reject(err) : resolve()))

test('only proxies browser assets to the holder of the active session',
	async () => {
		const token = 'a'.repeat(64)
		let proxyPort = 0
		const browser = { proxyPort: (value: string) => value === token
			? proxyPort : undefined } as CookieBrowser
		const upstream = createServer((req, res) => {
			res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(req.url)
		})
		const server = createServer((req, res) => {
			const url = new URL(req.url ?? '/', 'http://localhost')
			if (!proxyCookieBrowser(req, res, browser, url)) res.writeHead(404).end()
		})
		try {
			await new Promise<void>(resolve =>
				upstream.listen(0, 'localhost', resolve))
			proxyPort = (upstream.address() as AddressInfo).port
			await new Promise<void>(resolve => server.listen(0, 'localhost', resolve))
			const port = (server.address() as AddressInfo).port
			const url = `http://localhost:${port}/cookie-browser/vnc.html`
			expect((await axios.get(url, { validateStatus: () => true })).status)
				.toBe(403)
			const result = await axios.get(url, {
				headers: { Cookie: `bbyen_browser=${token}` },
			})
			expect(result.data).toBe('/vnc.html')
		} finally {
			if (server.listening) await close(server)
			if (upstream.listening) await close(upstream)
		}
	})

test('accepts only same-origin browser socket upgrades and strips the cookie',
	async () => {
		const token = 'a'.repeat(64)
		let proxyPort = 0
		const browser = { proxyPort: (value: string) => value === token
			? proxyPort : undefined } as CookieBrowser
		let leakedCookie: string | undefined
		const upstream = createServer()
		upstream.on('upgrade', (req, socket) => {
			leakedCookie = req.headers.cookie
			socket.end('HTTP/1.1 101 Switching Protocols\r\n' +
				'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
		})
		const server = createServer()
		attachCookieBrowserProxy(server, browser)
		try {
			await new Promise<void>(resolve =>
				upstream.listen(0, 'localhost', resolve))
			proxyPort = (upstream.address() as AddressInfo).port
			await new Promise<void>(resolve => server.listen(0, 'localhost', resolve))
			const port = (server.address() as AddressInfo).port
			const open = (origin: string) => new Promise<boolean>(resolve => {
				const req = request({ host: 'localhost', port,
					path: '/cookie-browser/websockify', headers: {
						Connection: 'Upgrade', Upgrade: 'websocket', Origin: origin,
						Cookie: `bbyen_browser=${token}`,
					} })
				req.setTimeout(3000, () => { req.destroy(); resolve(false) })
				req.once('upgrade', (_res, socket) => {
					socket.destroy(); resolve(true)
				})
				req.once('error', () => resolve(false))
				req.end()
			})
			expect(await open('http://different-origin.invalid')).toBe(false)
			expect(await open(`http://localhost:${port}`)).toBe(true)
			expect(leakedCookie).toBeUndefined()
		} finally {
			if (server.listening) await close(server)
			if (upstream.listening) await close(upstream)
		}
	})
