import assert from "node:assert/strict";
import { once } from "node:events";
import { server } from "../server.js";

server.listen(0, "127.0.0.1");
await once(server, "listening");

try {
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const home = await fetch(baseUrl);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Draw Guess Duel/);

  const missing = await fetch(`${baseUrl}/missing`);
  assert.equal(missing.status, 404);
} finally {
  server.close();
}
