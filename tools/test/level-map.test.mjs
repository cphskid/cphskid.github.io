// node tools/test/level-map.test.mjs
import assert from 'node:assert/strict';
import { LEVELS, pickUnits, semesterOf, kidState } from '../../js/level-map.js';
import { PLACE_NAME, noGame } from '../../js/quiz-core.js';

assert.equal(LEVELS.length, 38);
assert.equal(new Set(LEVELS.map((l) => l.id)).size, 38);
assert.equal(LEVELS.filter((l) => l.grade === 5).length, 31);
assert.equal(LEVELS.filter((l) => l.grade === 4).length, 6);
assert.equal(LEVELS.filter((l) => l.grade === 6).length, 1);
// 出卷用的每個遊戲地點，對照表都要有
for (const p of Object.keys(PLACE_NAME)) if (!noGame(p)) assert.ok(LEVELS.some((l) => l.id === p), p);
assert.equal(semesterOf(new Date('2026-12-27T00:00:00Z')), 1);
assert.equal(semesterOf(new Date('2027-01-31T15:00:00Z')), 1);
assert.equal(semesterOf(new Date('2027-01-31T17:00:00Z')), 2);
// 學期待確認的水溶液兩個學期都看得到
for (const sem of [1, 2]) assert.ok(pickUnits({ grade: 5, sem }).some((u) => u.unit === '水溶液'));
assert.equal(pickUnits({ grade: 6, sem: 2 }).length, 0);
assert.equal(kidState({ done: ['ch1'], played: ['ch1', 'ch2'] }, 'ch2'), 'played');
console.log('level-map OK');
