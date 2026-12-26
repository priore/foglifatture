# User manual check

Moved verbatim from `rules/test-completi.md`.

`node scripts/manuale/controlla.mjs` (user manual: every component documented, labels still present in the code, links and images valid, no sensitive data, no payment or subscription words in the Apple pages; Apple instructions are allowed anywhere in the wiki) must exit 0 as part of the gate. A stale manual blocks review and publication; fix it with the `aggiorna-manuale` skill.
