import { Router } from "express";
import {
  askMatch,
  createMatch,
  createPrediction,
  getBallsSince,
  getChatMessages,
  getLeaderboard,
  getMatch,
  getMyPredictions,
  listMatches,
  postChatMessage,
  simulateControl,
} from "../controllers/match.controller.js";
import { authenticate, optionalAuth, requireRole } from "../middlewares/auth.middleware.js";

const router = Router();

router.get("/", listMatches);
router.post("/", authenticate, requireRole("admin"), createMatch);
router.get("/:id", getMatch);
router.get("/:id/balls", getBallsSince);

router.post("/:id/predictions", authenticate, createPrediction);
router.get("/:id/predictions/me", authenticate, getMyPredictions);
router.get("/:id/leaderboard", getLeaderboard);

router.get("/:id/chat", getChatMessages);
router.post("/:id/chat", authenticate, postChatMessage);

router.post("/:id/ask", optionalAuth, askMatch);

// Admin only simulator control (fan token receives HTTP 403)
router.post("/:id/simulate", authenticate, requireRole("admin"), simulateControl);

export default router;
