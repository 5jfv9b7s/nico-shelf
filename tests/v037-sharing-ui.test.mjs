import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInitialState } from '../src/app/state.js';
import { createWorkspaceDisclosures } from '../src/app/analytics/core/disclosures.js';
import { sectionStart } from '../src/ui/analytics/components/disclosure.js';
import { createComparisonController } from '../src/app/analytics/comparison/controller.js';
import { createPipelineController } from '../src/app/analytics/pipeline/controller.js';
import { pipelineWorkspace } from '../src/ui/analytics/workspace/pipeline.js';
import { runComparison } from '../src/app/analytics/comparison/run.js';
import { comparisonConfig } from '../src/app/analytics/comparison/config.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { studioRows } from './fixtures/studio-source.mjs';
import {
  DEFAULT_SITE_URL,
  SOCIAL_IMAGE_PATH,
  siteUrl,
  socialMetadata,
  validateSocialImage,
  renderSocialMetadata,
} from '../scripts/social-meta.mjs';

test('disclosures retain native changes before queued toggle, and never cross detached nodes, owners or libraries', () => {
  const state = createInitialState();
  state.user = { id: 'A' };
  const el = { dataset: { workspaceSection: 'comparison.predictions' }, open: true };
  let mounted = true;
  const root = { querySelectorAll: () => [el], contains: (n) => mounted && n === el };
  const ui = createWorkspaceDisclosures({ root, state });
  ui.capture();
  assert.equal(state.analyticsStudio.disclosures['comparison.predictions'], true);
  assert.match(sectionStart(state, 'comparison.predictions', '判定'), / open>/);
  el.open = false;
  ui.capture();
  assert.equal(state.analyticsStudio.disclosures['comparison.predictions'], false);
  mounted = false;
  el.open = true;
  ui.toggle(el);
  assert.equal(state.analyticsStudio.disclosures['comparison.predictions'], false);
  mounted = true;
  state.user = { id: 'B' };
  ui.toggle(el);
  assert.equal(state.analyticsStudio.disclosures['comparison.predictions'], false);
  ui.capture();
  assert.equal(state.analyticsStudio.disclosures, undefined);
  ui.toggle(el);
  assert.equal(state.analyticsStudio.disclosures['comparison.predictions'], true);
  state.library = { ...state.library };
  ui.capture();
  assert.equal(state.analyticsStudio.disclosures, undefined);
  el.dataset.workspaceSection = 'pipeline.add.custom_node';
  ui.toggle(el);
  assert.equal(state.analyticsStudio.disclosures['pipeline.add.custom_node'], true);
  state.user = null;
  delete state.analyticsStudio.disclosures;
  ui.toggle(el);
  assert.equal(state.analyticsStudio.disclosures, undefined);
});
test('display preferences are absent from calculated packages; equal threshold/tie changes do not rescore or render twice', async () => {
  const state = createInitialState();
  state.user = { id: 'A' };
  const e = await runComparison(
    studioRows(),
    {
      options: { ...analysisDefaults(), treePlaylist: 'a' },
      comparison: { ...comparisonConfig(), models: ['logistic', 'tree'] },
    },
    { runId: 'test-037', ownerGeneration: 0 },
  );
  const c = state.analyticsStudio.comparison;
  c.result = e.artifacts.find((a) => a.type === 'legacy-result').data;
  state.analyticsStudio.envelope = e;
  state.analyticsStudio.disclosures = { 'comparison.thresholds': true };
  let renders = 0,
    starts = 0,
    reentrantInput = null;
  const originalScores = c.result.models[0].predictions.map((p) => p.score);
  const controller = createComparisonController({
    root: {},
    state,
    render: () => {
      renders++;
      if (reentrantInput) controller.change(reentrantInput);
    },
    createWorker: () => starts++,
    getInput: () => {},
    onCompleted: () => {},
  });
  controller.change({
    dataset: { comparisonThreshold: 'logistic' },
    value: String(c.result.options.comparison.thresholds.logistic.value),
  });
  assert.equal(renders, 0);
  assert.equal(state.analyticsStudio.envelope, e);
  controller.change({ dataset: { comparisonThreshold: 'logistic' }, value: '1' });
  assert.equal(renders, 1);
  assert.equal(starts, 0);
  const rescored = state.analyticsStudio.envelope;
  controller.change({ dataset: { comparisonThreshold: 'logistic' }, value: '1' });
  controller.change({ dataset: { comparisonTie: 'logistic' }, value: 'positive' });
  assert.equal(renders, 1);
  assert.equal(state.analyticsStudio.envelope, rescored);
  assert.ok(!JSON.stringify(rescored).includes('disclosures'));
  reentrantInput = { dataset: { comparisonThreshold: 'logistic' }, value: '' };
  controller.change(reentrantInput);
  assert.equal(renders, 2);
  assert.ok(c.error);
  assert.equal(c.thresholdDrafts.logistic, '');
  assert.equal(state.analyticsStudio.envelope, rescored);
  reentrantInput = null;
  controller.change({ dataset: { comparisonThreshold: 'logistic' }, value: '1' });
  assert.equal(renders, 3);
  assert.equal(c.error, '');
  assert.equal(c.thresholdDrafts, undefined);
  assert.equal(state.analyticsStudio.envelope, rescored);

  assert.deepEqual(
    rescored.artifacts
      .find((a) => a.type === 'legacy-result')
      .data.models[0].predictions.map((p) => p.score),
    originalScores,
  );
});
test('pipeline selects one inspector, preserves all graph nodes, permits unfinished-node editing without starting work', () => {
  const state = createInitialState();
  state.user = { id: 'A' };
  let starts = 0;
  const controller = createPipelineController({
    root: {},
    state,
    render: () => {},
    createWorker: () => starts++,
    getInput: () => {},
    onCompleted: () => {},
  });
  controller.handle({ dataset: { pipelineAction: 'template', template: 'pca' } });
  const p = state.analyticsStudio.pipeline;
  assert.equal(p.selected, p.definition.nodes[1].id);
  let html = pipelineWorkspace(state, () => '');
  assert.ok(html.includes('id="pipeline-inspector"'));
  assert.equal((html.match(/<li id="pipeline-node-/g) || []).length, 1);
  for (const n of p.definition.nodes) assert.ok(html.includes('data-node="' + n.id + '"'));
  const original = JSON.stringify(p.definition);
  controller.handle({ dataset: { pipelineAction: 'select', node: 'source' } });
  assert.equal(p.selected, 'source');
  assert.equal(JSON.stringify(p.definition), original);
  assert.equal(starts, 0);
  html = pipelineWorkspace(state, () => '');
  assert.match(html, /未計算です/);
  controller.handle({ dataset: { pipelineAction: 'select', node: 'not-present' } });
  assert.equal(p.selected, 'source');
});
test('static sharing block exists in head and uses only public generic metadata, with large X card and absolute image', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const block = socialMetadata();
  assert.ok(html.indexOf('og:title') < html.indexOf('</head>'));
  assert.match(block, /twitter:card" content="summary_large_image/);
  assert.ok(block.includes(new URL(SOCIAL_IMAGE_PATH, DEFAULT_SITE_URL).href));
  assert.match(block, /og:image:width" content="1200/);
  assert.match(block, /og:image:height" content="630/);
  assert.ok(!/owner_id|access_token|refresh_token|supabase|playlist_id/.test(block));
});
test('canonical origin can change at build time, rejects private-route/query/credential values, and replaces one marker block', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const updated = renderSocialMetadata(html, 'https://cards.example/');
  assert.ok(updated.includes(new URL(SOCIAL_IMAGE_PATH, 'https://cards.example/').href));
  assert.ok(!updated.includes('https://nico-shelf.shiokara-lab.workers.dev'));
  assert.equal((updated.match(/property="og:title"/g) || []).length, 1);
  assert.equal(siteUrl('https://cards.example'), 'https://cards.example/');
  for (const value of [
    'http://cards.example',
    'https://user:password@cards.example/',
    'https://cards.example/private',
    'https://cards.example/?code=secret',
    'https://cards.example/#private',
    'javascript:alert(1)',
    '<script>',
  ])
    assert.throws(() => siteUrl(value));
  assert.throws(() => renderSocialMetadata('<head></head>'));
  assert.throws(() => renderSocialMetadata(html + '<!-- social-preview:end -->'));
});

test('the committed public card is a 1200x630 PNG, and missing/corrupted dimensions cannot silently pass a production build', () => {
  const image = readFileSync(new URL('../public/og/nico-shelf-v1.png', import.meta.url));
  validateSocialImage(image);
  assert.throws(() => validateSocialImage(Buffer.from('<svg/>')));
  const bad = Buffer.from(image);
  bad.writeUInt32BE(512, 16);
  assert.throws(() => validateSocialImage(bad));
});
