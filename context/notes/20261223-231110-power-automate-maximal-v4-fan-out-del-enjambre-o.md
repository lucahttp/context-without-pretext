---
type: Note
title: "Power Automate maximal (v4): fan-out del enjambre, olas, review y PR
  follow-up en flows (dic-2026)"
description: "# Power Automate maximal (v4): fan-out del enjambre, olas, review
  y PR follow-up en flows (dic-2026) Extensión de la Opción C Power
  Automate-first (v3) para ..."
tags:
  - power-automate
  - foundry
  - hosted-agents
  - planner
  - enjambre
  - github-connector
  - dataverse
  - v4
generated:
  by: agent:context-router
  at: 2026-12-23T23:11:10.195Z
---

# Power Automate maximal (v4): fan-out del enjambre, olas, review y PR follow-up en flows (dic-2026)

Extensión de la Opción C Power Automate-first (v3) para usar aún más Power Automate: el swarm-orchestrator de Foundry se adelgaza o desaparece y Power Automate maneja DAG, fan-out, oleadas, gate de revisión y seguimiento de PR. Foundry queda para planner opcional + repo-worker + reviewer/integrator (sandbox/razonamiento). Informe: implementacion-opcion-c-powerautomate-first.md §9 (scratch).

Flows nuevos: Flow 4 swarm-fanout (child flow o HTTP trigger; parsea plan JSON en oleadas: wave = filter(pending, item => empty(intersection(item.depends_on, doneIds))); Apply to each por oleada secuencial y Apply to each por subtarea con Concurrency=3 → HTTP Entra a repo-worker Hosted Agent /invocations?api-version=v1 con subtarea, repo, branch, budget, run_id, subtask_id; registra en Dataverse/SharePoint subtask_runs queued→running; Do until con Delay 30-60s hasta que la oleada esté done|failed, timeout 45min, reintentos con tope, ciclo en depends_on → Terminate). Flow 5 worker-callback (HTTP request trigger URL SAS en Key Vault; valida secreto + run_id/subtask_id; upsert subtask_runs status/branch/diff_url/tests_ok/cost_usd/summary; responde 200 rápido). Flow 6 wave-review (al cerrar oleada: diff consolidado + acceptance → HTTP Entra a Hosted Agent reviewer con contexto fresco o Copilot Studio evaluador Execute Agent and wait → verdict pass|fail; fail → re-dispatch fix con tope max_rounds=2; pass → siguiente oleada; costo>umbral → Approval). Flow 7 integrate-pr (GitHub connector Create a pull request/Add comment/labels/reviewers o HTTP Entra a GitHub; descripción con resumen, subtareas, tests, costo, walkthrough; luego callback Flow 2 o write-back). Flow 8 pr-followup (GitHub connector triggers PR opened/review comment added/issue comment/check failed; filtra label agent:managed y autor != bot; comentario/CI fallido → repo-worker con pr_number, branch, feedback, max_rounds → callback → comentar en PR; agotado → Planner Blocked + Teams). Flow 9 reporting (Recurrence → Dataverse/SharePoint runs+subtask_runs → Copilot Studio report-writer Execute Agent and wait → Adaptive Card/Outlook). Flow 10 teams-dispatch opcional (Teams trigger → Planner Create task o Flow 1/4).

Qué se mueve: plan DAG/oleadas/locks/concurrencia/reintentos/checkpoints → flows + tablas Dataverse/SharePoint (runs, subtask_runs, locks, rounds) e idempotencia run_id/subtask_id; GitHub MCP → conector GitHub + triggers; presupuesto → contador por run_id + Condition/Approval/Terminate; HITL Approvals; MCPs/plugins Power Platform y Copilot en workers sin cambios (Toolbox MCP + power-platform-skills/FlowAgent + Copilot Studio MCP).

Límites/cuándo no: configurar Concurrency del Apply to each (3) para no abrir decenas de sesiones Hosted Agent (cada sesión factura CPU/RAM); revisar límites de acciones/throughput/iteraciones del plan; workers siempre async con callback (nunca colgar HTTP esperando minutos); Do until consume acciones (Delay 30-60s, timeout de oleada); costo de orquestación crece con 20+ subtareas → volver al workflow Agent Framework para fan-out (v3); debugging/ALM de 8-10 flows + tablas; re-planificación dinámica agregando subtareas a pending y recalculando oleadas. v3 (un solo Hosted Agent orquestador + flows trigger/callback) más simple si el enjambre tiene 1-3 subtareas fijas; v4 tiene sentido si se quiere orquestación visible/editable desde Power Automate.
