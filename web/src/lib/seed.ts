import type { Db } from 'mongodb';
import { DEFAULT_CATEGORIES } from './constants';
import type { CategoryDoc } from './types';

export async function seedDefaultCategoriesForUser(db: Db, userId: string): Promise<void> {
  const collection = db.collection<CategoryDoc>('categories');
  const existing = await collection.countDocuments({ userId });
  if (existing > 0) return;

  const docs: CategoryDoc[] = DEFAULT_CATEGORIES.map((cat) => ({
    ...cat,
    userId,
  }));

  await collection.insertMany(docs, { ordered: false });
}
