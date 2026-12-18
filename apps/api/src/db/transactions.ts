import mongoose, { ClientSession } from 'mongoose';

export interface TransientRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
}

interface MongoLikeError {
  code?: number;
  codeName?: string;
  errorLabels?: string[];
  hasErrorLabel?: (label: string) => boolean;
  message?: string;
}

export function isTransientTransactionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const mongoErr = err as MongoLikeError;

  if (typeof mongoErr.hasErrorLabel === 'function') {
    if (
      mongoErr.hasErrorLabel('TransientTransactionError') ||
      mongoErr.hasErrorLabel('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }

  if (Array.isArray(mongoErr.errorLabels)) {
    if (
      mongoErr.errorLabels.includes('TransientTransactionError') ||
      mongoErr.errorLabels.includes('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }

  // MongoDB WriteConflict (112) or LockTimeout (24)
  if (mongoErr.code === 112 || mongoErr.code === 24 || mongoErr.codeName === 'WriteConflict') {
    return true;
  }

  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a callback inside a MongoDB ACID transaction with bounded exponential-jitter
 * retries on transient replica-set write conflicts and commit uncertainties.
 */
export async function withRetryableTransaction<T>(
  work: (session: ClientSession) => Promise<T>,
  options: TransientRetryOptions = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 25;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await work(session);
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        }
      );
      return result;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isTransientTransactionError(err)) {
        const jitter = Math.floor(Math.random() * baseDelayMs);
        await sleep(baseDelayMs * Math.pow(2, attempt - 1) + jitter);
        continue;
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  throw lastError;
}
