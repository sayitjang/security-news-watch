import { env } from "cloudflare:workers";
import { isNewsSiteOwner } from "@/lib/news-owner";
import { runNewsCollection } from "@/lib/news-collection";

export async function POST(request: Request) {
  if (!(await isNewsSiteOwner())) {
    return Response.json({ error: "관리자만 서버 수집을 실행할 수 있습니다." }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 415 });
  }
  try {
    if (!env.DB) throw new Error("News database unavailable");
    return Response.json(await runNewsCollection(env.DB, new URL(request.url).origin));
  } catch (error) {
    console.error("Manual news collection failed", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ error: "뉴스 수집 결과를 저장하지 못했습니다." }, { status: 503 });
  }
}
