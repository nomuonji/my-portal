// Keep the immutable version and its evaluations tied to the selected output.
export function resolveOutputDetail(output, detailOwner, loadedVersions, feedbackItems, selectedVersionId) {
  const empty = { versions: [], selectedVersion: null, currentReviews: [], selectedReviews: [], reviews: [] };
  if (!output || detailOwner !== output.id) return empty;
  const versions = loadedVersions.filter(version => version.outputId === output.id);
  const current = versions.find(version => version.id === output.currentVersionId) || null;
  const selectedVersion = versions.find(version => version.id === selectedVersionId) || current;
  const ids = new Set(versions.map(version => version.id));
  const reviews = feedbackItems.filter(entry => entry.outputId === output.id && ids.has(entry.versionId));
  return {
    versions,
    selectedVersion,
    reviews,
    currentReviews: current ? reviews.filter(entry => entry.versionId === current.id) : [],
    selectedReviews: selectedVersion ? reviews.filter(entry => entry.versionId === selectedVersion.id) : [],
  };
}
