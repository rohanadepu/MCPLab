# CodeModeLab

CodeModeLab studies when smaller local models benefit from writing JavaScript to orchestrate MCP tools. It compares traditional tool calling, progressive discovery, and sandboxed JavaScript against the same seeded APIs.

The reference machine is an Apple M5 MacBook Air with 24 GB unified memory. The local research runner uses Ollama. A future static replay site will read exported traces and results.

## Development

Install Node.js 24 and pnpm 11, then run:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
```

The MCP integration test starts a real stdio subprocess, discovers `get_deployment`, and validates a structured result.
