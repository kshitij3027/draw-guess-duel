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
  endTurnButton: document.querySelector("#endTurnButton")
};

const state = {
  socket: null,
  selfId: null,
  room: null
};

setPreviewState();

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
  appendMessage("System", "Drawing tools come in a later slice.");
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

  if (message.type === "error") {
    appendMessage("System", message.message);
    els.connectionStatus.textContent = "Needs attention";
    els.joinButton.disabled = false;
  }
}

function renderRoom() {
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
}
