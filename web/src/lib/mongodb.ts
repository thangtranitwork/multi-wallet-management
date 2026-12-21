import { MongoClient, type Db } from 'mongodb';
import { cookies } from 'next/headers';
import { decryptByokUri, extractDbNameFromUri } from './byokCrypto';

const DEFAULT_DB_NAME = process.env.MONGODB_DB || 'multi_wallet_web';
const MAX_BYOK_CLIENTS = 10;

export const BYOK_MONGO_COOKIE_NAME = 'mw_byok_mongo';
const SESSION_COOKIE_NAME = 'mw_session';

declare global {
  // eslint-disable-next-line no-var
  var __mongoClientPromise: Promise<MongoClient> | undefined;
  // eslint-disable-next-line no-var
  var __mongoIndexesEnsured: boolean | undefined;
  // eslint-disable-next-line no-var
  var __byokMongoClients: Map<string, Promise<MongoClient>> | undefined;
  // eslint-disable-next-line no-var
  var __byokIndexesEnsured: Set<string> | undefined;
}

function getDefaultClientPromise(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('Thiếu biến môi trường MONGODB_URI. Hãy cấu hình trong web/.env.local hoặc Vercel.');
  }

  if (!global.__mongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
    });
    global.__mongoClientPromise = client.connect();
  }

  return global.__mongoClientPromise;
}

function getByokClientPromise(uri: string): Promise<MongoClient> {
  if (!global.__byokMongoClients) {
    global.__byokMongoClients = new Map();
  }
  const cache = global.__byokMongoClients;
  const existing = cache.get(uri);
  if (existing) {
    // Refresh LRU order
    cache.delete(uri);
    cache.set(uri, existing);
    return existing;
  }

  if (cache.size >= MAX_BYOK_CLIENTS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) {
      const oldPromise = cache.get(oldestKey);
      cache.delete(oldestKey);
      oldPromise?.then((c) => c.close().catch(() => {})).catch(() => {});
    }
  }

  const client = new MongoClient(uri, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 6000,
  });
  const promise = client.connect().catch((err) => {
    cache.delete(uri);
    throw err;
  });
  cache.set(uri, promise);
  return promise;
}

async function resolveActiveByokUri(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    // Nếu đang đăng nhập tài khoản Online thì dùng DB của server
    if (cookieStore.get(SESSION_COOKIE_NAME)?.value) {
      return null;
    }
    const token = cookieStore.get(BYOK_MONGO_COOKIE_NAME)?.value;
    if (!token) return null;
    return decryptByokUri(token);
  } catch {
    return null;
  }
}

export async function getDb(): Promise<Db> {
  const byokUri = await resolveActiveByokUri();

  if (byokUri) {
    const client = await getByokClientPromise(byokUri);
    const dbName = extractDbNameFromUri(byokUri, DEFAULT_DB_NAME);
    const db = client.db(dbName);

    if (!global.__byokIndexesEnsured) {
      global.__byokIndexesEnsured = new Set();
    }
    const cacheKey = `${byokUri}::${dbName}`;
    if (!global.__byokIndexesEnsured.has(cacheKey)) {
      global.__byokIndexesEnsured.add(cacheKey);
      ensureIndexes(db).catch((err) => {
        global.__byokIndexesEnsured?.delete(cacheKey);
        console.error('[mongodb-byok] Không thể tạo index:', err);
      });
    }
    return db;
  }

  const client = await getDefaultClientPromise();
  const db = client.db(DEFAULT_DB_NAME);

  if (!global.__mongoIndexesEnsured) {
    global.__mongoIndexesEnsured = true;
    ensureIndexes(db).catch((err) => {
      global.__mongoIndexesEnsured = false;
      console.error('[mongodb] Không thể tạo index:', err);
    });
  }

  return db;
}

export async function connectAndPingMongoUri(uri: string): Promise<Db> {
  const client = await getByokClientPromise(uri);
  const dbName = extractDbNameFromUri(uri, DEFAULT_DB_NAME);
  const db = client.db(dbName);
  await db.command({ ping: 1 });
  await ensureIndexes(db);
  return db;
}

async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('wallets').createIndex({ userId: 1, id: 1 }, { unique: true }),
    db.collection('categories').createIndex({ userId: 1, id: 1 }, { unique: true }),
    db.collection('transactions').createIndex({ userId: 1, id: 1 }, { unique: true }),
    db.collection('transactions').createIndex({ userId: 1, transacted_at: -1 }),
    db.collection('transactions').createIndex({ userId: 1, wallet_id: 1 }),
    db.collection('debts').createIndex({ userId: 1, id: 1 }, { unique: true }),
    db.collection('debts').createIndex({ userId: 1, status: 1 }),
    db.collection('debt_payments').createIndex({ userId: 1, debt_id: 1 }),
    db.collection('planned_expenses').createIndex({ userId: 1, target_date: 1 }),
    db.collection('contacts').createIndex({ userId: 1, name: 1 }),
  ]);
}
