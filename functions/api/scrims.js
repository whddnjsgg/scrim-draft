import { jsonResponse, readSession } from "../_shared/auth.js";
import { deleteScrimRecord, readScrimRecords, writeScrimRecords } from "../_shared/google-sheets.js";

const MAX_BODY_BYTES = 1_000_000;
const QUOTA_ERROR_CODE = "SHEETS_QUOTA_EXCEEDED";
const QUOTA_ERROR_MESSAGE = "요청이 일시적으로 몰려 데이터를 불러오지 못했습니다. 약 1분 후 다시 시도해 주세요.";

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

async function authorizedUser(request, env) {
  const user = await readSession(request, env);
  return user ? null : jsonResponse({ error: "Authentication required." }, 401);
}

async function requestJson(request) {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_BODY_BYTES) return { error: "Request body is too large." };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { error: "Request body is too large." };
  try {
    return JSON.parse(text);
  } catch {
    return { error: "Request body must be valid JSON." };
  }
}

export async function onRequestGet({ request, env }) {
  const denied = await authorizedUser(request, env);
  if (denied) return denied;
  try {
    return jsonResponse({ records: await readScrimRecords(env), updatedAt: new Date().toISOString() });
  } catch (error) {
    console.error("Could not read shared scrim records.", error);
    if (error.code === QUOTA_ERROR_CODE) {
      return jsonResponse({ error: QUOTA_ERROR_MESSAGE, code: QUOTA_ERROR_CODE }, 429);
    }
    return jsonResponse({ error: error.message || "Could not read shared scrim records." }, 502);
  }
}

export async function onRequestPost({ request, env }) {
  const denied = await authorizedUser(request, env);
  if (denied) return denied;
  if (!sameOrigin(request)) return jsonResponse({ error: "Cross-origin changes are not allowed." }, 403);
  const body = await requestJson(request);
  if (body?.error) return jsonResponse({ error: body.error }, 400);
  const records = Array.isArray(body?.records) ? body.records : body?.record ? [body.record] : [];
  try {
    const saved = await writeScrimRecords(env, records);
    return jsonResponse({ records: saved });
  } catch (error) {
    const status = error.code === QUOTA_ERROR_CODE ? 429
      : /require|valid|exactly 20|between 1 and 100|invalid|must contain/i.test(error.message) ? 400 : 502;
    console.error("Could not write shared scrim records.", error);
    if (error.code === QUOTA_ERROR_CODE) {
      return jsonResponse({ error: QUOTA_ERROR_MESSAGE, code: QUOTA_ERROR_CODE }, status);
    }
    return jsonResponse({ error: error.message || "Could not write shared scrim records." }, status);
  }
}

export async function onRequestDelete({ request, env }) {
  const denied = await authorizedUser(request, env);
  if (denied) return denied;
  if (!sameOrigin(request)) return jsonResponse({ error: "Cross-origin changes are not allowed." }, 403);
  const id = new URL(request.url).searchParams.get("id") || "";
  try {
    const deleted = await deleteScrimRecord(env, id);
    return deleted
      ? jsonResponse({ deleted: true, id })
      : jsonResponse({ error: "Record not found." }, 404);
  } catch (error) {
    const status = error.code === QUOTA_ERROR_CODE ? 429
      : /required|valid/i.test(error.message) ? 400 : 502;
    console.error("Could not delete shared scrim record.", error);
    if (error.code === QUOTA_ERROR_CODE) {
      return jsonResponse({ error: QUOTA_ERROR_MESSAGE, code: QUOTA_ERROR_CODE }, status);
    }
    return jsonResponse({ error: error.message || "Could not delete shared scrim record." }, status);
  }
}
