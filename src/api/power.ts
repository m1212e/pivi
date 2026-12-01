// Turning things on and off from the TV: the whole device (app settings and
// the phone) or just the television it's plugged into, over HDMI-CEC (sleep
// mode). Both tools are pinned by the NixOS module, which also lets polkit
// allow the power off and reboot. Outside the appliance image they are unset
// and every action fails with a message.
import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

const SYSTEMCTL = process.env.PIVI_SYSTEMCTL;
const CEC_CTL = process.env.PIVI_CEC_CTL;

/** Shuts the device down. A Pi without a power button only comes back by replugging it. */
export async function powerOffDevice(): Promise<void> {
	if (!SYSTEMCTL) throw new Error('Powering off is not available on this system');
	await run(SYSTEMCTL, ['poweroff']);
}

/** Restarts the whole device, the kiosk comes back on its own after boot. */
export async function rebootDevice(): Promise<void> {
	if (!SYSTEMCTL) throw new Error('Restarting is not available on this system');
	await run(SYSTEMCTL, ['reboot']);
}

// Every HDMI port gets the command, since only the TV knows which one it's on.
// Fails only if no port managed it.
async function everyCecAdapter(work: (cecCtl: string, device: string) => Promise<void>) {
	if (!CEC_CTL) throw new Error('HDMI-CEC is not available on this system');
	const adapters = (await readdir('/dev').catch(() => [])).filter((name) => /^cec\d+$/.test(name));
	if (adapters.length === 0) throw new Error('No HDMI-CEC adapter found');

	const results = await Promise.allSettled(adapters.map((name) => work(CEC_CTL, `/dev/${name}`)));
	const failure = results.find((result) => result.status === 'rejected');
	if (results.every((result) => result.status === 'rejected') && failure) {
		throw failure.reason;
	}
}

// A CEC message needs a logical address of its own to come from. Returns the
// port's physical address, which the TV gets told to switch its input to.
async function claimAddress(cecCtl: string, device: string): Promise<string | null> {
	const { stdout } = await run(cecCtl, ['-d', device, '--playback', '--osd-name', 'pivi']);
	return /Physical Address\s*:\s*([0-9a-f.]+)/i.exec(stdout)?.[1] ?? null;
}

/** Puts the connected TV into standby. */
export async function turnOffTv(): Promise<void> {
	await everyCecAdapter(async (cecCtl, device) => {
		await claimAddress(cecCtl, device);
		await run(cecCtl, ['-d', device, '--to', '0', '--standby']);
	});
}

/** Wakes the connected TV and switches it to pivi's input. */
export async function turnOnTv(): Promise<void> {
	await everyCecAdapter(async (cecCtl, device) => {
		const physicalAddress = await claimAddress(cecCtl, device);
		await run(cecCtl, ['-d', device, '--to', '0', '--image-view-on']);
		// Without it a TV that was on another input wakes up there.
		if (physicalAddress && physicalAddress !== 'f.f.f.f') {
			await run(cecCtl, [
				'-d',
				device,
				'--to',
				'15',
				'--active-source',
				`phys-addr=${physicalAddress}`
			]);
		}
	});
}
