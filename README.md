# Conversation Assistant

Real-time conversation companion. This repository currently contains the Phase 0 foundation and the Windows desktop audio-capture spike.

## Prerequisites

- [Bun](https://bun.sh) 1.2+
- Windows: Rust MSVC toolchain, Microsoft C++ Build Tools, and WebView2

## Setup

```bash
bun install
bun test
```

## Desktop overlay

```bash
bun run dev:desktop
```

The overlay never captures on launch. Confirm permission, choose an output device, then press Start. Audio stays on the machine and is not written to disk.

## Compatibility spike

See [docs/compatibility.md](docs/compatibility.md), [docs/decisions.md](docs/decisions.md), and [docs/product-plan.md](docs/product-plan.md).
