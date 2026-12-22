# YeahBuddy documentation

[Project overview](../README.md) · [Local setup](../README.md#getting-started) · [API overview](../README.md#api-overview)

## System architecture

![YeahBuddy web, API, authentication and data flows](architecture/system.png)

| File | Use |
| --- | --- |
| [system.excalidraw](architecture/system.excalidraw) | Open the editable system diagram in Excalidraw. Labels are in Vietnamese. |
| [system.svg](architecture/system.svg) | Zoom into request paths or embed the vector diagram. |
| [system.png](architecture/system.png) | Use the same diagram in Markdown or a presentation. |
| [fitness-platform-diagram.drawio](architecture/fitness-platform-diagram.drawio) | Open the 23-page system and AI design in diagrams.net. |

The Draw.io file starts with the system overview and AI module on pages 1–2. Pages 3–11 cover nine AI use cases. Pages 12–20 show their corresponding sequences. Page 21 covers the AI data model, and pages 22–23 show the service and agent classes.

When changing the system overview, edit the Excalidraw source and refresh both exports. The 23-page Draw.io file includes manual edits. Run the diagram scripts on a copy in a separate checkout. Some scripts replace selected pages, and `focus-ai-use-cases.cjs` also removes pages and rewrites generator scripts.

## Feature plans

These implementation notes are in Vietnamese. Use the linked source files to check current behavior.

| Plan | Scope | Implementation |
| --- | --- | --- |
| [Program reports](plans/program-report.md) | Weekly workout summaries and spreadsheet exports for coaches | [Report panel](../components/coach/program-report-panel.tsx) |
| [Nutrition tracking](plans/nutrition-tracking.md) | Dated targets, daily entries and weekly coach reviews | [Tracking rules](../backend/src/domain/nutrition-tracking.ts) · [Coach UI](../components/coach/nutrition/) |

## Product screenshots

The [screenshot gallery](screenshots/) covers trainee, coach and admin workflows on desktop and mobile. Follow the [capture guide](../scripts/screenshots/README.md) to refresh it with demo accounts.
