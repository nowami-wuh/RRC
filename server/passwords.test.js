import assert from 'node:assert/strict';
import test from 'node:test';
import { getPasswordLength } from './passwords.js';

test('getPasswordLength counts visible Unicode code points', () => {
  assert.equal(getPasswordLength('P@ssw0rd'), 8);
  assert.equal(getPasswordLength('Abc123😀'), 7);
});
