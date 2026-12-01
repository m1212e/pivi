// The TV page's half of a problem report: errors it ran into, how smoothly it
// draws and what screen it draws on. The device half comes from
// /api/system/report (api/systemReport.ts).
import { version } from '../../../package.json';
import { graphics } from '#lib/state/graphics.svelte';
import { lowPower } from '#lib/state/lowPower.svelte';

const MAX_ERRORS = 50;
const MAX_LONG_TASKS = 20;
const FPS_SAMPLE_MS = 3000;

type Logged = { at: string; text: string };

const errors: Logged[] = [];
const longTasks: Logged[] = [];
let longTaskCount = 0;
let longTaskTotalMs = 0;

function remember(list: Logged[], max: number, text: string) {
	list.push({ at: new Date().toISOString(), text });
	if (list.length > max) list.shift();
}

function describe(value: unknown): string {
	if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
	return typeof value === 'string' ? value : serialize(value);
}

// Circular values can't be serialized.
function serialize(value: unknown): string {
	try {
		return JSON.stringify(value);
	} catch {
		return String(value);
	}
}

let installed = false;

/** Called once by the root layout on the TV, so errors from before a report was asked for are in it. */
export function installErrorCapture() {
	if (installed) return;
	installed = true;
	addEventListener('error', (event) =>
		remember(errors, MAX_ERRORS, describe(event.error ?? event.message))
	);
	addEventListener('unhandledrejection', (event) =>
		remember(errors, MAX_ERRORS, `Unhandled rejection: ${describe(event.reason)}`)
	);
	const consoleError = console.error.bind(console);
	console.error = (...args: unknown[]) => {
		remember(errors, MAX_ERRORS, args.map(describe).join(' '));
		consoleError(...args);
	};

	// Anything that blocks the main thread for 50ms or more, which is what a
	// stutter while moving focus feels like.
	try {
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) {
				longTaskCount++;
				longTaskTotalMs += entry.duration;
				remember(
					longTasks,
					MAX_LONG_TASKS,
					`${Math.round(entry.duration)}ms on ${location.pathname}`
				);
			}
		}).observe({ type: 'longtask', buffered: true });
	} catch {
		// Not supported, the report just goes without.
	}
}

// Counts frames for a while. The worst gap between two frames says more about
// a stutter than the average does.
function measureFrames(): Promise<string> {
	return new Promise((resolve) => {
		const start = performance.now();
		let frames = 0;
		let last = start;
		let worst = 0;
		const step = (now: number) => {
			frames++;
			worst = Math.max(worst, now - last);
			last = now;
			if (now - start < FPS_SAMPLE_MS) requestAnimationFrame(step);
			else
				resolve(
					`${((frames / (now - start)) * 1000).toFixed(1)} fps, worst frame ${Math.round(worst)}ms (on ${location.pathname})`
				);
		};
		requestAnimationFrame(step);
	});
}

function screenInfo(): string {
	const dpr = devicePixelRatio;
	return [
		`Screen: ${screen.width}x${screen.height} CSS px at ${dpr}x = ${Math.round(screen.width * dpr)}x${Math.round(screen.height * dpr)} device px`,
		`Window: ${innerWidth}x${innerHeight}`
	].join('\n');
}

function heap(): string {
	const memory = (performance as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } })
		.memory;
	return memory
		? `JS heap: ${Math.round(memory.usedJSHeapSize / 2 ** 20)} of ${Math.round(memory.jsHeapSizeLimit / 2 ** 20)} MB`
		: 'JS heap: unknown';
}

function listed(list: Logged[]): string {
	return list.map((entry) => `${entry.at}  ${entry.text}`).join('\n') || '(none)';
}

/** The whole report as plain text, the user's own words first. Takes a few seconds, it measures. */
export async function buildReport(description: string): Promise<string> {
	const [frames, device] = await Promise.all([
		measureFrames(),
		fetch('/api/system/report')
			.then((response) => response.text())
			.catch((err: unknown) => `(device report failed: ${describe(err)})`)
	]);

	const browser = [
		`pivi ${version}, reported ${new Date().toISOString()}`,
		navigator.userAgent,
		`WebGL: ${graphics.software ?? 'GPU'}`,
		`Low power mode: ${lowPower.enabled ? 'on' : 'off'}`,
		screenInfo(),
		`Drawing: ${frames}`,
		`Long tasks since load: ${longTaskCount}, ${Math.round(longTaskTotalMs)}ms in total`,
		heap()
	].join('\n');

	return [
		['What happened', description.trim() || '(no description)'],
		['TV browser', browser],
		['Recent long tasks', listed(longTasks)],
		['Errors on the TV page', listed(errors)]
	]
		.map(([title, body]) => `## ${title}\n${body}`)
		.concat(device)
		.join('\n\n');
}
