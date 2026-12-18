// These endpoints replace entire files. Coalesce pending writes, then let restores wait for persistence.
export function createLatestWriter<T>(save: (data: T) => Promise<unknown>, onError: (message: string) => void) {
  let pending: T | undefined;
  let active = Promise.resolve();
  let writing = false;
  let failure: Error | undefined;

  async function drain() {
    writing = true;
    try {
      while (pending !== undefined) {
        const next = pending;
        pending = undefined;
        try {
          await save(next);
          failure = undefined;
        } catch (error) {
          failure = error instanceof Error ? error : new Error(String(error));
          onError(failure.message);
        }
      }
    } finally {
      writing = false;
    }
  }

  return Object.assign((data: T) => {
    pending = data;
    if (!writing) active = drain();
  }, {
    async idle() {
      while (writing) await active;
      if (failure) throw failure;
    },
  });
}
