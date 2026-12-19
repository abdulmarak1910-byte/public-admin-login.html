const express = require("express");
const http = require("http");
const crypto = require("crypto");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const hasDatabase = Boolean(process.env.DATABASE_URL);
const pool = hasDatabase ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false },
  max: 5
}) : null;

app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));

const sessionOptions = {
  name: "rueanglao.sid",
  secret: process.env.SESSION_SECRET || (process.env.NODE_ENV === "production" ? null : "dev-only-change-this-session-secret"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 12
  }
};
if (!sessionOptions.secret) {
  console.error("Missing SESSION_SECRET. Set it in Render environment variables.");
  process.exit(1);
}
if (pool) {
  sessionOptions.store = new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: true });
}
const sessionMiddleware = session(sessionOptions);
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);

const memorySongs = [];
async function initDatabase() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS song_queue (
      id TEXT PRIMARY KEY,
      table_no INTEGER NOT NULL CHECK (table_no BETWEEN 1 AND 7),
      song_title VARCHAR(150) NOT NULL,
      singer VARCHAR(80) NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'waiting'
        CHECK (status IN ('waiting','playing')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS song_queue_table_created_idx ON song_queue(table_no, created_at)");
}
function csrfToken(req) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString("hex");
  return req.session.csrfToken;
}
function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin === true) return next();
  return res.status(401).json({ error: "กรุณาเข้าสู่ระบบผู้ดูแลก่อน" });
}
function requireCsrf(req, res, next) {
  const token = req.get("x-csrf-token");
  if (!token || token !== req.session.csrfToken) {
    return res.status(403).json({ error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" });
  }
  next();
}
async function getSongs() {
  if (pool) {
    const result = await pool.query("SELECT id, table_no, song_title, singer, status, created_at FROM song_queue ORDER BY created_at ASC");
    return result.rows;
  }
  return memorySongs.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}
async function broadcastQueue() {
  const songs = await getSongs();
  const grouped = {};
  for (let n = 1; n <= 7; n++) grouped[n] = songs.filter(song => Number(song.table_no) === n);
  io.emit("queueUpdate", grouped);
  io.emit("queue:updated", { songs });
}
app.use(express.static("public"));

app.get("/api/health", (req, res) => {
  res.json({ ok: true, database: Boolean(pool), storage: pool ? "postgres" : "memory" });
});
app.post("/api/login", (req, res, next) => {
  try {
    const username = String(req.body.username || "");
    const password = String(req.body.password || "");
    const expectedUser = process.env.ADMIN_USERNAME || "";
    const expectedPass = process.env.ADMIN_PASSWORD || "";
    if (!expectedUser || !expectedPass) {
      return res.status(503).json({ success: false, message: "ยังไม่ได้ตั้งค่า ADMIN_USERNAME และ ADMIN_PASSWORD ใน Render" });
    }
    const userOk = username.length === expectedUser.length &&
      crypto.timingSafeEqual(Buffer.from(username), Buffer.from(expectedUser));
    const passOk = password.length === expectedPass.length &&
      crypto.timingSafeEqual(Buffer.from(password), Buffer.from(expectedPass));
    if (!userOk || !passOk) {
      return res.status(401).json({ success: false, message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
    }
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.isAdmin = true;
      req.session.csrfToken = crypto.randomBytes(24).toString("hex");
      req.session.save(error => {
        if (error) return next(error);
        res.json({ success: true, csrfToken: req.session.csrfToken });
      });
    });
  } catch (error) { next(error); }
});
app.get("/api/session", (req, res) => {
  res.json({ authenticated: req.session?.isAdmin === true, csrfToken: req.session?.isAdmin ? csrfToken(req) : null });
});
app.post("/api/logout", requireAdmin, requireCsrf, (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie("rueanglao.sid");
    res.json({ success: true });
  });
});
app.get("/api/admin/songs", requireAdmin, async (req, res, next) => {
  try { res.json({ songs: await getSongs() }); } catch (error) { next(error); }
});
app.patch("/api/admin/songs/:id", requireAdmin, requireCsrf, async (req, res, next) => {
  try {
    const hasStatus = Object.prototype.hasOwnProperty.call(req.body, "status");
    const hasTitle = Object.prototype.hasOwnProperty.call(req.body, "song_title");
    const hasSinger = Object.prototype.hasOwnProperty.call(req.body, "singer");
    const status = req.body.status;
    const title = hasTitle ? String(req.body.song_title || "").trim().slice(0, 150) : null;
    const singer = hasSinger ? String(req.body.singer || "").trim().slice(0, 80) : null;
    if (!hasStatus && !hasTitle && !hasSinger) return res.status(400).json({ error: "ไม่มีข้อมูลสำหรับแก้ไข" });
    if (hasStatus && !["waiting", "playing"].includes(status)) return res.status(400).json({ error: "สถานะเพลงไม่ถูกต้อง" });
    if ((hasTitle && !title) || (hasSinger && !singer)) return res.status(400).json({ error: "ชื่อเพลงและชื่อนักร้องห้ามเว้นว่าง" });
    if (pool) {
      const result = await pool.query(
        "UPDATE song_queue SET status=COALESCE($1,status), song_title=COALESCE($2,song_title), singer=COALESCE($3,singer) WHERE id=$4",
        [hasStatus ? status : null, title, singer, req.params.id]
      );
      if (result.rowCount === 0) return res.status(404).json({ error: "ไม่พบเพลงนี้" });
    } else {
      const song = memorySongs.find(item => item.id === req.params.id);
      if (!song) return res.status(404).json({ error: "ไม่พบเพลงนี้" });
      if (hasStatus) song.status = status;
      if (hasTitle) song.song_title = title;
      if (hasSinger) song.singer = singer;
    }
    await broadcastQueue();
    res.json({ songs: await getSongs() });
  } catch (error) { next(error); }
});
app.delete("/api/admin/songs/:id", requireAdmin, requireCsrf, async (req, res, next) => {
  try {
    if (pool) {
      const result = await pool.query("DELETE FROM song_queue WHERE id=$1", [req.params.id]);
      if (result.rowCount === 0) return res.status(404).json({ error: "ไม่พบเพลงนี้" });
    }
    else {
      const index = memorySongs.findIndex(item => item.id === req.params.id);
      if (index < 0) return res.status(404).json({ error: "ไม่พบเพลงนี้" });
      memorySongs.splice(index, 1);
    }
    await broadcastQueue();
    res.json({ songs: await getSongs() });
  } catch (error) { next(error); }
});
app.delete("/api/admin/songs", requireAdmin, requireCsrf, async (req, res, next) => {
  try {
    if (pool) await pool.query("DELETE FROM song_queue");
    else memorySongs.splice(0, memorySongs.length);
    await broadcastQueue();
    res.json({ songs: await getSongs() });
  } catch (error) { next(error); }
});

io.on("connection", socket => {
  socket.data.isAdmin = socket.request.session?.isAdmin === true;
  getSongs().then(songs => {
    const grouped = {};
    for (let n = 1; n <= 7; n++) grouped[n] = songs.filter(song => Number(song.table_no) === n);
    socket.emit("queueUpdate", grouped);
    if (socket.data.isAdmin) socket.emit("queue:updated", { songs });
  }).catch(error => console.error("Queue load error:", error));

  socket.on("queue:add", async (data = {}, callback) => {
    const reply = value => { if (typeof callback === "function") callback(value); };
    try {
      const table = Number(data.table);
      const songs = Array.isArray(data.songs)
        ? data.songs.map(song => ({
            title: String(song?.title || "").trim().slice(0, 150),
            singer: String(song?.singer || "").trim().slice(0, 80)
          }))
        : [{ title: String(data.title || "").trim().slice(0, 150), singer: String(data.singer || "").trim().slice(0, 80) }];
      if (!Number.isInteger(table) || table < 1 || table > 7 ||
          songs.length < 1 || songs.length > 2 ||
          songs.some(song => !song.title || !song.singer)) {
        return reply({ ok: false, message: "กรุณาตรวจสอบโต๊ะ ชื่อเพลง และชื่อนักร้องให้ครบ" });
      }
      if (pool) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock($1)", [table]);
          const count = await client.query("SELECT COUNT(*)::int AS total FROM song_queue WHERE table_no=$1", [table]);
          if (count.rows[0].total + songs.length > 2) {
            await client.query("ROLLBACK");
            return reply({ ok: false, message: "โต๊ะนี้มีเพลงครบ 2 เพลงแล้ว หรือมีที่ว่างไม่พอ กรุณารอรอบถัดไป" });
          }
          for (const song of songs) {
            await client.query(
              "INSERT INTO song_queue(id,table_no,song_title,singer,status) VALUES($1,$2,$3,$4,'waiting')",
              [crypto.randomUUID(), table, song.title, song.singer]
            );
          }
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally { client.release(); }
      } else {
        if (memorySongs.filter(song => song.table_no === table).length + songs.length > 2) {
          return reply({ ok: false, message: "โต๊ะนี้มีเพลงครบ 2 เพลงแล้ว หรือมีที่ว่างไม่พอ กรุณารอรอบถัดไป" });
        }
        for (const song of songs) {
          memorySongs.push({ id: crypto.randomUUID(), table_no: table, song_title: song.title, singer: song.singer, status: "waiting", created_at: new Date().toISOString() });
        }
      }
      await broadcastQueue();
      reply({ ok: true, message: "ส่งเพลงสำเร็จแล้ว" });
    } catch (error) {
      console.error("Add song error:", error);
      reply({ ok: false, message: "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง" });
    }
  });

  socket.on("removeSong", async data => {
    if (!socket.data.isAdmin) return;
    const id = String(data?.id || "");
    try {
      if (pool) await pool.query("DELETE FROM song_queue WHERE id=$1", [id]);
      else {
        const index = memorySongs.findIndex(song => song.id === id);
        if (index >= 0) memorySongs.splice(index, 1);
      }
      await broadcastQueue();
    } catch (error) { console.error("Remove song error:", error); }
  });
  socket.on("clearQueue", async () => {
    if (!socket.data.isAdmin) return;
    try {
      if (pool) await pool.query("DELETE FROM song_queue");
      else memorySongs.splice(0, memorySongs.length);
      await broadcastQueue();
    } catch (error) { console.error("Clear queue error:", error); }
  });
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" });
});

initDatabase().then(() => {
  server.listen(PORT, () => console.log("Rueanglao Song Queue running on port " + PORT));
}).catch(error => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
