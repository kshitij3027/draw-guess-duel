import { createHash, randomBytes } from "node:crypto";
import { Socket } from "node:net";
import { EventEmitter, once } from "node:events";
import { encodeFrame } from "../src/realtime.js";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export class TestWebSocket extends EventEmitter {
  constructor(port) {
    super();
    this.port = port;
    this.socket = new Socket();
    this.buffer = Buffer.alloc(0);
    this.handshook = false;
    this.messages = [];
  }

  async connect() {
    const key = randomBytes(16).toString("base64");
    this.expectedAccept = createHash("sha1").update(`${key}${WS_GUID}`).digest("base64");
    this.socket.on("data", (chunk) => this.read(chunk));
    this.socket.on("close", () => this.emit("close"));
    this.socket.connect(this.port, "127.0.0.1");
    await once(this.socket, "connect");
    this.socket.write(
      [
        "GET / HTTP/1.1",
        "Host: 127.0.0.1",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${key}`,
        "Sec-WebSocket-Version: 13",
        "\r\n"
      ].join("\r\n")
    );
    await once(this, "open");
  }

  send(payload) {
    this.socket.write(encodeFrame(Buffer.from(JSON.stringify(payload)), 0x1, true));
  }

  close() {
    this.socket.destroy();
  }

  read(chunk) {
    if (!this.handshook) {
      const incoming = this.buffer.length > 0 ? Buffer.concat([this.buffer, chunk]) : chunk;
      const text = incoming.toString("utf8");
      const headerEnd = text.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        this.buffer = incoming;
        return;
      }
      if (!text.includes("101 Switching Protocols") || !text.includes(this.expectedAccept)) {
        this.emit("error", new Error("Invalid websocket handshake"));
        return;
      }
      this.handshook = true;
      this.buffer = Buffer.alloc(0);
      this.emit("open");
      const rest = incoming.subarray(headerEnd + 4);
      if (rest.length > 0) {
        this.read(rest);
      }
      return;
    }

    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const parsed = parseServerFrame(this.buffer);
      if (!parsed) {
        return;
      }
      this.buffer = this.buffer.subarray(parsed.frameLength);
      this.messages.push(JSON.parse(parsed.payload.toString("utf8")));
      this.emit("message");
    }
  }
}

export async function nextMessage(client, type) {
  while (true) {
    const index = client.messages.findIndex((message) => !type || message.type === type);
    if (index !== -1) {
      const [message] = client.messages.splice(index, 1);
      return message;
    }
    await once(client, "message");
  }
}

function parseServerFrame(buffer) {
  const opcode = buffer[0] & 0x0f;
  if (opcode !== 0x1) {
    return null;
  }

  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) {
      return null;
    }
    length = buffer.readUInt16BE(offset);
    offset += 2;
  } else if (length === 127) {
    if (buffer.length < 10) {
      return null;
    }
    length = buffer.readUInt32BE(offset + 4);
    offset += 8;
  }

  const frameLength = offset + length;
  if (buffer.length < frameLength) {
    return null;
  }

  return {
    frameLength,
    payload: buffer.subarray(offset, offset + length)
  };
}
