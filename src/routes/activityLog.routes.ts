import { Router } from "express";
import { authenticateToken } from "../middleware/auth.middleware";
import { apiLimiter } from "../middleware/rateLimiter";
import { validate, schemas } from "../middleware/validation";
import { activityLogController } from "../controllers/activityLog.controller";

const router: Router = Router();

router.use(authenticateToken);
router.use(apiLimiter);

router.get(
  "/",
  validate(schemas.activityLogList),
  activityLogController.getAll
);

export default router;
