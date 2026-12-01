// Turning a problem report into something a developer gets to see: a file
// the phone downloads and a prefilled GitHub issue to attach it to.

const NEW_ISSUE_URL = 'https://github.com/m1212e/pivi/issues/new';
// GitHub rejects very long URLs, the full report goes in the attached file.
const MAX_EXCERPT = 2500;

/** Dated, so several reports from one evening don't overwrite each other in Downloads. */
export function reportFileName(now: Date): string {
	return `pivi-report-${now.toISOString().slice(0, 19).replaceAll(':', '-')}.txt`;
}

/** A new issue with the user's words as the title and the start of the report in the body. */
export function issueUrl(description: string, report: string, fileName: string): string {
	const firstLine = description.trim().split('\n')[0] ?? '';
	const title = firstLine.slice(0, 80) || 'Problem report';
	const excerpt = report.length > MAX_EXCERPT ? `${report.slice(0, MAX_EXCERPT)}\n…` : report;
	const body = [
		description.trim(),
		'',
		`Full report: please attach \`${fileName}\` from the phone's downloads.`,
		'',
		'<details><summary>Start of the report</summary>',
		'',
		'```',
		excerpt,
		'```',
		'',
		'</details>'
	].join('\n');
	const params = new URLSearchParams({ title, body, labels: 'bug' });
	return `${NEW_ISSUE_URL}?${params}`;
}
