import type { Metadata } from "next";

import { BrandLink } from "@/components/brand-link";
import { SiteNav } from "@/components/shell/site-nav";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Chessed", template: "%s | Chessed" },
  description:
    "Review your chess games with Stockfish in your browser, then practice the moves you missed.",
  icons: { icon: "/icon.png" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <div className="site-shell">
          <a href="#content" className="button skip-link">
            Skip to content
          </a>
          <header className="site-header">
            <BrandLink />
            <SiteNav />
          </header>
          <div id="content" tabIndex={-1} className="site-content">
            {children}
          </div>
          <footer className="site-footer">
            <p>
              This page is powered by{" "}
              <a
                href="https://github.com/Clariity/react-chessboard"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="react-chessboard project (opens in a new tab)"
              >
                react-chessboard
              </a>
              ,{" "}
              <a
                href="https://github.com/jhlywa/chess.js/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="chess.js project (opens in a new tab)"
              >
                chess.js
              </a>{" "}
              and{" "}
              <a
                href="https://github.com/nmrugg/stockfish.js"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Stockfish.js project (opens in a new tab)"
              >
                Stockfish.js
              </a>
              .
            </p>
          </footer>
        </div>
      </body>
    </html>
  );
}
