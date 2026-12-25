// Process entry point: everything with side effects lives here (database, sockets, cron, port).
// app.js only builds the Express app, so tests can import it without any of this happening.
if (process.env.NODE_ENV !== "production") {
    require("dotenv").config();
}

const http = require("http");
const mongoose = require("mongoose");
const MongoStore = require("connect-mongo");
const { createApp } = require("./app");
const socket = require("./socket");
const { initDB } = require("./db");
const reminderJob = require("./jobs/reminders");

const PORT = 8080;

async function start() {
    const dbUrl = process.env.ATLASDB_URL;

    await mongoose.connect(dbUrl);
    console.log("connected to DB");

    await initDB();
    console.log("✅ DB ready");

    const store = MongoStore.create({
        mongoUrl: dbUrl,
        crypto: {
            secret: process.env.SECRET
        },
        touchAfter: 24 * 3600
    });
    store.on("error", (err) => {
        console.error("ERROR in MONGO SESSION STORE", err);
    });

    const app = createApp({ sessionStore: store });
    const server = http.createServer(app);

    const io = socket.init(server);
    app.set("io", io);
    global.io = io; // other modules may still read the global

    reminderJob.startReminders(io);

    server.listen(PORT, "0.0.0.0", () => {
        console.log(`server is listening to port ${PORT}`);
    });

    // Docker sends SIGTERM on `docker compose down`. Without a handler, Node as PID 1 ignores it
    // and Docker waits 10 seconds before killing the container.
    for (const signal of ["SIGINT", "SIGTERM"]) {
        process.on(signal, () => {
            console.log(`${signal} received, shutting down`);
            io.close(() => process.exit(0)); // also closes the HTTP server
            setTimeout(() => process.exit(1), 5000).unref();
        });
    }
}

start().catch((err) => {
    console.error("Failed to start:", err);
    process.exit(1);
});