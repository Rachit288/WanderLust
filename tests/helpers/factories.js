const request = require("supertest");
const Listing = require("../../models/listing");

// Sign a user up through the real endpoint. The returned agent keeps the session cookie,
// so every request made with it is "logged in as this user".
async function signUp(app, username) {
    const agent = request.agent(app);
    const res = await agent
        .post("/api/v1/users/signup")
        .send({ username, email: `${username}@example.com`, password: "S3cret-pass!" })
        .expect(201);
    return { agent, id: res.body.user._id, username };
}

// Insert a listing straight into the database (no HTTP, no Cloudinary, no MapTiler)
function seedListing(ownerId, overrides = {}) {
    return Listing.create({
        title: "Seeded listing",
        description: "A seeded listing",
        price: 100,
        location: "Ahmedabad",
        country: "India",
        category: "Urban Lofts",
        maxGuests: 2,
        amenities: ["Wifi"],
        geometry: { type: "Point", coordinates: [72.58, 23.02] },
        image: { url: "https://res.cloudinary.com/test/original.jpg", filename: "test/original" },
        gallery: [{ url: "https://res.cloudinary.com/test/gallery-1.jpg", filename: "test/gallery-1" }],
        owner: ownerId,
        ...overrides
    });
}

module.exports = { signUp, seedListing };