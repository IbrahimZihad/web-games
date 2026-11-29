import type { Metadata, Viewport } from "next";
import { AppProviders } from "@/components/providers";
import { CookiePreferencesProvider } from "@/components/cookie-preferences";
import { RealtimeProvider } from "@/components/realtime-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { SiteChrome } from "@/components/portal-shell";
import { JsonLd } from "@/components/json-ld";
import {
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_URL,
  SOCIAL_IMAGE,
  websiteJsonLd,
} from "@/lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Ibroo Play — Free HTML5 Browser Games",
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  category: "games",
  applicationName: SITE_NAME,
  robots: { index: true, follow: true },
  openGraph: {
    title: "Ibroo Play — Free HTML5 Browser Games",
    description: SITE_DESCRIPTION,
    url: "/",
    siteName: SITE_NAME,
    type: "website",
    locale: "en_US",
    images: [SOCIAL_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Ibroo Play — Free HTML5 Browser Games",
    description: SITE_DESCRIPTION,
    images: [SOCIAL_IMAGE],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0c0d14",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" className="h-full antialiased" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("ibroo-play:theme");if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}})()`,
          }}
        />
      </head>
      <body className="min-h-full bg-[var(--background)] text-[var(--foreground)]">
        <JsonLd data={websiteJsonLd} />
        <ThemeProvider>
          <AppProviders>
            <RealtimeProvider>
              <CookiePreferencesProvider>
                <SiteChrome>{children}</SiteChrome>
              </CookiePreferencesProvider>
            </RealtimeProvider>
          </AppProviders>
        </ThemeProvider>
      </body>
    </html>
  );
}
