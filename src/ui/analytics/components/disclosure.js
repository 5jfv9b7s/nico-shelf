import { esc } from '../../../lib.js';
export function sectionStart(state, key, title, initiallyOpen = false) {
  const open = state.analyticsStudio.disclosures?.[key] ?? initiallyOpen;
  return (
    '<details class="analysis-help workspace-disclosure" data-workspace-section="' +
    esc(key) +
    '"' +
    (open ? ' open' : '') +
    '><summary>' +
    esc(title) +
    '</summary>'
  );
}
