---
type: Note
title: "celld y workerd: Durable Objects auto-hospedados (estado dic-2026)"
description: "# celld y workerd: Durable Objects auto-hospedados (estado
  dic-2026) celld era un daemon open source de Deno que reimplementaba Durable
  Objects sobre infraes..."
tags:
  - celld
  - workerd
  - durable-objects
  - self-hosting
  - cloudflare
generated:
  by: agent:context-router
  at: 2026-12-22T03:36:18.474Z
---

# celld y workerd: Durable Objects auto-hospedados (estado dic-2026)

celld era un daemon open source de Deno que reimplementaba Durable Objects sobre infraestructura propia: cada objeto (agente, workflow, room) es un actor de un solo hilo con SQLite local; durabilidad replicando el WAL a un bucket S3-compatible (R2, GCS, Azure) con escrituras condicionales y fencing tokens como coordinación; objetos idle hibernan. Según Maywind (celld 0.6.3 beta) corría Worker + D1 + KV + assets desde wrangler.jsonc, sin rate-limit binding, sin secret store (tokens en vars), sin Workers AI ni Email; HTTP plano detrás de proxy TLS.

Estado: Deno se unió a Cloudflare el 9-oct-2026 (Ryan Dahl: el trabajo de celld se fusiona con Workers y Durable Objects). El repo denoland/celld quedó archivado el 10-dic-2026: "no more releases; merging celld efforts into workerd". celld.dev redirige a workerd.dev.

Sucesor: workerd clustering experimental (3-dic-2026). Varios procesos workerd apuntando al mismo bucket (R2/S3/GCS) forman clúster: cada DO es una SQLite en el bucket, líder elegido por escrituras condicionales, failover automático, forward al líder. Imagen docker.io/cloudflare/workerd. D1, R2, Workflows y rate limits experimentales (--experimental; KV y Queues vía config.capnp). No soporta Workers AI, Vectorize, Browser Rendering, Containers. La doc advierte: "A cluster is meant to run a single application whose code you trust. workerd is not a hardened sandbox." Sin PITR en la primera release.

Veredicto: ni celld ni workerd sirven como sandbox para MCPs de terceros. Sirven para auto-hospedar código propio confiable (estado por sesión, contadores de presupuesto) si aceptás que es experimental. No construir nada nuevo sobre celld.
