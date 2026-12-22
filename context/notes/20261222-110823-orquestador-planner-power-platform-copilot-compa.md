---
type: Note
title: "Orquestador Planner + Power Platform/Copilot: comparativa y
  recomendación (dic-2026)"
description: "# Orquestador Planner + Power Platform/Copilot: comparativa y
  recomendación (dic-2026) Requisitos: trigger inicial = tarea en Microsoft
  Planner; workers nece..."
tags:
  - orquestador
  - planner
  - power-automate
  - copilot-studio
  - foundry
  - archon
  - comparativa
generated:
  by: agent:context-router
  at: 2026-12-22T11:08:23.458Z
---

# Orquestador Planner + Power Platform/Copilot: comparativa y recomendación (dic-2026)

Requisitos: trigger inicial = tarea en Microsoft Planner; workers necesitan MCPs y plugins de Power Platform y Copilot; comparar todos los caminos.

Trigger Planner (realidad): Graph Planner API solo planes básicos (premium no expuestos), etags con If-Match; change notifications Graph para planner/tasks NO confiables (no recurso soportado); permisos contradictorios entre docs (validar tenant: delegado/usuario de servicio o Power Automate). Camino práctico: Power Automate trigger 'When a new task is created' (polling, un flow por plan, sin trigger de 'task changed') → filtro bucket/etiqueta → acción HTTP al orquestador con planId, taskId, bucket, title, createdBy (o 'When HTTP request is received' si se invoca desde afuera); el orquestador re-lee task+details por Graph; write-back por callback a flow 'When HTTP request is received' → Planner Update task/Teams, o PATCH Graph con último etag; reconciliación con poll programado y dedupe por taskId+etag. HTTP request trigger de Power Automate expira a los 120 s: el flow dispara y sigue.

Opciones comparadas:
A) Power Automate como orquestador (+ conector Microsoft Copilot Studio 'Execute Agent and wait' para agentes standard harness; 1400+ conectores, approvals, DLP): excelente trigger/write-back/negocio, mal orquestador de enjambre de código (sin worktrees, sandbox, DAG ni presupuesto de tokens; polling; límites).
B) Copilot Studio multi-agente (child agents + connected agents Foundry/M365 Agents SDK/A2A; MCP tools; expuesto como MCP/A2A en preview; canales Teams/M365): gran orquestador de negocio y front; no edita repos ni abre PRs por sí mismo (solo vía GitHub MCP u otros agentes), delegación por descripción de un nivel, sin DAG determinístico; MCP/A2A server preview atado a Microsoft Copilot harness; créditos/capacidad Copilot Studio.
C) Foundry Hosted Agents + Microsoft Agent Framework 1.0 (open source, .NET/Python, abril 2026): Hosted Agents = tu contenedor en infra gestionada, sandbox VM aislado por sesión con FS persistente, contrato HTTP puerto 8088 /readiness y /responses|/invocations|/activity/messages|/a2a, Toolbox MCP endpoint (Code Interpreter, Web Search, Azure AI Search, MCP servers, OpenAPI, A2A), egress fuera del agente, identidad fuera del sandbox, idle timeout 2min-4h. Agent Framework: agents con MCP/A2A, workflows en grafo con checkpointing, fan-out/fan-in, HITL, orquestaciones sequential/concurrent/handoff/group chat/magentic. Contra: lógica repo-first (worktrees, PRs, merge queue) la programás vos (o metés Copilot CLI/Claude Code en el contenedor); plugins power-platform-skills apuntan a Copilot CLI/Claude Code. Buen camino Microsoft end-to-end.
D) Archon self-hosted (MIT, SQLite/Postgres): workflows YAML en .archon/workflows/, pack SDLC intake→build queue→review→merge queue→PR, worktree por run, triggers schedules/GitHub/Standard Webhooks v1 HMAC, attention items, costo y log por run, corre Claude Code/Codex/Pi. Contra: sin adapter Planner/Jira (relay Power Automate→Standard Webhooks), sin sandbox por worker (worktrees; envolver en sbx/contenedor/microVM), allowlist MCP por config de cada CLI. Mejor base MVP para enjambre repo-first.
E) Orquestador propio (TS o .NET Agent Framework) con worker GitHub Copilot CLI headless (ghcr.io/github/copilot-cli + SDK mode:empty, mcpServers, availableTools/excludedTools, sessionIdleTimeoutSeconds, sessionFs, token GitHub por sesión) o Claude Agent SDK/OpenCode: sandbox por worker (sbx/microVM/Cloudflare/E2B), worktree, MCP gateway con allowlist por rol y secretos fuera, presupuesto tokens/USD/tiempo/CPU/tool calls con corte, auditoría run_id, registro Agent 365/Entra Agent ID. Control total, MVP 1-2 semanas + operación.
F) oh-my-symphony (tickets Markdown en repo o Jira/Linear, leases SQLite, worktrees, 8 backends/ACP, sin sandbox ni Planner nativo) y OpenHands Automations (webhook HMAC/schedule → 1 contenedor por conversación, sin enjambre DAG). Symphony (OpenAI) = SPEC + Elixir, Linear-first, preview.

Recomendación: Fase 1 (MVP) = Planner (Power Automate trigger polling) → relay que firma Standard Webhooks → Archon self-hosted → workflow YAML en repo → workers Claude Code o GitHub Copilot CLI headless (imagen derivada con Node 22 + pac + plugins power-platform-skills + MCPs Dataverse/Copilot Studio/Work IQ/context-router/GitHub) dentro de sbx/contenedor/microVM, verify+review+PR → write-back por callback a Power Automate/Graph; secretos en host/proxy; Agent 365/Entra Agent ID para gobernanza. Fase 2 si es producto: orquestador propio (o Agent Framework) con sandbox y presupuesto por worker. Si el enjambre es de negocio (no código): Power Automate + Copilot Studio multi-agente con MCPs Dataverse/Work IQ/conectores. Si la empresa exige Foundry/Azure: Hosted Agents + Agent Framework + Toolbox MCP. Informe completo: comparativa-orquestador-planner-powerplatform-copilot.md (scratch de la sesión).
