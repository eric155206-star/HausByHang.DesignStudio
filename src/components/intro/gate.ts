/** sessionStorage 的 key：同一個分頁看過就不再播 */
export const INTRO_SEEN_KEY = "hbh-intro-seen";

/**
 * 放在 <head> 的 inline script，在瀏覽器畫出第一個畫面前同步執行。
 * 條件都成立才在 <html> 加上 data-intro，CSS 才會顯示開場遮罩：
 *   1. 這個分頁還沒看過開場（sessionStorage）
 *   2. 裝置沒開「減少動態效果」（prefers-reduced-motion）
 *   3. 不是後台 /admin
 * 這樣回訪、或關掉動態的人完全不會看到遮罩閃一下。
 * 參考：Next.js 官方文件 guides/preventing-flash-before-hydration
 */
export const introGateScript = `try{if(!sessionStorage.getItem("${INTRO_SEEN_KEY}")&&!matchMedia("(prefers-reduced-motion: reduce)").matches&&!location.pathname.startsWith("/admin"))document.documentElement.setAttribute("data-intro","")}catch(e){}`;
