import { startNaiveHandler } from "./server.js";

const port = Number(process.env.NAIVE_PORT ?? process.env.PORT ?? 4010);
startNaiveHandler(port).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});