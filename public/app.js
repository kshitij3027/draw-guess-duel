const els = {
  connectionStatus: document.querySelector("#connectionStatus"),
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

setPreviewState();

els.guessForm.addEventListener("submit", (event) => {
  event.preventDefault();
  appendMessage("System", "Multiplayer guessing comes in the next slice.");
  els.guessInput.value = "";
});

els.joinButton.addEventListener("click", () => {
  appendMessage("System", "Server connection comes in the next slice.");
});

els.clearButton.addEventListener("click", () => {
  appendMessage("System", "Drawing tools come in a later slice.");
});

els.endTurnButton.addEventListener("click", () => {
  appendMessage("System", "Turn controls come in a later slice.");
});

function setPreviewState() {
  els.connectionStatus.textContent = "Offline preview";
  els.playersList.innerHTML = "";
  const waiting = document.createElement("li");
  waiting.textContent = "Waiting for multiplayer";
  els.playersList.append(waiting);
}

function appendMessage(author, text) {
  const message = document.createElement("div");
  message.className = "message";
  message.textContent = `${author}: ${text}`;
  els.messages.append(message);
  els.messages.scrollTop = els.messages.scrollHeight;
}
