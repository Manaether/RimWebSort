// Suppress sensitive diagnostic details without changing regular settings or content.
export function diagnostic(message: string) {
  return message.slice(0, 1000)
    .replace(/(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|var|tmp)\/)[^'"\r\n]*/gi, '[local path]')
    .replace(/https?:\/\/[^/\s]+@/gi, 'https://[redacted]@')
    .replace(/(?:gh[pousr]_|github_pat_)[a-zA-Z0-9_]{20,}|[0-9a-f]{64}|\b7656119\d{10}\b/gi, '[redacted]')
    .replace(/((?:authorization|password|token|api[_-]?key)\s*[:=]\s*)(?:Bearer\s+)?\S+/gi, '$1[redacted]');
}
