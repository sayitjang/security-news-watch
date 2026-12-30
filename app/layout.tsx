import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "보안 뉴스 모니터",
  description: "해킹, 악성코드, 개인정보 유출 최신 뉴스를 한눈에 확인하세요.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="antialiased">{children}</body>
    </html>
  );
}
