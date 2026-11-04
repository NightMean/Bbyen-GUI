import { AddressInfo } from 'net'
import axios from 'axios'
import { expect, test, vi } from 'vitest'
import { init } from './database'
import { createDashboardServer, dashboardPort } from './dashboardServer'
import { RefreshCoordinator } from './refreshCoordinator'
import { Config } from './config'
import {
	ImportRecoveryError, SubscriptionImportService,
} from './subscriptionImportService'
import { CookiePreviewService } from './cookiePreview'
import { CookieConnectionStore } from './cookieConnection'
import { ManualSourceSwitch } from './manualSourceSwitch'
import { CookieBellActions } from './cookieBellActions'
import { CookieSubscriptionActions } from './cookieSubscriptionActions'
import { IncompleteApiSnapshot } from './apiSourceSwitch'
import { ApiPolicyPreview } from './apiPolicyPreview'

test('serves persisted data and rejects unsupported requests', async () => {
	const db = await init({ filename: ':memory:' })
	await db.run(`INSERT INTO subscriptions
		(channelId, channelThumbnail, channelTitle) VALUES ('channel', '', 'Test')`)
	await db.run(`INSERT INTO video_observations
		(videoId, channelId, title, emailOutcome)
		VALUES ('video', 'channel', 'Example', 'sent')`)
	await db.run('UPDATE video_observations SET publishedAt=? WHERE videoId=?',
		'2026-03-28T23:30:00.000Z', 'video')
	await db.run(`INSERT INTO incidents (id, source, category, openedAt,
		lastObservedAt, occurrences, emailState)
		VALUES ('incident', 'smtp', 'other', '2026-01-01',
			'2026-01-01', 1, 'sent')`)
	const jobs = new RefreshCoordinator(db, { warn: () => undefined })
	const server = createDashboardServer(db, jobs)
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	try {
		const health = (await axios.get(`${base}/api/health`)).data
		expect(health).toMatchObject({ status: 'running',
			version: expect.any(String) })
		const channels = await axios.get(`${base}/api/channels`)
		expect(channels.status).toBe(200)
		expect(channels.data.channels[0].channelTitle).toBe('Test')
		expect(channels.data.channels[0].latestPublishedAt)
			.toBe('2026-03-28T23:30:00.000Z')
		expect((await axios.get(`${base}/api/videos`)).data.videos[0].title)
			.toBe('Example')
		const counts = await axios.get(`${base}/api/videos`, {
			params: { timeZone: 'Europe/Bratislava' },
		})
		expect(counts.data.dailyCounts).toEqual({ '2026-03-29': 1 })
		const filtered = await axios.get(`${base}/api/videos?search=nomatch`)
		expect(filtered.data.total).toBe(0)
		expect((await axios.get(`${base}/api/videos?limit=0`,
			{ validateStatus: () => true })).status).toBe(400)
		expect((await axios.get(`${base}/api/refresh`)).data.videos.state)
			.toBe('idle')
		expect((await axios.get(`${base}/api/incidents`)).data.incidents[0].source)
			.toBe('smtp')
		expect((await axios.get(`${base}/api/incidents`)).data.failedAlertCount)
			.toBe(0)
		await db.run('UPDATE incidents SET emailState=? WHERE id=?',
			'failed', 'incident')
		expect((await axios.get(`${base}/api/incidents`)).data.failedAlertCount)
			.toBe(1)
		const activity = await axios.get(`${base}/api/activity?limit=1&offset=0`)
		expect(activity.data.total).toBe(1)
		expect(activity.data.items[0].value.source).toBe('smtp')
		expect(activity.data.items[0].value.emailState).toBe('failed')
		expect((await axios.get(`${base}/api/activity?limit=0`,
			{ validateStatus: () => true })).status).toBe(400)
		expect((await axios.post(`${base}/api/channels`, null,
			{ validateStatus: () => true })).status)
			.toBe(405)
		expect((await axios.get(`${base}/api/channels?extra=1`,
			{ validateStatus: () => true })).status).toBe(404)
	} finally {
		await new Promise<void>((resolve, reject) => server.close(err =>
			err ? reject(err) : resolve()))
		await db.close()
	}
})

test('returns channels beyond the previous dashboard limit', async () => {
	const db = await init({ filename: ':memory:' })
	const jobs = new RefreshCoordinator(db, { warn: () => undefined })
	const server = createDashboardServer(db, jobs)
	try {
		for (let i = 0; i < 501; i++) {
			await db.run(`INSERT INTO subscriptions
				(channelId, channelThumbnail, channelTitle) VALUES (?, '', ?)`,
			`channel-${i}`, `Channel ${i.toString().padStart(3, '0')}`)
		}
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const port = (server.address() as AddressInfo).port
		const response = await axios.get(`http://127.0.0.1:${port}/api/channels`)
		expect(response.data.channels).toHaveLength(501)
		expect(response.data.channels[0].latestPublishedAt).toBeNull()
		expect(response.data.channels[500].channelId).toBe('channel-500')
	} finally {
		if (server.listening) await new Promise<void>((resolve, reject) =>
			server.close(err => err ? reject(err) : resolve()))
		await db.close()
	}
})

test('shows dates only from the active account source', async () => {
	const db = await init({ filename: ':memory:' })
	const jobs = new RefreshCoordinator(db, { warn: () => undefined })
	const config = { mode: 'youtube', emailSelectionPolicy: 'allowlist',
		apiEnrichment: false } as unknown as Config
	const actions = { config, manualMode: () => false,
		channelNotify: () => true } as never
	const server = createDashboardServer(db, jobs, actions)
	try {
		await db.run(`INSERT INTO subscriptions (channelId, channelTitle,
			channelThumbnail) VALUES ('channel', 'Test', '')`)
		await db.run(`INSERT INTO channel_sources
			(channelId, apiSubscribed, apiSubscribedAt)
			VALUES ('channel', 1, '2020-01-01')`)
		await db.run('INSERT INTO combined_connection VALUES (1, ?)', 'profile')
		await db.run(`INSERT INTO combined_subscription_metadata
			(profileKey, channelId, subscribedAt, observedAt)
			VALUES ('profile', 'channel', '2021-01-01', '2021-01-01')`)
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const port = (server.address() as AddressInfo).port
		const channel = async () => (await axios.get(
			`http://127.0.0.1:${port}/api/channels`)).data.channels[0]
		expect((await channel()).apiSubscribedAt).toBe('2020-01-01')
		await db.run('UPDATE channel_sources SET apiSubscribed=0')
		expect((await channel()).apiSubscribedAt).toBeNull()
		config.mode = 'cookie'
		config.apiEnrichment = true
		expect((await channel()).apiSubscribedAt).toBe('2021-01-01')
		config.apiEnrichment = false
		expect((await channel()).apiSubscribedAt).toBeNull()
	} finally {
		if (server.listening) await new Promise<void>((resolve, reject) =>
			server.close(err => err ? reject(err) : resolve()))
		await db.close()
	}
})

test('validates the listening port', () => {
	expect(dashboardPort(undefined)).toBe(3031)
	expect(dashboardPort('0')).toBe(0)
	expect(() => dashboardPort('3031x')).toThrow()
	expect(() => dashboardPort('65536')).toThrow()
})

test('requires the browser session cookie and keeps captured cookies private',
	async () => {
		const db = await init({ filename: ':memory:' })
		const jobs = new RefreshCoordinator(db, { warn: () => undefined })
		const token = 'a'.repeat(64)
		const cancel = vi.fn().mockResolvedValue(undefined)
		const inspect = vi.fn().mockResolvedValue({ candidateId: 'candidate',
			profiles: [] })
		const browser = { available: () => true, start: async () => token,
			valid: (value: string) => value === token,
			capture: async () => 'SAPISID=fixture-private', cancel }
		const actions = { config: {}, cookieBrowser: browser,
			cookiePreviews: { inspect } } as never
		const server = createDashboardServer(db, jobs, actions)
		try {
			await new Promise<void>(resolve => server.listen(0, 'localhost', resolve))
			const port = (server.address() as AddressInfo).port
			const base = `http://localhost:${port}/api/cookies/browser`
			expect((await axios.post(`${base}/finish`, {},
				{ validateStatus: () => true })).status).toBe(409)
			const start = await axios.post(`${base}/start`, {})
			expect(start.data).toEqual({ started: true })
			const cookie = start.headers['set-cookie']?.[0].split(';')[0] ?? ''
			expect(cookie).toBe(`bbyen_browser=${token}`)
			const result = await axios.post(`${base}/finish`, {}, {
				headers: { Cookie: cookie },
			})
			expect(result.data).toEqual({ candidateId: 'candidate', profiles: [] })
			expect(JSON.stringify(result.data)).not.toContain('fixture-private')
			expect(inspect).toHaveBeenCalledWith('SAPISID=fixture-private')
			expect(cancel).toHaveBeenCalledWith(token)
			inspect.mockRejectedValueOnce(new Error('provider fixture failure'))
			const failed = await axios.post(`${base}/finish`, {}, {
				headers: { Cookie: cookie }, validateStatus: () => true,
			})
			expect(failed.status).toBe(422)
			expect(failed.data.browserClosed).toBe(true)
			expect(JSON.stringify(failed.data)).not.toContain('provider fixture')
		} finally {
			if (server.listening) await new Promise<void>((resolve, reject) =>
				server.close(err => err ? reject(err) : resolve()))
			await db.close()
		}
	})

test('returns a safe reference for server failures', async () => {
	const db = await init({ filename: ':memory:' })
	const jobs = new RefreshCoordinator(db, { warn: () => undefined })
	const server = createDashboardServer(db, jobs)
	const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
	try {
		await db.exec('DROP TABLE incidents')
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const port = (server.address() as AddressInfo).port
		const result = await axios.get(`http://127.0.0.1:${port}/api/incidents`, {
			validateStatus: () => true,
		})
		expect(result.status).toBe(500)
		expect(result.data.reference).toMatch(/^[a-f0-9-]{36}$/)
		expect(log).toHaveBeenCalledWith(expect.stringContaining(
			`GET /api/incidents 500 reference=${result.data.reference}`))
		expect(JSON.stringify(result.data)).not.toContain('SQLITE')
	} finally {
		log.mockRestore()
		if (server.listening) await new Promise<void>((resolve, reject) =>
			server.close(err => err ? reject(err) : resolve()))
		await db.close()
	}
})

test('refreshes channels after an import with uncertain acknowledgement',
	async () => {
		const db = await init({ filename: ':memory:' })
		const jobs = new RefreshCoordinator(db, { warn: () => undefined })
		const refresh = vi.fn()
		const actions = { config: {}, refresh, imports: { apply: async () => {
			throw new ImportRecoveryError('changed')
		} } } as never
		const server = createDashboardServer(db, jobs, actions)
		try {
			await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
			const port = (server.address() as AddressInfo).port
			const result = await axios.post(
				`http://127.0.0.1:${port}/api/subscriptions/import/apply`,
				{ previewId: 'preview', conflictChoice: 'keep', acceptPartial: false },
				{ validateStatus: () => true })
			expect(result.status).toBe(500)
			expect(refresh).toHaveBeenCalledWith('subscriptions')
		} finally {
			if (server.listening) await new Promise<void>((resolve, reject) =>
				server.close(err => err ? reject(err) : resolve()))
			await db.close()
		}
	})

test('requires a current review before changing API email policy', async () => {
	const db = await init({ filename: ':memory:' })
	const jobs = new RefreshCoordinator(db, { warn: () => undefined })
	const id = 'UC0000000000000000000001'
	const config = { mode: 'youtube', emailSelectionPolicy: 'allowlist',
		whitelistedChannelIds: [], blacklistedChannelIds: [] } as unknown as Config
	await db.run('INSERT INTO subscriptions ' +
		'(channelId, channelTitle, channelThumbnail) VALUES (?, ?, ?)', id, id, '')
	const actions = { config, apiPolicyPreview: new ApiPolicyPreview(db, config),
		saveGeneral: async (settings: { emailSelectionPolicy: 'blocklist' }) => {
			config.emailSelectionPolicy = settings.emailSelectionPolicy
		}, refresh: () => undefined } as never
	const server = createDashboardServer(db, jobs, actions)
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	const settings = { initialBacklog: { mode: 'none' },
		videoRetentionDays: null, emailOnError: false,
		emailSelectionPolicy: 'blocklist' }
	try {
		expect((await axios.post(`${base}/api/settings`, { settings },
			{ validateStatus: () => true })).status).toBe(409)
		const review = (await axios.post(`${base}/api/email/policy/preview`,
			{ policy: 'blocklist' })).data
		expect(review.changes).toHaveLength(1)
		config.blacklistedChannelIds = [{ id }]
		expect((await axios.post(`${base}/api/settings`, { settings,
			previewId: review.previewId }, { validateStatus: () => true })).status)
			.toBe(409)
		const current = (await axios.post(`${base}/api/email/policy/preview`,
			{ policy: 'blocklist' })).data
		await axios.post(`${base}/api/settings`, { settings,
			previewId: current.previewId })
		expect(config.emailSelectionPolicy).toBe('blocklist')
	} finally {
		await new Promise<void>((resolve, reject) => server.close(err =>
			err ? reject(err) : resolve()))
		await db.close()
	}
})

test('confirms the cookie profile before subscribing and setting the bell',
	async () => {
		const db = await init({ filename: ':memory:' })
		const jobs = new RefreshCoordinator(db, { warn: () => undefined })
		const profileId = 'UC0000000000000000000001'
		const channelId = 'UC0000000000000000000002'
		const subscribe = vi.fn().mockResolvedValue('confirmed')
		const bell = vi.fn().mockResolvedValue('confirmed')
		const backlog = vi.fn().mockResolvedValue(undefined)
		const actions = { config: { mode: 'cookie' },
			cookieStatus: async () => ({ channelId: profileId }),
			setCookieBacklog: backlog,
			subscriptionActions: { change: subscribe }, bellActions: { change: bell },
		} as never
		const server = createDashboardServer(db, jobs, actions)
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const port = (server.address() as AddressInfo).port
		const url = `http://127.0.0.1:${port}/api/channels/subscription`
		const body = { channelId, profileId, subscribed: true, preference: 'all',
			initialBacklog: { mode: 'newest', count: 2 } }
		try {
			const response = await axios.post(url, body)
			expect(response.data).toEqual({ outcome: 'confirmed', bell: 'confirmed' })
			expect(bell).toHaveBeenCalledWith(channelId, 'all')
			expect(backlog).toHaveBeenCalledWith(channelId, body.initialBacklog)
			expect(backlog.mock.invocationCallOrder[0])
				.toBeLessThan(subscribe.mock.invocationCallOrder[0])
			const mismatch = await axios.post(url, { ...body, profileId: channelId },
				{ validateStatus: () => true })
			expect(mismatch.status).toBe(409)
			expect(subscribe).toHaveBeenCalledTimes(1)
			expect(backlog).toHaveBeenCalledTimes(1)
			bell.mockRejectedValueOnce(new Error('unavailable'))
			expect((await axios.post(url, body)).data)
				.toEqual({ outcome: 'confirmed', bell: 'unavailable' })
			subscribe.mockResolvedValueOnce('uncertain')
			expect((await axios.post(url, body)).data)
				.toEqual({ outcome: 'uncertain', bell: null })
			expect(bell).toHaveBeenCalledTimes(2)
		} finally {
			await new Promise<void>((resolve, reject) => server.close(err =>
				err ? reject(err) : resolve()))
			await db.close()
		}
	})

test('does not execute a queued write after a source switch enters recovery',
	async () => {
		const db = await init({ filename: ':memory:' })
		const jobs = new RefreshCoordinator(db, { warn: () => undefined })
		const config = { mode: 'youtube',
			emailSelectionPolicy: 'allowlist' } as Config
		let started!: () => void, release!: () => void
		const entered = new Promise<void>(resolve => { started = resolve })
		const resume = new Promise<void>(resolve => { release = resolve })
		let added = false
		const actions = { config, manualMode: () => false,
			add: async () => { added = true }, refresh: () => undefined,
			apiManualSwitch: { apply: async () => {
				started(); await resume; config.manualTransitionPending = true
				return { pending: true, cleanupPending: false }
			} } } as never
		const server = createDashboardServer(db, jobs, actions)
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		try {
			const switching = axios.post(`${base}/api/source/manual/apply`,
				{ previewId: 'fixture' })
			await entered
			const writing = axios.post(`${base}/api/channels`,
				{ channelId: 'UC0000000000000000000001' },
				{ validateStatus: () => true })
			release()
			await switching
			expect((await writing).status).toBeGreaterThanOrEqual(400)
			expect(added).toBe(false)
		} finally {
			release()
			await new Promise<void>((resolve, reject) => server.close(error =>
				error ? reject(error) : resolve()))
			await db.close()
		}
	})

test('validates writes and schedules refresh after saving', async () => {
	const db = await init({ filename: ':memory:' })
	const jobs = new RefreshCoordinator(db, { warn: () => undefined })
	const calls: string[] = []
	const id = 'UCabcdefghijklmnopqrstuv'
	const other = 'UC0000000000000000000002'
	const config = { mode: 'whitelist', whitelistedChannelIds: [{ id }],
		email: { auth: { pass: 'fixture' } } } as Config
	const cookieStore = new CookieConnectionStore(db)
	let bell: 'all' | 'personalized' = 'all'
	let subscribed = false
	const apiActions = {
		status: async () => ({ profileKey: id, canManage: true }),
		unsubscribe: async () => 'confirmed',
		undo: async () => 'confirmed',
		review: async () => ({ current: false, previousTarget: false }),
		acknowledge: async () => undefined,
	}
	const cookiePreviews = new CookiePreviewService(db, {
		discover: async () => ({ cookieHeader: 'SAPISID=synthetic-fixture',
			profiles: [{ name: 'Profile', selected: true, selectable: true,
				channelId: id }] }),
		fetch: async () => [{ channelId: id, title: 'Channel',
			notificationState: 'all', isAllNotifications: true }],
	})
	const server = createDashboardServer(db, jobs, {
		config,
		setCookieBacklog: async () => undefined,
		apiSubscriptionActions: apiActions as never,
		imports: new SubscriptionImportService('unused', {} as Config),
		cookiePreviews,
		cookieStatus: () => cookieStore.status(),
		verifyApiProfile: async profile => {
			if (profile !== id) throw new Error('Profile mismatch.')
		},
		remoteDesktopAuth: {
			start: async (port: unknown) => ({ id: 'fixture', url: String(port) }),
			finish: async () => undefined,
		} as never,
		combinedMode: {
			review: async () => ({ previewId: 'fixture', continuing: [] }),
			apply: async () => { config.apiEnrichment = true
				return { cleanupPending: false, apiEnrichment: true } },
		} as never,
		apiSourceSwitch: {
			review: async () => { throw new IncompleteApiSnapshot('fixture') },
		} as never,
		compareIdentities: async () => ({ matches: true,
			api: { channelId: id, title: 'API' },
			cookie: { channelId: id, name: 'Cookie' } }),
		cookieCleanupPending: () => cookieStore.cleanupPending(),
		manualSwitch: new ManualSourceSwitch(db, config, 'unused', 'unused',
			'unused', cookiePreviews),
		bellActions: new CookieBellActions(db, config, cookieStore, async () => {
			const connection = await cookieStore.read()
			if (!connection) throw new Error('No fixture connection.')
			const channels = [{ channelId: id, title: 'Channel',
				notificationState: bell, isAllNotifications: bell === 'all' }]
			if (subscribed) channels.push({ channelId: other, title: 'Other',
				notificationState: 'all', isAllNotifications: true })
			await cookieStore.refresh(connection.generation, channels)
			return { status: 'success', total: 1, succeeded: 1, failed: 0,
				skipped: 0, failedChannels: [] }
		}, async () => { bell = 'personalized' }, async () => 'fixture-action'),
		subscriptionActions: new CookieSubscriptionActions(db, config, cookieStore,
			async () => {
				const connection = await cookieStore.read()
				if (!connection) throw new Error('No fixture connection.')
				const channels = [{ channelId: id, title: 'Channel',
					notificationState: bell, isAllNotifications: bell === 'all' }]
				if (subscribed) channels.push({ channelId: other, title: 'Other',
					notificationState: 'all', isAllNotifications: true })
				await cookieStore.refresh(connection.generation, channels)
				return { status: 'success', total: 1, succeeded: 1, failed: 0,
					skipped: 0, failedChannels: [] }
			}, { subscribe: async () => { subscribed = true },
				unsubscribe: async () => { subscribed = false } }),
		activateCookie: async (candidate, preview) => {
			const confirmed = await cookiePreviews.confirm(candidate, preview)
			await cookieStore.activate(confirmed.cookieHeader, confirmed.profile,
				confirmed.channels)
			config.mode = 'cookie'
		},
		add: async id => { calls.push(id) },
		resolve: async input => input,
		setNotify: async (id, notify) => { calls.push(`${id}:${notify}`) },
		setApiList: async () => undefined,
		remove: async id => { calls.push(`remove:${id}`) },
		manualMode: () => config.mode === 'whitelist',
		channelNotify: () => true,
		emailSettings: () => ({ settings: { host: 'smtp.example.test', port: 465,
			secure: true, sendingContact: 'sender@example.test',
			destination: 'recipient@example.test' }, userFromEnvironment: false,
		passFromEnvironment: false }),
		saveEmail: async () => undefined,
		saveCredentials: async () => undefined,
		testEmail: async () => 'sent',
		saveSchedule: async () => undefined,
		saveGeneral: async () => undefined,
		saveUnsubscribePreference: async value => {
			config.confirmUnsubscribe = value
		},
		refresh: kind => { calls.push(kind) },
	})
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	try {
		const oauth = await axios.post(`${base}/api/oauth/desktop/start`,
			{ port: 3040 })
		expect(oauth.data).toEqual({ id: 'fixture', url: '3040' })
		config.manualTransitionPending = true
		expect((await axios.post(`${base}/api/refresh`, { kind: 'videos' },
			{ validateStatus: () => true })).status).toBe(503)
		expect((await axios.get(`${base}/api/cookies/status`))
			.data.manualTransitionPending).toBe(true)
		config.manualTransitionPending = false
		expect((await axios.post(`${base}/api/oauth/desktop/finish`, {}))
			.data.authorized).toBe(true)
		expect((await axios.get(`${base}/oauth-helper.cjs`)).status).toBe(200)
		expect((await axios.post(`${base}/api/cookies/compare-identity`, {},
			{ validateStatus: () => true })).status).toBe(409)
		const exported = await axios.get(`${base}/api/subscriptions/export`)
		expect(exported.data.whitelistedChannelIds).toEqual([{ id }])
		expect(exported.data.blacklistedChannelIds).toBeNull()
		expect(JSON.stringify(exported.data)).not.toContain('fixture')
		const bad = await axios.post(`${base}/api/channels`, { channelId: id }, {
			headers: { Origin: 'http://other.example' }, validateStatus: () => true,
		})
		expect(bad.status).toBe(403)
		const invalid = await axios.post(`${base}/api/channels`,
			{ channelId: 'invalid' }, { validateStatus: () => true })
		expect(invalid.status).toBe(400)
		const invalidBacklog = await axios.post(`${base}/api/channels`,
			{ channelId: id, initialBacklog: { mode: 'newest', count: 0 } },
			{ validateStatus: () => true })
		expect(invalidBacklog.status).toBe(400)
		expect(calls).toEqual([])
		const result = await axios.post(`${base}/api/channels`, { channelId: id })
		expect(result.status).toBe(202)
		expect(calls).toEqual([id, 'subscriptions'])
		await db.run(`INSERT INTO subscriptions (channelId, channelTitle,
			channelThumbnail) VALUES (?, 'Fixture name', '')`, id)
		const resolved = await axios.post(`${base}/api/channels/resolve`,
			{ input: id })
		expect(resolved.data).toEqual({ channelId: id, title: 'Fixture name',
			tracked: true, emailEnabled: true })
		await db.run('DELETE FROM subscriptions WHERE channelId=?', id)
		const refresh = await axios.post(`${base}/api/refresh`, { kind: 'videos' })
		expect(refresh.status).toBe(202)
		expect(calls).toEqual([id, 'subscriptions', 'videos'])
		const invalidRefresh = await axios.post(`${base}/api/refresh`,
			{ kind: 'other' }, { validateStatus: () => true })
		expect(invalidRefresh.status).toBe(400)
		const muted = await axios.post(`${base}/api/channels/notify`,
			{ channelId: id, notify: false })
		expect(muted.data.notify).toBe(false)
		expect(calls).toContain(`${id}:false`)
		await axios.post(`${base}/api/channels/remove`, { channelId: id })
		expect(calls.slice(-2)).toEqual([`remove:${id}`, 'subscriptions'])
		config.mode = 'youtube'
		await db.run(`INSERT INTO api_account_identity (id, channelId, title)
			VALUES (1, ?, 'API profile')`, id)
		expect((await axios.get(`${base}/api/cookies/status`)).data.apiProfile)
			.toEqual({ channelId: id, title: 'API profile' })
		const inspected = await axios.post(`${base}/api/cookies/inspect`,
			{ cookie: 'SAPISID=synthetic-fixture' })
		expect(JSON.stringify(inspected.data)).not.toContain('synthetic-fixture')
		expect((await axios.post(`${base}/api/cookies/compare`, {
			candidateId: inspected.data.candidateId,
			profileId: inspected.data.profiles[0].profileId, keepApi: true,
		})).status).toBe(200)
		expect((await axios.post(`${base}/api/cookies/compare`, {
			candidateId: inspected.data.candidateId,
			profileId: inspected.data.profiles[0].profileId, keepApi: 'yes',
		}, { validateStatus: () => true })).status).toBe(400)
		const compared = await axios.post(`${base}/api/cookies/compare`, {
			candidateId: inspected.data.candidateId,
			profileId: inspected.data.profiles[0].profileId,
		})
		expect(compared.data.start[0].channelId).toBe(id)
		await axios.post(`${base}/api/cookies/activate`, {
			candidateId: inspected.data.candidateId,
			previewId: compared.data.previewId,
		})
		const cookieStatus = await axios.get(`${base}/api/cookies/status`)
		expect(cookieStatus.data.mode).toBe('cookie')
		const incomplete = await axios.post(`${base}/api/source/api/preview`, {},
			{ validateStatus: () => true })
		expect(incomplete.status).toBe(409)
		expect(incomplete.data.error).toMatch(/omitted subscriptions/)
		expect((await axios.post(`${base}/api/combined/preview`,
			{ direction: 'invalid' }, { validateStatus: () => true })).status)
			.toBe(400)
		const combined = await axios.post(`${base}/api/combined/preview`,
			{ direction: 'enable' })
		const applied = await axios.post(`${base}/api/combined/apply`,
			{ previewId: combined.data.previewId })
		expect(applied.data.apiEnrichment).toBe(true)
		expect((await axios.get(`${base}/api/cookies/status`)).data.apiEnrichment)
			.toBe(true)
		config.apiEnrichment = false
		expect((await axios.post(`${base}/api/cookies/compare-identity`, {}))
			.data.matches).toBe(true)
		expect(JSON.stringify(cookieStatus.data)).not.toContain('synthetic-fixture')
		const cookieChannels = (await axios.get(`${base}/api/channels`)).data
		expect(cookieChannels.cookieMode).toBe(true)
		const invalidBell = await axios.post(`${base}/api/channels/bell`,
			{ channelId: id, preference: 'invalid' },
			{ validateStatus: () => true })
		expect(invalidBell.status).toBe(400)
		const changedBell = await axios.post(`${base}/api/channels/bell`,
			{ channelId: id, preference: 'personalized' },
			{ validateStatus: () => true })
		expect(changedBell.status).toBe(200)
		expect(changedBell.data.outcome).toBe('confirmed')
		expect(cookieChannels.cookieStale).toBe(false)
		expect(cookieChannels.channels[0].bellState).toBe('all')
		const events = (await axios.get(`${base}/api/channel-events`)).data.events
		expect(events).toMatchObject([
			{ channelId: id, previousState: 'all', currentState: 'personalized' },
			{ channelId: id, previousState: null, currentState: 'all' },
		])
		await db.run('UPDATE subscriptions SET channelTitle=? WHERE channelId=?',
			'Renamed', id)
		await db.run(`INSERT INTO channel_title_events
			(channelId, previousTitle, currentTitle, observedAt)
			VALUES (?, 'Old', 'Older', '2000-01-01T00:00:00.000Z')`, id)
		const titles = (await axios.get(`${base}/api/title-events`)).data.events
		expect(titles).toMatchObject([{ previousTitle: 'Channel',
			currentTitle: 'Renamed' }])
		const subscription = `${base}/api/channels/subscription`
		expect((await axios.post(subscription, { channelId: other,
			subscribed: true })).data.outcome).toBe('confirmed')
		expect((await axios.post(subscription, { channelId: other,
			subscribed: false })).data.outcome).toBe('confirmed')
		const removed = (await axios.get(`${base}/api/channels`)).data.channels
			.find((item: any) => item.channelId === other)
		expect(removed.undoAvailable).toBe(1)
		const undo = await axios.post(`${subscription}/undo`, { channelId: other })
		expect(undo.data).toEqual({ subscription: 'confirmed', bell: 'unchanged' })
		config.cookieStale = true
		expect((await axios.get(`${base}/api/channels`)).data.cookieStale)
			.toBe(true)
		const blocked = await axios.post(`${base}/api/channels`, { channelId: id },
			{ validateStatus: () => true })
		expect(blocked.status).toBe(409)
		expect(calls.filter(call => call === id)).toHaveLength(1)
		config.mode = 'youtube'
		config.emailSelectionPolicy = 'allowlist'
		await db.run(`INSERT INTO channel_sources (channelId, apiSubscribed)
			VALUES (?, 1)`, id)
		await db.run(`INSERT INTO api_subscription_actions
			(id, profileKey, channelId, target, state, startedAt)
			VALUES ('action', ?, ?, 0, 'uncertain', '2026-01-01')`, id, id)
		const apiStatus = (await axios.get(`${base}/api/youtube-actions`)).data
		expect(apiStatus.canManage).toBe(true)
		expect(apiStatus.channels).toMatchObject([{ channelId: id,
			apiSubscribed: 1, uncertain: 1 }])
		expect((await axios.post(subscription, { channelId: id,
			subscribed: false })).data.outcome).toBe('confirmed')
		expect((await axios.post(`${subscription}/undo`, { channelId: id })).data)
			.toEqual({ subscription: 'confirmed', bell: 'unavailable' })
		expect((await axios.post(`${subscription}/review`, { channelId: id })).data)
			.toEqual({ current: false, previousTarget: false })
		const activity = (await axios.get(`${base}/api/activity`)).data
		expect(activity.items.some((item: { kind: string }) =>
			item.kind === 'apiSubscription')).toBe(true)
		let finish!: () => void
		const hold = new Promise<void>(resolve => { finish = resolve })
		const work = jobs.run('videos', async () => {
			await hold
			return { status: 'success', total: 0, succeeded: 0, failed: 0,
				skipped: 0, failedChannels: [] }
		})
		try {
			const status = await axios.get(`${base}/api/refresh`, { timeout: 1000 })
			expect(['queued', 'running']).toContain(status.data.videos.state)
		} finally { finish(); await work }
	} finally {
		cookiePreviews.dispose()
		await new Promise<void>((resolve, reject) => server.close(err =>
			err ? reject(err) : resolve()))
		await db.close()
	}
})
