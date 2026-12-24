---
type: Reference
title: OKF lifecycle and trust
description: "How context-without-pretext applies OKF v0.3 status, staleness, supersession and trust tiers."
tags: [reference, okf]
generated: { by: "agent:context-without-pretext", at: "2026-12-22T00:00:00Z" }
---

# OKF lifecycle and trust

## Status and supersession

A concept may declare `status: draft`, `stable` or `deprecated`; absent means `stable`. Unknown status values are treated as not stable. Concepts with `deprecated` or unknown status are excluded from current search results unless the caller passes `include_deprecated`. A deprecated concept can point to its replacement with `superseded_by`; health lists those pairs under OKF superseded concepts.

## Freshness with stale_after

`stale_after` is an absolute instant. A concept becomes stale when the clock reaches that instant; stale means check again, not false. An unparseable `stale_after` value is never fresh and is reported separately by health. Stale concepts remain searchable and are flagged on each hit.

## Trust tiers from verified

`generated.at` records the last meaningful change. `verified` is a list of verification events with `by` and `at`; only events at or after `generated.at` count (all valid events count when `generated` is absent). No current event gives `unverified`; only non-human actors (`agent:`, `process:`) give `machine-confirmed`; any current `human:` actor gives `human-reviewed`. Trust tiers are advisory signals, not access control.

## Reserved files

Inside an OKF bundle, `index.md` (navigation) and `log.md` (history) are reserved and are not indexed as concepts. `index.md` at a bundle root declares `okf_version: "0.3"`.
