import { createDb } from "./db.js";
import { createApp } from "./app.js";

const requestedPort = Number(process.env.PORT);
const port = Number.isInteger(requestedPort) && requestedPort > 0 ? requestedPort : 3000;

const db = createDb();
const app = createApp(db);

app.listen(port, () => {
  console.log(`Wearable research platform API listening on http://localhost:${port}`);
});
