import assert from 'node:assert/strict';
import test from 'node:test';
import { trendGeometry } from '../src/trend.js';

test('a week of zeroes is a flat line along the baseline', () => {
  const { points, area, end } = trendGeometry([0, 0, 0, 0, 0, 0, 0]);
  assert.equal(points, '50,88 150,88 250,88 350,88 450,88 550,88 650,88');
  assert.equal(end, 'M650,88 h.01');
  assert.ok(area.endsWith('L650,88 L50,88 Z'));
});

test('higher counts plot higher without changing the order or the baseline', () => {
  const { points } = trendGeometry([2, 0, 4, 3, 0, 1, 2]);
  const pairs = points.split(' ').map(point => point.split(',').map(Number));
  assert.deepEqual(pairs.map(([x]) => x), [50, 150, 250, 350, 450, 550, 650]);
  assert.deepEqual(pairs.map(([, y]) => y), [53, 88, 18, 35.5, 88, 70.5, 53]);
});
