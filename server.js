const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

let tables = {};

for (let i = 1; i <= 7; i++) {
  tables[i] = [];
}

io.on("connection", (socket) => {
  console.log("มีผู้ใช้งานเชื่อมต่อ");

  socket.emit("queueUpdate", tables);

  socket.on("addSong", (data) => {
    const table = Number(data.table);
    const song = String(data.song || "").trim();

    if (
      !Number.isInteger(table) ||
      table < 1 ||
      table > 7 ||
      !song
    ) return;

    if (tables[table].length >= 2) {
      socket.emit("queueError", "โต๊ะนี้เต็ม 2 เพลงแล้ว");
      return;
    }

    tables[table].push({
      id: Date.now() + Math.random(),
      song: song
    });

    io.emit("queueUpdate", tables);
  });

  socket.on("removeSong", (data) => {
    const table = Number(data.table);
    const id = data.id;

    if (!tables[table]) return;

    tables[table] = tables[table].filter(
      item => item.id !== id
    );

    io.emit("queueUpdate", tables);
  });

  socket.on("clearQueue", () => {
    for (let i = 1; i <= 7; i++) {
      tables[i] = [];
    }

    io.emit("queueUpdate", tables);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("Song Queue Server running on port " + PORT);
});
