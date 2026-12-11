// /meki 控制台三个内容页共用的页脚：注明由 tokimeki 驱动并链接到其仓库。
import { TOKIMEKI_GITHUB_URL } from "@/lib/site-links";

export function MekiFooter() {
  return (
    <footer className="mt-8 border-t pt-4 text-xs text-muted-foreground">
      Powered by{" "}
      <a
        className="underline underline-offset-2 transition-colors hover:text-foreground"
        href={TOKIMEKI_GITHUB_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        tokimeki
      </a>
    </footer>
  );
}
