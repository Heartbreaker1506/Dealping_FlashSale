const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const { verifyFirebaseToken } = require("../services/firebaseAuth");
const ApiError = require("../utils/ApiError");

/**
 * API Đăng nhập 1 chạm
 * POST /api/auth/verify-token
 * Body: { idToken: "..." }
 */
exports.verifyToken = async (req, res, next) => {
  try {
    const { idToken } = req.body || {};

    if (!idToken) {
      throw new ApiError(400, "Vui lòng cung cấp idToken từ Firebase");
    }

    // 1. Dùng Firebase Admin SDK để xác thực Token (thời gian < 50ms)
    let decoded;
    try {
      decoded = await verifyFirebaseToken(idToken);
    } catch (err) {
      throw new ApiError(401, "Xác thực token thất bại: " + err.message);
    }

    const { email } = decoded || {};
    if (!email) {
      throw new ApiError(400, "Token hợp lệ nhưng không chứa địa chỉ email");
    }

    const name =
      decoded.name ||
      decoded.displayName ||
      String(email).split("@")[0] ||
      "Thành viên DealPing";
    const avatar = decoded.picture || decoded.avatar || null;

    // 2. Tìm hoặc Tạo User trong DB dựa theo email
    let user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email: email,
        },
      });
    }

    // 3. Sinh ra JWT nội bộ
    const payload = {
      id: user.id,
      userId: user.id,
      email: user.email,
      name,
      avatar,
      unlockedSlot2: user.unlockedSlot2,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET || "fallback_secret", {
      expiresIn: "7d",
    });

    // 4. Trả đầy đủ userId, email, name và avatar cho Frontend hiển thị lời chào
    return res.status(200).json({
      success: true,
      token,
      userId: user.id,
      email: user.email,
      name,
      avatar,
      user: {
        id: user.id,
        userId: user.id,
        email: user.email,
        name,
        avatar,
        unlockedSlot2: user.unlockedSlot2,
      },
    });
  } catch (error) {
    next(error);
  }
};
