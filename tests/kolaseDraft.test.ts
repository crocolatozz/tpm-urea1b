import { expect, test } from 'bun:test';
import { parseDraftMeta } from '../src/services/kolaseDraftStorage';

const valid = {
  date: '2026-12-30',
  shift: 'SORE',
  area: 'GA102B OIL',
  captions: ['Cleaning', '', ''],
  submitted: false,
  before: [{ sourceId: 'a', canvasId: 'b', editParams: { crop: { x: 1, y: 2 }, zoom: 1.5, rotation: 90 } }],
  after: [],
};

test('draft valid terbaca utuh', () => {
  const meta = parseDraftMeta(valid);
  expect(meta).toMatchObject({ date: '2026-12-30', shift: 'SORE', captions: ['Cleaning', '', ''] });
  expect(meta?.before[0]).toMatchObject({ sourceId: 'a', editParams: { zoom: 1.5, rotation: 90 } });
  expect(meta?.after).toEqual([null, null, null]);
});

test('draft rusak atau kosong diabaikan', () => {
  expect(parseDraftMeta(undefined)).toBeNull();
  expect(parseDraftMeta('x')).toBeNull();
  expect(parseDraftMeta({ ...valid, shift: 'SIANG' })).toBeNull();
  expect(parseDraftMeta({ ...valid, date: '30/12/2026' })).toBeNull();
  expect(parseDraftMeta({ ...valid, captions: ['', '', ''], before: [] })).toBeNull();
});

test('bagian yang rusak dibuang tanpa menghilangkan sisanya', () => {
  const meta = parseDraftMeta({ ...valid, captions: [1, 'x'.repeat(50)], after: [{ sourceId: 3 }, 'x'] });
  expect(meta?.captions).toEqual(['', 'x'.repeat(30), '']);
  expect(meta?.after).toEqual([null, null, null]);
  expect(meta?.before[0]?.sourceId).toBe('a');
});
