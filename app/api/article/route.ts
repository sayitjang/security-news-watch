import { NextRequest, NextResponse } from "next/server";
import { isGoogleNewsUrl, resolveGoogleNewsUrl } from "@/lib/article-url";

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get("url") || "";
  if (!isGoogleNewsUrl(url)) return NextResponse.json({ error: "Google 뉴스 기사 주소가 올바르지 않습니다." }, { status: 400 });
  const publisherUrl = await resolveGoogleNewsUrl(url);
  return NextResponse.redirect(publisherUrl || url);
}
