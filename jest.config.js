module.exports = {
    testEnvironment: "node",
    testMatch: ["<rootDir>/tests/**/*.test.js"],
    // Runs before each test file loads any app code (the app reads some env vars at import time)
    setupFiles: ["<rootDir>/tests/setup-env.js"],
    // All test files share one MongoDB database, so they must not run in parallel
    maxWorkers: 1,
    testTimeout: 15000,
    clearMocks: true
};