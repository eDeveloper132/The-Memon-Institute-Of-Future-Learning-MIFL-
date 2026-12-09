import "dotenv/config";

import express, { type Request, type Response } from "express";
import { createServer } from "http";
import cors from "cors";
import chalk from "chalk";
import cookieParser from "cookie-parser";
import { connectDB } from "./config/db.js";
import path from "path";

import { securityMiddleware } from "./middlewares/security.js";
import authRoutes from "./routes/auth.routes.js";
import teacherRoutes from "./routes/teacher.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import studentRoutes from "./routes/student.routes.js";
import parentRoutes from "./routes/parent.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import enrollmentRoutes from "./routes/enrollment.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import publicRoutes from "./routes/public.routes.js";
import { authenticate, authorize, getJwtSecret } from "./middlewares/auth.js";

import { setupSocket } from "./socket.js";

// Fail fast on startup if JWT_SECRET is missing (outside test runs)
getJwtSecret();

const app = express();

// Trust the first proxy (Vercel)
app.set('trust proxy', 1);

const httpServer = createServer(app);
const io = setupSocket(httpServer);
const PORT = parseInt(process.env.PORT || "2500", 10);

// Diagnostic Route
app.get("/api/health", (req, res) => {
    res.status(200).json({ 
        status: "ok", 
        hasMongo: !!process.env.MONGODB_URI,
        hasJwt: !!process.env.JWT_SECRET
    });
});

// Global Middlewares
app.use(securityMiddleware);
app.use(cors());
app.use(express.json());
app.use(cookieParser());
// Public PWA static assets (served without requiring a MongoDB round-trip; never touches /protected/**)
const publicDir = path.join(process.cwd(), "public");
app.get("/manifest.json", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(path.join(publicDir, "manifest.json"));
});
app.get("/sw.js", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Service-Worker-Allowed", "/");
    res.sendFile(path.join(publicDir, "sw.js"));
});
app.get("/browserconfig.xml", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.sendFile(path.join(publicDir, "browserconfig.xml"));
});
app.get("/offline.html", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(path.join(publicDir, "offline.html"));
});
app.get("/favicon.ico", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.sendFile(path.join(publicDir, "icons", "ios", "32.png"));
});
app.use("/icons", express.static(path.join(publicDir, "icons"), { maxAge: "30d", immutable: true }));

app.use((req, res, next) => {
    req.io = io;
    next();
});
    app.use(async (req, res, next) => {
         try {
             await connectDB();
             next();
         } catch (err) {
             console.error(chalk.red("Database connection middleware error:"), err);
             res.status(500).json({ message: "Database connection failed" });
         }
     });
// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/public", publicRoutes);

// Protect all /protected/** static views with authentication and role checks BEFORE express.static
app.use("/protected", authenticate);
app.use("/protected/admin", authorize("admin"));
app.use("/protected/teacher", authorize("teacher", "admin"));
app.use("/protected/staff", authorize("teacher", "admin"));
app.use("/protected/student", authorize("student", "admin"));
app.use("/protected/parent", authorize("parent", "admin"));

app.use(express.static(path.join(process.cwd(), "public")));



// Public Landing Page Route (with Soft-Auth Check)
app.get("/", (req: Request, res: Response) => {
    // If user has a token, assume logged in and send to dashboard
    if (req.cookies && req.cookies.token) {
        return res.redirect('/home');
    }
    // Otherwise, serve the public landing page
    res.sendFile(path.join(process.cwd(), "public", "landing.html"));
});

// Protected View Routes
app.get("/home", authenticate, (req: Request, res: Response) => {
    res.sendFile(path.join(process.cwd(), "public", "protected", "index.html"));
});
app.use("/api/teacher", teacherRoutes);
app.use("/api/student", studentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/parent", parentRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/enrollment", enrollmentRoutes);
app.use("/api/notifications", notificationRoutes);


// 404 Catch-all Handler
app.use((req: Request, res: Response) => {
    if (req.accepts('html')) {
        return res.status(404).sendFile(path.join(process.cwd(), 'public', 'errors', '404.html'));
    }
    res.status(404).json({ message: "Route not found" });
});

process.on("uncaughtException", (err) => {
    console.error(chalk.red("Uncaught Exception:"), err);
    // process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
    console.error(chalk.red("Unhandled Rejection at:"), promise, "reason:", reason);
    // process.exit(1);
});

if (process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test") {
    httpServer.listen(PORT, () => {
        console.log(chalk.blue("Server is running on http://localhost:" + PORT));
    });
}

export default app;
