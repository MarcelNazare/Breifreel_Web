/**
 * Unified SHA-256 bundle hashing and staleness/approval gate evaluation.
 * Covers storyboard.json, facts.md, brand.json, assets/*, and generated scenes/*.js.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export function canonicalStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

async function hashDirectoryFiles(dirPath, filterFn = () => true) {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return {};
  }
  const files = entries
    .filter((d) => d.isFile() && filterFn(d.name))
    .map((d) => d.name)
    .sort();

  const map = {};
  for (const name of files) {
    const buf = await fs.readFile(path.join(dirPath, name));
    map[name] = sha256(buf);
  }
  return map;
}

async function hashOptionalFile(filePath) {
  try {
    const buf = await fs.readFile(filePath);
    return sha256(buf);
  } catch {
    return null;
  }
}

export async function computeProjectHashes(project) {
  const storyboardHash = project.storyboard ? sha256(canonicalStringify(project.storyboard)) : null;
  const factsNormalized = String(project.facts || '').replace(/\r\n/g, '\n').trim();
  const factsHash = sha256(factsNormalized);
  const brandHash = sha256(canonicalStringify(project.brand || {}));

  const assetFileHashes = await hashDirectoryFiles(
    path.join(project.dir, 'assets'),
    (name) => !name.startsWith('.')
  );
  const assetsHash = sha256(canonicalStringify(assetFileHashes));

  const sceneFileHashes = await hashDirectoryFiles(
    path.join(project.dir, 'scenes'),
    (name) => name.endsWith('.js') && !name.startsWith('.')
  );
  const scenesHash = sha256(canonicalStringify(sceneFileHashes));

  const voiceFileHashes = await hashDirectoryFiles(
    path.join(project.dir, 'audio'),
    (name) => name.toLowerCase().endsWith('.wav') && !name.startsWith('.')
  );
  const voiceHash = sha256(canonicalStringify(voiceFileHashes));

  const wordsHash = (await hashOptionalFile(path.join(project.dir, 'words.json')))
    ?? (project.words ? sha256(canonicalStringify(project.words)) : null);
  const timelineHash = (await hashOptionalFile(path.join(project.dir, 'timeline.json')))
    ?? (project.timeline ? sha256(canonicalStringify(project.timeline)) : null);

  const bundleHash = sha256(
    canonicalStringify({
      version: 3,
      storyboard: storyboardHash,
      facts: factsHash,
      brand: brandHash,
      assets: assetsHash,
      scenes: scenesHash,
      voice: voiceHash,
      words: wordsHash,
      timeline: timelineHash,
    })
  );

  return {
    bundle_hash: bundleHash,
    storyboard_hash: storyboardHash,
    facts_hash: factsHash,
    brand_hash: brandHash,
    assets_hash: assetsHash,
    scenes_hash: scenesHash,
    voice_hash: voiceHash,
    words_hash: wordsHash,
    timeline_hash: timelineHash,
    asset_files: assetFileHashes,
    scene_files: sceneFileHashes,
    voice_files: voiceFileHashes,
  };
}

/**
 * Evaluate fresh vs stale status for fact-check, scene QA, and approval.
 */
export function evaluateProjectGates(project, hashes, validationErrors = []) {
  const fc = project.factCheck || null;
  let factCheckStatus = 'missing';
  let factCheckReason = 'Fact-check has not been run yet.';
  if (fc) {
    const fcMatches = Boolean(
      fc.bundle_hash
        ? (fc.storyboard_hash === hashes.storyboard_hash && fc.facts_hash === hashes.facts_hash)
        : false
    );
    const hasIssues = Array.isArray(fc.issues) && fc.issues.length > 0;
    if (!fcMatches) {
      factCheckStatus = 'stale';
      factCheckReason = 'Fact-check is stale because storyboard.json or facts.md changed.';
    } else if (fc.ok !== true || hasIssues) {
      factCheckStatus = 'failed';
      factCheckReason = `Fact-check flagged ${fc.issues?.length || 1} unsupported claim(s).`;
    } else {
      factCheckStatus = 'passed';
      factCheckReason = 'Fact-check passed for current storyboard and facts.';
    }
  }

  const sceneQa = project.sceneQa || null;
  const hasCustomScenes = Object.keys(hashes.scene_files).length > 0;
  let sceneQaStatus = 'none';
  let sceneQaReason = '';
  let blockingVisualErrors = [];

  if (sceneQa || hasCustomScenes) {
    if (!sceneQa) {
      sceneQaStatus = 'missing';
      sceneQaReason = 'Visual QA has not been run for custom scene code.';
    } else if (sceneQa.bundle_hash !== hashes.bundle_hash) {
      sceneQaStatus = 'stale';
      sceneQaReason = 'Visual QA is stale because the project bundle changed.';
    } else {
      const explicitBlocking = Array.isArray(sceneQa.blockingErrors) ? sceneQa.blockingErrors : [];
      const sceneIssues = [];
      for (const s of sceneQa.scenes || []) {
        if (s.source === 'template_fallback') continue;
        if (Array.isArray(s.issues) && s.issues.length > 0) {
          for (const iss of s.issues) {
            sceneIssues.push(`Scene ${s.scene}: ${typeof iss === 'string' ? iss : iss.problem || JSON.stringify(iss)}`);
          }
        }
      }
      blockingVisualErrors = [...explicitBlocking, ...sceneIssues];
      if (blockingVisualErrors.length === 0 && sceneQa.ok === false) {
        const anyNonFallback = (sceneQa.scenes || []).some((s) => s.source !== 'template_fallback');
        if (anyNonFallback || !(sceneQa.scenes || []).length) {
          blockingVisualErrors.push('Visual QA reported blocking errors.');
        }
      }
      if (blockingVisualErrors.length > 0) {
        sceneQaStatus = 'failed';
        sceneQaReason = `Visual QA found ${blockingVisualErrors.length} blocking error(s).`;
      } else {
        sceneQaStatus = 'passed';
        sceneQaReason = 'Visual QA passed with zero blocking errors.';
      }
    }
  }

  const approval = project.approval || null;
  let approvalStatus = 'missing';
  let approvalReason = 'Script has not been approved yet.';
  if (approval && approval.approved === true) {
    if (approval.bundle_hash && approval.bundle_hash === hashes.bundle_hash) {
      approvalStatus = 'approved';
      approvalReason = 'Approved for current project bundle.';
    } else {
      approvalStatus = 'stale';
      approvalReason = 'Approval cancelled because storyboard, facts, brand, assets, scene code, voice audio, or timings changed.';
    }
  }

  const approveBlockers = [];
  if (!project.storyboard) {
    approveBlockers.push('No storyboard.json found.');
  }
  if (validationErrors.length > 0) {
    approveBlockers.push(`${validationErrors.length} storyboard validation error(s) must be fixed.`);
  }
  if (factCheckStatus !== 'passed') {
    approveBlockers.push(factCheckReason);
  }
  if (sceneQaStatus === 'failed') {
    approveBlockers.push(sceneQaReason);
  } else if (hasCustomScenes && (sceneQaStatus === 'missing' || sceneQaStatus === 'stale')) {
    approveBlockers.push(sceneQaReason);
  }

  const exportBlockers = [...approveBlockers];
  if (approvalStatus !== 'approved') {
    exportBlockers.push(approvalReason);
  }

  return {
    hashes,
    validationErrors,
    factCheckStatus,
    factCheckReason,
    sceneQaStatus,
    sceneQaReason,
    blockingVisualErrors,
    approvalStatus,
    approvalReason,
    isApproved: approvalStatus === 'approved' && approveBlockers.length === 0,
    canApprove: approveBlockers.length === 0,
    approveBlockers,
    canExport: exportBlockers.length === 0,
    exportBlockers,
  };
}
