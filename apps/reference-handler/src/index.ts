import { startReferenceHandler } from "./server.js";

const port = Number(process.env.REFERENCE_PORT ?? process.env.PORT ?? 4020);
startReferenceHandler(port).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
