import test from 'node:test';
import assert from 'node:assert/strict';
import { LatestRequest } from '../app/latest-request.ts';
test('new selection cancels old work even when selection returns to the same word', () => {
  const requests = new LatestRequest();
  const firstA = requests.begin(); const detailsForA = requests.snapshot();
  const b = requests.begin(); const secondA = requests.begin();
  assert.equal(firstA.signal.aborted, true);
  assert.equal(b.signal.aborted, true);
  assert.equal(firstA.isCurrent(), false);
  assert.equal(detailsForA(), false);
  assert.equal(secondA.isCurrent(), true);
  requests.invalidate();
  assert.equal(secondA.signal.aborted, true);
  assert.equal(secondA.isCurrent(), false);
});
