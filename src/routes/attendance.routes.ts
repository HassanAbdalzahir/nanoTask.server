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

router.get("/", validate(schemas.attendanceList), attendanceController.list);

export default router;
