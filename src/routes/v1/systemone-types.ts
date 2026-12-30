// TypeSafe AI Jev (System One) 入站请求校验 Schema（Wave 4：12-29-reasoning-model-jev-adaptation）。
import { z } from "zod";

const systemOneQuestionSchema = z
  .object({
    type: z.enum(["noul", "choice", "score"]),
    instructions: z.string().min(1),
  })
  .passthrough();

export const systemOneInputSchema = z
  .object({
    model: z.string().min(1),
    state: z.union([
      z.string(),
      z.record(z.string(), z.unknown()),
      z.array(z.unknown()),
    ]),
    questions: z
      .record(z.string().min(1), systemOneQuestionSchema)
      .refine((q) => Object.keys(q).length > 0, {
        message: "At least one question is required",
      }),
    stream: z.boolean().optional(),
  })
  .passthrough();
