import { expect, test } from 'vitest'
import { captureYouTubeCookies } from './cookieBrowserProtocol'

test('captures YouTube cookies and requires a signed-in session', () => {
	const cookies = [
		{ domain: '.youtube.com', path: '/', name: 'SAPISID', value: 'fixture' },
		{ domain: '.youtube.com', path: '/', name: 'LOGIN_INFO', value: 'fixture' },
		{ domain: '.google.com', path: '/', name: 'SID', value: 'private' },
		{ domain: '.youtube.com', path: '/watch', name: 'scoped', value: 'x' },
	]
	expect(captureYouTubeCookies(cookies)).toBe('SAPISID=fixture; ' +
		'LOGIN_INFO=fixture')
	expect(() => captureYouTubeCookies(cookies.slice(0, 1))).toThrow('Sign in')
	expect(() => captureYouTubeCookies([
		{ name: 'SAPISID', value: 'fixture' },
		{ name: 'LOGIN_INFO', value: 'fixture' },
	])).toThrow('Sign in')
	expect(() => captureYouTubeCookies(null)).toThrow('invalid')
})
