import { prisma } from "@/lib/prisma";

/**
 * Lampiran (attachmentUrl) disimpan sebagai data URL base64 di database (s.d. ~2.7 MB per file).
 * Jangan pernah kirim isi lampiran ke halaman daftar: setiap byte yang dioper ke client
 * dihitung sebagai Fast Origin Transfer di Vercel.
 *
 * Halaman daftar cukup menerima link ke route `/api/attachments/[kind]/[id]`,
 * dan isi file baru diunduh ketika user benar-benar membuka lampiran.
 */
export type AttachmentKind = "request" | "correction";

export function attachmentHref(kind: AttachmentKind, id: string) {
  return `/api/attachments/${kind}/${id}`;
}

/**
 * Cari id mana saja yang punya lampiran, tanpa membaca isi lampirannya.
 */
async function idsWithAttachment(kind: AttachmentKind, ids: string[]) {
  if (ids.length === 0) return new Set<string>();

  const where = { id: { in: ids }, attachmentUrl: { not: null } };
  const rows =
    kind === "request"
      ? await prisma.request.findMany({ where, select: { id: true } })
      : await prisma.attendanceCorrection.findMany({ where, select: { id: true } });

  return new Set(rows.map((row) => row.id));
}

/**
 * Tambahkan field `attachmentUrl` berisi link (atau null) ke setiap baris.
 * Query asal TIDAK boleh select/include `attachmentUrl`.
 */
export async function withAttachmentLinks<T extends { id: string }>(
  kind: AttachmentKind,
  rows: T[]
): Promise<Array<Omit<T, "attachmentUrl"> & { attachmentUrl: string | null }>> {
  const hasAttachment = await idsWithAttachment(
    kind,
    rows.map((row) => row.id)
  );

  return rows.map((row) => ({
    ...row,
    attachmentUrl: hasAttachment.has(row.id) ? attachmentHref(kind, row.id) : null,
  }));
}
