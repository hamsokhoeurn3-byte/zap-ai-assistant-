import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ZAP AI Assistant",
  description: "AI work assistant for ZAP operations"
};

const themeInitScript = `
(function() {
  try {
    var saved = localStorage.getItem('zap_ai_theme');
    var isLight = saved === 'light';
    document.documentElement.classList.toggle('dark', !isLight);
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
