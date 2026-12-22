---
type: Note
title: "Triggers Planner y Jira para agentes: limitaciones reales (dic-2026)"
description: "# Triggers Planner y Jira para agentes: limitaciones reales
  (dic-2026) Microsoft Planner: - Graph Planner API existe
  (/planner/plans/{id}/tasks, /planner/tas..."
tags:
  - planner
  - jira
  - webhooks
  - power-automate
  - graph-api
  - orquestador
generated:
  by: agent:context-router
  at: 2026-12-22T11:03:19.439Z
---

# Triggers Planner y Jira para agentes: limitaciones reales (dic-2026)

Microsoft Planner:
- Graph Planner API existe (/planner/plans/{id}/tasks, /planner/tasks/{id}, /details, buckets, progress) con etags (@odata.etag) y If-Match obligatorio en PATCH/DELETE; solo planes básicos, los premium no están expuestos en Graph.
- Las change notifications (webhooks) de Microsoft Graph para planner/tasks NO son confiables: planner/tasks no figura como recurso soportado y hay reportes de soporte/comunidad. No construir sobre eso.
- Permisos: hay contradicción entre páginas de Microsoft (permissions-reference 2026 dice solo delegados para Planner; blogs 2023 dicen que agregaron application permissions); validar en el tenant. En la práctica: usuario de servicio con permisos delegados o Power Automate.
- Camino práctico: Power Automate como adapter. Trigger Planner "When a new task is created" (polling; requiere Group Id y Plan Id; un flow por plan; sin trigger de "task changed"; no soporta planes premium) → filtrar por bucket/etiqueta → acción HTTP (o "When HTTP request is received" como webhook) hacia el orquestador con planId, taskId, title, bucket, createdBy (firmar con secreto largo + TLS; Power Automate no firma HMAC estándar solo) → el orquestador re-lee task+details+bucket por Graph → write-back con PATCH (último etag) o callback a un segundo flow "When HTTP request is received" → acción Update task / notificación Teams → reconciliación con poll programado y dedupe por taskId+etag.

Jira:
- Trigger: Jira Automation (issue created / transitioned / label added con JQL) → acción Send web request con header secreto al orquestador; o webhooks de Jira (eventos jira:issue_created, jira:issue_updated, comment_created filtrados por JQL/proyecto). Data Center: eventos jira:issue_created/updated/deleted y comment_created/updated/deleted (OpenHands Enterprise los trae built-in); Cloud: Automation o webhooks REST.
- Mapeo proyecto/componente/etiqueta → repo + workflow. Lectura/escritura por REST API v3 (description en ADF, comentar, transicionar, etiquetar, adjuntar).
- Anti-loop: ignorar eventos con autor bot; dedupe por issueKey+updated/changelog.id; no re-disparar por los comentarios/transiciones que escribe el propio orquestador. Aprobaciones: transición "Esperando aprobación" + comentario con link al PR; "/approve" o transición re-dispara event approved.

GitHub/repo: issues con label agent:go, PR review comments, workflow_dispatch/cron, CLI; webhook HMAC X-Hub-Signature-256.

Reglas generales: idempotencia por (source, taskId, version/etag); responder 202 y procesar async; reintentos y reconciliación; webhooks duplicados; rate limits; cuerpo de tarea y outputs de tools son input no confiable.
