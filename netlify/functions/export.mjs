import { getStore } from "@netlify/blobs";
import { createLedgerBuffer } from "./_lib/ledger-doc.mjs";

export default async function handler(request) {
  if (request.method !== "GET") {
    return Response.json({ error: "不支持此操作" }, { status: 405 });
  }

  const store = getStore({
    name: "hazmat-records",
    consistency: "strong"
  });
  const { blobs } = await store.list();
  const records = (await Promise.all(
    blobs.map(({ key }) => store.get(key, { type: "json" }))
  )).filter(Boolean);

  if (!records.length) {
    return Response.json({ error: "暂无记录可导出" }, { status: 404 });
  }

  const buffer = await createLedgerBuffer(records);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="hazmat-ledger-${date}.docx"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export const config = {
  path: "/api/export"
};
