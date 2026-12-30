// 「先 ping 联通、再跑三条协议」的编排（批次 O；PRD 裁决 D16）。
//
// 两个**必须在同一处**满足的性质：
//
// 1. **第二步只从第一步的成功里起飞** ⇒ 「未联通时上游零模型调用」是构造性成立，
//    而不是靠 UI 把行藏起来。任何「两个 effect 各盯一个 mutation 状态」的写法都会破坏它：
//    那样的下一步是由**状态推导**的，不是由**序列**保证的。
// 2. **一次打开 = 恰好 1 个 ping + 1 个 test**（dev 与生产一致）。本 hook 挂在
//    `ProviderTestDialog` 上 —— 那个组件在**页面加载时**就已挂载（`open=false`），
//    用户开弹窗是**依赖变化触发的 update**。React 的 StrictMode 只在**挂载**时做
//    mount→unmount→mount 双调用，不对 update 双调用，故 `!open` 的那两次 body 都直接早退、
//    一个请求都不发。
//
//    ⚠ 别把本 hook 挪进「随 open 才挂载」的子树里（例如原来的 `{open && <TestRun/>}`）——
//    那样挂载即双调用，dev 下会变成 2 个 ping + 2 个 test（= 6 条真实模型调用，花 provider 的钱）。
//    探针里「ping 恰 1 次、test 恰 1 次」这条断言就是这条前提的证伪器。
//    （这条**反转**了 implement.md 里「dev 双调用不修」的旧记录：旧记录否掉的是「用 ref 挡第二发」
//     这种掩盖式修法 —— 它确实会与重测按钮打架。正解是把**触发点**从「子树挂载」换成
//    「open 跃迁」，于是不需要挡任何东西。）
//
// ticket 仍然必需（关窗 / 重测 / 迟到的响应三种情况下，唯一正确的机制就是「结果只在仍是当前轮
// 时才被采用、才允许发下一个请求」）：closing 或 restart 都会让 ticket 失效。
import { useCallback, useEffect, useRef, useState } from "react";
import { usePingProvider } from "./use-ping-provider";
import { useTestProvider } from "./use-test-provider";
import { useProviderCredits } from "./use-provider-credits";
import { INITIAL_PHASE, type TestRunPhase } from "../provider-test-state";
import type { ProviderCreditsOutput, ProviderPingResult } from "../types";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}

export type CreditsState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; data: ProviderCreditsOutput };

export interface ProviderTestRun {
  phase: TestRunPhase;
  credits: CreditsState;
  /** 重跑整轮两步（可传入用户指定的新 model）。 */
  restart: (overrideModel?: string) => void;
}

/** 相位 + 它属于哪一轮（`key`）。两者一起存，才能在渲染期判断「这个相位还作数吗」。 */
interface PhaseSlot {
  key: string;
  phase: TestRunPhase;
  credits: CreditsState;
}

export function useProviderTestRun(
  open: boolean,
  providerId: number | null,
  options: { category?: "all" | "chat"; initialModel?: string } = {},
): ProviderTestRun {
  const ping = usePingProvider();
  const test = useTestProvider();
  const creditsMut = useProviderCredits();
  const category = options.category ?? "all";
  const [slot, setSlot] = useState<PhaseSlot>({
    key: "",
    phase: INITIAL_PHASE,
    credits: { kind: "idle" },
  });
  const [runSeq, setRunSeq] = useState(0);
  const modelRef = useRef<string | undefined>(options.initialModel);
  const ticketRef = useRef(0);

  const { mutateAsync: pingAsync } = ping;
  const { mutateAsync: testAsync } = test;
  const { mutateAsync: creditsAsync } = creditsMut;

  const runKey = open && providerId !== null ? `${providerId}#${runSeq}` : "";
  const phase = slot.key === runKey ? slot.phase : INITIAL_PHASE;
  const credits: CreditsState = slot.key === runKey ? slot.credits : { kind: "idle" };

  useEffect(() => {
    if (!open || providerId === null) {
      setSlot({ key: "", phase: INITIAL_PHASE, credits: { kind: "idle" } });
      return;
    }
    const key = `${providerId}#${runSeq}`;
    const putPhase = (next: TestRunPhase) => {
      setSlot((prev) => ({
        key,
        phase: next,
        credits: prev.key === key ? prev.credits : { kind: "idle" },
      }));
    };
    const putCredits = (next: CreditsState) => {
      setSlot((prev) => (prev.key === key ? { ...prev, credits: next } : prev));
    };
    const ticket = ++ticketRef.current;
    const alive = () => ticketRef.current === ticket;

    setSlot({ key, phase: { kind: "pinging" }, credits: { kind: "idle" } });

    void (async () => {
      let stage: "ping" | "test" = "ping";
      let pingResult: ProviderPingResult | null = null;
      try {
        const pingOut = await pingAsync(providerId);
        if (!alive()) {
          return;
        }
        pingResult = pingOut.ping;
        const reachable = pingResult;
        if (!reachable.reachable) {
          putPhase({ kind: "skipped", ping: reachable });
          return;
        }

        // 连通后并发查询可用 Credit 余额（旁路只读，失败不影响协议探活）
        putCredits({ kind: "loading" });
        void creditsAsync(providerId)
          .then((data) => {
            if (alive()) {
              putCredits({ kind: "done", data });
            }
          })
          .catch(() => {
            if (alive()) {
              putCredits({
                kind: "done",
                data: {
                  success: true,
                  supported: false,
                  reason: "Credit balance check unavailable.",
                },
              });
            }
          });

        putPhase({ kind: "probing", ping: reachable });
        stage = "test";
        const selectedModel = modelRef.current?.trim() || undefined;
        const testOut = await testAsync({
          id: providerId,
          category,
          ...(selectedModel ? { model: selectedModel } : {}),
        });
        if (!alive()) {
          return;
        }
        putPhase({
          kind: "ready",
          ping: reachable,
          model: testOut.model,
          timeoutMs: testOut.timeoutMs,
          probes: testOut.probes,
        });
      } catch (error) {
        if (!alive()) {
          return;
        }
        putPhase({
          kind: "failed",
          ping: stage === "test" ? pingResult : null,
          message: messageOf(error),
        });
      }
    })();

    return () => {
      ticketRef.current++;
    };
  }, [open, providerId, runSeq, category, pingAsync, testAsync, creditsAsync]);

  const restart = useCallback((overrideModel?: string) => {
    if (overrideModel !== undefined) {
      modelRef.current = overrideModel;
    }
    setRunSeq((n) => n + 1);
  }, []);

  return { phase, credits, restart };
}
