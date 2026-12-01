import mongoose from 'mongoose';

/**
 * Executes an operation inside a MongoDB transaction when supported (Atlas / replica set).
 * Falls back to non-transactional execution on standalone dev/test instances that do not
 * support multi-document transactions (MongoError code 20 / IllegalOperation).
 */
export async function runInTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    const isStandaloneNoTxn =
      error?.code === 20 ||
      error?.codeName === 'IllegalOperation' ||
      /Transaction numbers are only allowed on a replica set/i.test(error?.message || '') ||
      /does not support retryable writes/i.test(error?.message || '');

    if (isStandaloneNoTxn) {
      return work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
