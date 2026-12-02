import { jsonResponse, readLckClEmails, readSession } from "../../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  const user = await readSession(request, env);
  if (!user) return jsonResponse({ user: null });
  try {
    const lckClEmails = await readLckClEmails(env);
    return jsonResponse({
      user: {
        ...user,
        defaultLeagueMode: lckClEmails.includes(user.email) ? "LCK CL" : "LCK",
      },
    });
  } catch (error) {
    console.error("Could not load the user's default league mode.", error);
    return jsonResponse({ error: "Could not load the user's default league mode." }, 500);
  }
}
