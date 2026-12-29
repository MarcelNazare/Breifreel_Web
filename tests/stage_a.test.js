import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { findCueTimestamp, hasWholeWordCue, validateCueTimestamps } from '../lib/cues.js';
import { computeProjectHashes, evaluateProjectGates } from '../lib/hash.js';
import { loadProject } from '../lib/project.js';
import { collectViewerFacingText, validateStoryboard } from '../lib/storyboard.js';

async function makeTempProject({ facts = '- Runs offline.\n- 50-minute blocks.', brand = null, sb = null } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'briefreel-test-'));
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(dir, 'scenes'), { recursive: true });
  const brandObj = brand || {
    name: 'TestApp',
    theme: 'kinetic_dark',
    colors: { accent: '#d4f47a', bg: '#060607', fg: '#ffffff' },
  };
  const storyboardObj = sb || {
    title: 'TestApp Video',
    caption: 'TestApp runs offline with 50-minute blocks.',
    scenes: [
      { template: 'big_stat', headline: 'FOCUS', voiceover: 'Every ping breaks focus fast.', cue: 'ping' },
      { template: 'steps_flow', headline: 'HOW IT WORKS', voiceover: 'Start fifty minute blocks offline.', cue: 'offline', items: ['Pick task', 'Block time', 'Finish'] },
      { template: 'end_card', headline: 'TRY NOW', voiceover: 'Try it offline today.', cue: 'today' },
    ],
  };
  await fs.writeFile(path.join(dir, 'facts.md'), facts, 'utf-8');
  await fs.writeFile(path.join(dir, 'brand.json'), JSON.stringify(brandObj, null, 2), 'utf-8');
  await fs.writeFile(path.join(dir, 'storyboard.json'), JSON.stringify(storyboardObj, null, 2), 'utf-8');

  return {
    slug: 'temp-test',
    dir,
    facts,
    brand: brandObj,
    storyboard: storyboardObj,
    assets: [],
    factCheck: null,
    approval: null,
    sceneQa: null,
  };
}

test('whole-word cue matching rejects substrings and accepts exact words', () => {
  assert.equal(hasWholeWordCue('Every ping breaks focus.', 'in'), false);
  assert.equal(hasWholeWordCue('Start now.', 'art'), false);
  assert.equal(hasWholeWordCue('Every ping, really!', 'ping'), true);
  assert.equal(hasWholeWordCue('Twenty-three minutes.', 'twenty-three'), true);
  assert.equal(hasWholeWordCue('Deep work starts now.', 'deep work'), true);
  assert.equal(hasWholeWordCue('Deep work starts now.', 'deep works'), false);
});

test('findCueTimestamp matches whole words only and validateCueTimestamps flags missing cues', () => {
  const words = [
    { n: 0, w: 'Every', s: 0.2, e: 0.5 },
    { n: 0, w: 'ping!', s: 0.5, e: 0.9 },
    { n: 0, w: 'hurts.', s: 0.9, e: 1.3 },
  ];
  assert.equal(findCueTimestamp(words, 0, 'in'), null);
  assert.equal(findCueTimestamp(words, 0, 'ping'), 0.5);

  const errs = validateCueTimestamps(
    [{ template: 'big_stat', voiceover: 'Every ping hurts.', cue: 'in', cues: { stat: 'ping' } }],
    words
  );
  assert.equal(errs.length, 1);
  assert.match(errs[0], /cue='in'/);
});

test('validateStoryboard rejects substring cues', async () => {
  const project = await makeTempProject();
  const badSb = structuredClone(project.storyboard);
  badSb.scenes[0].cue = 'in'; // substring of "ping"
  const errs = await validateStoryboard(badSb, project);
  assert.ok(errs.some((e) => e.includes("does not match any whole word")));
});

test('collectViewerFacingText includes voiceover and caption', async () => {
  const project = await makeTempProject();
  const entries = collectViewerFacingText(project.storyboard);
  assert.ok(entries.some((e) => e.field === 'caption'));
  assert.ok(entries.some((e) => e.scene === 1 && e.field === 'voiceover'));
  assert.ok(entries.some((e) => e.scene === 1 && e.field === 'headline'));
});

test('flagged claim blocks approval and export', async () => {
  const project = await makeTempProject();
  const hashes = await computeProjectHashes(project);
  project.factCheck = {
    ok: false,
    issues: [{ scene: 0, field: 'caption', claim: 'fastest app', reason: 'Not in facts.md' }],
    bundle_hash: hashes.bundle_hash,
    storyboard_hash: hashes.storyboard_hash,
    facts_hash: hashes.facts_hash,
  };
  project.approval = { approved: true, bundle_hash: hashes.bundle_hash };
  const gates = evaluateProjectGates(project, hashes, []);
  assert.equal(gates.factCheckStatus, 'failed');
  assert.equal(gates.canApprove, false);
  assert.equal(gates.canExport, false);
});

test('existing kinetic-demo flagged fact_check.json blocks approval and export', async () => {
  const project = await loadProject('kinetic-demo');
  const hashes = await computeProjectHashes(project);
  const validationErrors = await validateStoryboard(project.storyboard, project);
  const gates = evaluateProjectGates(project, hashes, validationErrors);
  assert.notEqual(gates.factCheckStatus, 'passed');
  assert.equal(gates.canApprove, false);
  assert.equal(gates.canExport, false);
});

test('editing facts.md, brand.json, assets, or scene code cancels approval and marks checks stale', async () => {
  const project = await makeTempProject();
  const initialHashes = await computeProjectHashes(project);
  project.factCheck = {
    ok: true,
    issues: [],
    bundle_hash: initialHashes.bundle_hash,
    storyboard_hash: initialHashes.storyboard_hash,
    facts_hash: initialHashes.facts_hash,
  };
  project.approval = { approved: true, bundle_hash: initialHashes.bundle_hash };

  let gates = evaluateProjectGates(project, initialHashes, []);
  assert.equal(gates.canApprove, true);
  assert.equal(gates.canExport, true);

  // Edit facts.md
  const editedFacts = { ...project, facts: '- Runs offline.\n- 25-minute blocks.' };
  const factsHashes = await computeProjectHashes(editedFacts);
  assert.notEqual(factsHashes.bundle_hash, initialHashes.bundle_hash);
  gates = evaluateProjectGates(editedFacts, factsHashes, []);
  assert.equal(gates.factCheckStatus, 'stale');
  assert.equal(gates.approvalStatus, 'stale');
  assert.equal(gates.canExport, false);

  // Edit brand.json
  const editedBrand = { ...project, brand: { ...project.brand, tagline: 'Changed' } };
  const brandHashes = await computeProjectHashes(editedBrand);
  assert.notEqual(brandHashes.bundle_hash, initialHashes.bundle_hash);
  gates = evaluateProjectGates(editedBrand, brandHashes, []);
  assert.equal(gates.approvalStatus, 'stale');
  assert.equal(gates.canExport, false);

  // Add an asset file
  await fs.writeFile(path.join(project.dir, 'assets', 'shot.png'), Buffer.from('fake-png-bytes'));
  const assetHashes = await computeProjectHashes(project);
  assert.notEqual(assetHashes.bundle_hash, initialHashes.bundle_hash);
  gates = evaluateProjectGates(project, assetHashes, []);
  assert.equal(gates.approvalStatus, 'stale');
  assert.equal(gates.canExport, false);

  // Add/edit scene code
  await fs.writeFile(path.join(project.dir, 'scenes', 's1.js'), '// scene v1', 'utf-8');
  const sceneHashes1 = await computeProjectHashes(project);
  assert.notEqual(sceneHashes1.bundle_hash, assetHashes.bundle_hash);
  await fs.writeFile(path.join(project.dir, 'scenes', 's1.js'), '// scene v2', 'utf-8');
  const sceneHashes2 = await computeProjectHashes(project);
  assert.notEqual(sceneHashes2.bundle_hash, sceneHashes1.bundle_hash);

  // Add/edit voice audio
  await fs.mkdir(path.join(project.dir, 'audio'), { recursive: true });
  await fs.writeFile(path.join(project.dir, 'audio', 'vo_01.wav'), Buffer.from('wav-v1'));
  const voiceHashes1 = await computeProjectHashes(project);
  assert.notEqual(voiceHashes1.bundle_hash, sceneHashes2.bundle_hash);
  gates = evaluateProjectGates(project, voiceHashes1, []);
  assert.equal(gates.approvalStatus, 'stale');
  assert.equal(gates.canExport, false);

  await fs.writeFile(path.join(project.dir, 'audio', 'vo_01.wav'), Buffer.from('wav-v2'));
  const voiceHashes2 = await computeProjectHashes(project);
  assert.notEqual(voiceHashes2.bundle_hash, voiceHashes1.bundle_hash);

  // Add/edit words.json (timings)
  await fs.writeFile(path.join(project.dir, 'words.json'), JSON.stringify([{ n: 0, w: 'Every', s: 0.2, e: 0.5 }]), 'utf-8');
  const wordsHashes = await computeProjectHashes(project);
  assert.notEqual(wordsHashes.bundle_hash, voiceHashes2.bundle_hash);

  // Add/edit timeline.json
  await fs.writeFile(path.join(project.dir, 'timeline.json'), JSON.stringify({ fps: 30, total_duration: 10, scenes: [] }), 'utf-8');
  const timelineHashes = await computeProjectHashes(project);
  assert.notEqual(timelineHashes.bundle_hash, wordsHashes.bundle_hash);

  await fs.rm(project.dir, { recursive: true, force: true });
});

test('blocking visual QA errors or stale custom-scene QA block approval and export', async () => {
  const project = await makeTempProject();
  await fs.writeFile(path.join(project.dir, 'scenes', 's1.js'), '// custom scene', 'utf-8');
  const hashes = await computeProjectHashes(project);
  project.factCheck = {
    ok: true,
    issues: [],
    bundle_hash: hashes.bundle_hash,
    storyboard_hash: hashes.storyboard_hash,
    facts_hash: hashes.facts_hash,
  };
  project.approval = { approved: true, bundle_hash: hashes.bundle_hash };

  // Missing QA for custom scene blocks approval
  let gates = evaluateProjectGates(project, hashes, []);
  assert.equal(gates.sceneQaStatus, 'missing');
  assert.equal(gates.canApprove, false);
  assert.equal(gates.canExport, false);

  // Blocking visual QA error blocks approval
  project.sceneQa = {
    ok: false,
    bundle_hash: hashes.bundle_hash,
    scenes: [{ scene: 1, source: 'custom', issues: ['Text under 36px: "tiny label"'] }],
  };
  gates = evaluateProjectGates(project, hashes, []);
  assert.equal(gates.sceneQaStatus, 'failed');
  assert.equal(gates.blockingVisualErrors.length, 1);
  assert.equal(gates.canApprove, false);
  assert.equal(gates.canExport, false);

  // Passing visual QA with zero blocking errors allows approval and export
  project.sceneQa = {
    ok: true,
    bundle_hash: hashes.bundle_hash,
    scenes: [{ scene: 1, source: 'custom', issues: [] }],
  };
  gates = evaluateProjectGates(project, hashes, []);
  assert.equal(gates.sceneQaStatus, 'passed');
  assert.equal(gates.canApprove, true);
  assert.equal(gates.canExport, true);

  await fs.rm(project.dir, { recursive: true, force: true });
});
