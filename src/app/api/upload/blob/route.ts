import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/lib/csrf-shared";
import { isSameOrigin } from "@/lib/security";
import { getBlobPath } from "@/lib/storage/validation";
import { createStorageProvider } from "@/lib/storage/provider";
import { assertBlobUploadConfigured } from "@/lib/storage/vercel-blob";

export const runtime = "nodejs";

type UploadPayload = { linkId: string; fileId: string };

function parseUploadPayload(value: string | null | undefined): UploadPayload | null {
  if (!value || value.length > 512) return null;
  try {
    const parsed = JSON.parse(value) as Partial<UploadPayload>;
    if (typeof parsed.linkId !== "string" || typeof parsed.fileId !== "string") return null;
    return { linkId: parsed.linkId, fileId: parsed.fileId };
  } catch {
    return null;
  }
}

function callbackUrlIsPrivateBlob(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".private.blob.vercel-storage.com");
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    assertBlobUploadConfigured();
    const body = await request.json() as HandleUploadPresignedBody;
    const isCompletionCallback = (body as { type?: string }).type === "blob.upload-completed";

    // Vercel's signed completion webhook has no browser Origin or CSRF token;
    // handleUploadPresigned verifies its signature. Browser token requests must
    // pass the normal same-origin and double-submit CSRF checks here.
    if (!isCompletionCallback) {
      if (!isSameOrigin(request)) {
        return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
      }
      const cookie = request.cookies.get(CSRF_COOKIE_NAME)?.value;
      const header = request.headers.get(CSRF_HEADER_NAME);
      if (!cookie || !header || cookie !== header) {
        return NextResponse.json({ error: "CSRF validation failed" }, { status: 403 });
      }
    }

    const result = await handleUploadPresigned({
      body,
      request,
      getSignedToken: async (pathname, clientPayload) => {
        const user = await getUser();
        if (!user) throw new Error("NOT_AUTHENTICATED");
        const payload = parseUploadPayload(clientPayload);
        if (!payload || pathname !== getBlobPath(payload.linkId, payload.fileId)) {
          throw new Error("INVALID_UPLOAD");
        }

        const file = await prisma.file.findUnique({
          where: { id: payload.fileId },
          select: {
            id: true,
            link_id: true,
            storage_path: true,
            storage_provider: true,
            storage_status: true,
            size: true,
            link: {
              select: { user_id: true, expires_at: true, lifecycle_status: true },
            },
          },
        });
        if (
          !file ||
          file.link_id !== payload.linkId ||
          file.link.user_id !== user.id ||
          file.storage_provider !== "vercel-blob" ||
          file.storage_status !== "PENDING" ||
          file.storage_path !== pathname ||
          file.link.expires_at <= new Date() ||
          file.link.lifecycle_status !== "ACTIVE"
        ) {
          throw new Error("UPLOAD_NOT_AUTHORIZED");
        }

        const validUntil = Date.now() + 30 * 60 * 1000;
        const token = await issueSignedToken({
          pathname,
          operations: ["put"],
          allowedContentTypes: ["application/octet-stream"],
          maximumSizeInBytes: file.size,
          validUntil,
        });

        return {
          token,
          urlOptions: {
            allowedContentTypes: ["application/octet-stream"],
            maximumSizeInBytes: file.size,
            validUntil,
            addRandomSuffix: false,
            allowOverwrite: false,
            cacheControlMaxAge: 60,
            ttlDays: 366,
            tokenPayload: JSON.stringify(payload),
          },
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const payload = parseUploadPayload(tokenPayload);
        if (!payload || blob.pathname !== getBlobPath(payload.linkId, payload.fileId) || !callbackUrlIsPrivateBlob(blob.url)) {
          throw new Error("Invalid completed upload callback.");
        }

        const file = await prisma.file.findUnique({
          where: { id: payload.fileId },
          select: { id: true, link_id: true, storage_path: true, size: true },
        });
        if (!file || file.link_id !== payload.linkId || file.storage_path !== blob.pathname) {
          throw new Error("Completed upload metadata did not match.");
        }
        const storedObject = await createStorageProvider().head(blob.pathname);
        if (storedObject.size !== file.size) throw new Error("Completed upload size did not match.");

        await prisma.file.update({
          where: { id: payload.fileId },
          data: { storage_url: blob.url, storage_status: "AVAILABLE" },
        });
      },
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const configuredStatus = error && typeof error === "object" && "status" in error && typeof error.status === "number"
      ? error.status
      : undefined;
    const status = configuredStatus || (message === "NOT_AUTHENTICATED" ? 401 : message.includes("AUTHORIZED") ? 403 : 400);
    console.error("Private Blob upload authorization failed:", error);
    return NextResponse.json({ error: "Unable to authorize this upload." }, { status });
  }
}
