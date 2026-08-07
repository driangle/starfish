---
id: "76506"
title: "Hierarchical topic names with wildcard subscriptions"
status: pending
dependencies: []
tags: []
touches: ["protocol"]
sync_source: github
external_id: "20"
phase: mvp-follow-up
---

## Problem

Topics (§8) are flat, exact-match strings. The domain Starfish targets has a decades-long convention of **hierarchical, pattern-matched addressing**: OSC address patterns, MQTT `+`/`#`, NATS `*`/`>`. This is especially relevant to the **signal bridge** (MIDI/OSC/DMX → topics), which will naturally map addresses like `sensors/glove-3/accel` and want clients to subscribe across them.

Today a client must know and subscribe to every exact topic name; there is no way to express `subscribe("sensors/*/accel")`.

## Proposal

- Define a topic hierarchy separator (e.g. `/`).
- Define a wildcard subscription grammar: single-segment (`+` / `*`) and multi-segment (`#` / `>`).
- Keep exact-match as the default and only extend the **subscribe** side; publishing remains to a concrete topic.
- Specify interaction with the RTC subscription map (§17) and receiver-side validation (a receiver validates delivered topics against its subscription patterns).

## Why it matters

It is idiomatic to everyone arriving from OSC/MQTT, it makes the signal bridge dramatically more useful, and it is a low-cost, additive change on the subscribe path.

## Industry reference

OSC address patterns, MQTT topic wildcards (`+`, `#`), NATS subject wildcards (`*`, `>`).

---
Source: https://github.com/driangle/starfish/issues/20
