import { env } from "cloudflare:workers";
import { runNewsCollection } from "@/lib/news-collection";
import { isNewsSiteOwner } from "@/lib/news-owner";

const tool = {
  name: "collect_rss_news",
  description: "Collect configured RSS sources and save the latest articles and source status in the Security Watch database.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};

type RpcId = string | number | null;

function rpc(id: RpcId, payload: object) {
  return Response.json({ jsonrpc: "2.0", id, ...payload }, { headers: { "Cache-Control": "private, no-store" } });
}

function toolResult(id: RpcId, text: string, isError = false) {
  return rpc(id, { result: { isError, content: [{ type: "text", text }] } });
}

export async function POST(request: Request) {
  let message: { id?: RpcId; method?: string; params?: { name?: string } };
  try { message = await request.json(); }
  catch { return rpc(null, { error: { code: -32700, message: "Parse error" } }); }
  if (!message || typeof message.method !== "string") {
    return rpc(null, { error: { code: -32600, message: "Invalid request" } });
  }
  const id = message.id ?? null;
  switch (message.method) {
    case "server/discover":
      return rpc(id, { result: { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } } });
    case "tools/list":
      return rpc(id, { result: { tools: [tool] } });
    case "tools/call":
      // Older installed Site plugins may still call the original collection action.
      if (message.params?.name !== tool.name && message.params?.name !== "collect_google_news") break;
      if (!(await isNewsSiteOwner())) return toolResult(id, "사이트 관리자만 뉴스 수집을 실행할 수 있습니다.", true);
      try {
        if (!env.DB) throw new Error("News database unavailable");
        const result = await runNewsCollection(env.DB, new URL(request.url).origin);
        return toolResult(id, JSON.stringify(result));
      } catch (error) {
        console.error("Scheduled news collection failed", error instanceof Error ? error.message : "Unknown error");
        return toolResult(id, "뉴스 수집 결과를 저장하지 못했습니다.", true);
      }
  }
  return rpc(id, { error: { code: -32601, message: "Method not found" } });
}
