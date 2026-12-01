import { defineConfig } from "prisma/config";
import dotenv from "dotenv";

const envFile = `.env.${process.env.NODE_ENV || "development"}`;
if (process.env.NODE_ENV === "test") {
  // Isolated tests provide DATABASE_URL directly and must not import any
  // development, production, or fallback .env file.
  if (!process.env.DATABASE_URL) throw new Error("Isolated test mode requires an explicitly supplied disposable DATABASE_URL");
} else {
  dotenv.config({ path: envFile });
  dotenv.config();
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // seed: "node dist/seed.mjs",
    seed: "tsx prisma/seed.mts",
  },
  datasource: {
    url: process.env.DATABASE_URL,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
