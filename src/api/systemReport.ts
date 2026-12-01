// The device half of a problem report (the phone's "Report a problem"). The
// TV page adds what only the browser can see, see lib/diagnostics/report.ts.
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { loadavg, uptime } from 'node:os';
import { promisify } from 'node:util';
import { version } from '../../package.json';
import { graphicsReport } from './graphicsReport';

const run = promisify(execFile);
const JOURNALCTL = process.env.PIVI_JOURNALCTL;

// Long enough to catch a busy process, short enough that the phone doesn't wait long.
const CPU_SAMPLE_MS = 1500;
const TOP_PROCESSES = 15;
const JOURNAL_LINES = 150;
// Linux reports process times in clock ticks, which are 100 per second on every board pivi runs on.
const TICKS_PER_SECOND = 100;

async function read(path: string): Promise<string | null> {
	try {
		return (await readFile(path, 'utf8')).replaceAll('\0', '').trim();
	} catch {
		return null;
	}
}

type ProcessTimes = Map<string, { name: string; ticks: number; rssPages: number }>;

async function processTimes(): Promise<ProcessTimes> {
	const pids = (await readdir('/proc').catch(() => [])).filter((name) => /^\d+$/.test(name));
	const times: ProcessTimes = new Map();
	await Promise.all(
		pids.map(async (pid) => {
			const stat = await read(`/proc/${pid}/stat`);
			if (!stat) return;
			// The name is in parentheses and may itself contain spaces or parentheses.
			const close = stat.lastIndexOf(')');
			const name = stat.slice(stat.indexOf('(') + 1, close);
			const fields = stat.slice(close + 2).split(' ');
			// utime and stime are fields 14 and 15 of the full line, rss is 24.
			const ticks = Number(fields[11]) + Number(fields[12]);
			times.set(pid, { name, ticks, rssPages: Number(fields[21]) });
		})
	);
	return times;
}

async function cpuTotals(): Promise<{ busy: number; total: number } | null> {
	const line = (await read('/proc/stat'))?.split('\n')[0];
	if (!line) return null;
	const values = line.split(/\s+/).slice(1).map(Number);
	// idle and iowait
	const idle = values[3] + (values[4] ?? 0);
	const total = values.reduce((sum, value) => sum + value, 0);
	return { busy: total - idle, total };
}

// Which processes kept the CPU busy, measured now rather than averaged over
// their lifetime like `ps` does.
async function cpuUsage(): Promise<string> {
	const [before, totalsBefore] = await Promise.all([processTimes(), cpuTotals()]);
	await new Promise((resolve) => setTimeout(resolve, CPU_SAMPLE_MS));
	const [after, totalsAfter] = await Promise.all([processTimes(), cpuTotals()]);

	const seconds = CPU_SAMPLE_MS / 1000;
	const rows = [...after]
		.map(([pid, now]) => {
			const ticks = now.ticks - (before.get(pid)?.ticks ?? now.ticks);
			return {
				pid,
				name: now.name,
				cpu: ticks / TICKS_PER_SECOND / seconds,
				rssPages: now.rssPages
			};
		})
		.sort((a, b) => b.cpu - a.cpu)
		.slice(0, TOP_PROCESSES);

	const overall =
		totalsBefore && totalsAfter
			? `${(((totalsAfter.busy - totalsBefore.busy) / (totalsAfter.total - totalsBefore.total)) * 100).toFixed(0)}% of all cores busy`
			: '(no /proc/stat)';
	const table = rows.map(
		(row) =>
			`${(row.cpu * 100).toFixed(0).padStart(4)}%  ${String(Math.round((row.rssPages * 4) / 1024)).padStart(5)} MB  ${row.pid.padStart(7)}  ${row.name}`
	);
	return [overall, ' CPU%     RSS      PID  NAME  (100% is one full core)', ...table].join('\n');
}

async function memory(): Promise<string> {
	const meminfo = (await read('/proc/meminfo')) ?? '';
	const kept = meminfo
		.split('\n')
		.filter((line) => /^(MemTotal|MemAvailable|SwapTotal|SwapFree|CmaTotal|CmaFree)/.test(line));
	const pressure = await read('/proc/pressure/memory');
	return [...kept, pressure ? `Pressure:\n${pressure}` : ''].filter(Boolean).join('\n');
}

// Throttling is the usual reason a Pi that should keep up doesn't: too hot,
// or a weak power supply.
async function clocksAndHeat(): Promise<string> {
	const lines = await Promise.all([cpuClock(), temperatures(), underVoltage()]);
	return lines.flat().join('\n');
}

async function cpuClock(): Promise<string> {
	const cpufreq = '/sys/devices/system/cpu/cpu0/cpufreq';
	const [current, max, governor, driver] = await Promise.all([
		read(`${cpufreq}/scaling_cur_freq`),
		read(`${cpufreq}/cpuinfo_max_freq`),
		read(`${cpufreq}/scaling_governor`),
		read(`${cpufreq}/scaling_driver`)
	]);
	if (!current) return 'CPU clock: no cpufreq driver, the CPU runs at whatever the firmware set';
	return `CPU clock: ${Number(current) / 1000} of ${Number(max) / 1000} MHz, ${governor} governor (${driver})`;
}

async function temperatures(): Promise<string[]> {
	const zones = (await readdir('/sys/class/thermal').catch(() => [])).filter((name) =>
		name.startsWith('thermal_zone')
	);
	const lines = await Promise.all(
		zones.map(async (zone) => {
			const [temp, type] = await Promise.all([
				read(`/sys/class/thermal/${zone}/temp`),
				read(`/sys/class/thermal/${zone}/type`)
			]);
			return temp ? [`${type ?? zone}: ${(Number(temp) / 1000).toFixed(1)} °C`] : [];
		})
	);
	return lines.flat();
}

// The Pi firmware's under-voltage flag, exposed by the raspberrypi-hwmon driver.
async function underVoltage(): Promise<string[]> {
	const hwmons = await readdir('/sys/class/hwmon').catch(() => []);
	const alarms = await Promise.all(
		hwmons.map((hwmon) => read(`/sys/class/hwmon/${hwmon}/in0_lcrit_alarm`))
	);
	return alarms
		.filter((alarm) => alarm !== null)
		.map((alarm) => `Under-voltage: ${alarm === '1' ? 'YES' : 'no'}`);
}

// What the TV told the device it can show. The mode actually in use is in the
// browser half of the report.
async function displays(): Promise<string> {
	const connectors = (await readdir('/sys/class/drm').catch(() => [])).filter((name) =>
		/^card\d+-/.test(name)
	);
	const lines = await Promise.all(
		connectors.map(async (name) => {
			const status = await read(`/sys/class/drm/${name}/status`);
			if (status !== 'connected') return null;
			const modes = (await read(`/sys/class/drm/${name}/modes`))?.split('\n') ?? [];
			return `${name}: preferred ${modes[0] ?? '?'}, offers ${[...new Set(modes)].slice(0, 6).join(' ')}`;
		})
	);
	return lines.filter(Boolean).join('\n') || '(nothing connected)';
}

// The hardware video decoders the kernel offers. On a Pi 4 with Raspberry Pi's
// kernel, H.264 is bcm2835-codec-decode at /dev/video10. The mainline kernel has none.
async function videoDecoders(): Promise<string> {
	const devices = (await readdir('/sys/class/video4linux').catch(() => [])).sort();
	const lines = await Promise.all(
		devices.map(async (name) => `${name}: ${await read(`/sys/class/video4linux/${name}/name`)}`)
	);
	return lines.join('\n') || '(none)';
}

async function journal(): Promise<string> {
	if (!JOURNALCTL) return '(not available on this system)';
	try {
		const { stdout } = await run(
			JOURNALCTL,
			[
				'-b',
				'-u',
				'pivi',
				'-p',
				'warning',
				'-o',
				'short-iso',
				'--no-pager',
				'-n',
				String(JOURNAL_LINES)
			],
			{ timeout: 10_000, maxBuffer: 4 << 20 }
		);
		return stdout.trim() || '(nothing)';
	} catch (err) {
		return `(${(err as Error).message})`;
	}
}

/** Plain text describing the device right now, for attaching to a bug report. */
export async function systemReport(): Promise<string> {
	const [model, kernel, cpu, mem, clocks, screens, decoders, log, graphics] = await Promise.all([
		read('/proc/device-tree/model'),
		read('/proc/sys/kernel/osrelease'),
		cpuUsage(),
		memory(),
		clocksAndHeat(),
		displays(),
		videoDecoders(),
		journal(),
		graphicsReport()
	]);
	const load = loadavg()
		.map((value) => value.toFixed(2))
		.join(' ');

	return [
		[
			'Device',
			`pivi ${version}\n${model ?? '(no device tree model)'}\nKernel ${kernel}\nUp ${Math.round(uptime() / 60)} min, load ${load}`
		],
		['CPU', cpu],
		['Memory', mem],
		['Clocks and temperature', clocks],
		['Displays', screens],
		['Video decoders', decoders],
		['Server warnings and errors', log]
	]
		.map(([title, body]) => `## ${title}\n${body}`)
		.concat(graphics)
		.join('\n\n');
}
