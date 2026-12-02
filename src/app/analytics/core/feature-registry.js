import { SCATTER_METRICS, metricValue } from '../../scatter.js';
const dependencies = {
  mylistRate: ['views', 'mylists'],
  commentRate: ['views', 'comments'],
  likeRate: ['views', 'likes'],
  membershipCount: ['playlist'],
};
const sources = {
  published: 'video.published_at',
  rating: 'userMeta.rating',
  membershipCount: 'memberships',
};
export const FEATURE_REGISTRY = Object.freeze(
  Object.fromEntries(
    Object.entries(SCATTER_METRICS).map(([id, metric]) => [
      id,
      Object.freeze({
        id,
        label: metric.label,
        type: 'number',
        unit: metric.unit,
        source: sources[id] || 'video.' + id,
        dependencies: Object.freeze(dependencies[id] || []),
        version: 1,
        missingPolicy:
          'legacy-metric-null; classification uses its stricter compatibility extractor',
        extract: (row) => metricValue(row, id),
      }),
    ]),
  ),
);
export const featureMetadata = (id) => FEATURE_REGISTRY[id] || null;
