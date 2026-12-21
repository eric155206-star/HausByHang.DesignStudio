import type { Metadata } from "next";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { NotFoundContent } from "@/components/layout/NotFoundContent";
import { getPublishedPosts } from "@/lib/data/posts";
import { navFor } from "@/lib/site";

export const metadata: Metadata = {
  title: "找不到頁面",
};

/** 完全不存在的網址：不在 (site) 版型裡，所以自己帶 Header 與 Footer。 */
export default async function NotFound() {
  const nav = navFor((await getPublishedPosts()).length > 0);
  return (
    <>
      <Header nav={nav} />
      <main className="flex-1">
        <NotFoundContent />
      </main>
      <Footer nav={nav} />
    </>
  );
}
