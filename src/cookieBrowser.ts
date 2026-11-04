import { randomBytes } from 'crypto'
import { ChildProcess, spawn } from 'child_process'
import fs from 'fs/promises'
import net from 'net'
import axios from 'axios'
import { captureYouTubeCookies } from './cookieBrowserProtocol'

const LIFETIME = 10 * 60_000

type Socket = {
	addEventListener: (type: string, listener: (event: any) => void) => void,
	send: (data: string) => void,
	close: () => void,
}
type SocketConstructor = new (url: string) => Socket

const websocket = (): SocketConstructor | undefined =>
	(globalThis as unknown as { WebSocket?: SocketConstructor }).WebSocket

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const allocatePort = (): Promise<number> => new Promise(
	(resolve, reject) => {
		const server = net.createServer()
		server.once('error', () => reject(new Error('Browser port unavailable.')))
		server.listen(0, 'localhost', () => {
			const address = server.address()
			if (!address || typeof address === 'string') {
				server.close(); reject(new Error('Browser port unavailable.')); return
			}
			server.close(err => err ? reject(err) : resolve(address.port))
		})
	},
)

const portOpen = (port: number): Promise<boolean> => new Promise(resolve => {
	const socket = net.connect(port, 'localhost')
	const finish = (ok: boolean) => { socket.destroy(); resolve(ok) }
	socket.setTimeout(500, () => finish(false))
	socket.once('connect', () => finish(true))
	socket.once('error', () => finish(false))
})

/** Owns one isolated, short-lived browser session. */
export class CookieBrowser {
	private session?: { token: string, directory: string, debugPort: number,
		proxyPort: number,
		children: ChildProcess[],
		timer: NodeJS.Timeout }
	private starting = false
	private stopping = false
	private cleanupPending?: string

	constructor(private readonly warn: (message: string) => void = () => {}) {}

	private report(message: string): void {
		try { this.warn(message) } catch {
			// Diagnostics must not mask the original failure.
		}
	}

	available(): boolean {
		return process.platform === 'linux' && !!websocket() &&
			process.env.BBYEN_COOKIE_BROWSER_ENABLED === '1'
	}

	valid(token: string | undefined): boolean {
		return !!token && token === this.session?.token
	}

	proxyPort(token: string | undefined): number | undefined {
		return this.valid(token) ? this.session?.proxyPort : undefined
	}

	async start(): Promise<string> {
		if (!this.available()) throw new Error('Interactive browser unavailable.')
		if (this.starting || this.stopping || this.session) {
			throw new Error('Browser already running.')
		}
		this.starting = true
		let directory: string | undefined
		const children: ChildProcess[] = []
		const diagnostics = new Map<ChildProcess, string>()
		try {
			if (this.cleanupPending) {
				await fs.rm(this.cleanupPending, { recursive: true, force: true })
				this.cleanupPending = undefined
			}
			const vncPort = await allocatePort()
			let proxyPort = await allocatePort()
			for (let attempt = 0; proxyPort === vncPort && attempt < 5; attempt++) {
				proxyPort = await allocatePort()
			}
			if (proxyPort === vncPort) throw new Error('Browser ports unavailable.')
			let debugPort = await allocatePort()
			for (let attempt = 0; (debugPort === vncPort ||
					debugPort === proxyPort) &&
					attempt < 5; attempt++) debugPort = await allocatePort()
			if (debugPort === vncPort || debugPort === proxyPort) {
				throw new Error('Browser ports unavailable.')
			}
			directory = await fs.mkdtemp('/dev/shm/bbyen-browser-')
			const restricted = process.getuid?.() === 0
			if (restricted) await fs.chown(directory, 65534, 65534)
			// Do not expose service credentials to the browser or its helpers.
			const baseEnv: NodeJS.ProcessEnv = { PATH: process.env.PATH,
				LANG: process.env.LANG, TZ: process.env.TZ, HOME: directory }
			const run = (name: string, args: string[], env = baseEnv,
				displayOutput = false) => {
				const child = spawn(name, args, { env,
					stdio: ['ignore', displayOutput ? 'pipe' : 'ignore', 'pipe'],
					detached: true,
					...(restricted ? { uid: 65534, gid: 65534 } : {}) })
				// Retain only known error classes; stderr can contain private URLs.
				child.stderr?.on('data', (chunk: Buffer) => {
					const text = chunk.subarray(0, 4096).toString('utf8')
					if (/permission denied|EACCES/i.test(text)) {
						diagnostics.set(child, 'permission denied')
					} else if (/no space left|ENOSPC/i.test(text)) {
						diagnostics.set(child, 'storage full')
					} else if (/address already in use|EADDRINUSE/i.test(text)) {
						diagnostics.set(child, 'port unavailable')
					}
				})
				child.on('error', () => undefined)
				children.push(child)
				return child
			}
			const xvfb = run('Xvfb', ['-displayfd', '1', '-screen', '0',
				'1280x800x24', '-nolisten', 'tcp'], baseEnv, true)
			const display = await new Promise<string>((resolve, reject) => {
				let output = ''
				const timer = setTimeout(() => reject(new Error('Display timed out.')),
					5000)
				xvfb.once('error', () => { clearTimeout(timer); reject(
					new Error('Display failed to start.')) })
				xvfb.once('exit', () => { clearTimeout(timer); reject(
					new Error('Display stopped.')) })
				xvfb.stdout?.on('data', chunk => {
					output += chunk.toString()
					if (output.length > 20) {
						clearTimeout(timer); reject(new Error('Invalid display.')); return
					}
					if (!output.includes('\n')) return
					clearTimeout(timer)
					const number = output.trim()
					if (!/^\d{1,4}$/.test(number)) reject(new Error('Invalid display.'))
					else resolve(`:${number}`)
				})
			})
			const env = { ...baseEnv, DISPLAY: display, HOME: directory,
				XDG_CONFIG_HOME: directory }
			run('x11vnc', ['-display', display, '-localhost', '-forever', '-shared',
				'-nopw', '-rfbport', String(vncPort)], env)
			run('chromium', ['--no-sandbox', '--disable-dev-shm-usage',
				'--no-first-run',
				'--incognito', `--user-data-dir=${directory}`,
				`--remote-debugging-port=${debugPort}`, 'https://www.youtube.com/'], env)
			run('websockify', ['--web=/usr/share/novnc',
				`localhost:${proxyPort}`, `localhost:${vncPort}`])
			let ready = false
			for (let i = 0; i < 100; i++) {
				const stopped = children.find(child => child.exitCode !== null ||
					child.signalCode)
				if (stopped) {
					const cause = diagnostics.get(stopped) ?? 'unknown cause'
					this.report('Sign-in browser stopped: ' +
						`${stopped.spawnfile}; ${cause}.`)
					throw new Error(`Browser process stopped: ${stopped.spawnfile}`)
				}
				try {
					await axios.get(`http://localhost:${debugPort}/json/version`,
						{ timeout: 500 })
					await axios.get(`http://localhost:${proxyPort}/vnc.html`,
						{ timeout: 500 })
					if (!await portOpen(vncPort)) throw new Error('Display unavailable.')
					ready = true; break
				} catch { await delay(100) }
			}
			if (!ready) throw new Error('Interactive browser did not start.')
			const token = randomBytes(32).toString('hex')
			const timer = setTimeout(() => {
				void this.cancel(token).catch(() =>
					this.report('Could not clean up the sign-in browser session.'))
			}, LIFETIME)
			timer.unref()
			this.session = { token, directory, debugPort, proxyPort, children, timer }
			return token
		} catch (error) {
			children.forEach(child => this.stopProcess(child))
			await delay(300)
			children.forEach(child => this.stopProcess(child, 'SIGKILL'))
			if (directory) {
				this.cleanupPending = directory
				try {
					await fs.rm(directory, { recursive: true, force: true })
					this.cleanupPending = undefined
				} catch {
					this.report('Sign-in browser cleanup will be retried.')
				}
			}
			throw error
		} finally { this.starting = false }
	}

	async capture(token: string): Promise<string> {
		if (!this.valid(token)) throw new Error('Browser session expired.')
		const debugPort = this.session!.debugPort
		const response = await axios.get(`http://localhost:${debugPort}/json/list`,
			{ timeout: 3000 })
		const pages = Array.isArray(response.data) ? response.data : []
		const page = pages.find((item: any) => {
			try { return item.type === 'page' &&
				new URL(item.url).hostname === 'www.youtube.com' }
			catch { return false }
		})
		if (!page || typeof page.webSocketDebuggerUrl !== 'string') {
			throw new Error('Open YouTube and sign in before continuing.')
		}
		const wsUrl = new URL(page.webSocketDebuggerUrl)
		if (wsUrl.hostname !== 'localhost' || Number(wsUrl.port) !== debugPort) {
			throw new Error('Invalid browser connection.')
		}
		const SocketClass = websocket()
		if (!SocketClass) throw new Error('Interactive browser unavailable.')
		const socket = new SocketClass(wsUrl.toString())
		try {
			const cookies = await new Promise<unknown>((resolve, reject) => {
				let finished = false
				const fail = (message: string) => {
					if (finished) return
					finished = true; clearTimeout(timer); reject(new Error(message))
				}
				const timer = setTimeout(() => fail('Browser timed out.'), 10000)
				socket.addEventListener('error', () => {
					fail('Browser connection failed.')
				})
				socket.addEventListener('open', () => {
					try {
						socket.send(JSON.stringify({ id: 1, method: 'Page.navigate',
							params: { url: 'https://www.youtube.com/robots.txt' } }))
					} catch { fail('Browser connection failed.') }
				})
				socket.addEventListener('message', event => {
					if (finished) return
					try {
						const message = JSON.parse(String(event.data))
						if (message.id === 1 && message.error) {
							fail('Could not open YouTube.')
						} else if (message.id === 1) {
							setTimeout(() => {
								if (finished) return
								try {
									socket.send(JSON.stringify({ id: 2,
										method: 'Network.getCookies', params: {
											urls: ['https://www.youtube.com/youtubei/v1/browse'],
										} }))
								} catch { fail('Browser connection failed.') }
							}, 2000)
						} else if (message.id === 2) {
							if (message.error) {
								fail('Could not read browser cookies.')
							}
							else {
								finished = true; clearTimeout(timer)
								resolve(message.result?.cookies)
							}
						}
					} catch {
						fail('Invalid browser response.')
					}
				})
			})
			if (!this.valid(token)) throw new Error('Browser session expired.')
			return captureYouTubeCookies(cookies)
		} finally { socket.close() }
	}

	async cancel(token: string): Promise<void> {
		if (!this.valid(token)) return
		const session = this.session!
		this.session = undefined
		this.stopping = true
		this.cleanupPending = session.directory
		clearTimeout(session.timer)
		try {
			for (const child of session.children) this.stopProcess(child)
			await delay(300)
			for (const child of session.children) this.stopProcess(child, 'SIGKILL')
			await fs.rm(session.directory, { recursive: true, force: true })
			this.cleanupPending = undefined
		} finally { this.stopping = false }
	}

	private stopProcess(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM') {
		if (!child.pid) return
		try { process.kill(-child.pid, signal) } catch {
			// The process group may already have exited.
		}
	}
}
