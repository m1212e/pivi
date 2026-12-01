import { describe, expect, it } from 'vitest';
import { issueUrl, reportFileName } from './issue';

describe('reportFileName', () => {
	it('has no characters a phone filesystem would refuse', () => {
		expect(reportFileName(new Date('2026-11-30T21:05:09.123Z'))).toBe(
			'pivi-report-2026-11-30T21-05-09.txt'
		);
	});
});

describe('issueUrl', () => {
	it('titles the issue with the first line of the description', () => {
		const url = new URL(issueUrl('Stutters on home\nmore detail', 'report', 'r.txt'));
		expect(url.searchParams.get('title')).toBe('Stutters on home');
		expect(url.searchParams.get('body')).toContain('more detail');
		expect(url.searchParams.get('body')).toContain('`r.txt`');
	});

	it('falls back to a generic title', () => {
		expect(new URL(issueUrl('  ', 'report', 'r.txt')).searchParams.get('title')).toBe(
			'Problem report'
		);
	});

	it('stays short enough for GitHub with a huge report', () => {
		expect(issueUrl('x', 'a'.repeat(500_000), 'r.txt').length).toBeLessThan(8000);
	});
});
