import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { IntroSplash } from "@/components/intro/IntroSplash";

/** 前台共用版型：Header ＋ 內容 ＋ Footer ＋ 首次進站的 LOGO 開場動畫。後台 /admin 不套用。 */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col bg-surface">
      <Header />
      <main className="flex-1">{children}</main>
      <Footer />
      <IntroSplash />
    </div>
  );
}
