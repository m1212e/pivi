import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAppUrl } from './appFetch';
import { CHUNK_BYTES, fetchAppUrlChunked } from './chunkedFetch';
import type { AppInstance } from './runtime';

vi.mock('./appFetch', () => ({ fetchAppUrl: vi.fn() }));
const fetchMock = vi.mocked(fetchAppUrl);

const app = {} as AppInstance;
const SIZE = Math.floor(CHUNK_BYTES * 2.5);
// Byte i of the fake file is i % 251, so stitching mistakes change the content.
const file = Uint8Array.from({ length: SIZE }, (_, i) => i % 251);

// A server that honours single ranges like googlevideo does.
function serveRanges() {
	fetchMock.mockImplementation((_app, _url, init) => {
		const range = init?.headers?.range;
		if (!range) return Promise.resolve(new Response(file));
		const [, a, b] = /bytes=(\d+)-(\d*)/.exec(range)!;
		const start = Number(a);
		const end = Math.min(b ? Number(b) : SIZE - 1, SIZE - 1);
		return Promise.resolve(
			new Response(file.slice(start, end + 1), {
				status: 206,
				headers: { 'content-range': `bytes ${start}-${end}/${SIZE}`, 'content-type': 'video/mp4' }
			})
		);
	});
}

const requestedRanges = () => fetchMock.mock.calls.map(([, , init]) => init?.headers?.range);

// vitest's own deep equality walks these 26 MB arrays element by element,
// which alone takes ten times the 5 s timeout, so bytes are compared natively.
function expectSameBytes(actual: Uint8Array, expected: Uint8Array) {
	expect(actual.byteLength).toBe(expected.byteLength);
	expect(Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength).equals(expected)).toBe(
		true
	);
}

afterEach(() => fetchMock.mockReset());

describe('fetchAppUrlChunked', () => {
	it('passes a small range through as one request', async () => {
		serveRanges();
		const response = await fetchAppUrlChunked(app, 'https://cdn/x', 'bytes=0-999');
		expect(response.status).toBe(206);
		expect((await response.arrayBuffer()).byteLength).toBe(1000);
		expect(requestedRanges()).toEqual(['bytes=0-999']);
	});

	it('splits an open-ended range into bounded requests', async () => {
		serveRanges();
		const start = 1234;
		const response = await fetchAppUrlChunked(app, 'https://cdn/x', `bytes=${start}-`);
		expect(response.status).toBe(206);
		expect(response.headers.get('content-range')).toBe(`bytes ${start}-${SIZE - 1}/${SIZE}`);
		expect(response.headers.get('content-length')).toBe(String(SIZE - start));
		expectSameBytes(new Uint8Array(await response.arrayBuffer()), file.slice(start));
		expect(requestedRanges()).toHaveLength(3);
	});

	it('answers a request without Range with the whole file as a 200', async () => {
		serveRanges();
		const response = await fetchAppUrlChunked(app, 'https://cdn/x', undefined);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-range')).toBeNull();
		expectSameBytes(new Uint8Array(await response.arrayBuffer()), file);
	});

	it('stops fetching once the reader cancels', async () => {
		serveRanges();
		const response = await fetchAppUrlChunked(app, 'https://cdn/x', 'bytes=0-');
		const reader = response.body!.getReader();
		await reader.read();
		await reader.cancel();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('hands back a server that ignores ranges as it answered', async () => {
		fetchMock.mockResolvedValue(new Response(file));
		const response = await fetchAppUrlChunked(app, 'https://cdn/x', 'bytes=0-');
		expect(response.status).toBe(200);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});
