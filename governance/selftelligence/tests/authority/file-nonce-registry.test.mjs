import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileNonceRegistry } from '../../src/authority/file-nonce-registry.mjs';

test('nonce is consumed once and remains consumed across registry instances', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-nonce-registry-'));
  try {
    const first = createFileNonceRegistry(root);
    assert.equal(await first.consume({ nonce: 'nonce-1', requestDigest: 'digest-1', expiresAt: '2026-12-01T00:00:00Z' }), true);
    const restarted = createFileNonceRegistry(root);
    assert.equal(await restarted.consume({ nonce: 'nonce-1', requestDigest: 'digest-1', expiresAt: '2026-12-01T00:00:00Z' }), false);
    assert.equal(fs.readdirSync(root).length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('distinct nonces are independently consumable', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-nonce-registry-'));
  try {
    const registry = createFileNonceRegistry(root);
    const expiry = '2026-12-01T00:00:00Z';
    assert.equal(await registry.consume({ nonce: 'nonce-a', requestDigest: 'digest-a', expiresAt: expiry }), true);
    assert.equal(await registry.consume({ nonce: 'nonce-b', requestDigest: 'digest-b', expiresAt: expiry }), true);
    assert.equal(fs.readdirSync(root).length, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('invalid nonce records fail closed before writing', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-nonce-registry-'));
  try {
    const registry = createFileNonceRegistry(root);
    await assert.rejects(() => registry.consume({ nonce: '', requestDigest: 'digest', expiresAt: '2026-12-01T00:00:00Z' }), /NONCE_REQUIRED/);
    await assert.rejects(() => registry.consume({ nonce: 'nonce', requestDigest: '', expiresAt: '2026-12-01T00:00:00Z' }), /REQUEST_DIGEST_REQUIRED/);
    assert.equal(fs.readdirSync(root).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('registry requires an absolute real directory', () => {
  assert.throws(() => createFileNonceRegistry('relative/path'), /ABSOLUTE_NONCE_REGISTRY_DIRECTORY_REQUIRED/);
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-nonce-parent-'));
  try {
    const target = path.join(parent, 'target');
    fs.mkdirSync(target);
    const link = path.join(parent, 'link');
    fs.symlinkSync(target, link, 'dir');
    assert.throws(() => createFileNonceRegistry(link), /NONCE_REGISTRY_ROOT_MUST_BE_A_REAL_DIRECTORY/);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});


test('concurrent duplicate nonce consumption admits exactly one writer', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-nonce-race-'));
  try {
    const registry = createFileNonceRegistry(root);
    const attempts = await Promise.all(Array.from({ length: 12 }, () => registry.consume({ nonce: 'one-racing-nonce', requestDigest: 'same-digest', expiresAt: '2026-12-01T00:00:00Z' })));
    assert.equal(attempts.filter(Boolean).length, 1);
    assert.equal(registry.audit().status, 'CLEAN');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('nonce registry audit identifies corrupted records without mutating them', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-nonce-audit-'));
  try {
    const registry = createFileNonceRegistry(root);
    await registry.consume({ nonce: 'audit-nonce', requestDigest: 'audit-digest', expiresAt: '2026-12-01T00:00:00Z' });
    const file = fs.readdirSync(root)[0];
    fs.writeFileSync(path.join(root, file), '{corrupt');
    const before = fs.readFileSync(path.join(root, file), 'utf8');
    const audit = registry.audit();
    const after = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(audit.status, 'CORRUPT_RECORDS_PRESENT');
    assert.equal(audit.corrupt.length, 1);
    assert.equal(before, after);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
