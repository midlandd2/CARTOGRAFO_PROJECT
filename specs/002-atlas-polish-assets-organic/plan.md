# Implementation Plan: Atlas Polish, Painted Assets, Organic Ground & P0 Tools

**Branch**: `002-atlas-polish-assets-organic` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

## Technical Context
- **Backend:** Rust 1.100 (`axum`, `tokio`, `serde`, `png`, `rust-embed`) compiled with `rust-lld` (zero C compiler).
- **Frontend:** Vanilla ES Modules (`web/js/`) with Canvas 2D offscreen compositing, zero bundler.
- **Testing:** `cargo test` (Rust domain/HTTP/pack tests) + `node --test tests/js/*.test.mjs` (pure engine/geometry/tool tests) + live Chromium QA.

## Constitution Check
- *Stack Unificada Rust + Web Sem Bundler:* Pass.
- *Toolchain Rust Pura (Zero Compilador C):* Pass (spritesheet processing uses built-in Windows `.NET System.Drawing` script `tools/extract-spritesheet.ps1`, zero Rust C crates).
- *Liberdade Criativa Sem Paywall / Offline-First:* Pass.
- *TDD & Modularidade Anti-Monólito:* Pass — pure helpers separated into `engine/geometry.js`, `tools/auto-ground.js`, `tools/water-guard.js`, `tools/stamp-path.js`, `tools/ruler.js`, `tools/region-crop.js`, `ui/crop-region-modal.js`, `ui/escape.js`.
- *OmniVTT Read-Only Parity:* Pass — OmniVTT repo untouched; `.omniscene` export preserved cleanly.
