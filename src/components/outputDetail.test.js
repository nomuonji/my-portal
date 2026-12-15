import { resolveOutputDetail } from './outputDetail';

const output = { id: 'a', currentVersionId: 'a2', currentVersion: 2, ratingAverage: 3 };
const versions = [{ id: 'a2', outputId: 'a', versionNumber: 2 }, { id: 'a1', outputId: 'a', versionNumber: 1 }];
const feedback = [
  { outputId: 'a', versionId: 'a2', verdict: 'reject', score: 2 },
  { outputId: 'a', versionId: 'a1', verdict: 'revise', score: 4 },
];

test('historical score 4 and current rejection 2 are not averaged or inherited', () => {
  const current = resolveOutputDetail(output, 'a', versions, feedback, '');
  expect(current.currentReviews).toEqual([feedback[0]]);
  expect(current.selectedVersion.id).toBe('a2');
  const historical = resolveOutputDetail(output, 'a', versions, feedback, 'a1');
  expect(historical.selectedReviews).toEqual([feedback[1]]);
  expect(historical.currentReviews).toEqual([feedback[0]]);
});

test('new unreviewed version does not inherit historical reviews', () => {
  const result = resolveOutputDetail({ ...output, currentVersionId: 'a3' }, 'a',
    [{ id: 'a3', outputId: 'a', versionNumber: 3 }, ...versions], feedback, '');
  expect(result.selectedVersion.id).toBe('a3');
  expect(result.currentReviews).toEqual([]);
  expect(result.selectedReviews).toEqual([]);
  expect(result.reviews).toHaveLength(2);
});

test('late result from another output cannot be displayed or used for grading', () => {
  const result = resolveOutputDetail({ id: 'b', currentVersionId: 'b1' }, 'a', versions, feedback, 'a2');
  expect(result.selectedVersion).toBeNull();
  expect(result.reviews).toEqual([]);
});

test('mislinked feedback and missing current version do not become current evidence', () => {
  const result = resolveOutputDetail({ ...output, currentVersionId: 'missing' }, 'a',
    [...versions, { id: 'b1', outputId: 'b' }],
    [...feedback, { outputId: 'a', versionId: 'b1', score: 5 }, { outputId: 'b', versionId: 'a2', score: 5 }], '');
  expect(result.selectedVersion).toBeNull();
  expect(result.currentReviews).toEqual([]);
  expect(result.reviews).toEqual(feedback);
});
