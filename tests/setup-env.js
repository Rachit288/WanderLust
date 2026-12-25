// Runs before every test file, before any application code is loaded.

const testUrl = process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27018/staynest_test";

// A test suite deletes data. It must never be pointed at the real database.
if (/mongodb\+srv:|mongodb\.net/i.test(testUrl)) {
    throw new Error(
        "Refusing to run tests against Atlas. Use the local test database: npm run test:db:up"
    );
}

process.env.NODE_ENV = "test";
process.env.ATLASDB_URL = testUrl;   // the app (and db.js) read this variable
process.env.SECRET = "test-session-secret";
process.env.FRONTEND_URL = "http://localhost:3000";

// Placeholders so modules that read these at import time can load. No test makes a real call.
process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_placeholder";
process.env.MAP_TOKEN = "test-map-token";
process.env.CLOUD_NAME = "test";
process.env.CLOUD_API_KEY = "test";
process.env.CLOUD_API_SECRET = "test";

// Nothing listens on port 9, so an accidental call to the ML service fails immediately
process.env.PYTHON_SERVICE_URL = "http://127.0.0.1:9";