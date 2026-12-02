import { FEATURE_REGISTRY } from './feature-registry.js';
export function dependsOn(id, roots, visited = new Set()) {
  if (roots.has(id)) return true;
  if (visited.has(id)) return false;
  visited.add(id);
  return (FEATURE_REGISTRY[id]?.dependencies || []).some((dependency) =>
    dependsOn(dependency, roots, visited),
  );
}
export function blockedLegacyFeatures(target) {
  const roots = new Set(target === 'playlist' ? ['playlist'] : target === 'views' ? ['views'] : []);
  return Object.keys(FEATURE_REGISTRY).filter((id) => dependsOn(id, roots));
}
