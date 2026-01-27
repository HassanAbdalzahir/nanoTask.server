import { Router } from "express";
import { authenticateToken } from "../middleware/auth.middleware";
import { apiLimiter } from "../middleware/rateLimiter";
import { csrfProtection } from "../middleware/csrf";
import { validate, schemas } from "../middleware/validation";
import { attendanceController } from "../controllers/attendance.controller";

const router: Router = Router();

router.use(authenticateToken);
router.use(apiLimiter);

router.post(
  "/check-in",
  csrfProtection,
  validate(schemas.attendanceCheckIn),
  attendanceController.checkIn
);

router.post(
  "/check-out",
  csrfProtection,
  validate(schemas.attendanceCheckOut),
  attendanceController.checkOut
);

router.get("/status", attendanceController.getStatus);

router.get(
  "/stats",
  validate(schemas.attendanceStats),
  attendanceController.getStats
);

router.get("/", validate(schemas.attendanceList), attendanceController.list);

router.get("/policy", attendanceController.getPolicy);

router.post(
  "/policy",
  csrfProtection,
  validate(schemas.attendancePolicy),
  attendanceController.createOrUpdatePolicy
);

export default router;
