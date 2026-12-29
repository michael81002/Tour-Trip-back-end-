import "dotenv/config";
import { app } from "./app.js";

const port = Number.parseInt(process.env.PORT ?? "10000", 10);
const server = app.listen(port, "0.0.0.0", () => {
  console.log(`Tanzania Tourism API listening on ${port}`);
});

function shutdown() {
  server.close((error) => {
    if (error) {
      console.error("API shutdown failed", error);
      process.exitCode = 1;
    }
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
