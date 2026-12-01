// Fetched by the TV when the phone asks for a problem report. Loopback only,
// like everything under /api (hooks.server.ts), since it includes the journal.
import { systemReport } from '#api/systemReport';

export const GET = async () =>
	new Response(await systemReport(), {
		headers: { 'content-type': 'text/plain; charset=utf-8' }
	});
