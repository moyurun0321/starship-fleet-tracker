import assert from 'node:assert/strict';
import {releaseVersion} from './release.mjs';

assert.equal(releaseVersion('1.0.0', '1.0.0', true), '1.0.1');
assert.equal(releaseVersion('1.0.0', '1.0.1', true), '1.0.1');
assert.equal(releaseVersion('1.0.1', '1.0.1', false), '1.0.1');
assert.equal(releaseVersion('1.0.9', '1.0.9', true), '1.0.10');
assert.equal(releaseVersion('1.0.9', '1.1.0', true), '1.1.0');
assert.equal(releaseVersion('1.3.2', '2.0.0', true), '2.0.0');
assert.throws(() => releaseVersion('1.1.0','1.0.9',true));
assert.throws(() => releaseVersion('1.1.0','1.1',true));
