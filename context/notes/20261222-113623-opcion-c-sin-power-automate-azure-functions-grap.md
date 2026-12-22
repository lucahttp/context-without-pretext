---
type: Note
title: "Opción C sin Power Automate (v2 REVERTIDA): Azure Functions + Graph API para Planner"
description: "REVERTIDA por el usuario (pidió usar todo Power Automate). Referencia de reemplazos: Azure Function Timer polling Graph + Graph PATCH write-back. La vigente es la nota 'Opción C Power Automate-first (v3)'."
tags:
  - foundry
  - hosted-agents
  - planner
  - azure-functions
  - graph-api
  - sin-power-automate
  - implementacion
generated:
  by: agent:context-router
  at: 2026-12-22T11:36:23.832Z
---

# Opción C sin Power Automate: Azure Functions + Graph API para Planner (v2 REVERTIDA)

> REVERTIDA por el usuario: pidió lo contrario («usa todo lo que puedas Power Automate»). La vigente es la nota «Opción C Power Automate-first (v3): flows Planner→Foundry→callback». Este documento queda como referencia de reemplazos si alguna vez se necesita quitar Power Automate.

Reemplaza TODO Power Automate en la Opción C (Foundry Hosted Agents + Agent Framework): trigger Planner, HTTP de entrada, write-back y notificaciones. Informe: implementacion-opcion-c-sin-powerautomate.md (scratch de la sesión).

Reemplazos: (1) Trigger 'When a new task is created' → Azure Function planner-poller con Timer trigger NCRONTAB (ej. 0 */2 * * * * cada 2 min, 6 campos con segundos), ManagedIdentityCredential → Graph token https://graph.microsoft.com/.default; GET /planner/plans/{planId}/buckets y /tasks; filtra bucket 'Ready for agents' y percentComplete<100; GET /planner/tasks/{id}/details para descripción; estado/dedupe en Azure Table Storage (plannerstate: taskId, etag, status dispatched/running/done, runId, leaseUntil, attempts); llama al Hosted Agent con token https://ai.azure.com/.default y rol Foundry Agent Consumer (agente o proyecto) a POST {project_endpoint}/agents/swarm-orchestrator/endpoint/protocols/invocations?api-version=v1; luego PATCH /planner/tasks/{id} con If-Match para mover a bucket 'In progress' (marca dispatch y evita re-dispatch). Responder y no esperar al enjambre. (2) HTTP con Entra/APIM → la misma Function; APIM opcional para cuotas. (3) Callback flow → Graph PATCH directo desde el orquestador con su Entra Agent ID (hosted agent token service: GET $IDENTITY_ENDPOINT?resource=https://graph.microsoft.com&api-version=2019-08-01 header X-IDENTITY-HEADER: $IDENTITY_HEADER). PATCH /planner/tasks/{id} (bucketId, percentComplete, priority, appliedCategories) y /details (description, checklist, references con plannerExternalReference para link al PR, previewType automatic) con If-Match del etag correspondiente (task y details tienen etags distintos); 412 → re-leer y reintentar; 409 → tarea borrada. (4) Teams notification → opcional: Graph sendMail app-only Mail.Send desde buzón de servicio o ACS Email; o publicar el Hosted Agent en Teams/M365 vía canal Activity / bot M365 Agents SDK; NO usar Teams Workflow webhook (es Power Automate por debajo); el canal de chat de Teams por Graph app-only es solo migración. (5) Approvals → Planner como UI: orquestador mueve a bucket 'Waiting approval'; el poller vigila buckets 'Approved'/'Rejected' y re-invoca al orquestador con decision y task_id (checkpoint del workflow retoma); alternativa link firmado HMAC por email → Function /api/decision. (6) Copilot Studio connector → agente Copilot Studio expuesto como MCP/A2A (preview) con MCS.InvokeAsMCP/MCS.InvokeAsA2A, o Dataverse/Work IQ MCP vía Toolbox. (7) Planner Premium (datos en Dataverse) → Dataverse Web API polling o webhook Dataverse → Service Bus → Function.

Permisos/identidades: MI de la Function: Graph app Tasks.Read.All (o ReadWrite si marca Progress) + rol Azure Foundry Agent Consumer sobre swarm-orchestrator. Entra Agent ID del orquestador: Graph app Tasks.ReadWrite.All (+ Mail.Send si notifica). Worker: mínimo. Consentimiento admin. App-only Planner documentado: List tasks Tasks.Read.All; Update plannerTask/Details Tasks.ReadWrite.All (hay páginas que se contradicen → validar tenant). Audit: app role assignments con New-MgServicePrincipalAppRoleAssignment/az rest.

Máquina de estados en buckets: Ready for agents → In progress (poller) → In review | Waiting approval | Blocked | Done (orquestador). Config en .swarm/planner.yaml (plan id, buckets, mapeo bucket→repo). Deployment: azd para Hosted Agents + Function App en mismo RG/azure.yaml (host: function, python) o Bicep; app settings PLANNER_PLAN_ID, PLANNER_READY_BUCKET, PLANNER_PROGRESS_BUCKET_ID, ORCHESTRATOR_URL, STATE_CONNECTION; salida HTTPS a graph.microsoft.com y *.services.ai.azure.com. Checklist: idempotencia por taskId+etag+lease, 412 retry, token Graph del Agent ID, token Foundry de la MI (403 sin Foundry Agent Consumer), aprobación por bucket reanuda checkpoint, sin referencias a flow.microsoft.com/Workflows en runtime, App Insights. Lo que no se reemplaza: Planner no tiene webhooks confiables → polling; Planner sigue siendo UI (latencia 1-5 min); Logic Apps Planner connector sería low-code Alternativa pero misma familia; APIM opcional.
