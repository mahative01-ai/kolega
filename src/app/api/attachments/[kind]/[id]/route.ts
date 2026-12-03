import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Menyajikan satu lampiran request/koreksi sesuai permintaan (saat user membuka lampiran),
 * supaya halaman daftar tidak perlu membawa isi base64 semua lampiran.
 *
 * Akses: pemilik, SUPER_ADMIN, atau ADMIN dari studio yang sama (default studio / placement aktif).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ kind: string; id: string }> }
) {
  const { kind, id } = await params;

  if (kind !== "request" && kind !== "correction") {
    return new Response("Not found", { status: 404 });
  }

  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return new Response("Unauthorized", { status: 401 });
  }

  const record =
    kind === "request"
      ? await prisma.request.findUnique({
          where: { id },
          select: { attachmentUrl: true, userId: true },
        })
      : await prisma.attendanceCorrection.findUnique({
          where: { id },
          select: { attachmentUrl: true, requestedById: true },
        });

  if (!record?.attachmentUrl) {
    return new Response("Not found", { status: 404 });
  }

  const ownerId = "userId" in record ? record.userId : record.requestedById;

  if (!(await canViewAttachment(currentUser, ownerId))) {
    return new Response("Forbidden", { status: 403 });
  }

  const value = record.attachmentUrl;

  // Lampiran lama yang berupa URL biasa: arahkan langsung.
  if (!value.startsWith("data:")) {
    return Response.redirect(value, 302);
  }

  const separatorIndex = value.indexOf(";base64,");
  if (separatorIndex === -1) {
    return new Response("Invalid attachment", { status: 422 });
  }

  const contentType = value.slice("data:".length, separatorIndex) || "application/octet-stream";
  const body = Buffer.from(value.slice(separatorIndex + ";base64,".length), "base64");

  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(body.length),
      "Content-Disposition": "inline",
      // Lampiran tidak pernah diubah setelah dibuat; cache di browser user saja (private).
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function canViewAttachment(
  user: { id: string; role: string; defaultStudioId: string | null },
  ownerId: string
) {
  if (user.id === ownerId) return true;
  if (user.role === "SUPER_ADMIN") return true;
  if (user.role !== "ADMIN") return false;

  const adminStudioId = user.defaultStudioId ?? "__NO_STUDIO__";
  const owner = await prisma.user.findFirst({
    where: {
      id: ownerId,
      role: { not: "SUPER_ADMIN" },
      OR: [
        { defaultStudioId: user.defaultStudioId },
        { placements: { some: { studioId: adminStudioId, status: "ACTIVE" } } },
      ],
    },
    select: { id: true },
  });

  return Boolean(owner);
}
