const els = {
  connectionStatus: document.querySelector("#connectionStatus"),
  playerName: document.querySelector("#playerName"),
  roomCode: document.querySelector("#roomCode"),
  playersList: document.querySelector("#playersList"),
  promptText: document.querySelector("#promptText"),
  turnText: document.querySelector("#turnText"),
  messages: document.querySelector("#messages"),
  guessForm: document.querySelector("#guessForm"),
  guessInput: document.querySelector("#guessInput"),
  joinButton: document.querySelector("#joinButton"),
  clearButton: document.querySelector("#clearButton"),
  endTurnButton: document.querySelector("#endTurnButton"),
  canvas: document.querySelector("#drawingCanvas"),
  colorPicker: document.querySelector("#colorPicker"),
  brushSize: document.querySelector("#brushSize")
};

const state = {
  drawing: false,
  lastPoint: null,
  lastTurnKey: null,
  socket: null,
  selfId: null,
  room: null
};

const canvasContext = els.canvas.getContext("2d");
canvasContext.lineCap = "round";
canvasContext.lineJoin = "round";

setPreviewState();
clearCanvas();

els.guessForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const guess = els.guessInput.value.trim();
  if (guess) {
    send({ type: "guess", guess });
  }
  els.guessInput.value = "";
});

els.joinButton.addEventListener("click", () => {
  joinRoom();
});

els.clearButton.addEventListener("click", () => {
  clearCanvas();
  send({ type: "clear" });
});

els.endTurnButton.addEventListener("click", () => {
  send({ type: "endTurn" });
});

function setPreviewState() {
  els.connectionStatus.textContent = "Not connected";
  els.playersList.innerHTML = "";
  const waiting = document.createElement("li");
  waiting.textContent = "Join a room to begin";
  els.playersList.append(waiting);
  setGameEnabled(false);
}

function appendMessage(author, text) {
  const message = document.createElement("div");
  message.className = "message";
  message.textContent = `${author}: ${text}`;
  els.messages.append(message);
  els.messages.scrollTop = els.messages.scrollHeight;
}

function joinRoom() {
  const name = els.playerName.value.trim() || "Player";
  const roomCode = els.roomCode.value.trim() || "DUEL";

  els.playerName.value = name;
  els.roomCode.value = roomCode.toUpperCase();
  els.connectionStatus.textContent = "Connecting";
  els.joinButton.disabled = true;

  if (state.socket) {
    state.socket.close();
  }

  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${protocol}://${window.location.host}`);
  state.socket = socket;

  socket.addEventListener("open", () => {
    els.connectionStatus.textContent = "Connected";
    send({ type: "join", name, roomCode });
  });

  socket.addEventListener("message", (event) => {
    handleServerMessage(JSON.parse(event.data));
  });

  socket.addEventListener("close", () => {
    els.connectionStatus.textContent = "Disconnected";
    els.joinButton.disabled = false;
    state.socket = null;
    state.selfId = null;
    state.room = null;
    setPreviewState();
  });

  socket.addEventListener("error", () => {
    els.connectionStatus.textContent = "Connection error";
    els.joinButton.disabled = false;
  });
}

function handleServerMessage(message) {
  if (message.type === "hello") {
    state.selfId = message.playerId;
    return;
  }

  if (message.type === "state") {
    state.selfId = message.selfId;
    state.room = message.room;
    renderRoom();
    return;
  }

  if (message.type === "system") {
    appendMessage("System", message.text);
    return;
  }

  if (message.type === "guess") {
    appendMessage(message.playerName, message.text);
    return;
  }

  if (message.type === "correct") {
    appendMessage(
      "System",
      `${message.playerName} guessed ${message.word} (+${message.guesserPoints}); drawer +${message.drawerPoints}.`
    );
    return;
  }

  if (message.type === "draw") {
    drawSegment(message.segment);
    return;
  }

  if (message.type === "clear") {
    clearCanvas();
    return;
  }

  if (message.type === "error") {
    appendMessage("System", message.message);
    els.connectionStatus.textContent = "Needs attention";
    els.joinButton.disabled = false;
  }
}

function renderRoom() {
  const nextTurnKey = `${state.room.phase}:${state.room.turnNumber}:${state.room.drawerId}`;
  if (state.lastTurnKey !== nextTurnKey) {
    state.lastTurnKey = nextTurnKey;
    clearCanvas();
  }

  els.connectionStatus.textContent = `Room ${state.room.code}`;
  els.joinButton.disabled = false;
  els.playersList.innerHTML = "";

  for (const player of state.room.players) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const score = document.createElement("strong");
    name.textContent = player.id === state.selfId ? `${player.name} (you)` : player.name;
    score.textContent = `${player.score} pts`;
    item.append(name, score);
    els.playersList.append(item);
  }

  if (state.room.players.length < 2) {
    els.promptText.textContent = "Share the room code";
    els.turnText.textContent = "Waiting";
  } else if (state.room.phase === "finished") {
    els.promptText.textContent = "Game finished";
    els.turnText.textContent = "Final scores";
  } else if (state.room.role === "drawer") {
    els.promptText.textContent = `Draw: ${state.room.secretWord}`;
    els.turnText.textContent = `Turn ${state.room.turnNumber} of ${state.room.maxTurns} - your draw`;
  } else {
    els.promptText.textContent = `${state.room.wordLength} letters`;
    const drawer = state.room.players.find((player) => player.id === state.room.drawerId);
    els.turnText.textContent = `Turn ${state.room.turnNumber} of ${state.room.maxTurns} - ${drawer?.name || "Player"} draws`;
  }

  setGameEnabled(state.room.phase === "playing", state.room.role);
}

function send(payload) {
  if (!state.socket || state.socket.readyState !== WebSocket.OPEN) {
    appendMessage("System", "You are not connected yet.");
    return;
  }
  state.socket.send(JSON.stringify(payload));
}

function setGameEnabled(enabled, role = "guesser") {
  els.guessInput.disabled = !enabled || role === "drawer";
  els.clearButton.disabled = !enabled || role !== "drawer";
  els.endTurnButton.disabled = !enabled || role !== "drawer";
  els.canvas.classList.toggle("is-drawing-enabled", enabled && role === "drawer");
}

els.canvas.addEventListener("pointerdown", (event) => {
  if (!canUseCanvas()) {
    return;
  }
  els.canvas.setPointerCapture(event.pointerId);
  state.drawing = true;
  state.lastPoint = getCanvasPoint(event);
});

els.canvas.addEventListener("pointermove", (event) => {
  if (!state.drawing || !canUseCanvas()) {
    return;
  }

  const nextPoint = getCanvasPoint(event);
  const segment = {
    color: els.colorPicker.value,
    from: state.lastPoint,
    size: Number(els.brushSize.value),
    to: nextPoint
  };

  drawSegment(segment);
  send({ type: "draw", ...segment });
  state.lastPoint = nextPoint;
});

els.canvas.addEventListener("pointerup", stopDrawing);
els.canvas.addEventListener("pointercancel", stopDrawing);
els.canvas.addEventListener("pointerleave", stopDrawing);

function canUseCanvas() {
  return state.room?.phase === "playing" && state.room.role === "drawer";
}

function stopDrawing() {
  state.drawing = false;
  state.lastPoint = null;
}

function getCanvasPoint(event) {
  const rect = els.canvas.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
  };
}

function drawSegment(segment) {
  const from = scalePoint(segment.from);
  const to = scalePoint(segment.to);
  canvasContext.strokeStyle = segment.color || "#151515";
  canvasContext.lineWidth = Number(segment.size) || 7;
  canvasContext.beginPath();
  canvasContext.moveTo(from.x, from.y);
  canvasContext.lineTo(to.x, to.y);
  canvasContext.stroke();
}

function clearCanvas() {
  canvasContext.clearRect(0, 0, els.canvas.width, els.canvas.height);
}

function scalePoint(point) {
  return {
    x: point.x * els.canvas.width,
    y: point.y * els.canvas.height
  };
}
