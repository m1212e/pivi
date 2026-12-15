// The license side of DRM playback, see src/routes/api/stream-license.

/** A license server answer that doesn't hold a license. */
export class LicenseError extends Error {}

/** The license itself, unwrapped from a JSON answer when the app said so. */
export function licenseFrom(body: Buffer, jsonField: string | undefined): Buffer {
	if (!jsonField) return body;
	let parsed: unknown;
	try {
		parsed = JSON.parse(body.toString('utf8'));
	} catch {
		throw new LicenseError('License server did not answer with JSON');
	}
	const value =
		parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>)[jsonField] : null;
	if (typeof value !== 'string')
		throw new LicenseError(`License answer has no "${jsonField}" field`);
	return Buffer.from(value, 'base64');
}
