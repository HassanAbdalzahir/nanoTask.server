import { Router } from "express";
import multer from "multer";
import {
  createForm,
  listForms,
  getFormById,
  sendForm,
  listFormsForUser,
  listFormsForManager,
  resendForm,
  submitFormResponse,
  listFormSubmissions,
  listFormsSubmitted,
  listSubmittedFormsInSubtree,
  listScheduledForms,
  toggleFormSchedule,
} from "../controllers/form.controller";
import {
  authenticateToken,
  requireManagerOrHigher,
} from "../middleware/auth.middleware";
import { csrfProtection } from "../middleware/csrf";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
});
const router: Router = Router();

// IMPORTANT: Specific routes MUST come BEFORE dynamic /:id routes
// Otherwise Express will match 'for-user' as an id parameter

// Public-ish endpoints behind authentication
router.get("/", authenticateToken, listForms); // basic listing (keeps existing behavior)

// Create a new form (managers expected to use UI; protect at controller level if needed)
router.post(
  "/",
  authenticateToken,
  csrfProtection,
  upload.array("attachments"),
  createForm
);

// Specific endpoint routes - MUST be before /:id
// List forms relevant to the authenticated user (forms sent to them)
router.get("/for-user", authenticateToken, listFormsForUser);

// List forms that the authenticated user has submitted responses to
router.get("/submitted", authenticateToken, listFormsSubmitted);

// List all scheduled forms (for management)
router.get(
  "/scheduled",
  authenticateToken,
  requireManagerOrHigher,
  listScheduledForms
);

// List submitted forms in manager's subtree (submissions from employees)
router.get(
  "/submitted-subtree",
  authenticateToken,
  requireManagerOrHigher,
  listSubmittedFormsInSubtree
);

// List forms created by managers (for manager overview)
router.get(
  "/for-manager",
  authenticateToken,
  requireManagerOrHigher,
  listFormsForManager
);

// Dynamic routes with :id parameter - MUST be after specific routes
// Get single form
router.get("/:id", authenticateToken, getFormById);

// Send form (explicit send)
router.post("/:id/send", authenticateToken, csrfProtection, sendForm);

// Toggle form schedule (enable/disable)
router.patch(
  "/:id/schedule",
  authenticateToken,
  csrfProtection,
  requireManagerOrHigher,
  toggleFormSchedule
);

// Resend a form to manager's subtree
router.post(
  "/:id/resend",
  authenticateToken,
  requireManagerOrHigher,
  csrfProtection,
  resendForm
);

// Submit a response to a form (with optional file uploads)
router.post(
  "/:id/response",
  authenticateToken,
  csrfProtection,
  upload.any(),
  submitFormResponse
);

// View submissions for a form (manager view)
router.get(
  "/:id/submissions",
  authenticateToken,
  requireManagerOrHigher,
  listFormSubmissions
);

export default router;
