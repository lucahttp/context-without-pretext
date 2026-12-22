---
type: Note
title: "Opción C Power Automate-first (v3): flows Planner→Foundry→callback (dic-2026)"
description: "# Opción C Power Automate-first (v3): flows
  Planner→Foundry→callback (dic-2026) Decisión del usuario (revierte v2): usar
  TODO lo que se pueda de Power Automa..."
tags:
  - foundry
  - hosted-agents
  - power-automate
  - planner
  - agent-framework
  - mcp
  - implementacion
generated:
  by: agent:context-router
  at: 2026-12-22T11:39:18.778Z
---

# Opción C Power Automate-first (v3): flows Planner→Foundry→callback (dic-2026)

Decisión del usuario (revierte v2): usar TODO lo que se pueda de Power Automate. Vigente: implementacion-opcion-c-powerautomate-first.md (scratch). Foundry Hosted Agents + Agent Framework siguen siendo el enjambre; Power Automate es plano de control/pegamento (Planner, Teams, Outlook, Approvals, Key Vault, SharePoint/Dataverse, Copilot Studio).

Flow 1 planner-intake: trigger conector Planner 'When a new task is created' (polling, 1 flow por plan básico; Planner Premium usa conector Dataverse 'When a row is added, modified or deleted' sobre tabla de tareas de proyecto). Get task details (Planner) → Condition bucket 'Ready for agents'/categoría → (opcional) conector Microsoft Copilot Studio 'Execute Agent and wait' con agente standard harness planner-triager que devuelve JSON repo/workflow/riesgo/brief (agentes Microsoft Copilot harness NO se pueden llamar desde el conector: usar agent flow/nodo Copilot Studio o saltar) → Compose payload PlannerTask + run_id GUID + callback_url (trigger URL de Flow 2, con SAS) + callback_secret (ambos desde Key Vault; secure inputs/outputs) → acción HTTP con Microsoft Entra ID (conexión service principal con rol Foundry Agent Consumer sobre swarm-orchestrator; audience https://ai.azure.com) a POST {FOUNDRY_PROJECT_ENDPOINT}/agents/swarm-orchestrator/endpoint/protocols/invocations?api-version=v1 → Planner Update task (bucket 'In progress', descripción con run_id) → Terminate. Scope con run-after failed → Teams post message + Outlook email + Terminate Failed. El orquestador acepta rápido y responde 200/202 (no esperar el enjambre).

Flow 2 planner-callback: trigger Request 'When an HTTP request is received' (URL con SAS = secreto; Key Vault; no loguear). Validar callback_secret (header/body) y run_id en tabla runs estado running/needs_approval (anti-falso/duplicado). Parse JSON resultado {run_id, task_id, plan_id, status done|needs_approval|blocked|failed, pr_url, summary, cost_usd, subtasks, question}. Responder 200 rápido y luego (run after) write-back: Planner Update task (releer tarea para etag; bucket In review/Done/Blocked/Waiting approval; percentComplete 100 si done), Planner Update task details o HTTP Entra a Graph (description con run_id+resumen+PR+costo, checklist por subtarea, references al PR), Teams Post adaptive card / Post message in a chat or channel, Outlook Send email (V2) al solicitante, fila en SharePoint list/Dataverse tabla runs (run_id, task_id, status, pr_url, cost_usd, duration). Aprobaciones: conector Approvals 'Start and wait for an approval' (o 'Create an approval'+'Wait for an approval'; o Teams 'Post adaptive card and wait for a response'): Approve → HTTP con Entra al orquestador POST /invocations con {run_id, decision:'approved', task_id} y el workflow retoma checkpoint; Reject → Planner bucket Blocked + Teams. Error scope → Teams/Outlook + run failed.

Flow 3 planner-sweep (Recurrence 5-15 min): Planner List tasks (o HTTP Graph con Entra); detecta bucket Ready sin dispatch en runs (evento perdido), bucket Approved/Rejected con run needs_approval (aprobación por bucket alternativa a Approvals) → llama al orquestador/child flow con misma lógica; reintentos con attempts<3; idempotencia por (task_id, etag) y run_id guardado en runs. Flows opcionales: Teams command → Planner Create task/orquestador; reporte semanal; self-service dev: workers con plugin power-automate@power-platform-skills (FlowAgent MCP) crean/editan flows en dev y se promueven por solución.

Orquestador/workers: el orquestador recibe callback_url+callback_secret+run_id+workflow+budget_usd; al terminar o necesitar aprobación hace POST callback_url con JSON resultado (timeout corto, reintentos, idempotency key run_id); no guarda secretos en logs/estado. Write-back lo hace Power Automate → el Entra Agent ID del orquestador YA NO necesita Tasks.ReadWrite.All ni Mail.Send (solo modelos/Toolbox/Key Vault si aplica). HITL: devuelve status needs_approval+question y termina turno; al volver decision=approved/rejected retoma checkpoint (Foundry State Store). Workers sin cambios: Toolbox MCP (Dataverse, Work IQ, context-router, GitHub, AI Search, Code Interpreter) + imagen con Node 22 + pac + power-platform-skills (FlowAgent) + @microsoft/copilot-studio-mcp + Copilot/Claude SDK.

Requisitos: Power Automate Premium (HTTP/HTTP con Entra, Approvals, Key Vault, conexiones service principal); entorno Power Platform dev/prod, solución con flows+variables de entorno+connection references, DLP que permita Planner/Teams/Approvals/HTTP/Key Vault/Outlook/Dataverse; Key Vault para callbackUrl y callbackSecret; canal de conexión service principal con Foundry Agent Consumer; validar límites (request trigger 120 s, timeouts HTTP; callback chico). ALM: solución exportada managed en powerplatform/solution/ del repo, Power Platform Pipelines o Azure DevOps. Límites: trigger Planner polling y sin 'changed' (Flow 3 recurrencia); conector Copilot Studio solo standard harness; callback URL con SAS sin validación Entra nativa (validar secreto+run_id o APIM delante); sandbox/metering siguen en Foundry. Orden: días 1-2 entorno+Key Vault+orquestador mínimo; días 3-5 Flow 1+2 mínimos y error path; semana 2 Flow 3, Approvals, triage Copilot Studio, runs, worker con plugins/MCPs, costos, export solución.
