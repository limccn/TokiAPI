// 首登赠金到账引导弹窗（09-16-first-login-welcome）。
//
// 职责：新用户首次进入应用时告知「赠金已到账 + 金额」，并给出下一步动作（创建 API Key）。
// 展示条件（不满足即不渲染任何东西）：
//   - 服务端 pending=true 且金额非空（无赠金流水 / 赠金开关关闭 / 存量用户 / 发放失败 → 不弹）
//   - 查询未就绪（isPending）或失败（isError）→ 静默不渲染：首登提示不是关键路径，
//     不值得把用户挡在错误提示前
//   - 本地已关闭（乐观关闭）→ 立即消失，不等网络
//
// 三条关闭路径（主按钮 Create API key / 次按钮 Later / Esc·遮罩·X → onOpenChange(false)）
// **都**写服务端已读标记（AC3）。标记写入失败也照样关闭（R6）：重复提示一次远好于把用户卡住。
import { useState } from "react";
import { Wallet } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { formatUsd } from "@/lib/format";
import { useMarkWelcomeSeen } from "@/modules/onboarding/hooks/use-mark-welcome-seen";
import { useOnboarding } from "@/modules/onboarding/hooks/use-onboarding";

export function WelcomeDialog() {
  const navigate = useNavigate();
  const { data, isPending, isError } = useOnboarding();
  const markSeen = useMarkWelcomeSeen();
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || isPending || isError) {
    return null;
  }

  const welcome = data?.welcome;
  if (!welcome?.pending) {
    return null;
  }
  const bonusAmount = welcome.bonusAmount;
  if (bonusAmount === null) {
    return null;
  }

  const close = () => {
    setDismissed(true);
    markSeen.mutate();
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) {
          close();
        }
      }}
      title="Welcome to TokiAPI"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={close}>
            Later
          </Button>
          <Button
            size="sm"
            onClick={() => {
              close();
              navigate("/keys");
            }}
          >
            Create API key
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-between rounded-md border border-border bg-background px-4 py-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Wallet className="size-3.5 text-primary" aria-hidden="true" />
            <span>Starter credit</span>
          </div>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {formatUsd(bonusAmount)}
          </p>
        </div>
        <span className="rounded-full border border-success/20 bg-success/12 px-2.5 py-0.5 text-xs font-medium text-success">
          Ready
        </span>
      </div>
    </Dialog>
  );
}
