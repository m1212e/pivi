// Some CDNs throttle a request that asks for a lot of bytes at once. YouTube's
// googlevideo serves a 10 MB range at full speed but an open-ended one at about
// 3 Mbit/s, slower than many videos play. yt-dlp downloads in 10 MB chunks for
// the same reason. ffmpeg and browsers ask for open-ended ranges, so the relays
// split those into bounded requests and stitch the bodies back together.
import { fetchAppUrl, type AppFetchInit } from './appFetch';
import type { AppInstance } from './runtime';

export const CHUNK_BYTES = 10 * 1024 * 1024;

const HEADERS_KEPT = ['content-type', 'accept-ranges'];

type Span = { start: number; end?: number };

// Only a single `bytes=a-` or `bytes=a-b` range. Suffix and multi ranges are
// rare enough to pass through untouched.
function parseRange(header: string | undefined): Span | null {
	if (header === undefined) return { start: 0 };
	const match = /^bytes=(\d+)-(\d*)$/.exec(header.trim());
	if (!match) return null;
	return { start: Number(match[1]), end: match[2] ? Number(match[2]) : undefined };
}

function totalFrom(contentRange: string | null): number | undefined {
	const total = /\/(\d+)$/.exec(contentRange ?? '')?.[1];
	return total === undefined ? undefined : Number(total);
}

function rangeHeader(start: number, end: number): string {
	return `bytes=${start}-${end}`;
}

/**
 * fetchAppUrl for a byte range of a large file, as a client asked for it
 * (`range` is its raw Range header, or undefined for the whole file). The
 * response looks like one answer to that request, but upstream it is fetched
 * in requests of at most CHUNK_BYTES, each started when the previous one is read.
 */
export async function fetchAppUrlChunked(
	app: AppInstance,
	url: string,
	range: string | undefined,
	init: Omit<AppFetchInit, 'headers'> = {}
): Promise<Response> {
	const span = init.method === 'HEAD' ? null : parseRange(range);
	const fitsOneChunk = span?.end !== undefined && span.end - span.start < CHUNK_BYTES;
	if (!span || fitsOneChunk) {
		return fetchAppUrl(app, url, { ...init, headers: range ? { range } : {} });
	}

	const firstEnd = span.start + CHUNK_BYTES - 1;
	const first = await fetchAppUrl(app, url, {
		...init,
		headers: { range: rangeHeader(span.start, firstEnd) }
	});
	const total = totalFrom(first.headers.get('content-range'));
	// Without a 206 and a known size there is nothing to split against, so the
	// client gets what the server sent. A 200 here is already the whole file.
	if (first.status !== 206 || total === undefined || !first.body) return first;

	const end = Math.min(span.end ?? total - 1, total - 1);
	if (end <= firstEnd) return first;

	const headers = new Headers();
	for (const key of HEADERS_KEPT) {
		const value = first.headers.get(key);
		if (value) headers.set(key, value);
	}
	headers.set('content-length', String(end - span.start + 1));
	// A client that sent no Range expects a plain 200 for the whole file.
	const wholeFile = range === undefined;
	if (!wholeFile) headers.set('content-range', `bytes ${span.start}-${end}/${total}`);

	return new Response(chunkedBody(app, url, first.body, firstEnd + 1, end, init), {
		status: wholeFile ? 200 : 206,
		headers
	});
}

function chunkedBody(
	app: AppInstance,
	url: string,
	firstBody: ReadableStream<Uint8Array>,
	nextStart: number,
	end: number,
	init: Omit<AppFetchInit, 'headers'>
): ReadableStream<Uint8Array> {
	let reader = firstBody.getReader();
	let cancelled = false;

	async function nextChunk(): Promise<boolean> {
		if (nextStart > end) return false;
		const chunkEnd = Math.min(nextStart + CHUNK_BYTES - 1, end);
		const response = await fetchAppUrl(app, url, {
			...init,
			headers: { range: rangeHeader(nextStart, chunkEnd) }
		});
		if (response.status !== 206 || !response.body) {
			await response.body?.cancel();
			throw new Error(`Range ${nextStart}-${chunkEnd} answered with ${response.status}`);
		}
		nextStart = chunkEnd + 1;
		reader = response.body.getReader();
		return true;
	}

	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			for (;;) {
				const { done, value } = await reader.read();
				if (!done) return controller.enqueue(value);
				if (cancelled || !(await nextChunk())) return controller.close();
			}
		},
		async cancel(reason) {
			cancelled = true;
			await reader.cancel(reason);
		}
	});
}
