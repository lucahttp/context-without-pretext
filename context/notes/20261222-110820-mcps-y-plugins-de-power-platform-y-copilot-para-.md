---
type: Note
title: "MCPs y plugins de Power Platform y Copilot para agentes: inventario
  (dic-2026)"
description: "# MCPs y plugins de Power Platform y Copilot para agentes:
  inventario (dic-2026) Dataverse MCP Server (GA 15-dic-2025): remoto
  https://<org>.crm.dynamics.com..."
tags:
  - power-platform
  - copilot
  - mcp
  - plugins
  - dataverse
  - copilot-studio
  - agent-365
generated:
  by: agent:context-router
  at: 2026-12-22T11:08:20.637Z
---

# MCPs y plugins de Power Platform y Copilot para agentes: inventario (dic-2026)

Dataverse MCP Server (GA 15-dic-2025): remoto https://<org>.crm.dynamics.com/api/mcp; tools search_data, search, describe, read_query, create_record, update_record, delete_record (con aprobación), create_table, update_table, delete_table (con aprobación), upsert_skill, delete_skill, file upload/download; preview tools en /api/mcp_preview (admin habilita en Power Platform admin center); custom APIs (oct-2026) como tools. Clientes no-Microsoft (Claude, GitHub Copilot CLI/VS Code): app Entra propia + admin habilita 'Allow MCP clients to interact with Dataverse MCP server' y 'Enable non-Microsoft MCP clients', o proxy local `npx @microsoft/dataverse mcp <org>`. La allowlist aplica solo a /api/mcp; las custom APIs con nombre MCP no quedan restringidas por ese setting.

Copilot Studio: (a) como cliente MCP: agrega MCP servers como tools (tools y resources) por wizard con auth None / API key / OAuth 2.0 (dynamic discovery); conectores Microsoft-hosted (Outlook, Dataverse, GitHub, SharePoint) y terceros (Salesforce, Jira), DLP puede bloquear. (b) Copilot Studio MCP server `@microsoft/copilot-studio-mcp` (`npx -y @microsoft/copilot-studio-mcp@latest`, stdio, login Entra + elegir entorno) para que VS Code/GitHub Copilot CLI/Claude gestionen entornos y agentes de Copilot Studio (crear/editar/publicar/probar). (c) Exponer un agente publicado como servidor MCP remoto o agente A2A: canal MCP client / A2A client en PREVIEW (early release, oct-2026), dirigido a agentes Microsoft Copilot harness; Entra ID scopes MCS.InvokeAsMCP (https://api.powerplatform.com/copilotstudio-mcp/MCS.InvokeAsMCP) y MCS.InvokeAsA2A; cada llamada lleva identidad del usuario. (d) Multi-agente: child agents (mismo equipo/solución, comparten contexto) y connected agents (agentes Copilot Studio, Foundry, M365 Agents SDK, A2A; delegación por descripción, un solo nivel). Power Automate: conector Microsoft Copilot Studio con acciones 'Execute Agent' y 'Execute Agent and wait' SOLO para agentes standard harness; agentes Microsoft Copilot harness se llaman desde workflows/agent nodes de Copilot Studio, no desde el conector.

Work IQ MCP (Agent 365 / Microsoft 365 Copilot): endpoint MCP único con 10 tools genéricas que descubren rutas y esquemas de datos M365 y agentes; Work IQ es la capa de inteligencia. Los MCP servers Microsoft-hosted viejos (Copilot, Calendar, Mail, SharePoint, OneDrive, Teams, User, Word) son legacy; usar Work IQ en experiencias nuevas. Tools registry del M365 admin center es la fuente de verdad de MCP servers; tipos: Work IQ MCP, Microsoft-hosted, custom/terceros BYO con revisión admin. Agent 365 CLI: `a365 develop add-mcp-servers`.

Microsoft MCP catalog: learn.microsoft.com/mcp-servers y github.com/microsoft/mcp (Azure MCP Server, Fabric MCP Server, partners); punto de entrada para Copilot Studio, Foundry (managed MCP servers preview) y Azure Logic Apps.

Plugins oficiales Power Platform para GitHub Copilot CLI y Claude Code: repo microsoft/power-platform-skills. Plugins: power-automate (FlowAgent MCP server: list/get/create/edit/copy/publish/disable/delete cloud flows, runs con drill-down por acción, cancelar/reenviar/diagnosticar, connections CRUD y fix, plantillas/preflight/validación, ayuda de expresiones, desktop flows), canvas-apps, model-apps, code-apps (preview), mobile-apps (private preview), power-pages, pcf (preview), process-intelligence, mcp-apps, power-apps-mobile-extension (preview). Dataverse plugin separado en microsoft/Dataverse-skills (instalar con --include-dataverse). Instalador oficial scripts/install.js: instala pac CLI, detecta Claude Code y GitHub Copilot CLI, agrega el marketplace, instala plugins y activa auto-update; requiere Node.js. Manual Copilot CLI: `copilot plugin marketplace add microsoft/power-platform-skills`; `copilot plugin install power-automate@power-platform-skills`; declarativo con enabledPlugins en ~/.copilot/settings.json o .github/copilot/settings.json. Plugins viven en ~/.copilot/installed-plugins/<marketplace>/<plugin>; incluyen skills (SKILL.md), agents, hooks, commands y mcp.json. Las sesiones SDK/server de Copilot CLI NO auto-actualizan plugins. La imagen oficial ghcr.io/github/copilot-cli no trae Node ni pac: derivar imagen (FROM ...@sha256 + Node 22 + pac + instalar plugins + settings + MCP configs + auth pre-provisionada) o usar sesiones SDK mode:empty con mcpServers/availableTools explícitos. OAuth interactivo (pac auth, Copilot Studio MCP login, Dataverse Entra app) necesita token pre-cargado/device code; no asumir navegador en sandbox.

Plugins de Microsoft 365 Copilot: paquete instalable con skills (SKILL.md), tools (conectores Copilot sincronizados o federados + servidores MCP remotos) y agentes declarativos; se publica en plugin registry (organización o Partner Center/Marketplace). MCP y API plugins son acciones dentro de agentes declarativos; tools MCP con descubrimiento dinámico en runtime o fijadas en el manifiesto; se arman con Microsoft 365 Agents Toolkit; en el manifiesto de app puede ir agentConnectors[] con MCP remotos. Desde el orquestador se consumen los mismos MCP servers; el plugin los expone a empleados en Copilot/Teams.

Agent 365 + Entra Agent ID: Agent 365 es registro y plano de control (M365 admin center); Entra Agent ID da identidad propia (blueprint + agent identity + opcional agent user); Tools registry gobierna MCP servers; Connected Platforms sincroniza agentes de terceros y les asigna Entra Agent ID (Anthropic Claude Managed Agents, OpenAI, AWS AgentCore, Google Vertex AI, Salesforce, Databricks, Snowflake, ServiceNow, UiPath, etc., rolling out dic-2026); Defender/Global Secure Access descubren agentes locales como GitHub Copilot CLI y Claude Code y sus MCP servers (preview). Sirve para registrar workers y MCPs del enjambre y aplicar identidad/Conditional Access/DLP.
