import dotenv from "dotenv";
// Test processes receive a sanitized environment from backend/test/run-isolated.mjs.
// Never load ambient .env files in test mode; dev/prod selection remains unchanged.
if (process.env.NODE_ENV !== "test" && process.env.NODE_ENV !== "phase14-local") {
  const envFile = `.env.${process.env.NODE_ENV || "development"}`;
  dotenv.config({ path: envFile });
}


import("./app.mts")
  .then((res) => {
    // DO SOMETHING
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
