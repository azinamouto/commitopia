import assert from 'node:assert/strict';
import { it } from 'node:test';
import { CONTRIBUTION_REWARD_RULES } from '../../../src/game-rules/definitions';
import { DEFAULT_REWARD_RULES } from '../src/rules';
import { CONTRIBUTION_TYPES } from '../src/types';

it('DEFAULT_REWARD_RULES equals the production CONTRIBUTION_REWARD_RULES (commit = 20 materials)', () => {
  assert.deepEqual([...CONTRIBUTION_TYPES].sort(), Object.keys(CONTRIBUTION_REWARD_RULES).sort());
  for (const type of CONTRIBUTION_TYPES) {
    const prod = CONTRIBUTION_REWARD_RULES[type];
    const ours = DEFAULT_REWARD_RULES[type];
    assert.deepEqual(
      { baseReward: ours.baseReward, softCapPerDay: ours.softCapPerDay, hardCapPerDay: ours.hardCapPerDay, diminishedMultiplier: ours.diminishedMultiplier },
      { baseReward: prod.baseReward, softCapPerDay: prod.softCapPerDay, hardCapPerDay: prod.hardCapPerDay, diminishedMultiplier: prod.diminishedMultiplier },
      type,
    );
  }
  assert.equal(DEFAULT_REWARD_RULES.commit.baseReward.materials, 20);
});
