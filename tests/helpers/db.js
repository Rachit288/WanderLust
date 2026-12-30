const mongoose = require("mongoose");

// Connect to the test database and make sure every model's indexes (e.g. unique) exist
async function connect() {
    await mongoose.connect(process.env.ATLASDB_URL);
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

// clear()                      empties every collection
// clear(["Listing", "Notification"])  empties only those models' collections (faster, keeps users)
async function clear(modelNames) {
    if (modelNames) {
        await Promise.all(modelNames.map((name) => mongoose.models[name].deleteMany({})));
        return;
    }
    const { collections } = mongoose.connection;
    await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
}

async function disconnect() {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
}

module.exports = { connect, clear, disconnect };