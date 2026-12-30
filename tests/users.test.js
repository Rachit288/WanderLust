const request = require("supertest");
const { connect, clear, disconnect } = require("./helpers/db");
const { buildApp } = require("./helpers/app");

let app;

beforeAll(async () => {
    await connect();
    ({ app } = buildApp());
});
beforeEach(() => clear());
afterAll(disconnect);

const alice = { username: "alice", email: "alice@example.com", password: "S3cret-pass!" };

// Create a user and return an agent that keeps the session cookie, like a browser would
async function loggedInAgent(user = alice) {
    const agent = request.agent(app);
    await agent.post("/api/v1/users/signup").send(user).expect(201);
    return agent;
}

describe("POST /api/v1/users/signup", () => {
    it("creates the user and logs them in", async () => {
        const res = await request(app).post("/api/v1/users/signup").send(alice);

        expect(res.status).toBe(201);
        expect(res.body.user.username).toBe("alice");
        expect(res.headers["set-cookie"]).toBeDefined();
    });

    it("never returns the password hash or salt", async () => {
        const res = await request(app).post("/api/v1/users/signup").send(alice);

        const body = JSON.stringify(res.body);
        expect(body).not.toMatch(/hash|salt/i);
    });

    it("rejects a duplicate username with 400", async () => {
        await request(app).post("/api/v1/users/signup").send(alice).expect(201);

        const res = await request(app)
            .post("/api/v1/users/signup")
            .send({ ...alice, email: "other@example.com" });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/already registered/i);
    });

    it("rejects a missing password with 400", async () => {
        const res = await request(app)
            .post("/api/v1/users/signup")
            .send({ username: "bob", email: "bob@example.com" });

        expect(res.status).toBe(400);
    });
});

describe("POST /api/v1/users/login", () => {
    beforeEach(async () => {
        await request(app).post("/api/v1/users/signup").send(alice).expect(201);
    });

    it("accepts the right password", async () => {
        const res = await request(app)
            .post("/api/v1/users/login")
            .send({ username: alice.username, password: alice.password });

        expect(res.status).toBe(200);
        expect(res.body.user.username).toBe("alice");
    });

    it("rejects a wrong password with 401", async () => {
        const res = await request(app)
            .post("/api/v1/users/login")
            .send({ username: alice.username, password: "not-the-password" });

        expect(res.status).toBe(401);
    });

    it("rejects an unknown user with 401", async () => {
        const res = await request(app)
            .post("/api/v1/users/login")
            .send({ username: "nobody", password: alice.password });

        expect(res.status).toBe(401);
    });
});

describe("sessions", () => {
    it("GET /me reports no user when logged out", async () => {
        const res = await request(app).get("/api/v1/users/me");

        expect(res.status).toBe(200);
        expect(res.body.user).toBeNull();
    });

    it("GET /me returns the user while the session cookie is present", async () => {
        const agent = await loggedInAgent();

        const res = await agent.get("/api/v1/users/me");

        expect(res.status).toBe(200);
        expect(res.body.user.username).toBe("alice");
    });

    it("GET /me never exposes the password hash or salt", async () => {
        const agent = await loggedInAgent();

        const res = await agent.get("/api/v1/users/me");

        expect(JSON.stringify(res.body)).not.toMatch(/hash|salt/i);
    });

    it("protected routes answer 401 without a session", async () => {
        for (const path of ["bookings", "listings", "watchlist", "recommendations"]) {
            const res = await request(app).get(`/api/v1/users/${path}`);
            expect([path, res.status]).toEqual([path, 401]);
        }
    });

    it("GET /logout ends the session", async () => {
        const agent = await loggedInAgent();

        await agent.get("/api/v1/users/logout").expect(200);
        const res = await agent.get("/api/v1/users/me");

        expect(res.body.user).toBeNull();
    });
});

describe("unknown routes", () => {
    it("answer 404", async () => {
        const res = await request(app).get("/api/v1/does-not-exist");

        expect(res.status).toBe(404);
    });
});