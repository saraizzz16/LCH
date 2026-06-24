import { getStore } from "@netlify/blobs";

const fields = [
  "flowType",
  "chemicalName",
  "casNo",
  "quantity",
  "unit",
  "packageSpec",
  "batchNo",
  "warehouse",
  "location",
  "counterparty",
  "handler",
  "reviewer",
  "vehicleNo",
  "remark"
];

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: jsonHeaders
  });
}

function cleanText(value, limit = 200) {
  return String(value ?? "").trim().slice(0, limit);
}

function validate(payload) {
  const record = Object.fromEntries(
    fields.map((field) => [field, cleanText(payload[field])])
  );

  record.flowType = ["入库", "出库", "销毁"].includes(record.flowType)
    ? record.flowType
    : "入库";
  record.quantity = Number(payload.quantity);

  if (!record.chemicalName) throw new Error("请填写危化品名称");
  if (!Number.isFinite(record.quantity) || record.quantity <= 0) {
    throw new Error("数量需大于 0");
  }
  if (!record.unit) throw new Error("请选择单位");
  if (!record.handler) throw new Error("请填写经办人");

  return record;
}

function createId() {
  return `${Date.now()}-${crypto.randomUUID()}`;
}

export default async function handler(request) {
  const store = getStore({
    name: "hazmat-records",
    consistency: "strong"
  });

  if (request.method === "GET") {
    const { blobs } = await store.list();
    const records = (await Promise.all(
      blobs.map(({ key }) => store.get(key, { type: "json" }))
    ))
      .filter(Boolean)
      .sort((a, b) => String(b.createdAtIso).localeCompare(String(a.createdAtIso)));

    return json({ records });
  }

  if (request.method === "POST") {
    try {
      const contentLength = Number(request.headers.get("content-length") || 0);
      if (contentLength > 32768) return json({ error: "提交内容过大" }, 413);

      const payload = await request.json();
      const record = validate(payload);
      const now = new Date();
      const id = createId();
      const savedRecord = {
        ...record,
        id,
        createdAt: new Intl.DateTimeFormat("zh-CN", {
          timeZone: "Asia/Shanghai",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        }).format(now).replaceAll("/", "-"),
        createdAtIso: now.toISOString()
      };

      const result = await store.setJSON(id, savedRecord, { onlyIfNew: true });
      if (!result.modified) return json({ error: "保存冲突，请重试" }, 409);

      return json({ record: savedRecord }, 201);
    } catch (error) {
      return json({ error: error.message || "提交内容不正确" }, 400);
    }
  }

  if (request.method === "DELETE") {
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!/^\d{13}-[0-9a-f-]{36}$/i.test(id)) {
      return json({ error: "记录编号不正确" }, 400);
    }

    const existing = await store.get(id, { type: "json" });
    if (!existing) return json({ error: "记录不存在或已删除" }, 404);
    await store.delete(id);
    return json({ deleted: true });
  }

  return json({ error: "不支持此操作" }, 405);
}

export const config = {
  path: "/api/records"
};
