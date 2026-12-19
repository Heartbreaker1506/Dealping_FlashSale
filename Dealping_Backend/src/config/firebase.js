const admin = require("firebase-admin");
const { initializeApp, cert, getApps, getApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getMessaging } = require("firebase-admin/messaging");

let app;
try {
  if (!getApps().length) {
    let credentialObj = null;
    try {
      const serviceAccount = require("./firebase-admin-key.json");
      credentialObj = cert(serviceAccount);
    } catch {
      const projectId = process.env.FIREBASE_PROJECT_ID;
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
      const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
      if (
        projectId &&
        clientEmail &&
        rawPrivateKey &&
        !String(projectId).includes("your_firebase") &&
        !String(rawPrivateKey).includes("YOUR_KEY_HERE")
      ) {
        credentialObj = cert({
          projectId,
          clientEmail,
          privateKey: String(rawPrivateKey).replace(/\\n/g, "\n"),
        });
      }
    }

    if (credentialObj) {
      app = initializeApp({ credential: credentialObj });
    }
  } else {
    app = getApp();
  }

  if (getApps().length > 0) {
    const auth = getAuth(app || getApp());
    const messaging = getMessaging(app || getApp());

    // Giữ tương thích ngược với các file gọi admin.auth() hoặc admin.messaging()
    admin.auth = () => auth;
    admin.messaging = () => messaging;
    admin.apps = getApps();

    console.log("🔥 Firebase Admin đã khởi tạo thành công!");
  } else {
    admin.auth = () => ({
      verifyIdToken: async () => {
        throw new Error("Firebase Admin SDK chưa được cấu hình");
      },
    });
    console.warn("⚠️ [Firebase Admin] Chưa cấu hình firebase-admin-key.json hoặc biến FIREBASE_* trong .env");
  }
} catch (error) {
  console.error("Lỗi khi khởi tạo Firebase Admin SDK:", error.message);
}

module.exports = admin;
