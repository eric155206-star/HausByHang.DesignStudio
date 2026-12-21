import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { IntroSplash } from "@/components/intro/IntroSplash";
import { getPublishedPosts } from "@/lib/data/posts";
import { navFor } from "@/lib/site";

/** 前台共用版型：Header ＋ 內容 ＋ Footer ＋ 首次進站的 LOGO 開場動畫。後台 /admin 不套用。 */
export default async function SiteLayout({ children }: LayoutProps<"/">) {
  // 有已發佈文章才在選單顯示「文章」
  const nav = navFor((await getPublishedPosts()).length > 0);
  return (
    <div className="flex flex-1 flex-col bg-surface">
      <Header nav={nav} />
      <main className="flex-1">{children}</main>
      <Footer nav={nav} />
      <IntroSplash />
    </div>
  );
}
