// Settings XML, rule comments and notes can also embed machine-specific paths.
export function checkPortable<T>(value: T): T {
  const localPath = /(?:\b[a-z]:[\\/]|\\\\|file:\/|(?:^|[\s>"'=])\/+[\w.-]+\/)/i;
  JSON.stringify(value, (key, data) => {
    if (localPath.test(key) || (typeof data === 'string' && localPath.test(data))) {
      throw new Error('Content contains a local path. Remove machine-specific paths before sharing.');
    }
    const privateField = /^(?:api[_-]?key|password|access[_-]?token|refresh[_-]?token|client[_-]?secret)$/i;
    if (typeof data === 'string' && data.trim() && (privateField.test(key)
        || /(?:<|\b)(?:api[_-]?key|password|access[_-]?token|refresh[_-]?token|client[_-]?secret)\s*(?:>|[:=])\s*[^<\s"']/i.test(data)
        || /(?:gh[pousr]_|github_pat_)[a-zA-Z0-9_]{20,}/.test(data))) {
      throw new Error('Potential private credentials in shared content. Remove them before exporting.');
    }
    return data;
  });
  return value;
}
