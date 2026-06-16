import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";
import { UPLOAD_BASE_DIR } from "@/middlewares/upload.mts";

export async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/** Resolve checksum for an uploaded file URL (/uploads/...) when stored locally. */
export async function checksumForUploadUrl(
  fileUrl: string,
): Promise<string | undefined> {
  if (!fileUrl.startsWith("/uploads/")) return undefined;

  const relative = fileUrl.replace(/^\/uploads\/?/, "");
  const absolute = path.join(UPLOAD_BASE_DIR, relative);

  try {
    await access(absolute);
    return sha256File(absolute);
  } catch {
    return undefined;
  }
}
