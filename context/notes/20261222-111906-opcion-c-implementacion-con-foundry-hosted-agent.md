---
type: Note
title: "Opción C: implementación con Foundry Hosted Agents + Microsoft Agent
  Framework (dic-2026)"
description: "# Opción C: implementación con Foundry Hosted Agents + Microsoft
  Agent Framework (dic-2026) Idea: orquestador y workers son contenedores
  propios (Python 3.11..."
tags:
  - foundry
  - hosted-agents
  - agent-framework
  - planner
  - power-automate
  - mcp
  - toolbox
  - implementacion
generated:
  by: agent:context-router
  at: 2026-12-22T11:19:06.978Z
---

# Opción C: implementación con Foundry Hosted Agents + Microsoft Agent Framework (dic-2026)

Idea: orquestador y workers son contenedores propios (Python 3.11+ o C#/.NET 10) desplegados como Hosted Agents de Foundry. Foundry da por agente: endpoint dedicado autenticado con Entra ID, Entra Agent ID automático por agente, sandbox VM aislado POR SESIÓN, filesystem persistente ($HOME y /files), escalado por sesión, OTel/App Insights inyectado, estado durable. Agent Framework 1.0 (open source, .NET/Python, abril 2026) aporta agents con tools/MCP, workflows en grafo con checkpoints (Foundry State Store vía CheckpointStoreProvider), fan-out/fan-in, HITL (RequestInfoExecutor), orquestaciones sequential/concurrent/handoff/group chat/magentic y A2A.

Contrato del contenedor: escuchar 0.0.0.0:8088 HTTP/1.1 (TLS lo termina la plataforma), GET /readiness 200, al menos uno de POST /responses, /invocations, /activity/messages o /a2a (preview), leer env inyectadas, shutdown limpio en SIGTERM. Protocolos: Responses (OpenAI-compatible; plataforma maneja historial/streaming/background:true con polling y recuperación resiliente; endpoint {project_endpoint}/agents/{name}/endpoint/protocols/openai/responses), Invocations (JSON arbitrario + SSE; vos manejás sesión; SIN background mode; ideal webhooks/orquestadores; endpoint .../protocols/invocations), Activity (canales M365/Teams), A2A passthrough preview v1.0 (v0.3 no).

Sesiones: sandbox VM aislado por sesión; idle timeout 2-240 min (default 15); borrado tras 30 días inactivo; el compute se aprovisiona on demand; $HOME persiste entre turnos e idle; un turno a la vez por sesión/conversación (conversation_locked). Sandbox sizes: 0.25 vCPU/0.5 GiB, 0.5/1, 1/2, 2/4, 4/8, 8/16, 16/32. Almacenamiento $HOME según tier (3 GiB en 0.25 vCPU, 28 GiB en 2, 60 en 4, 100 en 8-16) e imagen (máx imagen 2 GiB en 0.25 vCPU, 5 GiB en 1, 20 GiB en 2, 40 GiB en 4-16). Cobro: CPU+RAM ASIGNADOS por sesión mientras el compute corre (incluye idle hasta suspender), no por uso; modelo, tools (Code Interpreter, AI Search) y recursos dependientes (storage, App Insights) aparte; stop session al terminar corta el cobro. Versiones inmutables, sin traffic splitting. VNet inyectada para egress/private networking; capacidad depende de subred.

Hosting Agent Framework (Python): pip install --pre agent-framework-foundry agent-framework-foundry-hosting-responses azure-identity; clases ResponsesHostServer, ResponsesWorkflowHostServer, InvocationsHostServer, InvocationsWorkflowHostServer, CheckpointStoreProvider, FoundryToolbox, FoundryChatClient, WorkflowTurn, InvalidHostedRequest. Workflow host exige factory request-aware que devuelva workflow fresco por request (IDs estables) y parse_input que mapee payload a WorkflowTurn (input tipado o responses batch). .NET: Microsoft.Agents.AI.Foundry.Hosting (prerelease), AgentHost.CreateBuilder(args), AddFoundryResponses(agent), AddFoundryToolboxes(credential, toolboxName), RegisterProtocol + MapFoundryResponses. azd: azd ext install azure.ai.agents (o microsoft.foundry), azd ai agent init --deploy-mode container, azd provision, azd ai agent run (localhost:8088), azd ai agent invoke --local, azd deploy (build+push ACR+crea versión). Env inyectadas: FOUNDRY_PROJECT_ENDPOINT y APPLICATIONINSIGHTS_CONNECTION_STRING; modelo se pasa por env propia (AZURE_AI_MODEL_DEPLOYMENT_NAME, no FOUNDRY_MODEL porque Foundry reserva prefijo FOUNDRY_).

Toolbox: endpoint MCP único por proyecto https://<account>.services.ai.azure.com/api/projects/<project>/toolboxes/<name>/mcp?api-version=v1; agrupa Code Interpreter, Web Search, Foundry IQ/Azure AI Search, MCP servers, OpenAPI, A2A, Skills; auth consolidada (agent identity, OAuth passthrough, key); agente autentica con su Entra identity scope https://ai.azure.com/.default; integración FoundryToolbox (Python) / AddFoundryToolboxes (.NET) reenvía call ID por request; el Toolbox NO reenvía el header Authorization del caller al código (usar conexiones OAuth del toolbox o flujo OBO). require_approval en _meta.tool_configuration: el Toolbox no bloquea tools/call; el runtime debe pausar y pedir aprobación.

Arquitectura recomendada: C-lite (MVP): 1 Hosted Agent swarm-orchestrator con workflow intake→plan→worker(s)→verify→review→integrator; workers como subagentes/worktrees en la misma sesión. C-full (producción): swarm-orchestrator + repo-worker Hosted Agent separado invocado por subtarea (cada invocación = sesión/sandbox VM propio). Trigger: Power Automate Planner 'When a new task is created' (polling) → HTTP con Entra ID a APIM/Function (202) o directo al endpoint → invocación del orquestador (o Responses background:true + polling). Write-back: callback HTTP a un flow 'When HTTP request is received' (Planner Update task + Teams) o Graph PATCH con If-Match usando Entra Agent ID (Tasks.ReadWrite.All). Dedupe por planner task_id+etag.

Workers code harness: samples oficiales bring-your-own de Foundry hospedan Claude Agent SDK, GitHub Copilot SDK (hoy Microsoft Copilot SDK) y OpenAI Agents SDK con azure-ai-agentserver-invocations/responses; la imagen oficial ghcr.io/github/copilot-cli NO cumple el contrato (escucha 4321 JSON-RPC) → hace falta adaptador :8088. Dockerfile worker: python 3.12-slim + Node 22 + git + Power Platform CLI (pac) + copilot CLI/SDK o Claude SDK + plugins power-platform-skills (power-automate/FlowAgent, dataverse skills) + @microsoft/copilot-studio-mcp; PYTHONNOUSERSITE=1; MCPs remotos vía Toolbox (Dataverse MCP, Work IQ MCP, context-router, GitHub MCP, Azure AI Search, Code Interpreter) y locales stdio en la imagen (FlowAgent, Copilot Studio MCP) o gateway MCP propio con secretos fuera del sandbox. Auth interactiva (pac auth, Copilot Studio MCP login) no funciona en headless → credenciales de servicio en Key Vault/connections o gateway. Seguridad: nada de secretos en imagen/env; Key Vault connections, credential rules (preview) para placeholders, RBAC mínimo al Entra Agent ID, VNet/egress, separar uploads de sesión de archivos confiables de la app, Agent 365/Tools registry para MCPs.

Cronograma: días 1-2 provisionar Foundry+ACR+App Insights+modelo+toolbox (Dataverse MCP + context-router); días 3-5 C-lite con workflow + deploy + Power Automate trigger/callback; semana 2 repo-worker con harness+plugins, fan-out, reviewer, budget+stop session, App Insights; semana 3 VNet, Key Vault, RBAC, Agent 365, pruebas de reanudación/aislamiento. Informe: implementacion-opcion-c-foundry-hosted-agents.md (scratch de la sesión).
