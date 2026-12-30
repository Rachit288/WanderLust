const request = require("supertest");
const mongoose = require("mongoose");

// External services are replaced before the app loads. Nothing in this file touches the network.
jest.mock("axios", () => ({
    get: jest.fn(),
    post: jest.fn(),
    create: jest.fn(() => ({ get: jest.fn(), post: jest.fn() }))
}));
jest.mock("../utils/aiService", () => ({
    getRecommendations: jest.fn().mockResolvedValue([]),
    getPersonalizedRecommendations: jest.fn().mockResolvedValue([])
}));
jest.mock("../cloudConfig", () => ({
    // Stand-in for the Cloudinary storage engine: pretends every upload succeeded
    storage: {
        _handleFile(req, file, cb) {
            file.stream.on("end", () =>
                cb(null, {
                    path: `https://res.cloudinary.com/test/${file.originalname}`,
                    filename: `test/${file.originalname}`
                })
            );
            file.stream.resume();
        },
        _removeFile(req, file, cb) {
            cb(null);
        }
    },
    cloudinary: { uploader: { destroy: jest.fn() } }
}));

const axios = require("axios");
const { connect, clear, disconnect } = require("./helpers/db");
const { buildApp } = require("./helpers/app");
const { signUp, seedListing } = require("./helpers/factories");
const Listing = require("../models/listing");
const User = require("../models/user");
const Notification = require("../models/notification");

let app, emit, owner, stranger;

beforeAll(async () => {
    await connect();
    await clear();
    ({ app, emit } = buildApp());
    owner = await signUp(app, "olivia");
    stranger = await signUp(app, "sam");
});

beforeEach(async () => {
    await clear(["Listing", "Notification"]);
    await User.updateMany({}, { $set: { watchlist: [] } });
    // MapTiler geocoding answers with a fixed point
    axios.get.mockResolvedValue({
        data: { features: [{ geometry: { type: "Point", coordinates: [72.58, 23.02] } }] }
    });
});

afterAll(disconnect);

const newListing = {
    title: "Test stay",
    description: "A quiet place",
    price: 120,
    location: "Ahmedabad",
    country: "India",
    category: "Urban Lofts",
    maxGuests: 2,
    amenities: ["Wifi", "Kitchen"]
};

describe("GET /api/v1/listings", () => {
    it("returns a page of listings, newest first, with paging metadata", async () => {
        for (const title of ["A", "B", "C"]) {
            await seedListing(owner.id, { title });
        }

        const page1 = await request(app).get("/api/v1/listings?limit=2&page=1");
        expect(page1.status).toBe(200);
        expect(page1.body.listings.map((l) => l.title)).toEqual(["C", "B"]);
        expect(page1.body.meta).toEqual({ total: 3, page: 1, pages: 2, hasMore: true });

        const page2 = await request(app).get("/api/v1/listings?limit=2&page=2");
        expect(page2.body.listings.map((l) => l.title)).toEqual(["A"]);
        expect(page2.body.meta.hasMore).toBe(false);
    });

    it("filters by category", async () => {
        await seedListing(owner.id, { title: "Loft", category: "Urban Lofts" });
        await seedListing(owner.id, { title: "Island", category: "Private Islands" });

        const res = await request(app).get("/api/v1/listings").query({ category: "Private Islands" });

        expect(res.body.listings.map((l) => l.title)).toEqual(["Island"]);
        expect(res.body.meta.total).toBe(1);
    });
});

describe("GET /api/v1/listings/collections", () => {
    it("counts listings per category", async () => {
        await seedListing(owner.id, { category: "Urban Lofts" });
        await seedListing(owner.id, { category: "Urban Lofts" });
        await seedListing(owner.id, { category: "Private Islands" });

        const res = await request(app).get("/api/v1/listings/collections");

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ "Urban Lofts": 2, "Private Islands": 1 });
    });
});

describe("GET /api/v1/listings/:id", () => {
    it("returns the listing with its owner and an empty recommendations list", async () => {
        const listing = await seedListing(owner.id);

        const res = await request(app).get(`/api/v1/listings/${listing._id}`);

        expect(res.status).toBe(200);
        expect(res.body.listing.title).toBe("Seeded listing");
        expect(res.body.listing.owner.username).toBe("olivia");
        expect(res.body.recommendations).toEqual([]);
        expect(JSON.stringify(res.body)).not.toMatch(/"hash"|"salt"/);
    });

    it("answers 404 for an id that does not exist", async () => {
        const res = await request(app).get(`/api/v1/listings/${new mongoose.Types.ObjectId()}`);

        expect(res.status).toBe(404);
        expect(res.body.message).toBe("Listing not found");
    });

    it("answers 400, not 500, for a malformed id", async () => {
        const res = await request(app).get("/api/v1/listings/not-an-id");

        expect(res.status).toBe(400);
    });
});

describe("POST /api/v1/listings", () => {
    it("requires a login", async () => {
        const res = await request(app).post("/api/v1/listings").send({ listing: newListing });

        expect(res.status).toBe(401);
        expect(await Listing.countDocuments()).toBe(0);
    });

    it("creates a listing owned by the logged-in user, geocoded and ready for AI search", async () => {
        const res = await owner.agent.post("/api/v1/listings").send({ listing: newListing });

        expect(res.status).toBe(201);
        expect(res.body.owner).toBe(owner.id);
        expect(res.body.geometry.coordinates).toEqual([72.58, 23.02]);
        expect(res.body.text_for_ai).toContain("Title: Test stay");
        expect(await Listing.countDocuments()).toBe(1);
        expect(axios.get).toHaveBeenCalledTimes(1);
        expect(axios.get.mock.calls[0][0]).toContain("Ahmedabad");
    });
});

describe("PUT /api/v1/listings/:id", () => {
    it("lets the owner change the editable fields and refreshes text_for_ai", async () => {
        const listing = await seedListing(owner.id);

        const res = await owner.agent
            .put(`/api/v1/listings/${listing._id}`)
            .send({ listing: { title: "Renamed", price: 120 } });

        expect(res.status).toBe(200);
        const saved = await Listing.findById(listing._id);
        expect(saved.title).toBe("Renamed");
        expect(saved.price).toBe(120);
        expect(saved.text_for_ai).toContain("Title: Renamed");
    });

    it("never lets the request body overwrite image, gallery, owner or ratings", async () => {
        // Regression test: an edit that arrived as JSON used to turn the cover image into {}
        const listing = await seedListing(owner.id);

        const res = await owner.agent.put(`/api/v1/listings/${listing._id}`).send({
            listing: {
                title: "Edited",
                image: {},
                gallery: [{}],
                owner: stranger.id,
                averageRating: 5,
                reviews: []
            }
        });

        expect(res.status).toBe(200);
        const saved = await Listing.findById(listing._id);
        expect(saved.title).toBe("Edited");
        expect(saved.image.url).toBe("https://res.cloudinary.com/test/original.jpg");
        expect(saved.gallery).toHaveLength(1);
        expect(saved.gallery[0].url).toBe("https://res.cloudinary.com/test/gallery-1.jpg");
        expect(saved.owner.toString()).toBe(owner.id);
        expect(saved.averageRating).toBe(0);
    });

    it("stores uploaded photos: replaces the cover and appends to the gallery", async () => {
        const listing = await seedListing(owner.id);

        const res = await owner.agent
            .put(`/api/v1/listings/${listing._id}`)
            .field("listing[title]", "With photos")
            .attach("listing[image]", Buffer.from("fake-cover"), "cover.jpg")
            .attach("listing[gallery]", Buffer.from("one"), "g1.jpg")
            .attach("listing[gallery]", Buffer.from("two"), "g2.jpg");

        expect(res.status).toBe(200);
        const saved = await Listing.findById(listing._id);
        expect(saved.title).toBe("With photos");
        expect(saved.image.url).toBe("https://res.cloudinary.com/test/cover.jpg");
        expect(saved.gallery).toHaveLength(3); // 1 existing + 2 new
        expect(saved.gallery.every((photo) => photo.url)).toBe(true); // no entry without a url
    });

    it("notifies watchers when the price drops by 10% or more", async () => {
        const listing = await seedListing(owner.id, { price: 1000 });
        await User.findByIdAndUpdate(stranger.id, { $addToSet: { watchlist: listing._id } });

        await owner.agent.put(`/api/v1/listings/${listing._id}`).send({ listing: { price: 800 } }).expect(200);

        const notifications = await Notification.find({ recipient: stranger.id });
        expect(notifications).toHaveLength(1);
        expect(notifications[0].type).toBe("PRICE_DROP");
        expect(emit).toHaveBeenCalledWith("new_notification", expect.anything());
    });

    it("stays quiet when the price drops by less than 10%", async () => {
        const listing = await seedListing(owner.id, { price: 1000 });
        await User.findByIdAndUpdate(stranger.id, { $addToSet: { watchlist: listing._id } });

        await owner.agent.put(`/api/v1/listings/${listing._id}`).send({ listing: { price: 950 } }).expect(200);

        expect(await Notification.countDocuments()).toBe(0);
        expect(emit).not.toHaveBeenCalled();
    });

    it("refuses anyone who is not the owner with 403", async () => {
        const listing = await seedListing(owner.id);

        const res = await stranger.agent
            .put(`/api/v1/listings/${listing._id}`)
            .send({ listing: { title: "Stolen" } });

        expect(res.status).toBe(403);
        expect((await Listing.findById(listing._id)).title).toBe("Seeded listing");
    });

    it("requires a login", async () => {
        const listing = await seedListing(owner.id);

        const res = await request(app).put(`/api/v1/listings/${listing._id}`).send({ listing: { title: "x" } });

        expect(res.status).toBe(401);
    });

    it("answers 404 for an id that does not exist", async () => {
        const res = await owner.agent
            .put(`/api/v1/listings/${new mongoose.Types.ObjectId()}`)
            .send({ listing: { title: "x" } });

        expect(res.status).toBe(404);
    });

    it("answers 400 for a malformed id instead of crashing", async () => {
        const res = await owner.agent.put("/api/v1/listings/not-an-id").send({ listing: { title: "x" } });

        expect(res.status).toBe(400);
    });
});

describe("DELETE /api/v1/listings/:id", () => {
    it("lets the owner delete the listing", async () => {
        const listing = await seedListing(owner.id);

        const res = await owner.agent.delete(`/api/v1/listings/${listing._id}`);

        expect(res.status).toBe(200);
        expect(await Listing.countDocuments()).toBe(0);
    });

    it("refuses anyone who is not the owner with 403", async () => {
        const listing = await seedListing(owner.id);

        const res = await stranger.agent.delete(`/api/v1/listings/${listing._id}`);

        expect(res.status).toBe(403);
        expect(await Listing.countDocuments()).toBe(1);
    });

    it("requires a login", async () => {
        const listing = await seedListing(owner.id);

        const res = await request(app).delete(`/api/v1/listings/${listing._id}`);

        expect(res.status).toBe(401);
        expect(await Listing.countDocuments()).toBe(1);
    });

    it("answers 400 for a malformed id instead of crashing", async () => {
        const res = await owner.agent.delete("/api/v1/listings/not-an-id");

        expect(res.status).toBe(400);
    });
});