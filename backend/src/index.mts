import dotenv from "dotenv";
const envFile = `.env.${process.env.NODE_ENV || "development"}`;
dotenv.config({
  path: envFile,
});


import("./app.mts")
  .then((res) => {
    // DO SOMETHING
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
