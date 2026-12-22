---
type: Note
title: "Alternativas a Copilot CLI container: runtimes headless open source
  (dic-2026)"
description: "# Alternativas a Copilot CLI container: runtimes headless open
  source (dic-2026) OpenCode v2 (MIT, anomalyco/opencode, 2.4.x): la alternativa
  open source más..."
tags:
  - alternativas
  - opencode
  - claude-agent-sdk
  - codex
  - openhands
  - goose
  - docker-agent
  - mcp
generated:
  by: agent:context-router
  at: 2026-12-22T10:55:56.606Z
---

# Alternativas a Copilot CLI container: runtimes headless open source (dic-2026)

OpenCode v2 (MIT, anomalyco/opencode, 2.4.x): la alternativa open source más simétrica a ghcr.io/github/copilot-cli. opencode serve [--hostname --port 4096] levanta HTTP headless con OpenAPI 3.1 (/api/session, /api/session/{id}/prompt, /api/event SSE, /api/mcp, /api/permission, /api/experimental/session/{id}/context/usage, session stats, usage limits). Basic auth obligatoria (usuario opencode, password por env; sin TLS propio). @opencode/client habla por HTTP; @opencode/sdk corre in-process sin listener (OpenCode.create()). MCP: mcp.servers en opencode.jsonc, type local (stdio: command, cwd, environment con {env:VAR}, disabled, timeout, protocol, pool) o remote (Streamable HTTP, headers, oauth PKCE/CIMD/DCR). Code Mode por defecto: tools agrupadas como tools.<server>.<tool>(...); codemode:false expone tools nativas. Permisos: reglas ordenadas {action, resource, effect allow|deny|ask}, última que matchea gana, sin match = ask; acciones shell, external_directory, <server>_<tool>, opencode_list_mcp_resources, opencode_read_mcp_resource, execute (deny apaga Code Mode). No trae sandbox de SO: correr dentro de contenedor endurecido o microVM. Timeouts MCP: startup 30s, catalog 30s, execution 12h por defecto.

Claude Agent SDK (TS/Python): no es daemon HTTP; cada query() lanza subproceso claude dueño de shell, cwd y transcripts JSONL. 1 GiB RAM/5 GiB disco/1 CPU por agente como base. MCP via mcpServers (stdio, HTTP/SSE, SDK MCP in-process); tools mcp__<server>__<tool> requieren permiso explícito en allowedTools (mcp__github__* o mcp__db__query). Modos default, acceptEdits, plan, dontAsk (deniega todo lo que pediría aprobación; ideal headless), auto (clasificador), bypassPermissions (solo aislado); canUseTool. sandboxSettings programático (sandbox-runtime OS-level: bubblewrap Linux, Seatbelt macOS; network allowlist por proxy). Receta contenedor de Secure Deployment: --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs --network none --memory 2g --cpus 2 --pids-limit 600 --user 1000:1000, código RO, proxy por Unix socket; gVisor o Firecracker+vsock. Multi-tenant: settingSources: [] (no cargar settings/hooks/.mcp.json del proyecto), CLAUDE_CONFIG_DIR por tenant, CLAUDE_CODE_DISABLE_AUTO_MEMORY=1, cwd por tenant, SessionStore por tenant, egress por tenant. OTEL, cost tracking por sesión, maxTurns (sin timeout de sesión por defecto). Cookbook Docker/Modal/K8s. claude -p sin --bare ejecuta hooks y MCP del proyecto aunque la carpeta no sea confiable.

OpenAI Codex: codex exec (read-only por defecto; --sandbox workspace-write; danger-full-access solo aislado). SDK @openai/codex-sdk (TS) y openai-codex (Python): startThread/resumeThread, presets read_only/workspace_write/full_access, configOverrides con perfiles de permisos (default_permissions, permissions.<perfil>.filesystem). app-server expone harness por JSON-RPC (stdio, Unix socket, WebSocket experimental con --ws-auth capability-token o bearer firmado; threads/turns); una doc lo marca experimental/no producción → usar exec/SDK. codex mcp-server eliminado. MCP en config.toml [mcp_servers.<name>] stdio/HTTP OAuth; CAVEAT: el harness NO sandboxea el comando MCP stdio por defecto; envolver con codex sandbox --permission-profile; MCP de proyecto solo en proyectos confiables (--trust).

Gemini CLI (Apache-2.0): headless gemini -p con salida JSON (response, stats, error) o JSONL (init/message/tool_use/tool_result). Extensiones gemini-extension.json con mcpServers, excludeTools, hooks, skills. Sandbox -s/GEMINI_SANDBOX=true|docker|podman|sandbox-exec|runsc|lxc con imagen propia; desde v0.74 (dic-2026) la imagen sandbox quita npm/npx → MCP con npx falla salvo imagen derivada; sandbox off por defecto salvo --yolo. No es servidor multisesión.

Cursor: CLI agent -p (headless), MCP en .cursor/mcp.json, agent sandbox enable/run (sandbox local). Cloud Agents API v1 beta pública: VMs Ubuntu aisladas, mcpServers por run hasta 50 (http/sse/stdio; stdio dentro de la VM con env), entorno con Dockerfile (.cursor/environment.json), MCP de equipo con OAuth por usuario.

OpenHands (MIT, Agent Canvas v1.48): UI + Agent Server API; backend local/Docker/VM/Modal/K8s/Cloud. OH_CONVERSATION_RUNTIME=docker (o SELECTABLE=1): cada conversación lanza su propio contenedor con Agent Server interno, OH_SECRET_KEY, API key de sesión, persistencia y workspace propios; suspensión automática. MCP full en Canvas (Customize > MCP Servers, SSE/SHTTP/stdio, credenciales cifradas), SDK (mcp_config), Cloud; cambios aplican solo a conversaciones nuevas. Automatizaciones; agentes ACP.

Goose (AAIF/Linux Foundation, Apache-2.0): headless goose run -t o --recipe YAML (extensions con available_tools por extensión, response schema, retry, sub-recipes). Extensiones = MCP stdio o Streamable HTTP; --container corre extensiones dentro de Docker. goose acp = servidor ACP por stdio. Modos de permiso: Completely Autonomous (default), Manual Approval, Smart Approval, Chat Only + permisos por tool. No es multi-tenant por sí mismo.

Docker Agent (docker/docker-agent, ex cagent): agentes YAML con sub_agents, max_iterations, skills y toolsets filesystem, shell, memory, tasks, fetch, script, api, openapi, rag, lsp, model_picker y mcp. MCP: ref: docker:<name> vía Docker MCP Gateway (recomendado, contenedores), local stdio, remoto HTTP/SSE, allowlist por tool. Interfaces: TUI, CLI headless, HTTP API server (POST /api/sessions/:id/agent/:agent SSE), MCP mode (docker agent serve mcp ./agent.yaml, stdio o --http con --auth-token), A2A; publicar en OCI registries. Confirmación de tools y MCP containerizado; no es sandbox del agente.

Otros: Pi (terminal + SDK, MCP, sin aprobación por tool por defecto; container obligatorio), Cline CLI/Qwen Code/Kilo Code/Amp (MCP y approvals variables), OpenClaw/Hermes no aptos como runtime multi-tenant medido.
