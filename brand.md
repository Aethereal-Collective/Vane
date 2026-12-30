# Brand Identity: Vane

**One-liner:** A yield vault on Stellar that only puts your money where it has just proved it can get it back out.

## 1. Logo Mark: Split Compass Vane
- **Concept:** Two sharp aerodynamic directional blades forming a geometric `V` separated by a diagonal routing channel (`viewBox="0 0 256 256"`, 99/100 SVG audit score).
- **Master & Favicon:** `design/logos/vane-symbol.svg` and `web/public/favicon.svg` (`#0C0A08` obsidian rounded square, `#F4F2F0` left blade, `#E4F222` Voltage right blade).
- **Agent mark (V):** `web/src/components/AgentLogo.tsx`. The same split `V` in obsidian inside a Voltage chat bubble. Use it only for V, the agent; the plain mark stays for Vane.

## 2. Color System: Ramp Voltage (Warm Stone Light Default + Obsidian Dark Toggle)

### 5 Seed Colors
| Role | Hex | OKLCH |
|---|---|---|
| `bg-base` | `#F4F2F0` | `oklch(0.96 0.005 70)` |
| `bg-elevated` | `#FFFFFF` | `oklch(1.00 0 0)` |
| `primary` | `#E4F222` | `oklch(0.91 0.20 112)` |
| `muted` | `#656463` | `oklch(0.50 0.003 70)` |
| `fg-base` | `#0C0A08` | `oklch(0.14 0.005 60)` |

### Light Mode (`:root`, default)
- `--bg`: `#F4F2F0`, `--bg-2`: `#EAE7E3`, `--surface`: `#FFFFFF`, `--surface-subtle`: `#EFECE8`, `--surface-hover`: `#E5E1DB`
- `--fg`: `#0C0A08`, `--fg-body`: `#4B4845`, `--muted`: `#656463`
- `--border`: `#DDD8D2`, `--border-strong`: `#C5BFB6`
- `--accent`: `#556200` (WCAG AA >= 6.2:1 on white), `--accent-hover`: `#424D00`, `--accent-ink`: `#3D4600`, `--accent-soft`: `#F2F7B8`, `--accent-fg`: `#FFFFFF`
- `--btn`: `#E4F222`, `--btn-ink`: `#0C0A08` (16.5:1 contrast)

### Dark Mode (`.dark`, user toggle persisted in `localStorage` under `vane-theme`)
- `--bg`: `#0C0A08`, `--bg-2`: `#141210`, `--surface`: `#181613`, `--surface-subtle`: `#221F1C`, `--surface-hover`: `#2A2622`
- `--fg`: `#F4F2F0`, `--fg-body`: `#B3AEA7`, `--muted`: `#969189`
- `--border`: `#2A2622`, `--border-strong`: `#3B3630`
- `--accent`: `#E4F222`, `--accent-hover`: `#EEFA4D`, `--accent-ink`: `#E4F222`, `--accent-soft`: `#262908`, `--accent-fg`: `#0C0A08`
- `--btn`: `#E4F222`, `--btn-ink`: `#0C0A08`

## 3. Typography
- **Display & Body:** `Hanken Grotesk` (`400/500/600/700`, tight tracking `-0.035em` on headings)
- **Metrics, Addresses, APYs, Ledger Numbers:** `JetBrains Mono` (`tabular-nums`)
