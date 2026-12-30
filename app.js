const express = require("express");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const session = require("express-session");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const cors = require("cors");
const ExpressError = require("./utils/ExpressError.js");
const User = require("./models/user.js");

const apiChatRouter = require("./routes/api/chat.js");
const apiReviewRouter = require("./routes/api/review.js");
const apiUserRouter = require("./routes/api/user.js");
const apiListingRouter = require("./routes/api/listing.js");
const apiBookingRouter = require("./routes/api/booking.js");
const apiNotificationRouter = require("./routes/api/notification.js");
const apiAiRouter = require("./routes/api/ai.js");

/**
 * Builds the Express app and nothing else: no database connection, no open port, no sockets,
 * no cron jobs. Those live in server.js, which is what lets tests import this file safely.
 *
 *   sessionStore  a session store (connect-mongo in production). Defaults to the in-memory
 *                 store, which is fine for tests.
 *
 * Controllers reach Socket.IO through req.io. server.js attaches the real instance with
 * app.set("io", io), and tests attach a fake.
 */
function createApp({ sessionStore } = {}) {
    const app = express();
    app.set("trust proxy", 1);

    app.use((req, res, next) => {
        req.io = app.get("io");
        next();
    });

    const corsOptions = {
        origin: [process.env.FRONTEND_URL, "http://localhost:3000"], // Allow your Next.js app
        credentials: true, // Allow cookies (Session/Auth) to pass through
        optionSuccessStatus: 200
    };
    app.use(cors(corsOptions));

    // Stripe needs the raw body to verify the signature, so this route comes before express.json()
    app.post(
        "/api/v1/webhook",
        express.raw({ type: "application/json" }),
        (req, res, next) => {
            req.rawBody = req.body; // Assign raw buffer to req.rawBody
            next();
        },
        require("./controllers/api/webhook").handleWebhook
    );

    app.set("view engine", "ejs");
    app.set("views", path.join(__dirname, "views"));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(methodOverride("_method"));
    app.engine("ejs", ejsMate);
    app.use(express.static(path.join(__dirname, "/public")));

    const sessionOptions = {
        store: sessionStore, // undefined means express-session's in-memory store
        secret: process.env.SECRET,
        resave: false,
        saveUninitialized: true,
        cookie: {
            expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
            maxAge: 7 * 24 * 60 * 60 * 1000,
            httpOnly: true,
            sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
            secure: process.env.NODE_ENV === "production" // Cookies only work over HTTPS
        }
    };

    app.use(session(sessionOptions));
    app.use(flash());

    app.use(passport.initialize());
    app.use(passport.session());
    passport.use(new LocalStrategy(User.authenticate()));
    passport.serializeUser(User.serializeUser());
    passport.deserializeUser(User.deserializeUser());

    app.use((req, res, next) => {
        res.locals.success = req.flash("success");
        res.locals.error = req.flash("error");
        res.locals.currUser = req.user;
        next();
    });

    app.use("/api/v1/listings", apiListingRouter);
    app.use("/api/v1/users", apiUserRouter);
    // Note: We mount this under listings because of mergeParams
    app.use("/api/v1/listings/:id/reviews", apiReviewRouter);
    app.use("/api/v1/bookings", apiBookingRouter);
    app.use("/api/v1/chat", apiChatRouter);
    app.use("/api/v1/notifications", apiNotificationRouter);
    app.use("/api/v1/ai", apiAiRouter);

    app.use("*", (req, res, next) => {
        next(new ExpressError(404, "Page not found!"));
    });

    app.use((err, req, res, next) => {
        let { statusCode = 500, message = "Something went wrong!" } = err;

        // A malformed ObjectId in the URL is the client's mistake, not a server error
        if (err.name === "CastError") {
            statusCode = 400;
            message = "Invalid id";
        }

        // API clients get JSON, not an HTML error page
        if (req.originalUrl.startsWith("/api")) {
            return res.status(statusCode).json({ message });
        }

        res.status(statusCode).render("Error.ejs", { message });
    });

    return app;
}

module.exports = { createApp };