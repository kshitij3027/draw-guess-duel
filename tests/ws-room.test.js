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
  const charlie = new TestWebSocket(port);
  clients.push(alice, bob, charlie);

  await alice.connect();
  await bob.connect();
  await charlie.connect();

  assert.equal((await nextMessage(alice, "hello")).type, "hello");
  assert.equal((await nextMessage(bob, "hello")).type, "hello");
  assert.equal((await nextMessage(charlie, "hello")).type, "hello");

  alice.send({ type: "join", name: "Alice", roomCode: "ink" });
  let state = await nextMessage(alice, "state");
  assert.equal(state.room.code, "INK");
  assert.equal(state.room.players.length, 1);
  assert.equal(state.room.players[0].name, "Alice");

  bob.send({ type: "join", name: "Bob", roomCode: "ink" });
  state = await nextMessage(bob, "state");
  assert.equal(state.room.players.length, 2);
  assert.deepEqual(
    state.room.players.map((player) => player.name),
    ["Alice", "Bob"]
  );

  charlie.send({ type: "join", name: "Charlie", roomCode: "ink" });
  const error = await nextMessage(charlie, "error");
  assert.match(error.message, /two players/);
} finally {
  for (const client of clients) {
    client.close();
  }
  server.close();
}
