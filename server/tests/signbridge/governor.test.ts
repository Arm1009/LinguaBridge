import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoadGovernor, levelsFor } from '../../../shared/signbridge/governor.ts';
import { isSignBridgeEnabled } from '../../src/signbridge/rollout.ts';

test('levels scale from the configured fps/width', () => {
  const l = levelsFor(20, 640);
  assert.equal(l[0]!.fps, 20);
  assert.ok(l.every((x, i) => i === 0 || (x.fps <= l[i - 1]!.fps && x.width <= l[i - 1]!.width)));
  assert.equal(l.at(-1)!.pose, false);
});

test('a slow device steps the load down, then reports overload at the lowest level', () => {
  const g = new LoadGovernor(levelsFor(15, 640), { window: 5 });
  assert.equal(g.state, 'ok');
  let changes = 0;
  for (let i = 0; i < 100; i++) if (g.report(500)) changes++;
  assert.equal(changes, g.levels.length - 1);
  assert.equal(g.levelIndex, g.levels.length - 1);
  assert.equal(g.state, 'overloaded');
});

test('headroom steps the load back up', () => {
  const g = new LoadGovernor(levelsFor(15, 640), { window: 5, upAfter: 10 });
  for (let i = 0; i < 5; i++) g.report(200);
  assert.equal(g.levelIndex, 1);
  assert.equal(g.state, 'reduced');
  for (let i = 0; i < 30; i++) g.report(2);
  assert.equal(g.levelIndex, 0);
  assert.equal(g.state, 'ok');
});

test('a fast device stays at full quality', () => {
  const g = new LoadGovernor(levelsFor(15, 640), { window: 5 });
  for (let i = 0; i < 100; i++) assert.equal(g.report(20), false);
  assert.equal(g.state, 'ok');
});

test('feature flag: off by default, on for everyone, or only for the rollout list', () => {
  const u = { id: 'ckuser1', email: 'Anna@Example.test' };
  assert.equal(isSignBridgeEnabled({ enabled: false, users: [] }, u), false);
  assert.equal(isSignBridgeEnabled({ enabled: false, users: ['ckuser1'] }, u), false);
  assert.equal(isSignBridgeEnabled({ enabled: true, users: [] }, u), true);
  assert.equal(isSignBridgeEnabled({ enabled: true, users: ['anna@example.test'] }, u), true);
  assert.equal(isSignBridgeEnabled({ enabled: true, users: ['ckuser1'] }, u), true);
  assert.equal(isSignBridgeEnabled({ enabled: true, users: ['someone-else'] }, u), false);
});
