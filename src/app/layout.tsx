import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { ThemeProvider } from "@/hooks/use-theme";
import { ThemedToaster } from "@/components/themed-toaster";
import { AppBackground } from "@/components/app-background";
import { DEFAULT_MODE, MODE_STORAGE_KEY, MODES } from "@/lib/themes";

// BoardUI type system: Inter for the whole ramp, JetBrains Mono for code.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  variable: "--font-mono-source",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    ...metadata,
    description: t("description"),
  };
}

const metadata: Metadata = {
  title: {
    default: "SaleSkip",
    template: "%s — SaleSkip",
  },
  robots: {
    index: false,
    follow: false,
  },
  icons: {
    icon: [{ url: "/icon" }],
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  // Lets env(safe-area-inset-*) resolve to the notch / home indicator
  // insets, so the shell's safe-area padding takes effect.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  colorScheme: "light dark",
};

// Inline boot script — runs before React hydrates so the user's
// chosen mode (data-mode) is on the <html> element before first
// paint. Without this every page load flashes the server-rendered
// default for a frame before the React tree mounts and applies the
// picked value.
//
// Kept dependency-free (no imports, no JSX) — must be a string the
// browser can run as a single <script>. Knowledge of valid ids is
// sourced from the MODES constant so adding one doesn't silently
// break the boot path.
const THEME_BOOT_SCRIPT = `
(function(){
  var d = document.documentElement;
  try {
    var MODE_KEY = ${JSON.stringify(MODE_STORAGE_KEY)};
    var MODE_DEFAULT = ${JSON.stringify(DEFAULT_MODE)};
    var MODES = ${JSON.stringify(MODES)};
    var savedMode = localStorage.getItem(MODE_KEY);
    d.dataset.mode = MODES.indexOf(savedMode) !== -1 ? savedMode : MODE_DEFAULT;
  } catch (_e) {
    d.dataset.mode = ${JSON.stringify(DEFAULT_MODE)};
  }
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();

  return (
    <html
      lang={locale}
      data-mode={DEFAULT_MODE}
      className={`${inter.variable} ${mono.variable} h-full antialiased`}
      // The `theme-boot` script below rewrites `data-mode` on <html>
      // from localStorage before React hydrates, so for any non-default
      // choice the client DOM intentionally differs from the
      // server-rendered default. suppressHydrationWarning silences the
      // expected mismatch — it only applies to this element's own
      // attributes, so genuine mismatches in children still surface.
      suppressHydrationWarning
    >
      <head>
        <Script
          id="theme-boot"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }}
        />
      </head>
      {/* Transparent so the fixed AppBackground below can paint the page
          ground; that layer carries its own solid fallback colour. */}
      <body className="min-h-full bg-transparent text-foreground font-sans">
        {/* Messages are supplied per route group ((dashboard) full catalogue,
            (auth)/join only their namespaces) so /login doesn't ship all of
            them. This provider only carries locale/formatting context. */}
        <NextIntlClientProvider messages={{}} locale={locale}>
          <ThemeProvider>
            <AppBackground />
            {children}
            <ThemedToaster />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
