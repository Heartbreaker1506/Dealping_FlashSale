const express = require("express");
const cors = require("cors");
const trackingItemsRoutes = require("./routes/trackingItems.routes");
const { errorHandler, notFoundHandler } = require("./middlewares/errorHandler");

const authRoutes = require("./routes/auth.routes");
const userRoutes = require("./routes/user.routes");
const notificationRoutes = require("./routes/notification.routes");
const dealRoutes = require("./routes/deal.routes");
const feedbackRoutes = require("./routes/feedback.routes");
const workerRoutes = require("./routes/worker.routes");
const aiRoutes = require("./routes/ai.routes");
const cashbackRoutes = require("./routes/cashback.routes");
const proxyRoutes = require("./routes/proxy.routes");
const arRoutes = require("./routes/ar.routes");
const firebaseAdmin = require("./config/firebase");

const app = express();

app.use(cors());
// Cổng /api/ar nhận ảnh tự chụp base64 dung lượng lớn hơn mặc định 100KB của Express
app.use("/api/ar", express.json({ limit: "15mb" }), arRoutes);
app.use(express.json());

app.get("/health", (req, res) =>
  res.status(200).json({
    status: "ok",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  })
);

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/tracking-items", trackingItemsRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/deals", dealRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/worker", workerRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/cashback", cashbackRoutes);
app.use("/api", proxyRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
