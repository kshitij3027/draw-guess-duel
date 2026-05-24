import assert from "node:assert/strict";
import { once } from "node:events";
import { server } from "../server.js";
import { nextMessage, TestWebSocket } from "./ws-test-client.js";

server.listen(0, "127.0.0.1");
await once(server, "listening");

const clients = [];

try {
  const { port } = server.address();
  const alice = new TestWebSocket(port);
  const bob = new TestWebSocket(port);
  clients.push(alice, bob);

  await alice.connect();
  await bob.connect();
  const aliceHello = await nextMessage(alice, "hello");
  await nextMessage(bob, "hello");

  alice.send({ type: "join", name: "Alice", roomCode: "draw" });
  await nextMessage(alice, "state");

  bob.send({ type: "join", name: "Bob", roomCode: "draw" });
  await nextMessage(alice, "state");
  await nextMessage(bob, "state");

  const segment = {
    color: "#0f766e",
    from: { x: 0.1, y: 0.2 },
    size: 9,
    to: { x: 0.42, y: 0.5 }
  };

  alice.send({ type: "draw", ...segment });
  const draw = await nextMessage(bob, "draw");
  assert.equal(draw.playerId, aliceHello.playerId);
  assert.deepEqual(draw.segment, segment);

  bob.send({ type: "draw", ...segment });
  const blocked = await nextMessage(bob, "error");
  assert.match(blocked.message, /Only the drawer/);

  alice.send({ type: "clear" });
  const clear = await nextMessage(bob, "clear");
  assert.equal(clear.type, "clear");
} finally {
  for (const client of clients) {
    client.close();
  }
  server.close();
}
