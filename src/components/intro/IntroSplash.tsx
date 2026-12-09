"use client";

import { useEffect, useRef } from "react";
import { INTRO_SEEN_KEY } from "./gate";
import { LOGO_VIEWBOX, MARK_BOT, MARK_MID, MARK_ROOF, WORDMARK, WORDMARK_X } from "./logo-paths";

/** 屋頂、波浪、文字的組合動畫寫在 globals.css（純 CSS，第一個畫面就開始播，不用等 JavaScript） */
const FLY_AT = 1750; // 毫秒：組合完成、開始飛進 Header 的時間點
const FLY_MS = 750;
const EASE = "cubic-bezier(0.65, 0, 0.25, 1)";

/**
 * LOGO 進站動畫（方向 C：波浪匯流）。
 * 1. 屋頂由上落下、中段波從右、下段波從左流進來組成標誌，文字由左往右展開（CSS）
 * 2. 整個標誌縮小飛進 Header 左上角的 LOGO 位置，遮罩底色同時淡掉（JavaScript，FLIP 手法）
 * 點畫面任何地方、Skip 按鈕或 Esc 可跳過。
 */
export function IntroSplash() {
  const overlayRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<SVGSVGElement>(null);
  const skipRef = useRef<() => void>(() => {});

  useEffect(() => {
    const root = document.documentElement;
    const overlay = overlayRef.current;
    const logo = logoRef.current;
    if (!root.hasAttribute("data-intro") || !overlay || !logo) return;

    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      // 無痕模式等情況存不了，不影響播放
    }

    const anims: Animation[] = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      root.removeAttribute("data-intro");
      anims.forEach((a) => a.cancel());
    };
    const fadeOut = (ms: number) => {
      const a = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: "forwards" });
      anims.push(a);
      a.onfinish = finish;
    };
    skipRef.current = () => !done && fadeOut(250);

    const fly = () => {
      const target = document.querySelector("[data-intro-target]");
      // 找不到目標，或頁面已經被捲走（目標不在畫面上），就單純淡出
      if (!target || window.scrollY > 0) return fadeOut(400);
      // 起飛時 Skip 按鈕先收起來，避免和 Menu 按鈕疊在一起
      overlay.querySelector("button")?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
      const from = logo.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      const s = to.width / from.width;
      const dx = to.left - from.left;
      const dy = to.top - from.top;
      const move = logo.animate(
        [
          { transformOrigin: "0 0", transform: "none" },
          { transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${s})` },
        ],
        { duration: FLY_MS, easing: EASE, fill: "forwards" },
      );
      const bg = getComputedStyle(overlay).backgroundColor;
      const fade = overlay.animate([{ backgroundColor: bg }, { backgroundColor: "transparent" }], {
        duration: 550,
        delay: 200,
        easing: "ease",
        fill: "forwards",
      });
      anims.push(move, fade);
      move.onfinish = finish;
    };

    // CSS 動畫從第一個畫面就開始跑；JavaScript 若比較晚載入，就扣掉已經過去的時間
    const elapsed = Number(document.timeline?.currentTime ?? 0);
    const timer = window.setTimeout(fly, Math.max(0, FLY_AT - elapsed));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && skipRef.current();
    window.addEventListener("keydown", onKey);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      anims.forEach((a) => a.cancel());
    };
  }, []);

  return (
    <div ref={overlayRef} className="intro-splash" onClick={() => skipRef.current()}>
      <svg ref={logoRef} className="intro-logo" viewBox={LOGO_VIEWBOX} aria-hidden="true">
        <path className="intro-roof" fillRule="evenodd" d={MARK_ROOF} />
        <path className="intro-mid" fillRule="evenodd" d={MARK_MID} />
        <path className="intro-bot" fillRule="evenodd" d={MARK_BOT} />
        <g transform={`translate(${WORDMARK_X} 0)`}>
          <path className="intro-text" fillRule="evenodd" d={WORDMARK} />
        </g>
      </svg>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          skipRef.current();
        }}
        className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] h-10 rounded-full border border-ink-4 px-4 text-[13px] leading-none text-ink-3"
      >
        Skip
      </button>
    </div>
  );
}
