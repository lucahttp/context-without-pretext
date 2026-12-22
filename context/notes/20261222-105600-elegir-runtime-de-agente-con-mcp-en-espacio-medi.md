---
type: Note
title: "Elegir runtime de agente con MCP en espacio medido: matriz de decisión
  (dic-2026)"
description: "# Elegir runtime de agente con MCP en espacio medido: matriz de
  decisión (dic-2026) Tres capas que no hay que mezclar: (1) runtimes de agente
  embebibles en t..."
tags:
  - decision
  - alternativas
  - sandbox
  - mcp
  - agentes
  - shortlist
generated:
  by: agent:context-router
  at: 2026-12-22T10:56:00.179Z
---

# Elegir runtime de agente con MCP en espacio medido: matriz de decisión (dic-2026)

Tres capas que no hay que mezclar: (1) runtimes de agente embebibles en tu contenedor (OpenCode, Claude Agent SDK, Codex CLI/SDK, Gemini CLI, Cursor CLI, OpenHands, Goose, Docker Agent, Pi...); (2) plataformas gestionadas (Claude Managed Agents, OpenAI Agents API, Google Managed Agents API, Azure Foundry Hosted Agents, AWS Bedrock AgentCore, Copilot cloud, Cursor Cloud Agents); (3) frameworks para armar el loop (OpenAI Agents SDK, Claude Agent SDK, Microsoft Agent Framework, Google ADK, Strands, LangGraph, Mastra, Pydantic AI, Vercel AI SDK, Cloudflare Agents SDK).

Matriz:
- Reemplazo directo open source de la imagen de Copilot CLI con servidor HTTP/SDK, MCP y permisos por tool → OpenCode v2 (MIT): opencode serve o @opencode/sdk; correr dentro de contenedor endurecido/microVM; Basic auth sin TLS propio; Code Mode por defecto; permissions allow/deny/ask; stats de uso/contexto. Segunda: OpenHands si querés UI/plataforma.
- Máxima madurez en seguridad y multi-tenant self-hosted → Claude Agent SDK: settingSources: [], allowedTools con mcp__server__tool, dontAsk/canUseTool, sandboxSettings + contenedor endurecido/gVisor/microVM, SessionStore por tenant, OTEL + cost tracking, maxTurns. Evitar bypassPermissions y claude -p sin --bare en carpetas no confiables.
- No operar sandbox ni gateway → Claude Managed Agents (cloud o self-hosted sandbox) u OpenAI Agents API (hosted o self-hosted executor); Azure si ya estás en Azure: Foundry Hosted Agents + Toolbox MCP; AWS si ya estás en AWS: Bedrock AgentCore Runtime + Gateway + Code Interpreter; Google: Managed Agents API o Agent Runtime + Code Execution.
- Un contenedor por conversación self-hosted con UI/API/automatizaciones → OpenHands Agent Canvas (OH_CONVERSATION_RUNTIME=docker).
- Equipos de agentes YAML + MCP en contenedores + HTTP API/MCP/A2A → Docker Agent + Docker MCP Gateway (+ Docker Sandboxes).
- Automatizaciones con recetas, extensiones MCP en Docker y ACP → Goose.
- Jobs/CI con sandbox de SO → Codex SDK/exec (CUIDADO: MCP stdio no se sandboxea por defecto; envolver con codex sandbox --permission-profile) o Gemini CLI -p --sandbox (imagen v0.74+ sin npm/npx).
- Ecosistema Cursor → Cursor CLI + Cloud Agents API (VMs Ubuntu aisladas, mcpServers por run hasta 50).

Shortlist recomendada para "MCPs y herramientas en espacio medido" con control propio: (1) OpenCode v2 dentro de contenedor/microVM con permisos deny explícitos, Code Mode y MCPs de terceros aislados por gateway contenedor (Docker MCP Gateway/ToolHive) o sandbox aparte; (2) Claude Agent SDK con settingSources: [], allowedTools mcp__server__tool, sandboxSettings + contenedor endurecido, SessionStore por tenant, OTEL/cost; o Claude Managed Agents con self-hosted sandbox si no querés operar workers; (3) OpenAI Agents API con environment hosted o self_hosted según dónde vivan los MCPs.

Trampas: OpenCode API v2 experimental y sin TLS propio; ask sin cliente puede colgar sesiones headless; Claude bypassPermissions auto-aprueba MCP no listadas y no hay timeout de sesión por defecto; Claude Managed Agents beta sin ZDR/HIPAA y tool results vuelven a Anthropic; Foundry exige contrato de contenedor (8088, /readiness, /responses|/invocations|/a2a); AgentCore Gateway no aísla código; Goose autónomo por defecto; Docker Agent/Goose no son sandbox del loop. Informe completo: investigacion-alternativas-copilot-container-2026-12-22.md (scratch de la sesión).
