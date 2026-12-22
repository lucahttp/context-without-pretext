---
okf_version: "0.3"
title: context-router docs
description: Design decisions and vocabulary for the context-router project. Read this first when changing retrieval, manifest or profile behavior.
---

# context-router docs

This directory is an Open Knowledge Format (OKF) bundle. Start here.

# Decisions

* [ADR 0001: Local-first context router](adr/0001-local-first-context-router.md) - Why the router owns only glue, keeps a committed manifest and a derived index.

# Reference

* [Glossary](glossary.md) - Definitions for manifest, derived index, source kinds, visibility, RRF and chunk keys.
* [OKF lifecycle and trust](okf-lifecycle.md) - How status, stale_after, superseded_by and verified drive search filters and health.
