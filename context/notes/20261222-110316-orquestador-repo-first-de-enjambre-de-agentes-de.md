---
type: Note
title: "Orquestador repo-first de enjambre de agentes desde Planner/Jira: diseño
  (dic-2026)"
description: "# Orquestador repo-first de enjambre de agentes desde
  Planner/Jira: diseño (dic-2026) Patrón: el tablero es el plano de control, el
  repo es la fuente de verd..."
tags:
  - orquestador
  - enjambre
  - planner
  - jira
  - archon
  - symphony
  - sandbox
  - mcp
generated:
  by: agent:context-router
  at: 2026-12-22T11:03:16.850Z
---

# Orquestador repo-first de enjambre de agentes desde Planner/Jira: diseño (dic-2026)

Patrón: el tablero es el plano de control, el repo es la fuente de verdad de cómo se trabaja (roles, prompts, workflows, allowlist MCP/tools, presupuestos en .swarm/ o .archon/workflows/), y el orquestador es un servicio chico con estado durable. Cada tarea se convierte en un DAG de subtareas; cada agente corre en su sandbox/worktree con allowlist de MCP/tools y presupuesto; se verifica, revisa, integra y se devuelve el resultado al tracker (comentario/transición Jira, tarea Planner actualizada, PR).

Componentes: Ingress (webhooks firmados /webhooks/planner|jira|github, CLI; dedupe por source+taskId+versión/etag; 202 asincrónico) → State store (SQLite WAL o Turso/Postgres: tasks, runs, steps, leases, budgets, events; estados received→planned→running→verifying→reviewing→ready→pr_opened→done|blocked|failed) → Planner agent (lee repo+tarea, produce DAG JSON con subtareas, acceptance, files_locked, depends_on, budget) → Worker launcher (worktree swarm/<task>/<subtask> + sandbox por worker; runtime OpenCode serve / Claude Agent SDK / Copilot headless / Codex) → Verifier (tests/CI en limpio) y Reviewer independiente con contexto fresco (spec vs diff, seguridad, calidad; max N rondas de fix) → Integrator (merge de ramas, resuelve conflictos, PR, walkthrough) → Medidor (presupuesto por tarea/worker: tokens, USD, tiempo, CPU, tool calls, egress; reserva antes de lanzar, corte duro al agotar, alerta 80%) → Write-back al tracker + auditoría con run_id único.

Enjambre: DAG no chat libre; sin colisiones porque el planner declara archivos por subtarea y el scheduler serializa solapamientos (patrón swarm-coordinator); oleadas por depends_on; concurrencia configurable (2-4 workers por tarea, 3 tareas simultáneas); puertas humanas (presupuesto agotado, decisión de alcance/schema, review de PR, merge); artefactos plan.json/summary.md/diff.patch/usage.json; leases con vencimiento para no duplicar tras reinicio; kill switch.

Aislamiento/medición: microVM preferido (Docker Sandboxes sbx / Cloudflare Container / E2B / Vercel / Sprites) o contenedor endurecido (--cap-drop ALL --read-only --pids-limit --user, sin home del host); MCP gateway fuera del sandbox con allowlist estática por rol y secretos/OAuth en host/proxy; MCPs de terceros en contenedor propio (Docker MCP Gateway/ToolHive); egress allowlist (API modelo, registry, MCP permitido, tracker); presupuesto y auditoría. Cuerpo de la tarea y salidas de tools son input no confiable (prompt injection).

Opciones existentes:
- Archon (coleam00/Archon, MIT, self-hosted SQLite/Postgres): YAML en .archon/workflows/; worktree por run; triggers nativos: schedules, GitHub (issues/PR/labels/checks), Standard Webhooks v1 HMAC (cualquier servicio que firme) + plugins Slack/GitHub forge; pack SDLC intake→build queue→review→merge queue→PR; attention items; costo y log por run; corre Claude Code, Codex y Pi. No trae adapter Planner/Jira (relay que firme Standard Webhooks), no aísla en contenedores (worktrees), sin gateway MCP propio. Base más cercana para arrancar.
- oh-my-symphony (cskwork/oh-my-symphony, Apache-2.0, Python 3.12+): fork de Symphony; WORKFLOW.md + tickets Markdown kanban/*.md en el repo o trackers Linear/Jira; leases/retry/pause/budget en SQLite WAL; worktree por ticket; backends Codex, Claude Code, Gemini, Antigravity, Kiro, OpenCode, Pi, Prime Agent o cualquier agente ACP; verify por lane; TUI+web+API. Aislamiento = git worktree, NO contenedores → envolver en sandbox.
- OpenAI Symphony (openai/symphony, Apache-2.0): SPEC.md + Elixir ref; Linear → un agente por tarea, proof of work (CI, review, walkthrough), merge seguro; preview para entornos confiables; fuente de diseño.
- OpenHands Automations (Agent Canvas MIT): schedule o evento webhook (GitHub, Jira DC, Bitbucket DC, Azure DevOps en Enterprise; custom webhooks HMAC-SHA256 en Canvas); cada run = conversación en contenedor propio (runtime Docker); MCP por backend. Un evento = una conversación, no enjambre DAG; event automations requieren backend público. Buen executor o primer paso.
- GoogleCloudLabs/swarm-coordinator (experimental, Antigravity): tickets de GitHub Issues/Markdown en repo/tracker externo; 6 gates (plan con archivos bloqueados, tests primero, build, review independiente, merge, cleanup); paraleliza sin solape; tablero/scorecard. Inspiración para planner con locks.
- Vibe Kanban/Paseo/Agent Orchestrator/Gas Town/Claude Squad/Emdash: locales/escritorio, no servicio con triggers de tracker.

Recomendación: Camino A (rápido): Archon self-hosted + relay Planner/Jira→Standard Webhooks→binding de Archon + workflow en repo + pack SDLC; agregar sandbox y MCP gateway alrededor. Camino B (control total): orquestador propio TS/Node 22 + SQLite/Turso + Hono/Fastify + zod, con runtime OpenCode serve o Claude Agent SDK y sandbox por worker. Camino C: oh-my-symphony + wrapper sandbox + relay Planner. Camino D: OpenHands Automation como primer paso (1 agente por evento). MVP: 1 trigger → 1 repo → plan + 2 workers + review → PR → comentario de vuelta; sin auto-merge; medir costo/tiempo por tarea. Informe: diseno-orquestador-enjambre-repo-planner-jira.md (scratch de la sesión).
