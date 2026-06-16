// src/modules/upload/upload.router.mts
//
// ─── UPLOAD ROUTES ───────────────────────────────────────────────────────────
//
// POST /api/uploads?entity=<type>
//   Field name: "files" (multipart/form-data, array, max 10)
//   Returns:    { success: true, urls: string[], url: string }
//
// Entity types → schema columns they populate:
//   rfq          rfq_attachments.fileUrl
//   quotation    quotation_documents.fileUrl
//   vendor       vendor_documents.fileUrl
//   po           purchase_order_documents.fileUrl
//   negotiation  negotiation_messages.attachmentUrl
//
// Auth:  authenticate (any logged-in user).
//        Controllers that consume the URL are responsible for authorising
//        which entity the caller is allowed to write to.
//
// ─────────────────────────────────────────────────────────────────────────────

import { Router, type Request, type Response } from "express";
import {
  uploadRateLimiter,
  dynamicUploadMiddleware,
} from "@/middlewares/upload.mts";
import { authenticate, type AuthRequest } from "@/middlewares/authMiddleware.mts";
import { assertUploadEntityForUser } from "@/modules/upload/upload-access.mts";

const router = Router();

/**
 * POST /api/uploads?entity=rfq
 *
 * Body (multipart/form-data):
 *   files   — one or more files (PDF / JPG / PNG / WEBP, max 10 MB each, max 10 files)
 *   entity  — can also be sent as a body field instead of query param
 *
 * Response 200:
 *   {
 *     "success": true,
 *     "urls": ["/uploads/rfq/2026/06/13/14/rfq-1718270400000-xxx.pdf"],
 *     "url":  "/uploads/rfq/2026/06/13/14/rfq-1718270400000-xxx.pdf"
 *   }
 *
 * Store the returned `url` string directly in the relevant DB column.
 * It is served by Express static at:  GET /uploads/rfq/...
 *
 * Errors:
 *   400  — bad entity, wrong file type, size exceeded, corrupt file, MIME mismatch
 *   401  — not authenticated
 *   429  — rate limit exceeded
 *   503  — AV scan unavailable (prod fail-closed only)
 */
router.post(
  "/",
  authenticate,
  uploadRateLimiter,
  (req: AuthRequest, res, next) => {
    const raw = (req.query["entity"] ?? req.body?.entity ?? "") as string;
    try {
      assertUploadEntityForUser(raw, req.user);
      next();
    } catch (err) {
      next(err);
    }
  },
  dynamicUploadMiddleware,
  (req: Request, res: Response) => {
    const urls: string[] = res.locals["uploadedUrls"] ?? [];
    res.status(200).json({
      success: true,
      urls,
      url: urls[0] ?? null,
    });
  },
);

export default router;