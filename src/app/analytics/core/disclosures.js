// Ephemeral UI only: never part of a dataset, model, checkpoint, or history package.
export function createWorkspaceDisclosures({ root, state }) {
  let owner = state.user?.id,
    library = state.library;
  const sameContext = () => owner === state.user?.id && library === state.library;
  function capture() {
    if (!sameContext()) {
      owner = state.user?.id;
      library = state.library;
      delete state.analyticsStudio.disclosures;
      return;
    }
    for (const el of root.querySelectorAll?.('[data-workspace-section]') || []) toggle(el);
  }
  function toggle(el) {
    if (!state.user || !sameContext() || !root.contains?.(el)) return;
    const key = el.dataset?.workspaceSection;
    if (typeof key !== 'string' || !/^(comparison|pipeline)\.[a-zA-Z0-9_.-]+$/.test(key)) return;
    (state.analyticsStudio.disclosures ||= {})[key] = !!el.open;
  }
  return { capture, toggle };
}
