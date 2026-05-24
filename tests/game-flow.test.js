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
  await nextMessage(alice, "hello");
  await nextMessage(bob, "hello");

  alice.send({ type: "join", name: "Alice", roomCode: "turns" });
  await nextMessage(alice, "state");

  bob.send({ type: "join", name: "Bob", roomCode: "turns" });
  const aliceTurn = await nextMessage(alice, "state");
  const bobTurn = await nextMessage(bob, "state");

  assert.equal(aliceTurn.room.phase, "playing");
  assert.equal(aliceTurn.room.role, "drawer");
  assert.equal(typeof aliceTurn.room.secretWord, "string");
  assert.equal(bobTurn.room.role, "guesser");
  assert.equal(bobTurn.room.secretWord, null);
  assert.equal(bobTurn.room.wordLength, aliceTurn.room.secretWord.length);

  bob.send({ type: "guess", guess: "not it" });
  const wrongGuess = await nextMessage(alice, "guess");
  assert.equal(wrongGuess.playerName, "Bob");
  assert.equal(wrongGuess.text, "not it");

  bob.send({ type: "guess", guess: aliceTurn.room.secretWord.toUpperCase() });
  const correct = await nextMessage(alice, "correct");
  assert.equal(correct.word, aliceTurn.room.secretWord);

  const afterCorrect = await nextMessage(bob, "state");
  await nextMessage(alice, "state");
  assert.equal(afterCorrect.room.turnNumber, 2);
  assert.equal(afterCorrect.room.role, "drawer");
  assert.deepEqual(
    afterCorrect.room.players.map((player) => player.score),
    [50, 100]
  );

  alice.send({ type: "endTurn" });
  const blocked = await nextMessage(alice, "error");
  assert.match(blocked.message, /Only the drawer/);

  bob.send({ type: "endTurn" });
  const nextTurn = await nextMessage(alice, "state");
  assert.equal(nextTurn.room.turnNumber, 3);
  assert.equal(nextTurn.room.role, "drawer");
  assert.notEqual(nextTurn.room.secretWord, afterCorrect.room.secretWord);
} finally {
  for (const client of clients) {
    client.close();
  }
  server.close();
}
