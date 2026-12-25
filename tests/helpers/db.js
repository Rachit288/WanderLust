const mongoose = require("mongoose");

// Connect to the test database and make sure every model's indexes (e.g. unique) exist
async function connect() {
    await mongoose.connect(process.env.ATLASDB_URL);
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

// Empty every collection but keep the indexes. Call this before each test.
async function clear() {
    const { collections } = mongoose.connection;
    await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
}

async function disconnect() {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
}

module.exports = { connect, clear, disconnect };