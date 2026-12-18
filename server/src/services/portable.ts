// Settings XML, rule comments and notes can also embed machine-specific paths.
export function checkPortable<T>(value: T): T {
  const localPath = /(?:\b[a-z]:[\\/]|\\\\|file:\/|(?:^|[\s>"'=])\/+[\w.-]+\/)/i;
  JSON.stringify(value, (key, data) => {
    if (localPath.test(key) || (typeof data === 'string' && localPath.test(data))) {
      throw new Error('Content contains a local path. Remove machine-specific paths before sharing.');
    }
    return data;
  });
  return value;
}
