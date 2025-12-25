import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI 绘图助手",
  description: "使用 AI 生成精美图像",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased font-sans">
        {children}
      </body>
    </html>
  );
}
