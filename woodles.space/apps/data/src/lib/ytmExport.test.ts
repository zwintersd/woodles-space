import { describe, expect, it } from 'vitest';
import { importCollections } from './collections';
import fixture from '../../../../tools/ytm-lyric-exporter/tests/fixtures/sample.collection.json?raw';

// tools/ytm-lyric-exporter writes `<playlist>.collection.json` for this app's
// Import button. Its own suite keeps the fixture equal to what it writes; this
// one keeps the fixture readable here, so neither side can drift alone.
describe('YouTube Music lyric export', () => {
	it('imports as one readable Collection', () => {
		const { collections, issue } = importCollections(fixture);
		expect(issue).toBeNull();
		expect(collections).toHaveLength(1);
		const [collection] = collections;
		expect(collection.title).toBe('Road Trip');
		expect(collection.records).toHaveLength(3);
		expect(collection.fields.find((field) => field.primary)?.name).toBe('Title');
		expect(collection.fields.map((field) => field.name)).toContain('Notes');
	});
});
