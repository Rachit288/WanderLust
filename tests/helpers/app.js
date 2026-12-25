const { createApp } = require("../../app");

// An app wired for tests: in-memory sessions and a fake Socket.IO that records what is emitted
function buildApp() {
    const app = createApp();
    const emit = jest.fn();
    app.set("io", { to: jest.fn(() => ({ emit })) });
    return { app, emit };
}

module.exports = { buildApp };