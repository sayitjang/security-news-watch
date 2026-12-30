import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";

export async function isNewsSiteOwner() {
  const ownerEmail = env.NEWS_SETTINGS_OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail) return false;
  const user = await getChatGPTUser();
  return user?.email.trim().toLowerCase() === ownerEmail;
}
