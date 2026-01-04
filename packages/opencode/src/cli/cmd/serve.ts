import { Server } from "../../server/server"
import { cmd } from "./cmd"
import { withNetworkOptions, resolveNetworkOptions } from "../network"
import path from "path"

export const ServeCommand = cmd({
  command: "serve [cwd]",
  builder: (yargs) =>
    withNetworkOptions(yargs).positional("cwd", {
      type: "string",
      describe: "path to start opencode server in",
    }),
  describe: "starts a headless opencode server",
  handler: async (args) => {
    const opts = await resolveNetworkOptions(args)
    if (args.cwd) {
      process.chdir(args.cwd)
    }
    const server = Server.listen(opts)
    console.log(`opencode server listening on http://${server.hostname}:${server.port}`)
    await new Promise(() => {})
    await server.stop()
  },
})
