import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const WORDS = [
  "rocket",
  "pancake",
  "guitar",
  "octopus",
  "castle",
  "rainbow",
  "camera",
  "dragon",
  "bicycle",
  "penguin",
  "volcano",
  "trophy"
];
const MAX_TURNS = 4;

export class RealtimeGame {
  constructor() {
    this.rooms = new Map();
    this.connections = new Set();
  }

  handleUpgrade(req, socket) {
    const key = req.headers["sec-websocket-key"];
    if (!key || req.headers.upgrade?.toLowerCase() !== "websocket") {
      socket.destroy();
      return;
    }

    const accept = createHash("sha1").update(`${key}${WS_GUID}`).digest("base64");
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "\r\n"
      ].join("\r\n")
    );

    const connection = new PeerConnection(socket);
    this.connections.add(connection);

    connection.on("message", (payload) => this.handleMessage(connection, payload));
    connection.on("close", () => this.handleClose(connection));
    connection.send({ type: "hello", playerId: connection.id });
  }

  handleMessage(connection, payload) {
    let message;
    try {
      message = JSON.parse(payload);
    } catch {
      connection.send({ type: "error", message: "Invalid message." });
      return;
    }

    if (message.type === "join") {
      this.joinRoom(connection, message);
      return;
    }

    if (!connection.roomCode || !connection.player) {
      connection.send({ type: "error", message: "Join a room first." });
      return;
    }

    if (message.type === "guess") {
      this.submitGuess(connection, message.guess);
      return;
    }

    if (message.type === "endTurn") {
      this.endTurn(connection);
      return;
    }

    if (message.type === "draw") {
      this.forwardDrawing(connection, message);
      return;
    }

    if (message.type === "clear") {
      this.clearDrawing(connection);
      return;
    }

    connection.send({ type: "error", message: "Unknown game action." });
  }

  joinRoom(connection, message) {
    const name = cleanName(message.name);
    const code = cleanRoomCode(message.roomCode);

    if (!code) {
      connection.send({ type: "error", message: "Enter a room code." });
      return;
    }

    if (connection.roomCode) {
      this.leaveRoom(connection);
    }

    const room = this.getOrCreateRoom(code);
    if (room.players.length >= 2) {
      connection.send({ type: "error", message: "That room already has two players." });
      return;
    }

    const player = {
      id: connection.id,
      name,
      score: 0
    };

    connection.roomCode = code;
    connection.player = player;
    room.connections.add(connection);
    room.players.push(player);

    this.broadcastSystem(room, `${name} joined ${code}.`);

    if (room.players.length === 2 && room.phase === "waiting") {
      this.startGame(room);
      return;
    }

    this.sendRoomState(room);
  }

  handleClose(connection) {
    this.connections.delete(connection);
    this.leaveRoom(connection);
  }

  leaveRoom(connection) {
    if (!connection.roomCode) {
      return;
    }

    const room = this.rooms.get(connection.roomCode);
    if (!room) {
      connection.roomCode = null;
      connection.player = null;
      return;
    }

    room.connections.delete(connection);
    room.players = room.players.filter((player) => player.id !== connection.id);

    if (connection.player) {
      this.broadcastSystem(room, `${connection.player.name} left the room.`);
    }

    connection.roomCode = null;
    connection.player = null;

    if (room.connections.size === 0) {
      this.rooms.delete(room.code);
      return;
    }

    if (room.players.length < 2) {
      this.resetToWaiting(room);
    }

    this.sendRoomState(room);
  }

  getOrCreateRoom(code) {
    let room = this.rooms.get(code);
    if (!room) {
      room = {
        code,
        connections: new Set(),
        currentTurnIndex: 0,
        drawerId: null,
        maxTurns: MAX_TURNS,
        phase: "waiting",
        players: [],
        turnNumber: 0,
        usedWords: [],
        word: null
      };
      this.rooms.set(code, room);
    }
    return room;
  }

  startGame(room) {
    room.phase = "playing";
    room.maxTurns = MAX_TURNS;
    room.turnNumber = 1;
    room.currentTurnIndex = 0;
    room.usedWords = [];
    this.assignTurn(room);
    this.broadcastSystem(room, "Game started.");
    this.sendRoomState(room);
  }

  submitGuess(connection, guessValue) {
    const room = this.rooms.get(connection.roomCode);
    const guess = cleanGuess(guessValue);

    if (!room || room.phase !== "playing" || !room.word) {
      connection.send({ type: "error", message: "There is no active word to guess." });
      return;
    }

    if (connection.id === room.drawerId) {
      connection.send({ type: "error", message: "The drawer cannot guess their own word." });
      return;
    }

    if (!guess) {
      return;
    }

    if (normalizeGuess(guess) === normalizeGuess(room.word)) {
      const drawer = room.players.find((player) => player.id === room.drawerId);
      connection.player.score += 100;
      if (drawer) {
        drawer.score += 50;
      }

      this.broadcast(room, {
        type: "correct",
        playerId: connection.id,
        playerName: connection.player.name,
        word: room.word,
        guesserPoints: 100,
        drawerPoints: drawer ? 50 : 0
      });
      this.advanceTurn(room);
      return;
    }

    this.broadcast(room, {
      type: "guess",
      playerId: connection.id,
      playerName: connection.player.name,
      text: guess
    });
  }

  endTurn(connection) {
    const room = this.rooms.get(connection.roomCode);
    if (!room || room.phase !== "playing" || !room.word) {
      connection.send({ type: "error", message: "There is no active turn to end." });
      return;
    }

    if (connection.id !== room.drawerId) {
      connection.send({ type: "error", message: "Only the drawer can end the turn." });
      return;
    }

    this.broadcastSystem(room, `Turn skipped. The word was ${room.word}.`);
    this.advanceTurn(room);
  }

  forwardDrawing(connection, message) {
    const room = this.rooms.get(connection.roomCode);
    if (!this.canDraw(connection, room)) {
      connection.send({ type: "error", message: "Only the drawer can draw right now." });
      return;
    }

    const segment = cleanSegment(message);
    if (!segment) {
      return;
    }

    this.broadcastExcept(room, connection, {
      type: "draw",
      playerId: connection.id,
      segment
    });
  }

  clearDrawing(connection) {
    const room = this.rooms.get(connection.roomCode);
    if (!this.canDraw(connection, room)) {
      connection.send({ type: "error", message: "Only the drawer can clear the canvas." });
      return;
    }

    this.broadcastExcept(room, connection, {
      type: "clear",
      playerId: connection.id
    });
  }

  canDraw(connection, room) {
    return Boolean(room && room.phase === "playing" && connection.id === room.drawerId);
  }

  advanceTurn(room) {
    room.turnNumber += 1;
    if (room.turnNumber > room.maxTurns) {
      room.phase = "finished";
      room.drawerId = null;
      room.word = null;
      this.broadcastSystem(room, "Game finished.");
      this.sendRoomState(room);
      return;
    }

    room.currentTurnIndex = (room.currentTurnIndex + 1) % room.players.length;
    this.assignTurn(room);
    this.sendRoomState(room);
  }

  assignTurn(room) {
    const drawer = room.players[room.currentTurnIndex];
    room.drawerId = drawer?.id || null;
    room.word = chooseWord(room);
    if (room.word) {
      room.usedWords.push(room.word);
    }
  }

  resetToWaiting(room) {
    room.phase = "waiting";
    room.currentTurnIndex = 0;
    room.drawerId = null;
    room.turnNumber = 0;
    room.usedWords = [];
    room.word = null;
  }

  sendRoomState(room) {
    for (const connection of room.connections) {
      connection.send({
        type: "state",
        selfId: connection.id,
        room: serializeRoom(room, connection)
      });
    }
  }

  broadcastSystem(room, text) {
    this.broadcast(room, { type: "system", text });
  }

  broadcast(room, payload) {
    for (const connection of room.connections) {
      connection.send(payload);
    }
  }

  broadcastExcept(room, excludedConnection, payload) {
    for (const connection of room.connections) {
      if (connection !== excludedConnection) {
        connection.send(payload);
      }
    }
  }
}

export class PeerConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.id = randomUUID();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.roomCode = null;
    this.player = null;

    socket.on("data", (chunk) => this.read(chunk));
    socket.on("close", () => this.emit("close"));
    socket.on("error", () => this.emit("close"));
  }

  read(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const parsed = parseFrame(this.buffer);
      if (!parsed) {
        return;
      }

      this.buffer = this.buffer.subarray(parsed.frameLength);

      if (parsed.opcode === 0x8) {
        this.socket.end();
        this.emit("close");
        return;
      }

      if (parsed.opcode === 0x9) {
        this.socket.write(encodeFrame(parsed.payload, 0xA));
        continue;
      }

      if (parsed.opcode === 0x1) {
        this.emit("message", parsed.payload.toString("utf8"));
      }
    }
  }

  send(payload) {
    if (this.socket.destroyed) {
      return;
    }
    this.socket.write(encodeFrame(Buffer.from(JSON.stringify(payload)), 0x1));
  }
}

function parseFrame(buffer) {
  const firstByte = buffer[0];
  const secondByte = buffer[1];
  const opcode = firstByte & 0x0f;
  const masked = (secondByte & 0x80) === 0x80;
  let length = secondByte & 0x7f;
  let offset = 2;

  if (length === 126) {
    if (buffer.length < offset + 2) {
      return null;
    }
    length = buffer.readUInt16BE(offset);
    offset += 2;
  } else if (length === 127) {
    if (buffer.length < offset + 8) {
      return null;
    }
    const high = buffer.readUInt32BE(offset);
    const low = buffer.readUInt32BE(offset + 4);
    length = high * 2 ** 32 + low;
    offset += 8;
  }

  const maskLength = masked ? 4 : 0;
  const frameLength = offset + maskLength + length;
  if (buffer.length < frameLength) {
    return null;
  }

  const mask = masked ? buffer.subarray(offset, offset + 4) : null;
  offset += maskLength;

  const payload = Buffer.from(buffer.subarray(offset, offset + length));
  if (mask) {
    for (let index = 0; index < payload.length; index += 1) {
      payload[index] ^= mask[index % 4];
    }
  }

  return { frameLength, opcode, payload };
}

export function encodeFrame(payload, opcode = 0x1, masked = false) {
  const length = payload.length;
  const headerLength = length < 126 ? 2 : length < 65536 ? 4 : 10;
  const maskLength = masked ? 4 : 0;
  const frame = Buffer.alloc(headerLength + maskLength + length);

  frame[0] = 0x80 | opcode;

  if (length < 126) {
    frame[1] = masked ? 0x80 | length : length;
    writePayload(frame, payload, 2, masked);
  } else if (length < 65536) {
    frame[1] = masked ? 0x80 | 126 : 126;
    frame.writeUInt16BE(length, 2);
    writePayload(frame, payload, 4, masked);
  } else {
    frame[1] = masked ? 0x80 | 127 : 127;
    frame.writeUInt32BE(0, 2);
    frame.writeUInt32BE(length, 6);
    writePayload(frame, payload, 10, masked);
  }

  return frame;
}

function writePayload(frame, payload, offset, masked) {
  if (!masked) {
    payload.copy(frame, offset);
    return;
  }

  const mask = Buffer.from([0x11, 0x22, 0x33, 0x44]);
  mask.copy(frame, offset);
  const payloadOffset = offset + 4;
  for (let index = 0; index < payload.length; index += 1) {
    frame[payloadOffset + index] = payload[index] ^ mask[index % 4];
  }
}

function serializeRoom(room, connection) {
  const isDrawer = room.drawerId === connection.id;
  return {
    code: room.code,
    drawerId: room.drawerId,
    maxTurns: room.maxTurns,
    phase: room.phase,
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      score: player.score
    })),
    role: isDrawer ? "drawer" : "guesser",
    secretWord: isDrawer ? room.word : null,
    turnNumber: room.turnNumber,
    wordLength: room.word?.length || 0
  };
}

function cleanName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ").slice(0, 18);
  return name || "Player";
}

function cleanRoomCode(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 12);
}

function cleanGuess(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 40);
}

function normalizeGuess(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function chooseWord(room) {
  if (room.players.length < 2) {
    return null;
  }
  const baseIndex = (room.turnNumber + room.code.length + room.currentTurnIndex) % WORDS.length;
  for (let offset = 0; offset < WORDS.length; offset += 1) {
    const word = WORDS[(baseIndex + offset) % WORDS.length];
    if (!room.usedWords.includes(word)) {
      return word;
    }
  }
  return WORDS[baseIndex];
}

function cleanSegment(message) {
  const from = cleanPoint(message.from);
  const to = cleanPoint(message.to);
  if (!from || !to) {
    return null;
  }

  return {
    color: cleanColor(message.color),
    from,
    size: clampNumber(message.size, 2, 24, 7),
    to
  };
}

function cleanPoint(value) {
  if (!value || typeof value !== "object") {
    return null;
  }

  const x = Number(value.x);
  const y = Number(value.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  return {
    x: clampNumber(x, 0, 1, 0),
    y: clampNumber(y, 0, 1, 0)
  };
}

function cleanColor(value) {
  const color = String(value || "");
  return /^#[0-9a-f]{6}$/i.test(color) ? color : "#151515";
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, number));
}
