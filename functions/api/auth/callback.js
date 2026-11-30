import { callbackLogin } from "../../_shared/auth.js";

export async function onRequestGet({ request, env }) {
  return callbackLogin(request, env);
}
