import mongoose from "mongoose";
import { getServerEnv } from "../config/env";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const cached: MongooseCache = {
  conn: null,
  promise: null,
};

export class DatabaseConfigError extends Error {
  constructor() {
    super("Database connection is not configured.");
  }
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  const { mongodbUri } = getServerEnv();
  if (!mongodbUri) {
    throw new DatabaseConfigError();
  }

  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    mongoose.set("strictQuery", true);
    cached.promise = mongoose.connect(mongodbUri, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 5,
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null;
    throw err;
  }

  return cached.conn;
}
