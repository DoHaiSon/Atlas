# UI & Overlay Design References

Atlas separates the full-bleed 3D world canvas (`#world-stage`) from lightweight Liquid Glass overlay controls (`#world-overlay`) defined in `src/ui/tokens.css` and `src/ui/style.css`.

| Pattern | Implementation | Rationale |
|---|---|---|
| Compact top-left identity chip | `profile · world · #seed` pill + 1-line world question | Keeps the 3D scene unobstructed while showing what is loaded and how to reproduce it |
| Top-right floating toolbar + Info menu | Action buttons + overflow Info dropdown (`How it works`, `About`, `Source`, `Disclaimer`, `Compare`, `Reset`) | Keeps `/` full-bleed without a heavy header or bottom footer |
| Staged loading screen | `src/ui/loader.js`: 4 live stages (`Reading repositories`, `Reading READMEs`, `Grouping`, `Building the world`), progress bar, rate-limit readout, Cancel button, and fallback input buttons | Prevents blank flashes, explains live API progress, and offers Token or Drop-file recovery on rate limits |
| 3-tab Load profile drawer | `Public username`, `Token` (prefilled PAT link, `type=password`, in-memory only), `Drop file` (schema validation + export CLI copy button) | Makes API limits and privacy boundaries explicit per mode |
| 5-verb inspector drawer | Side drawer on desktop (`390px+`), bottom sheet on mobile (`320px`–`768px`) with tabs for `Read`, `Follow`, `Compare`, `Regroup`, and `Journal` | Keeps evidence and actions one tap away without cluttering the 3D world |
| Accessible List view | Keyboard-operable repository list grouped by cluster with live semantic/name search | Ensures full keyboard and screen-reader parity alongside 3D navigation |
