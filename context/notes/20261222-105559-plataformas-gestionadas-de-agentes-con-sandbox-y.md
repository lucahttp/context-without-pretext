---
type: Note
title: "Plataformas gestionadas de agentes con sandbox y MCP: Claude, OpenAI,
  Google, Azure, AWS (dic-2026)"
description: "# Plataformas gestionadas de agentes con sandbox y MCP: Claude,
  OpenAI, Google, Azure, AWS (dic-2026) Claude Managed Agents (Anthropic, beta
  header managed-a..."
tags:
  - managed-agents
  - sandbox
  - mcp
  - agentcore
  - foundry
  - claude
  - openai
  - google
generated:
  by: agent:context-router
  at: 2026-12-22T10:55:59.236Z
---

# Plataformas gestionadas de agentes con sandbox y MCP: Claude, OpenAI, Google, Azure, AWS (dic-2026)

Claude Managed Agents (Anthropic, beta header managed-agents-2026-04-01): harness gestionado; Agent = modelo+prompt+tools+MCP servers+skills; Environment = cloud (contenedor Linux fresco por sesión con reglas de red) o self-hosted sandbox (worker propio hace ant beta:worker poll y ejecuta tool calls; la conversación, resultados de tools, skills y memory stores igual van a Anthropic). Session + events por SSE; cron con scheduled deployments; MCP tunnels (research preview) para MCPs privados; web search/fetch con allowlist de dominios. Beta, stateful, no ZDR ni HIPAA (excepto self-hosted completo bajo Legacy ZDR, pedir acceso). Self-hosted sandbox solo soporta memory_store (rechaza resources file/github_repository). Guías de plataforma: Cloudflare, Daytona, E2B, Fly Sprites, Modal, Vercel, Blaxel, GKE, AWS Lambda MicroVMs, Superserve, Namespace.

OpenAI Agents API (beta): harness Codex gestionado por OpenAI (sesiones, compactación, subagentes, reanudación). environment.type: none | openai_hosted (workspace Linux con Python, Node, CLI) | self_hosted (executor propio, tu imagen y red privada). MCP en agent.tools: HTTP con connection_origin service (OpenAI lo alcanza) o environment (desde la sesión/sandbox); stdio corre dentro del environment; allowed_tools por servidor. Usar self_hosted para MCPs en red privada.

Google Managed Agents API (Gemini Enterprise Agent Platform, preview dic-2026): harness Antigravity; API REST-first (Agents API + Interactions API); sandbox Linux aislado gestionado por agente con filesystem persistente, bash y file tools; red deshabilitada por defecto con allowlist explícita; integraciones dinámicas: APIs, MCP servers, skills del Skill Registry; uso de modelo a tarifas estándar durante preview. Separado: Agent Runtime (contenedor gestionado, IAM/VPC-SC) y Code Execution sandbox (sin red, estado hasta 14 días, archivos hasta 100 MB, <1 s).

Azure Foundry Hosted Agents: tu agente containerizado (Microsoft Agent Framework, LangGraph, código propio) en infra gestionada; contrato: puerto 8088, GET /readiness, al menos uno de POST /responses, /invocations, /activity/messages o /a2a; sandbox aislado por VM por sesión con filesystem persistente; token service e identidad fuera del sandbox. Foundry Toolbox MCP endpoint reúne Code Interpreter, Web Search, Azure AI Search, MCP servers, OpenAPI, A2A, skills; auth OAuth passthrough/identidad del agente/Entra. Egress controls aplicados fuera del agente (GA), idle timeout 2 min–4 h, memory snapshots (preview), deploy en tu AKS (preview).

AWS Bedrock AgentCore: framework-agnóstico (LangGraph, Strands, CrewAI, custom); Runtime microVM por sesión serverless con protocolo HTTP, MCP o A2A; default 2 vCPU/8 GB por sesión, cobro por consumo activo por segundo (v2 arm CPU US$0,1276/vCPU-h, mem US$0,0169/GB-h; x86 US$0,1505 + US$0,0199; baseline comprometido más barato). Gateway convierte APIs/Lambda a tools MCP y hace passthrough MCP/A2A con IAM/OAuth y búsqueda semántica: US$0,005/1k invocaciones, search US$0,025/1k, indexado US$0,02/100 tools/mes. Identity US$0,010/1k tokens (gratis vía Runtime/Gateway). Code Interpreter y Browser US$0,0895/vCPU-h + US$0,00945/GB-h; Code Interpreter en modo sandbox limita red a servicios AWS (S3) o modo público. Memory y Observability (CloudWatch) aparte. El Gateway no aísla código; el Runtime/Code Interpreter sí.

Otras: GitHub Copilot cloud sandbox (medido por vCPU-s/GiB-s), Cursor Cloud Agents (API beta con mcpServers por run), Devin, OpenHands Cloud/Enterprise.

Lectura: sin operar infra, las más alineadas con "MCPs y herramientas en espacio medido" son Claude Managed Agents (cloud o self-hosted sandbox), OpenAI Agents API (hosted o self-hosted executor), Azure Foundry Hosted Agents (tu contenedor + sandbox por sesión + Toolbox MCP) y AWS AgentCore (Runtime microVM + Gateway MCP + Code Interpreter, precios por consumo). Google Managed Agents API es la más nueva (preview) con red deny-by-default y MCP.
