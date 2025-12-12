import { Bus } from "@/bus"
import { BusEvent } from "@/bus/bus-event"
import z from "zod"
import { Config } from "../config/config"
import { Instance } from "../project/instance"
import { Identifier } from "../id/id"
import PROMPT_INITIALIZE from "./template/initialize.txt"
import PROMPT_REVIEW from "./template/review.txt"
import PROMPT_COMPACT from "./template/compact.txt"

export namespace Command {
  export const Default = {
    INIT: "init",
    REVIEW: "review",
    COMPACT: "compact",
  } as const

  export const Event = {
    Executed: BusEvent.define(
      "command.executed",
      z.object({
        name: z.string(),
        sessionID: Identifier.schema("session"),
        arguments: z.string(),
        messageID: Identifier.schema("message"),
      }),
    ),
  }

  export const Info = z
    .object({
      name: z.string(),
      description: z.string().optional(),
      agent: z.string().optional(),
      model: z.string().optional(),
      template: z.string(),
      subtask: z.boolean().optional(),
      compact: z.boolean().optional(),
    })
    .meta({
      ref: "Command",
    })
  export type Info = z.infer<typeof Info>

  const state = Instance.state(async () => {
    const cfg = await Config.get()

    const result: Record<string, Info> = {}

    // Register defaults first
    result[Default.INIT] = {
      name: Default.INIT,
      description: "create/update AGENTS.md",
      template: PROMPT_INITIALIZE.replace("${path}", Instance.worktree),
    }

    result[Default.REVIEW] = {
      name: Default.REVIEW,
      description: "review changes [commit|branch|pr], defaults to uncommitted",
      template: PROMPT_REVIEW.replace("${path}", Instance.worktree),
      subtask: true,
    }

    result[Default.COMPACT] = {
      name: Default.COMPACT,
      description: "summarize session for compaction",
      template: PROMPT_COMPACT,
      compact: true,
    }

    // User commands override defaults
    for (const [name, command] of Object.entries(cfg.command ?? {})) {
      result[name] = {
        name,
        agent: command.agent,
        model: command.model,
        description: command.description,
        template: command.template,
        subtask: command.subtask,
        compact: command.compact,
      }
    }

    return result
  })

  export async function get(name: string) {
    return state().then((x) => x[name])
  }

  export async function list() {
    return state().then((x) => Object.values(x))
  }
}
