import { jsonResponse, readSession } from "../../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  try {
    const user = await readSession(request, env);
    if (!user) return jsonResponse({ error: "Authentication required." }, 401);
  } catch (error) {
    console.error("Could not verify private SCRIM archive session.", error);
    return jsonResponse({ error: "Could not verify the login session." }, 503);
  }

  if (!env.SCRIM_ARCHIVE) {
    return jsonResponse({ error: "Private SCRIM archive is not configured." }, 503);
  }
  try {
    const archive = await env.SCRIM_ARCHIVE.get("scrim-matches", { type: "json" });
    if (!archive) return jsonResponse({ version: 1, updatedAt: null, matches: [] });
    if (!Array.isArray(archive.matches)) {
      throw new Error("Private SCRIM archive must contain a matches array.");
    }
    return jsonResponse({
      version: 1,
      updatedAt: archive.updatedAt || null,
      matches: archive.matches,
    });
  } catch (error) {
    console.error("Could not read the private SCRIM archive.", error);
    return jsonResponse({ error: "Could not read the private SCRIM archive." }, 502);
  }
}
