import { jsonResponse, readLckClEmails, readSession } from "../../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  try {
    const user = await readSession(request, env);
    if (!user) return jsonResponse({ user: null });
    const lckClEmails = await readLckClEmails(env);
    return jsonResponse({
      user: {
        email: user.email,
        name: user.name,
        avatar: user.avatar,
        isAdmin: user.isAdmin,
        defaultLeagueMode: lckClEmails.includes(user.email) ? "LCK CL" : "LCK",
      },
    });
  } catch (error) {
    console.error("Could not verify the user's login session.", error);
    return jsonResponse({ error: "Could not verify the login session. Please try again." }, 503);
  }
}
