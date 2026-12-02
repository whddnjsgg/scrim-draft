import { ADMIN_EMAIL, readAllowedEmails, readLckClEmails, requireAdmin, jsonResponse } from "../../_shared/auth.js";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_LIST_KEY = "allowed-users";
const LCK_CL_USERS_KEY = "lck-cl-users";

function isSameOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

async function requestEmail(request) {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 2048) return { error: "Request body is too large." };
  let body;
  try {
    body = await request.json();
  } catch {
    return { error: "Request body must be valid JSON." };
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return { error: "Enter a valid Google email address." };
  if (request.method === "PATCH" && typeof body.lckClEnabled !== "boolean") {
    return { error: "Choose whether the user should default to LCK CL." };
  }
  return { email, lckClEnabled: body.lckClEnabled };
}

async function respondWithUsers(env, status = 200) {
  const allowed = await readAllowedEmails(env);
  const emails = [...new Set([ADMIN_EMAIL, ...allowed])].sort((a, b) => a.localeCompare(b));
  const allowedSet = new Set(emails);
  const lckClEmails = (await readLckClEmails(env)).filter((email) => allowedSet.has(email));
  return jsonResponse({ admin: ADMIN_EMAIL, emails, lckClEmails }, status);
}

export async function onRequest({ request, env }) {
  const authorization = await requireAdmin(request, env);
  if (authorization.response) return authorization.response;
  if (!env.AUTH_USERS) return jsonResponse({ error: "The AUTH_USERS KV namespace is not configured." }, 503);

  if (request.method === "GET") {
    try {
      return await respondWithUsers(env);
    } catch (error) {
      console.error("Could not read the allowed Google users.", error);
      return jsonResponse({ error: "Could not load the allowed-user list." }, 500);
    }
  }

  if (request.method !== "POST" && request.method !== "PATCH" && request.method !== "DELETE") {
    return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET, POST, PATCH, DELETE" });
  }
  if (!isSameOrigin(request)) return jsonResponse({ error: "Cross-origin changes are not allowed." }, 403);

  const parsed = await requestEmail(request);
  if (parsed.error) return jsonResponse({ error: parsed.error }, 400);
  if (request.method === "DELETE" && parsed.email === ADMIN_EMAIL) {
    return jsonResponse({ error: "The primary administrator cannot be removed." }, 400);
  }

  try {
    const allowed = await readAllowedEmails(env);
    if (request.method === "PATCH") {
      if (parsed.email !== ADMIN_EMAIL && !allowed.includes(parsed.email)) {
        return jsonResponse({ error: "The Google account is not in the allowed-user list." }, 404);
      }
      const lckClEmails = await readLckClEmails(env);
      const updatedLckClEmails = parsed.lckClEnabled
        ? [...new Set([...lckClEmails, parsed.email])]
        : lckClEmails.filter((email) => email !== parsed.email);
      await env.AUTH_USERS.put(LCK_CL_USERS_KEY, JSON.stringify(updatedLckClEmails));
    } else if (request.method === "POST") {
      const updated = [...new Set([...allowed, parsed.email])];
      await env.AUTH_USERS.put(USER_LIST_KEY, JSON.stringify(updated));
    } else {
      const updatedLckClEmails = (await readLckClEmails(env)).filter((email) => email !== parsed.email);
      await env.AUTH_USERS.put(LCK_CL_USERS_KEY, JSON.stringify(updatedLckClEmails));
      const updated = allowed.filter((email) => email !== parsed.email);
      await env.AUTH_USERS.put(USER_LIST_KEY, JSON.stringify(updated));
    }
    return await respondWithUsers(env);
  } catch (error) {
    console.error("Could not update the allowed Google users.", error);
    return jsonResponse({ error: "Could not update the allowed-user list." }, 500);
  }
}
