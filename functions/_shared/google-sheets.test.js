import assert from "node:assert/strict";
import test from "node:test";
import { readScrimRecords } from "./google-sheets.js";

test("Sheets quota errors retry with backoff and return a localized error when exhausted", async (t) => {
  const keyPair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  }, true, ["sign", "verify"]);
  const privateKey = Buffer.from(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)).toString("base64");
  const env = {
    GOOGLE_SPREADSHEET_ID: "test-spreadsheet",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "test@example.com",
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----${privateKey}-----END PRIVATE KEY-----`,
  };
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const retryDelays = [];
  let mode = "retry";
  let readCount = 0;
  let headerWriteCount = 0;

  globalThis.setTimeout = (callback, delay, ...args) => {
    retryDelays.push(delay);
    return originalSetTimeout(callback, 0, ...args);
  };
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return Response.json({ access_token: "test-token", expires_in: 3600 });
    }
    if (options.method === "PUT") {
      headerWriteCount += 1;
      return Response.json({});
    }
    readCount += 1;
    if (mode === "retry" && readCount === 1) {
      return Response.json({ error: { message: "Quota exceeded for read requests" } }, { status: 429 });
    }
    if (mode === "exhaust") {
      return Response.json({
        error: { message: "Quota exceeded for read requests", status: "RESOURCE_EXHAUSTED" },
      }, { status: 403 });
    }
    return Response.json({ values: [] });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
  });

  assert.deepEqual(await readScrimRecords(env), []);
  assert.equal(readCount, 2);
  assert.equal(headerWriteCount, 1);
  assert.deepEqual(retryDelays, [2000]);

  mode = "exhaust";
  readCount = 0;
  retryDelays.length = 0;
  await assert.rejects(readScrimRecords(env), {
    code: "SHEETS_QUOTA_EXCEEDED",
    message: "요청이 일시적으로 몰려 데이터를 불러오지 못했습니다. 약 1분 후 다시 시도해 주세요.",
  });
  assert.equal(readCount, 3);
  assert.deepEqual(retryDelays, [2000, 3000]);
});
