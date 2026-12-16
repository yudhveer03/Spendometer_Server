import "dotenv/config";
import { createApp } from "./app";
import { getServerEnv } from "./config/env";

const { port } = getServerEnv();
const app = createApp();

// Keep MongoDB connection lazy on request handlers so GET /api/health
// starts cleanly and responds 200 OK even before MONGODB_URI is set on Render.
const server = app.listen(port, () => {
  console.log(`Spendometer_Server listening on port ${port}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down cleanly...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
