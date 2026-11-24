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
  socket.emit("queueUpdate", tables);

  socket.on("queue:add", (data, callback) => {
    const table = Number(data.table);
    const title = String(data.title || "").trim();
    const singer = String(data.singer || "").trim();

    const reply = (result) => {
      if (typeof callback === "function") {
        callback(result);
      }
    };

    if (
      !Number.isInteger(table) ||
      table < 1 ||
      table > 7 ||
      !title ||
      !singer
    ) {
      return reply({
        ok: false,
        message: "กรุณาตรวจสอบข้อมูลเพลง"
      });
    }

    if (tables[table].length >= 2) {
      return reply({
        ok: false,
        message: "โต๊ะนี้เต็ม 2 เพลงแล้ว"
      });
    }

    tables[table].push({
      id: Date.now() + Math.random(),
      title: title,
      singer: singer
    });

    io.emit("queueUpdate", tables);

    reply({
      ok: true,
      message: "ส่งเพลงสำเร็จแล้ว"
    });
  });

  socket.on("removeSong", (data) => {
    const table = Number(data.table);

    if (!tables[table]) return;

    tables[table] = tables[table].filter(
      item => item.id !== data.id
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
