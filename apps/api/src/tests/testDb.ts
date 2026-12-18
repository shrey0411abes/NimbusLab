import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';

let replSet: MongoMemoryReplSet | null = null;

export async function startTestMongoReplSet(): Promise<string> {
  process.env.NODE_ENV = 'test';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  const uri = replSet.getUri();
  process.env.MONGODB_URI = uri;
  await connectDatabase(uri);
  return uri;
}

export async function stopTestMongoReplSet(): Promise<void> {
  await disconnectDatabase();
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}
