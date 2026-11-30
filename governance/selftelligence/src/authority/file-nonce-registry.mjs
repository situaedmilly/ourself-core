import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('NONCE_RECORD_MUST_BE_AN_OBJECT');
  }
  if (typeof input.nonce !== 'string' || !input.nonce) {
    throw new TypeError('NONCE_REQUIRED');
  }
  if (typeof input.requestDigest !== 'string' || !input.requestDigest) {
    throw new TypeError('REQUEST_DIGEST_REQUIRED');
  }
  if (typeof input.expiresAt !== 'string' || !Number.isFinite(Date.parse(input.expiresAt))) {
    throw new TypeError('VALID_EXPIRY_REQUIRED');
  }
}

/**
 * Local append-once nonce registry prototype.
 *
 * Uses exclusive file creation so concurrent processes cannot consume the
 * same nonce twice. This is local host custody, not independent witness
 * custody, canonical OURDATASELFBASE storage, or a production trust service.
 */
export function createFileNonceRegistry(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw new TypeError('ABSOLUTE_NONCE_REGISTRY_DIRECTORY_REQUIRED');
  }
  const root = path.resolve(directory);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  let rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('NONCE_REGISTRY_ROOT_MUST_BE_A_REAL_DIRECTORY');
  }
  if (typeof process.getuid === 'function' && rootStat.uid !== process.getuid()) {
    throw new Error('NONCE_REGISTRY_ROOT_OWNER_MISMATCH');
  }
  if ((rootStat.mode & 0o077) !== 0) {
    fs.chmodSync(root, 0o700);
    rootStat = fs.lstatSync(root);
  }
  if ((rootStat.mode & 0o077) !== 0) throw new Error('NONCE_REGISTRY_ROOT_PERMISSIONS_TOO_OPEN');

  return Object.freeze({
    audit() {
      const valid = [];
      const corrupt = [];
      for (const name of fs.readdirSync(root).filter(item => item.endsWith('.json')).sort()) {
        const file = path.join(root, name);
        try {
          const stat = fs.lstatSync(file);
          if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('NOT_REGULAR_FILE');
          const record = JSON.parse(fs.readFileSync(file, 'utf8'));
          const expectedDigest = name.slice(0, -5);
          if (!/^[a-f0-9]{64}$/.test(expectedDigest) || record.nonce_digest !== expectedDigest ||
              typeof record.request_digest !== 'string' || !record.request_digest ||
              !Number.isFinite(Date.parse(record.expires_at ?? '')) ||
              !Number.isFinite(Date.parse(record.consumed_at ?? ''))) throw new Error('NONCE_RECORD_INVALID');
          valid.push(name);
        } catch (error) {
          corrupt.push({ file: name, reason: error.message });
        }
      }
      return { status: corrupt.length ? 'CORRUPT_RECORDS_PRESENT' : 'CLEAN', total: valid.length + corrupt.length, valid_count: valid.length, corrupt };
    },
    async consume(input) {
      validateInput(input);
      const nonceDigest = createHash('sha256').update(input.nonce).digest('hex');
      const target = path.join(root, nonceDigest + '.json');
      const payload = Buffer.from(JSON.stringify({
        nonce_digest: nonceDigest,
        request_digest: input.requestDigest,
        expires_at: input.expiresAt,
        consumed_at: new Date().toISOString()
      }) + '\n');
      const flags = fs.constants.O_CREAT | fs.constants.O_EXCL |
        fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW ?? 0);
      let fd;
      try {
        fd = fs.openSync(target, flags, 0o600);
      } catch (error) {
        if (error.code === 'EEXIST') return false;
        throw error;
      }
      try {
        fs.writeFileSync(fd, payload);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      const dirFd = fs.openSync(root, fs.constants.O_RDONLY);
      try {
        fs.fsyncSync(dirFd);
      } finally {
        fs.closeSync(dirFd);
      }
      return true;
    }
  });
}
